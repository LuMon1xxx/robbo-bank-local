import { Check } from 'lucide-react';
import { PALETTES } from '../domain/palette';
import { cn } from '../domain/utils';
import { setPalette, useThemeState } from '../store/themeStore';
import type { PaletteId } from '../types';

interface PalettePreviewColors {
  canvas: string;
  card: string;
  primary: string;
  border: string;
  text: string;
}

const PREVIEW_COLORS: Record<PaletteId, { light: PalettePreviewColors; dark: PalettePreviewColors }> = {
  classic: {
    light: { canvas: '#F6F2EA', card: '#FFFDF9', primary: '#1B5674', border: '#E3D8C3', text: '#29241B' },
    dark: { canvas: '#171614', card: '#211F1C', primary: '#1F6487', border: '#3A342A', text: '#EDE5D3' },
  },
  ocean: {
    light: { canvas: '#F2F7FD', card: '#FFFFFF', primary: '#2563EB', border: '#D7E3F2', text: '#101828' },
    dark: { canvas: '#0C1420', card: '#131E2E', primary: '#2563EB', border: '#2C405C', text: '#EAF1FA' },
  },
  forest: {
    light: { canvas: '#F3F8F5', card: '#FFFFFF', primary: '#234E3D', border: '#D3E5DA', text: '#14261E' },
    dark: { canvas: '#0E1612', card: '#15221B', primary: '#275744', border: '#283D32', text: '#E6F2EC' },
  },
  sunset: {
    light: { canvas: '#FDF6EE', card: '#FFFFFF', primary: '#C24A0E', border: '#EEDAC4', text: '#2B1B10' },
    dark: { canvas: '#1A120B', card: '#251A12', primary: '#B84A14', border: '#423023', text: '#F8EDE2' },
  },
  rose: {
    light: { canvas: '#FCF3F8', card: '#FFFFFF', primary: '#86196B', border: '#EED5E5', text: '#2A1223' },
    dark: { canvas: '#190F16', card: '#241621', primary: '#9E1F7F', border: '#442A3D', text: '#F7E8F3' },
  },
  graphite: {
    light: { canvas: '#F4F5F7', card: '#FFFFFF', primary: '#334155', border: '#DCE1E8', text: '#111827' },
    dark: { canvas: '#0F1217', card: '#171B21', primary: '#475569', border: '#2D3440', text: '#E5E7EB' },
  },
};

export function PalettePicker({ testIdPrefix = 'palette' }: { testIdPrefix?: string }) {
  const { palette: current, mode } = useThemeState();
  const systemDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = mode === 'dark' || (mode === 'system' && systemDark);

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Цветовая палитра">
      {PALETTES.map(({ id, label }) => {
        const active = current === id;
        const preview = isDark ? PREVIEW_COLORS[id].dark : PREVIEW_COLORS[id].light;
        const accrualBg = isDark ? '#0E8259' : '#0B7A53';
        const debitBg = '#C92A2A';
        const goldSurface = isDark ? '#30240C' : '#FFF4D4';
        const goldCoin = isDark ? '#FBBF24' : '#F5B82E';
        const goldBorder = isDark ? '#855D14' : '#E2B54A';

        return (
          <button
            key={id}
            type="button"
            onClick={() => setPalette(id)}
            aria-pressed={active}
            data-testid={`${testIdPrefix}-${id}`}
            className={cn(
              'relative flex cursor-pointer flex-col gap-2 rounded-[var(--radius-m)] border p-2.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-300)]',
              active
                ? 'border-transparent bg-[var(--color-primary-100)]/70 ring-2 ring-[var(--color-primary-500)]'
                : 'border-[var(--color-border-color)] hover:border-[var(--color-primary-300)]',
            )}
          >
            {/* Live miniature UI preview */}
            <div
              aria-hidden="true"
              className="flex h-14 w-full overflow-hidden rounded-[var(--radius-s)] border p-1.5"
              style={{
                backgroundColor: preview.canvas,
                borderColor: preview.border,
              }}
            >
              {/* Brand sidebar bar */}
              <div
                className="mr-1.5 flex w-3.5 shrink-0 flex-col items-center gap-1 rounded-[4px] py-1"
                style={{ backgroundColor: preview.primary }}
              >
                <span className="size-1.5 rounded-full bg-white/90" />
                <span className="h-0.5 w-2 rounded-full bg-white/55" />
                <span className="h-0.5 w-2 rounded-full bg-white/40" />
              </div>

              {/* Miniature card with gold coin + emerald + / crimson - */}
              <div
                className="flex flex-1 flex-col justify-between rounded-[5px] border px-2 py-1"
                style={{
                  backgroundColor: preview.card,
                  borderColor: preview.border,
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="h-1.5 w-10 rounded-full opacity-75"
                    style={{ backgroundColor: preview.text }}
                  />
                  <span
                    className="inline-flex items-center gap-0.5 rounded-full border px-1 py-0.5"
                    style={{ backgroundColor: goldSurface, borderColor: goldBorder }}
                  >
                    <span className="size-2 rounded-full" style={{ backgroundColor: goldCoin }} />
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <span
                    className="h-2.5 w-8 rounded-[3px]"
                    style={{ backgroundColor: preview.primary }}
                  />
                  <div className="flex items-center gap-1">
                    <span
                      className="inline-flex h-3.5 w-4 items-center justify-center rounded-[3px] text-[9px] leading-none font-bold text-white"
                      style={{ backgroundColor: accrualBg }}
                    >
                      +
                    </span>
                    <span
                      className="inline-flex h-3.5 w-4 items-center justify-center rounded-[3px] text-[9px] leading-none font-bold text-white"
                      style={{ backgroundColor: debitBg }}
                    >
                      −
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5 px-0.5">
              <span
                className={cn(
                  'text-xs font-semibold',
                  active
                    ? 'text-[var(--color-primary-700)] dark:text-[var(--color-fg)]'
                    : 'text-[var(--color-fg)]',
                )}
              >
                {label}
              </span>
              {active && (
                <span className="inline-flex size-4 items-center justify-center rounded-full bg-[var(--color-primary)] text-[var(--color-primary-foreground)]">
                  <Check className="size-2.5" aria-hidden="true" />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
