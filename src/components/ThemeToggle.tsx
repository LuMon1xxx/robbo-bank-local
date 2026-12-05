import { useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '../domain/utils';
import { setThemeMode, useThemeState } from '../store/themeStore';
import type { ThemeMode } from '../types';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

const MODES: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: 'light', label: 'Светлая', icon: Sun },
  { mode: 'dark', label: 'Тёмная', icon: Moon },
  { mode: 'system', label: 'Системная', icon: Monitor },
];

export function ThemeToggle() {
  const { mode } = useThemeState();
  const [open, setOpen] = useState(false);

  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-[34px] text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
          aria-label="Тема оформления"
          title="Тема оформления"
        >
          <Icon className="size-4" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-40 p-1">
        <div role="menu" aria-label="Выбор темы">
          {MODES.map(({ mode: itemMode, label, icon: ItemIcon }) => {
            const active = mode === itemMode;
            return (
              <button
                key={itemMode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setThemeMode(itemMode);
                  setOpen(false);
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-s)] px-2.5 py-1.5 text-sm text-[var(--color-fg)] transition-colors hover:bg-[var(--color-muted)]',
                  active && 'font-semibold',
                )}
              >
                <ItemIcon className="size-4 text-[var(--color-muted-fg)]" aria-hidden="true" />
                <span>{label}</span>
                {active && (
                  <Check
                    className="ml-auto size-4 text-[var(--color-primary-accent)]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
