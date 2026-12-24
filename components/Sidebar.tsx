'use client';

import React from 'react';
import { hasModuleAccess, SYSTEM_MODULES, type UserAccessContext } from '@/lib/navigation/registry';

interface SidebarProps {
  activeTab: string;
  isSidebarCollapsed: boolean;
  onSelectTab: (tab: string) => void;
  onCloseSidebar?: () => void;
  currentUser?: (UserAccessContext & { nombre?: string; email?: string }) | null;
  isDesktopPinned?: boolean;
  onToggleDesktopPin?: () => void;
  onDesktopMouseEnter?: () => void;
  onDesktopMouseLeave?: () => void;
}

function Sidebar({
  activeTab,
  isSidebarCollapsed,
  onSelectTab,
  onCloseSidebar,
  currentUser,
  isDesktopPinned = false,
  onToggleDesktopPin,
  onDesktopMouseEnter,
  onDesktopMouseLeave
}: SidebarProps) {
  const isScannerActive = activeTab === 'mobile-scanner' || activeTab.startsWith('scanner-');
  const [isScannerOpen, setIsScannerOpen] = React.useState(isScannerActive);

  const isCobrosActive = activeTab === 'fico-cobros' || activeTab === 'cobros-diario' || activeTab === 'cobros-armar-planilla';
  const [isCobrosOpen, setIsCobrosOpen] = React.useState(isCobrosActive);

  React.useEffect(() => {
    if (isScannerActive) {
      setIsScannerOpen(true);
    } else {
      setIsScannerOpen(false);
    }
  }, [isScannerActive]);

  React.useEffect(() => {
    if (isCobrosActive) {
      setIsCobrosOpen(true);
    } else {
      setIsCobrosOpen(false);
    }
  }, [isCobrosActive]);

  const navItem = (tab: string, icon: string, label: string) => {
    const isActive = activeTab === tab || (tab === 'directorio-clientes' && activeTab === 'clientes-360');
    return (
      <div
        key={tab}
        className={`nav-item ${isActive ? 'active' : ''}`}
        onClick={() => {
          setIsScannerOpen(false);
          setIsCobrosOpen(false);
          onSelectTab(tab);
        }}
        role="button"
        tabIndex={0}
        style={{
          borderRadius: '8px',
          padding: '10px 14px',
          fontSize: '13px',
          fontWeight: isActive ? 800 : 600,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          cursor: 'pointer',
          transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
          background: isActive ? 'linear-gradient(90deg, rgba(37, 99, 235, 0.25) 0%, rgba(37, 99, 235, 0.1) 100%)' : 'transparent',
          borderLeft: isActive ? '3.5px solid #38bdf8' : '3.5px solid transparent',
          color: isActive ? '#ffffff' : '#cbd5e1'
        }}
      >
        <i className={icon} style={{ width: '18px', textAlign: 'center', color: isActive ? '#38bdf8' : '#94a3b8' }}></i>
        <span style={{ flex: 1 }}>{label}</span>
        {tab === 'auditoria' && isAdmin && riskCount24h > 0 && (
          <span
            title={`${riskCount24h} evento(s) de riesgo en las últimas 24h`}
            style={{
              background: '#ef4444',
              color: '#ffffff',
              fontSize: '10px',
              fontWeight: 900,
              padding: '1px 6px',
              borderRadius: '999px',
              lineHeight: '15px',
            }}
          >
            {riskCount24h > 99 ? '99+' : riskCount24h}
          </span>
        )}
      </div>
    );
  };

  const navSubItem = (tab: string, icon: string, label: string, accentColor: string) => {
    const isSubActive =
      activeTab === tab ||
      (tab === 'scanner-slotting' && activeTab === 'mobile-scanner') ||
      (tab === 'cobros-diario' && activeTab === 'fico-cobros');
    return (
      <div
        key={tab}
        className={`nav-sub-item ${isSubActive ? 'active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onSelectTab(tab);
        }}
        role="button"
        tabIndex={0}
        style={{
          borderRadius: '6px',
          padding: '7px 10px',
          fontSize: '12px',
          fontWeight: isSubActive ? 800 : 600,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          cursor: 'pointer',
          transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
          background: isSubActive ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
          borderLeft: isSubActive ? `3px solid ${accentColor}` : '3px solid transparent',
          color: isSubActive ? '#ffffff' : '#94a3b8'
        }}
        onMouseEnter={(e) => {
          if (!isSubActive) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
        }}
        onMouseLeave={(e) => {
          if (!isSubActive) e.currentTarget.style.background = 'transparent';
        }}
      >
        <i className={icon} style={{ width: '15px', textAlign: 'center', color: isSubActive ? accentColor : '#64748b', fontSize: '11px' }}></i>
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      </div>
    );
  };

  const hasAnyAccess = currentUser ? SYSTEM_MODULES.some(m => hasModuleAccess(currentUser, m.tabId)) : true;

  const isAdmin = Boolean(
    currentUser?.isAdmin ||
    ['admin', 'administrador'].includes(String(currentUser?.rol || '').trim().toLowerCase())
  );

  const [riskCount24h, setRiskCount24h] = React.useState(0);

  React.useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    const loadRisk = async () => {
      try {
        const res = await fetch('/api/auditoria?view=risk_summary', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active) setRiskCount24h(Number(data.riskCount24h || 0));
      } catch {
        // silencioso
      }
    };
    void loadRisk();
    const timer = setInterval(() => void loadRisk(), 120_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAdmin]);

  return (
    <nav
      className={`sap-sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}
      aria-label="Menú principal de Operaciones y Almacenes"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}
      onMouseEnter={onDesktopMouseEnter}
      onMouseLeave={onDesktopMouseLeave}
    >
      {/* Encabezado Móvil con Botón Cerrar (Oculto en PC vía CSS) */}
      <div className="sidebar-mobile-header">
        <span style={{ fontSize: '13px', fontWeight: 900, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <img
            src="/images/logo-amex-clean.png"
            alt="AMEX Courier"
            style={{ height: '20px', width: 'auto', objectFit: 'contain' }}
          />
          <span>SISTEMA AMEX COURIER</span>
        </span>
        <button
          type="button"
          className="sidebar-mobile-close-btn"
          onClick={onCloseSidebar}
          style={{
            background: 'rgba(255, 255, 255, 0.12)',
            border: 'none',
            color: '#f8fafc',
            width: '32px',
            height: '32px',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '15px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          aria-label="Cerrar panel de módulos"
        >
          ✕
        </button>
      </div>

      {/* ÁREA SCROLLABLE: TÍTULO Y MÓDULOS DEL SISTEMA */}
      <div
        className="sidebar-scroll-area"
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '8px 10px 8px 12px',
            background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.28) 0%, rgba(30, 64, 175, 0.28) 100%)',
            border: '1.5px solid rgba(59, 130, 246, 0.5)',
            borderRadius: '8px',
            color: '#ffffff',
            fontWeight: 900,
            fontSize: '11.5px',
            letterSpacing: '0.5px',
            marginBottom: '8px',
            textTransform: 'uppercase',
            boxShadow: '0 2px 8px rgba(37, 99, 235, 0.15)'
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fa-solid fa-boxes-stacked" style={{ color: '#38bdf8' }}></i> Módulos del Sistema
          </span>
          {onToggleDesktopPin && (
            <button
              type="button"
              className={`desktop-sidebar-pin-btn ${isDesktopPinned ? 'pinned' : ''}`}
              onClick={onToggleDesktopPin}
              title={
                isDesktopPinned
                  ? 'Auto-ocultar barra lateral (Ctrl+B)'
                  : 'Fijar barra lateral abierta (Ctrl+B)'
              }
              aria-label={
                isDesktopPinned
                  ? 'Auto-ocultar barra lateral'
                  : 'Fijar barra lateral abierta'
              }
              aria-pressed={isDesktopPinned}
            >
              <i className="fa-solid fa-thumbtack" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* SUBMÓDULOS EN ORDEN OPERATIVO FILTRADOS POR PERMISOS */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          {hasModuleAccess(currentUser, 'dashboard') &&
            navItem(
              'dashboard',
              isAdmin ? 'fa-solid fa-chart-pie' : 'fa-solid fa-house-laptop',
              isAdmin ? '1. Panel Operativo' : '1. Mi Estación de Trabajo'
            )}
          {hasModuleAccess(currentUser, 'live-sheets') && navItem('live-sheets', 'fa-solid fa-table-list', '2. Amex Excel')}
          {hasModuleAccess(currentUser, 'mm-lince') && navItem('mm-lince', 'fa-solid fa-boxes-stacked', '3. Inventario')}
          {/* MÓDULO 4: COBROS CON SUBMÓDULOS DESPLEGABLES */}
          {hasModuleAccess(currentUser, 'fico-cobros') && (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div
                className={`nav-item ${isCobrosActive ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCobrosOpen(prev => !prev);
                }}
                role="button"
                tabIndex={0}
                style={{
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '13px',
                  fontWeight: isCobrosActive ? 800 : 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
                  background: isCobrosActive ? 'linear-gradient(90deg, rgba(16, 185, 129, 0.25) 0%, rgba(16, 185, 129, 0.1) 100%)' : 'transparent',
                  borderLeft: isCobrosActive ? '3.5px solid #10b981' : '3.5px solid transparent',
                  color: isCobrosActive ? '#ffffff' : '#cbd5e1'
                }}
              >
                <i className="fa-solid fa-receipt" style={{ width: '18px', textAlign: 'center', color: isCobrosActive ? '#10b981' : '#94a3b8' }}></i>
                <span style={{ flex: 1 }}>4. Cobros</span>
                <i
                  className="fa-solid fa-chevron-down"
                  style={{
                    fontSize: '10.5px',
                    color: isCobrosActive ? '#10b981' : '#64748b',
                    transition: 'transform 0.2s ease',
                    transform: isCobrosOpen ? 'rotate(180deg)' : 'rotate(0deg)'
                  }}
                />
              </div>

              {/* Submódulos Desplegables Verticales */}
              {isCobrosOpen && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    paddingLeft: '12px',
                    marginTop: '3px',
                    marginBottom: '4px',
                    borderLeft: '2px solid rgba(16, 185, 129, 0.3)',
                    marginLeft: '20px'
                  }}
                >
                  {navSubItem('cobros-diario', 'fa-solid fa-receipt', '4.1 💵 Cobros', '#10b981')}
                  {navSubItem('cobros-armar-planilla', 'fa-solid fa-file-excel', '4.2 📋 Armar Planilla', '#38bdf8')}
                </div>
              )}
            </div>
          )}
          {hasModuleAccess(currentUser, 'directorio-clientes') && navItem('directorio-clientes', 'fa-solid fa-users', '5. Directorio de Clientes')}

          {/* MÓDULO 6: ESCÁNER DE CÓDIGOS CON SUBMÓDULOS DESPLEGABLES */}
          {hasModuleAccess(currentUser, 'scanner') && (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div
                className={`nav-item ${isScannerActive ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsScannerOpen(prev => !prev);
                }}
                role="button"
                tabIndex={0}
                style={{
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '13px',
                  fontWeight: isScannerActive ? 800 : 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
                  background: isScannerActive ? 'linear-gradient(90deg, rgba(37, 99, 235, 0.25) 0%, rgba(37, 99, 235, 0.1) 100%)' : 'transparent',
                  borderLeft: isScannerActive ? '3.5px solid #38bdf8' : '3.5px solid transparent',
                  color: isScannerActive ? '#ffffff' : '#cbd5e1'
                }}
              >
                <i className="fa-solid fa-barcode" style={{ width: '18px', textAlign: 'center', color: isScannerActive ? '#38bdf8' : '#94a3b8' }}></i>
                <span style={{ flex: 1 }}>6. Escáner de Códigos</span>
                <i
                  className="fa-solid fa-chevron-down"
                  style={{
                    fontSize: '10.5px',
                    color: isScannerActive ? '#38bdf8' : '#64748b',
                    transition: 'transform 0.2s ease',
                    transform: isScannerOpen ? 'rotate(180deg)' : 'rotate(0deg)'
                  }}
                />
              </div>

              {/* Submódulos Desplegables Verticales */}
              {isScannerOpen && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    paddingLeft: '12px',
                    marginTop: '3px',
                    marginBottom: '4px',
                    borderLeft: '2px solid rgba(56, 189, 248, 0.3)',
                    marginLeft: '20px'
                  }}
                >
                  {navSubItem('scanner-slotting', 'fa-solid fa-layer-group', '6.1 📦 Asignar Anaquel', '#38bdf8')}
                  {navSubItem('scanner-lookup', 'fa-solid fa-magnifying-glass-location', '6.2 🔍 Localizar 360°', '#4ade80')}
                  {navSubItem('scanner-delivery', 'fa-solid fa-truck-fast', '6.3 🚚 Despachar', '#c084fc')}
                  {navSubItem('scanner-relocate', 'fa-solid fa-right-left', '6.4 🔄 Reasignar Ubicación', '#fb923c')}
                  {navSubItem('scanner-masivo', 'fa-solid fa-file-excel', '6.5 📋 Asignación Masiva', '#10b981')}
                </div>
              )}
            </div>
          )}

          {hasModuleAccess(currentUser, 'dni-matrix') && navItem('dni-matrix', 'fa-solid fa-id-card', '7. Procesador de DNI')}
          {hasModuleAccess(currentUser, 'rotulos-a4') && navItem('rotulos-a4', 'fa-solid fa-tags', '8. Rótulos Agencias')}
          {hasModuleAccess(currentUser, 'boletas-shalom') && navItem('boletas-shalom', 'fa-solid fa-receipt', '9. Boletas Shalom')}
          {hasModuleAccess(currentUser, 'formato-entrega') && navItem('formato-entrega', 'fa-solid fa-file-signature', '10. Formato de Entrega')}
          {hasModuleAccess(currentUser, 'invoices-usa') && navItem('invoices-usa', 'fa-solid fa-file-invoice-dollar', '11. Facturas / Invoices USA')}
          {hasModuleAccess(currentUser, 'info-amex') && navItem('info-amex', 'fa-solid fa-photo-film', '12. Info Imágenes AMEX')}
          {hasModuleAccess(currentUser, 'completar-inventario') && navItem('completar-inventario', 'fa-solid fa-cloud-arrow-up', '13. Subir Archivos TIB')}
          {hasModuleAccess(currentUser, 'auditoria') && navItem('auditoria', 'fa-solid fa-shield-halved', '14. Auditoría & Gobernanza')}
          {hasModuleAccess(currentUser, 'admin-usuarios') && navItem('admin-usuarios', 'fa-solid fa-user-gear', '15. Gestión de Usuarios')}
          {hasModuleAccess(currentUser, 'despacho-rutas') && navItem('despacho-rutas', 'fa-solid fa-route', '16. Rutas & Despacho Chofer')}
          {hasModuleAccess(currentUser, 'manifiestos-tib') && navItem('manifiestos-tib', 'fa-solid fa-file-invoice', '17. Manifiestos TIB')}
          {hasModuleAccess(currentUser, 'configuracion') && navItem('configuracion', 'fa-solid fa-gears', '18. Configuración General')}
          {hasModuleAccess(currentUser, 'herramientas') && navItem('herramientas', 'fa-solid fa-screwdriver-wrench', '19. Herramientas')}

          {currentUser && !hasAnyAccess && (
            <div style={{ padding: '24px 14px', textAlign: 'center', color: '#94a3b8', fontSize: '12px' }}>
              <i className="fa-solid fa-shield-halved" style={{ fontSize: '24px', color: '#f59e0b', marginBottom: '8px', display: 'block' }}></i>
              <strong style={{ color: '#f8fafc', display: 'block', marginBottom: '4px' }}>Sin módulos asignados</strong>
              <span>Tu usuario no tiene módulos activos asignados. Contacta al Administrador.</span>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}

export default React.memo(Sidebar);
