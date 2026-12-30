'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CornerDownLeft,
  Layers,
  LayoutGrid,
  Search,
  X,
} from 'lucide-react';
import {
  SYSTEM_MODULES,
  hasModuleAccess,
  type UserAccessContext,
} from '@/lib/navigation/registry';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccessContext | null;
  onNavigateTab: (tabId: string) => void;
}

type CommandGroup = 'modulos' | 'submodulos';

interface CommandItem {
  id: string;
  group: CommandGroup;
  title: string;
  subtitle: string;
  onSelect: () => void;
}

const GROUP_LABELS: Record<CommandGroup, string> = {
  modulos: 'Módulos',
  submodulos: 'Submódulos',
};

const CATEGORY_LABELS: Record<string, string> = {
  operaciones: 'Operaciones',
  documentacion: 'Documentación',
  sistema: 'Sistema',
};

function normalizeText(value?: string | null): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export default function CommandPalette({
  isOpen,
  onClose,
  currentUser,
  onNavigateTab,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    if (!isOpen) return [];
    const q = normalizeText(query);
    const result: CommandItem[] = [];

    const allowedModules = SYSTEM_MODULES.filter((m) => hasModuleAccess(currentUser, m.tabId));

    // 1. Módulos autorizados
    for (const m of allowedModules) {
      const cleanTitle = m.label.replace(/^\d+\.\s*/, '');
      const paddedCode = String(m.number).padStart(2, '0');
      const searchText = normalizeText(`${paddedCode} ${m.number} ${cleanTitle} ${m.shortLabel} ${m.path} ${CATEGORY_LABELS[m.category] || ''}`);
      if (!q || searchText.includes(q)) {
        result.push({
          id: `mod-${m.id}`,
          group: 'modulos',
          title: cleanTitle,
          subtitle: CATEGORY_LABELS[m.category] || 'Módulo',
          onSelect: () => {
            onNavigateTab(m.tabId);
            onClose();
          },
        });
      }
    }

    // 2. Submódulos de los módulos autorizados
    for (const m of allowedModules) {
      if (!m.submodules || m.submodules.length === 0) continue;
      const parentTitle = m.label.replace(/^\d+\.\s*/, '');
      for (const sub of m.submodules) {
        const cleanSubTitle = sub.label.replace(/^\d+(?:\.\d+)?\s*/, '');
        const subSearch = normalizeText(`${sub.label} ${cleanSubTitle} ${sub.shortLabel} ${sub.path} ${parentTitle}`);
        if (!q || subSearch.includes(q)) {
          result.push({
            id: `sub-${m.id}-${sub.id}`,
            group: 'submodulos',
            title: cleanSubTitle,
            subtitle: parentTitle,
            onSelect: () => {
              onNavigateTab(sub.tabId);
              onClose();
            },
          });
        }
      }
    }

    return result;
  }, [isOpen, query, currentUser, onClose, onNavigateTab]);

  const safeActiveIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        items[safeActiveIndex]?.onSelect();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, items, safeActiveIndex, onClose]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-cmd-idx="${safeActiveIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, safeActiveIndex]);

  if (!isOpen) return null;

  const grouped: { group: CommandGroup; entries: Array<{ item: CommandItem; flatIndex: number }> }[] = [];
  let flatIdx = 0;
  for (const groupKey of ['modulos', 'submodulos'] as CommandGroup[]) {
    const groupItems = items.filter((it) => it.group === groupKey);
    if (groupItems.length === 0) continue;
    grouped.push({
      group: groupKey,
      entries: groupItems.map((item) => ({ item, flatIndex: flatIdx++ })),
    });
  }

  return (
    <div
      className="amex-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar módulos y submódulos"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="amex-cmd-dialog">
        <div className="amex-cmd-input-row">
          <Search size={16} strokeWidth={1.8} className="amex-cmd-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            className="amex-cmd-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Buscar módulos y submódulos..."
            aria-label="Buscar módulos y submódulos"
          />
          {query && (
            <button
              type="button"
              className="amex-cmd-clear"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
            >
              <X size={14} strokeWidth={1.9} />
            </button>
          )}
          <kbd className="amex-cmd-kbd">Esc</kbd>
        </div>

        <div ref={listRef} className="amex-cmd-list">
          {grouped.length === 0 ? (
            <div className="amex-cmd-empty">
              No se encontraron módulos ni submódulos para «{query}».
            </div>
          ) : (
            grouped.map(({ group, entries }) => (
              <div key={group} className="amex-cmd-group">
                <div className="amex-cmd-group-title">{GROUP_LABELS[group]}</div>
                {entries.map(({ item, flatIndex }) => {
                  const isActive = flatIndex === safeActiveIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-cmd-idx={flatIndex}
                      className={`amex-cmd-item ${isActive ? 'is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={item.onSelect}
                    >
                      <span className="amex-cmd-item-icon" aria-hidden="true">
                        {item.group === 'modulos' ? (
                          <LayoutGrid size={15} strokeWidth={1.75} />
                        ) : (
                          <Layers size={15} strokeWidth={1.75} />
                        )}
                      </span>
                      <span className="amex-cmd-item-body">
                        <span className="amex-cmd-item-title">{item.title}</span>
                        <span className="amex-cmd-item-subtitle">{item.subtitle}</span>
                      </span>
                      {isActive ? (
                        <CornerDownLeft size={13} strokeWidth={1.8} className="amex-cmd-item-hint" aria-hidden="true" />
                      ) : (
                        <ArrowRight size={13} strokeWidth={1.6} className="amex-cmd-item-arrow" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="amex-cmd-footer">
          <span><kbd className="amex-cmd-kbd">↑↓</kbd> navegar</span>
          <span><kbd className="amex-cmd-kbd">Enter</kbd> abrir</span>
          <span><kbd className="amex-cmd-kbd">Esc</kbd> cerrar</span>
        </div>
      </div>
    </div>
  );
}
