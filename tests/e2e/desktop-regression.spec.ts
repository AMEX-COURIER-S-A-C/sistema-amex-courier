import { expect, test } from '@playwright/test';

const DESKTOP_VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1280', width: 1280, height: 800 },
] as const;

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe('Blindaje Zero-Diff Desktop — Regresión Visual y Estructural PC', () => {
  for (const vp of DESKTOP_VIEWPORTS) {
    test(`/login intacto sin desbordamiento en ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');

      await expect(page.getByRole('heading', { name: 'Iniciar Sesión' })).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    });

    test(`shell de escritorio preserva geometría exacta (header 40px, breadcrumb, sin pills móviles) en ${vp.name}`, async ({ page }) => {
      test.skip(
        !email || !password,
        'Define E2E_EMAIL y E2E_PASSWORD para verificar baselines de escritorio autenticado.'
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');
      await page.getByPlaceholder('sistemaamexcourier@gmail.com').fill(email!);
      await page.getByPlaceholder('••••••••').fill(password!);
      await page.getByRole('button', { name: 'Ingresar al Sistema' }).click();
      await page.waitForURL(/\/dashboard(?:\/|$)/, { timeout: 30_000 });

      const header = page.locator('.sap-header');
      await expect(header).toBeVisible();
      const headerBox = await header.boundingBox();
      expect(headerBox).not.toBeNull();
      // Header de escritorio se mantiene exactamente en 40px (Zero-Diff Desktop)
      expect(headerBox!.height).toBeGreaterThanOrEqual(38);
      expect(headerBox!.height).toBeLessThanOrEqual(42);

      // En PC se ve el breadcrumb completo y NO el título móvil compacto
      await expect(page.locator('.header-module-crumb')).toBeVisible();
      await expect(page.locator('.header-module-mobile-title')).toBeHidden();

      // Pestaña lateral flotante de PC presente
      await expect(page.locator('.desktop-sidebar-edge-tab')).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    });
  }
});
