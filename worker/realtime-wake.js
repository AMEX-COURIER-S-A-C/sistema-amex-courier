'use strict';

const DEFAULT_DAY_BACKUP_POLL_MS = 4 * 60 * 1000;   // 4 minutos de respaldo si Realtime está conectado (06:00-23:59 PE)
const DEFAULT_NIGHT_BACKUP_POLL_MS = 10 * 60 * 1000; // 10 minutos en madrugada (00:00-05:59 PE)
const DEFAULT_DISCONNECTED_FALLBACK_MS = 45 * 1000;  // 45s si WebSocket Realtime se desconecta
const HEARTBEAT_INTERVAL_MS = 25 * 1000;

function getLimaHour(nowMs = Date.now()) {
  // Perú (America/Lima) opera todo el año en UTC-5 sin cambio de horario de verano.
  return new Date(nowMs - 5 * 3600 * 1000).getUTCHours();
}

function computeAdaptivePollSleepMs({
  consecutiveEmptyPolls,
  realtimeConnected,
  nowMs = Date.now(),
  dayBackupMs = DEFAULT_DAY_BACKUP_POLL_MS,
  nightBackupMs = DEFAULT_NIGHT_BACKUP_POLL_MS,
  fallbackMs = DEFAULT_DISCONNECTED_FALLBACK_MS,
}) {
  if (consecutiveEmptyPolls <= 1) return 5000;
  if (consecutiveEmptyPolls <= 2) return 12000;
  if (!realtimeConnected) return fallbackMs;

  const limaHour = getLimaHour(nowMs);
  if (limaHour >= 0 && limaHour < 6) {
    return nightBackupMs;
  }
  return dayBackupMs;
}

function tryLoadSupabaseCreateClient() {
  try {
    // Disponible cuando se ejecuta desde el monorepo; en contenedores mínimos sin @supabase/supabase-js usa WebSocket nativo.
    const mod = require('@supabase/supabase-js');
    return typeof mod?.createClient === 'function' ? mod.createClient : null;
  } catch {
    return null;
  }
}

function createJobRealtimeWatcher({
  createClientImpl,
  webSocketImpl,
  supabaseUrl,
  supabaseServiceKey,
  onJobQueued,
  onStatusChange,
  logger = console,
}) {
  let connected = false;
  let stopped = false;
  let client = null;
  let channel = null;
  let ws = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;

  function setConnected(next) {
    if (connected !== next) {
      connected = next;
      if (typeof onStatusChange === 'function') {
        onStatusChange(next);
      }
    }
  }

  function startWithSupabaseSdk(sdkCreateClient) {
    client = sdkCreateClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 5 } },
    });

    channel = client
      .channel('amex-worker-inventario-jobs')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'inventario_jobs', filter: 'estado=eq.queued' },
        (payload) => {
          if (!stopped && typeof onJobQueued === 'function') {
            onJobQueued(payload);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'inventario_jobs', filter: 'estado=eq.queued' },
        (payload) => {
          if (!stopped && typeof onJobQueued === 'function') {
            onJobQueued(payload);
          }
        }
      )
      .subscribe((status) => {
        if (stopped) return;
        if (status === 'SUBSCRIBED') {
          setConnected(true);
          logger.log?.('[worker:realtime] Suscripción activa a inventario_jobs (despertar < 1s).');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConnected(false);
          logger.warn?.(`[worker:realtime] Estado ${status}; usando polling de contingencia.`);
        }
      });

    return true;
  }

  function clearNativeTimers() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function connectNativeWebSocket(WebSocketCtor) {
    if (stopped) return;
    const baseWs = supabaseUrl.replace(/^http/i, 'ws').replace(/\/+$/, '');
    const url = `${baseWs}/realtime/v1/websocket?apikey=${encodeURIComponent(supabaseServiceKey)}&vsn=1.0.0`;
    const topic = 'realtime:amex-worker-inventario-jobs';
    let refSeq = 0;
    let joinRef = null;
    const nextRef = () => String(++refSeq);

    const socket = new WebSocketCtor(url);
    ws = socket;

    const safeSend = (payload) => {
      if (ws !== socket || socket.readyState !== 1) return false;
      try {
        socket.send(JSON.stringify(payload));
        return true;
      } catch (err) {
        logger.warn?.(`[worker:realtime] Error enviando por WebSocket: ${err?.message || err}`);
        handleCloseOrError();
        return false;
      }
    };

    const handleOpen = () => {
      if (stopped || ws !== socket) return;
      joinRef = nextRef();
      const sent = safeSend({
        topic,
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { ack: false, self: false },
            presence: { key: '', enabled: false },
            postgres_changes: [
              { event: 'INSERT', schema: 'public', table: 'inventario_jobs', filter: 'estado=eq.queued' },
              { event: 'UPDATE', schema: 'public', table: 'inventario_jobs', filter: 'estado=eq.queued' },
            ],
            private: false,
          },
          access_token: supabaseServiceKey,
        },
        ref: joinRef,
      });
      if (!sent) return;

      clearNativeTimers();
      heartbeatTimer = setInterval(() => {
        if (ws === socket && socket.readyState === 1) {
          safeSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: nextRef() });
        }
      }, HEARTBEAT_INTERVAL_MS);
    };

    const handleMessage = (event) => {
      if (stopped || ws !== socket) return;
      let msg;
      try {
        msg = JSON.parse(typeof event?.data === 'string' ? event.data : String(event?.data || ''));
      } catch {
        return;
      }

      if (msg.event === 'phx_reply' && msg.ref === joinRef) {
        if (msg.payload?.status === 'ok') {
          reconnectAttempt = 0;
          setConnected(true);
          logger.log?.('[worker:realtime] WebSocket nativo conectado a inventario_jobs (despertar < 1s).');
        } else {
          setConnected(false);
          logger.warn?.(`[worker:realtime] Join rechazado: ${JSON.stringify(msg.payload)}`);
          try {
            socket.close();
          } catch {
            // noop
          }
          handleCloseOrError();
        }
        return;
      }

      if (msg.event === 'postgres_changes' && typeof onJobQueued === 'function') {
        onJobQueued(msg.payload);
      }
    };

    const handleCloseOrError = () => {
      if (ws !== socket) return;
      ws = null;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      setConnected(false);
      if (stopped) return;

      const delayMs = Math.min(30_000, 5_000 * Math.pow(2, reconnectAttempt));
      reconnectAttempt += 1;
      logger.warn?.(`[worker:realtime] WebSocket desconectado; reintentando en ${Math.round(delayMs / 1000)}s.`);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectNativeWebSocket(WebSocketCtor);
      }, delayMs);
    };

    if (typeof socket.addEventListener === 'function') {
      socket.addEventListener('open', handleOpen);
      socket.addEventListener('message', handleMessage);
      socket.addEventListener('close', handleCloseOrError);
      socket.addEventListener('error', handleCloseOrError);
    } else {
      socket.onopen = handleOpen;
      socket.onmessage = handleMessage;
      socket.onclose = handleCloseOrError;
      socket.onerror = handleCloseOrError;
    }
  }

  function start() {
    if (stopped || !supabaseUrl || !supabaseServiceKey) {
      return false;
    }

    if (typeof createClientImpl === 'function') {
      return startWithSupabaseSdk(createClientImpl);
    }

    const WebSocketCtor = webSocketImpl || globalThis.WebSocket;
    if (typeof WebSocketCtor === 'function') {
      connectNativeWebSocket(WebSocketCtor);
      return true;
    }

    const sdkCreateClient = tryLoadSupabaseCreateClient();
    if (sdkCreateClient) {
      return startWithSupabaseSdk(sdkCreateClient);
    }

    return false;
  }

  async function stop() {
    stopped = true;
    setConnected(false);
    clearNativeTimers();

    if (ws && typeof ws.close === 'function') {
      try {
        ws.close();
      } catch {
        // Ignorar errores al cerrar WebSocket
      }
      ws = null;
    }

    if (client && channel && typeof client.removeChannel === 'function') {
      try {
        await client.removeChannel(channel);
      } catch {
        // Ignorar errores al cerrar socket en shutdown
      }
    }
    if (client?.realtime && typeof client.realtime.disconnect === 'function') {
      try {
        client.realtime.disconnect();
      } catch {
        // Ignorar errores de desconexión
      }
    }
    channel = null;
    client = null;
  }

  return {
    start,
    stop,
    isConnected: () => connected,
  };
}

module.exports = {
  DEFAULT_DAY_BACKUP_POLL_MS,
  DEFAULT_NIGHT_BACKUP_POLL_MS,
  DEFAULT_DISCONNECTED_FALLBACK_MS,
  getLimaHour,
  computeAdaptivePollSleepMs,
  createJobRealtimeWatcher,
};
