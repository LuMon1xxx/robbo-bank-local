import { useSyncExternalStore } from 'react';
import { isPaletteId } from '../domain/palette';
import type { PaletteId, ThemeMode } from '../types';

export const THEME_KEY = 'robbo.theme';
export const PALETTE_KEY = 'robbo.palette';

export interface ThemeState {
  mode: ThemeMode;
  palette: PaletteId;
}

function readMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

function readPalette(): PaletteId {
  if (typeof window === 'undefined') return 'classic';
  try {
    const v = localStorage.getItem(PALETTE_KEY);
    return isPaletteId(v) ? v : 'classic';
  } catch {
    return 'classic';
  }
}

function applyDom(state: ThemeState): void {
  if (typeof document === 'undefined') return;
  const systemDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = state.mode === 'dark' || (state.mode === 'system' && systemDark);
  document.documentElement.classList.toggle('dark', isDark);

  if (state.palette === 'classic') {
    delete document.documentElement.dataset.palette;
  } else {
    document.documentElement.dataset.palette = state.palette;
  }
}

let currentState: ThemeState = {
  mode: readMode(),
  palette: readPalette(),
};

const listeners = new Set<() => void>();
let initialized = false;

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ThemeState {
  return currentState;
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // ignore
  }
  currentState = { ...currentState, mode };
  applyDom(currentState);
  emit();
}

export function setPalette(palette: PaletteId): void {
  if (!isPaletteId(palette)) return;
  try {
    localStorage.setItem(PALETTE_KEY, palette);
  } catch {
    // ignore
  }
  currentState = { ...currentState, palette };
  applyDom(currentState);
  emit();
}

export function initThemeStore(): void {
  currentState = { mode: readMode(), palette: readPalette() };
  applyDom(currentState);

  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', () => {
      if (currentState.mode === 'system') {
        applyDom(currentState);
        emit();
      }
    });
  }

  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY || e.key === PALETTE_KEY) {
      currentState = { mode: readMode(), palette: readPalette() };
      applyDom(currentState);
      emit();
    }
  });
}

export function useThemeState(): ThemeState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
