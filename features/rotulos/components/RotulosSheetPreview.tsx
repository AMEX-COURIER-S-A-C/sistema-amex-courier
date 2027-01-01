'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useLayoutEffect, useRef, useState, useCallback } from 'react';
import { GripVertical } from 'lucide-react';
import { RotuloSlotData, formatCelularDisplay } from '@/lib/rotulos/rotulos-pdf';
import {
  getAgencyClass,
  generarTextoBulto,
  getDestinoSizeTier,
  hasValidModalidad,
  parseCajasCount
} from '../types';
import { computeCascadeDisplacement } from '../utils/slotReorder';
import { extractPrimerNombre } from '@/lib/auth/userUtils';
import { supabase } from '@/lib/supabase/client';

interface ReorderPulse {
  sheet: number;
  fromIndex: number;
  toIndex: number;
  nonce: number;
}

interface RotulosSheetPreviewProps {
  slots: RotuloSlotData[];
  currentSheetSlots: RotuloSlotData[];
  currentSheet: number;
  totalSheets: number;
  activeSlotId: number;
  setActiveSlotId: (id: number) => void;
  setCurrentSheet: (sheet: number) => void;
  slotsAiData?: Record<number, { text: string; image: string | null }>;
  currentUser?: { nombre?: string; email?: string } | null;
  onReorderSheetSlots?: (
    fromIndex: number,
    toIndex: number,
    options?: { sheet?: number; animatePreview?: boolean }
  ) => void;
  playSound?: (type: 'complete' | 'paste' | 'click' | 'error') => void;
  lastReorderPulse?: ReorderPulse | null;
}

interface DragState {
  phase: 'dragging' | 'settling';
  fromIndex: number;
  toIndex: number;
  dy: number;
  stepPx: number;
  minDy: number;
  maxDy: number;
}

const DRAG_THRESHOLD_PX = 6;
const SETTLE_DURATION_MS = 210;

export const RotulosSheetPreview: React.FC<RotulosSheetPreviewProps> = ({
  slots,
  currentSheetSlots,
  currentSheet,
  totalSheets,
  activeSlotId,
  setActiveSlotId,
  setCurrentSheet,
  slotsAiData,
  currentUser,
  onReorderSheetSlots,
  playSound,
  lastReorderPulse,
}) => {
  // Identificación del usuario actual (primer nombre)
  const [sessionUser, setSessionUser] = React.useState<{ nombre?: string; email?: string } | null>(
    currentUser || null
  );

  React.useEffect(() => {
    if (currentUser?.nombre || currentUser?.email) {
      setSessionUser(currentUser);
      return;
    }
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) {
        const meta = data.user.user_metadata || {};
        setSessionUser({
          nombre: (meta.nombre_completo as string) || (meta.nombre as string) || '',
          email: data.user.email || ''
        });
      }
    });
  }, [currentUser]);

  const primerNombre = extractPrimerNombre(sessionUser?.nombre, sessionUser?.email);

  // Estampa de fecha y hora en vivo para visualización e impresión exacta
  const [liveTimestamp, setLiveTimestamp] = React.useState<string>('');

  React.useEffect(() => {
    const pad = (n: number) => n.toString().padStart(2, '0');
    const getFormatted = () => {
      const now = new Date();
      return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    };
    setLiveTimestamp(getFormatted());
    const interval = setInterval(() => {
      setLiveTimestamp(getFormatted());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // --- Motor de arrastre iOS suave (60/120fps con GPU translate3d + FLIP en atajos) ---
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const stripRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);

  const pendingPointerRef = useRef<{
    pointerId: number;
    fromIndex: number;
    startY: number;
    startX: number;
    stepPx: number;
    minDy: number;
    maxDy: number;
    active: boolean;
    targetEl: HTMLElement | null;
  } | null>(null);

  React.useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  React.useEffect(() => {
    return () => {
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  // Animación FLIP tipo iOS cuando se reordena desde Alt+↑/↓ o desde los chips #1–#5
  useLayoutEffect(() => {
    if (!lastReorderPulse || lastReorderPulse.sheet !== currentSheet) return;
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const { fromIndex, toIndex } = lastReorderPulse;
    const firstEl = stripRefs.current[0];
    const secondEl = stripRefs.current[1];
    const stepPx =
      firstEl && secondEl
        ? secondEl.getBoundingClientRect().top - firstEl.getBoundingClientRect().top
        : firstEl?.getBoundingClientRect().height || 156;

    if (!stepPx || stepPx <= 0) return;

    const animatedEls: HTMLDivElement[] = [];
    for (let newIdx = 0; newIdx < currentSheetSlots.length; newIdx++) {
      const el = stripRefs.current[newIdx];
      if (!el) continue;
      // Determinar el índice anterior del elemento que ahora ocupa `newIdx`
      let oldIdx = newIdx;
      if (newIdx === toIndex) {
        oldIdx = fromIndex;
      } else if (fromIndex < toIndex && newIdx >= fromIndex && newIdx < toIndex) {
        oldIdx = newIdx + 1;
      } else if (fromIndex > toIndex && newIdx > toIndex && newIdx <= fromIndex) {
        oldIdx = newIdx - 1;
      }
      const deltaY = (oldIdx - newIdx) * stepPx;
      if (deltaY !== 0) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        el.style.zIndex = newIdx === toIndex ? '20' : '5';
        animatedEls.push(el);
      }
    }

    if (animatedEls.length === 0) return;

    // Forzar reflow y deslizar con curva spring iOS hasta 0
    void sheetRef.current?.offsetHeight;
    const raf = window.requestAnimationFrame(() => {
      for (const el of animatedEls) {
        el.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
      }
    });

    const cleanupTimer = window.setTimeout(() => {
      for (const el of animatedEls) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.zIndex = '';
      }
    }, 310);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(cleanupTimer);
    };
  }, [lastReorderPulse, currentSheet, currentSheetSlots.length]);

  const handleStripPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, idx: number) => {
      if (!onReorderSheetSlots) return;
      if (e.button !== 0) return;
      if (dragStateRef.current) return;

      const el = stripRefs.current[idx];
      if (!el) return;

      const rect0 = stripRefs.current[0]?.getBoundingClientRect();
      const rect1 = stripRefs.current[1]?.getBoundingClientRect();
      const stepPx =
        rect0 && rect1 && rect1.top - rect0.top > 20
          ? rect1.top - rect0.top
          : el.getBoundingClientRect().height || 156;

      const count = currentSheetSlots.length;
      const minDy = -idx * stepPx - 14;
      const maxDy = (count - 1 - idx) * stepPx + 14;

      pendingPointerRef.current = {
        pointerId: e.pointerId,
        fromIndex: idx,
        startY: e.clientY,
        startX: e.clientX,
        stepPx,
        minDy,
        maxDy,
        active: false,
        targetEl: e.currentTarget,
      };
    },
    [currentSheetSlots.length, onReorderSheetSlots]
  );

  const handleStripPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pending = pendingPointerRef.current;
      if (!pending || pending.pointerId !== e.pointerId) return;

      const rawDy = e.clientY - pending.startY;
      const rawDx = e.clientX - pending.startX;

      if (!pending.active) {
        // Exigir arrastre predominantemente vertical > 6px para no romper clic normal ni scroll horizontal
        if (Math.abs(rawDy) < DRAG_THRESHOLD_PX || Math.abs(rawDy) < Math.abs(rawDx) * 0.85) {
          return;
        }
        pending.active = true;
        suppressNextClickRef.current = true;
        try {
          pending.targetEl?.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        const initial: DragState = {
          phase: 'dragging',
          fromIndex: pending.fromIndex,
          toIndex: pending.fromIndex,
          dy: Math.max(pending.minDy, Math.min(pending.maxDy, rawDy)),
          stepPx: pending.stepPx,
          minDy: pending.minDy,
          maxDy: pending.maxDy,
        };
        dragStateRef.current = initial;
        setDragState(initial);
        return;
      }

      e.preventDefault();
      const clampedDy = Math.max(pending.minDy, Math.min(pending.maxDy, rawDy));
      const count = currentSheetSlots.length;
      const offsetSlots = Math.round(clampedDy / pending.stepPx);
      const nextToIndex = Math.max(0, Math.min(count - 1, pending.fromIndex + offsetSlots));

      const prev = dragStateRef.current;
      if (prev && prev.toIndex !== nextToIndex) {
        playSound?.('click');
      }

      const nextState: DragState = {
        phase: 'dragging',
        fromIndex: pending.fromIndex,
        toIndex: nextToIndex,
        dy: clampedDy,
        stepPx: pending.stepPx,
        minDy: pending.minDy,
        maxDy: pending.maxDy,
      };
      dragStateRef.current = nextState;
      setDragState(nextState);
    },
    [currentSheetSlots.length, playSound]
  );

  const finishDrag = useCallback(
    (pointerId: number, cancelled = false) => {
      const pending = pendingPointerRef.current;
      if (!pending || pending.pointerId !== pointerId) return;

      const wasActive = pending.active;
      const targetEl = pending.targetEl;
      pendingPointerRef.current = null;

      if (wasActive && targetEl) {
        try {
          if (targetEl.hasPointerCapture(pointerId)) {
            targetEl.releasePointerCapture(pointerId);
          }
        } catch {
          /* noop */
        }
      }

      const cur = dragStateRef.current;
      if (!wasActive || !cur) {
        return;
      }

      const finalToIndex = cancelled ? cur.fromIndex : cur.toIndex;
      const targetDy = (finalToIndex - cur.fromIndex) * cur.stepPx;

      // Animar el aterrizaje suave (spring settle) hacia su posición exacta antes de commitear
      const settling: DragState = {
        ...cur,
        phase: 'settling',
        toIndex: finalToIndex,
        dy: targetDy,
      };
      dragStateRef.current = settling;
      setDragState(settling);

      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        dragStateRef.current = null;
        setDragState(null);
        if (!cancelled && finalToIndex !== cur.fromIndex) {
          onReorderSheetSlots?.(cur.fromIndex, finalToIndex, {
            sheet: currentSheet,
            animatePreview: false,
          });
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 40);
      }, SETTLE_DURATION_MS);
    },
    [currentSheet, onReorderSheetSlots]
  );

  const renderStrip = (slot: RotuloSlotData, isInteractive = true, idxInSheet = 0) => {
    const hasData = Boolean(slot.nombre || slot.dni || slot.celular || slot.destino);
    const agencyClass = getAgencyClass(slot.agencia);
    const agencyDisplayName =
      slot.agencia === 'OTRA' && slot.agenciaOtra?.trim()
        ? slot.agenciaOtra
        : (slot.agencia || 'SIN AGENCIA');

    const sheetNum = Math.ceil(slot.id / 5);
    const slotInSheet = ((slot.id - 1) % 5) + 1;
    const isEditingThisSlot = isInteractive && slot.id === activeSlotId;

    // Calcular transformación GPU suave durante arrastre iOS
    let stripStyle: React.CSSProperties | undefined;
    let dragClass = '';
    const isBeingDragged = Boolean(isInteractive && dragState && dragState.fromIndex === idxInSheet);

    if (isInteractive && dragState) {
      if (isBeingDragged) {
        dragClass = dragState.phase === 'dragging' ? 'is-dragging' : 'is-settling';
        const scale = dragState.phase === 'dragging' ? 1.016 : 1;
        stripStyle = {
          transform: `translate3d(0, ${dragState.dy}px, 0) scale(${scale})`,
          zIndex: 40,
        };
      } else {
        const shiftY = computeCascadeDisplacement(
          idxInSheet,
          dragState.fromIndex,
          dragState.toIndex,
          dragState.stepPx
        );
        dragClass = 'is-shifting';
        stripStyle = {
          transform: `translate3d(0, ${shiftY}px, 0)`,
        };
      }
    }

    return (
      <div
        key={slot.id}
        ref={
          isInteractive
            ? (el) => {
                stripRefs.current[idxInSheet] = el;
              }
            : undefined
        }
        style={stripStyle}
        className={`rotulo-strip-preview ${isEditingThisSlot ? 'active' : ''} ${dragClass}`}
        onPointerDown={isInteractive ? (e) => handleStripPointerDown(e, idxInSheet) : undefined}
        onPointerMove={isInteractive ? handleStripPointerMove : undefined}
        onPointerUp={isInteractive ? (e) => finishDrag(e.pointerId, false) : undefined}
        onPointerCancel={isInteractive ? (e) => finishDrag(e.pointerId, true) : undefined}
        onClick={
          isInteractive
            ? () => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                setActiveSlotId(slot.id);
                setCurrentSheet(sheetNum);
              }
            : undefined
        }
        title={
          isInteractive
            ? `Clic para editar Hoja ${sheetNum} — Espacio #${slotInSheet} · Arrastra para reordenar`
            : undefined
        }
      >
        {isInteractive && onReorderSheetSlots && (
          <div
            className="strip-drag-grip no-print"
            aria-hidden="true"
            title="Arrastra arriba o abajo para reordenar"
          >
            <GripVertical size={15} />
          </div>
        )}

        {isBeingDragged && dragState && (
          <div className="strip-drag-badge no-print" aria-live="polite">
            {dragState.fromIndex === dragState.toIndex
              ? `Espacio #${dragState.fromIndex + 1}`
              : `#${dragState.fromIndex + 1} → #${dragState.toIndex + 1}`}
          </div>
        )}

        {hasData ? (
          <>
            <div className="strip-header">
              <div className="strip-header-left">
                <div className="strip-remitente-logo-wrap" title="AMEX COURIER PERÚ">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={isInteractive ? '/images/logo-amex-clean.png' : '/images/logo-amex-print-bw.png'}
                    alt="AMEX Courier"
                    className="strip-remitente-logo-img"
                    draggable={false}
                  />
                </div>
                {isEditingThisSlot && (
                  <span className="strip-active-tag">
                    <AppIcon className="fa-solid fa-pen-nib" /> EDITANDO ESPACIO #{slotInSheet}
                  </span>
                )}
              </div>
              <div className="strip-header-right">
                <span className="strip-user-badge" title={`Operador: ${primerNombre}`}>
                  <AppIcon className="fa-solid fa-user" style={{ marginRight: '4px', fontSize: '0.62rem', opacity: 0.85 }} />
                  {primerNombre}
                </span>
                <span className="strip-timestamp-badge" title="Fecha y hora de emisión">
                  <AppIcon className="fa-regular fa-clock" style={{ marginRight: '4px' }} />
                  {slot.fechaImpresion || liveTimestamp || '00/00/0000 00:00:00'}
                </span>
                <span
                  className={`strip-bulto-badge ${
                    isInteractive && parseCajasCount(slot.totalCajas) < 1 ? 'missing-cajas' : ''
                  }`}
                  title={
                    isInteractive && parseCajasCount(slot.totalCajas) < 1
                      ? 'Falta indicar Total de Cajas / Bultos (mínimo 1)'
                      : undefined
                  }
                >
                  <AppIcon
                    className={`fa-solid ${
                      isInteractive && parseCajasCount(slot.totalCajas) < 1
                        ? 'fa-triangle-exclamation'
                        : 'fa-box-archive'
                    }`}
                    style={{ marginRight: '5px' }}
                  />
                  {(slot.observacion?.trim() || generarTextoBulto(slot.numeroRotulo || 1, slot.totalRotulos || 1, slot.totalCajas ?? '0')).toUpperCase()}
                </span>
              </div>
            </div>

            <div className="strip-destinatario-row">
              <div className="strip-destinatario" title={slot.nombre}>
                {slot.nombre || 'NOMBRE Y APELLIDO'}
              </div>
              {slot.siglas?.trim() && (
                <div className="strip-siglas-badge" title="Siglas / Código de envío">
                  {slot.siglas.trim().toUpperCase()}
                </div>
              )}
            </div>

            <div className="strip-docs-column">
              {hasValidModalidad(slot.modalidad) ? (
                <span
                  className={`strip-modalidad-badge ${slot.modalidad === 'AEREO' ? 'aereo' : 'terrestre'}`}
                  title={`Modalidad de envío: ${slot.modalidad === 'AEREO' ? 'Aéreo' : 'Terrestre'}`}
                >
                  <AppIcon className={`fa-solid ${slot.modalidad === 'AEREO' ? 'fa-plane' : 'fa-truck'}`} />
                  <span>{slot.modalidad === 'AEREO' ? 'AÉREO' : 'TERRESTRE'}</span>
                </span>
              ) : isInteractive ? (
                <span
                  className="strip-modalidad-badge missing-modalidad"
                  title="Falta seleccionar Modalidad (Terrestre o Aéreo) para imprimir o descargar PDF"
                >
                  <AppIcon className="fa-solid fa-triangle-exclamation" />
                  <span>FALTA MODALIDAD</span>
                </span>
              ) : null}
              <div className="strip-docs-left">
                <div className="strip-doc-line">
                  <span className="strip-doc-label">DNI / RUC:</span>
                  <strong className="strip-doc-value">{slot.dni || '—'}</strong>
                </div>
                <div className="strip-doc-line">
                  <span className="strip-doc-label">CEL:</span>
                  <strong className="strip-doc-value">{formatCelularDisplay(slot.celular) || '—'}</strong>
                </div>
              </div>
            </div>

            <div className="strip-agency-row">
              <span className={`strip-agency-badge ${agencyClass}`} title={`Agencia: ${agencyDisplayName}`}>
                {agencyDisplayName}
              </span>
              <div
                className={`strip-destination-box tier-${getDestinoSizeTier(slot.destino)}`}
                title={slot.destino?.trim() ? slot.destino.trim().toUpperCase() : undefined}
              >
                <span className="strip-destination-label">DESTINO:</span>
                <span className="strip-destination-value">
                  {slot.destino?.trim() ? slot.destino.trim().toUpperCase() : 'DESTINO NO ESPECIFICADO'}
                </span>
              </div>
            </div>
          </>
        ) : (
          (() => {
            const hasAiData = Boolean(slotsAiData?.[slot.id]?.text || slotsAiData?.[slot.id]?.image);
            return (
              <div className={`strip-empty-placeholder ${hasAiData ? 'has-ai-pending' : ''}`}>
                <span>
                  {hasAiData ? (
                    <>
                      <span style={{ marginRight: '6px', fontSize: '1rem' }}>🤖</span>
                      <strong style={{ color: '#1e40af' }}>
                        [ Hoja {sheetNum} — Espacio #{slotInSheet}: Datos de AMEXito IA listos para rellenar ]
                      </strong>
                    </>
                  ) : (
                    <>
                      <AppIcon className="fa-regular fa-square-plus" style={{ marginRight: '6px', opacity: 0.7 }} />
                      [ Hoja {sheetNum} — Espacio #{slotInSheet} libre {isInteractive ? '• Clic para editar o arrastra' : ''} ]
                    </>
                  )}
                </span>
              </div>
            );
          })()
        )}
      </div>
    );
  };

  return (
    <div className="rotulos-preview-container">
      {/* 1. Hoja A4 en Pantalla */}
      <div
        ref={sheetRef}
        className={`rotulos-a4-sheet screen-only-sheet ${dragState ? 'is-reordering' : ''}`}
      >
        {currentSheetSlots.map((slot, idx) => renderStrip(slot, true, idx))}
      </div>

      {/* Contenedor Oculto para Impresión (window.print()) con todas las hojas físicas */}
      <div className="print-sheets-wrapper">
        {Array.from({ length: totalSheets }, (_, sheetIdx) => {
          const pageSlots = slots.slice(sheetIdx * 5, (sheetIdx + 1) * 5);
          return (
            <div key={sheetIdx} className="rotulos-a4-sheet print-sheet-page">
              {pageSlots.map((slot, idx) => renderStrip(slot, false, idx))}
            </div>
          );
        })}
      </div>
    </div>
  );
};
