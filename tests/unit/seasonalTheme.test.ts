import { describe, expect, it } from 'vitest';
import {
  ACTIVE_LOGIN_THEME,
  getLoginThemeTokens,
  readRememberedEmail,
  readSnowPreference,
  REMEMBERED_EMAIL_STORAGE_KEY,
  SNOW_PREFERENCE_STORAGE_KEY,
  writeRememberedEmail,
  writeSnowPreference,
} from '@/lib/themes/seasonalConfig';
import {
  FpsWatchdog,
  resolveSnowPerformanceTier,
  SantaFlightController,
  SnowAccumulationSurface,
} from '@/lib/themes/snowEngine';
import { evaluatePasswordStrength } from '@/features/auth/hooks/useLoginAuth';

describe('seasonalConfig (Edición Navideña)', () => {
  it('activa el tema corporativo sobrio (default) y conserva tokens válidos para el fallback christmas', () => {
    expect(ACTIVE_LOGIN_THEME).toBe('default');

    const christmas = getLoginThemeTokens('christmas');
    expect(christmas.id).toBe('christmas');
    expect(christmas.isChristmas).toBe(true);
    expect(christmas.badgeText).toContain('INVIERNO');

    const fallback = getLoginThemeTokens('default');
    expect(fallback.id).toBe('default');
    expect(fallback.isChristmas).toBe(false);
    expect(fallback.badgeText).toContain('ERP LOGÍSTICO');
  });

  it('persiste y lee la preferencia de Ocultar nieve de forma segura', () => {
    const data = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
    };

    expect(readSnowPreference(mockStorage)).toBe(true);

    writeSnowPreference(false, mockStorage);
    expect(data.get(SNOW_PREFERENCE_STORAGE_KEY)).toBe('0');
    expect(readSnowPreference(mockStorage)).toBe(false);

    writeSnowPreference(true, mockStorage);
    expect(data.get(SNOW_PREFERENCE_STORAGE_KEY)).toBe('1');
    expect(readSnowPreference(mockStorage)).toBe(true);
  });

  it('persiste y limpia únicamente el correo recordado cuando el usuario lo autoriza', () => {
    const data = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };

    expect(readRememberedEmail(mockStorage)).toBe('');
    writeRememberedEmail('  operador@amex.pe  ', mockStorage);
    expect(data.get(REMEMBERED_EMAIL_STORAGE_KEY)).toBe('operador@amex.pe');
    expect(readRememberedEmail(mockStorage)).toBe('operador@amex.pe');

    writeRememberedEmail(null, mockStorage);
    expect(data.has(REMEMBERED_EMAIL_STORAGE_KEY)).toBe(false);
    expect(readRememberedEmail(mockStorage)).toBe('');
  });
});

describe('snowEngine (Rendimiento adaptativo, acumulación y vuelo aéreo)', () => {
  it('desactiva animaciones en prefers-reduced-motion y ajusta tiers por dispositivo', () => {
    const minimal = resolveSnowPerformanceTier({
      width: 1920,
      hardwareConcurrency: 16,
      deviceMemory: 16,
      prefersReducedMotion: true,
    });
    expect(minimal.tier).toBe('minimal');
    expect(minimal.flakeCount).toBe(0);
    expect(minimal.enableSantaFlight).toBe(false);

    const mobileLow = resolveSnowPerformanceTier({
      width: 390,
      hardwareConcurrency: 4,
      deviceMemory: 4,
    });
    expect(mobileLow.tier).toBe('low');
    expect(mobileLow.enableSantaFlight).toBe(true);
    expect(mobileLow.contrailSparkLimit).toBe(0);
    expect(mobileLow.maxDpr).toBeLessThanOrEqual(1.25);

    const desktopHigh = resolveSnowPerformanceTier({
      width: 1440,
      hardwareConcurrency: 12,
      deviceMemory: 16,
    });
    expect(desktopHigh.tier).toBe('high');
    expect(desktopHigh.flakeCount).toBeGreaterThan(mobileLow.flakeCount);
    expect(desktopHigh.enableCursorBreeze).toBe(true);
    expect(desktopHigh.contrailSparkLimit).toBeGreaterThan(0);

    const curtain = resolveSnowPerformanceTier({
      width: 1440,
      mode: 'curtain',
    });
    expect(curtain.enableSantaFlight).toBe(false);
    expect(curtain.enableCardAccumulation).toBe(false);
  });

  it('acumula y suaviza nieve sobre el borde superior de la tarjeta respetando el tope máximo', () => {
    const surface = new SnowAccumulationSurface(64, 8.5);
    const centerIdx = Math.round(0.5 * (surface.bins.length - 1));
    const before = surface.bins[centerIdx];

    for (let i = 0; i < 30; i++) {
      surface.deposit(0.5, 0.8);
    }
    expect(surface.bins[centerIdx]).toBeGreaterThan(before);
    expect(surface.bins[centerIdx]).toBeLessThanOrEqual(8.5);

    // La difusión suaviza sin exceder el tope ni generar NaN
    for (let step = 0; step < 60; step++) {
      surface.step(1 / 60);
    }
    for (const h of surface.bins) {
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(8.5);
    }

    // Rozar la nieve acumulada desplaza volumen positivo sin quedar negativo
    const beforeBrush = surface.bins[centerIdx];
    const displaced = surface.disturb(0.5, 1.5);
    expect(displaced).toBeGreaterThan(0);
    expect(surface.bins[centerIdx]).toBeLessThan(beforeBrush);
    expect(surface.bins[centerIdx]).toBeGreaterThanOrEqual(0);
  });

  it('controla el vuelo del trineo-avión AMEX: bienvenida ~1.5s, zona superior y alternancia de dirección', () => {
    const controller = new SantaFlightController({
      initialDelaySeconds: 1.5,
      minCooldownSeconds: 14,
      maxCooldownSeconds: 20,
      rng: () => 0.5,
    });

    // Antes de 1.5s aún espera
    for (let i = 0; i < 40; i++) {
      controller.step(0.03, 1440, 900);
    }
    expect(controller.state.active).toBe(false);

    // Al cruzar 1.5s despega hacia la derecha en la banda superior del cielo
    for (let i = 0; i < 20; i++) {
      controller.step(0.03, 1440, 900);
    }
    expect(controller.state.active).toBe(true);
    expect(controller.state.dir).toBe(1);
    expect(controller.state.baseY).toBeGreaterThanOrEqual(46);
    expect(controller.state.baseY).toBeLessThanOrEqual(120);

    // Avanzar hasta completar el cruce de pantalla y entrar en cooldown de 14–20s
    let safety = 0;
    while (controller.state.active && safety < 2000) {
      controller.step(0.03, 1440, 900);
      safety += 1;
    }
    expect(controller.state.active).toBe(false);
    expect(controller.state.cooldownSeconds).toBeGreaterThanOrEqual(14);
    expect(controller.state.cooldownSeconds).toBeLessThanOrEqual(20);

    // Avanzar el cooldown para confirmar que el siguiente vuelo invierte dirección (-1)
    let waitSteps = 0;
    while (!controller.state.active && waitSteps < 1000) {
      controller.step(0.03, 1440, 900);
      waitSteps += 1;
    }
    expect(controller.state.active).toBe(true);
    expect(controller.state.dir).toBe(-1);

    // Mientras ya está volando, triggerNow no reinicia el vuelo
    expect(controller.triggerNow(1440, 900)).toBe(false);

    // En espera, triggerNow despacha un vuelo inmediato
    const idleController = new SantaFlightController({ initialDelaySeconds: 20 });
    expect(idleController.state.active).toBe(false);
    expect(idleController.triggerNow(1440, 900)).toBe(true);
    expect(idleController.state.active).toBe(true);
  });

  it('FpsWatchdog no degrada en 60/120 FPS estables y degrada en frames lentos sostenidos', () => {
    const healthy = new FpsWatchdog(30, 26);
    for (let i = 0; i < 90; i++) {
      expect(healthy.recordFrame(16.6)).toBe(false);
    }
    expect(healthy.degradationLevel).toBe(0);

    const slow = new FpsWatchdog(30, 26);
    let degraded = false;
    for (let i = 0; i < 35; i++) {
      if (slow.recordFrame(34)) degraded = true;
    }
    expect(degraded).toBe(true);
    expect(slow.degradationLevel).toBe(1);
  });
});

describe('evaluatePasswordStrength', () => {
  it('clasifica correctamente contraseñas vacías, cortas, aceptables y robustas', () => {
    expect(evaluatePasswordStrength('').score).toBe(0);
    expect(evaluatePasswordStrength('abc123').score).toBe(1);
    expect(evaluatePasswordStrength('password12').score).toBeGreaterThanOrEqual(1);
    expect(evaluatePasswordStrength('Amex2026!Logistica').score).toBe(4);
  });
});
