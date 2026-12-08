'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import BottomSheet from './BottomSheet';

export interface ActionMenuItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  onClick: () => void;
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  disabled?: boolean;
  badge?: string;
  hidden?: boolean;
}

export interface ActionMenuProps {
  items: ActionMenuItem[];
  label?: string;
  icon?: React.ReactNode;
  sheetTitle?: string;
  tone?: 'light' | 'dark';
  align?: 'left' | 'right';
  triggerClassName?: string;
  ariaLabel?: string;
}

/**
 * Menú de acciones secundarias adaptativo:
 * - Escritorio (> 768px): popover desplegable accesible junto al botón.
 * - Móvil (<= 768px): BottomSheet táctil con filas de mínimo 48px para operar con una mano.
 */
export default function ActionMenu({
  items,
  label,
  icon,
  sheetTitle = 'Acciones disponibles',
  tone = 'light',
  align = 'right',
  triggerClassName = '',
  ariaLabel = 'Abrir menú de acciones',
}: ActionMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter((item) => !item.hidden);

  useEffect(() => {
    if (!isOpen) return;
    if (isMobileViewport) return;

    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, isMobileViewport]);

  if (visibleItems.length === 0) return null;

  const handleToggle = () => {
    if (typeof window !== 'undefined') {
      setIsMobileViewport(window.innerWidth <= 768);
    }
    setIsOpen((prev) => !prev);
  };

  const handleItemClick = (item: ActionMenuItem) => {
    if (item.disabled) return;
    setIsOpen(false);
    item.onClick();
  };

  return (
    <div ref={containerRef} className="amex-action-menu">
      <button
        type="button"
        onClick={handleToggle}
        className={`amex-action-menu__trigger ${!label ? 'amex-action-menu__trigger--icon' : ''} ${triggerClassName}`.trim()}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
      >
        {icon ?? <MoreVertical size={17} strokeWidth={2.2} aria-hidden="true" />}
        {label && <span>{label}</span>}
      </button>

      {isOpen && !isMobileViewport && (
        <div
          className={`amex-action-menu__popover amex-action-menu__popover--${tone} amex-action-menu__popover--${align}`}
          role="menu"
        >
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => handleItemClick(item)}
              className={`amex-action-menu__item amex-action-menu__item--${item.variant || 'default'}`}
            >
              {item.icon && <span className="amex-action-menu__item-icon">{item.icon}</span>}
              <span className="amex-action-menu__item-text">
                <span>{item.label}</span>
                {item.description && (
                  <small className="amex-action-menu__item-desc">{item.description}</small>
                )}
              </span>
              {item.badge && <span className="amex-action-menu__item-badge">{item.badge}</span>}
            </button>
          ))}
        </div>
      )}

      <BottomSheet
        isOpen={isOpen && isMobileViewport}
        onClose={() => setIsOpen(false)}
        title={sheetTitle}
        tone={tone}
      >
        <div className="amex-action-menu__sheet-list" role="menu">
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => handleItemClick(item)}
              className={`amex-action-menu__sheet-item amex-action-menu__item--${item.variant || 'default'}`}
            >
              {item.icon && <span className="amex-action-menu__item-icon">{item.icon}</span>}
              <span className="amex-action-menu__item-text">
                <span>{item.label}</span>
                {item.description && (
                  <small className="amex-action-menu__item-desc">{item.description}</small>
                )}
              </span>
              {item.badge && <span className="amex-action-menu__item-badge">{item.badge}</span>}
            </button>
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
