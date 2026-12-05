import { PALETTE_IDS, type PaletteId } from '../types';

export interface PalettePreview {
  canvas: string;
  card: string;
  primary: string;
  darkCanvas: string;
  darkCard: string;
  darkPrimary: string;
  accent: string;
}

export interface PaletteMeta {
  id: PaletteId;
  label: string;
  swatch: readonly [string, string, string];
  preview: PalettePreview;
}

export const PALETTES: readonly PaletteMeta[] = [
  {
    id: 'classic',
    label: 'Кабинет',
    swatch: ['#1B5674', '#29779E', '#7AC3E6'],
    preview: {
      canvas: '#F6F2EA',
      card: '#FFFDF9',
      primary: '#1B5674',
      darkCanvas: '#171614',
      darkCard: '#211F1C',
      darkPrimary: '#1F6487',
      accent: '#7AC3E6',
    },
  },
  {
    id: 'ocean',
    label: 'Океан',
    swatch: ['#2563EB', '#3B82F6', '#93C5FD'],
    preview: {
      canvas: '#F2F7FD',
      card: '#FFFFFF',
      primary: '#2563EB',
      darkCanvas: '#0C1420',
      darkCard: '#131E2E',
      darkPrimary: '#2563EB',
      accent: '#93C5FD',
    },
  },
  {
    id: 'forest',
    label: 'Лес',
    swatch: ['#234E3D', '#2F6B54', '#86EFAC'],
    preview: {
      canvas: '#F3F8F5',
      card: '#FFFFFF',
      primary: '#234E3D',
      darkCanvas: '#0E1612',
      darkCard: '#15221B',
      darkPrimary: '#275744',
      accent: '#86EFAC',
    },
  },
  {
    id: 'sunset',
    label: 'Закат',
    swatch: ['#C24A0E', '#EA580C', '#FDBA74'],
    preview: {
      canvas: '#FDF6EE',
      card: '#FFFFFF',
      primary: '#C24A0E',
      darkCanvas: '#1A120B',
      darkCard: '#251A12',
      darkPrimary: '#B84A14',
      accent: '#FDBA74',
    },
  },
  {
    id: 'rose',
    label: 'Роза',
    swatch: ['#86196B', '#B3268F', '#F0ABDC'],
    preview: {
      canvas: '#FCF3F8',
      card: '#FFFFFF',
      primary: '#86196B',
      darkCanvas: '#190F16',
      darkCard: '#241621',
      darkPrimary: '#9E1F7F',
      accent: '#F0ABDC',
    },
  },
  {
    id: 'graphite',
    label: 'Графит',
    swatch: ['#334155', '#475569', '#CBD5E1'],
    preview: {
      canvas: '#F4F5F7',
      card: '#FFFFFF',
      primary: '#334155',
      darkCanvas: '#0F1217',
      darkCard: '#171B21',
      darkPrimary: '#475569',
      accent: '#CBD5E1',
    },
  },
];

export function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === 'string' && (PALETTE_IDS as readonly string[]).includes(value);
}
