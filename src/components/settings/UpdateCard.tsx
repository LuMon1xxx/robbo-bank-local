import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import {
  CHANGELOG,
  checkForUpdates,
  downloadAndInstallUpdate,
  formatReleaseDate,
  getAppVersion,
  relaunchApp,
  type UpdateStatus,
} from '../../lib/updater';

export function UpdateCard() {
  const [version, setVersion] = useState<string>('…');
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getAppVersion()
      .then(setVersion)
      .catch(() => setVersion('?'));
  }, []);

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
      setStatus(await downloadAndInstallUpdate((p) =>
        setStatus({ status: 'downloading', version: status?.status === 'available' ? status.version : '?', progress: p }),
      ));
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

  return (
    <section className="rounded-[var(--radius-l)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-5">
      <div className="mb-1 flex items-center gap-2">
        <RefreshCw className="size-4 text-[var(--color-primary-500)]" aria-hidden="true" />
        <h2 className="font-semibold text-[var(--color-fg)]">Обновления</h2>
      </div>
      <p className="mb-4 text-xs text-[var(--color-muted-fg)]">
        Текущая версия: <span className="money-num font-semibold">{version}</span>
        <br />
        Приложение само проверяет обновления при запуске и каждые 12 часов —
        кнопки ниже нужны только для ручной проверки.
      </p>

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
            className="h-2 overflow-hidden rounded-full bg-[var(--color-muted-fg)/15]"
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

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]">
          Что нового в версиях
        </summary>
        <ul className="mt-2 space-y-2">
          {CHANGELOG.map((e) => (
            <li key={e.version} className="rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-3 py-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b className="money-num">{e.version}</b>
                <span className="text-xs text-[var(--color-muted-fg)]">{e.date}</span>
              </div>
              <div className="font-medium text-[var(--color-fg)]">{e.title}</div>
              <div className="text-xs text-[var(--color-muted-fg)]">{e.notes}</div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
