import * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

interface OptionItem {
  value: string;
  label: string;
  disabled?: boolean;
}

function labelToString(node: React.ReactNode): string {
  return React.Children.toArray(node)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
    .join('');
}

/** Считывает <option value disabled>детей (включая фрагменты) в плоский список. */
function readOptions(children: React.ReactNode): OptionItem[] {
  const items: OptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement<{ value?: string | number; disabled?: boolean; children?: React.ReactNode }>(child)) return;
    if (child.type === React.Fragment) {
      items.push(...readOptions(child.props.children));
      return;
    }
    items.push({
      value: child.props.value == null ? '' : String(child.props.value),
      label: labelToString(child.props.children),
      disabled: Boolean(child.props.disabled),
    });
  });
  return items;
}

export interface SelectProps {
  value?: string;
  /** Совместимо с нативным select: читается e.target.value. */
  onChange?: (e: { target: { value: string } }) => void;
  children?: React.ReactNode;
  className?: string;
  id?: string;
  disabled?: boolean;
  title?: string;
  placeholder?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'data-testid'?: string;
  [key: `data-${string}`]: unknown;
}

/**
 * Кастомный дропдаун в токенах темы (замена нативного select,
 * чей попап рисует ОС и не стилизуется).
 * API совместим: value / onChange(e.target.value) / <option>-дети,
 * поэтому места использования не меняются.
 * Список рендерится в портале поверх всего (модалки с overflow его не режут).
 */
function Select({
  value = '',
  onChange,
  children,
  className,
  id,
  disabled,
  title,
  placeholder,
  ...rest
}: SelectProps) {
  const options = React.useMemo(() => readOptions(children), [children]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const [pos, setPos] = React.useState({ top: 0, left: 0, width: 0, up: false });
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const openedByKeyboard = React.useRef(false);

  const selected = options.find((o) => o.value === value);
  const labelledBy = (rest as Record<string, unknown>)['aria-labelledby'] as string | undefined;
  const ariaLabel = (rest as Record<string, unknown>)['aria-label'] as string | undefined;
  const testId = (rest as Record<string, unknown>)['data-testid'] as string | undefined;
  const passthrough = Object.fromEntries(
    Object.entries(rest).filter(([k]) => k.startsWith('data-') || k.startsWith('aria-')),
  );

  function updatePos() {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const listH = 248;
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const up = spaceBelow < Math.min(listH, 160) && r.top > spaceBelow;
    setPos({
      width: r.width,
      left: Math.max(8, Math.min(r.left, window.innerWidth - r.width - 8)),
      top: up ? r.top - 6 : r.bottom + 6,
      up,
    });
  }

  function close(refocus: boolean) {
    setOpen(false);
    setActive(-1);
    if (refocus) btnRef.current?.focus();
  }

  function choose(v: string) {
    onChange?.({ target: { value: v } });
    close(true);
  }

  function toggle(fromKeyboard: boolean) {
    if (disabled) return;
    if (open) {
      close(false);
      return;
    }
    openedByKeyboard.current = fromKeyboard;
    const idx = Math.max(0, options.findIndex((o) => o.value === value && !o.disabled));
    setActive(idx);
    updatePos();
    setOpen(true);
  }

  // Позиция вслед за скроллом/ресайзом, клик мимо — закрыть.
  React.useEffect(() => {
    if (!open) return;
    updatePos();
    const onScroll = () => updatePos();
    const onResize = () => updatePos();
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t)) return;
      if (listRef.current?.contains(t)) return;
      close(false);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open ]);


  // Фокус в список при открытии с клавиатуры.
  React.useEffect(() => {
    if (open && openedByKeyboard.current) listRef.current?.focus();
  }, [open ]);

  function enabledIndices(): number[] {
    return options.map((o, i) => ({ o, i })).filter(({ o }) => !o.disabled).map(({ i }) => i);
  }

  function moveActive(dir: 1 | -1) {
    const enabled = enabledIndices();
    if (enabled.length === 0) return;
    const cur = enabled.indexOf(active);
    const next = dir === 1 ? (cur + 1) % enabled.length : (cur - 1 + enabled.length) % enabled.length;
    setActive(enabled[next]);
  }

  function commitActive() {
    const enabled = enabledIndices();
    if (enabled.length === 0) return;
    const idx = enabled.includes(active) ? active : enabled[0];
    choose(options[idx].value);
  }

  function focusList() {
    listRef.current?.focus();
  }

  function onListKey(e: React.KeyboardEvent) {
    // Не даём Esc долететь до Modal (иначе закроется и диалог).
    e.stopPropagation();
    if (e.key === 'Escape') {
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commitActive();
    }
  }

  function onButtonKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        toggle(true);
      } else {
        // Меню уже открыто мышью: стрелки навигируют, а не закрывают.
        moveActive(e.key === 'ArrowDown' ? 1 : -1);
        focusList();
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) toggle(true);
      else commitActive();
      return;
    }
    if (e.key === 'Escape' && open) {
      // Не даём Esc долететь до Modal, пока открыт список.
      e.stopPropagation();
      close(true);
    }
  }

  return (
    <span className={cn('relative inline-flex w-full items-center', className)}>
      <button
        ref={btnRef}
        type="button"
        id={id}
        disabled={disabled}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        {...(labelledBy ? { 'aria-labelledby': labelledBy } : ariaLabel ? { 'aria-label': ariaLabel } : {})}
        {...passthrough}
        data-slot="select"
        onClick={() => toggle(false)}
        onKeyDown={onButtonKey}
        onBlur={(e) => {
          // Таб/клик мимо кнопки при открытом списке: закрыть, если фокус ушёл не в список.
          if (!open) return;
          const next = e.relatedTarget as Node | null;
          if (next && listRef.current?.contains(next)) return;
          close(false);
        }}
        className={cn(
          'flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-transparent py-2 pr-2.5 pl-3 text-sm font-medium text-[var(--color-fg)] transition-colors outline-none hover:border-[var(--color-primary-300)] focus-visible:border-[var(--color-primary-300)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]/50 disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <span className={cn('min-w-0 flex-1 truncate text-left', !selected && 'text-[var(--color-muted-fg)]')}>
          {selected ? selected.label : (placeholder ?? '')}
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-[var(--color-primary-500)] transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel ?? labelledBy ?? 'Варианты выбора'}
            onKeyDown={onListKey}
            data-testid={testId ? `${testId}-listbox` : undefined}
            className="fixed z-[100] overflow-y-auto rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] p-1 shadow-[var(--shadow-hover)] outline-none"
            style={{
              top: pos.up ? undefined : pos.top,
              bottom: pos.up ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              width: Math.max(pos.width, 160),
              maxHeight: 240,
            }}
          >
            {options.map((o, i) => {
              const isSel = o.value === value;
              const isActive = i === active;
              return (
                <div
                  key={`${o.value}-${i}`}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  data-testid={testId ? `${testId}-option-${i}` : undefined}
                  onClick={() => {
                    if (!o.disabled) choose(o.value);
                  }}
                  onMouseEnter={() => {
                    if (!o.disabled) setActive(i);
                  }}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-[calc(var(--radius-m)-4px)] px-2.5 py-2 text-sm transition-colors',
                    o.disabled
                      ? 'cursor-not-allowed opacity-40'
                      : isActive
                        ? 'bg-[var(--color-primary-100)] text-[var(--color-fg)] dark:bg-[var(--color-primary-800)]/40'
                        : 'text-[var(--color-fg)]',
                    isSel && 'font-semibold',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label || '—'}</span>
                  {isSel && <Check className="size-4 shrink-0 text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]" aria-hidden="true" />}
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </span>
  );
}

export { Select };
export type { OptionItem };
