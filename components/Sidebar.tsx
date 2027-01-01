'use client';

import React from 'react';
import {
  Boxes,
  ChevronDown,
  CloudUpload,
  FileSignature,
  FileSpreadsheet,
  FileText,
  IdCard,
  Images,
  LayoutDashboard,
  Radio,
  Receipt,
  Route,
  ScanBarcode,
  Settings,
  ShieldCheck,
  Tag,
  Ticket,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  COBROS_SUBMODULES,
  CONTROL_MIAMI_SUBMODULES,
  HERRAMIENTAS_SUBMODULES,
  SCANNER_SUBMODULES,
  SYSTEM_MODULES,
  hasModuleAccess,
  type UserAccessContext,
} from '@/lib/navigation/registry';
import { useRiskSummaryBadge } from '@/features/auditoria/hooks/useRiskSummaryBadge';
import { SistemaAmexLogo } from '@/components/ui/SistemaAmexLogo';
import { useTheme } from '@/components/providers/ThemeProvider';

interface SidebarProps {
  activeTab: string;
  isSidebarCollapsed: boolean;
  onSelectTab: (tab: string) => void;
  onCloseSidebar?: () => void;
  currentUser?: (UserAccessContext & { nombre?: string; email?: string }) | null;
  isDesktopPinned?: boolean;
  isDesktopPeeking?: boolean;
  onToggleDesktopPin?: () => void;
  onDesktopMouseEnter?: () => void;
  onDesktopMouseLeave?: () => void;
}

interface SidebarNavEntry {
  tabId: string;
  code: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  subGroup?: 'cobros' | 'scanner' | 'herramientas' | 'controlMiami';
}

interface SidebarSection {
  id: string;
  title: string;
  items: SidebarNavEntry[];
}

const SIDEBAR_SECTIONS: SidebarSection[] = [
  {
    id: 'operaciones',
    title: 'Operaciones',
    items: [
      { tabId: 'dashboard', code: '01', label: 'Panel Operativo', icon: LayoutDashboard },
      { tabId: 'live-sheets', code: '02', label: 'Amex Excel', icon: FileSpreadsheet },
      { tabId: 'mm-lince', code: '03', label: 'Inventario', icon: Boxes },
      { tabId: 'mobile-scanner', code: '06', label: 'Escáner de Códigos', icon: ScanBarcode, subGroup: 'scanner' },
      { tabId: 'despacho-rutas', code: '16', label: 'Rutas & Chofer', icon: Route },
      { tabId: 'manifiestos-tib', code: '17', label: 'Manifiestos TIB', icon: FileText },
      { tabId: 'control-miami', code: '20', label: 'Control Miami', icon: Radio, subGroup: 'controlMiami' },
      { tabId: 'herramientas', code: '19', label: 'Herramientas', icon: Wrench, subGroup: 'herramientas' },
      { tabId: 'info-amex', code: '12', label: 'Info Imágenes AMEX', icon: Images },
      { tabId: 'completar-inventario', code: '13', label: 'Subir Archivos TIB', icon: CloudUpload },
    ],
  },
  {
    id: 'comercial',
    title: 'Comercial & Cobros',
    items: [
      { tabId: 'fico-cobros', code: '04', label: 'Cobros', icon: Receipt, subGroup: 'cobros' },
      { tabId: 'directorio-clientes', code: '05', label: 'Directorio de Clientes', icon: Users },
    ],
  },
  {
    id: 'documentacion',
    title: 'Documentación',
    items: [
      { tabId: 'dni-matrix', code: '07', label: 'Procesador de DNI', icon: IdCard },
      { tabId: 'rotulos-a4', code: '08', label: 'Rótulos Agencias', icon: Tag },
      { tabId: 'boletas-shalom', code: '09', label: 'Boletas Shalom', icon: Ticket },
      { tabId: 'formato-entrega', code: '10', label: 'Formato de Entrega', icon: FileSignature },
      { tabId: 'invoices-usa', code: '11', label: 'Facturas / Invoices USA', icon: FileText },
    ],
  },
  {
    id: 'sistema',
    title: 'Sistema & Soporte',
    items: [
      { tabId: 'auditoria', code: '14', label: 'Auditoría & Gobernanza', icon: ShieldCheck },
      { tabId: 'admin-usuarios', code: '15', label: 'Gestión de Usuarios', icon: UserCog },
      { tabId: 'configuracion', code: '18', label: 'Configuración General', icon: Settings },
    ],
  },
];

function Sidebar({
  activeTab,
  isSidebarCollapsed,
  onSelectTab,
  onCloseSidebar,
  currentUser,
  isDesktopPinned = false,
  isDesktopPeeking = false,
  onDesktopMouseEnter,
  onDesktopMouseLeave,
}: SidebarProps) {
  const { isDark } = useTheme();
  const isScannerActive = activeTab === 'mobile-scanner' || activeTab.startsWith('scanner-');
  const [isScannerOpen, setIsScannerOpen] = React.useState(isScannerActive);

  const isCobrosActive =
    activeTab === 'fico-cobros' || activeTab === 'cobros-diario' || activeTab === 'cobros-armar-planilla';
  const [isCobrosOpen, setIsCobrosOpen] = React.useState(isCobrosActive);

  const isHerramientasActive =
    activeTab === 'herramientas' ||
    activeTab === 'herramientas-separador' ||
    activeTab === 'herramientas-comparador';
  const [isHerramientasOpen, setIsHerramientasOpen] = React.useState(isHerramientasActive);

  const isControlMiamiActive =
    activeTab === 'control-miami' ||
    activeTab === 'control-miami-analitica';
  const [isControlMiamiOpen, setIsControlMiamiOpen] = React.useState(isControlMiamiActive);

  React.useEffect(() => {
    setIsScannerOpen(isScannerActive);
  }, [isScannerActive]);

  React.useEffect(() => {
    setIsCobrosOpen(isCobrosActive);
  }, [isCobrosActive]);

  React.useEffect(() => {
    setIsHerramientasOpen(isHerramientasActive);
  }, [isHerramientasActive]);

  React.useEffect(() => {
    setIsControlMiamiOpen(isControlMiamiActive);
  }, [isControlMiamiActive]);

  const isAdmin = Boolean(
    currentUser?.isAdmin ||
      ['admin', 'administrador'].includes(String(currentUser?.rol || '').trim().toLowerCase())
  );

  const riskCount24h = useRiskSummaryBadge(isAdmin);
  const hasAnyAccess = currentUser
    ? SYSTEM_MODULES.some((m) => hasModuleAccess(currentUser, m.tabId))
    : true;

  const isRailMode = !isDesktopPinned && !isDesktopPeeking;

  const handleEntryClick = (entry: SidebarNavEntry) => {
    if (entry.subGroup === 'cobros') {
      if (isRailMode) {
        onSelectTab('cobros-diario');
      } else {
        setIsCobrosOpen((prev) => !prev);
      }
      return;
    }
    if (entry.subGroup === 'scanner') {
      if (isRailMode) {
        onSelectTab('scanner-slotting');
      } else {
        setIsScannerOpen((prev) => !prev);
      }
      return;
    }
    if (entry.subGroup === 'herramientas') {
      if (isRailMode) {
        onSelectTab('herramientas-separador');
      } else {
        setIsHerramientasOpen((prev) => !prev);
      }
      return;
    }
    if (entry.subGroup === 'controlMiami') {
      if (isRailMode) {
        onSelectTab('control-miami');
      } else {
        setIsControlMiamiOpen((prev) => !prev);
      }
      return;
    }
    setIsScannerOpen(false);
    setIsCobrosOpen(false);
    setIsHerramientasOpen(false);
    setIsControlMiamiOpen(false);
    onSelectTab(entry.tabId);
  };

  return (
    <nav
      className={`sap-sidebar ${isSidebarCollapsed ? 'collapsed' : ''} ${isDesktopPinned ? 'is-expanded' : 'is-rail'} ${isDesktopPeeking ? 'is-peeking' : ''}`}
      aria-label="Menú principal de módulos"
      onMouseEnter={onDesktopMouseEnter}
      onMouseLeave={onDesktopMouseLeave}
    >
      {/* Encabezado Móvil */}
      <div className="sidebar-mobile-header">
        <span className="sidebar-mobile-brand">
          <SistemaAmexLogo variant="full" tone={isDark ? 'on-dark' : 'on-light'} height={23} />
        </span>
        <button
          type="button"
          className="sidebar-mobile-close-btn"
          onClick={onCloseSidebar}
          aria-label="Cerrar panel de módulos"
        >
          <X size={16} strokeWidth={2} />
        </button>
      </div>

      {/* ÁREA SCROLLABLE: 4 SECCIONES LÓGICAS */}
      <div className="sidebar-scroll-area">
        {SIDEBAR_SECTIONS.map((section) => {
          const visibleItems = section.items.filter((item) =>
            hasModuleAccess(currentUser, item.tabId)
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={section.id} className={`sidebar-section sidebar-section--${section.id}`}>
              <div className="sidebar-section-title" aria-hidden="true">
                {section.title}
              </div>
              <div className="sidebar-section-divider" aria-hidden="true" />

              <div className="sidebar-section-list">
                {visibleItems.map((entry) => {
                  const Icon = entry.icon;
                  const resolvedLabel =
                    entry.tabId === 'dashboard' && !isAdmin
                      ? 'Mi Estación de Trabajo'
                      : entry.label;
                  const isActive =
                    activeTab === entry.tabId ||
                    (entry.tabId === 'directorio-clientes' && activeTab === 'clientes-360') ||
                    (entry.tabId === 'mm-lince' && activeTab === 'mm-inventory') ||
                    (entry.tabId === 'invoices-usa' && activeTab === 'invoices') ||
                    (entry.subGroup === 'cobros' && isCobrosActive) ||
                    (entry.subGroup === 'scanner' && isScannerActive) ||
                    (entry.subGroup === 'herramientas' && isHerramientasActive) ||
                    (entry.subGroup === 'controlMiami' && isControlMiamiActive);

                  const isGroupOpen =
                    entry.subGroup === 'cobros'
                      ? isCobrosOpen
                      : entry.subGroup === 'scanner'
                        ? isScannerOpen
                        : entry.subGroup === 'herramientas'
                          ? isHerramientasOpen
                          : entry.subGroup === 'controlMiami'
                            ? isControlMiamiOpen
                          : false;

                  return (
                    <div key={entry.tabId} className="sidebar-entry-wrap">
                      <button
                        type="button"
                        className={`sidebar-nav-btn ${isActive ? 'is-active' : ''}`}
                        onClick={() => handleEntryClick(entry)}
                        title={`${entry.code} · ${resolvedLabel}`}
                        aria-current={isActive ? 'page' : undefined}
                        aria-expanded={entry.subGroup ? isGroupOpen : undefined}
                      >
                        <Icon size={16} strokeWidth={1.75} className={`sidebar-nav-btn__icon sidebar-nav-btn__icon--${section.id}`} />
                        <span className="sidebar-nav-btn__label">{resolvedLabel}</span>
                        {entry.tabId === 'auditoria' && isAdmin && riskCount24h > 0 && (
                          <span
                            className="sidebar-nav-btn__risk"
                            title={`${riskCount24h} evento(s) de riesgo en las últimas 24h`}
                          >
                            {riskCount24h > 99 ? '99+' : riskCount24h}
                          </span>
                        )}
                        {entry.subGroup && (
                          <ChevronDown
                            size={13}
                            strokeWidth={1.75}
                            className={`sidebar-nav-btn__chevron ${isGroupOpen ? 'is-open' : ''}`}
                          />
                        )}
                      </button>

                      {/* Submódulos de Cobros */}
                      {entry.subGroup === 'cobros' && isCobrosOpen && (
                        <div className="sidebar-sublist">
                          {COBROS_SUBMODULES.map((sub, idx) => {
                            const isSubActive =
                              activeTab === sub.tabId ||
                              (sub.tabId === 'cobros-diario' && activeTab === 'fico-cobros');
                            return (
                              <button
                                key={sub.tabId}
                                type="button"
                                className={`sidebar-sub-btn ${isSubActive ? 'is-active' : ''}`}
                                title={`04.${idx + 1} · ${sub.shortLabel}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTab(sub.tabId);
                                }}
                              >
                                <span className="sidebar-sub-btn__label">{sub.shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Submódulos de Escáner */}
                      {entry.subGroup === 'scanner' && isScannerOpen && (
                        <div className="sidebar-sublist">
                          {SCANNER_SUBMODULES.map((sub, idx) => {
                            const isSubActive =
                              activeTab === sub.tabId ||
                              (sub.tabId === 'scanner-slotting' && activeTab === 'mobile-scanner');
                            return (
                              <button
                                key={sub.tabId}
                                type="button"
                                className={`sidebar-sub-btn ${isSubActive ? 'is-active' : ''}`}
                                title={`06.${idx + 1} · ${sub.shortLabel}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTab(sub.tabId);
                                }}
                              >
                                <span className="sidebar-sub-btn__label">{sub.shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Submódulos de Herramientas */}
                      {entry.subGroup === 'herramientas' && isHerramientasOpen && (
                        <div className="sidebar-sublist">
                          {HERRAMIENTAS_SUBMODULES.map((sub, idx) => {
                            const isSubActive =
                              activeTab === sub.tabId ||
                              (sub.tabId === 'herramientas-separador' && activeTab === 'herramientas');
                            return (
                              <button
                                key={sub.tabId}
                                type="button"
                                className={`sidebar-sub-btn ${isSubActive ? 'is-active' : ''}`}
                                title={`19.${idx + 1} · ${sub.shortLabel}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTab(sub.tabId);
                                }}
                              >
                                <span className="sidebar-sub-btn__label">{sub.shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Submódulos de Control Miami */}
                      {entry.subGroup === 'controlMiami' && isControlMiamiOpen && (
                        <div className="sidebar-sublist">
                          {CONTROL_MIAMI_SUBMODULES.map((sub, idx) => {
                            const isSubActive = activeTab === sub.tabId;
                            return (
                              <button
                                key={sub.tabId}
                                type="button"
                                className={`sidebar-sub-btn ${isSubActive ? 'is-active' : ''}`}
                                title={`20.${idx + 1} · ${sub.shortLabel}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectTab(sub.tabId);
                                }}
                              >
                                <span className="sidebar-sub-btn__label">{sub.shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {currentUser && !hasAnyAccess && (
          <div className="sidebar-empty-access">
            <ShieldCheck size={20} strokeWidth={1.75} />
            <strong>Sin módulos asignados</strong>
            <span>Tu usuario no tiene permisos activos. Contacta al Administrador.</span>
          </div>
        )}
      </div>
    </nav>
  );
}

export default React.memo(Sidebar);
