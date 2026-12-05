export const APP_VERSION = '0.2.0';
export const UPDATE_CONFIGURED = true;
export const UPDATE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

export type UpdateStatus =
  | { status: 'unconfigured' }
  | { status: 'uptodate'; version: string }
  | {
      status: 'available';
      version: string;
      currentVersion: string;
      date: string | null;
      notes: string | null;
    }
  | { status: 'downloading'; version: string; progress: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string };

export function isNewer(latest: string, current: string): boolean {
  const parse = (v: string): number[] =>
    v
      .trim()
      .replace(/^[vV=]/, '')
      .split(/[+-]/)[0]
      .split('.')
      .map((p) => {
        const n = parseInt(p.replace(/[^0-9]/g, ''), 10);
        return Number.isFinite(n) ? n : 0;
      });
  const a = parse(latest);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

export async function getAppVersion(): Promise<string> {
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return APP_VERSION;
  }
}

let pendingVersion: string | null = null;

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!UPDATE_CONFIGURED) return { status: 'unconfigured' };
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      return { status: 'uptodate', version: await getAppVersion() };
    }
    pendingVersion = update.version;
    return {
      status: 'available',
      version: update.version,
      currentVersion: update.currentVersion,
      date: update.date ?? null,
      notes: update.body ?? null,
    };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

export async function downloadAndInstallUpdate(
  onProgress?: (pct: number) => void,
): Promise<UpdateStatus> {
  if (!UPDATE_CONFIGURED) return { status: 'unconfigured' };
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      return { status: 'uptodate', version: await getAppVersion() };
    }
    pendingVersion = update.version;
    let done = 0;
    let total = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? 0;
        done = 0;
      } else if (event.event === 'Progress') {
        done += event.data.chunkLength;
        if (total > 0) onProgress?.(Math.min(100, Math.round((done / total) * 100)));
      } else if (event.event === 'Finished') {
        onProgress?.(100);
      }
    });
    return { status: 'ready', version: update.version };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

export async function relaunchApp(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}

export function getPendingVersion(): string | null {
  return pendingVersion;
}

export function formatReleaseDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  notes: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.2.0',
    date: '5 декабря 2026',
    title: 'RobboBank 2.0: полный редизайн интерфейса, Касса призов и нативный SQLite',
    notes:
      'Пульт урока «Группы» без скролла на ноутбуках с левой рейкой групп, пристыкованной массовой панелью (живой прогноз баланса и исключение должников в 1 клик), быстрой наградой +N ⚡, поповером «Последние (N)» с отменой отдельного ученика, повтором строго по группе; новая «Касса / Магазин призов» (Ctrl+M) для потоковой выдачи призов с инлайн-созданием призов; чёткое цветовое разделение + (изумруд) и − (алый) во всех 6 палитрах (WCAG AA, светлая и тёмная темы), значок монеты RobboCoin; обновлённые Ctrl+K, карточка ученика, разделы «Ученики», «Причины», «Отчёты», «Настройки», нативная база SQLite без потерь при закрытии.',
  },
  {
    version: '0.1.8',
    date: '10 октября 2026',
    title: 'Надёжность и удобство: поиск, повторы, Undo, дедуп',
    notes:
      'Глобальный поиск ученика по Ctrl+K, «Начислить группе», «Повторить прошлое занятие», отмена массового начисления, дедупликация Excel-импорта.',
  },
  {
    version: '0.1.7',
    date: '3 октября 2026',
    title: 'Ученики и группы: редизайн, раздел «Причины»',
    notes:
      'Единый диалог операций, карточки групп со статистикой, раздел «Причины», маска даты рождения и календарь.',
  },
  {
    version: '0.1.6',
    date: '26 сентября 2026',
    title: 'Крестик закрывает, автобэкап пишется',
    notes: 'Исправлено закрытие окна и запись автобэкапов при выходе.',
  },
  {
    version: '0.1.5',
    date: '19 сентября 2026',
    title: 'Группы с расписанием, один учитель',
    notes: 'День недели и время занятий у групп, единый учитель.',
  },
  {
    version: '0.1.4',
    date: '19 сентября 2026',
    title: 'Логотип «Мир Робот» и 6 палитр',
    notes: 'Логотип в сайдбаре и установщике, 6 готовых тем оформления.',
  },
];

export const RELEASES_REPO = 'LuMon1xxx/robbo-bank-local';
export const RELEASES_URL = `https://github.com/${RELEASES_REPO}/releases`;

export function getReleaseUrl(version: string): string {
  const v = version.trim().replace(/^[vV=]/, '');
  return `https://github.com/${RELEASES_REPO}/releases/tag/v${v}`;
}

export async function openReleasePage(url: string): Promise<void> {
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export interface UpdaterPrefs {
  autoDownload: boolean;
}

export const UPDATER_PREFS_KEY = 'robbo.updater.prefs';
export const DEFAULT_UPDATER_PREFS: UpdaterPrefs = { autoDownload: true };

export function loadUpdaterPrefs(): UpdaterPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_UPDATER_PREFS };
  try {
    const raw = localStorage.getItem(UPDATER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_UPDATER_PREFS };
    const parsed = JSON.parse(raw) as Partial<UpdaterPrefs>;
    return {
      autoDownload: parsed.autoDownload === false ? false : true,
    };
  } catch {
    return { ...DEFAULT_UPDATER_PREFS };
  }
}

export function saveUpdaterPrefs(prefs: UpdaterPrefs): void {
  localStorage.setItem(UPDATER_PREFS_KEY, JSON.stringify(prefs));
}

export interface AutoUpdaterEvents {
  onDownloaded?: (version: string) => void;
  onAvailable?: (version: string) => void;
  onError?: (message: string) => void;
}

export interface AutoUpdaterOptions {
  autoDownload?: boolean;
}

export function startAutoUpdater(
  events: AutoUpdaterEvents = {},
  options: AutoUpdaterOptions = {},
): () => void {
  if (!UPDATE_CONFIGURED) return () => {};
  let stopped = false;
  async function tick() {
    try {
      const autoDownload = options.autoDownload ?? loadUpdaterPrefs().autoDownload;
      const st = await checkForUpdates();
      if (stopped) return;
      if (st.status === 'available') {
        if (!autoDownload) {
          events.onAvailable?.(st.version);
          return;
        }
        const done = await downloadAndInstallUpdate();
        if (stopped) return;
        if (done.status === 'ready') events.onDownloaded?.(done.version);
      }
    } catch (e) {
      events.onError?.(e instanceof Error ? e.message : String(e));
    }
  }
  void tick();
  const id = setInterval(() => void tick(), UPDATE_CHECK_INTERVAL_MS);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}
