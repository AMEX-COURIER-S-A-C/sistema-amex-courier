'use client';

import { useCallback, useEffect, useState } from 'react';
import { pathToTab } from './routes';
import { buildUrlWithSearchParam, pushAppUrl, readSearchParam } from './history';
import { formatDocumentTitle, useDocumentTitle } from './documentTitle';

export interface UseUrlSubTabOptions<T extends string> {
  /** ID del módulo en `useDashboardNavigation` (para no reaccionar a popstate de otros módulos) */
  moduleTab: string;
  /** Lista blanca de sub-pestañas permitidas */
  allowedValues: readonly T[];
  /** Sub-pestaña por defecto (se omite en la URL para mantenerla limpia) */
  defaultValue: T;
  /** Nombre del query param en la URL (por defecto `tab`) */
  paramKey?: string;
  /** Etiquetas legibles por sub-pestaña para el título dinámico del navegador */
  labels?: Partial<Record<T, string>>;
}

/**
 * Sincroniza una sub-pestaña principal con el query param de la URL (`?tab=...`),
 * permitiendo usar Atrás/Adelante del navegador y conservarla al recargar (F5).
 */
export function useUrlSubTab<T extends string>({
  moduleTab,
  allowedValues,
  defaultValue,
  paramKey = 'tab',
  labels,
}: UseUrlSubTabOptions<T>): [T, (next: T) => void] {
  // Inicialización perezosa desde la URL: evita setState sincrónico en useEffect
  // y funciona sin hydration mismatch porque el shell ERP solo monta módulos tras cargar sesión.
  const [subTab, setSubTabState] = useState<T>(() => {
    if (typeof window === 'undefined') return defaultValue;
    const { tab } = pathToTab(window.location.pathname);
    if (tab !== moduleTab) return defaultValue;
    return readSearchParam(window.location.search, paramKey, allowedValues, defaultValue);
  });

  // Escuchar Atrás / Adelante dentro del mismo módulo
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const { tab } = pathToTab(window.location.pathname);
      if (tab !== moduleTab) return;
      const next = readSearchParam(window.location.search, paramKey, allowedValues, defaultValue);
      setSubTabState(next);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [allowedValues, defaultValue, moduleTab, paramKey]);

  // Título dinámico en la pestaña del navegador cuando la sub-pestaña no es la default
  const subLabel = subTab !== defaultValue ? labels?.[subTab] || null : labels?.[defaultValue] || null;
  useDocumentTitle(
    formatDocumentTitle({
      tab: moduleTab,
      subLabel: subTab !== defaultValue ? subLabel : null,
    })
  );

  const setSubTab = useCallback(
    (next: T) => {
      if (!(allowedValues as readonly string[]).includes(next)) return;
      setSubTabState(next);
      if (typeof window === 'undefined') return;
      const nextUrl = buildUrlWithSearchParam(
        window.location.pathname,
        window.location.search,
        paramKey,
        next,
        defaultValue
      );
      pushAppUrl(nextUrl, { amexNav: true, amexSubTab: next });
    },
    [allowedValues, defaultValue, paramKey]
  );

  return [subTab, setSubTab];
}
