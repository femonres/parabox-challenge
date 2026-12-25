import type { Direction, GridPos, SpaceId, SpecialTileDefinition } from '@parabox/shared';
import { occupancyKey } from '../model/geometry.js';
import type { CompiledSpace, EngineState } from '../model/types.js';

function readChannel(config: Readonly<Record<string, unknown>>): string | null {
  const ch = config.channel;
  return typeof ch === 'string' && ch.length > 0 ? ch : null;
}

function readOneWayDirection(config: Readonly<Record<string, unknown>>): Direction | null {
  const dir = config.direction;
  if (dir === 'UP' || dir === 'DOWN' || dir === 'LEFT' || dir === 'RIGHT') {
    return dir;
  }
  return null;
}

export function getSpecialTilesAt(
  space: CompiledSpace,
  x: number,
  y: number,
): ReadonlyArray<SpecialTileDefinition> {
  return space.specialTilesByCell.get(`${x}:${y}`) ?? [];
}

/**
 * Evaluates all logical channels globally across all static spaces on `state`:
 * a channel is active iff ANY `pressure_plate` on that channel is occupied by ANY real entity.
 */
export function getChannelStates(state: EngineState): ReadonlyMap<string, boolean> {
  const channels = new Map<string, boolean>();
  for (const ch of state.compiled.gateChannels) {
    channels.set(ch, false);
  }
  for (const plate of state.compiled.pressurePlates) {
    if (!channels.has(plate.channel)) {
      channels.set(plate.channel, false);
    }
    if (state.occupancyIndex.has(occupancyKey(plate.spaceId, plate.x, plate.y))) {
      channels.set(plate.channel, true);
    }
  }
  return channels;
}

/**
 * Returns the set of active channel names computed once from `baseState` at the start of a `step()`.
 */
export function computeActiveChannelSet(state: EngineState): ReadonlySet<string> {
  const active = new Set<string>();
  for (const plate of state.compiled.pressurePlates) {
    if (state.occupancyIndex.has(occupancyKey(plate.spaceId, plate.x, plate.y))) {
      active.add(plate.channel);
    }
  }
  return active;
}

/**
 * Returns `true` if entering `(x, y)` is allowed with respect to `gate` tiles (under `activeChannels`).
 */
export function isCellGatePassable(
  space: CompiledSpace,
  x: number,
  y: number,
  activeChannels: ReadonlySet<string>,
): boolean {
  const tiles = getSpecialTilesAt(space, x, y);
  for (const tile of tiles) {
    if (tile.tileType !== 'gate') continue;
    const channel = readChannel(tile.config);
    if (!channel) continue;
    const inverted = tile.config.inverted === true;
    const channelActive = activeChannels.has(channel);
    const open = inverted ? !channelActive : channelActive;
    if (!open) {
      return false;
    }
  }
  return true;
}

/**
 * Returns `true` if a `gate` exists at `(spaceId, pos)` and is open, `false` if closed,
 * or `null` if no `gate` tile occupies that cell.
 */
export function isGateOpenAt(state: EngineState, spaceId: SpaceId, pos: GridPos): boolean | null {
  const space = state.compiled.spacesById.get(spaceId);
  if (!space) return null;
  const tiles = getSpecialTilesAt(space, pos.x, pos.y);
  let hasGate = false;
  const active = computeActiveChannelSet(state);
  for (const tile of tiles) {
    if (tile.tileType !== 'gate') continue;
    const channel = readChannel(tile.config);
    if (!channel) continue;
    hasGate = true;
    const inverted = tile.config.inverted === true;
    const open = inverted ? !active.has(channel) : active.has(channel);
    if (!open) return false;
  }
  return hasGate ? true : null;
}

/**
 * Returns `true` if entering `(x, y)` moving in `moveDir` is allowed by any `one_way` tile on that cell.
 */
export function isCellOneWayPassable(
  space: CompiledSpace,
  x: number,
  y: number,
  moveDir: Direction,
): boolean {
  const tiles = getSpecialTilesAt(space, x, y);
  for (const tile of tiles) {
    if (tile.tileType !== 'one_way') continue;
    const requiredDir = readOneWayDirection(tile.config);
    if (requiredDir !== null && requiredDir !== moveDir) {
      return false;
    }
  }
  return true;
}

/**
 * Returns `true` if `(x, y)` contains an `ice` special tile.
 */
export function isCellIce(space: CompiledSpace, x: number, y: number): boolean {
  const tiles = getSpecialTilesAt(space, x, y);
  for (const tile of tiles) {
    if (tile.tileType === 'ice') {
      return true;
    }
  }
  return false;
}
