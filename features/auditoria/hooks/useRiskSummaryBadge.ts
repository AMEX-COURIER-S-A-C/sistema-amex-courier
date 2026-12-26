'use client';

import { useEffect, useState } from 'react';

/**
 * Consulta el contador de eventos de riesgo (24h) para administradores
 * y pausa el polling automáticamente cuando la pestaña está oculta.
 */
export function useRiskSummaryBadge(isAdmin: boolean): number {
  const [riskCount24h, setRiskCount24h] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;

    const loadRisk = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/auditoria?view=risk_summary', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active) setRiskCount24h(Number(data.riskCount24h || 0));
      } catch {
        // Silencioso: no interrumpir la navegación si la telemetría falla
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadRisk();
      }
    };

    void loadRisk();
    const timer = window.setInterval(() => void loadRisk(), 120_000);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAdmin]);

  return riskCount24h;
}
