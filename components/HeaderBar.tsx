'use client';

import React from 'react';

interface HeaderBarProps {
  currentUser?: { nombre: string; rol: string } | null;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onLogout?: () => void;
  isDesktopPinned?: boolean;
  onToggleDesktopPin?: () => void;
  onDesktopMouseEnter?: () => void;
  onDesktopMouseLeave?: () => void;
}

export default function HeaderBar({
  isSidebarCollapsed,
  onToggleSidebar,
  isDesktopPinned = false,
  onToggleDesktopPin,
  onDesktopMouseEnter,
  onDesktopMouseLeave,
}: HeaderBarProps) {
  return (
    <header
      className="sap-header header-bar-container"
      onMouseEnter={onDesktopMouseEnter}
      onMouseLeave={onDesktopMouseLeave}
    >
      <div className="sap-brand header-bar-brand">
        <button
          type="button"
          className="header-sidebar-toggle"
          onClick={onToggleSidebar}
          style={{
            background: isSidebarCollapsed ? 'rgba(255,255,255,0.08)' : 'rgba(37, 99, 235, 0.4)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: 'white',
            cursor: 'pointer',
            fontSize: '15px',
            width: '32px',
            height: '32px',
            borderRadius: '6px',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'all 0.15s ease'
          }}
          aria-label={isSidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
        >
          <i className={`fa-solid ${isSidebarCollapsed ? 'fa-bars' : 'fa-xmark'}`}></i>
        </button>
        <div className="header-brand-content" title="Sistema Amex Courier">
          <img
            src="/images/logo-amex-clean.png"
            alt="AMEX Courier"
            className="header-brand-logo"
          />
          <span className="header-brand-divider" aria-hidden="true" />
          <span className="header-brand-text">
            Sistema Amex Courier
          </span>
        </div>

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
    </header>
  );
}
