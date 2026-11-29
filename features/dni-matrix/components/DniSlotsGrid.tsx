import React from 'react';
import { Search, X } from 'lucide-react';
import { DniSlotData, DniFilterType, DniStats } from '../types';

interface DniSlotsGridProps {
  totalSlots: number;
  activeSlotId: number;
  currentFilter: DniFilterType;
  setCurrentFilter: (filter: DniFilterType) => void;
  stats: DniStats;
  progressPercent: number;
  filteredSlotIds: number[];
  duplicateSlotIds: Set<number>;
  slotsData: Record<number, DniSlotData>;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  padNum: (num: number) => string;
  getSlotStatus: (slot?: DniSlotData) => 'ready' | 'partial' | 'empty';
  setActiveSlotId: (idOrFn: number | ((prev: number) => number)) => void;
  setFocusedSide: (side: 'anverso' | 'reverso' | null) => void;
  playSound: (type: 'complete' | 'paste' | 'click' | 'error') => void;
}

export function DniSlotsGrid({
  totalSlots,
  activeSlotId,
  currentFilter,
  setCurrentFilter,
  stats,
  progressPercent,
  filteredSlotIds,
  duplicateSlotIds,
  slotsData,
  searchQuery,
  setSearchQuery,
  padNum,
  getSlotStatus,
  setActiveSlotId,
  setFocusedSide,
  playSound,
}: DniSlotsGridProps) {
  const duplicateCount = duplicateSlotIds.size;

  return (
    <aside className="matrix-panel">
      <div className="matrix-header">
        <div className="matrix-title-row">
          <div className="matrix-heading">
            <h3>MATRIZ DE CUPOS</h3>
          </div>

          {/* Filtro de vista */}
          <div className="matrix-filter-group">
            <button
              type="button"
              className={`filter-chip ${currentFilter === 'all' ? 'active' : ''}`}
              onClick={() => setCurrentFilter('all')}
            >
              Todos
            </button>
            <button
              type="button"
              className={`filter-chip ${currentFilter === 'ready' ? 'active' : ''}`}
              onClick={() => setCurrentFilter('ready')}
            >
              Listos ({stats.ready})
            </button>
            <button
              type="button"
              className={`filter-chip ${currentFilter === 'partial' ? 'active' : ''}`}
              onClick={() => setCurrentFilter('partial')}
            >
              1/2 ({stats.partial})
            </button>
            <button
              type="button"
              className={`filter-chip ${currentFilter === 'empty' ? 'active' : ''}`}
              onClick={() => setCurrentFilter('empty')}
            >
              Vacíos ({stats.empty})
            </button>
            {duplicateCount > 0 && (
              <button
                type="button"
                className={`filter-chip dup-chip ${currentFilter === 'duplicates' ? 'active' : ''}`}
                onClick={() => setCurrentFilter('duplicates')}
                title="Mostrar solo expedientes con DNI repetido"
              >
                Dup ({duplicateCount})
              </button>
            )}
          </div>
        </div>

        {/* Métricas compactas */}
        <div className="matrix-stats-widget">
          <div className="matrix-stats-pills">
            <div className="mstat-pill total">
              <span className="mstat-lbl">TOTAL</span>
              <span className="mstat-num">{totalSlots}</span>
            </div>
            <div className="mstat-pill ready">
              <span className="stat-indicator"></span>
              <span className="mstat-lbl">COMPLETOS</span>
              <span className="mstat-num">{stats.ready}</span>
            </div>
            <div className="mstat-pill partial">
              <span className="stat-indicator"></span>
              <span className="mstat-lbl">INCOMPLETOS</span>
              <span className="mstat-num">{stats.partial}</span>
            </div>
            <div className="mstat-pill empty">
              <span className="stat-indicator"></span>
              <span className="mstat-lbl">VACÍOS</span>
              <span className="mstat-num">{stats.empty}</span>
            </div>
          </div>

          {/* Barra de Progreso del Lote */}
          <div className="matrix-progress-row" title="Progreso del lote">
            <span className="mprog-pct">{progressPercent}%</span>
            <div className="mprog-track">
              <div className="progress-fill" style={{ width: `${progressPercent}%` }}></div>
            </div>
          </div>
        </div>

        {/* Leyenda y Buscador Inteligente (# Cupo, Nombre o DNI) */}
        <div className="matrix-toolbar">
          <div className="matrix-legend">
            <span className="legend-item">
              <span className="badge-dot green"></span> Completo
            </span>
            <span className="legend-item">
              <span className="badge-dot amber"></span> 1 cara
            </span>
            <span className="legend-item">
              <span className="badge-dot gray"></span> Vacío
            </span>
          </div>

          <div className="matrix-search-box">
            <Search size={13} className="matrix-search-icon" />
            <input
              type="text"
              placeholder="# Cupo, Nombre o DNI"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const clean = searchQuery.replace(/^#/, '').trim();
                  if (/^\d+$/.test(clean)) {
                    const val = parseInt(clean, 10);
                    if (!isNaN(val) && val >= 1 && val <= totalSlots) {
                      playSound('click');
                      setActiveSlotId(val);
                      setSearchQuery('');
                      return;
                    }
                  }
                  if (filteredSlotIds.length > 0) {
                    playSound('click');
                    setActiveSlotId(filteredSlotIds[0]);
                  }
                }
              }}
              title="Escribe un # de cupo y Enter para saltar, o busca por Nombre / DNI"
            />
            {searchQuery && (
              <button
                type="button"
                className="matrix-search-clear"
                onClick={() => setSearchQuery('')}
                title="Limpiar búsqueda"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Cuadrícula de la Matriz */}
      <div className="matrix-grid-scroll">
        {filteredSlotIds.length === 0 ? (
          <div className="matrix-empty-search">
            <span>No hay expedientes que coincidan con &ldquo;{searchQuery || currentFilter}&rdquo;.</span>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: '0.74rem' }}
              onClick={() => {
                setSearchQuery('');
                setCurrentFilter('all');
              }}
            >
              Ver todos
            </button>
          </div>
        ) : (
          <div className="matrix-grid">
            {filteredSlotIds.map((id) => {
              const s = slotsData[id];
              const st = getSlotStatus(s);
              const isActive = id === activeSlotId;
              const isDuplicate = duplicateSlotIds.has(id);

              const stateClass =
                st === 'ready'
                  ? 'state-ready'
                  : st === 'partial'
                  ? 'state-partial'
                  : 'state-empty';

              const tooltipParts = [`Cupo #${padNum(id)}`];
              if (s?.label) tooltipParts.push(s.label);
              if (s?.dni) tooltipParts.push(`DNI: ${s.dni}`);
              if (isDuplicate) tooltipParts.push('⚠ DNI DUPLICADO');

              return (
                <div
                  key={id}
                  className={`slot-cell ${stateClass} ${isActive ? 'active-slot' : ''} ${
                    isDuplicate ? 'has-duplicate' : ''
                  }`}
                  title={tooltipParts.join(' • ')}
                  onClick={() => {
                    playSound('click');
                    setActiveSlotId(id);
                    setFocusedSide(null);
                  }}
                >
                  {isDuplicate && <span className="slot-dup-dot" title="DNI duplicado">!</span>}
                  <span className="slot-num">#{padNum(id)}</span>
                  <span className="slot-status-icon">
                    {st === 'ready' ? '✓' : st === 'partial' ? '1/2' : '··'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
