'use strict';

const DEFAULT_DAY_BACKUP_POLL_MS = 4 * 60 * 1000;   // 4 minutos de respaldo si Realtime está conectado (06:00-23:59 PE)
const DEFAULT_NIGHT_BACKUP_POLL_MS = 10 * 60 * 1000; // 10 minutos en madrugada (00:00-05:59 PE)
const DEFAULT_DISCONNECTED_FALLBACK_MS = 45 * 1000;  // 45s si WebSocket Realtime se desconecta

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

function createJobRealtimeWatcher({
  createClientImpl,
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

  function setConnected(next) {
    if (connected !== next) {
      connected = next;
      if (typeof onStatusChange === 'function') {
        onStatusChange(next);
      }
    }
  }

  function start() {
    if (stopped || !supabaseUrl || !supabaseServiceKey || typeof createClientImpl !== 'function') {
      return false;
    }

    client = createClientImpl(supabaseUrl, supabaseServiceKey, {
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

  async function stop() {
    stopped = true;
    setConnected(false);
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
