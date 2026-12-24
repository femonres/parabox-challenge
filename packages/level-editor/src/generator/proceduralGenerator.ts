import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type ColorId,
  type Direction,
  type EngineAction,
  type EntityDefinition,
  type GridPos,
  type LevelDefinition,
  type ProceduralDifficulty,
  type ReplayPayload,
  type SpaceDefinition,
} from '@parabox/shared';
import {
  buildReplayFromInputs,
  getBorderCellsForSide,
  getCentralOpeningCell,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import { DEFAULT_LEVEL_TIME_LIMIT_MS } from '../document/templates.js';
import { solveLevelBfs } from './bfsSolver.js';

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

const THEME_PALETTE: readonly ColorId[] = ['slate', 'blue', 'teal', 'amber', 'indigo', 'emerald'];
const BOX_COLORS: readonly ColorId[] = ['red', 'blue', 'green', 'amber'];
const MIN_PAR_MOVES = 4;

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

function randInt(rng: () => number, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1));
}

function pick<T>(rng: () => number, items: ReadonlyArray<T>): T {
  return items[Math.floor(rng() * items.length)]!;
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
    specialTiles: s.specialTiles.map((t) => ({
      ...t,
      position: transformPos(t.position, s.width, s.height, sym),
    })),
  }));

  const entities: EntityDefinition[] = level.entities.map((e) => {
    const dims = dimsBySpace.get(e.spaceId)!;
    return {
      ...e,
      position: transformPos(e.position, dims.w, dims.h, sym),
    };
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

function pickSymmetry(rng: () => number): Symmetry {
  return {
    flipX: rng() < 0.5,
    flipY: rng() < 0.5,
    transpose: rng() < 0.5,
  };
}

function hex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

function hasWall(walls: ReadonlyArray<GridPos>, x: number, y: number): boolean {
  return walls.some((w) => w.x === x && w.y === y);
}

function isCellUsedByEntities(
  entities: ReadonlyArray<EntityDefinition>,
  spaceId: string,
  x: number,
  y: number,
): boolean {
  return entities.some((e) => e.spaceId === spaceId && e.position.x === x && e.position.y === y);
}

function buildIntroCandidate(
  rng: () => number,
  levelId: string,
  title: string,
  attempt: number,
): LevelDefinition {
  const rootTheme = pick(rng, THEME_PALETTE);
  const innerTheme = pick(rng, THEME_PALETTE);
  const sym = pickSymmetry(rng);

  if (attempt % 2 === 0) {
    // Variant A: root room (5x5) with anchored container + interior push + player goal.
    const boxTargetX = pick(rng, [2, 3]);
    const playerGoalPos: GridPos =
      boxTargetX === 3 ? pick(rng, [{ x: 2, y: 2 }, { x: 2, y: 1 }]) : { x: 1, y: 2 };
    const extraInnerWalls: GridPos[] = [];
    if (rng() < 0.7) {
      const candidates: GridPos[] = [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 1, y: 3 },
        { x: 3, y: 3 },
      ];
      const w = pick(rng, candidates);
      if (w.x !== playerGoalPos.x || w.y !== playerGoalPos.y) {
        extraInnerWalls.push(w);
      }
    }
    const rootWall = pick(rng, [{ x: 4, y: 2 }, { x: 3, y: 2 }]);
    const contX = rootWall.x - 1;
    const playerStart: GridPos =
      contX >= 2 ? { x: pick(rng, [0, 1]), y: pick(rng, [1, 2, 3]) } : { x: 0, y: pick(rng, [1, 2, 3]) };

    const raw = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: rootTheme,
          walls: [rootWall],
          goals: [],
          specialTiles: [],
        },
        {
          spaceId: 'room',
          width: 5,
          height: 5,
          themeColor: innerTheme,
          walls: buildPerimeterWalls(5, 5, ['LEFT'], [], extraInnerWalls),
          goals: [
            {
              goalId: 'goal-box',
              position: { x: boxTargetX, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
            {
              goalId: 'goal-player',
              position: playerGoalPos,
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      [
        { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
        {
          entityId: 'room-box',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: contX, y: 2 },
          instanceId: 'inst-room',
          targetSpaceId: 'room',
          color: null,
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
    return applySymmetry(raw, sym);
  }

  // Variant B: single 5x5 room with interior obstacle walls + box & player goals.
  const playerPos: GridPos = { x: 0, y: randInt(rng, 0, 4) };
  const boxPos: GridPos = { x: randInt(rng, 1, 2), y: randInt(rng, 1, 3) };
  const boxGoal: GridPos = { x: randInt(rng, 3, 4), y: randInt(rng, 1, 3) };
  const playerGoal: GridPos = { x: randInt(rng, 1, 3), y: randInt(rng, 0, 4) };
  const walls: GridPos[] = [];
  const wallCount = randInt(rng, 1, 3);
  for (let i = 0; i < wallCount; i += 1) {
    const wx = randInt(rng, 1, 3);
    const wy = randInt(rng, 0, 4);
    if (
      (wx === playerPos.x && wy === playerPos.y) ||
      (wx === boxPos.x && wy === boxPos.y) ||
      (wx === boxGoal.x && wy === boxGoal.y) ||
      (wx === playerGoal.x && wy === playerGoal.y) ||
      hasWall(walls, wx, wy)
    ) {
      continue;
    }
    walls.push({ x: wx, y: wy });
  }
  const raw = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: rootTheme,
        walls,
        goals: [
          { goalId: 'goal-box', position: boxGoal, kind: 'box', requiredColor: null, required: true },
          {
            goalId: 'goal-player',
            position: playerGoal,
            kind: 'player',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: playerPos },
      { entityId: 'cargo', kind: 'solid_box', spaceId: 'root', position: boxPos },
    ],
  );
  return applySymmetry(raw, sym);
}

function buildStandardCandidate(
  rng: () => number,
  levelId: string,
  title: string,
): LevelDefinition {
  // Always features a 5x5 container with dual lateral exit-only top gaps (1,0) & (3,0),
  // central wall (2,0), central LEFT/RIGHT doors, and an Eat/Swallow setup.
  const rootTheme = pick(rng, THEME_PALETTE);
  const pocketTheme = pick(rng, THEME_PALETTE);
  const boxColor = pick(rng, BOX_COLORS);
  const sym = pickSymmetry(rng);

  const playerStart: GridPos = pick(rng, [
    { x: 0, y: 2 },
    { x: 0, y: 1 },
    { x: 0, y: 3 },
  ]);
  const playerGoal: GridPos = pick(rng, [
    { x: 2, y: 0 },
    { x: 3, y: 1 },
    { x: 1, y: 0 },
    { x: 4, y: 1 },
    { x: 2, y: 1 },
  ]);
  const boxGoalX = pick(rng, [3, 4]);

  const rootWalls: GridPos[] = [{ x: 3, y: 2 }];
  const decoCandidates: GridPos[] = [
    { x: 0, y: 4 },
    { x: 4, y: 4 },
    { x: 4, y: 0 },
  ];
  const deco = pick(rng, decoCandidates);
  if (
    (deco.x !== playerStart.x || deco.y !== playerStart.y) &&
    (deco.x !== playerGoal.x || deco.y !== playerGoal.y)
  ) {
    rootWalls.push(deco);
  }

  const raw = makeBaseLevel(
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
          {
            goalId: 'goal-player',
            position: playerGoal,
            kind: 'player',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'pocket',
        width: 5,
        height: 5,
        themeColor: pocketTheme,
        walls: buildPerimeterWalls(
          5,
          5,
          ['LEFT', 'RIGHT'],
          [
            { x: 1, y: 0 }, // exit-only lateral gap 1 (center (2,0) stays walled)
            { x: 3, y: 0 }, // exit-only lateral gap 2
          ],
        ),
        goals: [
          {
            goalId: 'goal-box',
            position: { x: boxGoalX, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
      {
        entityId: 'eater',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 1, y: 2 },
        instanceId: 'inst-eater',
        targetSpaceId: 'pocket',
        color: boxColor,
      },
      { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  );
  return applySymmetry(raw, sym);
}

function buildAdvancedCandidate(
  rng: () => number,
  levelId: string,
  title: string,
  attempt: number,
): LevelDefinition {
  const rootTheme = pick(rng, THEME_PALETTE);
  const subThemeA = pick(rng, THEME_PALETTE);
  const subThemeB = pick(rng, THEME_PALETTE);
  const c1 = pick(rng, BOX_COLORS);
  const c2 = pick(
    rng,
    BOX_COLORS.filter((c) => c !== c1),
  );
  const sym = pickSymmetry(rng);

  if (attempt % 2 === 0) {
    // Sub-family A: Direct Box→Box transfer (exit A -> enter B) + Colored Box.
    const playerGoal: GridPos = pick(rng, [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 3 },
      { x: 0, y: 2 },
    ]);
    const useImmovable = rng() < 0.5;
    const raw = makeBaseLevel(
      levelId,
      title,
      'root',
      [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: rootTheme,
          walls: useImmovable ? [] : [{ x: 3, y: 2 }],
          goals: [
            {
              goalId: 'goal-player',
              position: playerGoal,
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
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
          goals: [
            {
              goalId: 'goal-colored',
              position: { x: pick(rng, [2, 3]), y: 1 },
              kind: 'colored',
              requiredColor: c1,
              required: true,
            },
          ],
          specialTiles: [],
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
          ...(useImmovable ? { immovable: true } : {}),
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
    return applySymmetry(raw, sym);
  }

  // Sub-family B: Shared space clones (2 instances -> 'shared') + Colored Box.
  const goalInRoot = rng() < 0.5;
  const playerGoal: GridPos = pick(rng, [
    { x: 1, y: 2 },
    { x: 1, y: 3 },
    { x: 0, y: 1 },
  ]);
  const raw = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: rootTheme,
        walls: [
          { x: 3, y: 1 },
          { x: 3, y: 3 },
        ],
        goals: [
          ...(goalInRoot
            ? [
                {
                  goalId: 'goal-colored',
                  position: { x: 4, y: 3 },
                  kind: 'colored' as const,
                  requiredColor: c1,
                  required: true,
                },
              ]
            : []),
          {
            goalId: 'goal-player',
            position: playerGoal,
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
        height: 3,
        themeColor: subThemeA,
        walls: buildPerimeterWalls(5, 3, ['LEFT', 'RIGHT']),
        goals: goalInRoot
          ? []
          : [
              {
                goalId: 'goal-colored',
                position: { x: pick(rng, [2, 3]), y: 1 },
                kind: 'colored',
                requiredColor: c1,
                required: true,
              },
            ],
        specialTiles: [],
      },
    ],
    [
      { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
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
  // If goalInRoot, drop box at (4,3) isn't reachable via wall (3,3); adjust target cell to (2,4) via extra space or keep shared interior!
  if (goalInRoot) {
    const fixedWalls = [{ x: 3, y: 1 }];
    const fixedSpaces = raw.spaces.map((s) =>
      s.spaceId === 'root'
        ? {
            ...s,
            walls: fixedWalls,
            goals: s.goals.map((g) =>
              g.goalId === 'goal-colored' ? { ...g, position: { x: 3, y: 3 } } : g,
            ),
          }
        : s,
    );
    return applySymmetry({ ...raw, spaces: fixedSpaces }, sym);
  }
  return applySymmetry(raw, sym);
}

function buildParadoxCandidate(
  rng: () => number,
  levelId: string,
  title: string,
): LevelDefinition {
  // 7x5 self-referential space split by a full vertical wall at x=3.
  // The ONLY way from the right chamber to the left chamber is entering the recursive_box!
  const rootTheme = pick(rng, THEME_PALETTE);
  const boxColor = pick(rng, BOX_COLORS);
  const sym = pickSymmetry(rng);
  const useImmovable = rng() < 0.5;

  const coloredGoal: GridPos = pick(rng, [
    { x: 2, y: 1 },
    { x: 2, y: 3 },
    { x: 2, y: 2 },
  ]);
  const playerGoalChoices: GridPos[] = [
    { x: 1, y: 1 },
    { x: 1, y: 3 },
    { x: 2, y: 2 },
    { x: 4, y: 1 },
    { x: 4, y: 3 },
    { x: 4, y: 2 },
  ].filter((p) => p.x !== coloredGoal.x || p.y !== coloredGoal.y);
  const playerGoal = pick(rng, playerGoalChoices);

  const dividingWall: GridPos[] = [
    { x: 3, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ];
  const openSides: Direction[] = useImmovable ? ['LEFT', 'RIGHT'] : ['LEFT'];
  const walls = buildPerimeterWalls(7, 5, openSides, [], dividingWall);

  const playerStart: GridPos = pick(rng, [
    { x: 4, y: 2 },
    { x: 4, y: 1 },
    { x: 4, y: 3 },
  ]);
  const recBoxPos: GridPos = { x: 5, y: 2 };
  const gemPos: GridPos = { x: 1, y: 2 };

  const entities: EntityDefinition[] = [
    { entityId: 'player', kind: 'player', spaceId: 'root', position: playerStart },
    {
      entityId: 'rec-portal',
      kind: 'recursive_box',
      spaceId: 'root',
      position: recBoxPos,
      instanceId: 'inst-rec',
      targetSpaceId: 'root',
      color: boxColor,
      ...(useImmovable ? { immovable: true } : {}),
    },
    { entityId: 'gem', kind: 'colored_box', spaceId: 'root', position: gemPos, color: boxColor },
  ];

  // Add up to 1 decorative interior wall that does not collide with key cells or goals.
  if (rng() < 0.6) {
    const deco = pick(rng, [
      { x: 5, y: 1 },
      { x: 5, y: 3 },
    ]);
    if (
      !isCellUsedByEntities(entities, 'root', deco.x, deco.y) &&
      (deco.x !== playerGoal.x || deco.y !== playerGoal.y) &&
      !hasWall(walls, deco.x, deco.y)
    ) {
      walls.push(deco);
    }
  }

  const raw = makeBaseLevel(
    levelId,
    title,
    'root',
    [
      {
        spaceId: 'root',
        width: 7,
        height: 5,
        themeColor: rootTheme,
        walls,
        goals: [
          {
            goalId: 'goal-colored',
            position: coloredGoal,
            kind: 'colored',
            requiredColor: boxColor,
            required: true,
          },
          {
            goalId: 'goal-player',
            position: playerGoal,
            kind: 'player',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [],
      },
    ],
    entities,
  );
  return applySymmetry(raw, sym);
}

function buildGuaranteedFallback(
  difficulty: ProceduralDifficulty,
  levelId: string,
  title: string,
  sym: Symmetry,
  themeColor: ColorId,
  boxColor: ColorId,
): LevelDefinition {
  switch (difficulty) {
    case 'intro':
      return applySymmetry(
        makeBaseLevel(
          levelId,
          title,
          'root',
          [
            {
              spaceId: 'root',
              width: 5,
              height: 5,
              themeColor,
              walls: [{ x: 2, y: 1 }, { x: 2, y: 2 }],
              goals: [
                { goalId: 'goal-box', position: { x: 3, y: 3 }, kind: 'box', requiredColor: null, required: true },
                { goalId: 'goal-player', position: { x: 1, y: 1 }, kind: 'player', requiredColor: null, required: true },
              ],
              specialTiles: [],
            },
          ],
          [
            { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 0, y: 3 } },
            { entityId: 'cargo', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 3 } },
          ],
        ),
        sym,
      );
    case 'standard':
      return applySymmetry(
        makeBaseLevel(
          levelId,
          title,
          'root',
          [
            {
              spaceId: 'root',
              width: 5,
              height: 5,
              themeColor,
              walls: [{ x: 3, y: 2 }],
              goals: [
                { goalId: 'goal-player', position: { x: 2, y: 0 }, kind: 'player', requiredColor: null, required: true },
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
                { goalId: 'goal-box', position: { x: 4, y: 2 }, kind: 'box', requiredColor: null, required: true },
              ],
              specialTiles: [],
            },
          ],
          [
            { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 0, y: 2 } },
            {
              entityId: 'eater',
              kind: 'container_box',
              spaceId: 'root',
              position: { x: 1, y: 2 },
              instanceId: 'inst-eater',
              targetSpaceId: 'pocket',
              color: boxColor,
            },
            { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
          ],
        ),
        sym,
      );
    case 'advanced':
      return applySymmetry(
        makeBaseLevel(
          levelId,
          title,
          'root',
          [
            {
              spaceId: 'root',
              width: 5,
              height: 5,
              themeColor,
              walls: [{ x: 3, y: 2 }],
              goals: [
                { goalId: 'goal-player', position: { x: 2, y: 1 }, kind: 'player', requiredColor: null, required: true },
              ],
              specialTiles: [],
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
                { goalId: 'goal-colored', position: { x: 2, y: 1 }, kind: 'colored', requiredColor: boxColor, required: true },
              ],
              specialTiles: [],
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
        ),
        sym,
      );
    case 'paradox':
      return applySymmetry(
        makeBaseLevel(
          levelId,
          title,
          'root',
          [
            {
              spaceId: 'root',
              width: 7,
              height: 5,
              themeColor,
              walls: buildPerimeterWalls(7, 5, ['LEFT'], [], [{ x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }]),
              goals: [
                { goalId: 'goal-colored', position: { x: 2, y: 1 }, kind: 'colored', requiredColor: boxColor, required: true },
                { goalId: 'goal-player', position: { x: 2, y: 2 }, kind: 'player', requiredColor: null, required: true },
              ],
              specialTiles: [],
            },
          ],
          [
            { entityId: 'player', kind: 'player', spaceId: 'root', position: { x: 4, y: 2 } },
            {
              entityId: 'rec-portal',
              kind: 'recursive_box',
              spaceId: 'root',
              position: { x: 5, y: 2 },
              instanceId: 'inst-rec',
              targetSpaceId: 'root',
              color: boxColor,
            },
            { entityId: 'gem', kind: 'colored_box', spaceId: 'root', position: { x: 1, y: 2 }, color: boxColor },
          ],
        ),
        sym,
      );
  }
}

function tryCertify(
  level: LevelDefinition,
  seed: string,
  difficulty: ProceduralDifficulty,
): GeneratedProceduralLevel | null {
  const validation = validateLevel(level);
  if (!validation.valid) {
    return null;
  }
  if (validation.warnings.some((w) => w.code === 'ALREADY_SOLVED_AT_START')) {
    return null;
  }

  const solve = solveLevelBfs(level, {
    maxNodes: 8_000,
    maxDepth: 48,
    mode: 'competitive',
    maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  });
  if (!solve.solved || solve.parMoves < MIN_PAR_MOVES) {
    return null;
  }

  const verificationReplay = buildReplayFromInputs(
    level,
    { mode: 'competitive', maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT },
    solve.inputs,
  );
  const verified = verifyReplay(level, verificationReplay, {
    expectedModeConfig: { mode: 'competitive', maxUndoCount: DEFAULT_COMPETITIVE_MAX_UNDO_COUNT },
  });
  if (!verified.valid || !verified.solved) {
    return null;
  }

  return {
    seed,
    difficulty,
    level,
    parMoves: solve.parMoves,
    solutionInputs: solve.inputs,
    verificationReplay,
  };
}

/**
 * Generates a 100% deterministic, BFS-solved, `verifyReplay`-certified `v2.0.0` level
 * from `(seed, difficulty)`. Guaranteed to succeed for any string seed.
 */
export function generateProceduralLevel(
  options: GenerateProceduralLevelOptions,
): GeneratedProceduralLevel {
  const seed = options.seed;
  const difficulty = options.difficulty;
  const seedMixer = xmur3(`${difficulty}::${seed}`);
  const numericSeed = seedMixer();
  const rng = mulberry32(numericSeed);
  const levelId = `proc-${difficulty}-${hex8(numericSeed)}`;
  const defaultTitle = `Procedural ${difficulty.charAt(0).toUpperCase()}${difficulty.slice(1)} #${hex8(numericSeed).slice(0, 4).toUpperCase()}`;
  const title = options.title?.trim() || defaultTitle;

  const maxAttempts = 24;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let candidate: LevelDefinition;
    switch (difficulty) {
      case 'intro':
        candidate = buildIntroCandidate(rng, levelId, title, attempt);
        break;
      case 'standard':
        candidate = buildStandardCandidate(rng, levelId, title);
        break;
      case 'advanced':
        candidate = buildAdvancedCandidate(rng, levelId, title, attempt);
        break;
      case 'paradox':
        candidate = buildParadoxCandidate(rng, levelId, title);
        break;
    }

    const certified = tryCertify(candidate, seed, difficulty);
    if (certified !== null) {
      return certified;
    }
  }

  // Deterministic guaranteed fallback (still varied by seed symmetry and palette).
  const fallback = buildGuaranteedFallback(
    difficulty,
    levelId,
    title,
    pickSymmetry(rng),
    pick(rng, THEME_PALETTE),
    pick(rng, BOX_COLORS),
  );
  const certifiedFallback = tryCertify(fallback, seed, difficulty);
  if (certifiedFallback !== null) {
    return certifiedFallback;
  }

  throw new Error(
    `Procedural generator failed to certify fallback level for difficulty "${difficulty}" and seed "${seed}"`,
  );
}
