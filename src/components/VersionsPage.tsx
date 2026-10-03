import { useEffect, useState } from 'react';
import { ChevronDown, Download, ExternalLink, History, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Switch } from '../ui/switch';
import {
  CHANGELOG,
  RELEASES_URL,
  checkForUpdates,
  downloadAndInstallUpdate,
  formatReleaseDate,
  getAppVersion,
  getReleaseUrl,
  loadUpdaterPrefs,
  openReleasePage,
  relaunchApp,
  saveUpdaterPrefs,
  type UpdateStatus,
} from '../lib/updater';

export function VersionsPage({ onToast }: { onToast: (m: string) => void }) {
  const [version, setVersion] = useState<string>('…');
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoDownload, setAutoDownload] = useState<boolean>(() => loadUpdaterPrefs().autoDownload);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void getAppVersion()
      .then(setVersion)
      .catch(() => setVersion('?'));
  }, []);

  function toggleAutoDownload(next: boolean) {
    setAutoDownload(next);
    saveUpdaterPrefs({ autoDownload: next });
    onToast(next ? 'Автоскачивание обновлений включено' : 'Автоскачивание выключено — проверять будем, качать только вручную');
  }

  function toggleExpand(v: string) {
    setExpanded((p) => ({ ...p, [v]: !p[v] }));
  }

  async function onCheck() {
    setBusy(true);
    try {
      setStatus(await checkForUpdates());
    } finally {
      setBusy(false);
    }
  }

  async function onInstall() {
    setBusy(true);
    try {
      setStatus(
        await downloadAndInstallUpdate((p) =>
          setStatus({
            status: 'downloading',
            version: status?.status === 'available' ? status.version : '?',
            progress: p,
          }),
        ),
      );
    } finally {
      setBusy(false);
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

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-m)] bg-[var(--color-primary-100)] text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]">
          <History className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--color-fg)]">Версии и обновления</h1>
          <p className="text-sm text-[var(--color-muted-fg)]">
            Твоя версия <span className="money-num font-semibold text-[var(--color-fg)]">{version}</span>
            {' · '}
            <button
              type="button"
              onClick={() => void openReleasePage(RELEASES_URL)}
              className="underline decoration-dotted underline-offset-2 hover:text-[var(--color-fg)]"
            >
              все релизы на GitHub
            </button>
          </p>
        </div>
      </div>

      {/* Автообновления: тумблер + ручная проверка */}
      <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
        <div className="mb-1 flex items-center gap-2">
          <RefreshCw className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
          <h2 className="font-semibold text-[var(--color-fg)]">Обновления</h2>
        </div>

        <div className="mt-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[var(--color-fg)]">Скачивать обновления автоматически</p>
            <p className="mt-0.5 text-xs text-[var(--color-muted-fg)]">
              Проверка при запуске и раз в 12 часов остаётся всегда.
              Выключатель гасит только тихое скачивание — о новой версии сообщим, ставить будешь вручную.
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
          {status?.status === 'unconfigured' && (
            <p className="text-sm text-[var(--color-muted-fg)]">
              Сервер обновлений ещё не подключён — новые версии учитель ставит вручную
              (новый RobboBank.exe поверх старого, данные сохранятся).
            </p>
          )}
          {status?.status === 'uptodate' && (
            <p className="text-sm text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]">
              Установлена {status.version} — это последняя версия.
            </p>
          )}
          {status?.status === 'available' && (
            <div className="space-y-2">
              <p className="text-sm text-[var(--color-fg)]">
                Установлена <span className="money-num">{status.currentVersion}</span>, вышла{' '}
                <b className="money-num">{status.version}</b>
                {status.date ? ` (${formatReleaseDate(status.date)})` : ''}.
                {status.notes ? ` Что нового: ${status.notes}` : ''}
              </p>
              <Button size="sm" onClick={() => void onInstall()} disabled={busy} data-testid="update-install">
                <Download className="size-3.5" aria-hidden="true" />
                Скачать и установить
              </Button>
            </div>
          )}
          {status?.status === 'downloading' && (
            <div className="space-y-2">
              <p className="text-sm text-[var(--color-muted-fg)]">
                Скачивание {status.version}: {status.progress}%
              </p>
              <div
                className="h-2 overflow-hidden rounded-full bg-[var(--color-muted-fg)]/15"
                role="progressbar"
                aria-valuenow={status.progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-[var(--color-primary-600)] transition-[width]"
                  style={{ width: `${status.progress}%` }}
                />
              </div>
            </div>
          )}
          {status?.status === 'ready' && (
            <div className="space-y-2">
              <p className="text-sm text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]">
                Версия {status.version} установлена.
              </p>
              <Button size="sm" onClick={() => void onRelaunch()} data-testid="update-relaunch">
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Перезапустить
              </Button>
            </div>
          )}
          {status?.status === 'error' && (
            <p className="text-sm text-[var(--color-danger-text)] dark:text-[var(--color-danger-dark)]">
              Не удалось проверить: {status.message}
            </p>
          )}

          {status?.status !== 'downloading' && status?.status !== 'ready' && (
            <div className="mt-3">
              <Button size="sm" variant="outline" onClick={() => void onCheck()} disabled={busy} data-testid="update-check">
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Проверить обновления
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Все версии: твоя + история с разворотом описания */}
      <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
        <div className="mb-4 flex items-center gap-2">
          <History className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
          <h2 className="font-semibold text-[var(--color-fg)]">Все версии</h2>
        </div>
        <ul className="space-y-2">
          {CHANGELOG.map((e) => {
            const isCurrent = e.version === version;
            const isLatest = e.version === latestKnown && !isCurrent;
            const open = !!expanded[e.version];
            return (
              <li
                key={e.version}
                data-testid={`version-row-${e.version}`}
                className={cn(
                  'rounded-[var(--radius-m)] border px-3 py-2',
                  isCurrent
                    ? 'border-[var(--color-primary-500)]'
                    : 'border-[var(--color-border-color)]',
                )}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className="money-num text-[var(--color-fg)]">{e.version}</b>
                  {isCurrent && <Badge data-testid={`version-badge-current-${e.version}`}>Твоя версия</Badge>}
                  {isLatest && (
                    <span className="rounded-full bg-[var(--color-primary-100)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-primary-700)] dark:text-[var(--color-primary-300)]">
                      Самая свежая
                    </span>
                  )}
                  <span className="text-xs text-[var(--color-muted-fg)]">{e.date}</span>
                </div>
                <div className="mt-0.5 text-sm font-medium text-[var(--color-fg)]">{e.title}</div>
                {open && (
                  <div className="mt-1 text-xs leading-relaxed text-[var(--color-muted-fg)]">{e.notes}</div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toggleExpand(e.version)}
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
      </section>
    </div>
  );
}
