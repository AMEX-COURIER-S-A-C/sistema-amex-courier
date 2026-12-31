'use client';

import React, { useState } from 'react';
import { GitCompareArrows, SplitSquareVertical } from 'lucide-react';
import WrSeparatorTool from './WrSeparatorTool';
import WrComparatorTool from './WrComparatorTool';
import '../styles/herramientas.css';

export type HerramientasToolId = 'separador-wr' | 'comparador-wr';

export interface HerramientasTabProps {
  activeSubTab?: HerramientasToolId;
  onChangeSubTab?: (sub: HerramientasToolId) => void;
}

const TOOLS: Array<{
  id: HerramientasToolId;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  {
    id: 'separador-wr',
    label: 'Separador de WRs',
    description: 'Divide celdas combinadas de Excel o mensajes de WhatsApp en filas listas para pegar.',
    icon: SplitSquareVertical,
  },
  {
    id: 'comparador-wr',
    label: 'Comparador de WRs',
    description: 'Compara dos listas columna contra columna y muestra en la tercera los códigos que no coinciden.',
    icon: GitCompareArrows,
  },
];

export default function HerramientasTab({
  activeSubTab = 'separador-wr',
  onChangeSubTab,
}: HerramientasTabProps) {
  const [localTool, setLocalTool] = useState<HerramientasToolId>(activeSubTab);
  const activeTool = onChangeSubTab ? activeSubTab : localTool;

  const handleSelectTool = (toolId: HerramientasToolId) => {
    setLocalTool(toolId);
    onChangeSubTab?.(toolId);
  };

  return (
    <div className="herramientas-page amex-page-canvas">
      {/* Cabecera plana corporativa */}
      <header className="herramientas-hero">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.015em',
              color: 'var(--amex-ink, #0f172a)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>Herramientas Operativas</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>19</span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            Utilidades rápidas en el navegador sin modificar la base de datos
          </span>
        </div>

        <span className="amex-status-tag">Procesamiento local</span>
      </header>

      {/* Selector segmentado sincronizado con el menú lateral */}
      <nav className="herramientas-tabs" aria-label="Utilidades disponibles" style={{ borderBottom: 'none', paddingBottom: 0 }}>
        <div className="amex-segmented">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const isActive = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => handleSelectTool(tool.id)}
                className={`amex-segmented-btn ${isActive ? 'is-active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Icon size={14} strokeWidth={1.75} />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Herramienta activa */}
      {activeTool === 'separador-wr' && <WrSeparatorTool />}
      {activeTool === 'comparador-wr' && <WrComparatorTool />}
    </div>
  );
}
