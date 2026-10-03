import { Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { applyPalette, PALETTES, type PaletteId } from '../../lib/palette';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../lib/appearance';
import { setThemeMode } from './themeHelpers';

export function ThemePresets({ onApplied }: { onApplied: () => void }) {
  const swatchOf = (id: PaletteId): readonly [string, string, string] =>
    PALETTES.find((p) => p.id === id)?.swatch ?? ['#335e4b', '#4a7d65', '#b9d2c3'];

  const presets = [
    {
      id: 'cabinet',
      title: 'Кабинет',
      desc: 'Тёплая бумага, мох',
      palette: 'classic' as PaletteId,
      mode: 'light' as const,
      look: {},
    },
    {
      id: 'evening',
      title: 'Вечерняя смена',
      desc: 'Тёплая тёмная',
      palette: 'classic' as PaletteId,
      mode: 'dark' as const,
      look: {},
    },
    {
      id: 'ocean',
      title: 'Морская волна',
      desc: 'Светлая, мягкие кнопки',
      palette: 'ocean' as PaletteId,
      mode: 'light' as const,
      look: { radius: 'round', btnShape: 'pill' } as const,
    },
    {
      id: 'forest',
      title: 'Лесная поляна',
      desc: 'Глубокая тёмная зелень',
      palette: 'forest' as PaletteId,
      mode: 'dark' as const,
      look: {},
    },
    {
      id: 'sunset',
      title: 'Закат',
      desc: 'Тёплая, крупнее шрифт',
      palette: 'sunset' as PaletteId,
      mode: 'light' as const,
      look: { fontSize: 'lg', radius: 'round' } as const,
    },
    {
      id: 'graphite',
      title: 'Строгий',
      desc: 'Тёмный, прямые углы',
      palette: 'graphite' as PaletteId,
      mode: 'dark' as const,
      look: { radius: 'sharp', btnShape: 'square' } as const,
    },
  ];

  function applyPreset(p: (typeof presets)[number]) {
    setThemeMode(p.mode);
    applyPalette(p.palette);
    applyAppearance({ ...DEFAULT_APPEARANCE, primaryOverride: null, fontSize: 'md', ...p.look });
    toast.success(`Тема «${p.title}» применена`);
    onApplied();
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Готовые темы">
      {presets.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => applyPreset(p)}
          data-testid={`theme-preset-${p.id}`}
          className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-[var(--radius-m)] border border-[var(--color-border-color)] px-2 py-2 text-xs transition-colors outline-none hover:text-[var(--color-fg)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]"
        >
          <span className="flex items-center gap-1.5" aria-hidden="true">
            <span className="flex overflow-hidden rounded-full ring-1 ring-black/10">
              {swatchOf(p.palette).map((c) => (
                <span key={c} className="h-5 w-5" style={{ backgroundColor: c }} />
              ))}
            </span>
            {p.mode === 'dark' ? (
              <Moon className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
            ) : (
              <Sun className="size-3.5 text-[var(--color-muted-fg)]" aria-hidden="true" />
            )}
          </span>
          <span className="font-semibold text-[var(--color-fg)]">{p.title}</span>
          <span className="text-[11px] text-[var(--color-muted-fg)]">{p.desc}</span>
        </button>
      ))}
    </div>
  );
}
