import type { ColorId } from '@parabox/shared';

export interface ColorSwatch {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
  readonly phaser: number;
  readonly phaserDark: number;
  readonly phaserLight: number;
}

export const COLOR_PALETTE: ReadonlyArray<ColorSwatch> = [
  {
    id: 'red',
    label: 'Red',
    hex: '#f43f5e',
    phaser: 0xf43f5e,
    phaserDark: 0x881337,
    phaserLight: 0xfda4af,
  },
  {
    id: 'blue',
    label: 'Blue',
    hex: '#3b82f6',
    phaser: 0x3b82f6,
    phaserDark: 0x1e3a8a,
    phaserLight: 0x93c5fd,
  },
  {
    id: 'green',
    label: 'Green',
    hex: '#10b981',
    phaser: 0x10b981,
    phaserDark: 0x064e3b,
    phaserLight: 0x6ee7b7,
  },
  {
    id: 'yellow',
    label: 'Yellow',
    hex: '#f59e0b',
    phaser: 0xf59e0b,
    phaserDark: 0x78350f,
    phaserLight: 0xfde68a,
  },
  {
    id: 'purple',
    label: 'Purple',
    hex: '#a855f7',
    phaser: 0xa855f7,
    phaserDark: 0x581c87,
    phaserLight: 0xd8b4fe,
  },
  {
    id: 'cyan',
    label: 'Cyan',
    hex: '#06b6d4',
    phaser: 0x06b6d4,
    phaserDark: 0x164e63,
    phaserLight: 0x67e8f9,
  },
] as const;

const SWATCH_BY_ID = new Map<string, ColorSwatch>(
  COLOR_PALETTE.map((swatch) => [swatch.id, swatch]),
);

const DEFAULT_SWATCH: ColorSwatch = {
  id: 'slate',
  label: 'Neutral',
  hex: '#94a3b8',
  phaser: 0x94a3b8,
  phaserDark: 0x334155,
  phaserLight: 0xe2e8f0,
};

export function resolveColorSwatch(color: ColorId | null | undefined): ColorSwatch {
  if (!color) {
    return DEFAULT_SWATCH;
  }
  const exact = SWATCH_BY_ID.get(color.toLowerCase());
  if (exact) {
    return exact;
  }
  // Deterministic fallback swatch for arbitrary custom ColorId strings.
  let hash = 0;
  for (let i = 0; i < color.length; i += 1) {
    hash = (hash * 31 + color.charCodeAt(i)) >>> 0;
  }
  return COLOR_PALETTE[hash % COLOR_PALETTE.length] ?? DEFAULT_SWATCH;
}

export const BOARD_COLORS = {
  background: 0x090e1c,
  frameBg: 0x10182b,
  frameStroke: 0x263452,
  floorA: 0x141d33,
  floorB: 0x17213a,
  gridLine: 0x22304f,
  wallFill: 0x2a3954,
  wallBevel: 0x3d5174,
  wallShadow: 0x182236,
  playerFill: 0x38bdf8,
  playerRim: 0xe0f2fe,
  playerEye: 0x082f49,
  solidBoxFill: 0xd97706,
  solidBoxDark: 0x78350f,
  solidBoxLight: 0xfcd34d,
  containerFill: 0x1d2d4a,
  containerBorder: 0x60a5fa,
  recursiveFill: 0x2a1b47,
  recursiveBorder: 0xc084fc,
  openingGlow: 0x34d399,
  goalBoxStroke: 0xfbbf24,
  goalPlayerStroke: 0x38bdf8,
  goalOptionalStroke: 0x64748b,
  goalSatisfiedFill: 0x10b981,
  specialTileStroke: 0x38bdf8,
  rejectFlash: 0xf43f5e,
  solvedGlow: 0x34d399,
} as const;
