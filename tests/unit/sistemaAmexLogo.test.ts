import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('SistemaAmexLogo (identidad vectorial SVG)', () => {
  it('incluye los archivos SVG vectoriales puros sin dependencias de fuentes externas ni imágenes raster', () => {
    const fullSvgPath = path.join(ROOT, 'public', 'images', 'logo-sistema-amex-courier.svg');
    const compactSvgPath = path.join(ROOT, 'public', 'images', 'logo-amex-mark.svg');

    expect(fs.existsSync(fullSvgPath)).toBe(true);
    expect(fs.existsSync(compactSvgPath)).toBe(true);

    const fullSvg = fs.readFileSync(fullSvgPath, 'utf8');
    const compactSvg = fs.readFileSync(compactSvgPath, 'utf8');

    expect(fullSvg).toContain('aria-label="Sistema Amex Courier"');
    expect(fullSvg).toContain('fill="#0F172A"');
    expect(fullSvg).toContain('stop-color="#EA8800"');
    expect(fullSvg).not.toContain('<text');
    expect(fullSvg).not.toContain('<image');

    expect(compactSvg).toContain('viewBox="0 0 152 46"');
    expect(compactSvg).not.toContain('<text');
    expect(compactSvg).not.toContain('<image');
  });

  it('se integra en HeaderBar, Sidebar, LoginCard y AuthTransitionCurtain sin cajita negra ni texto duplicado, conservando PNG comercial en documentos/emails', () => {
    const headerBar = fs.readFileSync(path.join(ROOT, 'components', 'HeaderBar.tsx'), 'utf8');
    expect(headerBar).toContain('SistemaAmexLogo');
    expect(headerBar).not.toContain('logo-amex-clean.png');
    expect(headerBar).not.toContain('header-brand-divider');

    const sidebar = fs.readFileSync(path.join(ROOT, 'components', 'Sidebar.tsx'), 'utf8');
    expect(sidebar).toContain('SistemaAmexLogo');
    expect(sidebar).not.toContain('logo-amex-clean.png');

    const loginCard = fs.readFileSync(
      path.join(ROOT, 'features', 'auth', 'components', 'LoginCard.tsx'),
      'utf8'
    );
    expect(loginCard).toContain('SistemaAmexLogo');

    const curtain = fs.readFileSync(
      path.join(ROOT, 'components', 'themes', 'AuthTransitionCurtain.tsx'),
      'utf8'
    );
    expect(curtain).toContain('SistemaAmexLogo');

    // Los documentos comerciales y correos a clientes conservan el PNG comercial
    const welcomeEmail = fs.readFileSync(
      path.join(ROOT, 'lib', 'email', 'welcomeClient.ts'),
      'utf8'
    );
    expect(welcomeEmail).toContain('logo-amex-clean.png');
  });
});
