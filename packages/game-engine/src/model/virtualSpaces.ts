import type { EntityId, InstanceId, SpaceId } from '@parabox/shared';
import type { CompiledSpace, CompiledStaticLevel, EngineState, EntityState } from './types.js';

export const INF_SPACE_PREFIX = '__inf:' as const;
export const INF_ANCHOR_PREFIX = '__inf_shell:' as const;
export const EPS_SPACE_PREFIX = '__eps:' as const;
export const EPS_ANCHOR_PREFIX = '__eps_core:' as const;

export const INF_SPACE_SIZE = 5 as const;
export const INF_ANCHOR_COORD = 2 as const;

export const EPS_SPACE_SIZE = 3 as const;
export const EPS_ANCHOR_COORD = 1 as const;

const POSITIVE_INT_RE = /^[1-9]\d*$/;

export type ParsedVirtualSpaceId =
  | { readonly kind: 'inf'; readonly baseInstanceId: InstanceId; readonly level: number }
  | { readonly kind: 'eps'; readonly baseInstanceId: InstanceId; readonly level: number };

export interface ActiveParentContext {
  readonly parentSpaceId: SpaceId;
  readonly parentContainer: EntityState;
}

/**
 * Returns true if an identifier uses a prefix reserved for engine virtual nodes (`__inf` / `__eps`).
 */
export function hasReservedVirtualPrefix(id: string): boolean {
  return id.startsWith('__inf') || id.startsWith('__eps');
}

export function formatInfSpaceId(baseInstanceId: InstanceId, level: number): SpaceId {
  return `${INF_SPACE_PREFIX}${baseInstanceId}:${level}`;
}

export function formatInfAnchorId(baseInstanceId: InstanceId, level: number): InstanceId {
  return `${INF_ANCHOR_PREFIX}${baseInstanceId}:${level}`;
}

export function formatEpsSpaceId(baseInstanceId: InstanceId, level: number): SpaceId {
  return `${EPS_SPACE_PREFIX}${baseInstanceId}:${level}`;
}

export function formatEpsAnchorId(baseInstanceId: InstanceId, level: number): InstanceId {
  return `${EPS_ANCHOR_PREFIX}${baseInstanceId}:${level}`;
}

function parsePrefixedLevel(
  id: string,
  prefix: string,
): { readonly baseInstanceId: InstanceId; readonly level: number } | null {
  if (!id.startsWith(prefix)) {
    return null;
  }
  const rest = id.slice(prefix.length);
  const lastColon = rest.lastIndexOf(':');
  if (lastColon <= 0 || lastColon === rest.length - 1) {
    return null;
  }
  const baseInstanceId = rest.slice(0, lastColon);
  const levelStr = rest.slice(lastColon + 1);
  if (!POSITIVE_INT_RE.test(levelStr)) {
    return null;
  }
  const level = Number(levelStr);
  if (!Number.isSafeInteger(level) || level < 1) {
    return null;
  }
  return { baseInstanceId, level };
}

export function parseVirtualSpaceId(spaceId: SpaceId): ParsedVirtualSpaceId | null {
  const inf = parsePrefixedLevel(spaceId, INF_SPACE_PREFIX);
  if (inf) {
    return { kind: 'inf', baseInstanceId: inf.baseInstanceId, level: inf.level };
  }
  const eps = parsePrefixedLevel(spaceId, EPS_SPACE_PREFIX);
  if (eps) {
    return { kind: 'eps', baseInstanceId: eps.baseInstanceId, level: eps.level };
  }
  return null;
}

export function parseVirtualAnchorId(anchorId: string): ParsedVirtualSpaceId | null {
  const inf = parsePrefixedLevel(anchorId, INF_ANCHOR_PREFIX);
  if (inf) {
    return { kind: 'inf', baseInstanceId: inf.baseInstanceId, level: inf.level };
  }
  const eps = parsePrefixedLevel(anchorId, EPS_ANCHOR_PREFIX);
  if (eps) {
    return { kind: 'eps', baseInstanceId: eps.baseInstanceId, level: eps.level };
  }
  return null;
}

export function isVirtualSpaceId(spaceId: SpaceId): boolean {
  return parseVirtualSpaceId(spaceId) !== null;
}

const INF_WALL_MASK: ReadonlyArray<boolean> = new Array<boolean>(
  INF_SPACE_SIZE * INF_SPACE_SIZE,
).fill(false);
const EPS_WALL_MASK: ReadonlyArray<boolean> = new Array<boolean>(
  EPS_SPACE_SIZE * EPS_SPACE_SIZE,
).fill(false);
const EMPTY_SPECIAL_MAP: ReadonlyMap<string, ReadonlyArray<never>> = new Map();

/**
 * Returns the static `CompiledSpace` or materializes a wall-free virtual `5x5` (`__inf:`)
 * or `3x3` (`__eps:`) space mapped to its base static `spaceIndex` for `MiniBoardView`.
 */
export function getEffectiveSpace(
  compiled: CompiledStaticLevel,
  spaceId: SpaceId,
): CompiledSpace | undefined {
  const staticSpace = compiled.spacesById.get(spaceId);
  if (staticSpace) {
    return staticSpace;
  }

  const parsed = parseVirtualSpaceId(spaceId);
  if (!parsed) {
    return undefined;
  }

  const baseEntityId = compiled.instanceToEntityId.get(parsed.baseInstanceId);
  if (!baseEntityId) {
    return undefined;
  }
  const baseEntity = compiled.initialBoardState.get(baseEntityId);
  if (!baseEntity) {
    return undefined;
  }

  if (parsed.kind === 'inf') {
    if (baseEntity.kind !== 'infinity_box' || baseEntity.targetSpaceId === null) {
      return undefined;
    }
    const baseTargetSpace = compiled.spacesById.get(baseEntity.targetSpaceId);
    const spaceIndex = baseTargetSpace?.spaceIndex ?? 0;
    return {
      spaceId,
      spaceIndex,
      width: INF_SPACE_SIZE,
      height: INF_SPACE_SIZE,
      wallMask: INF_WALL_MASK,
      goals: [],
      specialTiles: [],
      specialTilesByCell: EMPTY_SPECIAL_MAP,
    };
  }

  if (baseEntity.kind !== 'epsilon_box') {
    return undefined;
  }
  const parentStatic = compiled.spacesById.get(baseEntity.spaceId);
  const spaceIndex = parentStatic?.spaceIndex ?? 0;
  return {
    spaceId,
    spaceIndex,
    width: EPS_SPACE_SIZE,
    height: EPS_SPACE_SIZE,
    wallMask: EPS_WALL_MASK,
    goals: [],
    specialTiles: [],
    specialTilesByCell: EMPTY_SPECIAL_MAP,
  };
}

/**
 * Returns the immovable virtual anchor entity inside an `__inf:` (`(2,2)`) or `__eps:` (`(1,1)`)
 * space, or `null` if `spaceId` is not a valid virtual space for this compiled level.
 */
export function getVirtualAnchorEntity(
  compiled: CompiledStaticLevel,
  spaceId: SpaceId,
): EntityState | null {
  const parsed = parseVirtualSpaceId(spaceId);
  if (!parsed) {
    return null;
  }

  const baseEntityId = compiled.instanceToEntityId.get(parsed.baseInstanceId);
  if (!baseEntityId) {
    return null;
  }
  const baseEntity = compiled.initialBoardState.get(baseEntityId);
  if (!baseEntity) {
    return null;
  }

  if (parsed.kind === 'inf') {
    if (baseEntity.kind !== 'infinity_box' || baseEntity.targetSpaceId === null) {
      return null;
    }
    const anchorId = formatInfAnchorId(parsed.baseInstanceId, parsed.level);
    const targetSpaceId =
      parsed.level === 1
        ? baseEntity.targetSpaceId
        : formatInfSpaceId(parsed.baseInstanceId, parsed.level - 1);
    return {
      entityId: anchorId,
      kind: 'infinity_box',
      spaceId,
      position: { x: INF_ANCHOR_COORD, y: INF_ANCHOR_COORD },
      containmentStack: [],
      color: baseEntity.color,
      instanceId: anchorId,
      targetSpaceId,
      immovable: true,
      flipH: parsed.level === 1 ? baseEntity.flipH : false,
      flipV: parsed.level === 1 ? baseEntity.flipV : false,
    };
  }

  if (baseEntity.kind !== 'epsilon_box') {
    return null;
  }
  const anchorId = formatEpsAnchorId(parsed.baseInstanceId, parsed.level);
  const targetSpaceId = formatEpsSpaceId(parsed.baseInstanceId, parsed.level + 1);
  return {
    entityId: anchorId,
    kind: 'epsilon_box',
    spaceId,
    position: { x: EPS_ANCHOR_COORD, y: EPS_ANCHOR_COORD },
    containmentStack: [],
    color: baseEntity.color,
    instanceId: anchorId,
    targetSpaceId,
    immovable: true,
    flipH: false,
    flipV: false,
  };
}

/**
 * Resolves a virtual anchor entity by its anchor entityId/instanceId (`__inf_shell:` / `__eps_core:`).
 */
export function resolveVirtualAnchorById(
  compiled: CompiledStaticLevel,
  anchorId: EntityId,
): EntityState | null {
  const parsed = parseVirtualAnchorId(anchorId);
  if (!parsed) {
    return null;
  }
  const spaceId =
    parsed.kind === 'inf'
      ? formatInfSpaceId(parsed.baseInstanceId, parsed.level)
      : formatEpsSpaceId(parsed.baseInstanceId, parsed.level);
  return getVirtualAnchorEntity(compiled, spaceId);
}

/**
 * Returns the virtual anchor occupying `(spaceId, x, y)`, or `undefined` if none.
 */
export function getVirtualAnchorAtCell(
  compiled: CompiledStaticLevel,
  spaceId: SpaceId,
  x: number,
  y: number,
): EntityState | undefined {
  const parsed = parseVirtualSpaceId(spaceId);
  if (!parsed) {
    return undefined;
  }
  if (parsed.kind === 'inf' && x === INF_ANCHOR_COORD && y === INF_ANCHOR_COORD) {
    return getVirtualAnchorEntity(compiled, spaceId) ?? undefined;
  }
  if (parsed.kind === 'eps' && x === EPS_ANCHOR_COORD && y === EPS_ANCHOR_COORD) {
    return getVirtualAnchorEntity(compiled, spaceId) ?? undefined;
  }
  return undefined;
}

/**
 * Returns the authoritative enclosing parent space and container entity (real or virtual)
 * for `spaceId` (defaults to the player's current space) so Phaser 3 can render Nested Viewports
 * and RTT without duplicating engine rules (ADR-0008 §2.7).
 */
export function getActiveParentContext(
  state: EngineState,
  spaceId?: SpaceId,
): ActiveParentContext | null {
  const { compiled } = state;
  const player = state.entities.get(compiled.playerEntityId)!;
  const targetSpaceId = spaceId ?? player.spaceId;

  const parsed = parseVirtualSpaceId(targetSpaceId);
  if (parsed) {
    if (parsed.kind === 'inf') {
      if (parsed.level >= compiled.limits.maxContainmentDepth) {
        return null;
      }
      const outerSpaceId = formatInfSpaceId(parsed.baseInstanceId, parsed.level + 1);
      const outerAnchor = getVirtualAnchorEntity(compiled, outerSpaceId);
      return outerAnchor ? { parentSpaceId: outerSpaceId, parentContainer: outerAnchor } : null;
    }

    // Epsilon virtual chain: level 1's parent is the real epsilon_box; level k > 1 is core k - 1.
    if (parsed.level === 1) {
      const baseEntityId = compiled.instanceToEntityId.get(parsed.baseInstanceId);
      const baseEntity = baseEntityId ? state.entities.get(baseEntityId) : undefined;
      return baseEntity ? { parentSpaceId: baseEntity.spaceId, parentContainer: baseEntity } : null;
    }
    const outerSpaceId = formatEpsSpaceId(parsed.baseInstanceId, parsed.level - 1);
    const outerAnchor = getVirtualAnchorEntity(compiled, outerSpaceId);
    return outerAnchor ? { parentSpaceId: outerSpaceId, parentContainer: outerAnchor } : null;
  }

  // Static space: inspect player's LIFO stack top if querying the player's current space.
  if (targetSpaceId === player.spaceId) {
    const topInstanceId = player.containmentStack.at(-1);
    if (topInstanceId !== undefined) {
      const realParentId = compiled.instanceToEntityId.get(topInstanceId);
      if (realParentId !== undefined) {
        const realParent = state.entities.get(realParentId);
        if (realParent && realParent.targetSpaceId === targetSpaceId) {
          return { parentSpaceId: realParent.spaceId, parentContainer: realParent };
        }
      }
    }
  }

  // Check if an infinity_box wraps this static space (takes precedence when stack is empty).
  const infBaseInstanceId = compiled.infinityBaseByTargetSpaceId.get(targetSpaceId);
  if (infBaseInstanceId !== undefined) {
    const infSpaceId = formatInfSpaceId(infBaseInstanceId, 1);
    const infAnchor = getVirtualAnchorEntity(compiled, infSpaceId);
    if (infAnchor) {
      return { parentSpaceId: infSpaceId, parentContainer: infAnchor };
    }
  }

  const refs = compiled.refsByTargetSpaceId.get(targetSpaceId);
  if (refs && refs.length === 1) {
    const parentEntityId = compiled.instanceToEntityId.get(refs[0]!);
    const parentContainer = parentEntityId ? state.entities.get(parentEntityId) : undefined;
    if (parentContainer) {
      return { parentSpaceId: parentContainer.spaceId, parentContainer };
    }
  }

  return null;
}
