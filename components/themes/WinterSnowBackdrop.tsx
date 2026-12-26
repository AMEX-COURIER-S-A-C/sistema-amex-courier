'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  readSnowPreference,
  writeSnowPreference,
} from '@/lib/themes/seasonalConfig';
import {
  FpsWatchdog,
  resolveSnowPerformanceTier,
  SantaFlightController,
  SnowAccumulationSurface,
  type SnowPerformanceBudget,
} from '@/lib/themes/snowEngine';
import {
  createCrescentMoonSprite,
  createSantaCargoFlightSprite,
  type SantaFlightSpriteBundle,
} from '@/components/themes/santaFlightSprite';

interface SnowflakeParticle {
  x: number;
  y: number;
  depth: number; // 0.35 (lejano) a 1.0 (primer plano)
  radius: number;
  vy: number;
  vxBase: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
  spriteIndex: 0 | 1 | 2;
}

interface ContrailPoint {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

interface ContrailSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
}

interface TwinkleStar {
  x: number;
  y: number;
  size: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  warm: boolean;
}

interface SnowPuffParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
}

interface CardBounds {
  left: number;
  top: number;
  width: number;
  radius: number;
}

export interface WinterSnowBackdropProps {
  cardRef?: React.RefObject<HTMLDivElement | null>;
  showToggle?: boolean;
  enableSantaFlight?: boolean;
  mode?: 'login' | 'curtain';
}

function createFlakeSprite(radius: number, crisp: boolean): HTMLCanvasElement {
  const size = Math.ceil((radius + 2) * 4);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx * 0.92);
  if (crisp) {
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.55, 'rgba(224, 242, 254, 0.88)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  } else {
    grad.addColorStop(0, 'rgba(248, 250, 252, 0.92)');
    grad.addColorStop(0.45, 'rgba(224, 242, 254, 0.5)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  }

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cx, cx * 0.92, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function createAuroraSprite(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const w = Math.max(640, Math.min(width, 1600));
  const h = Math.max(300, Math.min(Math.floor(height * 0.56), 500));
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // Banda glacial principal
  const band1 = ctx.createRadialGradient(w * 0.34, h * 0.14, 12, w * 0.34, h * 0.22, w * 0.44);
  band1.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
  band1.addColorStop(0.45, 'rgba(99, 102, 241, 0.075)');
  band1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = band1;
  ctx.fillRect(0, 0, w, h);

  // Banda boreal secundaria con leve calidez dorada AMEX
  const band2 = ctx.createRadialGradient(w * 0.72, h * 0.12, 10, w * 0.72, h * 0.22, w * 0.36);
  band2.addColorStop(0, 'rgba(125, 211, 252, 0.12)');
  band2.addColorStop(0.5, 'rgba(245, 183, 49, 0.055)');
  band2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = band2;
  ctx.fillRect(0, 0, w, h);

  // Difuminado vertical progresivo al 0% antes del borde inferior (cero cortes visibles)
  ctx.globalCompositeOperation = 'destination-in';
  const fadeMask = ctx.createLinearGradient(0, 0, 0, h);
  fadeMask.addColorStop(0, 'rgba(255, 255, 255, 1)');
  fadeMask.addColorStop(0.55, 'rgba(255, 255, 255, 0.85)');
  fadeMask.addColorStop(0.82, 'rgba(255, 255, 255, 0.28)');
  fadeMask.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = fadeMask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  return c;
}

function drawPineSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  height: number,
  width: number,
  fill: string,
  snowTip: boolean
): void {
  ctx.fillStyle = fill;
  const tiers = 3;
  for (let t = 0; t < tiers; t++) {
    const ratio = t / tiers;
    const tierTop = baseY - height + ratio * height * 0.46;
    const tierBottom = baseY - height * 0.14 + ratio * height * 0.16;
    const halfW = width * (0.28 + ratio * 0.24);

    ctx.beginPath();
    ctx.moveTo(x, tierTop);
    ctx.lineTo(x + halfW, tierBottom);
    ctx.lineTo(x - halfW, tierBottom);
    ctx.closePath();
    ctx.fill();

    if (snowTip && t === 0) {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.44)';
      ctx.beginPath();
      ctx.moveTo(x, tierTop);
      ctx.lineTo(x + halfW * 0.46, tierTop + height * 0.15);
      ctx.lineTo(x, tierTop + height * 0.1);
      ctx.lineTo(x - halfW * 0.46, tierTop + height * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = fill;
    }
  }
}

function createWinterHorizonSprite(width: number): HTMLCanvasElement {
  const w = Math.max(width + 120, 1440);
  const h = 190;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // Bruma lunar fría en la base
  const mist = ctx.createLinearGradient(0, 12, 0, h);
  mist.addColorStop(0, 'rgba(56, 189, 248, 0)');
  mist.addColorStop(0.55, 'rgba(14, 30, 58, 0.24)');
  mist.addColorStop(1, 'rgba(4, 7, 17, 0.98)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, w, h);

  // Cordillera lejana nevada
  ctx.fillStyle = '#091428';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, 126);
  ctx.lineTo(w * 0.11, 78);
  ctx.lineTo(w * 0.22, 114);
  ctx.lineTo(w * 0.34, 68);
  ctx.lineTo(w * 0.48, 122);
  ctx.lineTo(w * 0.62, 74);
  ctx.lineTo(w * 0.76, 116);
  ctx.lineTo(w * 0.88, 66);
  ctx.lineTo(w, 118);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Filo sutil de luz lunar sobre las crestas
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 126);
  ctx.lineTo(w * 0.11, 78);
  ctx.lineTo(w * 0.22, 114);
  ctx.lineTo(w * 0.34, 68);
  ctx.lineTo(w * 0.48, 122);
  ctx.lineTo(w * 0.62, 74);
  ctx.lineTo(w * 0.76, 116);
  ctx.lineTo(w * 0.88, 66);
  ctx.lineTo(w, 118);
  ctx.stroke();

  // Segunda colina cercana
  ctx.fillStyle = '#060c1a';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, 148);
  ctx.quadraticCurveTo(w * 0.18, 118, w * 0.38, 148);
  ctx.quadraticCurveTo(w * 0.56, 168, w * 0.74, 134);
  ctx.quadraticCurveTo(w * 0.89, 114, w, 146);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Siluetas minimalistas de pinos nevados distribuidos en los costados
  const pinePositions = [
    { ratio: 0.03, h: 46, w: 22, snow: true },
    { ratio: 0.065, h: 62, w: 28, snow: true },
    { ratio: 0.098, h: 40, w: 20, snow: false },
    { ratio: 0.155, h: 52, w: 24, snow: true },
    { ratio: 0.21, h: 36, w: 18, snow: false },
    { ratio: 0.77, h: 42, w: 20, snow: true },
    { ratio: 0.82, h: 58, w: 26, snow: true },
    { ratio: 0.865, h: 48, w: 22, snow: true },
    { ratio: 0.915, h: 66, w: 30, snow: true },
    { ratio: 0.96, h: 44, w: 21, snow: false },
  ];

  for (const pine of pinePositions) {
    drawPineSilhouette(ctx, w * pine.ratio, h - 6, pine.h, pine.w, '#040813', pine.snow);
  }

  return c;
}

function createTwinkleStars(count: number, width: number, height: number): TwinkleStar[] {
  return Array.from({ length: count }, (_, idx) => ({
    x: Math.random() * width,
    y: Math.random() * Math.max(180, height * 0.62),
    size: idx % 5 === 0 ? 1.85 : 1.15,
    baseAlpha: idx % 5 === 0 ? 0.55 : 0.28 + Math.random() * 0.28,
    phase: Math.random() * Math.PI * 2,
    speed: 0.9 + Math.random() * 1.4,
    warm: idx % 7 === 0,
  }));
}

function createSnowflakes(count: number, width: number, height: number): SnowflakeParticle[] {
  return Array.from({ length: count }, (_, idx) => {
    const layer = idx % 3;
    const depth = layer === 0 ? 0.38 : layer === 1 ? 0.68 : 1.0;
    const radius = layer === 0 ? 1.15 : layer === 1 ? 1.85 : 2.75;
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      depth,
      radius,
      vy: (24 + Math.random() * 28) * depth,
      vxBase: -4 + Math.random() * 10,
      swayAmp: (8 + Math.random() * 16) * depth,
      swayFreq: 0.7 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      alpha: layer === 0 ? 0.34 + Math.random() * 0.18 : layer === 1 ? 0.56 + Math.random() * 0.2 : 0.78 + Math.random() * 0.2,
      spriteIndex: layer as 0 | 1 | 2,
    };
  });
}

function drawAccumulatedSnow(
  ctx: CanvasRenderingContext2D,
  surface: SnowAccumulationSurface,
  bounds: CardBounds
): void {
  const bins = surface.bins;
  const count = bins.length;
  if (count < 4 || bounds.width < 80) return;

  const inset = Math.min(bounds.radius * 0.65, 15);
  const startX = bounds.left + inset;
  const usableWidth = bounds.width - inset * 2;
  const stepX = usableWidth / (count - 1);
  const baseY = bounds.top + 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(startX, baseY + 1);

  // Curva superior suave de la nieve acumulada
  for (let i = 0; i < count; i++) {
    const x = startX + i * stepX;
    const y = baseY - bins[i];
    if (i === 0) {
      ctx.lineTo(x, y);
    } else {
      const prevX = startX + (i - 1) * stepX;
      const prevY = baseY - bins[i - 1];
      const midX = (prevX + x) * 0.5;
      const midY = (prevY + y) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, midX, midY);
    }
  }
  ctx.lineTo(startX + usableWidth, baseY + 1);
  ctx.closePath();

  const snowGrad = ctx.createLinearGradient(0, baseY - surface.maxHeight, 0, baseY + 1);
  snowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  snowGrad.addColorStop(0.65, 'rgba(224, 242, 254, 0.92)');
  snowGrad.addColorStop(1, 'rgba(186, 230, 253, 0.42)');
  ctx.fillStyle = snowGrad;
  ctx.fill();

  // Micro-reflejo hielo en la cresta
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', onStoreChange);
  return () => media.removeEventListener('change', onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

const snowPrefListeners = new Set<() => void>();

function subscribeSnowPreference(onStoreChange: () => void): () => void {
  snowPrefListeners.add(onStoreChange);
  const onStorage = () => onStoreChange();
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    snowPrefListeners.delete(onStoreChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getSnowPreferenceSnapshot(): boolean {
  return readSnowPreference();
}

function getSnowPreferenceServerSnapshot(): boolean {
  return true;
}

export function WinterSnowBackdrop({
  cardRef,
  showToggle = true,
  enableSantaFlight = true,
  mode = 'login',
}: WinterSnowBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const snowEnabled = useSyncExternalStore(
    subscribeSnowPreference,
    getSnowPreferenceSnapshot,
    getSnowPreferenceServerSnapshot
  );

  const isAnimationActive = snowEnabled && !prefersReducedMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const nav = navigator as Navigator & { deviceMemory?: number };
    const resolveBudget = (): SnowPerformanceBudget =>
      resolveSnowPerformanceTier({
        width,
        hardwareConcurrency: navigator.hardwareConcurrency,
        deviceMemory: nav.deviceMemory,
        prefersReducedMotion: !isAnimationActive,
        mode,
      });

    let budget = resolveBudget();
    let dpr = Math.min(window.devicePixelRatio || 1, budget.maxDpr);

    // Pre-renderizado único en memoria (0 recálculo por frame)
    const flakeSprites: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] = [
      createFlakeSprite(1.3, false),
      createFlakeSprite(2.1, false),
      createFlakeSprite(3.0, true),
    ];
    let auroraSprite = createAuroraSprite(width, height);
    let horizonSprite = createWinterHorizonSprite(width);
    const moonBundle = mode === 'login' ? createCrescentMoonSprite() : null;

    const shouldRunSanta =
      isAnimationActive && enableSantaFlight && budget.enableSantaFlight && mode === 'login';
    const santaBundle: SantaFlightSpriteBundle | null = shouldRunSanta
      ? createSantaCargoFlightSprite()
      : null;

    const getMoonPosition = () => ({
      x: width < 640 ? width * 0.84 : width * 0.88,
      y: width < 640 ? Math.max(88, height * 0.13) : Math.max(92, height * 0.145),
      scale: width < 640 ? 0.72 : 1,
    });

    let cardBounds: CardBounds | null = null;
    const measureCard = () => {
      const el = cardRef?.current;
      if (!el) {
        cardBounds = null;
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        cardBounds = null;
        return;
      }
      cardBounds = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        radius: 20,
      };
    };

    const drawStaticBackdrop = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(auroraSprite, 0, 0, width, auroraSprite.height);
      ctx.restore();
      if (moonBundle) {
        const m = getMoonPosition();
        const drawSize = moonBundle.logicalSize * m.scale;
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.drawImage(moonBundle.sprite, m.x - drawSize * 0.5, m.y - drawSize * 0.5, drawSize, drawSize);
        ctx.restore();
      }
      ctx.drawImage(horizonSprite, -60, height - horizonSprite.height + 10);
    };

    const updateSize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      budget = resolveBudget();
      dpr = Math.min(window.devicePixelRatio || 1, budget.maxDpr);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      auroraSprite = createAuroraSprite(width, height);
      horizonSprite = createWinterHorizonSprite(width);
      measureCard();

      if (!isAnimationActive) {
        drawStaticBackdrop();
      }
    };

    updateSize();

    // Modo sin movimiento (Ocultar nieve o prefers-reduced-motion): 0% CPU/GPU
    if (!isAnimationActive) {
      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      const onResizeStatic = () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(updateSize, 120);
      };
      window.addEventListener('resize', onResizeStatic, { passive: true });
      return () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        window.removeEventListener('resize', onResizeStatic);
      };
    }

    let flakes = createSnowflakes(budget.flakeCount, width, height);
    let activeFlakeCount = flakes.length;
    const starCount =
      mode === 'curtain' ? 0 : budget.tier === 'high' ? 52 : budget.tier === 'medium' ? 38 : 22;
    let stars = createTwinkleStars(starCount, width, height);
    const snowSurface = new SnowAccumulationSurface(96, 10.5);
    const santaFlight = new SantaFlightController({
      initialDelaySeconds: 0.9,
      minCooldownSeconds: 14,
      maxCooldownSeconds: 20,
    });
    const watchdog = new FpsWatchdog(45, 26);

    const contrailPoints: ContrailPoint[] = [];
    const contrailSparks: ContrailSpark[] = [];
    const snowPuffs: SnowPuffParticle[] = [];
    let sparkAccumulator = 0;

    let targetWind = 0;
    let currentWind = 0;
    let auroraTime = 0;
    let lastBrushAt = 0;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' && budget.enableCursorBreeze) {
        targetWind = (e.clientX / Math.max(1, width) - 0.5) * 34;
      }

      // Polvillo físico al rozar la cresta de nieve acumulada sobre la tarjeta
      if (
        budget.enableCardAccumulation &&
        cardBounds &&
        e.clientX >= cardBounds.left + 10 &&
        e.clientX <= cardBounds.left + cardBounds.width - 10 &&
        e.clientY >= cardBounds.top - 16 &&
        e.clientY <= cardBounds.top + 8
      ) {
        const nowTs = performance.now();
        if (nowTs - lastBrushAt > 42) {
          lastBrushAt = nowTs;
          const normX = (e.clientX - cardBounds.left) / cardBounds.width;
          const displaced = snowSurface.disturb(normX, 1.45);
          if (displaced > 0.15 && snowPuffs.length < 36) {
            const puffCount = Math.min(6, 36 - snowPuffs.length);
            for (let i = 0; i < puffCount; i++) {
              snowPuffs.push({
                x: e.clientX + (Math.random() - 0.5) * 14,
                y: cardBounds.top - 2 - Math.random() * 5,
                vx: (Math.random() - 0.5) * 48 + currentWind * 0.4,
                vy: -18 - Math.random() * 34,
                size: 3.5 + Math.random() * 4.5,
                alpha: 0.85,
                decay: 1.15 + Math.random() * 0.55,
              });
            }
          }
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!santaBundle) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('.amex-login-card') ||
          target.closest('button') ||
          target.closest('input') ||
          target.closest('a'))
      ) {
        return;
      }

      const launched = santaFlight.triggerNow(width, height);
      if (launched && contrailSparks.length < 40) {
        for (let i = 0; i < 6; i++) {
          const angle = (Math.PI * 2 * i) / 6 + Math.random() * 0.4;
          const spd = 20 + Math.random() * 26;
          contrailSparks.push({
            x: e.clientX,
            y: e.clientY,
            vx: Math.cos(angle) * spd,
            vy: Math.sin(angle) * spd,
            size: 9 + Math.random() * 6,
            alpha: 0.88,
            decay: 1.25 + Math.random() * 0.4,
          });
        }
      }
    };

    const onPointerLeave = () => {
      targetWind = 0;
    };

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        updateSize();
        flakes = createSnowflakes(budget.flakeCount, width, height);
        activeFlakeCount = flakes.length;
        const nextStarCount =
          mode === 'curtain' ? 0 : budget.tier === 'high' ? 52 : budget.tier === 'medium' ? 38 : 22;
        stars = createTwinkleStars(nextStarCount, width, height);
      }, 120);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && cardRef?.current) {
      resizeObserver = new ResizeObserver(() => {
        measureCard();
      });
      resizeObserver.observe(cardRef.current);
    }

    const onScroll = () => {
      measureCard();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    let rafId = 0;
    let lastTimestamp = performance.now();
    let isHidden = document.visibilityState === 'hidden';

    const onVisibilityChange = () => {
      isHidden = document.visibilityState === 'hidden';
      if (!isHidden && !rafId) {
        lastTimestamp = performance.now();
        rafId = requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const render = (now: number) => {
      if (isHidden) {
        rafId = 0;
        return;
      }

      const rawDtMs = now - lastTimestamp;
      lastTimestamp = now;
      const dt = Math.min(0.033, Math.max(0.001, rawDtMs / 1000));

      // Watchdog automático de FPS: reduce carga suavemente si el equipo sufre
      if (watchdog.recordFrame(rawDtMs)) {
        activeFlakeCount = Math.max(24, Math.floor(activeFlakeCount * 0.65));
        budget = {
          ...budget,
          enableAuroraMotion: false,
          enableCursorBreeze: false,
          contrailSparkLimit: 0,
        };
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Aurora boreal tenue
      auroraTime += dt;
      const auroraAlpha = budget.enableAuroraMotion
        ? 0.78 + Math.sin(auroraTime * 0.38) * 0.14
        : 0.82;
      const auroraShiftX = budget.enableAuroraMotion ? Math.sin(auroraTime * 0.22) * 18 : 0;
      ctx.save();
      ctx.globalAlpha = auroraAlpha;
      ctx.drawImage(auroraSprite, auroraShiftX - 18, 0, width + 36, auroraSprite.height);
      ctx.restore();

      // 1b. Micro-estrellas titilantes en el cielo superior
      if (stars.length > 0) {
        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const twinkle = st.baseAlpha * (0.62 + 0.38 * Math.sin(auroraTime * st.speed + st.phase));
          ctx.fillStyle = st.warm
            ? `rgba(253, 230, 138, ${twinkle.toFixed(3)})`
            : `rgba(224, 242, 254, ${twinkle.toFixed(3)})`;
          ctx.fillRect(st.x, st.y, st.size, st.size);
        }
      }

      // 1c. Luna creciente invernal discreta arriba a la derecha
      if (moonBundle) {
        const m = getMoonPosition();
        const drawSize = moonBundle.logicalSize * m.scale;
        ctx.save();
        ctx.globalAlpha = 0.9;
        ctx.drawImage(
          moonBundle.sprite,
          m.x - drawSize * 0.5,
          m.y - drawSize * 0.5,
          drawSize,
          drawSize
        );
        ctx.restore();
      }

      // 2. Horizonte nevado minimalista
      ctx.drawImage(horizonSprite, -60, height - horizonSprite.height + 10);

      // 3. Vuelo del Trineo-Avión AMEX de Papá Noel
      if (santaBundle) {
        const flight = santaFlight.step(dt, width, height);

        // Actualizar y dibujar estela aérea (contrail)
        if (flight.active && budget.contrailTrailPoints > 0) {
          const originX = flight.x + flight.dir * santaBundle.contrailOrigin.x * flight.scale;
          const originY = flight.y + santaBundle.contrailOrigin.y * flight.scale;
          contrailPoints.push({ x: originX, y: originY, age: 0, maxAge: 1.55 });
          if (contrailPoints.length > budget.contrailTrailPoints) {
            contrailPoints.shift();
          }

          if (budget.contrailSparkLimit > 0) {
            sparkAccumulator += dt;
            if (sparkAccumulator >= 0.055 && contrailSparks.length < budget.contrailSparkLimit) {
              sparkAccumulator = 0;
              contrailSparks.push({
                x: originX + (Math.random() - 0.5) * 6,
                y: originY + (Math.random() - 0.5) * 6,
                vx: -flight.dir * (14 + Math.random() * 18),
                vy: 4 + Math.random() * 12,
                size: (6 + Math.random() * 7) * flight.scale,
                alpha: 0.78,
                decay: 0.75 + Math.random() * 0.45,
              });
            }
          }
        }

        for (let i = contrailPoints.length - 1; i >= 0; i--) {
          contrailPoints[i].age += dt;
          if (contrailPoints[i].age >= contrailPoints[i].maxAge) {
            contrailPoints.splice(i, 1);
          }
        }

        if (contrailPoints.length > 2) {
          ctx.save();
          ctx.lineCap = 'round';
          for (let i = 1; i < contrailPoints.length; i++) {
            const p0 = contrailPoints[i - 1];
            const p1 = contrailPoints[i];
            const life = 1 - p1.age / p1.maxAge;
            if (life <= 0.02) continue;
            ctx.strokeStyle = `rgba(224, 242, 254, ${(life * 0.24).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.8, life * 3.4 * flight.scale);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
          ctx.restore();
        }

        for (let i = contrailSparks.length - 1; i >= 0; i--) {
          const s = contrailSparks[i];
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.alpha -= s.decay * dt;
          if (s.alpha <= 0.02) {
            contrailSparks.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = s.alpha;
          const half = s.size * 0.5;
          ctx.drawImage(santaBundle.goldSparkDot, s.x - half, s.y - half, s.size, s.size);
          ctx.restore();
        }

        if (flight.active) {
          ctx.save();
          ctx.translate(flight.x, flight.y);
          ctx.rotate(flight.pitchRad);
          ctx.scale(flight.dir * flight.scale, flight.scale);
          ctx.globalAlpha = 0.94;
          ctx.drawImage(
            santaBundle.sprite,
            -santaBundle.anchorX,
            -santaBundle.anchorY,
            santaBundle.logicalWidth,
            santaBundle.logicalHeight
          );

          // Luz cálida suave en nariz del reno líder
          ctx.globalAlpha = 0.72 + Math.sin(auroraTime * 5) * 0.22;
          ctx.drawImage(
            santaBundle.rubyGlowDot,
            santaBundle.leadNosePoint.x - 10,
            santaBundle.leadNosePoint.y - 10,
            20,
            20
          );

          // Destello estroboscópico de navegación aérea (ala y cola)
          if (flight.strobeOn) {
            ctx.globalAlpha = 0.95;
            ctx.drawImage(
              santaBundle.strobeWhiteDot,
              santaBundle.wingStrobePoint.x - 11,
              santaBundle.wingStrobePoint.y - 11,
              22,
              22
            );
            ctx.drawImage(
              santaBundle.strobeWhiteDot,
              santaBundle.tailStrobePoint.x - 9,
              santaBundle.tailStrobePoint.y - 9,
              18,
              18
            );
          }

          ctx.restore();
        }
      }

      // 4. Física de nieve multicapa + deposición en borde superior de la tarjeta
      currentWind += (targetWind - currentWind) * Math.min(1, dt * 3.5);
      const canAccumulate = budget.enableCardAccumulation && cardBounds !== null;

      for (let i = 0; i < activeFlakeCount; i++) {
        const f = flakes[i];
        f.phase += f.swayFreq * dt;
        const swayVelocity = Math.cos(f.phase) * f.swayAmp;
        f.x += (f.vxBase + currentWind * f.depth + swayVelocity * 0.35) * dt;
        f.y += f.vy * dt;

        // Envolver horizontalmente
        if (f.x < -12) f.x = width + 12;
        if (f.x > width + 12) f.x = -12;

        // Colisión y acumulación física real sobre el borde superior de la tarjeta
        if (
          canAccumulate &&
          cardBounds &&
          f.depth >= 0.65 &&
          f.y >= cardBounds.top - 3 &&
          f.y <= cardBounds.top + 6 &&
          f.x >= cardBounds.left + 8 &&
          f.x <= cardBounds.left + cardBounds.width - 8
        ) {
          const normX = (f.x - cardBounds.left) / cardBounds.width;
          snowSurface.deposit(normX, f.depth >= 0.95 ? 0.55 : 0.3);
          f.y = -8 - Math.random() * 24;
          f.x = Math.random() * width;
          continue;
        }

        if (f.y > height + 10) {
          f.y = -8 - Math.random() * 20;
          f.x = Math.random() * width;
        }

        const sprite = flakeSprites[f.spriteIndex];
        const drawSize = f.radius * 3.2;
        ctx.globalAlpha = f.alpha;
        ctx.drawImage(sprite, f.x - drawSize * 0.5, f.y - drawSize * 0.5, drawSize, drawSize);
      }

      ctx.globalAlpha = 1;

      // 5. Renderizar nieve acumulada sobre la tarjeta + polvillo físico al rozarla
      if (canAccumulate && cardBounds) {
        snowSurface.step(dt);
        drawAccumulatedSnow(ctx, snowSurface, cardBounds);
      }

      if (snowPuffs.length > 0) {
        const puffSprite = flakeSprites[2];
        for (let i = snowPuffs.length - 1; i >= 0; i--) {
          const p = snowPuffs[i];
          p.vy += 82 * dt; // gravedad suave del polvillo de nieve
          p.vx *= 0.985;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.alpha -= p.decay * dt;
          if (p.alpha <= 0.02) {
            snowPuffs.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = p.alpha;
          const half = p.size * 0.5;
          ctx.drawImage(puffSprite, p.x - half, p.y - half, p.size, p.size);
        }
        ctx.globalAlpha = 1;
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeTimer) clearTimeout(resizeTimer);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [cardRef, enableSantaFlight, isAnimationActive, mode]);

  const handleToggleSnow = () => {
    const next = !snowEnabled;
    writeSnowPreference(next);
    snowPrefListeners.forEach((listener) => listener());
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {showToggle && !prefersReducedMotion && (
        <button
          type="button"
          onClick={handleToggleSnow}
          aria-pressed={!snowEnabled}
          aria-label={snowEnabled ? 'Ocultar nieve y animaciones invernales' : 'Mostrar nieve invernal'}
          className="amex-snow-toggle"
        >
          {snowEnabled ? (
            <>
              <span>Ocultar nieve</span>
              <span aria-hidden="true" className="amex-snow-toggle-x">
                ×
              </span>
            </>
          ) : (
            <>
              <AppIcon className="fa-regular fa-snowflake" aria-hidden="true" />
              <span>Mostrar nieve</span>
            </>
          )}
        </button>
      )}
    </>
  );
}
