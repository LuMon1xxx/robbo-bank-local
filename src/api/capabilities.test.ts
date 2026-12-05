import { describe, expect, it } from 'vitest';
import capsRaw from '../../src-tauri/capabilities/default.json?raw';

function loadPermissions(): string[] {
  const parsed = JSON.parse(capsRaw) as { permissions?: unknown[] };
  return (parsed.permissions ?? []).filter((p): p is string => typeof p === 'string');
}

describe('capabilities/default.json (v0.2.0)', () => {
  it('содержит нужные Tauri v2 права и не содержит устаревших sql/fs прав', () => {
    const perms = loadPermissions();
    expect(perms).toContain('core:default');
    expect(perms).toContain('core:window:allow-destroy');
    expect(perms).toContain('updater:default');
    expect(perms).toContain('process:default');
    expect(perms).toContain('opener:default');

    expect(perms.some((p) => p.startsWith('sql:'))).toBe(false);
    expect(perms.some((p) => p.startsWith('fs:'))).toBe(false);
  });
});
