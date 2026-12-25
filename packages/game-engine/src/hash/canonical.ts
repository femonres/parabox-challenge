import type {
  CanonicalEntitySnapshot,
  EngineMode,
  EngineStatus,
  EntityId,
  LevelDefinition,
  SpaceDefinition,
} from '@parabox/shared';
import { compareBinaryStrings } from '../model/geometry.js';
import type { EngineState, EntityState } from '../model/types.js';
import { sha256Hex } from './sha256.js';

/**
 * Recursively normalizes JSON values by sorting object keys using deterministic
 * binary UTF-16 code-unit order and normalizing `-0` to `0`.
 */
export function canonicalJsonValue(value: unknown): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const normalized = canonicalJsonValue(item);
      return normalized === undefined ? null : normalized;
    });
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort(compareBinaryStrings);
    const out: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const v = record[key];
      if (v === undefined) continue;
      out[key] = canonicalJsonValue(v);
    }
    return out;
  }
  return null;
}

/**
 * Computes the immutable static digest of level geometry, goals, and specialTiles
 * once during compilation so per-step hashing only serializes dynamic entities.
 */
export function computeStaticDigest(
  level: LevelDefinition,
  orderedSpaces: ReadonlyArray<SpaceDefinition>,
  engineRulesVersion: string,
): string {
  const payload = [
    'PARABOX_STATIC_V3',
    level.levelId,
    level.levelSchemaVersion,
    engineRulesVersion,
    level.rootSpaceId,
    orderedSpaces.map((s) => {
      const sortedWalls = [...s.walls]
        .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x))
        .map((w) => [w.x, w.y]);

      const sortedGoals = [...s.goals]
        .sort((a, b) => compareBinaryStrings(a.goalId, b.goalId))
        .map((g) => [g.goalId, g.position.x, g.position.y, g.kind, g.requiredColor, g.required]);

      const sortedSpecialTiles = [...s.specialTiles]
        .sort((a, b) => compareBinaryStrings(a.tileId, b.tileId))
        .map((t) => [
          t.tileId,
          t.position.x,
          t.position.y,
          t.tileType,
          canonicalJsonValue(t.config),
        ]);

      // GR-12: SpaceDefinition.themeColor is strictly visual and excluded from staticDigest.
      return [s.spaceId, s.width, s.height, sortedWalls, sortedGoals, sortedSpecialTiles];
    }),
  ];

  return sha256Hex(JSON.stringify(payload));
}

function serializeOrderedEntities(
  orderedEntityIds: ReadonlyArray<EntityId>,
  entities: ReadonlyMap<EntityId, EntityState>,
): unknown[] {
  const result: unknown[] = [];
  for (const entityId of orderedEntityIds) {
    const e = entities.get(entityId)!;
    result.push([
      e.entityId,
      e.kind,
      e.spaceId,
      e.position.x,
      e.position.y,
      e.color,
      e.instanceId,
      e.targetSpaceId,
      e.immovable,
      e.flipH,
      e.flipV,
      e.containmentStack,
    ]);
  }
  return result;
}

export function computeStateHashFromParts(
  staticDigest: string,
  mode: EngineMode,
  status: EngineStatus,
  moveCount: number,
  undoCount: number,
  orderedEntityIds: ReadonlyArray<EntityId>,
  entities: ReadonlyMap<EntityId, EntityState>,
): string {
  const payload = [
    'PARABOX_STATE_V3',
    staticDigest,
    mode,
    status,
    moveCount,
    undoCount,
    serializeOrderedEntities(orderedEntityIds, entities),
  ];
  return sha256Hex(JSON.stringify(payload));
}

/**
 * Computes the official canonical logical state SHA-256 hash (GR-12, GE-01).
 * Strictly excludes all visual/camera/timing/history metadata.
 */
export function computeStateHash(state: EngineState): string {
  return computeStateHashFromParts(
    state.compiled.staticDigest,
    state.mode,
    state.status,
    state.moveCount,
    state.undoCount,
    state.compiled.orderedEntityIds,
    state.entities,
  );
}

/**
 * Computes a geometry-only board hash excluding mode, moveCount, and undoCount.
 * Useful in tests to assert that undo/reset restored the exact board layout.
 */
export function computeBoardHash(state: EngineState): string {
  const payload = [
    'PARABOX_BOARD_V3',
    state.compiled.staticDigest,
    state.status,
    serializeOrderedEntities(state.compiled.orderedEntityIds, state.entities),
  ];
  return sha256Hex(JSON.stringify(payload));
}

/**
 * Produces a canonical, detached entity snapshot ordered by entityId for replay checkpoints.
 */
export function extractCanonicalEntitiesSnapshot(
  state: EngineState,
): CanonicalEntitySnapshot[] {
  const snapshot: CanonicalEntitySnapshot[] = [];
  for (const entityId of state.compiled.orderedEntityIds) {
    const e = state.entities.get(entityId)!;
    snapshot.push({
      entityId: e.entityId,
      spaceId: e.spaceId,
      x: e.position.x,
      y: e.position.y,
      containmentStack: [...e.containmentStack],
    });
  }
  return snapshot;
}
