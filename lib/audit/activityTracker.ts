export type ActivityAction =
  | 'LOGIN'
  | 'LOGOUT'
  | 'VER_MODULO'
  | 'BUSCAR'
  | 'CREAR'
  | 'EDITAR'
  | 'ELIMINAR_SOFT'
  | 'RESTAURAR'
  | 'EXPORTAR'
  | 'IMPRIMIR'
  | 'ESCANEAR'
  | 'SINCRONIZAR'
  | 'PERMISOS';

export type ActivityCategory = 'SESION' | 'NAVEGACION' | 'CONSULTA' | 'DATOS' | 'EXPORTACION' | 'SEGURIDAD';

export interface ActivityEventPayload {
  modulo: string;
  accion: ActivityAction;
  categoria?: ActivityCategory;
  severidad?: 'INFO' | 'MEDIA' | 'ALTA' | 'CRITICA';
  registroId?: string;
  detalles?: string;
  metadata?: Record<string, unknown>;
  duracionMs?: number;
  ts?: string;
}

const FLUSH_INTERVAL_MS = 10_000;
const IDLE_THRESHOLD_MS = 60_000;
const SEARCH_DEBOUNCE_MS = 1_200;
const MAX_BATCH_SIZE = 40;

const eventQueue: ActivityEventPayload[] = [];
const searchDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

let flushTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let activeModule = 'DASHBOARD';
let lastInteractionAt = 0;
let accumulatedActiveSeconds = 0;
let moduleSecondsDelta: Record<string, number> = {};
let isInitialized = false;
let isFlushing = false;
let pendingSessionIncrement = 0;

export function formatModuleName(tabId: string): string {
  const key = String(tabId || 'dashboard').toLowerCase().trim();
  const map: Record<string, string> = {
    dashboard: 'PANEL_OPERATIVO',
    'live-sheets': 'AMEX_EXCEL',
    'mm-lince': 'INVENTARIO',
    'mm-inventory': 'INVENTARIO',
    'fico-cobros': 'COBROS',
    'cobros-diario': 'COBROS',
    'cobros-armar-planilla': 'COBROS',
    'cobros-rapidos': 'COBROS',
    'directorio-clientes': 'CLIENTES',
    'clientes-360': 'CLIENTES',
    'mobile-scanner': 'ESCANER',
    'scanner-slotting': 'ESCANER',
    'scanner-lookup': 'ESCANER',
    'scanner-delivery': 'ESCANER',
    'scanner-relocate': 'ESCANER',
    'scanner-masivo': 'ESCANER',
    'dni-matrix': 'MATRIZ_DNI',
    'rotulos-a4': 'ROTULOS',
    'boletas-shalom': 'BOLETAS_SHALOM',
    'formato-entrega': 'FORMATO_ENTREGA',
    'invoices-usa': 'INVOICES_USA',
    'info-amex': 'INFO_AMEX',
    'completar-inventario': 'ARCHIVOS_TIB',
    auditoria: 'AUDITORIA',
    'admin-usuarios': 'USUARIOS',
    'despacho-rutas': 'DESPACHO_RUTAS',
    'manifiestos-tib': 'MANIFIESTOS_TIB',
    'manifiestos-tib-miami': 'CONTROL_MIAMI',
    'manifiestos-tib-historial': 'MANIFIESTOS_TIB',
    'control-miami': 'CONTROL_MIAMI',
    'control-miami-analitica': 'CONTROL_MIAMI',
    configuracion: 'CONFIGURACION',
    herramientas: 'HERRAMIENTAS',
    'herramientas-separador': 'HERRAMIENTAS',
    'herramientas-comparador': 'HERRAMIENTAS',
  };
  return map[key] || key.toUpperCase().replace(/-/g, '_');
}

function buildPayloadAndReset() {
  const events = eventQueue.splice(0, MAX_BATCH_SIZE);
  const seconds = accumulatedActiveSeconds;
  const modSec = { ...moduleSecondsDelta };
  const sessionInc = pendingSessionIncrement;

  accumulatedActiveSeconds = 0;
  moduleSecondsDelta = {};
  pendingSessionIncrement = 0;

  if (events.length === 0 && seconds === 0 && sessionInc === 0) {
    return null;
  }

  return {
    events,
    activeSeconds: seconds,
    moduleSeconds: modSec,
    activeModule,
    sessionIncrement: sessionInc,
  };
}

export async function flushActivityQueue(useBeacon = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (isFlushing && !useBeacon) return;

  const bodyObj = buildPayloadAndReset();
  if (!bodyObj) return;

  const serialized = JSON.stringify(bodyObj);

  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([serialized], { type: 'application/json' });
      const sent = navigator.sendBeacon('/api/auditoria/ingest', blob);
      if (sent) return;
    } catch {
      // Fallback a fetch keepalive
    }
  }

  isFlushing = true;
  try {
    await fetch('/api/auditoria/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: serialized,
      keepalive: true,
    });
  } catch {
    // Nunca interrumpir al operador por un fallo de telemetría en segundo plano
  } finally {
    isFlushing = false;
  }
}

export function trackActivity(event: ActivityEventPayload): void {
  if (typeof window === 'undefined') return;
  eventQueue.push({
    ...event,
    modulo: event.modulo || activeModule,
    ts: event.ts || new Date().toISOString(),
  });

  if (eventQueue.length >= MAX_BATCH_SIZE) {
    void flushActivityQueue(false);
  }
}

export function trackModuleView(tabId: string): void {
  const nextModule = formatModuleName(tabId);
  if (nextModule === activeModule && isInitialized) return;
  activeModule = nextModule;
  trackActivity({
    modulo: nextModule,
    accion: 'VER_MODULO',
    categoria: 'NAVEGACION',
    detalles: `Abrió módulo ${nextModule}`,
  });
}

export function trackSearch(modulo: string, term: string, resultsCount?: number): void {
  const clean = String(term || '').trim();
  if (clean.length < 2) return;
  const key = `${modulo}::search`;
  const existing = searchDebounceTimers.get(key);
  if (existing) clearTimeout(existing);

  searchDebounceTimers.set(
    key,
    setTimeout(() => {
      searchDebounceTimers.delete(key);
      trackActivity({
        modulo,
        accion: 'BUSCAR',
        categoria: 'CONSULTA',
        detalles: `Búsqueda "${clean.slice(0, 80)}"${typeof resultsCount === 'number' ? ` (${resultsCount} resultados)` : ''}`,
        metadata: { termino: clean.slice(0, 120), resultados: resultsCount ?? null },
      });
    }, SEARCH_DEBOUNCE_MS)
  );
}

export function trackExport(modulo: string, format: 'EXCEL' | 'PDF' | 'CSV' | 'JSON', label: string, rowCount?: number): void {
  const isMass = typeof rowCount === 'number' && rowCount >= 500;
  trackActivity({
    modulo,
    accion: 'EXPORTAR',
    categoria: 'EXPORTACION',
    severidad: isMass ? 'ALTA' : 'INFO',
    detalles: `Exportación ${format}: ${label}${typeof rowCount === 'number' ? ` (${rowCount} filas)` : ''}`,
    metadata: { formato: format, label, filas: rowCount ?? null },
  });
}

export function trackPrint(modulo: string, label: string, count?: number): void {
  trackActivity({
    modulo,
    accion: 'IMPRIMIR',
    categoria: 'EXPORTACION',
    detalles: `Impresión: ${label}${typeof count === 'number' ? ` (${count})` : ''}`,
    metadata: { label, cantidad: count ?? 1 },
  });
}

export function markUserInteraction(): void {
  lastInteractionAt = Date.now();
}

export function startActivityTracker(initialTabId: string): () => void {
  if (typeof window === 'undefined') return () => {};
  activeModule = formatModuleName(initialTabId);
  lastInteractionAt = Date.now();

  if (!isInitialized) {
    isInitialized = true;
    const sessionKey = 'amex_audit_session_logged';
    try {
      if (!window.sessionStorage.getItem(sessionKey)) {
        window.sessionStorage.setItem(sessionKey, '1');
        pendingSessionIncrement = 1;
        trackActivity({
          modulo: activeModule,
          accion: 'LOGIN',
          categoria: 'SESION',
          detalles: `Inicio de sesión activa en ${activeModule}`,
        });
      }
    } catch {
      pendingSessionIncrement = 1;
    }
  }

  const onInteract = () => {
    lastInteractionAt = Date.now();
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushActivityQueue(true);
    } else {
      lastInteractionAt = Date.now();
    }
  };

  const onPageHide = () => {
    void flushActivityQueue(true);
  };

  window.addEventListener('pointerdown', onInteract, { passive: true });
  window.addEventListener('keydown', onInteract, { passive: true });
  window.addEventListener('scroll', onInteract, { passive: true });
  window.addEventListener('touchstart', onInteract, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);

  tickTimer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastInteractionAt <= IDLE_THRESHOLD_MS) {
      accumulatedActiveSeconds += 5;
      moduleSecondsDelta[activeModule] = (moduleSecondsDelta[activeModule] || 0) + 5;
    }
  }, 5_000);

  flushTimer = setInterval(() => {
    void flushActivityQueue(false);
  }, FLUSH_INTERVAL_MS);

  return () => {
    window.removeEventListener('pointerdown', onInteract);
    window.removeEventListener('keydown', onInteract);
    window.removeEventListener('scroll', onInteract);
    window.removeEventListener('touchstart', onInteract);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    void flushActivityQueue(true);
  };
}
