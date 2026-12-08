import { expect, test } from '@playwright/test';

const MOBILE_VIEWPORTS = [
  { name: 'android-360', width: 360, height: 800 },
  { name: 'iphone-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
] as const;

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe('Auditoría Móvil — PWA y Acceso Público', () => {
  test('expone manifest.webmanifest válido para PWA ligera', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.status()).toBe(200);
    const manifest = await res.json();
    expect(manifest.display).toBe('standalone');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThan(0);
  });

  for (const vp of MOBILE_VIEWPORTS) {
    test(`/login sin desbordamiento horizontal y botón táctil en ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');

      await expect(page.getByRole('heading', { name: 'Iniciar Sesión' })).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

      const submitBtn = page.getByRole('button', { name: /Ingresar/i });
      await expect(submitBtn).toBeVisible();
      const box = await submitBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(42);
    });
  }
});

test.describe('Auditoría Móvil — Shell ERP y Blindaje iOS (Autenticado)', () => {
  for (const vp of MOBILE_VIEWPORTS) {
    test(`shell móvil, menú hamburguesa y preservación de header en ${vp.name}`, async ({ page }) => {
      test.skip(
        !email || !password,
        'Define E2E_EMAIL y E2E_PASSWORD para auditar el shell autenticado en móvil.'
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');
      await page.getByPlaceholder('sistemaamexcourier@gmail.com').fill(email!);
      await page.getByPlaceholder('••••••••').fill(password!);
      await page.getByRole('button', { name: 'Ingresar al Sistema' }).click();
      await page.waitForURL(/\/dashboard(?:\/|$)/, { timeout: 30_000 });

      const header = page.locator('.sap-header');
      const menuBtn = page.locator('.header-menu-btn');
      const mobileTitle = page.locator('.header-module-mobile-title');

      await expect(header).toBeVisible();
      await expect(menuBtn).toBeVisible();
      await expect(mobileTitle).toBeVisible();

      // Área táctil >= 44x44px en botón hamburguesa
      const menuBox = await menuBtn.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.width).toBeGreaterThanOrEqual(44);
      expect(menuBox!.height).toBeGreaterThanOrEqual(44);

      // Abrir y cerrar drawer lateral con menú hamburguesa
      await menuBtn.click();
      const sidebar = page.locator('.sap-sidebar');
      await expect(sidebar).not.toHaveClass(/collapsed/);

      const closeBtn = page.locator('.sidebar-mobile-close-btn');
      await expect(closeBtn).toBeVisible();
      const closeBox = await closeBtn.boundingBox();
      expect(closeBox!.width).toBeGreaterThanOrEqual(44);
      expect(closeBox!.height).toBeGreaterThanOrEqual(44);

      await closeBtn.click();
      await expect(sidebar).toHaveClass(/collapsed/);

      // Verificar Blindaje iOS: header sigue en y=0, sin scroll drift ni overflow horizontal
      const metrics = await page.evaluate(() => {
        const headerRect = document.querySelector('.sap-header')?.getBoundingClientRect();
        return {
          scrollY: window.scrollY,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          headerTop: headerRect ? headerRect.top : -1,
        };
      });

      expect(metrics.scrollY).toBe(0);
      expect(metrics.headerTop).toBeGreaterThanOrEqual(0);
      expect(metrics.headerTop).toBeLessThanOrEqual(2);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    });
  }
});
