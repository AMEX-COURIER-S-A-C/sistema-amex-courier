import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SYSTEM_MODULES,
  SCANNER_SUBMODULES,
  COBROS_SUBMODULES,
  MANIFIESTOS_TIB_SUBMODULES,
} from '@/lib/navigation/registry';

const ROOT = process.cwd();

describe('Cobertura de Skeletons Reales y Responsivos en los 19 Módulos', () => {
  const skeletonSource = readFileSync(join(ROOT, 'components', 'ui', 'Skeleton.tsx'), 'utf8');
  const registrySource = readFileSync(
    join(ROOT, 'features', 'dashboard', 'components', 'dashboard-tab-registry.tsx'),
    'utf8'
  );
  const pageSource = readFileSync(join(ROOT, 'app', 'page.tsx'), 'utf8');

  it('cubre los 19 módulos y todos los submódulos en PageSkeleton sin caer en default', () => {
    const allTabIds = [
      ...SYSTEM_MODULES.map((m) => m.tabId),
      ...SCANNER_SUBMODULES.map((s) => s.tabId),
      ...COBROS_SUBMODULES.map((s) => s.tabId),
      ...MANIFIESTOS_TIB_SUBMODULES.map((s) => s.tabId),
    ];

    for (const tabId of allTabIds) {
      expect(
        skeletonSource,
        `PageSkeleton debe manejar explícitamente el tab '${tabId}'`
      ).toContain(`case '${tabId}':`);
    }
  });

  it('asigna skeletons dedicados en dashboard-tab-registry.tsx en lugar de DashboardSkeleton genérico', () => {
    const dedicatedSkeletons = [
      'DirectorioClientesSkeleton',
      'InfoAmexSkeleton',
      'InventarioJobsSkeleton',
      'AuditoriaSkeleton',
      'AdminUsersSkeleton',
      'DespachoRutasSkeleton',
      'ManifiestosTibSkeleton',
      'ConfiguracionSkeleton',
      'HerramientasSkeleton',
    ];

    for (const name of dedicatedSkeletons) {
      expect(skeletonSource).toContain(`export function ${name}(`);
      expect(registrySource).toContain(name);
    }
  });

  it('elimina grids fijos de escritorio (480px/500px inline) en Skeleton.tsx para evitar desbordamiento móvil', () => {
    expect(skeletonSource).not.toMatch(/gridTemplateColumns:\s*['"`](?:480|500)px\s+1fr['"`]/);
    expect(skeletonSource).toContain('skeleton-split-a4');
  });

  it('integra TopSyncBar en app/page.tsx para indicar sincronizaciones silenciosas en segundo plano', () => {
    expect(pageSource).toContain('TopSyncBar');
    expect(pageSource).toContain('isGlobalRefreshing && !isLoadingInitialData');
  });

  it('muestra skeleton de transición uniforme (~200ms) en DashboardTabContent al cambiar de módulo o submódulo', () => {
    const contentSource = readFileSync(
      join(ROOT, 'features', 'dashboard', 'components', 'DashboardTabContent.tsx'),
      'utf8'
    );
    expect(contentSource).toContain('TAB_SWITCH_SKELETON_MS = 200');
    expect(contentSource).toContain('isLoadingInitialData || isTabTransitioning');
    expect(contentSource).toContain('amex-tab-stage');
  });
});
