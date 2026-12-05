import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  DatabaseBackup,
  Download,
  ExternalLink,
  FolderOpen,
  History,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Sun,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { isTauriRuntime } from '../api/client';
import {
  CHANGELOG,
  checkForUpdates,
  downloadAndInstallUpdate,
  formatReleaseDate,
  getAppVersion,
  getReleaseUrl,
  loadUpdaterPrefs,
  openReleasePage,
  RELEASES_URL,
  relaunchApp,
  saveUpdaterPrefs,
  type UpdateStatus,
} from '../domain/updater';
import { cn } from '../domain/utils';
import { mapBusinessError } from '../domain/validation';
import { useAppActions } from '../store/appStore';
import { setThemeMode, useThemeState } from '../store/themeStore';
import type { BackupInfo, ThemeMode } from '../types';
import { RestoreConfirmDialog, type RestoreCounts } from '../components/ConfirmDialog';
import { PalettePicker } from '../components/PalettePicker';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Switch } from '../components/ui/switch';

const THEME_MODES: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: 'light', label: 'Светлая', icon: Sun },
  { mode: 'dark', label: 'Тёмная', icon: Moon },
  { mode: 'system', label: 'Системная', icon: Monitor },
];

function countSnapshot(text: string): RestoreCounts | null {
  try {
    const parsed = JSON.parse(text) as { students?: unknown; operations?: unknown };
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.students) || !Array.isArray(parsed.operations)) return null;
    return { students: parsed.students.length, operations: parsed.operations.length };
  } catch {
    return null;
  }
}

function downloadJsonFile(json: string, fileName: string) {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsPage() {
  const { mode } = useThemeState();
  const actions = useAppActions();

  // Backup state
  const fileRef = useRef<HTMLInputElement>(null);
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    text: string;
    counts: RestoreCounts | null;
  } | null>(null);

  // Updater & versions state
  const [appVersion, setAppVersion] = useState<string>('…');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [autoDownload, setAutoDownload] = useState<boolean>(() => loadUpdaterPrefs().autoDownload);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const refreshBackupInfo = useCallback(async () => {
    try {
      const info = await actions.getBackupInfo();
      setBackupInfo(info);
    } catch {
      // ignore outside Tauri or transient errors
    }
  }, [actions]);

  useEffect(() => {
    let cancelled = false;
    void actions
      .getBackupInfo()
      .then((info) => {
        if (!cancelled) setBackupInfo(info);
      })
      .catch(() => {});
    void getAppVersion()
      .then((v) => {
        if (!cancelled) setAppVersion(v);
      })
      .catch(() => {
        if (!cancelled) setAppVersion('?');
      });
    return () => {
      cancelled = true;
    };
  }, [actions]);

  async function handleExportJson() {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupError(null);
    try {
      const json = await actions.exportBackupJson();
      const fileName = `robbo-backup-${new Date().toISOString().slice(0, 10)}.json`;
      downloadJsonFile(json, fileName);
      toast.success(`Копия ${fileName} сохранена в «Загрузки» — перенесите на флешку`);
    } catch (e) {
      const msg = mapBusinessError(e);
      setBackupError(msg);
      toast.error(msg);
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCreateBackupNow() {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupError(null);
    try {
      const res = await actions.createBackupNow();
      await refreshBackupInfo();
      toast.success(`Автокопия создана: ${res.file_name}`);
    } catch (e) {
      const msg = mapBusinessError(e);
      setBackupError(msg);
      toast.error(msg);
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleOpenBackupsFolder() {
    if (!isTauriRuntime()) {
      toast.info('В веб-предпросмотре данные хранятся в памяти браузера');
      return;
    }
    setBackupError(null);
    try {
      await actions.openBackupsFolder();
    } catch (e) {
      const msg = mapBusinessError(e);
      setBackupError(msg);
      toast.error(msg);
    }
  }

  function resetRestoreFile() {
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleBackupFile(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setPendingRestore({ fileName: file.name, text, counts: countSnapshot(text) });
  }

  async function confirmRestore() {
    if (!pendingRestore || backupBusy) return;
    const { text } = pendingRestore;
    setBackupBusy(true);
    setBackupError(null);
    try {
      const res = await actions.importBackupJson(text);
      setPendingRestore(null);
      await refreshBackupInfo();
      toast.success(
        res.repair_notes.length > 0
          ? `Данные восстановлены из JSON. ${res.repair_notes.join('; ')}`
          : 'Данные восстановлены из JSON',
      );
    } catch (e) {
      setPendingRestore(null);
      const msg = mapBusinessError(e);
      setBackupError(msg);
      toast.error(msg);
    } finally {
      setBackupBusy(false);
      resetRestoreFile();
    }
  }

  function toggleAutoDownload(next: boolean) {
    setAutoDownload(next);
    saveUpdaterPrefs({ autoDownload: next });
    toast.success(
      next
        ? 'Автоскачивание обновлений включено'
        : 'Автоскачивание выключено — проверять будем, качать только вручную',
    );
  }

  async function onCheckUpdates() {
    setUpdateBusy(true);
    try {
      setUpdateStatus(await checkForUpdates());
    } finally {
      setUpdateBusy(false);
    }
  }

  async function onInstallUpdate() {
    setUpdateBusy(true);
    try {
      setUpdateStatus(
        await downloadAndInstallUpdate((p) =>
          setUpdateStatus({
            status: 'downloading',
            version: updateStatus?.status === 'available' ? updateStatus.version : '?',
            progress: p,
          }),
        ),
      );
    } finally {
      setUpdateBusy(false);
    }
  }

  async function onRelaunch() {
    try {
      await relaunchApp();
    } catch {
      toast.error('Не удалось перезапустить — закройте и откройте приложение вручную');
    }
  }

  const latestKnown = CHANGELOG[0]?.version;
  const inTauri = isTauriRuntime();
  const isMemoryPreview = !inTauri || backupInfo?.backups_dir === 'memory://backups';

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-4xl space-y-4 pb-8">
        {/* Карточка 1: Оформление */}
        <Card className="p-5" data-testid="settings-card-appearance">
          <div className="mb-1 flex items-center gap-2">
            <Palette className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
            <h2 className="font-semibold text-[var(--color-fg)]">Оформление</h2>
          </div>
          <p className="mb-4 text-xs text-[var(--color-muted-fg)]">
            Тема и цветовая палитра применяются сразу и сохраняются на этом устройстве
          </p>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-[var(--color-muted-fg)]">Режим темы</span>
              <div
                className="inline-flex rounded-[var(--radius-m)] bg-[var(--color-muted)] p-1"
                role="group"
                aria-label="Режим темы"
              >
                {THEME_MODES.map(({ mode: itemMode, label, icon: Icon }) => {
                  const active = mode === itemMode;
                  return (
                    <button
                      key={itemMode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setThemeMode(itemMode)}
                      data-testid={`settings-theme-${itemMode}`}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-s)] px-3 py-1.5 text-xs font-semibold transition-colors',
                        active
                          ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                          : 'text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]',
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm text-[var(--color-muted-fg)]">Палитра (6 тем)</p>
              <PalettePicker testIdPrefix="settings-palette" />
            </div>
          </div>
        </Card>

        {/* Карточка 2: Резервные копии */}
        <Card className="p-5" data-testid="settings-card-backups">
          <div className="mb-1 flex items-center gap-2">
            <DatabaseBackup className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
            <h2 className="font-semibold text-[var(--color-fg)]">Резервные копии</h2>
          </div>
          <p className="mb-4 text-xs text-[var(--color-muted-fg)]">
            При каждом закрытии программа сама сохраняет автокопию базы (хранятся последние 10). Для переноса на флешку используйте копию JSON.
          </p>

          {backupError && (
            <p
              role="alert"
              className="mb-3 rounded-[var(--radius-m)] bg-[var(--color-danger-light)] px-2.5 py-2 text-xs text-[var(--color-danger-text)] dark:bg-[var(--color-danger-fill)]/20 dark:text-[var(--color-danger-dark)]"
            >
              {backupError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleExportJson()}
              disabled={backupBusy}
              data-testid="backup-export-json"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Сохранить копию на флешку (JSON)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileRef.current?.click()}
              disabled={backupBusy}
              data-testid="backup-import-json"
            >
              <Upload className="size-3.5" aria-hidden="true" />
              Восстановить из файла JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleCreateBackupNow()}
              disabled={backupBusy}
              data-testid="backup-create-now"
            >
              Создать автокопию сейчас
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleOpenBackupsFolder()}
              data-testid="backup-open-folder"
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              Открыть папку с автобэкапами
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleBackupFile(e.target.files?.[0] ?? null)}
              data-testid="backup-file-input"
            />
          </div>

          {backupInfo && (
            <div
              className="mt-3 rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-3 py-2 text-xs text-[var(--color-muted-fg)]"
              data-testid="backup-info-box"
            >
              <div>
                Автокопий в папке: <b className="money-num text-[var(--color-fg)]">{backupInfo.files.length}</b>
                {backupInfo.last_backup_at ? ` · последняя: ${formatReleaseDate(backupInfo.last_backup_at)}` : ''}
              </div>
              <div className="mt-0.5 truncate text-[11px]">
                {isMemoryPreview ? (
                  <span>Веб-предпросмотр: данные в памяти</span>
                ) : (
                  backupInfo.backups_dir && <span className="font-mono">{backupInfo.backups_dir}</span>
                )}
              </div>
            </div>
          )}
        </Card>

        {/* Карточка 3: Обновления и версии */}
        <Card className="p-5" data-testid="settings-card-updates">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
              <h2 className="font-semibold text-[var(--color-fg)]">Обновления и версии</h2>
            </div>
            <Badge variant="secondary" className="money-num" data-testid="settings-app-version">
              v{appVersion}
            </Badge>
          </div>

          <p className="text-xs text-[var(--color-muted-fg)]">
            Текущая версия: <span className="money-num font-semibold text-[var(--color-fg)]">{appVersion}</span>
            {' · '}
            <button
              type="button"
              onClick={() => void openReleasePage(RELEASES_URL)}
              className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-[var(--color-fg)]"
            >
              все релизы на GitHub
            </button>
          </p>

          <div className="mt-3 flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[var(--color-fg)]">Скачивать обновления автоматически</p>
              <p className="mt-0.5 text-xs text-[var(--color-muted-fg)]">
                Проверка при запуске и раз в 12 часов. Выключатель отключает только фоновое скачивание.
              </p>
            </div>
            <Switch
              checked={autoDownload}
              onChange={toggleAutoDownload}
              testId="auto-download-toggle"
              label="Скачивать обновления автоматически"
            />
          </div>

          <div className="mt-4">
            {updateStatus?.status === 'unconfigured' && (
              <p className="text-sm text-[var(--color-muted-fg)]">
                Сервер обновлений ещё не подключён — новые версии ставятся вручную.
              </p>
            )}
            {updateStatus?.status === 'uptodate' && (
              <p className="text-sm text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]">
                Установлена {updateStatus.version} — это последняя версия.
              </p>
            )}
            {updateStatus?.status === 'available' && (
              <div className="space-y-2">
                <p className="text-sm text-[var(--color-fg)]">
                  Установлена <span className="money-num">{updateStatus.currentVersion}</span>, вышла{' '}
                  <b className="money-num">{updateStatus.version}</b>
                  {updateStatus.date ? ` (${formatReleaseDate(updateStatus.date)})` : ''}.
                  {updateStatus.notes ? ` Что нового: ${updateStatus.notes}` : ''}
                </p>
                <Button size="sm" onClick={() => void onInstallUpdate()} disabled={updateBusy} data-testid="update-install">
                  <Download className="size-3.5" aria-hidden="true" />
                  Скачать и установить
                </Button>
              </div>
            )}
            {updateStatus?.status === 'downloading' && (
              <div className="space-y-2">
                <p className="text-sm text-[var(--color-muted-fg)]">
                  Скачивание {updateStatus.version}: {updateStatus.progress}%
                </p>
                <div
                  className="h-2 overflow-hidden rounded-full bg-[var(--color-muted-fg)]/15"
                  role="progressbar"
                  aria-valuenow={updateStatus.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full bg-[var(--color-primary-600)] transition-[width]"
                    style={{ width: `${updateStatus.progress}%` }}
                  />
                </div>
              </div>
            )}
            {updateStatus?.status === 'ready' && (
              <div className="space-y-2">
                <p className="text-sm text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]">
                  Версия {updateStatus.version} установлена.
                </p>
                <Button size="sm" onClick={() => void onRelaunch()} data-testid="update-relaunch">
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Перезапустить
                </Button>
              </div>
            )}
            {updateStatus?.status === 'error' && (
              <p className="text-sm text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
                Не удалось проверить: {updateStatus.message}
              </p>
            )}

            {updateStatus?.status !== 'downloading' && updateStatus?.status !== 'ready' && (
              <div className="mt-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void onCheckUpdates()}
                  disabled={updateBusy}
                  data-testid="update-check"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Проверить обновления
                </Button>
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-[var(--color-border-color)] pt-4">
            <h3 className="mb-2.5 text-sm font-semibold text-[var(--color-fg)]">История версий</h3>
            <ul className="space-y-2">
              {CHANGELOG.map((e) => {
                const isCurrent = e.version === appVersion;
                const isLatest = e.version === latestKnown && !isCurrent;
                const open = !!expanded[e.version];
                return (
                  <li
                    key={e.version}
                    data-testid={`version-row-${e.version}`}
                    className={cn(
                      'rounded-[var(--radius-m)] border px-3 py-2',
                      isCurrent ? 'border-[var(--color-primary-500)]' : 'border-[var(--color-border-color)]',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <b className="money-num text-[var(--color-fg)]">{e.version}</b>
                      {isCurrent && <Badge data-testid={`version-badge-current-${e.version}`}>Твоя версия</Badge>}
                      {isLatest && <Badge variant="secondary">Самая свежая</Badge>}
                      <span className="text-xs text-[var(--color-muted-fg)]">{e.date}</span>
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-[var(--color-fg)]">{e.title}</div>
                    {open && <div className="mt-1 text-xs leading-relaxed text-[var(--color-muted-fg)]">{e.notes}</div>}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExpanded((p) => ({ ...p, [e.version]: !p[e.version] }))}
                        aria-expanded={open}
                        data-testid={`version-expand-${e.version}`}
                        className="h-7 px-2 text-xs"
                      >
                        <ChevronDown
                          className={cn('size-3.5 transition-transform', open && 'rotate-180')}
                          aria-hidden="true"
                        />
                        {open ? 'Свернуть описание' : 'Развернуть описание'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void openReleasePage(getReleaseUrl(e.version))}
                        data-testid={`version-release-${e.version}`}
                        className="h-7 px-2 text-xs"
                      >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                        Страница релиза
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>

        {pendingRestore && (
          <RestoreConfirmDialog
            fileName={pendingRestore.fileName}
            counts={pendingRestore.counts}
            busy={backupBusy}
            onConfirm={() => void confirmRestore()}
            onCancel={() => {
              if (backupBusy) return;
              setPendingRestore(null);
              resetRestoreFile();
            }}
          />
        )}
      </div>
    </div>
  );
}
