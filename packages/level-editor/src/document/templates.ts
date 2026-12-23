import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type GridPos,
  type LevelCategory,
  type LevelDefinition,
  type SpaceId,
} from '@parabox/shared';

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

export type StarterTemplateId = 'basic_push' | 'recursive_container' | 'shared_space';

export interface StarterTemplate {
  readonly id: StarterTemplateId;
  readonly name: string;
  readonly description: string;
  readonly level: LevelDefinition;
}

function pickInitialBlankPositions(
  width: number,
  height: number,
): { player: GridPos; box: GridPos; goal: GridPos } {
  const cy = Math.floor(height / 2);
  if (width >= 5) {
    return {
      player: { x: 1, y: cy },
      box: { x: 2, y: cy },
      goal: { x: width - 2, y: cy },
    };
  }
  if (width >= 3) {
    return {
      player: { x: 0, y: cy },
      box: { x: 1, y: cy },
      goal: { x: 2, y: cy },
    };
  }
  const cells: GridPos[] = [];
  for (let y = 0; y < height && cells.length < 3; y += 1) {
    for (let x = 0; x < width && cells.length < 3; x += 1) {
      cells.push({ x, y });
    }
  }
  return {
    player: cells[0] ?? { x: 0, y: 0 },
    box: cells[1] ?? { x: 0, y: 1 },
    goal: cells[2] ?? { x: 0, y: 2 },
  };
}

/**
 * Creates a minimal valid `LevelDefinition` (default 5x5 odd grid, 1 player,
 * 1 solid box, 1 required box goal, community category, unverified solvability).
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
            position: positions.goal,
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
 * Returns 3 structurally valid, playable starter templates for the level editor:
 * 1. `basic_push`: single-space push puzzle.
 * 2. `recursive_container`: outer container leading into an inner space with a recursive self-reference.
 * 3. `shared_space`: two physical box instances referencing one shared logical space (GR-05).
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
        walls: [{ x: 3, y: 2 }],
        goals: [],
        specialTiles: [],
      },
      {
        spaceId: 'inner',
        width: 5,
        height: 5,
        walls: [],
        goals: [
          {
            goalId: 'goal-inner-blue',
            position: { x: 3, y: 2 },
            kind: 'colored',
            requiredColor: 'blue',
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
        openings: { UP: false, DOWN: false, LEFT: true, RIGHT: true },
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
        position: { x: 2, y: 0 },
        instanceId: 'inst-self',
        targetSpaceId: 'inner',
        openings: { UP: false, DOWN: true, LEFT: false, RIGHT: false },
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
        walls: [],
        goals: [
          {
            goalId: 'goal-shared-1',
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
        entityId: 'clone-alpha',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst-alpha',
        targetSpaceId: 'shared',
        openings: { UP: false, DOWN: false, LEFT: true, RIGHT: true },
        color: 'red',
      },
      {
        entityId: 'clone-beta',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 3 },
        instanceId: 'inst-beta',
        targetSpaceId: 'shared',
        openings: { UP: false, DOWN: false, LEFT: true, RIGHT: true },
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

  return [
    {
      id: 'basic_push',
      name: 'Basic Push',
      description: 'Single 5x5 space with a solid box and one required box goal.',
      level: basicPush,
    },
    {
      id: 'recursive_container',
      name: 'Recursive Container',
      description:
        'Anchored container leading to an inner 5x5 space with a colored goal and recursive self-reference.',
      level: recursiveContainer,
    },
    {
      id: 'shared_space',
      name: 'Shared Space',
      description:
        'Two physical container instances pointing to the same shared logical space (GR-05).',
      level: sharedSpace,
    },
  ];
}
