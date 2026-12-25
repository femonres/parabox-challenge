import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type ColorId,
  type Direction,
  type EngineAction,
  type EntityDefinition,
  type GoalDefinition,
  type GridPos,
  type LevelDefinition,
  type ProceduralDifficulty,
  type ReplayPayload,
  type SpaceDefinition,
  type SpecialTileDefinition,
} from '@parabox/shared';
import {
  buildReplayFromInputs,
  getBorderCellsForSide,
  getCentralOpeningCell,
  isVirtualSpaceId,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import {
  DEFAULT_LEVEL_TIME_LIMIT_MS,
  createGateTile,
  createIceTile,
  createOneWayTile,
  createPressurePlateTile,
} from '../document/templates.js';
import {
  exploreReachableStates,
  solveLevelBfs,
  type ReachableStateSample,
} from './bfsSolver.js';

export interface GenerateProceduralLevelOptions {
  readonly seed: string;
  readonly difficulty: ProceduralDifficulty;
  readonly title?: string;
}

export interface GeneratedProceduralLevel {
  readonly seed: string;
  readonly difficulty: ProceduralDifficulty;
  readonly level: LevelDefinition;
  readonly parMoves: number;
  readonly solutionInputs: ReadonlyArray<EngineAction>;
  readonly verificationReplay: ReplayPayload;
}

interface DifficultySpec {
  readonly minPar: number;
  readonly maxPar: number;
  readonly minPortals: number;
  readonly minDirections: number;
  readonly exploreNodes: number;
  readonly solveNodes: number;
  readonly requireVirtual?: boolean;
}

const DIFFICULTY_SPECS: Record<ProceduralDifficulty, DifficultySpec> = {
  intro: {
    minPar: 8,
    maxPar: 14,
    minPortals: 2,
    minDirections: 3,
    exploreNodes: 900,
    solveNodes: 2_600,
  },
  standard: {
    minPar: 12,
    maxPar: 22,
    minPortals: 2,
    minDirections: 3,
    exploreNodes: 1_400,
    solveNodes: 3_200,
  },
  advanced: {
    minPar: 15,
    maxPar: 28,
    minPortals: 2,
    minDirections: 3,
    exploreNodes: 1_600,
    solveNodes: 3_600,
  },
  paradox: {
    minPar: 14,
    maxPar: 30,
    minPortals: 2,
    minDirections: 3,
    exploreNodes: 1_600,
    solveNodes: 3_600,
  },
};

const THEME_PALETTE: readonly ColorId[] = ['slate', 'blue', 'teal', 'amber', 'indigo', 'emerald'];
const BOX_COLORS: readonly ColorId[] = ['red', 'blue', 'green', 'amber'];

/**
 * Pure deterministic string hash mixer (`xmur3`).
 */
function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

/**
 * Pure deterministic 32-bit PRNG (`mulberry32`).
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: ReadonlyArray<T>): T {
  return items[Math.floor(rng() * items.length)]!;
}

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

function hasWall(walls: ReadonlyArray<GridPos>, x: number, y: number): boolean {
  return walls.some((w) => w.x === x && w.y === y);
}

function buildPerimeterWalls(
  width: number,
  height: number,
  openSides: ReadonlyArray<Direction>,
  openCells: ReadonlyArray<GridPos> = [],
  extraWalls: ReadonlyArray<GridPos> = [],
): GridPos[] {
  const openSet = new Set<string>();
  for (const side of openSides) {
    const center = getCentralOpeningCell(width, height, side);
    if (center) openSet.add(`${center.x}:${center.y}`);
  }
  for (const cell of openCells) {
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
  for (const extra of extraWalls) {
    add(extra.x, extra.y);
  }
  return walls;
}

interface Symmetry {
  readonly flipX: boolean;
  readonly flipY: boolean;
  readonly transpose: boolean;
}

function pickSymmetry(rng: () => number): Symmetry {
  return {
    flipX: rng() < 0.5,
    flipY: rng() < 0.5,
    transpose: rng() < 0.5,
  };
}

function transformPos(pos: GridPos, width: number, height: number, sym: Symmetry): GridPos {
  let x = sym.flipX ? width - 1 - pos.x : pos.x;
  let y = sym.flipY ? height - 1 - pos.y : pos.y;
  if (sym.transpose) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  return { x, y };
}

function transformDir(dir: Direction, sym: Symmetry): Direction {
  let d = dir;
  if (sym.flipX) {
    if (d === 'LEFT') d = 'RIGHT';
    else if (d === 'RIGHT') d = 'LEFT';
  }
  if (sym.flipY) {
    if (d === 'UP') d = 'DOWN';
    else if (d === 'DOWN') d = 'UP';
  }
  if (sym.transpose) {
    if (d === 'UP') d = 'LEFT';
    else if (d === 'LEFT') d = 'UP';
    else if (d === 'DOWN') d = 'RIGHT';
    else if (d === 'RIGHT') d = 'DOWN';
  }
  return d;
}

function transformTile(
  tile: SpecialTileDefinition,
  width: number,
  height: number,
  sym: Symmetry,
): SpecialTileDefinition {
  const position = transformPos(tile.position, width, height, sym);
  if (tile.tileType === 'one_way' && typeof tile.config.direction === 'string') {
    const dir = tile.config.direction as Direction;
    if (dir === 'UP' || dir === 'DOWN' || dir === 'LEFT' || dir === 'RIGHT') {
      return {
        ...tile,
        position,
        config: { ...tile.config, direction: transformDir(dir, sym) },
      };
    }
  }
  return { ...tile, position };
}

function applySymmetry(level: LevelDefinition, sym: Symmetry): LevelDefinition {
  if (!sym.flipX && !sym.flipY && !sym.transpose) {
    return level;
  }
  const dimsBySpace = new Map<string, { w: number; h: number }>();
  for (const space of level.spaces) {
    dimsBySpace.set(space.spaceId, { w: space.width, h: space.height });
  }

  const spaces: SpaceDefinition[] = level.spaces.map((s) => ({
    ...s,
    width: sym.transpose ? s.height : s.width,
    height: sym.transpose ? s.width : s.height,
    walls: s.walls.map((w) => transformPos(w, s.width, s.height, sym)),
    goals: s.goals.map((g) => ({
      ...g,
      position: transformPos(g.position, s.width, s.height, sym),
    })),
    specialTiles: s.specialTiles.map((t) => transformTile(t, s.width, s.height, sym)),
  }));

  const entities: EntityDefinition[] = level.entities.map((e) => {
    const dims = dimsBySpace.get(e.spaceId)!;
    const position = transformPos(e.position, dims.w, dims.h, sym);
    if (
      sym.transpose &&
      (e.kind === 'container_box' ||
        e.kind === 'recursive_box' ||
        e.kind === 'infinity_box' ||
        e.kind === 'epsilon_box')
    ) {
      const nextFlipH = e.flipV;
      const nextFlipV = e.flipH;
      return {
        ...e,
        position,
        ...(nextFlipH !== undefined ? { flipH: nextFlipH } : { flipH: false }),
        ...(nextFlipV !== undefined ? { flipV: nextFlipV } : { flipV: false }),
      };
    }
    return { ...e, position };
  });

  return {
    ...level,
    spaces,
    entities,
  };
}

function makeBaseLevel(
  levelId: string,
  title: string,
  rootSpaceId: string,
  spaces: ReadonlyArray<SpaceDefinition>,
  entities: ReadonlyArray<EntityDefinition>,
): LevelDefinition {
  return {
    levelId,
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title,
    category: 'community',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: DEFAULT_LEVEL_TIME_LIMIT_MS,
    rootSpaceId,
    spaces: [...spaces],
    entities: [...entities],
  };
}

/**
 * Replaces the required goals on `skeleton` with goals placed at a sampled deep state's
 * player position and cargo box position (ensuring both live in non-virtual static spaces
 * and do not start already solved).
 */
function placeGoalsFromSample(
  skeleton: LevelDefinition,
  sample: ReachableStateSample,
  cargoEntityId: string,
  cargoGoalKind: 'box' | 'colored',
  cargoColor: ColorId | null,
): LevelDefinition | null {
  const playerState = sample.state.entities.get('player');
  const cargoState = sample.state.entities.get(cargoEntityId);
  if (!playerState || !cargoState) {
    return null;
  }
  if (isVirtualSpaceId(playerState.spaceId) || isVirtualSpaceId(cargoState.spaceId)) {
    return null;
  }

  // Ensure goals differ from initial positions so the puzzle never looks half-solved.
  const initPlayer = skeleton.entities.find((e) => e.entityId === 'player');
  const initCargo = skeleton.entities.find((e) => e.entityId === cargoEntityId);
  if (!initPlayer || !initCargo) {
    return null;
  }
  if (
    initCargo.spaceId === cargoState.spaceId &&
    initCargo.position.x === cargoState.position.x &&
    initCargo.position.y === cargoState.position.y
  ) {
    return null;
  }
  if (
    initPlayer.spaceId === playerState.spaceId &&
    initPlayer.position.x === playerState.position.x &&
    initPlayer.position.y === playerState.position.y
  ) {
    return null;
  }

  const goalsBySpace = new Map<string, GoalDefinition[]>();
  const addGoal = (spaceId: string, goal: GoalDefinition) => {
    const list = goalsBySpace.get(spaceId) ?? [];
    list.push(goal);
    goalsBySpace.set(spaceId, list);
  };

  addGoal(cargoState.spaceId, {
    goalId: 'goal-cargo',
    position: { x: cargoState.position.x, y: cargoState.position.y },
    kind: cargoGoalKind,
    requiredColor: cargoGoalKind === 'colored' ? cargoColor : null,
    required: true,
  });
  addGoal(playerState.spaceId, {
    goalId: 'goal-player',
    position: { x: playerState.position.x, y: playerState.position.y },
    kind: 'player',
    requiredColor: null,
    required: true,
  });

  const spaces = skeleton.spaces.map((s) => ({
    ...s,
    goals: goalsBySpace.get(s.spaceId) ?? [],
  }));

  return { ...skeleton, spaces };
}

function tryCertify(
  level: LevelDefinition,
  seed: string,
  difficulty: ProceduralDifficulty,
  spec: DifficultySpec,
  sym: Symmetry,
): GeneratedProceduralLevel | null {
  const validation = validateLevel(level);
  if (!validation.valid) {
    return null;
  }
  if (validation.warnings.some((w) => w.code === 'ALREADY_SOLVED_AT_START')) {
    return null;
  }

  const solve = solveLevelBfs(level, {
    maxNodes: spec.solveNodes,
    maxDepth: spec.maxPar + 2,
    mode: 'competitive',
    maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  });
  if (!solve.solved) {
    return null;
  }
  if (solve.parMoves < spec.minPar || solve.parMoves > spec.maxPar) {
    return null;
  }
  if (solve.portalTransitions < spec.minPortals) {
    return null;
  }
  if (solve.distinctDirections < spec.minDirections) {
    return null;
  }
  if (spec.requireVirtual && !solve.usedVirtualSpace) {
    return null;
  }

  // Apply symmetry after BFS solving and remap directions cleanly for speed & exact parity.
  const transformed = applySymmetry(level, sym);
  const transformedInputs: EngineAction[] = solve.inputs.map((action) =>
    action.type === 'move'
      ? { type: 'move' as const, direction: transformDir(action.direction, sym) }
      : action,
  );

  const verificationReplay = buildReplayFromInputs(
    transformed,
    { mode: 'competitive', maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT },
    transformedInputs,
  );
  const verified = verifyReplay(transformed, verificationReplay, {
    expectedModeConfig: { mode: 'competitive', maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT },
  });
  if (!verified.valid || !verified.solved) {
    return null;
  }

  return {
    seed,
    difficulty,
    level: transformed,
    parMoves: solve.parMoves,
    solutionInputs: transformedInputs,
    verificationReplay,
  };
}

interface SkeletonBundle {
  readonly skeleton: LevelDefinition;
  readonly cargoEntityId: string;
  readonly cargoGoalKind: 'box' | 'colored';
  readonly cargoColor: ColorId | null;
  readonly preferSample?: (sample: ReachableStateSample) => boolean;
}

function addRandomFreeWall(
  rng: () => number,
  walls: GridPos[],
  candidates: ReadonlyArray<GridPos>,
  reserved: ReadonlyArray<GridPos>,
): void {
  const valid = candidates.filter(
    (c) =>
      !hasWall(walls, c.x, c.y) && !reserved.some((r) => r.x === c.x && r.y === c.y),
  );
  if (valid.length > 0 && rng() < 0.75) {
    walls.push(pick(rng, valid));
  }
}

function buildIntroSkeleton(
  rng: () => number,
  levelId: string,
  title: string,
  variant: number,
): SkeletonBundle {
  const rootTheme = pick(rng, THEME_PALETTE);
  const innerTheme = pick(rng, THEME_PALETTE);

  if (variant % 2 === 0) {
    // Multi-room 5x5 + 5x5 inner alcove requiring entering, pushing box around interior wall, and exiting/repositioning.
    const rootWalls: GridPos[] = [{ x: 4, y: 2 }];
    const playerStart = pick(rng, [
      { x: 0, y: 0 },
      { x: 0, y: 4 },
      { x: 1, y: 0 },
      { x: 1, y: 4 },
    ]);
    const contPos: GridPos = { x: 3, y: 2 };
    addRandomFreeWall(
      rng,
      rootWalls,
      [
        { x: 2, y: 1 },
        { x: 2, y: 3 },
        { x: 3, y: 0 },
        { x: 3, y: 4 },
      ],
      [playerStart, contPos],
    );

    const innerWalls = buildPerimeterWalls(5, 5, ['LEFT'], [], []);
    const innerExtra = pick(rng, [
      { x: 2, y: 1 },
      { x: 2, y: 3 },
      { x: 3, y: 1 },
      { x: 3, y: 3 },
    ]);
    innerWalls.push(innerExtra);

    const skeleton = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: rootTheme,
          walls: rootWalls,
          goals: [
            { goalId: 'goal-player', position: { x: 0, y: 2 }, kind: 'player', requiredColor: null, required: true },
            { goalId: 'goal-cargo', position: { x: 3, y: 3 }, kind: 'box', requiredColor: null, required: true },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'room',
          width: 5,
          height: 5,
          themeColor: innerTheme,
          walls: innerWalls,
          goals: [],
          specialTiles: [],
        },
      ],
      [
        { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
        {
          entityId: 'room-box',
          kind: 'container_box',
          spaceId: 'root',
          position: contPos,
          instanceId: 'inst-room',
          targetSpaceId: 'room',
          color: pick(rng, BOX_COLORS),
        },
        {
          entityId: 'cargo',
          kind: 'solid_box',
          spaceId: 'room',
          position: { x: 1, y: 2 },
          initialContainmentStack: ['inst-room'],
        },
      ],
    );
    return { skeleton, cargoEntityId: 'cargo', cargoGoalKind: 'box', cargoColor: null };
  }

  // Variant B: Container with two perpendicular doors (LEFT, UP) + 6x5 root room.
  const openSide: Direction = pick(rng, ['UP', 'DOWN']);
  const rootWalls: GridPos[] = [
    { x: 4, y: 2 },
    { x: 2, y: 2 },
  ];
  const playerStart: GridPos = pick(rng, [
    { x: 0, y: 0 },
    { x: 0, y: 4 },
    { x: 1, y: 4 },
  ]);
  const skeleton = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 6,
        height: 5,
        themeColor: rootTheme,
        walls: rootWalls,
        goals: [
          { goalId: 'goal-player', position: { x: 5, y: 0 }, kind: 'player', requiredColor: null, required: true },
          { goalId: 'goal-cargo', position: { x: 5, y: 4 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'room',
        width: 5,
        height: 5,
        themeColor: innerTheme,
        walls: buildPerimeterWalls(5, 5, ['LEFT', openSide]),
        goals: [],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
      {
        entityId: 'room-box',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 3, y: 2 },
        instanceId: 'inst-room',
        targetSpaceId: 'room',
        color: pick(rng, BOX_COLORS),
      },
      {
        entityId: 'cargo',
        kind: 'solid_box',
        spaceId: 'room',
        position: { x: 2, y: 2 },
        initialContainmentStack: ['inst-room'],
      },
    ],
  );
  return { skeleton, cargoEntityId: 'cargo', cargoGoalKind: 'box', cargoColor: null };
}

function buildStandardSkeleton(
  rng: () => number,
  levelId: string,
  title: string,
  variant: number,
): SkeletonBundle {
  const rootTheme = pick(rng, THEME_PALETTE);
  const pocketTheme = pick(rng, THEME_PALETTE);
  const boxColor = pick(rng, BOX_COLORS);

  // Always preserves a 5x5 pocket with dual exit-only lateral gaps (1,0) & (3,0), center (2,0) walled.
  const pocketWalls = buildPerimeterWalls(5, 5, ['LEFT', 'RIGHT'], [
    { x: 1, y: 0 },
    { x: 3, y: 0 },
  ]);

  if (variant % 3 === 0) {
    // Swallow + reposition + lateral exit-only escape in a 6x5 root space.
    const rootWalls: GridPos[] = [{ x: 4, y: 2 }];
    const playerStart: GridPos = pick(rng, [
      { x: 0, y: 0 },
      { x: 0, y: 4 },
      { x: 1, y: 4 },
    ]);
    addRandomFreeWall(
      rng,
      rootWalls,
      [
        { x: 2, y: 0 },
        { x: 2, y: 4 },
        { x: 4, y: 0 },
      ],
      [playerStart, { x: 2, y: 2 }, { x: 3, y: 2 }],
    );

    const skeleton = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 6,
          height: 5,
          themeColor: rootTheme,
          walls: rootWalls,
          goals: [
            { goalId: 'goal-player', position: { x: 5, y: 4 }, kind: 'player', requiredColor: null, required: true },
            { goalId: 'goal-cargo', position: { x: 5, y: 0 }, kind: 'box', requiredColor: null, required: true },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'pocket',
          width: 5,
          height: 5,
          themeColor: pocketTheme,
          walls: pocketWalls,
          goals: [],
          specialTiles: [],
        },
      ],
      [
        { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-eater',
          targetSpaceId: 'pocket',
          color: boxColor,
        },
        { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 2 } },
      ],
    );
    return {
      skeleton,
      cargoEntityId: 'prey',
      cargoGoalKind: 'box',
      cargoColor: null,
      preferSample: (s) => s.usedSwallow,
    };
  }

  if (variant % 3 === 1) {
    // Multi-opening 5x5 pocket + Swap Box twist.
    const rootWalls: GridPos[] = [{ x: 4, y: 2 }];
    const playerStart: GridPos = pick(rng, [
      { x: 0, y: 0 },
      { x: 0, y: 4 },
    ]);
    const skeleton = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 6,
          height: 5,
          themeColor: rootTheme,
          walls: rootWalls,
          goals: [
            { goalId: 'goal-player', position: { x: 5, y: 4 }, kind: 'player', requiredColor: null, required: true },
            { goalId: 'goal-cargo', position: { x: 5, y: 0 }, kind: 'box', requiredColor: null, required: true },
          ],
          specialTiles: [],
        },
        {
          spaceId: 'pocket',
          width: 5,
          height: 5,
          themeColor: pocketTheme,
          walls: pocketWalls,
          goals: [],
          specialTiles: [],
        },
      ],
      [
        { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-eater',
          targetSpaceId: 'pocket',
          color: boxColor,
        },
        {
          entityId: 'swap-prey',
          kind: 'swap_box',
          spaceId: 'root',
          position: { x: 3, y: 2 },
          color: pick(rng, BOX_COLORS),
        },
      ],
    );
    return {
      skeleton,
      cargoEntityId: 'swap-prey',
      cargoGoalKind: 'box',
      cargoColor: null,
      preferSample: (s) => s.usedSwap || s.usedSwallow,
    };
  }

  // Variant 2: Multi-opening 5x5 pocket with flipH mirror orientation!
  const rootWalls: GridPos[] = [{ x: 4, y: 2 }];
  const playerStart: GridPos = pick(rng, [
    { x: 0, y: 0 },
    { x: 0, y: 4 },
  ]);
  const skeleton = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 6,
        height: 5,
        themeColor: rootTheme,
        walls: rootWalls,
        goals: [
          { goalId: 'goal-player', position: { x: 5, y: 4 }, kind: 'player', requiredColor: null, required: true },
          { goalId: 'goal-cargo', position: { x: 5, y: 0 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'pocket',
        width: 5,
        height: 5,
        themeColor: pocketTheme,
        walls: pocketWalls,
        goals: [],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
      {
        entityId: 'eater',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
        instanceId: 'inst-eater',
        targetSpaceId: 'pocket',
        color: boxColor,
        flipH: true,
      },
      { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 2 } },
    ],
  );
  return { skeleton, cargoEntityId: 'prey', cargoGoalKind: 'box', cargoColor: null };
}

function buildAdvancedSkeleton(
  rng: () => number,
  levelId: string,
  title: string,
  variant: number,
): SkeletonBundle {
  const rootTheme = pick(rng, THEME_PALETTE);
  const subThemeA = pick(rng, THEME_PALETTE);
  const subThemeB = pick(rng, THEME_PALETTE);
  const c1 = pick(rng, BOX_COLORS);
  const c2 = pick(
    rng,
    BOX_COLORS.filter((c) => c !== c1),
  );

  if (variant % 2 === 0) {
    // Direct Box→Box transfer + colored box + pressure plate & gate + ice in a 6x5 root.
    const useFlip = rng() < 0.5;
    const skeleton = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 6,
          height: 5,
          themeColor: rootTheme,
          walls: [
            { x: 4, y: 0 },
            { x: 4, y: 1 },
            { x: 4, y: 3 },
            { x: 4, y: 4 },
          ],
          goals: [
            { goalId: 'goal-player', position: { x: 5, y: 2 }, kind: 'player', requiredColor: null, required: true },
            { goalId: 'goal-cargo', position: { x: 3, y: 1 }, kind: 'colored', requiredColor: c1, required: true },
          ],
          specialTiles: [
            createGateTile('gate-alpha', { x: 4, y: 2 }, 'alpha'),
            createIceTile('ice-1', { x: 2, y: 3 }),
            createIceTile('ice-2', { x: 3, y: 3 }),
          ],
        },
        {
          spaceId: 'roomA',
          width: 3,
          height: 3,
          themeColor: subThemeA,
          walls: buildPerimeterWalls(3, 3, ['LEFT', 'RIGHT']),
          goals: [],
          specialTiles: [],
        },
        {
          spaceId: 'roomB',
          width: 5,
          height: 3,
          themeColor: subThemeB,
          walls: buildPerimeterWalls(5, 3, ['LEFT', 'UP', 'DOWN']),
          goals: [],
          specialTiles: [createPressurePlateTile('plate-alpha', { x: 3, y: 1 }, 'alpha')],
        },
      ],
      [
        {
          entityId: 'boxA',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 2 },
          instanceId: 'inst-a',
          targetSpaceId: 'roomA',
          color: c1,
        },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-b',
          targetSpaceId: 'roomB',
          color: c2,
          immovable: true,
          ...(useFlip ? { flipV: true } : {}),
        },
        {
          entityId: 'player',
          kind: 'player',
          spaceId: 'roomA',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['inst-a'],
        },
        {
          entityId: 'gem',
          kind: 'colored_box',
          spaceId: 'roomA',
          position: { x: 2, y: 1 },
          color: c1,
          initialContainmentStack: ['inst-a'],
        },
      ],
    );
    return { skeleton, cargoEntityId: 'gem', cargoGoalKind: 'colored', cargoColor: c1 };
  }

  // Shared-space clones + flipH + ice + colored box.
  const skeleton = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 6,
        height: 5,
        themeColor: rootTheme,
        walls: [
          { x: 3, y: 1 },
          { x: 3, y: 3 },
          { x: 4, y: 0 },
          { x: 4, y: 4 },
        ],
        goals: [
          { goalId: 'goal-player', position: { x: 5, y: 0 }, kind: 'player', requiredColor: null, required: true },
          { goalId: 'goal-cargo', position: { x: 5, y: 4 }, kind: 'colored', requiredColor: c1, required: true },
        ],
        specialTiles: [
          createIceTile('ice-1', { x: 1, y: 2 }),
          createOneWayTile('ow-1', { x: 4, y: 2 }, 'RIGHT'),
        ],
      },
      {
        spaceId: 'shared',
        width: 5,
        height: 3,
        themeColor: subThemeA,
        walls: buildPerimeterWalls(5, 3, ['LEFT', 'RIGHT']),
        goals: [],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } },
      {
        entityId: 'clone-a',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst-a',
        targetSpaceId: 'shared',
        color: c1,
      },
      {
        entityId: 'clone-b',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 3 },
        instanceId: 'inst-b',
        targetSpaceId: 'shared',
        color: c2,
        flipH: true,
      },
      {
        entityId: 'gem',
        kind: 'colored_box',
        spaceId: 'shared',
        position: { x: 1, y: 1 },
        color: c1,
        initialContainmentStack: ['inst-a'],
      },
    ],
  );
  return { skeleton, cargoEntityId: 'gem', cargoGoalKind: 'colored', cargoColor: c1 };
}

function buildParadoxSkeleton(
  rng: () => number,
  levelId: string,
  title: string,
  variant: number,
): SkeletonBundle {
  const rootTheme = pick(rng, THEME_PALETTE);
  const subTheme = pick(rng, THEME_PALETTE);
  const boxColor = pick(rng, BOX_COLORS);
  const dividingWall: GridPos[] = [
    { x: 3, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ];
  const rootWalls = buildPerimeterWalls(7, 5, ['LEFT', 'RIGHT', 'UP'], [], dividingWall);
  const subWalls = buildPerimeterWalls(5, 5, ['LEFT', 'RIGHT', 'UP', 'DOWN'], [], [{ x: 2, y: 1 }]);
  const useFlip = variant % 3 === 2 || rng() < 0.35;
  const portalKind: 'recursive_box' | 'infinity_box' =
    variant % 3 === 1 ? 'infinity_box' : 'recursive_box';

  const entities: EntityDefinition[] = [
    { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 4, y: 1 } },
    {
      entityId: 'rec-portal',
      kind: portalKind,
      spaceId: 'root',
      position: { x: 5, y: 2 },
      instanceId: 'inst-rec',
      targetSpaceId: 'root',
      color: portalKind === 'infinity_box' ? 'indigo' : boxColor,
      immovable: true,
      ...(useFlip ? { flipV: true } : {}),
    },
    {
      entityId: 'subc',
      kind: 'container_box',
      spaceId: 'root',
      position: { x: 2, y: 2 },
      instanceId: 'inst-sub',
      targetSpaceId: 'sub',
      color: 'teal',
    },
    {
      entityId: 'gem',
      kind: 'colored_box',
      spaceId: 'sub',
      position: { x: 2, y: 2 },
      color: boxColor,
      initialContainmentStack: ['inst-sub'],
    },
  ];

  if (variant % 3 === 2) {
    entities.push({
      entityId: 'eps-pocket',
      kind: 'epsilon_box',
      spaceId: 'root',
      position: { x: 1, y: 1 },
      instanceId: 'inst-eps',
      color: 'teal',
    });
  }

  const skeleton = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 7,
        height: 5,
        themeColor: rootTheme,
        walls: rootWalls,
        goals: [
          { goalId: 'goal-player', position: { x: 5, y: 3 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [
          createPressurePlateTile('plate-alpha', { x: 1, y: 3 }, 'alpha'),
          createGateTile('gate-alpha', { x: 4, y: 3 }, 'alpha'),
        ],
      },
      {
        spaceId: 'sub',
        width: 5,
        height: 5,
        themeColor: subTheme,
        walls: subWalls,
        goals: [],
        specialTiles: [],
      },
    ],
    entities,
  );
  return {
    skeleton,
    cargoEntityId: 'gem',
    cargoGoalKind: 'colored',
    cargoColor: boxColor,
    preferSample: (s) => (portalKind === 'infinity_box' ? s.usedVirtualSpace : s.portalTransitions >= 4),
  };
}

/**
 * Guaranteed-valid, anti-triviality-certified fallback puzzle for each tier
 * (never returns a puzzle shorter than the tier's minimum `parMoves`, portal count, or direction count).
 */
function buildGuaranteedFallback(
  difficulty: ProceduralDifficulty,
  levelId: string,
  title: string,
  themeColor: ColorId,
  boxColor: ColorId,
): LevelDefinition {
  switch (difficulty) {
    case 'intro':
      // Enter room via LEFT door, push cargo around pillar (2,1) to (3,2), exit to root (0,4) (verified parMoves = 14, 2 portals, 3 directions).
      return makeBaseLevel(
        levelId,
        title,
        'root',
        [
          {
            spaceId: 'root',
            width: 5,
            height: 5,
            themeColor,
            walls: [{ x: 4, y: 2 }],
            goals: [
              { goalId: 'goal-player', position: { x: 0, y: 4 }, kind: 'player', requiredColor: null, required: true },
            ],
            specialTiles: [],
          },
          {
            spaceId: 'room',
            width: 5,
            height: 5,
            themeColor: 'blue',
            walls: buildPerimeterWalls(5, 5, ['LEFT'], [], [{ x: 2, y: 1 }]),
            goals: [
              { goalId: 'goal-cargo', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
            ],
            specialTiles: [],
          },
        ],
        [
          { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } },
          {
            entityId: 'room-box',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 3, y: 2 },
            instanceId: 'inst-room',
            targetSpaceId: 'room',
            color: boxColor,
          },
          {
            entityId: 'cargo',
            kind: 'solid_box',
            spaceId: 'room',
            position: { x: 1, y: 2 },
            initialContainmentStack: ['inst-room'],
          },
        ],
      );

    case 'standard':
      // 6x5 root + 5x5 pocket with dual exit-only top gaps (1,0)/(3,0), swallow, push box to (3,2), exit to root (5,4) (verified parMoves = 13, 3 portals, 4 directions, swallow = true).
      return makeBaseLevel(
        levelId,
        title,
        'root',
        [
          {
            spaceId: 'root',
            width: 6,
            height: 5,
            themeColor,
            walls: [{ x: 4, y: 2 }, { x: 2, y: 0 }, { x: 2, y: 4 }],
            goals: [
              { goalId: 'goal-player', position: { x: 5, y: 4 }, kind: 'player', requiredColor: null, required: true },
            ],
            specialTiles: [],
          },
          {
            spaceId: 'pocket',
            width: 5,
            height: 5,
            themeColor: 'amber',
            walls: buildPerimeterWalls(5, 5, ['LEFT', 'RIGHT'], [{ x: 1, y: 0 }, { x: 3, y: 0 }]),
            goals: [
              { goalId: 'goal-cargo', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
            ],
            specialTiles: [],
          },
        ],
        [
          { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } },
          {
            entityId: 'eater',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            instanceId: 'inst-eater',
            targetSpaceId: 'pocket',
            color: boxColor,
          },
          { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 2 } },
        ],
      );

    case 'advanced':
      // Direct transfer A->B + colored box onto pressure plate + gate opens + ice + player goal (verified parMoves = 15, 5 portals, 3 directions).
      return makeBaseLevel(
        levelId,
        title,
        'root',
        [
          {
            spaceId: 'root',
            width: 9,
            height: 5,
            themeColor,
            walls: [
              { x: 4, y: 0 },
              { x: 4, y: 1 },
              { x: 4, y: 3 },
              { x: 4, y: 4 },
              { x: 5, y: 1 },
              { x: 5, y: 3 },
              { x: 6, y: 1 },
              { x: 6, y: 3 },
              { x: 7, y: 1 },
              { x: 7, y: 3 },
            ],
            goals: [
              { goalId: 'goal-player', position: { x: 8, y: 0 }, kind: 'player', requiredColor: null, required: true },
            ],
            specialTiles: [
              createGateTile('gate-alpha', { x: 4, y: 2 }, 'alpha'),
              createIceTile('ice-1', { x: 2, y: 3 }),
            ],
          },
          {
            spaceId: 'roomA',
            width: 3,
            height: 3,
            themeColor: 'blue',
            walls: buildPerimeterWalls(3, 3, ['LEFT', 'RIGHT']),
            goals: [],
            specialTiles: [],
          },
          {
            spaceId: 'roomB',
            width: 5,
            height: 3,
            themeColor: 'teal',
            walls: buildPerimeterWalls(5, 3, ['LEFT', 'UP', 'DOWN']),
            goals: [
              { goalId: 'goal-cargo', position: { x: 3, y: 1 }, kind: 'colored', requiredColor: boxColor, required: true },
            ],
            specialTiles: [createPressurePlateTile('plate-alpha', { x: 3, y: 1 }, 'alpha')],
          },
        ],
        [
          {
            entityId: 'boxA',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 1, y: 2 },
            instanceId: 'inst-a',
            targetSpaceId: 'roomA',
            color: boxColor,
          },
          {
            entityId: 'boxB',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            instanceId: 'inst-b',
            targetSpaceId: 'roomB',
            color: 'indigo',
            immovable: true,
          },
          {
            entityId: 'player',
            kind: 'player',
            spaceId: 'roomA',
            position: { x: 1, y: 1 },
            initialContainmentStack: ['inst-a'],
          },
          {
            entityId: 'gem',
            kind: 'colored_box',
            spaceId: 'roomA',
            position: { x: 2, y: 1 },
            color: boxColor,
            initialContainmentStack: ['inst-a'],
          },
        ],
      );

    case 'paradox':
      // Self-referential 7x5 recursive_box + inner container + plate/gate (verified optimal parMoves = 17, 5 portals, 4 directions).
      return makeBaseLevel(
        levelId,
        title,
        'root',
        [
          {
            spaceId: 'root',
            width: 7,
            height: 5,
            themeColor,
            walls: buildPerimeterWalls(7, 5, ['LEFT', 'RIGHT', 'UP'], [], [
              { x: 3, y: 1 },
              { x: 3, y: 2 },
              { x: 3, y: 3 },
            ]),
            goals: [
              { goalId: 'goal-cargo', position: { x: 4, y: 2 }, kind: 'colored', requiredColor: boxColor, required: true },
              { goalId: 'goal-player', position: { x: 2, y: 1 }, kind: 'player', requiredColor: null, required: true },
            ],
            specialTiles: [
              createPressurePlateTile('plate-alpha', { x: 1, y: 3 }, 'alpha'),
              createGateTile('gate-alpha', { x: 4, y: 3 }, 'alpha'),
            ],
          },
          {
            spaceId: 'sub',
            width: 5,
            height: 5,
            themeColor: 'teal',
            walls: buildPerimeterWalls(5, 5, ['LEFT', 'RIGHT', 'UP', 'DOWN'], [], [{ x: 2, y: 1 }]),
            goals: [],
            specialTiles: [],
          },
        ],
        [
          { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 4, y: 1 } },
          {
            entityId: 'rec-portal',
            kind: 'recursive_box',
            spaceId: 'root',
            position: { x: 5, y: 2 },
            instanceId: 'inst-rec',
            targetSpaceId: 'root',
            color: boxColor,
            immovable: true,
          },
          {
            entityId: 'subc',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            instanceId: 'inst-sub',
            targetSpaceId: 'sub',
            color: 'teal',
          },
          {
            entityId: 'gem',
            kind: 'colored_box',
            spaceId: 'sub',
            position: { x: 2, y: 2 },
            color: boxColor,
            initialContainmentStack: ['inst-sub'],
          },
        ],
      );
  }
}

/**
 * Generates a 100% deterministic, BFS-guided, anti-triviality-filtered,
 * `verifyReplay`-certified `v3.0.0` level from `(seed, difficulty)`.
 *
 * Guaranteed minimum difficulty bands:
 * - `intro`:    `parMoves >= 8`,  `portalTransitions >= 2`, `distinctDirections >= 3`
 * - `standard`: `parMoves >= 12`, `portalTransitions >= 2`, `distinctDirections >= 3`
 * - `advanced`: `parMoves >= 15`, `portalTransitions >= 2`, `distinctDirections >= 3`
 * - `paradox`:  `parMoves >= 14`, `portalTransitions >= 2`, `distinctDirections >= 3`
 */
export function generateProceduralLevel(
  options: GenerateProceduralLevelOptions,
): GeneratedProceduralLevel {
  const seed = options.seed;
  const difficulty = options.difficulty;
  const spec = DIFFICULTY_SPECS[difficulty];
  const seedMixer = xmur3(`${difficulty}::${seed}`);
  const numericSeed = seedMixer();
  const rng = mulberry32(numericSeed);
  const levelId = `proc-${difficulty}-${hex8(numericSeed)}`;
  const defaultTitle = `Procedural ${difficulty.charAt(0).toUpperCase()}${difficulty.slice(1)} #${hex8(numericSeed).slice(0, 4).toUpperCase()}`;
  const title = options.title?.trim() || defaultTitle;
  const sym = pickSymmetry(rng);

  const maxSkeletonAttempts = 6;
  for (let attempt = 0; attempt < maxSkeletonAttempts; attempt += 1) {
    let bundle: SkeletonBundle;
    const variant = (numericSeed + attempt) % 6;
    switch (difficulty) {
      case 'intro':
        bundle = buildIntroSkeleton(rng, levelId, title, variant);
        break;
      case 'standard':
        bundle = buildStandardSkeleton(rng, levelId, title, variant);
        break;
      case 'advanced':
        bundle = buildAdvancedSkeleton(rng, levelId, title, variant);
        break;
      case 'paradox':
        bundle = buildParadoxSkeleton(rng, levelId, title, variant);
        break;
    }

    const samples = exploreReachableStates(bundle.skeleton, {
      maxNodes: spec.exploreNodes,
      maxDepth: spec.maxPar,
      minDepth: spec.minPar,
      maxSamples: 180,
    });
    if (samples.length === 0) {
      continue;
    }

    // Prefer deeper samples that hit tier signature mechanics (e.g. swallow, swap, virtual space),
    // focusing on the deepest band so optimal BFS certification succeeds on the first 1-2 tries.
    const ordered = [...samples].sort((a, b) => {
      const aPref = bundle.preferSample?.(a) ? 1 : 0;
      const bPref = bundle.preferSample?.(b) ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
      if (a.depth !== b.depth) return b.depth - a.depth;
      return b.portalTransitions - a.portalTransitions;
    });

    const deepPoolSize = Math.min(ordered.length, Math.max(8, Math.floor(ordered.length * 0.4)));
    const startOffset = Math.floor(rng() * Math.max(1, deepPoolSize - 3));
    const candidates = [
      ...ordered.slice(startOffset, startOffset + 4),
      ...ordered.slice(0, 2),
    ];

    for (const sample of candidates) {
      const candidate = placeGoalsFromSample(
        bundle.skeleton,
        sample,
        bundle.cargoEntityId,
        bundle.cargoGoalKind,
        bundle.cargoColor,
      );
      if (candidate === null) {
        continue;
      }
      const certified = tryCertify(candidate, seed, difficulty, spec, sym);
      if (certified !== null) {
        return certified;
      }
    }
  }

  // Deterministic guaranteed fallback (varied by symmetry and palette).
  const fallback = buildGuaranteedFallback(
    difficulty,
    levelId,
    title,
    pick(rng, THEME_PALETTE),
    pick(rng, BOX_COLORS),
  );
  const certifiedFallback = tryCertify(fallback, seed, difficulty, spec, sym);
  if (certifiedFallback !== null) {
    return certifiedFallback;
  }

  throw new Error(
    `Procedural generator failed to certify fallback level for difficulty "${difficulty}" and seed "${seed}"`,
  );
}
