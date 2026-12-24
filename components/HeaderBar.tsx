'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  getModuleByTabId,
  getCobrosSubmoduleByTabId,
  getScannerSubmoduleByTabId,
  getManifiestosTibSubmoduleByTabId,
  hasModuleAccess,
  type UserAccessContext,
} from '@/lib/navigation/registry';
import { confirmDialog } from '@/lib/dialog';

interface HeaderBarProps {
  currentUser?: (UserAccessContext & { nombre?: string; rol?: string; email?: string }) | null;
  activeTab?: string;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onLogout?: () => void;
  onNavigateHome?: () => void;
  onNavigateToConfig?: () => void;
  isDesktopPinned?: boolean;
  isDesktopPeeking?: boolean;
  onDesktopMenuEnter?: () => void;
  onDesktopMenuLeave?: () => void;
  onDesktopMenuClick?: () => void;
}

const PORTAL_CLIENTES_URL = 'https://clientes.sistemaamexcourier.online';

function resolveActiveModuleInfo(activeTab?: string): { label: string; shortLabel: string; icon: string } | null {
  if (!activeTab) return null;

  const directModule = getModuleByTabId(activeTab);
  if (directModule) {
    return { label: directModule.label, shortLabel: directModule.shortLabel, icon: directModule.icon };
  }

  if (activeTab === 'clientes-360') {
    return { label: '5. Clientes 360°', shortLabel: 'Clientes 360°', icon: 'fa-solid fa-address-book' };
  }

  const cobrosSub = getCobrosSubmoduleByTabId(activeTab);
  if (cobrosSub) {
    return { label: `4. Cobros · ${cobrosSub.label}`, shortLabel: cobrosSub.shortLabel, icon: 'fa-solid fa-file-invoice-dollar' };
  }

  const scannerSub = getScannerSubmoduleByTabId(activeTab);
  if (scannerSub) {
    return { label: `6. Escáner · ${scannerSub.label}`, shortLabel: scannerSub.shortLabel, icon: 'fa-solid fa-barcode' };
  }

  const manifiestoSub = getManifiestosTibSubmoduleByTabId(activeTab);
  if (manifiestoSub) {
    return { label: `Manifiestos TIB · ${manifiestoSub.label}`, shortLabel: manifiestoSub.shortLabel, icon: 'fa-solid fa-file-invoice' };
  }

  return null;
}

function HeaderBar({
  currentUser,
  activeTab,
  isSidebarCollapsed,
  onToggleSidebar,
  onLogout,
  onNavigateHome,
  onNavigateToConfig,
  isDesktopPinned = false,
  isDesktopPeeking = false,
  onDesktopMenuEnter,
  onDesktopMenuLeave,
  onDesktopMenuClick,
}: HeaderBarProps) {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeModule = resolveActiveModuleInfo(activeTab);
  const displayName = (currentUser?.nombre || 'Usuario AMEX').trim();
  const initial = displayName.charAt(0).toUpperCase() || 'A';
  const fullRole = (currentUser?.rol || 'Operador Logístico').trim();
  const canOpenConfig = Boolean(
    currentUser && onNavigateToConfig && hasModuleAccess(currentUser, 'configuracion')
  );

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleUserMouseEnter = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) return;
    clearCloseTimer();
    setIsUserMenuOpen(true);
  };

  const handleUserMouseLeave = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) return;
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsUserMenuOpen(false);
    }, 170);
  };

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen]);

  const handleLogoutClick = async () => {
    setIsUserMenuOpen(false);
    const confirmed = await confirmDialog({
      title: 'Cerrar sesión',
      message: '¿Estás seguro de que deseas cerrar tu sesión en el sistema?',
      confirmText: 'Cerrar sesión',
      cancelText: 'Permanecer',
      variant: 'danger',
    });
    if (confirmed) {
      onLogout?.();
    }
  };

  return (
    <header className="sap-header header-bar-container">
      {/* Izquierda: Menú ☰ (solo móvil) + Marca AMEX + Módulo actual */}
      <div className="sap-brand header-bar-brand">
        <button
          type="button"
          className={`header-menu-btn ${!isSidebarCollapsed ? 'is-mobile-open' : ''} ${isDesktopPinned ? 'is-pinned' : ''} ${isDesktopPeeking ? 'is-peeking' : ''}`}
          onMouseEnter={onDesktopMenuEnter}
          onMouseLeave={onDesktopMenuLeave}
          title="Menú de módulos (Ctrl+B para fijar)"
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth > 768 && onDesktopMenuClick) {
              onDesktopMenuClick();
            } else {
              onToggleSidebar();
            }
          }}
          aria-label={isSidebarCollapsed ? 'Abrir menú de módulos' : 'Cerrar menú de módulos'}
          aria-expanded={!isSidebarCollapsed}
        >
          <i
            className={`fa-solid hm-icon-mobile ${isSidebarCollapsed ? 'fa-bars' : 'fa-xmark'}`}
            aria-hidden="true"
          />
          <i
            className={`fa-solid hm-icon-desktop ${isDesktopPeeking || isDesktopPinned ? 'fa-xmark' : 'fa-bars'}`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          className="header-brand-content"
          onClick={onNavigateHome}
          title="Sistema Amex Courier"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: onNavigateHome ? 'pointer' : 'default',
          }}
        >
          <img
            src="/images/logo-amex-clean.png"
            alt="AMEX Courier"
            className="header-brand-logo"
          />
          <span className="header-brand-divider" aria-hidden="true" />
          <span className="header-brand-text">Sistema Amex Courier</span>
        </button>

        {activeModule && (
          <>
            <div className="header-module-crumb" aria-label={`Módulo actual: ${activeModule.label}`}>
              <i className="fa-solid fa-chevron-right header-module-crumb__sep" aria-hidden="true" />
              <span className="header-module-crumb__pill">
                <i className={activeModule.icon} aria-hidden="true" />
                <span className="header-module-crumb__label">{activeModule.label}</span>
              </span>
            </div>
            <span className="header-module-mobile-title" title={activeModule.label}>
              <i className={activeModule.icon} aria-hidden="true" />
              <span>{activeModule.shortLabel}</span>
            </span>
          </>
        )}
      </div>

      {/* Derecha: Disparador minimalista de usuario + Menú desplegable blanco editorial */}
      {currentUser && (
        <div
          ref={userMenuRef}
          className="header-user-dropdown"
          onMouseEnter={handleUserMouseEnter}
          onMouseLeave={handleUserMouseLeave}
        >
          <button
            type="button"
            className={`header-user-pill ${isUserMenuOpen ? 'is-open' : ''}`}
            onClick={() => setIsUserMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isUserMenuOpen}
            title={`${displayName} · ${fullRole}`}
          >
            <span className="header-user-pill__avatar-wrap" aria-hidden="true">
              <span className="header-user-pill__avatar">{initial}</span>
              <span className="header-user-pill__status" />
            </span>
            <span className="header-user-pill__name">{displayName}</span>
            <i
              className="fa-solid fa-chevron-down header-user-pill__chevron"
              aria-hidden="true"
            />
          </button>

          {isUserMenuOpen && (
            <div className="header-user-menu" role="menu" aria-label="Menú de usuario">
              {/* Perfil */}
              <div className="header-user-menu__profile">
                <div className="header-user-menu__avatar-wrap" aria-hidden="true">
                  <div className="header-user-menu__avatar">{initial}</div>
                  <span className="header-user-menu__status" />
                </div>
                <div className="header-user-menu__meta">
                  <div className="header-user-menu__name" title={displayName}>
                    {displayName}
                  </div>
                  {currentUser.email && (
                    <div className="header-user-menu__email" title={currentUser.email}>
                      {currentUser.email}
                    </div>
                  )}
                  <span className="header-user-menu__role-badge">{fullRole}</span>
                </div>
              </div>

              <div className="header-user-menu__divider" />

              {/* Acciones limpias alineadas a la izquierda */}
              <div className="header-user-menu__list">
                <a
                  href={PORTAL_CLIENTES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  className="header-user-menu__item"
                  onClick={() => setIsUserMenuOpen(false)}
                >
                  <span className="header-user-menu__icon header-user-menu__icon--emerald" aria-hidden="true">
                    <i className="fa-solid fa-globe" />
                  </span>
                  <span className="header-user-menu__item-text">Portal de Clientes</span>
                  <i className="fa-solid fa-arrow-up-right-from-square header-user-menu__ext" aria-hidden="true" />
                </a>

                {canOpenConfig && (
                  <button
                    type="button"
                    role="menuitem"
                    className="header-user-menu__item"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onNavigateToConfig?.();
                    }}
                  >
                    <span className="header-user-menu__icon header-user-menu__icon--slate" aria-hidden="true">
                      <i className="fa-solid fa-sliders" />
                    </span>
                    <span className="header-user-menu__item-text">Configuración General</span>
                  </button>
                )}
              </div>

              <div className="header-user-menu__divider" />

              {/* Cierre de sesión */}
              <div className="header-user-menu__list">
                <button
                  type="button"
                  role="menuitem"
                  className="header-user-menu__item header-user-menu__item--danger"
                  onClick={() => void handleLogoutClick()}
                >
                  <span className="header-user-menu__icon header-user-menu__icon--danger" aria-hidden="true">
                    <i className="fa-solid fa-right-from-bracket" />
                  </span>
                  <span className="header-user-menu__item-text">Cerrar sesión</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

export default React.memo(HeaderBar);
