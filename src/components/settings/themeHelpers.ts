import { FONT_SIZES } from '../../lib/appearance';
import type { BtnShapeKey, BtnStyleKey, RadiusKey } from '../../lib/appearance';

export { BTN_SHAPES } from '../../lib/appearance';

export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function setThemeMode(mode: 'light' | 'dark' | 'system') {
  localStorage.setItem('robbo.theme', mode);
  const systemDark =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'system' && systemDark));
}

export const SIZE_LABELS: Record<keyof typeof FONT_SIZES, string> = { sm: 'Мелкий', md: 'Обычный', lg: 'Крупный' };
export const RADIUS_LABELS: Record<RadiusKey, string> = { sharp: 'Острые', default: 'Обычные', round: 'Мягкие' };
export const SHAPE_LABELS: Record<BtnShapeKey, string> = { default: 'Обычные', pill: 'Пилюли', square: 'Прямые' };
export const STYLE_LABELS: Record<BtnStyleKey, string> = { filled: 'Заливка', soft: 'Мягкий' };
