import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLOSE_HOVER_DELAY_MS,
  OPEN_HOVER_DELAY_MS,
} from '@/features/dashboard/components/DesktopSidebarShell';

const root = process.cwd();

describe('Desktop Sidebar Hover & FPS Performance Guard', () => {
  it('elimina filter:blur y transition:filter sobre .main-content en app/globals.css', () => {
    const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8');

    expect(css).not.toMatch(/\.desktop-sidebar-peeking\s+\.main-content\s*\{[^}]*filter:\s*blur/i);
    expect(css).not.toMatch(/\.main-content\s*\{[^}]*transition:\s*filter/i);
    expect(css).not.toMatch(/\.desktop-sidebar-edge-tab\s*\{[^}]*backdrop-filter:/i);
    expect(css).not.toMatch(/\.desktop-sidebar-edge-tab\s*\{[^}]*transition:[^;]*width\s+/i);

    expect(css).toContain('translate3d(-105%, 0, 0)');
    expect(css).toContain('contain: layout style paint;');
    expect(css).toContain('.desktop-sidebar-edge-tab.is-peeking');
  });

  it('mantiene aislado el estado peek en DesktopSidebarShell y memoizados los paneles principales', () => {
    const shellSrc = readFileSync(
      resolve(root, 'features/dashboard/components/DesktopSidebarShell.tsx'),
      'utf8'
    );
    const pageSrc = readFileSync(resolve(root, 'app/page.tsx'), 'utf8');
    const tabContentSrc = readFileSync(
      resolve(root, 'features/dashboard/components/DashboardTabContent.tsx'),
      'utf8'
    );
    const sidebarSrc = readFileSync(resolve(root, 'components/Sidebar.tsx'), 'utf8');
    const headerSrc = readFileSync(resolve(root, 'components/HeaderBar.tsx'), 'utf8');

    expect(OPEN_HOVER_DELAY_MS).toBeGreaterThanOrEqual(80);
    expect(CLOSE_HOVER_DELAY_MS).toBeGreaterThanOrEqual(180);

    expect(shellSrc).toContain('isDesktopPeeking={isDesktopSidebarPeeking}');
    expect(shellSrc).toContain('suppressReopenRef');
    expect(shellSrc).toMatch(/handleDesktopSidebarEnter[\s\S]{0,120}schedulePeekOpen/);
    const css = readFileSync(resolve(root, 'app/globals.css'), 'utf8');
    expect(css).toContain('amexSidebarPeekIn');
    expect(pageSrc).not.toContain('isDesktopSidebarPeeking');
    expect(tabContentSrc).toContain('memo(DashboardTabContent)');
    expect(sidebarSrc).toContain('React.memo(Sidebar)');
    expect(headerSrc).toContain('React.memo(HeaderBar)');
  });
});
