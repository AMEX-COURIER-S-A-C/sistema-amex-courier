export type SnowPerformanceTier = 'minimal' | 'low' | 'medium' | 'high';

export interface DevicePerformanceInput {
  width: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  prefersReducedMotion?: boolean;
  mode?: 'login' | 'curtain';
}

export interface SnowPerformanceBudget {
  tier: SnowPerformanceTier;
  flakeCount: number;
  maxDpr: number;
  enableCardAccumulation: boolean;
  enableCursorBreeze: boolean;
  enableAuroraMotion: boolean;
  enableSantaFlight: boolean;
  contrailSparkLimit: number;
  contrailTrailPoints: number;
}

export function resolveSnowPerformanceTier(
  input: DevicePerformanceInput
): SnowPerformanceBudget {
  if (input.prefersReducedMotion) {
    return {
      tier: 'minimal',
      flakeCount: 0,
      maxDpr: 1.25,
      enableCardAccumulation: false,
      enableCursorBreeze: false,
      enableAuroraMotion: false,
      enableSantaFlight: false,
      contrailSparkLimit: 0,
      contrailTrailPoints: 0,
    };
  }

  const width = Math.max(320, input.width || 1280);
  const cores = input.hardwareConcurrency ?? 8;
  const memory = input.deviceMemory ?? 8;
  const isCurtain = input.mode === 'curtain';

  if (isCurtain) {
    return {
      tier: 'low',
      flakeCount: width < 640 ? 24 : 42,
      maxDpr: 1.25,
      enableCardAccumulation: false,
      enableCursorBreeze: false,
      enableAuroraMotion: false,
      enableSantaFlight: false,
      contrailSparkLimit: 0,
      contrailTrailPoints: 0,
    };
  }

  const isConstrainedHardware = cores <= 4 || memory <= 4;
  if (width < 640 || isConstrainedHardware) {
    return {
      tier: 'low',
      flakeCount: width < 640 ? 38 : 50,
      maxDpr: 1.25,
      enableCardAccumulation: true,
      enableCursorBreeze: false,
      enableAuroraMotion: false,
      enableSantaFlight: true,
      contrailSparkLimit: 0,
      contrailTrailPoints: 12,
    };
  }

  if (width < 1100 || cores <= 6) {
    return {
      tier: 'medium',
      flakeCount: 82,
      maxDpr: 1.5,
      enableCardAccumulation: true,
      enableCursorBreeze: true,
      enableAuroraMotion: true,
      enableSantaFlight: true,
      contrailSparkLimit: 18,
      contrailTrailPoints: 18,
    };
  }

  return {
    tier: 'high',
    flakeCount: 118,
    maxDpr: 1.75,
    enableCardAccumulation: true,
    enableCursorBreeze: true,
    enableAuroraMotion: true,
    enableSantaFlight: true,
    contrailSparkLimit: 28,
    contrailTrailPoints: 22,
  };
}

/**
 * Superficie física de acumulación de nieve en el borde superior de la tarjeta.
 * Usa un arreglo de columnas `Float32Array` con difusión laplaciana suave y tope
 * de equilibrio natural para emular montículos delicados estilo Antigravity.
 */
export class SnowAccumulationSurface {
  readonly bins: Float32Array;
  private readonly scratch: Float32Array;
  readonly maxHeight: number;

  constructor(binCount = 96, maxHeight = 10.5) {
    const safeCount = Math.max(16, binCount);
    this.bins = new Float32Array(safeCount);
    this.scratch = new Float32Array(safeCount);
    this.maxHeight = maxHeight;
    this.seedInitialFrost();
  }

  /**
   * Crea una capa inicial orgánica de nieve acumulada (2.8px - 5.8px) con caída limpia
   * hacia las esquinas redondeadas, replicando el efecto táctil estilo Antigravity.
   */
  seedInitialFrost(): void {
    const n = this.bins.length;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const edgeTaper = Math.sin(Math.min(1, Math.min(u, 1 - u) / 0.12) * (Math.PI / 2));
      const organicWave =
        3.8 +
        Math.sin(u * Math.PI * 3.0 + 0.35) * 1.15 +
        Math.cos(u * Math.PI * 7.0 - 0.6) * 0.55;
      this.bins[i] = Math.max(0, Math.min(this.maxHeight, organicWave * edgeTaper));
    }
  }

  /**
   * Deposita nieve cuando un copo aterriza en `normalizedX` ([0, 1]) sobre la tarjeta.
   */
  deposit(normalizedX: number, amount = 0.65): void {
    if (normalizedX < 0.02 || normalizedX > 0.98 || amount <= 0) return;
    const n = this.bins.length;
    const center = Math.round(normalizedX * (n - 1));
    const kernel = [0.22, 0.56, 1.0, 0.56, 0.22];
    const half = 2;

    for (let offset = -half; offset <= half; offset++) {
      const idx = center + offset;
      if (idx <= 0 || idx >= n - 1) continue;
      const u = idx / (n - 1);
      const edgeLimit =
        Math.sin(Math.min(1, Math.min(u, 1 - u) / 0.12) * (Math.PI / 2)) * this.maxHeight;
      const added = amount * kernel[offset + half];
      this.bins[idx] = Math.min(edgeLimit, this.bins[idx] + added);
    }
  }

  /**
   * Desplaza suavemente nieve al pasar el cursor por la cresta acumulada.
   * Devuelve la cantidad desplazada para emitir polvillo físico proporcional.
   */
  disturb(normalizedX: number, strength = 1.6): number {
    if (normalizedX < 0.02 || normalizedX > 0.98 || strength <= 0) return 0;
    const n = this.bins.length;
    const center = Math.round(normalizedX * (n - 1));
    const kernel = [0.25, 0.65, 1.0, 0.65, 0.25];
    const half = 2;
    let displaced = 0;

    for (let offset = -half; offset <= half; offset++) {
      const idx = center + offset;
      if (idx <= 0 || idx >= n - 1) continue;
      const available = Math.max(0, this.bins[idx] - 0.8);
      const removed = Math.min(available, strength * kernel[offset + half]);
      if (removed > 0) {
        this.bins[idx] -= removed;
        displaced += removed;
      }
    }

    return displaced;
  }

  /**
   * Avanza la simulación con difusión suave y sublimación gradual hacia la meseta.
   */
  step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt === 0) return;
    const n = this.bins.length;
    const diffusion = Math.min(0.35, dt * 3.2);
    const meltRate = dt * 0.11;

    this.scratch[0] = 0;
    this.scratch[n - 1] = 0;

    for (let i = 1; i < n - 1; i++) {
      const current = this.bins[i];
      const neighborsAvg = (this.bins[i - 1] + this.bins[i + 1]) * 0.5;
      const smoothed = current + (neighborsAvg - current) * diffusion;
      const u = i / (n - 1);
      const edgeTaper = Math.sin(Math.min(1, Math.min(u, 1 - u) / 0.12) * (Math.PI / 2));
      const baseFloor = 3.1 * edgeTaper;
      const cooled = smoothed > baseFloor ? Math.max(baseFloor, smoothed - meltRate) : smoothed;
      this.scratch[i] = Math.min(this.maxHeight * edgeTaper, Math.max(0, cooled));
    }

    this.bins.set(this.scratch);
  }
}

export interface SantaFlightState {
  active: boolean;
  dir: 1 | -1;
  x: number;
  y: number;
  baseY: number;
  speedPxPerSec: number;
  scale: number;
  wavePhase: number;
  waveSpeed: number;
  waveAmp: number;
  pitchRad: number;
  cooldownSeconds: number;
  strobeOn: boolean;
  flightCount: number;
}

export interface SantaFlightOptions {
  initialDelaySeconds?: number;
  minCooldownSeconds?: number;
  maxCooldownSeconds?: number;
  rng?: () => number;
}

/**
 * Controlador de vuelo aéreo del trineo-avión AMEX de Papá Noel.
 * 100% independiente de la frecuencia de refresco (delta-time) y confinado a la
 * banda superior del cielo para nunca obstruir el formulario de inicio de sesión.
 */
export class SantaFlightController {
  private readonly minCooldown: number;
  private readonly maxCooldown: number;
  private readonly rng: () => number;
  private strobeClock = 0;
  private nextDir: 1 | -1 = 1;
  readonly state: SantaFlightState;

  constructor(options: SantaFlightOptions = {}) {
    this.minCooldown = options.minCooldownSeconds ?? 14;
    this.maxCooldown = options.maxCooldownSeconds ?? 20;
    this.rng = options.rng ?? Math.random;

    this.state = {
      active: false,
      dir: 1,
      x: -260,
      y: 110,
      baseY: 110,
      speedPxPerSec: 140,
      scale: 0.72,
      wavePhase: 0,
      waveSpeed: 1.35,
      waveAmp: 12,
      pitchRad: 0,
      cooldownSeconds: options.initialDelaySeconds ?? 1.5,
      strobeOn: false,
      flightCount: 0,
    };
  }

  private launch(viewportWidth: number, viewportHeight: number): void {
    const isMobile = viewportWidth < 640;
    const isFirstFlight = this.state.flightCount === 0;
    const dir = this.nextDir;
    this.nextDir = dir === 1 ? -1 : 1;

    const minScale = isMobile ? 0.44 : 0.64;
    const maxScale = isMobile ? 0.56 : 0.84;
    const scale = isFirstFlight
      ? isMobile
        ? 0.52
        : 0.78
      : minScale + this.rng() * (maxScale - minScale);

    const minY = Math.max(46, viewportHeight * 0.065);
    const maxY = Math.max(minY + 18, Math.min(viewportHeight * 0.125, 108));
    const baseY = isFirstFlight
      ? minY + (maxY - minY) * 0.32
      : minY + this.rng() * (maxY - minY);

    const minSpeed = isMobile ? 96 : 140;
    const maxSpeed = isMobile ? 124 : 178;
    const speedPxPerSec = minSpeed + this.rng() * (maxSpeed - minSpeed);

    const margin = 230 * scale + 28;
    this.state.active = true;
    this.state.dir = dir;
    this.state.scale = scale;
    this.state.baseY = baseY;
    this.state.y = baseY;
    this.state.x = dir === 1 ? -margin : viewportWidth + margin;
    this.state.speedPxPerSec = speedPxPerSec;
    this.state.wavePhase = this.rng() * Math.PI * 2;
    this.state.waveSpeed = 1.15 + this.rng() * 0.45;
    this.state.waveAmp = isMobile ? 6 : 9;
    this.state.pitchRad = 0;
    this.state.flightCount += 1;
  }

  /**
   * Despacha inmediatamente un vuelo del trineo-avión AMEX si está en espera.
   * Retorna `true` si inició una nueva pasada y `false` si ya está volando.
   */
  triggerNow(viewportWidth: number, viewportHeight: number): boolean {
    if (this.state.active) return false;
    this.launch(viewportWidth, viewportHeight);
    return true;
  }

  step(dtSeconds: number, viewportWidth: number, viewportHeight: number): SantaFlightState {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt === 0) return this.state;

    this.strobeClock = (this.strobeClock + dt) % 1.2;
    // Doble destello corto realista estilo luz estroboscópica de aviación
    this.state.strobeOn =
      (this.strobeClock >= 0.0 && this.strobeClock < 0.09) ||
      (this.strobeClock >= 0.18 && this.strobeClock < 0.25);

    if (!this.state.active) {
      this.state.cooldownSeconds -= dt;
      if (this.state.cooldownSeconds <= 0) {
        this.launch(viewportWidth, viewportHeight);
      }
      return this.state;
    }

    this.state.x += this.state.dir * this.state.speedPxPerSec * dt;
    this.state.wavePhase += this.state.waveSpeed * dt;
    this.state.y = this.state.baseY + Math.sin(this.state.wavePhase) * this.state.waveAmp;

    const dyDt = Math.cos(this.state.wavePhase) * this.state.waveAmp * this.state.waveSpeed;
    const rawPitch = Math.atan2(dyDt, this.state.speedPxPerSec);
    this.state.pitchRad = Math.max(-0.14, Math.min(0.14, rawPitch)) * this.state.dir;

    const exitMargin = 260 * this.state.scale + 55;
    if (
      (this.state.dir === 1 && this.state.x > viewportWidth + exitMargin) ||
      (this.state.dir === -1 && this.state.x < -exitMargin)
    ) {
      this.state.active = false;
      this.state.cooldownSeconds =
        this.minCooldown + this.rng() * (this.maxCooldown - this.minCooldown);
    }

    return this.state;
  }
}

/**
 * Watchdog de rendimiento: observa una ventana móvil de tiempos de frame y
 * recomienda degradar suavemente la densidad visual si el dispositivo baja de ~38 FPS.
 */
export class FpsWatchdog {
  private readonly samples: number[] = [];
  private readonly windowSize: number;
  private readonly thresholdMs: number;
  private degradedCount = 0;

  constructor(windowSize = 45, thresholdMs = 26) {
    this.windowSize = windowSize;
    this.thresholdMs = thresholdMs;
  }

  recordFrame(dtMs: number): boolean {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 120) {
      return false;
    }
    this.samples.push(dtMs);
    if (this.samples.length < this.windowSize) {
      return false;
    }
    const avg = this.samples.reduce((acc, v) => acc + v, 0) / this.samples.length;
    this.samples.length = 0;

    if (avg > this.thresholdMs && this.degradedCount < 2) {
      this.degradedCount += 1;
      return true;
    }
    return false;
  }

  get degradationLevel(): number {
    return this.degradedCount;
  }
}
