import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();

function collectFiles(dir: string, ext: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectFiles(full, ext, out);
    } else if (full.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Extrae bloques `@media (... max-width ...)` respetando llaves anidadas.
 */
function extractMobileMediaBlocks(css: string): Array<{ header: string; body: string }> {
  const blocks: Array<{ header: string; body: string }> = [];
  const regex = /@media[^{]*max-width[^{]*\{/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(css)) !== null) {
    const startBrace = match.index + match[0].length - 1;
    let depth = 0;
    let endIndex = startBrace;

    for (let i = startBrace; i < css.length; i += 1) {
      const ch = css[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIndex = i;
          break;
        }
      }
    }

    blocks.push({
      header: match[0].slice(0, -1).trim(),
      body: css.slice(startBrace + 1, endIndex),
    });
  }

  return blocks;
}

describe('Blindaje iOS Chrome/WKWebView — Cobertura Completa (Fases 0–3)', () => {
  it('prohíbe backdrop-filter activo (distinto de none) dentro de @media (max-width: ...) en todos los CSS', () => {
    const cssFiles = [
      join(ROOT, 'app', 'globals.css'),
      ...collectFiles(join(ROOT, 'components'), '.css'),
      ...collectFiles(join(ROOT, 'features'), '.css'),
    ].filter((f) => existsSync(f));

    const violations: string[] = [];

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf8');
      const mobileBlocks = extractMobileMediaBlocks(content);

      for (const block of mobileBlocks) {
        const cleanBody = block.body.replace(/\/\*[\s\S]*?\*\//g, '');
        const propRegex = /(?:-webkit-)?backdrop-filter\s*:\s*([^;}\n]+)/gi;
        let propMatch: RegExpExecArray | null;

        while ((propMatch = propRegex.exec(cleanBody)) !== null) {
          const val = propMatch[1].replace(/!important/gi, '').trim().toLowerCase();
          if (val !== 'none') {
            violations.push(
              `${relative(ROOT, file)} [${block.header}] -> backdrop-filter: ${propMatch[1].trim()}`
            );
          }
        }
      }
    }

    expect(
      violations,
      `Se detectó backdrop-filter en CSS móvil (causa bug de compositor iOS):\n${violations.join('\n')}`
    ).toEqual([]);
  });

  it('prohíbe backdropFilter inline con blur(...) en modales globales, primitives UI y modales de módulos', () => {
    const tsxFiles = [
      ...collectFiles(join(ROOT, 'components', 'modals'), '.tsx'),
      ...collectFiles(join(ROOT, 'components', 'ui'), '.tsx'),
      join(ROOT, 'components', 'scanner', 'MobileScannerModal.tsx'),
      join(ROOT, 'features', 'admin-users', 'components', 'AdminUsersTab.tsx'),
      join(ROOT, 'features', 'cobros', 'components', 'CobroDeliveryModal.tsx'),
      join(ROOT, 'features', 'cobros', 'components', 'CobroPaymentModal.tsx'),
      join(ROOT, 'features', 'despacho-rutas', 'components', 'RutaBuilderModal.tsx'),
      join(ROOT, 'features', 'inventory', 'modals', 'SyncTibImagesModal.tsx'),
      join(ROOT, 'features', 'manifiestos-tib', 'components', 'ManifiestosTibHistorial.tsx'),
      join(ROOT, 'features', 'manifiestos-tib', 'components', 'TibMiamiRadarView.tsx'),
    ];

    const violations: string[] = [];
    for (const file of tsxFiles) {
      const content = readFileSync(file, 'utf8');
      if (/(?:Webkit)?backdropFilter\s*:\s*['"`][^'"`]*blur\(/i.test(content)) {
        violations.push(relative(ROOT, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it('garantiza que primitives, modales globales, shell y módulos clave usen useMobileOverlayLock', () => {
    const requiredFiles = [
      'components/ui/Modal.tsx',
      'components/ui/BottomSheet.tsx',
      'components/ui/dialog/GlobalDialogModal.tsx',
      'components/modals/PdfViewerModal.tsx',
      'components/modals/ThermalLabelModal.tsx',
      'components/modals/EvidenciaPhotoModal.tsx',
      'components/modals/PhotoViewerModal.tsx',
      'features/dashboard/components/DesktopSidebarShell.tsx',
      'features/despacho-rutas/components/RutaBuilderModal.tsx',
      'features/scanner/components/ScannerTab.tsx',
      'features/cobros/components/CobroDeliveryModal.tsx',
      'features/cobros/components/CobroPaymentModal.tsx',
      'features/cobros/components/DirectorioClienteModal.tsx',
      'features/cobros/components/RegistrarCobroDiarioModal.tsx',
      'features/cobros/modals/VoucherViewerModal.tsx',
      'features/inventory/components/InventoryTab.tsx',
      'features/boletas-shalom/components/BoletasShalomTab.tsx',
      'features/invoices/components/InvoicesTab.tsx',
      'features/formato-entrega/components/FormatoEntregaTab.tsx',
      'features/rotulos/components/RotulosA4Tab.tsx',
      'features/dni-matrix/components/DniMatrixTab.tsx',
      'features/live-sheets/components/LiveSheetsTab.tsx',
      'features/admin-users/components/AdminUsersTab.tsx',
      'features/configuracion/components/ConfiguracionTab.tsx',
    ];

    for (const relPath of requiredFiles) {
      const content = readFileSync(join(ROOT, relPath), 'utf8');
      expect(content, `${relPath} debe usar useMobileOverlayLock`).toContain('useMobileOverlayLock');
    }
  });

  it('garantiza cobertura de hojas responsivas móviles en todos los 18 módulos del sistema', () => {
    const moduleMobileCss = [
      'features/dashboard/styles/dashboard-mobile.css',
      'features/live-sheets/styles/live-sheets-mobile.css',
      'features/inventory/styles/inventory.css',
      'features/cobros/styles/cobros-mobile.css',
      'features/scanner/styles/scanner-mobile.css',
      'features/dni-matrix/styles/dni-matrix-mobile.css',
      'features/rotulos/styles/rotulos-mobile.css',
      'features/boletas-shalom/components/boletas-shalom.css',
      'features/formato-entrega/styles/formato-entrega-mobile.css',
      'features/invoices/components/invoices.css',
      'features/info-amex/components/infoAmex.css',
      'features/inventory-jobs/styles/inventory-jobs-mobile.css',
      'features/auditoria/styles/auditoria-mobile.css',
      'features/admin-users/styles/admin-users-mobile.css',
      'features/despacho-rutas/styles/despacho-mobile.css',
      'features/manifiestos-tib/styles/manifiestos-mobile.css',
      'features/configuracion/styles/configuracion-mobile.css',
      'features/auth/styles/login.css',
    ];

    for (const relPath of moduleMobileCss) {
      const fullPath = join(ROOT, relPath);
      expect(existsSync(fullPath), `Falta hoja responsiva: ${relPath}`).toBe(true);
      const css = readFileSync(fullPath, 'utf8');
      expect(css, `${relPath} debe contener media query móvil`).toMatch(/@media\s*\(\s*max-width:/i);
    }
  });

  it('verifica configuración PWA ligera y safe-area viewport-fit=cover en app/layout.tsx y app/manifest.ts', () => {
    const layoutContent = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8');
    expect(layoutContent).toContain('viewportFit: "cover"');
    expect(layoutContent).toContain('manifest: "/manifest.webmanifest"');

    const manifestPath = join(ROOT, 'app', 'manifest.ts');
    expect(existsSync(manifestPath)).toBe(true);
    const manifestContent = readFileSync(manifestPath, 'utf8');
    expect(manifestContent).toContain("display: 'standalone'");
  });
});
