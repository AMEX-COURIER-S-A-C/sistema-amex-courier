/**
 * Registro Central de Módulos y Navegación del Sistema AMEX Courier
 * 
 * Centraliza la definición de tabs, submódulos, rutas canónicas,
 * metadatos de iconos, categorías y matriz de permisos para mantener
 * cohesión en Sidebar, Header, Mobile Nav y sincronización de URL.
 */

export interface SubmoduleMetadata {
  id: string;
  tabId: string;
  label: string;
  shortLabel: string;
  path: string;
  icon: string;
  accentColor: string;
}

export interface ModuleMetadata {
  id: string;
  tabId: string;
  number: number;
  label: string;
  shortLabel: string;
  path: string;
  icon: string;
  category: 'operaciones' | 'documentacion' | 'sistema';
  submodules?: SubmoduleMetadata[];
  allowedRoles?: string[];
  permissionKey: string;
  permissionAliases?: string[];
}

export const SCANNER_SUBMODULES: SubmoduleMetadata[] = [
  {
    id: 'slotting',
    tabId: 'scanner-slotting',
    label: '6.1 Asignar Anaquel',
    shortLabel: 'Asignar Anaquel',
    path: '/escaner/asignar',
    icon: 'fa-solid fa-layer-group',
    accentColor: '#1e40af'
  },
  {
    id: 'lookup',
    tabId: 'scanner-lookup',
    label: '6.2 Localizar 360°',
    shortLabel: 'Localizar 360°',
    path: '/escaner/localizar',
    icon: 'fa-solid fa-magnifying-glass-location',
    accentColor: '#15803d'
  },
  {
    id: 'delivery',
    tabId: 'scanner-delivery',
    label: '6.3 Despachar',
    shortLabel: 'Despachar',
    path: '/escaner/despachar',
    icon: 'fa-solid fa-truck-fast',
    accentColor: '#475569'
  },
  {
    id: 'relocate',
    tabId: 'scanner-relocate',
    label: '6.4 Reasignar Ubicación',
    shortLabel: 'Reasignar Ubicación',
    path: '/escaner/reasignar',
    icon: 'fa-solid fa-right-left',
    accentColor: '#b45309'
  },
  {
    id: 'masivo',
    tabId: 'scanner-masivo',
    label: '6.5 Asignación Masiva',
    shortLabel: 'Asignación Masiva',
    path: '/escaner/masivo',
    icon: 'fa-solid fa-file-excel',
    accentColor: '#15803d'
  }
];

export const COBROS_SUBMODULES: SubmoduleMetadata[] = [
  {
    id: 'diario',
    tabId: 'cobros-diario',
    label: '4.1 Cobros',
    shortLabel: 'Cobros',
    path: '/cobros/diario',
    icon: 'fa-solid fa-receipt',
    accentColor: '#15803d'
  },
  {
    id: 'armar-planilla',
    tabId: 'cobros-armar-planilla',
    label: '4.2 Armar Planilla',
    shortLabel: 'Armar Planilla',
    path: '/cobros/armar-planilla',
    icon: 'fa-solid fa-file-excel',
    accentColor: '#1e40af'
  },
  {
    id: 'rapidos',
    tabId: 'cobros-rapidos',
    label: '4.3 Cobros Rápidos',
    shortLabel: 'Cobros Rápidos',
    path: '/cobros/rapidos',
    icon: 'fa-solid fa-bolt',
    accentColor: '#0f766e'
  }
];

export const MANIFIESTOS_TIB_SUBMODULES: SubmoduleMetadata[] = [
  {
    id: 'extractor',
    tabId: 'manifiestos-tib',
    label: '17.1 Digitalizador',
    shortLabel: 'Digitalizador',
    path: '/manifiestos-tib',
    icon: 'fa-solid fa-file-invoice',
    accentColor: '#1e40af'
  },
  {
    id: 'historial',
    tabId: 'manifiestos-tib-historial',
    label: '17.2 Historial & Auditoría',
    shortLabel: 'Historial',
    path: '/manifiestos-tib/historial',
    icon: 'fa-solid fa-clock-rotate-left',
    accentColor: '#475569'
  }
];

export const CONTROL_MIAMI_SUBMODULES: SubmoduleMetadata[] = [
  {
    id: 'recepcion',
    tabId: 'control-miami',
    label: '20.1 Recepción y Paquetes',
    shortLabel: 'Recepción y Paquetes',
    path: '/control-miami',
    icon: 'fa-solid fa-tower-broadcast',
    accentColor: '#059669'
  },
  {
    id: 'analitica',
    tabId: 'control-miami-analitica',
    label: '20.2 Analítica Avanzada',
    shortLabel: 'Analítica Avanzada',
    path: '/control-miami/analitica',
    icon: 'fa-solid fa-chart-column',
    accentColor: '#2563eb'
  }
];

export const HERRAMIENTAS_SUBMODULES: SubmoduleMetadata[] = [
  {
    id: 'separador',
    tabId: 'herramientas-separador',
    label: '19.1 Separador de WRs',
    shortLabel: 'Separador de WRs',
    path: '/herramientas/separador',
    icon: 'fa-solid fa-table-rows',
    accentColor: '#0284c7'
  },
  {
    id: 'comparador',
    tabId: 'herramientas-comparador',
    label: '19.2 Comparador de WRs',
    shortLabel: 'Comparador de WRs',
    path: '/herramientas/comparador',
    icon: 'fa-solid fa-code-compare',
    accentColor: '#0f766e'
  }
];

export const SYSTEM_MODULES: ModuleMetadata[] = [
  {
    id: 'dashboard',
    tabId: 'dashboard',
    number: 1,
    label: '1. Panel Operativo',
    shortLabel: 'Panel',
    path: '/dashboard',
    icon: 'fa-solid fa-chart-pie',
    category: 'operaciones',
    permissionKey: 'dashboard',
    permissionAliases: ['panel']
  },
  {
    id: 'live-sheets',
    tabId: 'live-sheets',
    number: 2,
    label: '2. Amex Excel',
    shortLabel: 'Excel',
    path: '/amex-excel',
    icon: 'fa-solid fa-table-list',
    category: 'operaciones',
    permissionKey: 'live_sheets',
    permissionAliases: ['live-sheets', 'excel']
  },
  {
    id: 'mm-lince',
    tabId: 'mm-lince',
    number: 3,
    label: '3. Inventario',
    shortLabel: 'Inventario',
    path: '/inventario',
    icon: 'fa-solid fa-boxes-stacked',
    category: 'operaciones',
    permissionKey: 'inventario',
    permissionAliases: ['mm-lince', 'mm_lince', 'mm-inventory']
  },
  {
    id: 'fico-cobros',
    tabId: 'fico-cobros',
    number: 4,
    label: '4. Cobros',
    shortLabel: 'Cobros',
    path: '/cobros',
    icon: 'fa-solid fa-receipt',
    category: 'operaciones',
    permissionKey: 'cobros',
    permissionAliases: ['fico-cobros', 'fico_cobros', 'cobros-diario', 'cobros-armar-planilla', 'cobros-rapidos'],
    submodules: COBROS_SUBMODULES
  },
  {
    id: 'directorio-clientes',
    tabId: 'directorio-clientes',
    number: 5,
    label: '5. Directorio de Clientes',
    shortLabel: 'Clientes',
    path: '/directorio-clientes',
    icon: 'fa-solid fa-users',
    category: 'operaciones',
    permissionKey: 'directorio_clientes',
    permissionAliases: ['directorio-clientes', 'clientes', 'clientes-360']
  },
  {
    id: 'scanner',
    tabId: 'mobile-scanner',
    number: 6,
    label: '6. Escáner de Códigos',
    shortLabel: 'Escáner',
    path: '/escaner',
    icon: 'fa-solid fa-barcode',
    category: 'operaciones',
    permissionKey: 'scanner',
    permissionAliases: ['escaner', 'mobile-scanner', 'mobile_scanner'],
    submodules: SCANNER_SUBMODULES
  },
  {
    id: 'dni-matrix',
    tabId: 'dni-matrix',
    number: 7,
    label: '7. Procesador de DNI',
    shortLabel: 'Matriz DNI',
    path: '/matriz-dni',
    icon: 'fa-solid fa-id-card',
    category: 'documentacion',
    permissionKey: 'dni_matrix',
    permissionAliases: ['dni-matrix']
  },
  {
    id: 'rotulos-a4',
    tabId: 'rotulos-a4',
    number: 8,
    label: '8. Rótulos Agencias',
    shortLabel: 'Rótulos A4',
    path: '/rotulos',
    icon: 'fa-solid fa-tags',
    category: 'documentacion',
    permissionKey: 'rotulos',
    permissionAliases: ['rotulos-a4', 'rotulos_a4']
  },
  {
    id: 'boletas-shalom',
    tabId: 'boletas-shalom',
    number: 9,
    label: '9. Boletas Shalom',
    shortLabel: 'Boletas Shalom',
    path: '/boletas-shalom',
    icon: 'fa-solid fa-receipt',
    category: 'documentacion',
    permissionKey: 'boletas_shalom',
    permissionAliases: ['boletas-shalom']
  },
  {
    id: 'formato-entrega',
    tabId: 'formato-entrega',
    number: 10,
    label: '10. Formato de Entrega',
    shortLabel: 'Acta Entrega',
    path: '/formato-entrega',
    icon: 'fa-solid fa-file-signature',
    category: 'documentacion',
    permissionKey: 'formato_entrega',
    permissionAliases: ['formato-entrega']
  },
  {
    id: 'invoices-usa',
    tabId: 'invoices-usa',
    number: 11,
    label: '11. Facturas / Invoices USA',
    shortLabel: 'Invoices USA',
    path: '/invoices-usa',
    icon: 'fa-solid fa-file-invoice-dollar',
    category: 'documentacion',
    permissionKey: 'invoices',
    permissionAliases: ['invoices-usa', 'invoices_usa']
  },
  {
    id: 'info-amex',
    tabId: 'info-amex',
    number: 12,
    label: '12. Info Imágenes AMEX',
    shortLabel: 'Info Imágenes',
    path: '/info-amex',
    icon: 'fa-solid fa-photo-film',
    category: 'sistema',
    permissionKey: 'info_amex',
    permissionAliases: ['info-amex']
  },
  {
    id: 'completar-inventario',
    tabId: 'completar-inventario',
    number: 13,
    label: '13. Subir Archivos TIB',
    shortLabel: 'Archivos TIB',
    path: '/completar-inventario',
    icon: 'fa-solid fa-cloud-arrow-up',
    category: 'sistema',
    permissionKey: 'completar_inventario',
    permissionAliases: ['completar-inventario', 'completar_tib', 'completar-tib', 'subir-tib', 'subir_tib']
  },
  {
    id: 'auditoria',
    tabId: 'auditoria',
    number: 14,
    label: '14. Auditoría & Gobernanza',
    shortLabel: 'Auditoría',
    path: '/auditoria',
    icon: 'fa-solid fa-shield-halved',
    category: 'sistema',
    permissionKey: 'auditoria',
    permissionAliases: []
  },
  {
    id: 'admin-usuarios',
    tabId: 'admin-usuarios',
    number: 15,
    label: '15. Gestión de Usuarios',
    shortLabel: 'Usuarios',
    path: '/admin-usuarios',
    icon: 'fa-solid fa-user-gear',
    category: 'sistema',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN', 'ADMINISTRADOR', 'GERENTE GENERAL', 'GERENTE_GENERAL'],
    permissionKey: 'admin_usuarios',
    permissionAliases: ['admin-usuarios', 'usuarios']
  },
  {
    id: 'despacho-rutas',
    tabId: 'despacho-rutas',
    number: 16,
    label: '16. Rutas & Despacho Chofer',
    shortLabel: 'Despacho Chofer',
    path: '/despacho-rutas',
    icon: 'fa-solid fa-route',
    category: 'operaciones',
    permissionKey: 'despacho_rutas',
    permissionAliases: ['despacho-rutas']
  },
  {
    id: 'manifiestos-tib',
    tabId: 'manifiestos-tib',
    number: 17,
    label: '17. Manifiestos TIB',
    shortLabel: 'Manifiestos TIB',
    path: '/manifiestos-tib',
    icon: 'fa-solid fa-file-invoice',
    category: 'documentacion',
    permissionKey: 'manifiestos_tib',
    permissionAliases: ['manifiestos-tib', 'manifiestos', 'manifiestos-tib-historial'],
    submodules: MANIFIESTOS_TIB_SUBMODULES
  },
  {
    id: 'configuracion',
    tabId: 'configuracion',
    number: 18,
    label: '18. Configuración General',
    shortLabel: 'Configuración',
    path: '/configuracion',
    icon: 'fa-solid fa-gears',
    category: 'sistema',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN', 'ADMINISTRADOR'],
    permissionKey: 'configuracion',
    permissionAliases: ['configuracion-general', 'config']
  },
  {
    id: 'herramientas',
    tabId: 'herramientas',
    number: 19,
    label: '19. Herramientas',
    shortLabel: 'Herramientas',
    path: '/herramientas',
    icon: 'fa-solid fa-screwdriver-wrench',
    category: 'sistema',
    permissionKey: 'herramientas',
    permissionAliases: ['tools', 'separador-wr', 'separador-wrs', 'comparador-wr', 'comparador-wrs', 'herramientas-separador', 'herramientas-comparador'],
    submodules: HERRAMIENTAS_SUBMODULES
  },
  {
    id: 'control-miami',
    tabId: 'control-miami',
    number: 20,
    label: '20. Control Miami',
    shortLabel: 'Control Miami',
    path: '/control-miami',
    icon: 'fa-solid fa-tower-broadcast',
    category: 'operaciones',
    allowedRoles: ['ADMIN', 'SUPER_ADMIN', 'ADMINISTRADOR', 'GERENTE GENERAL', 'GERENTE_GENERAL'],
    permissionKey: 'control_miami',
    permissionAliases: ['control-miami', 'control-miami-analitica', 'radar-miami', 'recepcion-miami', 'manifiestos-tib-miami'],
    submodules: CONTROL_MIAMI_SUBMODULES
  }
];

export function getModuleByTabId(tabId: string): ModuleMetadata | undefined {
  return SYSTEM_MODULES.find(m => m.tabId === tabId);
}

export function getScannerSubmoduleByTabId(tabId: string): SubmoduleMetadata | undefined {
  return SCANNER_SUBMODULES.find(s => s.tabId === tabId);
}

export function getScannerSubmoduleById(id: string): SubmoduleMetadata | undefined {
  return SCANNER_SUBMODULES.find(s => s.id === id);
}

export function getCobrosSubmoduleByTabId(tabId: string): SubmoduleMetadata | undefined {
  return COBROS_SUBMODULES.find(s => s.tabId === tabId);
}

export function getCobrosSubmoduleById(id: string): SubmoduleMetadata | undefined {
  return COBROS_SUBMODULES.find(s => s.id === id);
}

export function getManifiestosTibSubmoduleByTabId(tabId: string): SubmoduleMetadata | undefined {
  return MANIFIESTOS_TIB_SUBMODULES.find(s => s.tabId === tabId);
}

export function getManifiestosTibSubmoduleById(id: string): SubmoduleMetadata | undefined {
  return MANIFIESTOS_TIB_SUBMODULES.find(s => s.id === id);
}

export function getControlMiamiSubmoduleByTabId(tabId: string): SubmoduleMetadata | undefined {
  return CONTROL_MIAMI_SUBMODULES.find(s => s.tabId === tabId);
}

export function getControlMiamiSubmoduleById(id: string): SubmoduleMetadata | undefined {
  return CONTROL_MIAMI_SUBMODULES.find(s => s.id === id);
}

export function getHerramientasSubmoduleByTabId(tabId: string): SubmoduleMetadata | undefined {
  return HERRAMIENTAS_SUBMODULES.find(s => s.tabId === tabId);
}

export function getHerramientasSubmoduleById(id: string): SubmoduleMetadata | undefined {
  return HERRAMIENTAS_SUBMODULES.find(s => s.id === id);
}

export interface UserAccessContext {
  rol?: string;
  isAdmin?: boolean;
  permisos?: Record<string, unknown>;
}

/**
 * Evalúa si un usuario tiene autorización para acceder a una pestaña o módulo específico.
 * Soporta roles administradores globales, mapeo de submódulos y matrices de permisos booleanas/objetos.
 */
export function hasModuleAccess(
  user: UserAccessContext | null | undefined,
  tabOrModuleId: string
): boolean {
  if (!user) return false;

  // 1. Roles administradores siempre tienen acceso completo a todos los módulos
  const roleName = String(user.rol || '').trim().toLowerCase();
  if (user.isAdmin || roleName === 'admin' || roleName === 'administrador') {
    return true;
  }

  // 1b. Control Miami (Módulo 20) habilitado por defecto para Gerencia General
  const isControlMiamiRequest =
    tabOrModuleId === 'control-miami' ||
    tabOrModuleId === 'control-miami-analitica' ||
    tabOrModuleId === 'control_miami' ||
    tabOrModuleId === 'manifiestos-tib-miami' ||
    tabOrModuleId === 'radar-miami' ||
    tabOrModuleId === 'recepcion-miami' ||
    tabOrModuleId.startsWith('control-miami-');

  if (
    isControlMiamiRequest &&
    (roleName === 'gerente general' || roleName === 'gerente_general')
  ) {
    return true;
  }

  // 2. Si no hay permisos configurados o es un objeto vacío
  const permisos = user.permisos;
  if (!permisos || typeof permisos !== 'object' || Object.keys(permisos).length === 0) {
    return false;
  }

  // 3. El dashboard es el home adaptativo del sistema:
  // - Administradores acceden al Panel Operativo Global
  // - Operadores acceden a "Mi Estación de Trabajo" (OperatorHubTab)
  if (tabOrModuleId === 'dashboard') {
    return true;
  }

  // 4. Normalizar si se trata de un tab del escáner o cobros
  const isCobrosTab =
    tabOrModuleId === 'cobros' ||
    tabOrModuleId === 'fico-cobros' ||
    tabOrModuleId === 'cobros-diario' ||
    tabOrModuleId === 'cobros-armar-planilla' ||
    tabOrModuleId === 'cobros-rapidos' ||
    tabOrModuleId.startsWith('cobros-');

  const isScannerTab =
    tabOrModuleId === 'scanner' ||
    tabOrModuleId === 'mobile-scanner' ||
    tabOrModuleId.startsWith('scanner-');

  const isHerramientasTab =
    tabOrModuleId === 'herramientas' ||
    tabOrModuleId === 'herramientas-separador' ||
    tabOrModuleId === 'herramientas-comparador' ||
    tabOrModuleId.startsWith('herramientas-');

  const isControlMiamiTab =
    tabOrModuleId === 'control-miami' ||
    tabOrModuleId === 'control-miami-analitica' ||
    tabOrModuleId === 'control_miami' ||
    tabOrModuleId === 'manifiestos-tib-miami' ||
    tabOrModuleId === 'radar-miami' ||
    tabOrModuleId === 'recepcion-miami' ||
    tabOrModuleId.startsWith('control-miami-');

  // Buscar el módulo al que corresponde la pestaña
  const targetModule = SYSTEM_MODULES.find(
    m =>
      m.id === tabOrModuleId ||
      m.tabId === tabOrModuleId ||
      (m.submodules && m.submodules.some(s => s.tabId === tabOrModuleId || s.id === tabOrModuleId)) ||
      m.permissionKey === tabOrModuleId ||
      (m.permissionAliases && m.permissionAliases.includes(tabOrModuleId))
  );

  // Módulos administrativos: restringidos a admin a menos que se otorgue explícitamente
  if (
    (targetModule?.id === 'admin-usuarios' || tabOrModuleId === 'admin-usuarios') &&
    !user.isAdmin &&
    roleName !== 'admin' &&
    roleName !== 'administrador' &&
    roleName !== 'gerente general' &&
    roleName !== 'gerente_general'
  ) {
    const adminVal = permisos['admin_usuarios'] ?? permisos['admin-usuarios'] ?? permisos['usuarios'];
    if (adminVal !== true && !(typeof adminVal === 'object' && (adminVal as Record<string, unknown>)?.ver === true)) {
      return false;
    }
  }

  if (
    (targetModule?.id === 'configuracion' || tabOrModuleId === 'configuracion') &&
    !user.isAdmin &&
    roleName !== 'admin' &&
    roleName !== 'administrador'
  ) {
    const configVal = permisos['configuracion'] ?? permisos['configuracion_general'];
    if (configVal !== true && !(typeof configVal === 'object' && (configVal as Record<string, unknown>)?.ver === true)) {
      return false;
    }
  }

  if (
    (targetModule?.id === 'control-miami' || isControlMiamiTab) &&
    !user.isAdmin &&
    roleName !== 'admin' &&
    roleName !== 'administrador' &&
    roleName !== 'gerente general' &&
    roleName !== 'gerente_general'
  ) {
    const miamiVal = permisos['control_miami'] ?? permisos['control-miami'] ?? permisos['radar-miami'] ?? permisos['recepcion-miami'];
    if (miamiVal !== true && !(typeof miamiVal === 'object' && (miamiVal as Record<string, unknown>)?.ver === true)) {
      return false;
    }
  }

  // Reunir todas las claves posibles de permiso a verificar
  const keysToCheck: string[] = [];
  if (isCobrosTab) {
    keysToCheck.push('cobros', 'fico-cobros', 'cobros-diario', 'cobros-armar-planilla', 'cobros-rapidos');
  }
  if (isScannerTab) {
    keysToCheck.push('scanner', 'escaner', 'mobile-scanner', 'mobile_scanner');
  }
  if (isHerramientasTab) {
    keysToCheck.push('herramientas', 'herramientas-separador', 'herramientas-comparador', 'tools', 'separador-wr', 'comparador-wr');
  }
  if (isControlMiamiTab) {
    keysToCheck.push('control_miami', 'control-miami', 'control-miami-analitica', 'radar-miami', 'recepcion-miami', 'manifiestos-tib-miami');
  }
  if (targetModule) {
    keysToCheck.push(targetModule.permissionKey);
    if (targetModule.permissionAliases) {
      keysToCheck.push(...targetModule.permissionAliases);
    }
    keysToCheck.push(targetModule.id, targetModule.tabId);
  } else {
    keysToCheck.push(tabOrModuleId);
  }

  // Evaluar si alguna de las claves está autorizada
  for (const k of keysToCheck) {
    if (k in permisos) {
      const val = permisos[k];
      if (typeof val === 'boolean') {
        return val;
      }
      if (typeof val === 'object' && val !== null) {
        const obj = val as Record<string, unknown>;
        if (typeof obj.ver === 'boolean') return obj.ver;
        return Object.values(obj).some(v => v === true);
      }
    }
  }

  return false;
}

export type PermissionAction = 'ver' | 'crear' | 'editar' | 'eliminar' | 'exportar';

export interface ModulePermissionActions {
  ver: boolean;
  crear: boolean;
  editar: boolean;
  eliminar: boolean;
  exportar: boolean;
}

/**
 * Evalúa si un usuario tiene permiso para realizar una acción específica (ver, crear, editar, eliminar, exportar)
 * en un módulo determinado.
 */
export function hasModuleAction(
  user: UserAccessContext | null | undefined,
  tabOrModuleId: string,
  action: PermissionAction = 'ver'
): boolean {
  if (!user) return false;

  const roleName = String(user.rol || '').trim().toLowerCase();
  // Administradores globales siempre tienen permiso total para todas las acciones
  if (user.isAdmin || roleName === 'admin' || roleName === 'administrador') {
    return true;
  }

  // Si no tiene acceso al módulo, no puede realizar ninguna acción
  if (!hasModuleAccess(user, tabOrModuleId)) {
    return false;
  }

  // Si solo se consulta visibilidad ('ver'), y hasModuleAccess es true, conceder
  if (action === 'ver') {
    return true;
  }

  const permisos = user.permisos;
  if (!permisos || typeof permisos !== 'object') {
    return false;
  }

  // Buscar módulo correspondiente
  const isCobrosTab =
    tabOrModuleId === 'cobros' ||
    tabOrModuleId === 'fico-cobros' ||
    tabOrModuleId === 'cobros-diario' ||
    tabOrModuleId === 'cobros-armar-planilla' ||
    tabOrModuleId === 'cobros-rapidos' ||
    tabOrModuleId.startsWith('cobros-');

  const isScannerTab =
    tabOrModuleId === 'scanner' ||
    tabOrModuleId === 'mobile-scanner' ||
    tabOrModuleId.startsWith('scanner-');

  const isHerramientasTab =
    tabOrModuleId === 'herramientas' ||
    tabOrModuleId === 'herramientas-separador' ||
    tabOrModuleId === 'herramientas-comparador' ||
    tabOrModuleId.startsWith('herramientas-');

  const isControlMiamiTab =
    tabOrModuleId === 'control-miami' ||
    tabOrModuleId === 'control-miami-analitica' ||
    tabOrModuleId === 'control_miami' ||
    tabOrModuleId === 'manifiestos-tib-miami' ||
    tabOrModuleId === 'radar-miami' ||
    tabOrModuleId === 'recepcion-miami' ||
    tabOrModuleId.startsWith('control-miami-');

  if (
    isControlMiamiTab &&
    (roleName === 'gerente general' || roleName === 'gerente_general')
  ) {
    return true;
  }

  const targetModule = SYSTEM_MODULES.find(
    m =>
      m.id === tabOrModuleId ||
      m.tabId === tabOrModuleId ||
      (m.submodules && m.submodules.some(s => s.tabId === tabOrModuleId || s.id === tabOrModuleId)) ||
      m.permissionKey === tabOrModuleId ||
      (m.permissionAliases && m.permissionAliases.includes(tabOrModuleId))
  );

  const keysToCheck: string[] = [];
  if (isCobrosTab) {
    keysToCheck.push('cobros', 'fico-cobros', 'cobros-diario', 'cobros-armar-planilla', 'cobros-rapidos');
  }
  if (isScannerTab) {
    keysToCheck.push('scanner', 'escaner', 'mobile-scanner', 'mobile_scanner');
  }
  if (isHerramientasTab) {
    keysToCheck.push('herramientas', 'herramientas-separador', 'herramientas-comparador', 'tools', 'separador-wr', 'comparador-wr');
  }
  if (isControlMiamiTab) {
    keysToCheck.push('control_miami', 'control-miami', 'control-miami-analitica', 'radar-miami', 'recepcion-miami', 'manifiestos-tib-miami');
  }
  if (targetModule) {
    keysToCheck.push(targetModule.permissionKey);
    if (targetModule.permissionAliases) {
      keysToCheck.push(...targetModule.permissionAliases);
    }
    keysToCheck.push(targetModule.id, targetModule.tabId);
  } else {
    keysToCheck.push(tabOrModuleId);
  }

  for (const k of keysToCheck) {
    if (k in permisos) {
      const val = permisos[k];
      if (typeof val === 'boolean') {
        // En formato booleano legacy, si el módulo está habilitado, tiene todas las acciones
        return val;
      }
      if (typeof val === 'object' && val !== null) {
        const obj = val as Record<string, unknown>;
        return Boolean(obj[action]);
      }
    }
  }

  return false;
}

/**
 * Retorna la lista de módulos del sistema permitidos para el usuario actual.
 */
export function getAvailableModulesForUser(
  user: UserAccessContext | null | undefined
): ModuleMetadata[] {
  if (!user) return [];
  return SYSTEM_MODULES.filter(m => hasModuleAccess(user, m.tabId));
}

/**
 * Retorna la primera pestaña autorizada a la que puede navegar el usuario.
 */
export function getFirstAvailableTab(
  user: UserAccessContext | null | undefined
): string {
  if (!user) return 'dashboard';
  const available = getAvailableModulesForUser(user);
  if (available.length > 0) {
    // Si tiene acceso al escáner pero su tabId es mobile-scanner, retornar su primer submódulo o mobile-scanner
    return available[0].tabId;
  }
  return 'dashboard';
}
