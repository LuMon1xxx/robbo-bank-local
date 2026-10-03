import { useState } from 'react';
import { Check, RotateCcw, Settings } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import { PalettePicker } from './PalettePicker';
import { getPalette, applyPalette } from '../lib/palette';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  DEFAULT_APPEARANCE,
  FONT_SIZES,
  loadAppearance,
  RADII,
  resetAppearance,
  updateAppearance,
  type AppearanceSettings,
  type BtnShapeKey,
  type BtnStyleKey,
  type RadiusKey,
} from '../lib/appearance';
import { Card, SegmentedRow } from './settings/SettingsCard';
import { ThemePresets } from './settings/ThemePresets';
import { ThemeTransfer } from './settings/ThemeTransfer';
import { OperationPresetsCard } from './settings/OperationPresetsCard';
import { RADIUS_LABELS, SHAPE_LABELS, SIZE_LABELS, STYLE_LABELS, BTN_SHAPES } from './settings/themeHelpers';

export function SettingsPage({ onToast }: { onToast: (m: string) => void }) {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => loadAppearance());
  const [, setTick] = useState(0);

  function patch(p: Partial<AppearanceSettings>) {
    setAppearance(updateAppearance(p));
  }

  function onAccentHex(raw: string) {
    const hex = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) patch({ primaryOverride: hex.toLowerCase() });
  }

  function resetAll() {
    resetAppearance();
    applyPalette('classic');
    setAppearance({ ...DEFAULT_APPEARANCE });
    setTick((t) => t + 1);
    onToast('Внешний вид сброшен');
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-10">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-m)] bg-[var(--color-primary-100)] text-[var(--color-primary-600)] dark:text-[var(--color-primary-300)]">
          <Settings className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--color-fg)]">Настройки</h1>
          <p className="text-sm text-[var(--color-muted-fg)]">
            Внешний вид применяется сразу и запоминается на этом устройстве
          </p>
        </div>
      </div>

      <Card title="Тема" hint="Светлая, тёмная или как в системе">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-[var(--color-muted-fg)]">Режим оформления</p>
          <ThemeToggle />
        </div>
        <div className="mt-4">
          <p className="mb-2 text-sm text-[var(--color-muted-fg)]">Готовые темы для учителя</p>
          <ThemePresets onApplied={() => setAppearance(loadAppearance())} />
        </div>
        <div className="mt-4">
          <p className="mb-2 text-sm text-[var(--color-muted-fg)]">Базовая палитра</p>
          <PalettePicker testIdPrefix="settings-palette" />
        </div>
      </Card>

      <Card
        title="Свой акцентный цвет"
        hint="Перекрывает палитру: из одного цвета соберётся вся гамма с контрастом по WCAG"
      >
        <div className="flex flex-wrap items-center gap-3">
          <label
            className="relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-[var(--radius-m)] ring-1 ring-[var(--color-border-color)]"
            style={{ backgroundColor: appearance.primaryOverride ?? 'var(--color-primary-600)' }}
            aria-label="Выбрать акцентный цвет"
          >
            <input
              type="color"
              value={appearance.primaryOverride ?? '#335e4b'}
              onChange={(e) => patch({ primaryOverride: e.target.value.toLowerCase() })}
              className="absolute inset-0 cursor-pointer opacity-0"
              data-testid="accent-color-input"
            />
          </label>
          <Input
            value={appearance.primaryOverride ?? ''}
            onChange={(e) => onAccentHex(e.target.value)}
            placeholder="#335e4b"
            className="w-44 font-mono text-sm"
            maxLength={7}
            spellCheck={false}
            aria-label="Hex акцентного цвета"
            data-testid="accent-hex-input"
          />
          {appearance.primaryOverride && (
            <Button variant="ghost" size="sm" onClick={() => patch({ primaryOverride: null })}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Вернуть палитру
            </Button>
          )}
        </div>
        {appearance.primaryOverride && (
          <p
            className="mt-3 flex items-center gap-1.5 text-xs text-[var(--color-success-text)] dark:text-[var(--color-success-dark)]"
            data-testid="accent-active-hint"
          >
            <Check className="size-3.5" aria-hidden="true" />
            Свой акцент активен — кнопки, ссылки и акценты перекрашены
          </p>
        )}
      </Card>

      <Card title="Масштаб и скругления">
        <div className="space-y-3">
          <SegmentedRow
            label="Размер интерфейса"
            value={appearance.fontSize}
            options={Object.keys(FONT_SIZES) as Array<keyof typeof FONT_SIZES>}
            labels={SIZE_LABELS}
            onChange={(fontSize) => patch({ fontSize })}
            testId="settings-font-size"
          />
          <SegmentedRow
            label="Скругления углов"
            value={appearance.radius}
            options={Object.keys(RADII) as RadiusKey[]}
            labels={RADIUS_LABELS}
            onChange={(radius) => patch({ radius })}
            testId="settings-radius"
          />
        </div>
      </Card>

      <Card title="Кнопки" hint="Форма и стиль всех кнопок приложения">
        <div className="space-y-3">
          <SegmentedRow
            label="Форма"
            value={appearance.btnShape}
            options={Object.keys(BTN_SHAPES) as BtnShapeKey[]}
            labels={SHAPE_LABELS}
            onChange={(btnShape) => patch({ btnShape })}
            testId="settings-btn-shape"
          />
          <SegmentedRow
            label="Стиль главной кнопки"
            value={appearance.btnStyle}
            options={['filled', 'soft'] as BtnStyleKey[]}
            labels={STYLE_LABELS}
            onChange={(btnStyle) => patch({ btnStyle })}
            testId="settings-btn-style"
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[var(--radius-m)] border border-[var(--color-border-color)] p-3">
          <span className="mr-1 text-xs text-[var(--color-muted-fg)]">Превью:</span>
          <Button size="sm">Главная</Button>
          <Button size="sm" variant="outline">
            Обычная
          </Button>
          <Button size="sm" variant="ghost">
            Призрачная
          </Button>
        </div>
      </Card>

      <OperationPresetsCard />

      {/* Обновления и история версий переехали в отдельную вкладку «Версии» в меню слева. */}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <ThemeTransfer onChanged={() => setAppearance(loadAppearance())} />
        <Button
          variant="ghost"
          size="sm"
          onClick={resetAll}
          disabled={
            JSON.stringify(appearance) === JSON.stringify(DEFAULT_APPEARANCE) && getPalette() === 'classic'
          }
          className="text-[var(--color-muted-fg)]"
          data-testid="appearance-reset"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Сбросить внешний вид
        </Button>
      </div>
    </div>
  );
}

// Re-exports for tests / external users of the previous single-file module.
export { ThemePresets } from './settings/ThemePresets';
export { ThemeTransfer } from './settings/ThemeTransfer';
export { OperationPresetsCard } from './settings/OperationPresetsCard';
export { UpdateCard } from './settings/UpdateCard';
