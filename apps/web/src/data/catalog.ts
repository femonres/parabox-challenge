import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type Direction,
  type EngineAction,
  type GridPos,
  type LevelDefinition,
} from '@parabox/shared';
import { getBorderCellsForSide, getCentralOpeningCell } from '@parabox/game-engine';

export interface CatalogEntry {
  readonly id: string;
  readonly tagline: string;
  readonly mechanics: ReadonlyArray<string>;
  readonly parMoves: number;
  readonly level: LevelDefinition;
  readonly solutionInputs: ReadonlyArray<EngineAction>;
}

const move = (direction: Direction): EngineAction => ({
  type: 'move',
  direction,
});

export function buildPerimeterWalls(
  width: number,
  height: number,
  options: {
    readonly openSides?: ReadonlyArray<Direction>;
    readonly openCells?: ReadonlyArray<GridPos>;
    readonly extraWalls?: ReadonlyArray<GridPos>;
  } = {},
): GridPos[] {
  const openSet = new Set<string>();
  for (const side of options.openSides ?? []) {
    const center = getCentralOpeningCell(width, height, side);
    if (center) {
      openSet.add(`${center.x}:${center.y}`);
    }
  }
  for (const cell of options.openCells ?? []) {
    openSet.add(`${cell.x}:${cell.y}`);
  }

  const wallSet = new Set<string>();
  const walls: GridPos[] = [];
  const add = (x: number, y: number) => {
    const key = `${x}:${y}`;
    if (!openSet.has(key) && !wallSet.has(key)) {
      wallSet.add(key);
      walls.push({ x, y });
    }
  };

  for (const side of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const) {
    for (const c of getBorderCellsForSide(width, height, side)) {
      add(c.x, c.y);
    }
  }
  for (const extra of options.extraWalls ?? []) {
    add(extra.x, extra.y);
  }
  return walls;
}

export const CURATED_LEVELS: ReadonlyArray<CatalogEntry> = [
  {
    id: 'intro-recursive-entry',
    tagline: 'Enter an anchored container, push the inner box onto its goal, and exit to the player goal.',
    mechanics: ['GR-03 Perimeter Entry', 'GR-04 Recursive Exit', 'GR-07 Combined Goals'],
    parMoves: 7,
    level: {
      levelId: 'intro-recursive-entry',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Recursive Threshold',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: 'slate',
          walls: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 3, y: 2 },
            { x: 0, y: 4 },
            { x: 4, y: 4 },
          ],
          goals: [
            {
              goalId: 'goal-root-player',
              position: { x: 1, y: 1 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'inner',
          width: 5,
          height: 5,
          themeColor: 'blue',
          walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT'] }),
          goals: [
            {
              goalId: 'goal-inner-box',
              position: { x: 3, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'root',
          position: { x: 1, y: 2 },
        },
        {
          entityId: 'box-container',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-inner',
          targetSpaceId: 'inner',
          color: null,
        },
        {
          entityId: 'box-inner',
          kind: 'solid_box',
          spaceId: 'inner',
          position: { x: 1, y: 2 },
          initialContainmentStack: ['inst-inner'],
        },
      ],
    },
    solutionInputs: [
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('UP'),
    ],
  },
  {
    id: 'multi-gate-swallow',
    tagline:
      'Swallow an anchored box into a 5×5 container, then escape upward through a lateral exit-only top gap.',
    mechanics: ['v2.0 Eat / Swallow', 'Option A Dual Top Exit Gaps', 'GR-07 Player Goal'],
    parMoves: 6,
    level: {
      levelId: 'multi-gate-swallow',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Multi-Gate Swallow',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: 'slate',
          walls: [{ x: 3, y: 2 }],
          goals: [
            {
              goalId: 'goal-root-player',
              position: { x: 2, y: 1 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'inner',
          width: 5,
          height: 5,
          themeColor: 'amber',
          walls: buildPerimeterWalls(5, 5, {
            openCells: [
              { x: 1, y: 0 }, // lateral exit-only gap 1 (center (2,0) walled)
              { x: 3, y: 0 }, // lateral exit-only gap 2
              { x: 0, y: 2 }, // central LEFT entry/exit
              { x: 4, y: 2 }, // central RIGHT entry/swallow/exit
            ],
          }),
          goals: [
            {
              goalId: 'goal-inner-box',
              position: { x: 4, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'root',
          position: { x: 0, y: 2 },
        },
        {
          entityId: 'eater-1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 2 },
          instanceId: 'inst-eater',
          targetSpaceId: 'inner',
          color: 'amber',
        },
        {
          entityId: 'prey-1',
          kind: 'solid_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
        },
      ],
    },
    solutionInputs: [
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('UP'),
      move('UP'),
      move('UP'),
    ],
  },
  {
    id: 'chromatic-nest',
    tagline:
      'Push a red container onto its outer red goal first (push-before-enter), then enter to align the blue core.',
    mechanics: [
      'GR-01 Orthogonal Color',
      'GR-03 Push-Before-Enter',
      'GR-07 Nested & Optional Goals',
    ],
    parMoves: 4,
    level: {
      levelId: 'chromatic-nest',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Chromatic Nest',
      category: 'competitive',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: 'slate',
          walls: [
            { x: 4, y: 1 },
            { x: 4, y: 2 },
            { x: 4, y: 3 },
          ],
          goals: [
            {
              goalId: 'goal-root-red',
              position: { x: 3, y: 2 },
              kind: 'colored',
              requiredColor: 'red',
              required: true,
            },
            {
              goalId: 'goal-root-optional',
              position: { x: 1, y: 1 },
              kind: 'box',
              requiredColor: null,
              required: false,
            },
          ],
          specialTiles: [
            {
              tileId: 'tile-marker-1',
              position: { x: 1, y: 3 },
              tileType: 'marker',
              config: { note: 'mvp-extension-point' },
            },
          ],
        },
        {
          spaceId: 'chamber',
          width: 5,
          height: 5,
          themeColor: 'blue',
          walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT'] }),
          goals: [
            {
              goalId: 'goal-chamber-blue',
              position: { x: 3, y: 2 },
              kind: 'colored',
              requiredColor: 'blue',
              required: true,
            },
            {
              goalId: 'goal-chamber-player',
              position: { x: 2, y: 2 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'root',
          position: { x: 1, y: 2 },
        },
        {
          entityId: 'red-vault',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-vault',
          targetSpaceId: 'chamber',
          color: 'red',
        },
        {
          entityId: 'blue-cube',
          kind: 'colored_box',
          spaceId: 'chamber',
          position: { x: 1, y: 2 },
          color: 'blue',
          initialContainmentStack: ['inst-vault'],
        },
      ],
    },
    solutionInputs: [move('RIGHT'), move('RIGHT'), move('RIGHT'), move('RIGHT')],
  },
  {
    id: 'twin-portals',
    tagline:
      'Two distinct container clones reference one shared logical space. Changes inside reflect live in both.',
    mechanics: ['GR-05 Shared Spaces', 'GR-04 LIFO Containment Stack'],
    parMoves: 8,
    level: {
      levelId: 'twin-portals',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Twin Portals',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 150_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: 'teal',
          walls: [
            { x: 3, y: 1 },
            { x: 3, y: 3 },
          ],
          goals: [
            {
              goalId: 'goal-root-player',
              position: { x: 1, y: 3 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'shared',
          width: 5,
          height: 5,
          themeColor: 'amber',
          walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT'] }),
          goals: [
            {
              goalId: 'goal-shared-box',
              position: { x: 3, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'root',
          position: { x: 1, y: 1 },
        },
        {
          entityId: 'portal-alpha',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'inst-alpha',
          targetSpaceId: 'shared',
          color: 'red',
        },
        {
          entityId: 'portal-beta',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'inst-beta',
          targetSpaceId: 'shared',
          color: 'blue',
        },
        {
          entityId: 'shared-crate',
          kind: 'solid_box',
          spaceId: 'shared',
          position: { x: 1, y: 2 },
          initialContainmentStack: ['inst-alpha'],
        },
      ],
    },
    solutionInputs: [
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('DOWN'),
      move('DOWN'),
    ],
  },
  {
    id: 'ouroboros-paradox',
    tagline:
      'A recursive box contains its own space with a live Droste reflection. Enter it to cross a sealed wall.',
    mechanics: ['GR-06 Self-Containment Paradox', 'Live Droste Reflection'],
    parMoves: 5,
    level: {
      levelId: 'ouroboros-paradox',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Ouroboros Paradox',
      category: 'competitive',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 150_000,
      rootSpaceId: 'loop',
      spaces: [
        {
          spaceId: 'loop',
          width: 5,
          height: 5,
          themeColor: 'purple',
          walls: [
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 1, y: 2 },
            { x: 1, y: 3 },
            { x: 1, y: 4 },
            { x: 4, y: 2 },
          ],
          goals: [
            {
              goalId: 'goal-paradox-box',
              position: { x: 0, y: 0 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
            {
              goalId: 'goal-paradox-player',
              position: { x: 2, y: 3 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'loop',
          position: { x: 2, y: 2 },
        },
        {
          entityId: 'ouroboros-box',
          kind: 'recursive_box',
          spaceId: 'loop',
          position: { x: 3, y: 2 },
          instanceId: 'inst-self',
          targetSpaceId: 'loop',
          color: 'purple',
        },
        {
          entityId: 'sealed-box',
          kind: 'solid_box',
          spaceId: 'loop',
          position: { x: 0, y: 1 },
        },
      ],
    },
    solutionInputs: [move('RIGHT'), move('UP'), move('DOWN'), move('LEFT'), move('DOWN')],
  },
  {
    id: 'checkpoint-relay',
    tagline:
      'A 28-move recursive corridor run that exercises GR-12 periodic state checkpoints every 25 valid moves.',
    mechanics: ['GR-12 Checkpoint @25', 'GR-07 Multi-Goal Vault', 'GR-08 Competitive Mode'],
    parMoves: 28,
    level: {
      levelId: 'checkpoint-relay',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Checkpoint Relay (28 Moves)',
      category: 'competitive',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 180_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 11,
          height: 5,
          themeColor: 'slate',
          walls: [
            { x: 4, y: 0 },
            { x: 4, y: 1 },
            { x: 4, y: 3 },
            { x: 4, y: 4 },
            { x: 10, y: 2 },
          ],
          goals: [
            {
              goalId: 'goal-root-home',
              position: { x: 0, y: 2 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'vault',
          width: 5,
          height: 5,
          themeColor: 'emerald',
          walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT'] }),
          goals: [
            {
              goalId: 'goal-vault-top',
              position: { x: 3, y: 1 },
              kind: 'colored',
              requiredColor: 'green',
              required: true,
            },
            {
              goalId: 'goal-vault-bottom',
              position: { x: 3, y: 3 },
              kind: 'colored',
              requiredColor: 'green',
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'root',
          position: { x: 0, y: 2 },
        },
        {
          entityId: 'green-vault',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 9, y: 2 },
          instanceId: 'inst-green-vault',
          targetSpaceId: 'vault',
          color: 'green',
        },
        {
          entityId: 'crate-top',
          kind: 'colored_box',
          spaceId: 'vault',
          position: { x: 2, y: 1 },
          color: 'green',
          initialContainmentStack: ['inst-green-vault'],
        },
        {
          entityId: 'crate-bottom',
          kind: 'colored_box',
          spaceId: 'vault',
          position: { x: 2, y: 3 },
          color: 'green',
          initialContainmentStack: ['inst-green-vault'],
        },
      ],
    },
    solutionInputs: [
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('UP'),
      move('RIGHT'),
      move('LEFT'),
      move('DOWN'),
      move('DOWN'),
      move('RIGHT'),
      move('LEFT'),
      move('UP'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
      move('LEFT'),
    ],
  },
  {
    id: 'infinity-mirror-lab',
    tagline:
      'Showcases v3.0.0 Option B mechanics: flipH mirror container, swap_box, pressure_plate/gate circuit, infinity_box (∞), and epsilon_box (ε).',
    mechanics: [
      'v3.0 Flip/Mirror (flipH)',
      'v3.0 Swap Box',
      'v3.0 Pressure Plate & Gate',
      'v3.0 Infinity (∞) & Epsilon (ε)',
    ],
    parMoves: 13,
    level: {
      levelId: 'infinity-mirror-lab',
      levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
      title: 'Infinity Mirror Lab',
      category: 'competitive',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 180_000,
      rootSpaceId: 'lab',
      spaces: [
        {
          spaceId: 'lab',
          width: 7,
          height: 5,
          themeColor: 'indigo',
          walls: buildPerimeterWalls(7, 5, {
            openSides: ['LEFT', 'RIGHT'],
            extraWalls: [
              { x: 4, y: 1 },
              { x: 4, y: 3 },
            ],
          }),
          goals: [
            {
              goalId: 'g-swap',
              position: { x: 2, y: 3 },
              kind: 'colored',
              requiredColor: 'amber',
              required: true,
            },
            {
              goalId: 'g-player',
              position: { x: 5, y: 2 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [
            {
              tileId: 'gate-lab',
              position: { x: 4, y: 2 },
              tileType: 'gate',
              config: { channel: 'omega' },
            },
            {
              tileId: 'plate-lab',
              position: { x: 2, y: 3 },
              tileType: 'pressure_plate',
              config: { channel: 'omega' },
            },
          ],
        },
        {
          spaceId: 'mirror-cell',
          width: 5,
          height: 5,
          themeColor: 'purple',
          walls: buildPerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
          goals: [
            {
              goalId: 'g-mirror',
              position: { x: 2, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        {
          entityId: 'player-1',
          kind: 'player',
          spaceId: 'lab',
          position: { x: 1, y: 2 },
        },
        {
          entityId: 'swap-key',
          kind: 'swap_box',
          spaceId: 'lab',
          position: { x: 2, y: 2 },
          color: 'amber',
        },
        {
          entityId: 'mirror-cont',
          kind: 'container_box',
          spaceId: 'lab',
          position: { x: 3, y: 1 },
          instanceId: 'inst-mirror-lab',
          targetSpaceId: 'mirror-cell',
          color: 'purple',
          flipH: true,
          immovable: true,
        },
        {
          entityId: 'mirror-crate',
          kind: 'solid_box',
          spaceId: 'mirror-cell',
          position: { x: 3, y: 2 },
          initialContainmentStack: ['inst-mirror-lab'],
        },
        {
          entityId: 'inf-anchor',
          kind: 'infinity_box',
          spaceId: 'lab',
          position: { x: 1, y: 1 },
          instanceId: 'inst-inf-lab',
          targetSpaceId: 'lab',
          color: 'indigo',
          immovable: true,
        },
        {
          entityId: 'eps-anchor',
          kind: 'epsilon_box',
          spaceId: 'lab',
          position: { x: 1, y: 3 },
          instanceId: 'inst-eps-lab',
          color: 'teal',
          immovable: true,
        },
      ],
    },
    solutionInputs: [
      move('DOWN'),
      move('RIGHT'),
      move('RIGHT'),
      move('UP'),
      move('UP'),
      move('DOWN'),
      move('UP'),
      move('RIGHT'),
      move('LEFT'),
      move('RIGHT'),
      move('RIGHT'),
      move('LEFT'),
      move('LEFT'),
    ],
  },
];

export function findCatalogLevel(levelId: string): CatalogEntry | undefined {
  return CURATED_LEVELS.find((entry) => entry.id === levelId || entry.level.levelId === levelId);
}
