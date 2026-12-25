import type {
  Direction,
  EntityKind,
  GridPos,
  Openings,
  SpaceDefinition,
  SpaceId,
} from '@parabox/shared';

export interface SpaceSideOpeningInfo {
  readonly side: Direction;
  readonly openCells: ReadonlyArray<GridPos>;
  readonly centralCell: GridPos | null;
  readonly canEnter: boolean;
  readonly canExit: boolean;
  readonly exitOnly: boolean;
}

export const DIRECTIONS: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const;

export const DIRECTION_VECTORS: Readonly<Record<Direction, Readonly<{ dx: number; dy: number }>>> = {
  UP: { dx: 0, dy: -1 },
  DOWN: { dx: 0, dy: 1 },
  LEFT: { dx: -1, dy: 0 },
  RIGHT: { dx: 1, dy: 0 },
};

export const OPPOSITE_DIRECTION: Readonly<Record<Direction, Direction>> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

/**
 * Deterministic binary UTF-16 code-unit string comparison.
 * Never uses locale-dependent `localeCompare`.
 */
export function compareBinaryStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Collision-free occupancy map key using length-prefixed spaceId.
 */
export function occupancyKey(spaceId: SpaceId, x: number, y: number): string {
  return `${spaceId.length}:${spaceId}:${x}:${y}`;
}

export function isInsideBounds(width: number, height: number, x: number, y: number): boolean {
  return x >= 0 && x < width && y >= 0 && y < height;
}

export function isSideLengthOddForDirection(
  width: number,
  height: number,
  side: Direction,
): boolean {
  if (side === 'UP' || side === 'DOWN') {
    return width % 2 === 1;
  }
  return height % 2 === 1;
}

/**
 * Returns the exact central interior cell on `side` for a space of size width x height,
 * or `null` if that side has even length (GR-03).
 */
export function getCentralOpeningCell(
  width: number,
  height: number,
  side: Direction,
): GridPos | null {
  if (!isSideLengthOddForDirection(width, height, side)) {
    return null;
  }
  switch (side) {
    case 'UP':
      return { x: (width - 1) / 2, y: 0 };
    case 'DOWN':
      return { x: (width - 1) / 2, y: height - 1 };
    case 'LEFT':
      return { x: 0, y: (height - 1) / 2 };
    case 'RIGHT':
      return { x: width - 1, y: (height - 1) / 2 };
  }
}

export function isAtCentralExitCell(
  width: number,
  height: number,
  pos: GridPos,
  direction: Direction,
): boolean {
  const center = getCentralOpeningCell(width, height, direction);
  return center !== null && center.x === pos.x && center.y === pos.y;
}

export function countActiveOpenings(openings: Openings): number {
  return (
    (openings.UP ? 1 : 0) +
    (openings.DOWN ? 1 : 0) +
    (openings.LEFT ? 1 : 0) +
    (openings.RIGHT ? 1 : 0)
  );
}

/**
 * Encodes openings as a 4-bit integer: UP=1, DOWN=2, LEFT=4, RIGHT=8.
 */
export function encodeOpeningsMask(openings: Openings): number {
  return (
    (openings.UP ? 1 : 0) |
    (openings.DOWN ? 2 : 0) |
    (openings.LEFT ? 4 : 0) |
    (openings.RIGHT ? 8 : 0)
  );
}

export function isContainerKind(
  kind: EntityKind,
): kind is 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box' {
  return (
    kind === 'container_box' ||
    kind === 'recursive_box' ||
    kind === 'infinity_box' ||
    kind === 'epsilon_box'
  );
}

export function isStaticTargetContainerKind(
  kind: EntityKind,
): kind is 'container_box' | 'recursive_box' | 'infinity_box' {
  return kind === 'container_box' || kind === 'recursive_box' || kind === 'infinity_box';
}

export function isBoxKind(kind: EntityKind): boolean {
  return kind !== 'player';
}

/**
 * Involution mapping directions across a mirrored container (`flipH` toggles LEFT<->RIGHT,
 * `flipV` toggles UP<->DOWN; v3.0.0 ADR-0008 §2.2).
 */
export function transformDirection(
  dir: Direction,
  flipH: boolean,
  flipV: boolean,
): Direction {
  if (flipH && (dir === 'LEFT' || dir === 'RIGHT')) {
    return dir === 'LEFT' ? 'RIGHT' : 'LEFT';
  }
  if (flipV && (dir === 'UP' || dir === 'DOWN')) {
    return dir === 'UP' ? 'DOWN' : 'UP';
  }
  return dir;
}

/**
 * Returns all perimeter coordinates along `side` in deterministic order.
 */
export function getBorderCellsForSide(
  width: number,
  height: number,
  side: Direction,
): ReadonlyArray<GridPos> {
  if (width < 1 || height < 1) {
    return [];
  }
  const cells: GridPos[] = [];
  switch (side) {
    case 'UP':
      for (let x = 0; x < width; x += 1) {
        cells.push({ x, y: 0 });
      }
      break;
    case 'DOWN':
      for (let x = 0; x < width; x += 1) {
        cells.push({ x, y: height - 1 });
      }
      break;
    case 'LEFT':
      for (let y = 0; y < height; y += 1) {
        cells.push({ x: 0, y });
      }
      break;
    case 'RIGHT':
      for (let y = 0; y < height; y += 1) {
        cells.push({ x: width - 1, y });
      }
      break;
  }
  return cells;
}

/**
 * Returns all non-wall perimeter cells along `side` (v2.0.0 Option A, GR-03/GR-04).
 */
export function getOpenBorderCells(
  space: Pick<SpaceDefinition, 'width' | 'height' | 'walls'>,
  side: Direction,
): ReadonlyArray<GridPos> {
  const wallSet = new Set<string>();
  for (const w of space.walls) {
    wallSet.add(`${w.x}:${w.y}`);
  }
  return getBorderCellsForSide(space.width, space.height, side).filter(
    (cell) => !wallSet.has(`${cell.x}:${cell.y}`),
  );
}

/**
 * Returns true iff an entity can enter `space` from outside through `side` (GR-03 v2.0.0):
 * the perpendicular side length must be odd AND its exact central border cell must not be a wall.
 */
export function canEnterSpaceFromSide(
  space: Pick<SpaceDefinition, 'width' | 'height' | 'walls'>,
  side: Direction,
): boolean {
  const center = getCentralOpeningCell(space.width, space.height, side);
  if (center === null) {
    return false;
  }
  return !space.walls.some((w) => w.x === center.x && w.y === center.y);
}

/**
 * Computes full opening metadata for one side of `space` so UI and validator share one geometry source.
 */
export function inspectSpaceSideOpening(
  space: Pick<SpaceDefinition, 'width' | 'height' | 'walls'>,
  side: Direction,
): SpaceSideOpeningInfo {
  const openCells = getOpenBorderCells(space, side);
  const centralCell = getCentralOpeningCell(space.width, space.height, side);
  const canEnter =
    centralCell !== null && openCells.some((c) => c.x === centralCell.x && c.y === centralCell.y);
  const canExit = openCells.length > 0;
  return {
    side,
    openCells,
    centralCell,
    canEnter,
    canExit,
    exitOnly: canExit && !canEnter,
  };
}

/**
 * Computes full opening metadata for all four sides of `space`.
 */
export function inspectSpaceOpenings(
  space: Pick<SpaceDefinition, 'width' | 'height' | 'walls'>,
): Record<Direction, SpaceSideOpeningInfo> {
  return {
    UP: inspectSpaceSideOpening(space, 'UP'),
    DOWN: inspectSpaceSideOpening(space, 'DOWN'),
    LEFT: inspectSpaceSideOpening(space, 'LEFT'),
    RIGHT: inspectSpaceSideOpening(space, 'RIGHT'),
  };
}
