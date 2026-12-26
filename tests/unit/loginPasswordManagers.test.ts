import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

describe('Login: compatibilidad con gestores de contraseñas (Android / iPhone)', () => {
  const card = read('features', 'auth', 'components', 'LoginCard.tsx');

  it('usa autocomplete=username + name estándar y desactiva autocorrección en el correo', () => {
    expect(card).toContain('name="username"');
    expect(card).toContain('autoComplete="username"');
    expect(card).toContain('autoCapitalize="none"');
    expect(card).not.toContain('autoComplete="email"');
  });

  it('declara name y autocomplete correctos para contraseña actual/nueva y formulario con method/action', () => {
    expect(card).toContain("'new-password' : 'current-password'");
    expect(card).toContain("name={isRecoveryMode ? 'new-password' : 'password'}");
    expect(card).toContain('method="post"');
    expect(card).toContain('action="/login"');
  });

  it('mantiene el formulario montado durante la transición (cortina superpuesta), lee FormData y evita forzar Google Password Manager', () => {
    const page = read('app', 'login', 'page.tsx');
    expect(page).not.toMatch(/if \(auth\.isTransitioningIn\) \{\s*return/);
    expect(page).toContain('position: \'fixed\'');

    const hook = read('features', 'auth', 'hooks', 'useLoginAuth.ts');
    expect(hook).not.toContain('PasswordCredential');
    expect(hook).not.toContain('navigator.credentials');
    expect(hook).toContain("formData?.get('username')");
  });
});
