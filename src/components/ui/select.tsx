import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../domain/utils';

const EMPTY_SENTINEL = '__robbo_empty__';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export const SelectRoot = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;

export const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    data-slot="select-trigger"
    className={cn(
      'flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-card-bg)] py-2 pr-2.5 pl-3 text-sm font-medium text-[var(--color-fg)] transition-colors outline-none hover:border-[var(--color-border-strong)] focus-visible:border-[var(--color-primary-300)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]/50 disabled:cursor-not-allowed disabled:opacity-50 data-[placeholder]:text-[var(--color-muted-fg)] [&>span]:truncate [&>span]:text-left',
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="size-4 shrink-0 text-[var(--color-primary-500)]" aria-hidden="true" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

export const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      data-slot="select-content"
      position={position}
      sideOffset={4}
      className={cn(
        'relative z-[60] max-h-60 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[var(--radius-m)] border border-[var(--color-border-color)] bg-[var(--color-popover)] text-[var(--color-popover-foreground)] shadow-[var(--shadow-hover)]',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.Viewport className="max-h-60 overflow-y-auto p-1">
        {children}
      </SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

export const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-s)] px-2.5 py-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-[var(--color-primary-100)] data-[highlighted]:text-[var(--color-fg)] data-[state=checked]:font-semibold',
      className,
    )}
    {...props}
  >
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    <SelectPrimitive.ItemIndicator>
      <Check className="size-4 shrink-0 text-[var(--color-primary-accent)]" aria-hidden="true" />
    </SelectPrimitive.ItemIndicator>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  triggerClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'data-testid'?: string;
}

export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  id,
  className,
  triggerClassName,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'data-testid': testId,
}: SelectProps) {
  const encodedValue = value === '' ? EMPTY_SENTINEL : value;
  const hasMatch = options.some((o) => o.value === value);

  return (
    <span className={cn('inline-flex w-full', className)}>
      <SelectPrimitive.Root
        value={hasMatch ? encodedValue : undefined}
        onValueChange={(next) => onValueChange(next === EMPTY_SENTINEL ? '' : next)}
        disabled={disabled}
      >
        <SelectTrigger
          id={id}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          data-testid={testId}
          className={triggerClassName}
        >
          <SelectValue placeholder={placeholder ?? ''} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem
              key={o.value === '' ? EMPTY_SENTINEL : o.value}
              value={o.value === '' ? EMPTY_SENTINEL : o.value}
              disabled={o.disabled}
            >
              {o.label || '—'}
            </SelectItem>
          ))}
        </SelectContent>
      </SelectPrimitive.Root>
    </span>
  );
}
