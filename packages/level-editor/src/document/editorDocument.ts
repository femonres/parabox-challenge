import {
  ColorIdSchema,
  EntityDefinitionSchema,
  GoalDefinitionSchema,
  InstanceIdSchema,
  LevelCategorySchema,
  LevelDefinitionSchema,
  PartialEngineLimitsSchema,
  SolvabilityStatusSchema,
  SpecialTileDefinitionSchema,
  type EntityDefinition,
  type GridPos,
  type LevelDefinition,
  type SpaceDefinition,
  type SpaceId,
} from '@parabox/shared';
import {
  isContainerKind,
  isInsideBounds,
  isStaticTargetContainerKind,
  normalizeLimits,
} from '@parabox/game-engine';
import {
  cloneEntity,
  cloneGoal,
  cloneLevel,
  cloneLimits,
  clonePos,
  cloneSpecialTile,
} from './clone.js';
import { createBlankLevel } from './templates.js';
import type {
  EditorCommand,
  EditorCommandResult,
  EditorDocument,
  EditorDocumentOptions,
  EditorHistorySnapshot,
} from './types.js';

export const DEFAULT_MAX_HISTORY = 200 as const;

const MAX_ID_LENGTH = 128;

function isValidId(id: string): boolean {
  return id.trim().length > 0 && id.length <= MAX_ID_LENGTH;
}

function isIntegerPos(pos: GridPos): boolean {
  return Number.isInteger(pos.x) && Number.isInteger(pos.y);
}

function isSamePos(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y;
}

type ContainerEntityDefinition = Extract<
  EntityDefinition,
  { kind: 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box' }
>;

type StaticTargetContainerEntityDefinition = Extract<
  EntityDefinition,
  { kind: 'container_box' | 'recursive_box' | 'infinity_box' }
>;

function isContainerEntity(entity: EntityDefinition): entity is ContainerEntityDefinition {
  return isContainerKind(entity.kind);
}

function isStaticTargetContainerEntity(
  entity: EntityDefinition,
): entity is StaticTargetContainerEntityDefinition {
  return isStaticTargetContainerKind(entity.kind);
}

function findSpaceIndex(level: LevelDefinition, spaceId: SpaceId): number {
  return level.spaces.findIndex((s) => s.spaceId === spaceId);
}

function fail(document: EditorDocument, error: string): EditorCommandResult {
  return { ok: false, document, error };
}

function commit(
  doc: EditorDocument,
  nextLevel: LevelDefinition,
  nextSelectedSpaceId: SpaceId = doc.selectedSpaceId,
): EditorCommandResult {
  const snapshot: EditorHistorySnapshot = {
    level: doc.level,
    selectedSpaceId: doc.selectedSpaceId,
  };
  let nextPast: ReadonlyArray<EditorHistorySnapshot>;
  if (doc.maxHistory <= 0) {
    nextPast = [];
  } else if (doc.past.length >= doc.maxHistory) {
    nextPast = [...doc.past.slice(doc.past.length - doc.maxHistory + 1), snapshot];
  } else {
    nextPast = [...doc.past, snapshot];
  }

  return {
    ok: true,
    document: {
      level: nextLevel,
      selectedSpaceId: nextSelectedSpaceId,
      past: nextPast,
      future: [],
      maxHistory: doc.maxHistory,
      dirty: true,
    },
  };
}

function replaceSpaceAt(
  level: LevelDefinition,
  spaceIndex: number,
  nextSpace: SpaceDefinition,
): LevelDefinition {
  const nextSpaces = [...level.spaces];
  nextSpaces[spaceIndex] = nextSpace;
  return {
    ...level,
    spaces: nextSpaces,
  };
}

function findNearestFreeCell(
  width: number,
  height: number,
  preferred: GridPos,
  walls: ReadonlyArray<GridPos>,
  occupied: ReadonlyArray<GridPos>,
): GridPos | null {
  const blocked = new Set<string>();
  for (const w of walls) {
    blocked.add(`${w.x}:${w.y}`);
  }
  for (const o of occupied) {
    blocked.add(`${o.x}:${o.y}`);
  }

  if (!blocked.has(`${preferred.x}:${preferred.y}`)) {
    return preferred;
  }

  let best: GridPos | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (blocked.has(`${x}:${y}`)) continue;
      const dist = Math.abs(x - preferred.x) + Math.abs(y - preferred.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = { x, y };
      }
    }
  }
  return best;
}

/**
 * Creates a fresh immutable `EditorDocument` with detached level copy and empty history.
 */
export function createEditorDocument(
  level?: LevelDefinition,
  options?: EditorDocumentOptions,
): EditorDocument {
  const cloned = cloneLevel(level ?? createBlankLevel());
  const hasRequestedSelection =
    options?.selectedSpaceId !== undefined &&
    cloned.spaces.some((s) => s.spaceId === options.selectedSpaceId);
  const selectedSpaceId = hasRequestedSelection ? options.selectedSpaceId! : cloned.rootSpaceId;
  const maxHistory =
    options?.maxHistory !== undefined &&
    Number.isInteger(options.maxHistory) &&
    options.maxHistory >= 0
      ? options.maxHistory
      : DEFAULT_MAX_HISTORY;

  return {
    level: cloned,
    selectedSpaceId,
    past: [],
    future: [],
    maxHistory,
    dirty: false,
  };
}

export function canUndoEditor(document: EditorDocument): boolean {
  return document.past.length > 0;
}

export function canRedoEditor(document: EditorDocument): boolean {
  return document.future.length > 0;
}

/**
 * Steps one snapshot backward in editor history without mutating `document`.
 * Note: `dirty` stays true because `maxHistory` may have evicted the original saved baseline;
 * call `markEditorClean(doc)` explicitly after saving.
 */
export function undoEditor(document: EditorDocument): EditorDocument {
  if (document.past.length === 0) {
    return document;
  }
  const previous = document.past[document.past.length - 1]!;
  const currentSnapshot: EditorHistorySnapshot = {
    level: document.level,
    selectedSpaceId: document.selectedSpaceId,
  };
  return {
    level: previous.level,
    selectedSpaceId: previous.selectedSpaceId,
    past: document.past.slice(0, -1),
    future: [...document.future, currentSnapshot],
    maxHistory: document.maxHistory,
    dirty: true,
  };
}

/**
 * Steps one snapshot forward in editor history without mutating `document`.
 */
export function redoEditor(document: EditorDocument): EditorDocument {
  if (document.future.length === 0) {
    return document;
  }
  const next = document.future[document.future.length - 1]!;
  const currentSnapshot: EditorHistorySnapshot = {
    level: document.level,
    selectedSpaceId: document.selectedSpaceId,
  };
  return {
    level: next.level,
    selectedSpaceId: next.selectedSpaceId,
    past: [...document.past, currentSnapshot],
    future: document.future.slice(0, -1),
    maxHistory: document.maxHistory,
    dirty: true,
  };
}

/**
 * Returns a copy of `document` marked as saved (`dirty: false`), preserving history.
 */
export function markEditorClean(document: EditorDocument): EditorDocument {
  if (!document.dirty) {
    return document;
  }
  return {
    ...document,
    dirty: false,
  };
}

/**
 * Purely applies an atomic `EditorCommand` to `document`.
 *
 * Key deterministic policies:
 * - `select_space`: updates view selection only (does not touch history or `dirty`).
 * - `resize_space`: clips out-of-bounds walls, goals, specialTiles, and non-player entities;
 *   relocates the sole player to the nearest free cell inside the new bounds (rejects only if none exists).
 * - `remove_space`: forbids removing `rootSpaceId` or the space containing the sole player;
 *   removes non-player entities located inside the removed space, and deliberately preserves
 *   `targetSpaceId` / `initialContainmentStack` references on remaining entities so `validateLevel`
 *   deterministically reports dangling references (Rule 2).
 * - `set_wall(present: true)`: rejects placement on the sole player; removes overlapping non-player
 *   entities, goals, and specialTiles in that cell.
 * - `upsert_entity`: removes an existing wall on the target cell, rejects non-self entity overlap
 *   and duplicate `instanceId`, and moves the existing player when `kind === 'player'` so only one
 *   player ever exists.
 * - `update_container_props`: updates `kind`, `targetSpaceId`, `color`, and `immovable` (v2.0.0:
 *   openings are defined by non-wall perimeter cells of `targetSpaceId`).
 * - `set_space_theme_color`: sets visual-only `themeColor` (excluded from `stateHash`, GR-12).
 */
export function applyEditorCommand(
  document: EditorDocument,
  command: EditorCommand,
): EditorCommandResult {
  const { level } = document;
  const limits = normalizeLimits(level.limits);

  switch (command.type) {
    case 'update_metadata': {
      let nextTitle = level.title;
      if (command.title !== undefined) {
        if (command.title.trim().length === 0 || command.title.length > 120) {
          return fail(document, 'Title must be between 1 and 120 non-whitespace characters');
        }
        nextTitle = command.title;
      }

      let nextCategory = level.category;
      if (command.category !== undefined) {
        const parsed = LevelCategorySchema.safeParse(command.category);
        if (!parsed.success) {
          return fail(document, 'Invalid level category');
        }
        nextCategory = parsed.data;
      }

      let nextSolvability = level.solvabilityStatus;
      if (command.solvabilityStatus !== undefined) {
        const parsed = SolvabilityStatusSchema.safeParse(command.solvabilityStatus);
        if (!parsed.success) {
          return fail(document, 'Invalid solvabilityStatus');
        }
        nextSolvability = parsed.data;
      }

      let nextTimeLimit = level.defaultTimeLimitMs;
      if (command.defaultTimeLimitMs !== undefined) {
        if (!Number.isInteger(command.defaultTimeLimitMs) || command.defaultTimeLimitMs <= 0) {
          return fail(document, 'defaultTimeLimitMs must be a positive integer');
        }
        nextTimeLimit = command.defaultTimeLimitMs;
      }

      let nextLimits = level.limits;
      if (command.limits !== undefined) {
        const parsed = PartialEngineLimitsSchema.safeParse(command.limits);
        if (!parsed.success) {
          return fail(document, 'Invalid limits override');
        }
        nextLimits = cloneLimits({
          ...level.limits,
          ...parsed.data,
        });
      }

      const nextLevel: LevelDefinition = {
        ...level,
        title: nextTitle,
        category: nextCategory,
        solvabilityStatus: nextSolvability,
        defaultTimeLimitMs: nextTimeLimit,
        ...(nextLimits !== undefined ? { limits: nextLimits } : {}),
      };

      return commit(document, nextLevel);
    }

    case 'select_space': {
      if (findSpaceIndex(level, command.spaceId) === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      if (document.selectedSpaceId === command.spaceId) {
        return { ok: true, document };
      }
      return {
        ok: true,
        document: {
          ...document,
          selectedSpaceId: command.spaceId,
        },
      };
    }

    case 'add_space': {
      if (!isValidId(command.spaceId)) {
        return fail(document, 'spaceId must be a non-empty string of at most 128 characters');
      }
      if (findSpaceIndex(level, command.spaceId) !== -1) {
        return fail(document, `Duplicate spaceId "${command.spaceId}"`);
      }
      if (level.spaces.length >= limits.maxSpaces) {
        return fail(document, `Cannot exceed maxSpaces limit (${limits.maxSpaces})`);
      }
      if (
        !Number.isInteger(command.width) ||
        !Number.isInteger(command.height) ||
        command.width < 1 ||
        command.height < 1 ||
        command.width > limits.maxGridWidth ||
        command.height > limits.maxGridHeight
      ) {
        return fail(
          document,
          `Space dimensions must be integers within 1..${limits.maxGridWidth} x 1..${limits.maxGridHeight}`,
        );
      }

      const newSpace: SpaceDefinition = {
        spaceId: command.spaceId,
        width: command.width,
        height: command.height,
        walls: [],
        goals: [],
        specialTiles: [],
      };

      const nextLevel: LevelDefinition = {
        ...level,
        spaces: [...level.spaces, newSpace],
      };

      return commit(document, nextLevel, command.spaceId);
    }

    case 'resize_space': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      if (
        !Number.isInteger(command.width) ||
        !Number.isInteger(command.height) ||
        command.width < 1 ||
        command.height < 1 ||
        command.width > limits.maxGridWidth ||
        command.height > limits.maxGridHeight
      ) {
        return fail(
          document,
          `Space dimensions must be integers within 1..${limits.maxGridWidth} x 1..${limits.maxGridHeight}`,
        );
      }

      const space = level.spaces[spaceIndex]!;
      const nextWalls = space.walls.filter((w) =>
        isInsideBounds(command.width, command.height, w.x, w.y),
      );
      const nextGoals = space.goals.filter((g) =>
        isInsideBounds(command.width, command.height, g.position.x, g.position.y),
      );
      const nextSpecialTiles = space.specialTiles.filter((t) =>
        isInsideBounds(command.width, command.height, t.position.x, t.position.y),
      );

      const retainedOtherPositions: GridPos[] = [];
      let playerEntity: EntityDefinition | undefined;
      const nextEntities: EntityDefinition[] = [];

      for (const entity of level.entities) {
        if (entity.spaceId !== command.spaceId) {
          nextEntities.push(entity);
          continue;
        }
        if (entity.kind === 'player') {
          playerEntity = entity;
          continue;
        }
        if (isInsideBounds(command.width, command.height, entity.position.x, entity.position.y)) {
          nextEntities.push(entity);
          retainedOtherPositions.push(entity.position);
        }
      }

      if (playerEntity !== undefined) {
        if (
          isInsideBounds(
            command.width,
            command.height,
            playerEntity.position.x,
            playerEntity.position.y,
          )
        ) {
          nextEntities.push(playerEntity);
        } else {
          const preferred: GridPos = {
            x: Math.min(playerEntity.position.x, command.width - 1),
            y: Math.min(playerEntity.position.y, command.height - 1),
          };
          const relocated = findNearestFreeCell(
            command.width,
            command.height,
            preferred,
            nextWalls,
            retainedOtherPositions,
          );
          if (relocated === null) {
            return fail(
              document,
              `Cannot resize space "${command.spaceId}": no valid cell remains for player`,
            );
          }
          nextEntities.push({
            ...playerEntity,
            position: relocated,
          });
        }
      }

      const nextSpace: SpaceDefinition = {
        ...space,
        width: command.width,
        height: command.height,
        walls: nextWalls,
        goals: nextGoals,
        specialTiles: nextSpecialTiles,
      };

      const nextLevel: LevelDefinition = {
        ...replaceSpaceAt(level, spaceIndex, nextSpace),
        entities: nextEntities,
      };

      return commit(document, nextLevel);
    }

    case 'remove_space': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      if (command.spaceId === level.rootSpaceId) {
        return fail(document, `Cannot remove rootSpaceId "${level.rootSpaceId}"`);
      }
      const hasPlayer = level.entities.some(
        (e) => e.kind === 'player' && e.spaceId === command.spaceId,
      );
      if (hasPlayer) {
        return fail(
          document,
          `Cannot remove space "${command.spaceId}" because it contains the player entity`,
        );
      }

      const nextSpaces = level.spaces.filter((s) => s.spaceId !== command.spaceId);
      const nextEntities = level.entities.filter((e) => e.spaceId !== command.spaceId);
      const nextSelectedSpaceId =
        document.selectedSpaceId === command.spaceId
          ? level.rootSpaceId
          : document.selectedSpaceId;

      return commit(
        document,
        {
          ...level,
          spaces: nextSpaces,
          entities: nextEntities,
        },
        nextSelectedSpaceId,
      );
    }

    case 'set_wall': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      const space = level.spaces[spaceIndex]!;
      if (
        !isIntegerPos(command.position) ||
        !isInsideBounds(space.width, space.height, command.position.x, command.position.y)
      ) {
        return fail(document, `Position (${command.position.x}, ${command.position.y}) out of bounds`);
      }

      const hasWall = space.walls.some((w) => isSamePos(w, command.position));

      if (command.present) {
        const playerAtPos = level.entities.some(
          (e) =>
            e.kind === 'player' &&
            e.spaceId === command.spaceId &&
            isSamePos(e.position, command.position),
        );
        if (playerAtPos) {
          return fail(
            document,
            `Cannot place wall on player at (${command.position.x}, ${command.position.y})`,
          );
        }

        const nextEntities = level.entities.filter(
          (e) => !(e.spaceId === command.spaceId && isSamePos(e.position, command.position)),
        );
        const nextGoals = space.goals.filter((g) => !isSamePos(g.position, command.position));
        const nextSpecialTiles = space.specialTiles.filter(
          (t) => !isSamePos(t.position, command.position),
        );

        if (
          hasWall &&
          nextEntities.length === level.entities.length &&
          nextGoals.length === space.goals.length &&
          nextSpecialTiles.length === space.specialTiles.length
        ) {
          return { ok: true, document };
        }

        const nextWalls = hasWall ? space.walls : [...space.walls, clonePos(command.position)];
        const nextSpace: SpaceDefinition = {
          ...space,
          walls: nextWalls,
          goals: nextGoals,
          specialTiles: nextSpecialTiles,
        };

        return commit(document, {
          ...replaceSpaceAt(level, spaceIndex, nextSpace),
          entities: nextEntities,
        });
      }

      if (!hasWall) {
        return { ok: true, document };
      }

      const nextSpace: SpaceDefinition = {
        ...space,
        walls: space.walls.filter((w) => !isSamePos(w, command.position)),
      };
      return commit(document, replaceSpaceAt(level, spaceIndex, nextSpace));
    }

    case 'upsert_goal': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      const parsed = GoalDefinitionSchema.safeParse(command.goal);
      if (!parsed.success) {
        return fail(document, `Invalid goal definition: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
      }
      const goal = cloneGoal(parsed.data);
      const space = level.spaces[spaceIndex]!;
      if (!isInsideBounds(space.width, space.height, goal.position.x, goal.position.y)) {
        return fail(
          document,
          `Goal "${goal.goalId}" position (${goal.position.x}, ${goal.position.y}) out of bounds`,
        );
      }
      if (space.walls.some((w) => isSamePos(w, goal.position))) {
        return fail(
          document,
          `Cannot place goal "${goal.goalId}" on a wall at (${goal.position.x}, ${goal.position.y})`,
        );
      }

      const duplicateElsewhere = level.spaces.some(
        (s) => s.spaceId !== command.spaceId && s.goals.some((g) => g.goalId === goal.goalId),
      );
      if (duplicateElsewhere) {
        return fail(document, `goalId "${goal.goalId}" already exists in another space`);
      }

      const existingIdx = space.goals.findIndex((g) => g.goalId === goal.goalId);
      const nextGoals = [...space.goals];
      if (existingIdx !== -1) {
        nextGoals[existingIdx] = goal;
      } else {
        nextGoals.push(goal);
      }

      return commit(document, replaceSpaceAt(level, spaceIndex, { ...space, goals: nextGoals }));
    }

    case 'remove_goal': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      const space = level.spaces[spaceIndex]!;
      const nextGoals = space.goals.filter((g) => g.goalId !== command.goalId);
      if (nextGoals.length === space.goals.length) {
        return fail(document, `Unknown goalId "${command.goalId}" in space "${command.spaceId}"`);
      }
      return commit(document, replaceSpaceAt(level, spaceIndex, { ...space, goals: nextGoals }));
    }

    case 'upsert_special_tile': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      const parsed = SpecialTileDefinitionSchema.safeParse(command.tile);
      if (!parsed.success) {
        return fail(
          document,
          `Invalid special tile definition: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
        );
      }
      const tile = cloneSpecialTile(parsed.data);
      const space = level.spaces[spaceIndex]!;
      if (!isInsideBounds(space.width, space.height, tile.position.x, tile.position.y)) {
        return fail(
          document,
          `Special tile "${tile.tileId}" position (${tile.position.x}, ${tile.position.y}) out of bounds`,
        );
      }

      const duplicateElsewhere = level.spaces.some(
        (s) =>
          s.spaceId !== command.spaceId && s.specialTiles.some((t) => t.tileId === tile.tileId),
      );
      if (duplicateElsewhere) {
        return fail(document, `tileId "${tile.tileId}" already exists in another space`);
      }

      const existingIdx = space.specialTiles.findIndex((t) => t.tileId === tile.tileId);
      const nextTiles = [...space.specialTiles];
      if (existingIdx !== -1) {
        nextTiles[existingIdx] = tile;
      } else {
        nextTiles.push(tile);
      }

      return commit(
        document,
        replaceSpaceAt(level, spaceIndex, { ...space, specialTiles: nextTiles }),
      );
    }

    case 'remove_special_tile': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      const space = level.spaces[spaceIndex]!;
      const nextTiles = space.specialTiles.filter((t) => t.tileId !== command.tileId);
      if (nextTiles.length === space.specialTiles.length) {
        return fail(document, `Unknown tileId "${command.tileId}" in space "${command.spaceId}"`);
      }
      return commit(
        document,
        replaceSpaceAt(level, spaceIndex, { ...space, specialTiles: nextTiles }),
      );
    }

    case 'upsert_entity': {
      const parsed = EntityDefinitionSchema.safeParse(command.entity);
      if (!parsed.success) {
        return fail(
          document,
          `Invalid entity definition: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
        );
      }
      const entity = cloneEntity(parsed.data);
      const spaceIndex = findSpaceIndex(level, entity.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${entity.spaceId}"`);
      }
      const space = level.spaces[spaceIndex]!;
      if (!isInsideBounds(space.width, space.height, entity.position.x, entity.position.y)) {
        return fail(
          document,
          `Entity "${entity.entityId}" position (${entity.position.x}, ${entity.position.y}) out of bounds`,
        );
      }

      const existingPlayerIdx = level.entities.findIndex((e) => e.kind === 'player');
      const existingByIdIdx = level.entities.findIndex((e) => e.entityId === entity.entityId);

      // Determine which entity index (if any) will be updated in place.
      let targetIdx = existingByIdIdx;
      let normalizedEntity = entity;

      if (entity.kind === 'player') {
        if (existingPlayerIdx !== -1) {
          if (existingByIdIdx !== -1 && existingByIdIdx !== existingPlayerIdx) {
            return fail(document, `entityId "${entity.entityId}" is already used by a non-player entity`);
          }
          // Keep the single player entity, moving it to the requested space/position.
          targetIdx = existingPlayerIdx;
          const prevPlayer = level.entities[existingPlayerIdx]!;
          normalizedEntity = {
            ...entity,
            entityId: prevPlayer.entityId,
          };
        }
      } else if (existingByIdIdx !== -1 && level.entities[existingByIdIdx]!.kind === 'player') {
        return fail(document, 'Cannot convert the sole player entity into a non-player entity');
      }

      // Check collision against other entities (excluding the one being updated/moved).
      const colliding = level.entities.find(
        (e, idx) =>
          idx !== targetIdx &&
          e.spaceId === normalizedEntity.spaceId &&
          isSamePos(e.position, normalizedEntity.position),
      );
      if (colliding !== undefined) {
        return fail(
          document,
          `Cell (${normalizedEntity.position.x}, ${normalizedEntity.position.y}) in space "${normalizedEntity.spaceId}" is occupied by "${colliding.entityId}"`,
        );
      }

      // Check duplicate instanceId for containers.
      if (isContainerEntity(normalizedEntity)) {
        const dupInstance = level.entities.find(
          (e, idx) =>
            idx !== targetIdx &&
            isContainerEntity(e) &&
            e.instanceId === normalizedEntity.instanceId,
        );
        if (dupInstance !== undefined) {
          return fail(
            document,
            `Duplicate instanceId "${normalizedEntity.instanceId}" (already used by "${dupInstance.entityId}")`,
          );
        }
      }

      // Check per-space entity count limit when adding/moving into this space.
      const prevEntity = targetIdx !== -1 ? level.entities[targetIdx]! : undefined;
      const addsToSpace = prevEntity === undefined || prevEntity.spaceId !== normalizedEntity.spaceId;
      if (addsToSpace) {
        const countInSpace = level.entities.filter(
          (e) => e.spaceId === normalizedEntity.spaceId,
        ).length;
        if (countInSpace >= limits.maxEntitiesPerSpace) {
          return fail(
            document,
            `Space "${normalizedEntity.spaceId}" exceeds maxEntitiesPerSpace (${limits.maxEntitiesPerSpace})`,
          );
        }
      }

      const nextEntities = [...level.entities];
      if (targetIdx !== -1) {
        nextEntities[targetIdx] = normalizedEntity;
      } else {
        nextEntities.push(normalizedEntity);
      }

      // Clear wall at target cell if one was present.
      const nextWalls = space.walls.filter((w) => !isSamePos(w, normalizedEntity.position));
      const nextLevelBase =
        nextWalls.length !== space.walls.length
          ? replaceSpaceAt(level, spaceIndex, { ...space, walls: nextWalls })
          : level;

      return commit(document, {
        ...nextLevelBase,
        entities: nextEntities,
      });
    }

    case 'remove_entity': {
      const idx = level.entities.findIndex((e) => e.entityId === command.entityId);
      if (idx === -1) {
        return fail(document, `Unknown entityId "${command.entityId}"`);
      }
      if (level.entities[idx]!.kind === 'player') {
        return fail(document, 'Cannot remove the sole player entity');
      }
      const nextEntities = level.entities.filter((_, i) => i !== idx);
      return commit(document, {
        ...level,
        entities: nextEntities,
      });
    }

    case 'update_container_props': {
      const idx = level.entities.findIndex((e) => e.entityId === command.entityId);
      if (idx === -1) {
        return fail(document, `Unknown entityId "${command.entityId}"`);
      }
      const existing = level.entities[idx]!;
      if (!isContainerEntity(existing)) {
        return fail(
          document,
          `Entity "${command.entityId}" is not a container, recursive, infinity, or epsilon box`,
        );
      }

      const nextKind = command.kind ?? existing.kind;
      if (
        nextKind !== 'container_box' &&
        nextKind !== 'recursive_box' &&
        nextKind !== 'infinity_box' &&
        nextKind !== 'epsilon_box'
      ) {
        return fail(
          document,
          'Container kind must be "container_box", "recursive_box", "infinity_box", or "epsilon_box"',
        );
      }

      let nextColor = existing.color;
      if (command.color !== undefined) {
        if (command.color !== null) {
          const parsed = ColorIdSchema.safeParse(command.color);
          if (!parsed.success) {
            return fail(document, 'Invalid color id');
          }
          nextColor = parsed.data;
        } else {
          nextColor = null;
        }
      }

      let nextImmovable = existing.immovable;
      if (command.immovable !== undefined) {
        if (typeof command.immovable !== 'boolean') {
          return fail(document, 'immovable must be a boolean');
        }
        nextImmovable = command.immovable;
      }

      let nextFlipH = existing.flipH;
      if (command.flipH !== undefined) {
        if (typeof command.flipH !== 'boolean') {
          return fail(document, 'flipH must be a boolean');
        }
        nextFlipH = command.flipH;
      }

      let nextFlipV = existing.flipV;
      if (command.flipV !== undefined) {
        if (typeof command.flipV !== 'boolean') {
          return fail(document, 'flipV must be a boolean');
        }
        nextFlipV = command.flipV;
      }

      const baseProps = {
        entityId: existing.entityId,
        spaceId: existing.spaceId,
        position: clonePos(existing.position),
        instanceId: existing.instanceId,
        color: nextColor,
        ...(nextImmovable !== undefined ? { immovable: nextImmovable } : {}),
        ...(nextFlipH !== undefined ? { flipH: nextFlipH } : {}),
        ...(nextFlipV !== undefined ? { flipV: nextFlipV } : {}),
        ...(existing.initialContainmentStack !== undefined
          ? { initialContainmentStack: [...existing.initialContainmentStack] }
          : {}),
      };

      let updated: EntityDefinition;
      if (nextKind === 'epsilon_box') {
        if (command.targetSpaceId !== undefined) {
          return fail(document, 'epsilon_box does not accept a static targetSpaceId');
        }
        updated = {
          ...baseProps,
          kind: 'epsilon_box',
        };
      } else {
        const existingTarget = isStaticTargetContainerEntity(existing)
          ? existing.targetSpaceId
          : undefined;
        const nextTargetSpaceId = command.targetSpaceId ?? existingTarget;
        if (nextTargetSpaceId === undefined) {
          return fail(
            document,
            `Converting "${command.entityId}" to "${nextKind}" requires a valid targetSpaceId`,
          );
        }
        if (findSpaceIndex(level, nextTargetSpaceId) === -1) {
          return fail(document, `Unknown targetSpaceId "${nextTargetSpaceId}"`);
        }
        updated = {
          ...baseProps,
          kind: nextKind,
          targetSpaceId: nextTargetSpaceId,
        };
      }

      const nextEntities = [...level.entities];
      nextEntities[idx] = updated;

      return commit(document, {
        ...level,
        entities: nextEntities,
      });
    }

    case 'set_space_theme_color': {
      const spaceIndex = findSpaceIndex(level, command.spaceId);
      if (spaceIndex === -1) {
        return fail(document, `Unknown spaceId "${command.spaceId}"`);
      }
      let nextThemeColor: string | null;
      if (command.themeColor === null) {
        nextThemeColor = null;
      } else {
        const parsed = ColorIdSchema.safeParse(command.themeColor);
        if (!parsed.success) {
          return fail(document, 'Invalid themeColor');
        }
        nextThemeColor = parsed.data;
      }
      const space = level.spaces[spaceIndex]!;
      if (space.themeColor === nextThemeColor) {
        return { ok: true, document };
      }
      const nextSpace: SpaceDefinition = {
        ...space,
        themeColor: nextThemeColor,
      };
      return commit(document, replaceSpaceAt(level, spaceIndex, nextSpace));
    }

    case 'set_entity_initial_stack': {
      const idx = level.entities.findIndex((e) => e.entityId === command.entityId);
      if (idx === -1) {
        return fail(document, `Unknown entityId "${command.entityId}"`);
      }
      const existing = level.entities[idx]!;
      let nextStack: string[] | undefined;

      if (command.initialContainmentStack !== undefined && command.initialContainmentStack.length > 0) {
        nextStack = [];
        for (const instId of command.initialContainmentStack) {
          const parsed = InstanceIdSchema.safeParse(instId);
          if (!parsed.success) {
            return fail(document, `Invalid instanceId "${instId}" in initialContainmentStack`);
          }
          nextStack.push(parsed.data);
        }
      }

      const cloned = cloneEntity(existing);
      const updated: EntityDefinition =
        nextStack !== undefined
          ? { ...cloned, initialContainmentStack: nextStack }
          : stripInitialStack(cloned);

      const nextEntities = [...level.entities];
      nextEntities[idx] = updated;

      return commit(document, {
        ...level,
        entities: nextEntities,
      });
    }

    case 'replace_level': {
      const parsed = LevelDefinitionSchema.safeParse(command.level);
      if (!parsed.success) {
        return fail(
          document,
          `Invalid level definition: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
        );
      }
      const nextLevel = cloneLevel(parsed.data);
      const nextSelectedSpaceId = nextLevel.spaces.some(
        (s) => s.spaceId === document.selectedSpaceId,
      )
        ? document.selectedSpaceId
        : nextLevel.rootSpaceId;

      return commit(document, nextLevel, nextSelectedSpaceId);
    }
  }
}

function stripInitialStack(entity: EntityDefinition): EntityDefinition {
  switch (entity.kind) {
    case 'player':
      return {
        entityId: entity.entityId,
        kind: 'player',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
      };
    case 'solid_box':
      return {
        entityId: entity.entityId,
        kind: 'solid_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
      };
    case 'colored_box':
      return {
        entityId: entity.entityId,
        kind: 'colored_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        color: entity.color,
      };
    case 'swap_box':
      return {
        entityId: entity.entityId,
        kind: 'swap_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        ...(entity.color !== undefined ? { color: entity.color } : {}),
      };
    case 'container_box':
    case 'recursive_box':
    case 'infinity_box':
      return {
        entityId: entity.entityId,
        kind: entity.kind,
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        instanceId: entity.instanceId,
        targetSpaceId: entity.targetSpaceId,
        color: entity.color,
        ...(entity.immovable !== undefined ? { immovable: entity.immovable } : {}),
        ...(entity.flipH !== undefined ? { flipH: entity.flipH } : {}),
        ...(entity.flipV !== undefined ? { flipV: entity.flipV } : {}),
      };
    case 'epsilon_box':
      return {
        entityId: entity.entityId,
        kind: 'epsilon_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        instanceId: entity.instanceId,
        color: entity.color,
        ...(entity.immovable !== undefined ? { immovable: entity.immovable } : {}),
        ...(entity.flipH !== undefined ? { flipH: entity.flipH } : {}),
        ...(entity.flipV !== undefined ? { flipV: entity.flipV } : {}),
      };
  }
}
