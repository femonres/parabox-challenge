import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type Direction,
  type GridPos,
  type LevelCategory,
  type LevelDefinition,
  type SpaceId,
  type SpecialTileDefinition,
  type TileId,
} from '@parabox/shared';
import { getBorderCellsForSide, getCentralOpeningCell } from '@parabox/game-engine';

export const DEFAULT_LEVEL_TIME_LIMIT_MS = 180_000 as const;

export interface BlankLevelOptions {
  readonly levelId?: string;
  readonly title?: string;
  readonly rootSpaceId?: SpaceId;
  readonly width?: number;
  readonly height?: number;
  readonly category?: LevelCategory;
  readonly defaultTimeLimitMs?: number;
}

export type StarterTemplateId =
  | 'basic_push'
  | 'multi_opening_swallow'
  | 'recursive_container'
  | 'shared_space'
  | 'flip_swap_tiles'
  | 'infinity_epsilon';

/**
 * Preset builders for active v3.0.0 Special Tiles (ADR-0008 §2.4).
 */
export function createPressurePlateTile(
  tileId: TileId,
  position: GridPos,
  channel: string,
): SpecialTileDefinition {
  return {
    tileId,
    position: { x: position.x, y: position.y },
    tileType: 'pressure_plate',
    config: { channel },
  };
}

export function createGateTile(
  tileId: TileId,
  position: GridPos,
  channel: string,
  inverted = false,
): SpecialTileDefinition {
  return {
    tileId,
    position: { x: position.x, y: position.y },
    tileType: 'gate',
    config: inverted ? { channel, inverted: true } : { channel },
  };
}

export function createOneWayTile(
  tileId: TileId,
  position: GridPos,
  direction: Direction,
): SpecialTileDefinition {
  return {
    tileId,
    position: { x: position.x, y: position.y },
    tileType: 'one_way',
    config: { direction },
  };
}

export function createIceTile(tileId: TileId, position: GridPos): SpecialTileDefinition {
  return {
    tileId,
    position: { x: position.x, y: position.y },
    tileType: 'ice',
    config: {},
  };
}

export interface StarterTemplate {
  readonly id: StarterTemplateId;
  readonly name: string;
  readonly description: string;
  readonly level: LevelDefinition;
}

function buildPerimeterWalls(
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

function pickInitialBlankPositions(
  width: number,
  height: number,
): { player: GridPos; box: GridPos; boxGoal: GridPos; playerGoal: GridPos } {
  const cy = Math.floor(height / 2);
  if (width >= 5) {
    return {
      player: { x: 1, y: cy },
      box: { x: 2, y: cy },
      boxGoal: { x: 3, y: cy },
      playerGoal: { x: 2, y: cy },
    };
  }
  if (width >= 3) {
    return {
      player: { x: 0, y: cy },
      box: { x: 1, y: cy },
      boxGoal: { x: 2, y: cy },
      playerGoal: { x: 1, y: cy },
    };
  }
  const cells: GridPos[] = [];
  for (let y = 0; y < height && cells.length < 3; y += 1) {
    for (let x = 0; x < width && cells.length < 3; x += 1) {
      cells.push({ x, y });
    }
  }
  const box = cells[1] ?? { x: 0, y: 1 };
  return {
    player: cells[0] ?? { x: 0, y: 0 },
    box,
    boxGoal: cells[2] ?? { x: 0, y: 2 },
    playerGoal: box,
  };
}

/**
 * Creates a minimal valid v3 `LevelDefinition` (default 5x5 grid, 1 player,
 * 1 solid box, 1 required box goal, and 1 required player goal, solvable in 1 move).
 */
export function createBlankLevel(options?: BlankLevelOptions): LevelDefinition {
  const levelId = options?.levelId?.trim() || 'untitled-level';
  const title = options?.title?.trim() || 'Untitled Level';
  const rootSpaceId = options?.rootSpaceId?.trim() || 'root';
  const width =
    options?.width !== undefined && Number.isInteger(options.width) && options.width >= 1
      ? options.width
      : 5;
  const height =
    options?.height !== undefined && Number.isInteger(options.height) && options.height >= 1
      ? options.height
      : 5;
  const category: LevelCategory = options?.category ?? 'community';
  const defaultTimeLimitMs =
    options?.defaultTimeLimitMs !== undefined &&
    Number.isInteger(options.defaultTimeLimitMs) &&
    options.defaultTimeLimitMs > 0
      ? options.defaultTimeLimitMs
      : DEFAULT_LEVEL_TIME_LIMIT_MS;

  const positions = pickInitialBlankPositions(width, height);

  return {
    levelId,
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title,
    category,
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs,
    rootSpaceId,
    spaces: [
      {
        spaceId: rootSpaceId,
        width,
        height,
        walls: [],
        goals: [
          {
            goalId: 'goal-1',
            position: positions.boxGoal,
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          {
            goalId: 'goal-player-1',
            position: positions.playerGoal,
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
        spaceId: rootSpaceId,
        position: positions.player,
      },
      {
        entityId: 'box-1',
        kind: 'solid_box',
        spaceId: rootSpaceId,
        position: positions.box,
      },
    ],
  };
}

/**
 * Returns 6 structurally valid, warning-free, solvable v3 starter templates:
 * 1. `basic_push`: single-space push puzzle with required box + player goals.
 * 2. `multi_opening_swallow`: 5x5 container with dual exit-only top gaps, Eat/Swallow, and exit.
 * 3. `recursive_container`: outer container leading into an inner space with a recursive self-reference.
 * 4. `shared_space`: two physical box instances referencing one shared logical space (GR-05).
 * 5. `flip_swap_tiles`: showcases `flipH`, `swap_box`, `immovable`, `pressure_plate`, `gate`, `one_way`, and `ice`.
 * 6. `infinity_epsilon`: showcases `infinity_box` (`∞`) and `epsilon_box` (`ε`) virtual spaces.
 */
export function createStarterTemplates(): ReadonlyArray<StarterTemplate> {
  const basicPush: LevelDefinition = {
    levelId: 'template-basic-push',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Basic Push',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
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
          { x: 0, y: 4 },
          { x: 4, y: 4 },
        ],
        goals: [
          {
            goalId: 'goal-box-1',
            position: { x: 3, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          {
            goalId: 'goal-player-1',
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
        entityId: 'box-1',
        kind: 'solid_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
      },
    ],
  };

  const multiOpeningSwallow: LevelDefinition = {
    levelId: 'template-multi-opening-swallow',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Multi-Opening Swallow',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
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
            goalId: 'goal-player-1',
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
            { x: 1, y: 0 }, // exit-only lateral gap 1 (center (2,0) is walled)
            { x: 3, y: 0 }, // exit-only lateral gap 2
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
  };

  const recursiveContainer: LevelDefinition = {
    levelId: 'template-recursive-container',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Recursive Container',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [{ x: 3, y: 2 }],
        goals: [],
        specialTiles: [],
      },
      {
        spaceId: 'inner',
        width: 5,
        height: 5,
        themeColor: 'blue',
        walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT', 'RIGHT'] }),
        goals: [
          {
            goalId: 'goal-inner-blue',
            position: { x: 3, y: 2 },
            kind: 'colored',
            requiredColor: 'blue',
            required: true,
          },
          {
            goalId: 'goal-player-1',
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
        entityId: 'container-outer',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
        instanceId: 'inst-outer',
        targetSpaceId: 'inner',
        color: null,
      },
      {
        entityId: 'box-blue-1',
        kind: 'colored_box',
        spaceId: 'inner',
        position: { x: 1, y: 2 },
        color: 'blue',
        initialContainmentStack: ['inst-outer'],
      },
      {
        entityId: 'recursive-self',
        kind: 'recursive_box',
        spaceId: 'inner',
        position: { x: 2, y: 1 },
        instanceId: 'inst-self',
        targetSpaceId: 'inner',
        color: 'blue',
        initialContainmentStack: ['inst-outer'],
      },
    ],
  };

  const sharedSpace: LevelDefinition = {
    levelId: 'template-shared-space',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Shared Space Clones',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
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
        goals: [],
        specialTiles: [],
      },
      {
        spaceId: 'shared',
        width: 5,
        height: 5,
        themeColor: 'amber',
        walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT', 'RIGHT'] }),
        goals: [
          {
            goalId: 'goal-shared-1',
            position: { x: 3, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          {
            goalId: 'goal-player-1',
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
        position: { x: 1, y: 1 },
      },
      {
        entityId: 'clone-alpha',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst-alpha',
        targetSpaceId: 'shared',
        color: 'red',
      },
      {
        entityId: 'clone-beta',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 3 },
        instanceId: 'inst-beta',
        targetSpaceId: 'shared',
        color: 'blue',
      },
      {
        entityId: 'shared-box-1',
        kind: 'solid_box',
        spaceId: 'shared',
        position: { x: 1, y: 2 },
        initialContainmentStack: ['inst-alpha'],
      },
    ],
  };

  const flipSwapTiles: LevelDefinition = {
    levelId: 'template-flip-swap-tiles',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Flip, Swap & Tiles',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [
          { x: 3, y: 0 },
          { x: 3, y: 1 },
          { x: 1, y: 3 },
          { x: 3, y: 3 },
          { x: 3, y: 4 },
        ],
        goals: [
          {
            goalId: 'goal-player-1',
            position: { x: 4, y: 2 },
            kind: 'player',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [
          createGateTile('gate-alpha', { x: 3, y: 2 }, 'alpha'),
          createIceTile('ice-1', { x: 1, y: 2 }),
          createOneWayTile('oneway-1', { x: 2, y: 2 }, 'RIGHT'),
        ],
      },
      {
        spaceId: 'mirrored',
        width: 5,
        height: 5,
        themeColor: 'indigo',
        walls: buildPerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
        goals: [
          {
            goalId: 'goal-mirror-box',
            position: { x: 2, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [createPressurePlateTile('plate-alpha', { x: 2, y: 2 }, 'alpha')],
      },
    ],
    entities: [
      {
        entityId: 'player-1',
        kind: 'player',
        spaceId: 'root',
        position: { x: 0, y: 1 },
      },
      {
        entityId: 'swap-1',
        kind: 'swap_box',
        spaceId: 'root',
        position: { x: 1, y: 1 },
        color: 'amber',
      },
      {
        entityId: 'mirror-1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst-mirror',
        targetSpaceId: 'mirrored',
        color: 'blue',
        immovable: true,
        flipH: true,
      },
      {
        entityId: 'mirror-box-1',
        kind: 'solid_box',
        spaceId: 'mirrored',
        position: { x: 3, y: 2 },
        initialContainmentStack: ['inst-mirror'],
      },
    ],
  };

  const infinityEpsilon: LevelDefinition = {
    levelId: 'template-infinity-epsilon',
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: 'Infinity & Epsilon',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'indigo',
        walls: buildPerimeterWalls(5, 5, { openSides: ['LEFT', 'RIGHT'] }),
        goals: [
          {
            goalId: 'goal-box-1',
            position: { x: 3, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          {
            goalId: 'goal-player-1',
            position: { x: 1, y: 3 },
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
        entityId: 'box-1',
        kind: 'solid_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
      },
      {
        entityId: 'inf-1',
        kind: 'infinity_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst-inf',
        targetSpaceId: 'root',
        color: 'indigo',
      },
      {
        entityId: 'eps-1',
        kind: 'epsilon_box',
        spaceId: 'root',
        position: { x: 2, y: 3 },
        instanceId: 'inst-eps',
        color: 'teal',
      },
    ],
  };

  return [
    {
      id: 'basic_push',
      name: 'Basic Push',
      description: 'Single 5x5 space with a solid box, required box goal, and player goal.',
      level: basicPush,
    },
    {
      id: 'multi_opening_swallow',
      name: 'Multi-Opening Swallow',
      description:
        '5x5 container with dual lateral exit-only gaps, central entry/swallow doors, and a player goal.',
      level: multiOpeningSwallow,
    },
    {
      id: 'recursive_container',
      name: 'Recursive Container',
      description:
        'Anchored container leading to an inner 5x5 space with a colored goal, player goal, and self-reference.',
      level: recursiveContainer,
    },
    {
      id: 'shared_space',
      name: 'Shared Space',
      description:
        'Two physical container instances pointing to the same shared logical space (GR-05).',
      level: sharedSpace,
    },
    {
      id: 'flip_swap_tiles',
      name: 'Flip, Swap & Tiles',
      description:
        'Combines a flipH immovable container, swap box, cross-space pressure plate/gate, one-way tile, and ice.',
      level: flipSwapTiles,
    },
    {
      id: 'infinity_epsilon',
      name: 'Infinity & Epsilon',
      description:
        'Showcases an infinity_box (∞) enclosing root and an epsilon_box (ε) infinite chamber chain.',
      level: infinityEpsilon,
    },
  ];
}
