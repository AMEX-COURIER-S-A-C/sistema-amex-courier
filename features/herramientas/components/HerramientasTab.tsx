'use client';

import React, { useState } from 'react';
import { Wrench, SplitSquareVertical } from 'lucide-react';
import WrSeparatorTool from './WrSeparatorTool';
import '../styles/herramientas.css';

type ToolId = 'separador-wr';

const TOOLS: Array<{
  id: ToolId;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number }>;
}> = [
  {
    id: 'separador-wr',
    label: 'Separador de WRs',
    description: 'Divide celdas combinadas de Excel o mensajes de WhatsApp en filas listas para pegar.',
    icon: SplitSquareVertical,
  },
];

export default function HerramientasTab() {
  const [activeTool, setActiveTool] = useState<ToolId>('separador-wr');

  return (
    <div className="herramientas-page">
      {/* Encabezado Hero */}
      <header className="herramientas-hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              flexShrink: 0,
              boxShadow: '0 6px 16px rgba(2, 132, 199, 0.35)',
            }}
          >
            <Wrench size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 900, letterSpacing: '-0.3px' }}>
              19. Herramientas Operativas
            </h1>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#cbd5e1' }}>
              Utilidades rápidas 100% en el navegador (instantáneas, sin modificar la base de datos).
            </p>
          </div>
        </div>
        <span
          style={{
            padding: '5px 12px',
            borderRadius: '999px',
            background: 'rgba(56, 189, 248, 0.16)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            color: '#7dd3fc',
            fontSize: '11.5px',
            fontWeight: 800,
          }}
        >
          Procesamiento local instantáneo
        </span>
      </header>

      {/* Tabs internas de Herramientas (extensible para futuras utilidades) */}
      <nav className="herramientas-tabs" aria-label="Utilidades disponibles">
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTool(tool.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 16px',
                borderRadius: '10px',
                border: isActive ? '1px solid #0284c7' : '1px solid #e2e8f0',
                background: isActive ? '#0f172a' : '#ffffff',
                color: isActive ? '#ffffff' : '#475569',
                fontSize: '13px',
                fontWeight: 800,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Icon size={16} />
              {tool.label}
            </button>
          );
        })}
        <span
          style={{
            marginLeft: 'auto',
            fontSize: '11.5px',
            color: '#94a3b8',
            fontWeight: 600,
          }}
        >
          Espacio listo para sumar más utilidades
        </span>
      </nav>

      {/* Herramienta activa */}
      {activeTool === 'separador-wr' && <WrSeparatorTool />}
    </div>
  );
}
