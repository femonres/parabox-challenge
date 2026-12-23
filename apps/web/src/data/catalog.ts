import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type EngineAction,
  type LevelDefinition,
} from '@parabox/shared';

export interface CatalogEntry {
  readonly id: string;
  readonly tagline: string;
  readonly mechanics: ReadonlyArray<string>;
  readonly level: LevelDefinition;
  readonly solutionInputs: ReadonlyArray<EngineAction>;
}

const move = (direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'): EngineAction => ({
  type: 'move',
  direction,
});

export const CURATED_LEVELS: ReadonlyArray<CatalogEntry> = [
  {
    id: 'intro-recursive-entry',
    tagline: 'Enter an anchored container, push the inner box onto its goal, and exit back out.',
    mechanics: ['GR-03 Recursive Entry', 'GR-04 Recursive Exit', 'GR-07 Combined Goals'],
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
          walls: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 0, y: 4 },
            { x: 4, y: 4 },
          ],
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
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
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
    id: 'chromatic-nest',
    tagline:
      'Push a red container onto its outer red goal first (push-before-enter priority), then enter to align the blue core.',
    mechanics: [
      'GR-01 Orthogonal Color',
      'GR-03 Push-Before-Enter',
      'GR-07 Nested & Optional Goals',
    ],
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
              kind: 'player',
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
          walls: [
            { x: 2, y: 0 },
            { x: 2, y: 4 },
          ],
          goals: [
            {
              goalId: 'goal-chamber-blue',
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
          entityId: 'red-vault',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-vault',
          targetSpaceId: 'chamber',
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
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
      'Two distinct container instances reference one shared logical space. Changes inside reflect instantly in both portals.',
    mechanics: ['GR-05 Shared Spaces', 'GR-04 LIFO Containment Stack'],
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
          walls: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 0, y: 4 },
            { x: 4, y: 4 },
          ],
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
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
          color: 'red',
        },
        {
          entityId: 'portal-beta',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'inst-beta',
          targetSpaceId: 'shared',
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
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
      'A recursive box contains its own space. Enter it to bypass an impassable wall, solve inside, and exit back out.',
    mechanics: ['GR-06 Self-Containment Paradox', 'GR-03/04 Depth 0 → 1 → 0'],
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
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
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
          walls: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 0, y: 4 },
            { x: 4, y: 4 },
          ],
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
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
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
      // 8 moves to reach container + 1 move to enter
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      move('RIGHT'),
      // Push top crate onto (3,1)
      move('UP'),
      move('RIGHT'),
      move('RIGHT'),
      // Move down & push bottom crate onto (3,3)
      move('LEFT'),
      move('DOWN'),
      move('DOWN'),
      move('RIGHT'),
      // Return to (0,2) and exit
      move('LEFT'),
      move('UP'),
      move('LEFT'),
      move('LEFT'),
      // Walk back to (0,2) in root (8 moves)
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
];

export function findCatalogLevel(levelId: string): CatalogEntry | undefined {
  return CURATED_LEVELS.find((entry) => entry.id === levelId || entry.level.levelId === levelId);
}
