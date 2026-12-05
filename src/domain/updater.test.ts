import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_VERSION,
  CHANGELOG,
  DEFAULT_UPDATER_PREFS,
  RELEASES_URL,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CONFIGURED,
  checkForUpdates,
  downloadAndInstallUpdate,
  formatReleaseDate,
  getAppVersion,
  getReleaseUrl,
  isNewer,
  loadUpdaterPrefs,
  saveUpdaterPrefs,
  startAutoUpdater,
} from './updater';

describe('updater helpers', () => {
  it('isNewer сравнивает semver', () => {
    expect(isNewer('0.2.0', '0.1.8')).toBe(true);
    expect(isNewer('v1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.1.8', '0.2.0')).toBe(false);
  });

  it('версия 0.2.0 и CHANGELOG', async () => {
    expect(APP_VERSION).toBe('0.2.0');
    expect(await getAppVersion()).toBe('0.2.0');
    expect(CHANGELOG[0].version).toBe('0.2.0');
    for (const e of CHANGELOG) {
      expect(e.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(e.notes.length).toBeGreaterThan(0);
    }
  });

  it('вне Tauri checkForUpdates / downloadAndInstallUpdate не падают', async () => {
    expect(UPDATE_CONFIGURED).toBe(true);
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(12 * 60 * 60 * 1000);
    const st = await checkForUpdates();
    expect(typeof st.status).toBe('string');
    const dl = await downloadAndInstallUpdate();
    expect(typeof dl.status).toBe('string');
    const stop = startAutoUpdater({ onDownloaded: () => {} });
    stop();
  });

  it('formatReleaseDate и GitHub URLs', () => {
    expect(formatReleaseDate('2026-11-29T10:00:00.000Z')).toContain('2026');
    expect(formatReleaseDate(null)).toBe('');
    expect(formatReleaseDate('bad')).toBe('');
    expect(getReleaseUrl('0.2.0')).toBe('https://github.com/LuMon1xxx/robbo-bank-local/releases/tag/v0.2.0');
    expect(RELEASES_URL).toBe('https://github.com/LuMon1xxx/robbo-bank-local/releases');
  });
});

describe('updaterPrefs', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
    });
  });

  it('по умолчанию autoDownload=true и сохраняется', () => {
    expect(loadUpdaterPrefs()).toEqual(DEFAULT_UPDATER_PREFS);
    saveUpdaterPrefs({ autoDownload: false });
    expect(loadUpdaterPrefs()).toEqual({ autoDownload: false });
  });
});
