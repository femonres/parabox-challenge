import type { ColorId, SpaceId } from '@parabox/shared';

export interface ColorSwatch {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
  readonly phaser: number;
  readonly phaserDark: number;
  readonly phaserLight: number;
  readonly floorA: number;
  readonly floorB: number;
  readonly wallFill: number;
  readonly wallBevel: number;
  readonly wallShadow: number;
}

export const COLOR_PALETTE: ReadonlyArray<ColorSwatch> = [
  {
    id: 'red',
    label: 'Red',
    hex: '#f43f5e',
    phaser: 0xf43f5e,
    phaserDark: 0x6b142c,
    phaserLight: 0xfda4af,
    floorA: 0x26121b,
    floorB: 0x2d1521,
    wallFill: 0x5d2036,
    wallBevel: 0x86304e,
    wallShadow: 0x350e1c,
  },
  {
    id: 'blue',
    label: 'Blue',
    hex: '#3b82f6',
    phaser: 0x3b82f6,
    phaserDark: 0x172b5e,
    phaserLight: 0x93c5fd,
    floorA: 0x111c36,
    floorB: 0x152242,
    wallFill: 0x243d73,
    wallBevel: 0x385da8,
    wallShadow: 0x132040,
  },
  {
    id: 'green',
    label: 'Green',
    hex: '#10b981',
    phaser: 0x10b981,
    phaserDark: 0x0b4232,
    phaserLight: 0x6ee7b7,
    floorA: 0x0e241f,
    floorB: 0x122c26,
    wallFill: 0x1b5242,
    wallBevel: 0x2a7a63,
    wallShadow: 0x0b2b22,
  },
  {
    id: 'emerald',
    label: 'Emerald',
    hex: '#10b981',
    phaser: 0x10b981,
    phaserDark: 0x0b4232,
    phaserLight: 0x6ee7b7,
    floorA: 0x0e241f,
    floorB: 0x122c26,
    wallFill: 0x1b5242,
    wallBevel: 0x2a7a63,
    wallShadow: 0x0b2b22,
  },
  {
    id: 'amber',
    label: 'Amber',
    hex: '#f59e0b',
    phaser: 0xf59e0b,
    phaserDark: 0x66360a,
    phaserLight: 0xfde68a,
    floorA: 0x241a0d,
    floorB: 0x2c2010,
    wallFill: 0x5c3c13,
    wallBevel: 0x85591f,
    wallShadow: 0x331f07,
  },
  {
    id: 'yellow',
    label: 'Yellow',
    hex: '#eab308',
    phaser: 0xeab308,
    phaserDark: 0x614409,
    phaserLight: 0xfef08a,
    floorA: 0x241d0c,
    floorB: 0x2c2410,
    wallFill: 0x5a4613,
    wallBevel: 0x82651f,
    wallShadow: 0x332707,
  },
  {
    id: 'purple',
    label: 'Purple',
    hex: '#a855f7',
    phaser: 0xa855f7,
    phaserDark: 0x451b6e,
    phaserLight: 0xd8b4fe,
    floorA: 0x1e1330,
    floorB: 0x25173b,
    wallFill: 0x4b2878,
    wallBevel: 0x6d3daa,
    wallShadow: 0x291445,
  },
  {
    id: 'indigo',
    label: 'Indigo',
    hex: '#6366f1',
    phaser: 0x6366f1,
    phaserDark: 0x27286b,
    phaserLight: 0xa5b4fc,
    floorA: 0x151733,
    floorB: 0x1a1d40,
    wallFill: 0x303578,
    wallBevel: 0x4a51ab,
    wallShadow: 0x1a1c45,
  },
  {
    id: 'teal',
    label: 'Teal',
    hex: '#14b8a6',
    phaser: 0x14b8a6,
    phaserDark: 0x104542,
    phaserLight: 0x5eead4,
    floorA: 0x0d2326,
    floorB: 0x112c30,
    wallFill: 0x1a4f54,
    wallBevel: 0x2a767d,
    wallShadow: 0x0b2a2e,
  },
  {
    id: 'cyan',
    label: 'Cyan',
    hex: '#06b6d4',
    phaser: 0x06b6d4,
    phaserDark: 0x124354,
    phaserLight: 0x67e8f9,
    floorA: 0x0d202b,
    floorB: 0x112836,
    wallFill: 0x19475c,
    wallBevel: 0x276b8a,
    wallShadow: 0x0b2633,
  },
] as const;

export const SPACE_THEME_OPTIONS: ReadonlyArray<{ readonly id: string; readonly label: string }> = [
  { id: 'slate', label: 'Slate (Studio)' },
  { id: 'blue', label: 'Blue' },
  { id: 'teal', label: 'Teal' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'amber', label: 'Amber' },
  { id: 'purple', label: 'Purple' },
  { id: 'indigo', label: 'Indigo' },
  { id: 'red', label: 'Red' },
  { id: 'cyan', label: 'Cyan' },
] as const;

const SLATE_SWATCH: ColorSwatch = {
  id: 'slate',
  label: 'Slate',
  hex: '#94a3b8',
  phaser: 0x64748b,
  phaserDark: 0x1d293d,
  phaserLight: 0xcbd5e1,
  floorA: 0x131c30,
  floorB: 0x172138,
  wallFill: 0x2a3954,
  wallBevel: 0x3f5478,
  wallShadow: 0x172133,
};

const SWATCH_BY_ID = new Map<string, ColorSwatch>([
  ['slate', SLATE_SWATCH],
  ...COLOR_PALETTE.map((swatch): readonly [string, ColorSwatch] => [swatch.id, swatch]),
]);

const AUTO_SPACE_ROTATION: ReadonlyArray<ColorSwatch> = [
  SWATCH_BY_ID.get('blue')!,
  SWATCH_BY_ID.get('amber')!,
  SWATCH_BY_ID.get('emerald')!,
  SWATCH_BY_ID.get('purple')!,
  SWATCH_BY_ID.get('teal')!,
  SWATCH_BY_ID.get('red')!,
  SWATCH_BY_ID.get('indigo')!,
];

export function resolveColorSwatch(color: ColorId | null | undefined): ColorSwatch {
  if (!color) {
    return SLATE_SWATCH;
  }
  const exact = SWATCH_BY_ID.get(color.toLowerCase());
  if (exact) {
    return exact;
  }
  let hash = 0;
  for (let i = 0; i < color.length; i += 1) {
    hash = (hash * 31 + color.charCodeAt(i)) >>> 0;
  }
  return COLOR_PALETTE[hash % COLOR_PALETTE.length] ?? SLATE_SWATCH;
}

export function resolveSpaceTheme(
  themeColor: ColorId | null | undefined,
  spaceId: SpaceId,
  isRoot = false,
): ColorSwatch {
  if (themeColor) {
    return resolveColorSwatch(themeColor);
  }
  if (isRoot || spaceId === 'root') {
    return SLATE_SWATCH;
  }
  let hash = 0;
  for (let i = 0; i < spaceId.length; i += 1) {
    hash = (hash * 33 + spaceId.charCodeAt(i)) >>> 0;
  }
  return AUTO_SPACE_ROTATION[hash % AUTO_SPACE_ROTATION.length] ?? SLATE_SWATCH;
}

export function resolveChannelSwatch(channel: string | null | undefined): ColorSwatch {
  if (!channel) {
    return SWATCH_BY_ID.get('cyan') ?? SLATE_SWATCH;
  }
  const lower = channel.toLowerCase();
  if (lower === 'alpha' || lower === 'a' || lower === '1') {
    return SWATCH_BY_ID.get('emerald') ?? SLATE_SWATCH;
  }
  if (lower === 'beta' || lower === 'b' || lower === '2') {
    return SWATCH_BY_ID.get('amber') ?? SLATE_SWATCH;
  }
  if (lower === 'gamma' || lower === 'c' || lower === '3') {
    return SWATCH_BY_ID.get('cyan') ?? SLATE_SWATCH;
  }
  if (lower === 'omega' || lower === 'd' || lower === '4') {
    return SWATCH_BY_ID.get('purple') ?? SLATE_SWATCH;
  }
  return resolveColorSwatch(channel);
}

export const BOARD_COLORS = {
  background: 0x080d19,
  parentVeil: 0x040711,
  frameBg: 0x0f172a,
  frameStroke: 0x2b3c5e,
  gridLine: 0x233352,
  playerFill: 0x38bdf8,
  playerRim: 0xe0f2fe,
  playerEye: 0x082f49,
  solidBoxFill: 0xd97706,
  solidBoxDark: 0x78350f,
  solidBoxLight: 0xfcd34d,
  swapBoxFill: 0xea580c,
  swapBoxBorder: 0xfdba74,
  swapArrow: 0xf8fafc,
  containerBorder: 0x60a5fa,
  recursiveBorder: 0xc084fc,
  infinityOuter: 0xa855f7,
  infinityGold: 0xfbbf24,
  infinityFloorA: 0x16102d,
  infinityFloorB: 0x1c1438,
  epsilonOuter: 0x06b6d4,
  epsilonGlow: 0x67e8f9,
  epsilonFloorA: 0x09202b,
  epsilonFloorB: 0x0d2a38,
  flipAxisH: 0xf472b6,
  flipAxisV: 0x38bdf8,
  openingEntryExit: 0x2dd4bf,
  openingExitOnly: 0xf59e0b,
  immovableMetal: 0x94a3b8,
  immovableRivet: 0xf1f5f9,
  cloneLink: 0x38bdf8,
  goalBoxStroke: 0xfbbf24,
  goalPlayerStroke: 0x38bdf8,
  goalOptionalStroke: 0x64748b,
  goalSatisfiedFill: 0x10b981,
  specialTileStroke: 0x38bdf8,
  iceFill: 0x38bdf8,
  iceBorder: 0xbae6fd,
  iceShine: 0xe0f2fe,
  oneWayFill: 0x0ea5e9,
  oneWayArrow: 0x7dd3fc,
  gateMetal: 0x475569,
  rejectFlash: 0xf43f5e,
  swallowGlow: 0xf59e0b,
  swapGlow: 0xfb923c,
  solvedGlow: 0x34d399,
} as const;
