import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import {
  BarChart3,
  Download,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShoppingBag,
  Tag,
  Users,
} from 'lucide-react';
import { MSK_OFFSET_MS } from './domain/reports';
import { showBackupExportToast } from './domain/toast';
import { cn } from './domain/utils';
import { mapBusinessError } from './domain/validation';
import { useAppActions, useAppState } from './store/appStore';
import { useThemeState } from './store/themeStore';
import type { Student } from './types';
import { CommandMenu } from './components/CommandMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ImportStudentsDialog } from './components/ImportStudentsDialog';
import { OperationDialog } from './components/OperationDialog';
import { PrizeShopDrawer } from './components/PrizeShopDrawer';
import { StudentDrawer } from './components/StudentDrawer';
import { ArchiveDialog, StudentFormDialog } from './components/StudentFormDialog';
import { ThemeToggle } from './components/ThemeToggle';
import { Button } from './components/ui/button';
import { GroupsPage } from './pages/GroupsPage';
import { ReasonsPage } from './pages/ReasonsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StudentsPage } from './pages/StudentsPage';

const TEACHER_NAME = 'Учитель';
const SIDEBAR_KEY = 'robbo.sidebar.collapsed';
const AUTO_COLLAPSE_WIDTH = 1240;

const WEEKDAY_SHORT_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;
const MONTH_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

function formatTodayPillMSK(now: Date = new Date()): string {
  const wall = new Date(now.getTime() + MSK_OFFSET_MS);
  const wd = WEEKDAY_SHORT_RU[wall.getUTCDay()];
  const day = wall.getUTCDate();
  const mon = MONTH_SHORT_RU[wall.getUTCMonth()];
  return `${wd}, ${day} ${mon}`;
}

function initialCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // ignore
  }
  return typeof window !== 'undefined' ? window.innerWidth < AUTO_COLLAPSE_WIDTH : false;
}

function useResolvedTheme(): 'light' | 'dark' {
  const { mode } = useThemeState();
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

type Tab = 'groups' | 'students' | 'reasons' | 'reports' | 'settings';

const NAV: { id: Tab; label: string; icon: typeof Layers }[] = [
  { id: 'groups', label: 'Группы', icon: Layers },
  { id: 'students', label: 'Ученики', icon: Users },
  { id: 'reasons', label: 'Причины', icon: Tag },
  { id: 'reports', label: 'Отчёты', icon: BarChart3 },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

const TITLES: Record<Tab, string> = {
  groups: 'Группы',
  students: 'Ученики',
  reasons: 'Причины операций',
  reports: 'Отчёты',
  settings: 'Настройки',
};

function AppShell() {
  const { hydrated, loading, dbStatus, lastError, repairNotes, selectedGroup } = useAppState();
  const actions = useAppActions();
  const resolvedTheme = useResolvedTheme();

  const [tab, setTab] = useState<Tab>('groups');
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const [drawerStudentId, setDrawerStudentId] = useState<string | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [operateReq, setOperateReq] = useState<{
    student: Student;
    initialOpType?: 'accrual' | 'write_off';
  } | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [formReq, setFormReq] = useState<{
    student: Student | null;
    defaultGroup?: string;
  } | null>(null);
  const [archiveReq, setArchiveReq] = useState<{
    student: Student;
    mode: 'archive' | 'restore';
  } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);

  const navRef = useRef<HTMLElement>(null);
  const [barTop, setBarTop] = useState<number | null>(null);

  function openStudentDrawer(studentId: string) {
    setShopOpen(false);
    setDrawerStudentId(studentId);
  }

  function openPrizeShop() {
    setDrawerStudentId(null);
    setShopOpen(true);
  }

  function togglePrizeShop() {
    if (shopOpen) {
      setShopOpen(false);
    } else {
      setDrawerStudentId(null);
      setShopOpen(true);
    }
  }

  useEffect(() => {
    if (!hydrated && !loading) {
      void actions.hydrate().catch(() => {});
    }
  }, [hydrated, loading, actions]);

  useEffect(() => {
    if (!hydrated || repairNotes.length === 0) return;
    const notes = actions.consumeRepairNotes();
    if (notes.length > 0) {
      const head = notes.slice(0, 3).join('; ');
      const tail = notes.length > 3 ? ` и ещё ${notes.length - 3}` : '';
      toast.warning(`При загрузке исправлены балансы: ${head}${tail}`);
    }
  }, [hydrated, repairNotes, actions]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLElement>('[data-active="true"]');
    if (!active) {
      setBarTop(null);
      return;
    }
    setBarTop(active.offsetTop + (active.offsetHeight - 20) / 2);
  }, [tab, collapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code === 'KeyK') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        if (shopOpen) {
          setShopOpen(false);
        } else {
          setDrawerStudentId(null);
          setShopOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shopOpen]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    void (async () => {
      try {
        const { startAutoUpdater, relaunchApp } = await import('./domain/updater');
        stop = startAutoUpdater({
          onDownloaded: (ver) => {
            toast.success(`Скачалась новая версия ${ver}`, {
              description: 'Данные сохранятся. Перезапустить приложение?',
              duration: 60_000,
              action: {
                label: 'Перезапустить',
                onClick: () =>
                  void relaunchApp().catch(() =>
                    toast.error('Не удалось перезапустить — закройте и откройте вручную'),
                  ),
              },
            });
          },
          onAvailable: (ver) => {
            toast.info(`Вышла новая версия ${ver}`, {
              description: 'Автоскачивание выключено — откройте «Настройки», чтобы поставить вручную.',
              duration: 60_000,
              action: {
                label: 'Настройки',
                onClick: () => setTab('settings'),
              },
            });
          },
        });
      } catch {
        // silent updater check
      }
    })();
    return () => stop?.();
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  async function handleQuickBackupExport() {
    if (exportingJson) return;
    setExportingJson(true);
    try {
      const json = await actions.exportBackupJson();
      const fileName = `robbo-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showBackupExportToast(fileName);
    } catch (e) {
      toast.error(mapBusinessError(e));
    } finally {
      setExportingJson(false);
    }
  }

  const dbLabel =
    dbStatus === 'saving'
      ? 'Сохранение…'
      : dbStatus === 'error'
        ? 'Ошибка БД'
        : 'База готова';

  const activeGroupName =
    selectedGroup && selectedGroup !== '__ALL__' ? selectedGroup : undefined;

  const isViewportDocked = tab === 'groups' || tab === 'students';
  const todayPill = formatTodayPillMSK();

  return (
    <div className="app-print-root flex h-screen overflow-hidden bg-[var(--color-bg)] text-[var(--color-fg)] print:h-auto print:overflow-visible">
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col border-r border-[var(--color-border-color)] bg-[var(--color-card-bg)] transition-[width] duration-200 ease-[var(--ease-smooth)] print:hidden',
          collapsed ? 'w-[64px]' : 'w-[200px]',
        )}
      >
        <div
          className={cn(
            'flex h-[52px] shrink-0 items-center gap-2.5 border-b border-[var(--color-border-color)]/70 px-3',
            collapsed && 'justify-center px-0',
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-[var(--color-border-strong)]">
            <img
              src="logo-source.png"
              alt="Мир Робот"
              className="size-8 scale-[1.04] rounded-full object-cover"
            />
          </span>
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="font-display truncate text-[14px] font-bold text-[var(--color-fg)]">
                РоббоБанк
              </div>
              <div className="truncate text-[11px] text-[var(--color-muted-fg)]">Мир Робот</div>
            </div>
          )}
        </div>

        <nav ref={navRef} className="relative flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-2.5">
          <span
            aria-hidden="true"
            data-testid="nav-indicator"
            className="pointer-events-none absolute left-0 w-1 rounded-r-full bg-[var(--color-primary)] transition-[top,opacity] duration-200 ease-[var(--ease-smooth)] dark:bg-[var(--color-primary-accent)]"
            style={{ top: barTop ?? 0, opacity: barTop === null ? 0 : 1, height: 20 }}
          />
          {NAV.map((item) => {
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                data-active={isActive ? 'true' : undefined}
                data-testid={`nav-${item.id}`}
                title={collapsed ? item.label : undefined}
                aria-label={collapsed ? item.label : undefined}
                className={cn(
                  'nav-item relative flex h-9 cursor-pointer items-center gap-2.5 rounded-[var(--radius-s)] px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]',
                  collapsed && 'justify-center px-0',
                  isActive
                    ? 'bg-[var(--color-primary-100)] font-semibold text-[var(--color-primary-accent)]'
                    : 'text-[var(--color-muted-fg)]',
                )}
              >
                <item.icon className="size-4 shrink-0" aria-hidden="true" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--color-border-color)] p-2">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Развернуть меню' : 'Свернуть меню'}
            title={collapsed ? 'Развернуть меню' : 'Свернуть меню'}
            className={cn(
              'nav-item flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-s)] px-2.5 text-sm text-[var(--color-muted-fg)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4 shrink-0" aria-hidden="true" />
            )}
            {!collapsed && <span className="truncate">Свернуть</span>}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:h-auto print:overflow-visible">
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-4 print:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="font-display truncate text-[16px] font-bold tracking-tight text-[var(--color-fg)]">
              {TITLES[tab]}
            </h1>
            <span
              data-testid="topbar-date"
              className="hidden shrink-0 items-center rounded-full border border-[var(--color-border-color)] bg-[var(--color-muted)]/60 px-2.5 py-0.5 text-xs font-medium text-[var(--color-muted-fg)] min-[1040px]:inline-flex"
            >
              {todayPill}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCommandOpen(true)}
              data-testid="topbar-search"
              title="Найти ученика или группу (Ctrl+K)"
              className="w-auto min-w-[148px] justify-between gap-2 border-[var(--color-border-color)] bg-[var(--color-bg)]/60 px-2.5 text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] min-[1040px]:w-56"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Search className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate min-[1040px]:hidden">Поиск</span>
                <span className="hidden truncate min-[1040px]:inline">Найти ученика…</span>
              </span>
              <kbd className="shrink-0 rounded border border-[var(--color-border-color)] bg-[var(--color-card-bg)] px-1 py-0.5 text-[10px] leading-none font-medium text-[var(--color-muted-fg)]">
                Ctrl+K
              </kbd>
            </Button>

            <Button
              type="button"
              variant={shopOpen ? 'debit' : 'outline'}
              size="sm"
              onClick={togglePrizeShop}
              title="Магазин призов / Касса (Ctrl+M)"
              data-testid="topbar-shop"
              className={cn(
                'gap-1.5 px-2.5',
                !shopOpen &&
                  'border-[var(--color-gold-border)] bg-[var(--color-gold-surface)]/70 text-[var(--color-gold-text)] hover:bg-[var(--color-gold-surface)]',
              )}
            >
              <ShoppingBag className="size-3.5" aria-hidden="true" />
              <span>Касса</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingJson}
              onClick={() => void handleQuickBackupExport()}
              title="Сохранить резервную копию базы в JSON"
              data-testid="topbar-backup-json"
              className="gap-1.5 px-2.5"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span>Бэкап</span>
            </Button>

            <span
              data-testid="db-status"
              title={lastError ?? dbLabel}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--color-border-color)] bg-[var(--color-bg)]/50 px-2 text-xs text-[var(--color-muted-fg)] min-[1040px]:px-2.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  dbStatus === 'error'
                    ? 'bg-[var(--color-debit)]'
                    : dbStatus === 'saving'
                      ? 'bg-[var(--color-warning-fill)]'
                      : 'bg-[var(--color-accrual)]',
                )}
              />
              <span className="hidden whitespace-nowrap min-[1040px]:inline">{dbLabel}</span>
            </span>

            <ThemeToggle />
          </div>
        </header>

        <main className="@container/main flex min-h-0 flex-1 flex-col overflow-hidden print:h-auto print:overflow-visible">
          {!hydrated && loading ? (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-[var(--color-muted-fg)]">
              Загрузка данных…
            </div>
          ) : !hydrated && dbStatus === 'error' ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="w-full max-w-md rounded-[var(--radius-l)] border border-[var(--color-debit-border)] bg-[var(--color-card-bg)] p-5 text-center shadow-[var(--shadow-rest)]">
                <p className="text-sm font-semibold text-[var(--color-debit-text)]">
                  Не удалось загрузить базу данных
                </p>
                {lastError && (
                  <p className="mt-1 text-xs text-[var(--color-muted-fg)]">{lastError}</p>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="mt-3"
                  onClick={() => void actions.hydrate().catch(() => {})}
                >
                  Повторить
                </Button>
              </div>
            </div>
          ) : (
            <div
              key={tab}
              className={cn(
                'animate-page-in flex min-h-0 flex-1 flex-col print:h-auto print:overflow-visible',
                isViewportDocked ? 'overflow-hidden' : 'overflow-y-auto',
              )}
            >
              {tab === 'groups' && (
                <GroupsPage
                  onOpenCard={(st) => openStudentDrawer(st.id)}
                  onOperate={(student, initialOpType) => setOperateReq({ student, initialOpType })}
                  onCreateStudent={(defaultGroup) => setFormReq({ student: null, defaultGroup })}
                  authorName={TEACHER_NAME}
                />
              )}
              {tab === 'students' && (
                <StudentsPage
                  onOpenCard={(st) => openStudentDrawer(st.id)}
                  onOperate={(student, initialOpType) => setOperateReq({ student, initialOpType })}
                  onEdit={(st) => setFormReq({ student: st })}
                  onArchive={(student, mode) => setArchiveReq({ student, mode })}
                  onCreate={() => setFormReq({ student: null })}
                  onImport={() => setImportOpen(true)}
                />
              )}
              {tab === 'reasons' && <ReasonsPage />}
              {tab === 'reports' && (
                <ReportsPage
                  onOpenCard={(st) => openStudentDrawer(st.id)}
                  authorName={TEACHER_NAME}
                />
              )}
              {tab === 'settings' && <SettingsPage />}
            </div>
          )}
        </main>
      </div>

      <StudentDrawer
        studentId={drawerStudentId}
        authorName={TEACHER_NAME}
        onClose={() => setDrawerStudentId(null)}
        onOperate={(student, initialOpType) => setOperateReq({ student, initialOpType })}
        onEdit={(st) => setFormReq({ student: st })}
      />

      <PrizeShopDrawer
        open={shopOpen}
        onClose={() => setShopOpen(false)}
        activeGroupName={activeGroupName}
        authorName={TEACHER_NAME}
      />

      {operateReq && (
        <OperationDialog
          student={operateReq.student}
          initialOpType={operateReq.initialOpType}
          authorName={TEACHER_NAME}
          onClose={() => setOperateReq(null)}
        />
      )}

      <CommandMenu
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onAccrual={(student) => setOperateReq({ student, initialOpType: 'accrual' })}
        onWriteOff={(student) => setOperateReq({ student, initialOpType: 'write_off' })}
        onOpenCard={(student) => openStudentDrawer(student.id)}
        onSelectGroup={(groupName) => {
          actions.setSelectedGroup(groupName);
          setTab('groups');
          setCommandOpen(false);
        }}
        onOpenShop={() => {
          setCommandOpen(false);
          openPrizeShop();
        }}
      />

      {formReq !== null && (
        <StudentFormDialog
          student={formReq.student}
          defaultGroup={formReq.defaultGroup}
          onClose={() => setFormReq(null)}
        />
      )}

      {archiveReq && (
        <ArchiveDialog
          student={archiveReq.student}
          mode={archiveReq.mode}
          onClose={() => setArchiveReq(null)}
        />
      )}

      {importOpen && <ImportStudentsDialog onClose={() => setImportOpen(false)} />}

      <Toaster
        theme={resolvedTheme}
        position="top-right"
        offset={60}
        richColors
        style={{ zIndex: 80 }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
