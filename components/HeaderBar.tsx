'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  getModuleByTabId,
  getCobrosSubmoduleByTabId,
  getHerramientasSubmoduleByTabId,
  getScannerSubmoduleByTabId,
  getManifiestosTibSubmoduleByTabId,
  hasModuleAccess,
  type UserAccessContext,
} from '@/lib/navigation/registry';
import { confirmDialog } from '@/lib/dialog';
import { SistemaAmexLogo } from '@/components/ui/SistemaAmexLogo';
import { AppleThemeSwitch } from '@/components/ui/AppleThemeSwitch';
import { useTheme } from '@/components/providers/ThemeProvider';

interface HeaderBarProps {
  currentUser?: (UserAccessContext & { nombre?: string; rol?: string; email?: string }) | null;
  activeTab?: string;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onLogout?: () => void;
  onNavigateHome?: () => void;
  onNavigateToConfig?: () => void;
  onOpenSearch?: () => void;
  isDesktopPinned?: boolean;
  isDesktopPeeking?: boolean;
  onDesktopMenuEnter?: () => void;
  onDesktopMenuLeave?: () => void;
  onDesktopMenuClick?: () => void;
}

const PORTAL_CLIENTES_URL = 'https://clientes.sistemaamexcourier.online';

function padModuleNumber(num?: number): string {
  if (!num) return '';
  return String(num).padStart(2, '0');
}

function resolveActiveModuleInfo(activeTab?: string): { code: string; title: string; shortLabel: string } | null {
  if (!activeTab) return null;

  const directModule = getModuleByTabId(activeTab);
  if (directModule) {
    const cleanTitle = directModule.label.replace(/^\d+\.\s*/, '');
    return {
      code: padModuleNumber(directModule.number),
      title: cleanTitle,
      shortLabel: directModule.shortLabel,
    };
  }

  if (activeTab === 'clientes-360') {
    return { code: '05', title: 'Clientes 360°', shortLabel: 'Clientes' };
  }

  const cobrosSub = getCobrosSubmoduleByTabId(activeTab);
  if (cobrosSub) {
    return {
      code: '04',
      title: `Cobros / ${cobrosSub.shortLabel}`,
      shortLabel: cobrosSub.shortLabel,
    };
  }

  const scannerSub = getScannerSubmoduleByTabId(activeTab);
  if (scannerSub) {
    return {
      code: '06',
      title: `Escáner / ${scannerSub.shortLabel}`,
      shortLabel: scannerSub.shortLabel,
    };
  }

  const manifiestoSub = getManifiestosTibSubmoduleByTabId(activeTab);
  if (manifiestoSub) {
    return {
      code: '17',
      title: `Manifiestos TIB / ${manifiestoSub.shortLabel}`,
      shortLabel: manifiestoSub.shortLabel,
    };
  }

  const herramientasSub = getHerramientasSubmoduleByTabId(activeTab);
  if (herramientasSub) {
    return {
      code: '19',
      title: `Herramientas / ${herramientasSub.shortLabel}`,
      shortLabel: herramientasSub.shortLabel,
    };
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
  onOpenSearch,
  isDesktopPinned = false,
  isDesktopPeeking = false,
  onDesktopMenuEnter,
  onDesktopMenuLeave,
  onDesktopMenuClick,
}: HeaderBarProps) {
  const { isDark } = useTheme();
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
      <div className="sap-brand header-bar-brand">
        <button
          type="button"
          className={`header-menu-btn ${!isSidebarCollapsed ? 'is-mobile-open' : ''} ${isDesktopPinned ? 'is-pinned' : ''} ${isDesktopPeeking ? 'is-peeking' : ''}`}
          onMouseEnter={onDesktopMenuEnter}
          onMouseLeave={onDesktopMenuLeave}
          title={isDesktopPinned ? 'Contraer menú lateral (Ctrl+B)' : 'Expandir menú lateral (Ctrl+B)'}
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
          <span className="hm-icon-mobile" aria-hidden="true">
            {isSidebarCollapsed ? <Menu size={16} strokeWidth={1.9} /> : <X size={16} strokeWidth={1.9} />}
          </span>
          <span className="hm-icon-desktop" aria-hidden="true">
            {isDesktopPinned ? (
              <PanelLeftClose size={16} strokeWidth={1.75} />
            ) : (
              <PanelLeftOpen size={16} strokeWidth={1.75} />
            )}
          </span>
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
          <SistemaAmexLogo
            variant="responsive"
            tone={isDark ? 'on-dark' : 'on-light'}
            className="header-sistema-logo"
          />
        </button>

        {activeModule && (
          <>
            <div className="header-module-crumb" aria-label={`Módulo actual: ${activeModule.code} ${activeModule.title}`}>
              <ChevronRight size={13} strokeWidth={1.75} className="header-module-crumb__sep" aria-hidden="true" />
              <span className="header-module-crumb__pill" title={`${activeModule.code} · ${activeModule.title}`}>
                <span className="header-module-crumb__label">{activeModule.title}</span>
              </span>
            </div>
            <span className="header-module-mobile-title" title={`${activeModule.code} ${activeModule.title}`}>
              <span>{activeModule.shortLabel}</span>
            </span>
          </>
        )}
      </div>

      {/* Derecha: Búsqueda rápida + Tema Oscuro/Claro + Usuario */}
      <div className="header-bar-actions">
        {onOpenSearch && (
          <button
            type="button"
            className="header-search-trigger"
            onClick={onOpenSearch}
            title="Buscar módulos y submódulos (Ctrl+K)"
            aria-label="Buscar módulos y submódulos"
          >
            <Search size={14} strokeWidth={1.8} className="header-search-trigger__icon" aria-hidden="true" />
            <span className="header-search-trigger__text">Buscar…</span>
            <kbd className="header-search-trigger__kbd" aria-hidden="true">Ctrl K</kbd>
          </button>
        )}
        <AppleThemeSwitch />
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
              </span>
              <span className="header-user-pill__name">{displayName}</span>
              <ChevronDown size={13} strokeWidth={1.75} className="header-user-pill__chevron" aria-hidden="true" />
            </button>

            {isUserMenuOpen && (
              <div className="header-user-menu" role="menu" aria-label="Menú de usuario">
                <div className="header-user-menu__profile">
                  <div className="header-user-menu__avatar-wrap" aria-hidden="true">
                    <div className="header-user-menu__avatar">{initial}</div>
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

                <div className="header-user-menu__list">
                  <a
                    href={PORTAL_CLIENTES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    className="header-user-menu__item"
                    onClick={() => setIsUserMenuOpen(false)}
                  >
                    <span className="header-user-menu__icon" aria-hidden="true">
                      <Globe size={14} strokeWidth={1.75} />
                    </span>
                    <span className="header-user-menu__item-text">Portal de Clientes</span>
                    <ExternalLink size={12} strokeWidth={1.75} className="header-user-menu__ext" aria-hidden="true" />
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
                      <span className="header-user-menu__icon" aria-hidden="true">
                        <SlidersHorizontal size={14} strokeWidth={1.75} />
                      </span>
                      <span className="header-user-menu__item-text">Configuración General</span>
                    </button>
                  )}
                </div>

                <div className="header-user-menu__divider" />

                <div className="header-user-menu__list">
                  <button
                    type="button"
                    role="menuitem"
                    className="header-user-menu__item header-user-menu__item--danger"
                    onClick={() => void handleLogoutClick()}
                  >
                    <span className="header-user-menu__icon header-user-menu__icon--danger" aria-hidden="true">
                      <LogOut size={14} strokeWidth={1.75} />
                    </span>
                    <span className="header-user-menu__item-text">Cerrar sesión</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

export default React.memo(HeaderBar);
