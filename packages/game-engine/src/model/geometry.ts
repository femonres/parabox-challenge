import type {
  Direction,
  EntityKind,
  GridPos,
  Openings,
  SpaceId,
} from '@parabox/shared';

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

export function isContainerKind(kind: EntityKind): kind is 'container_box' | 'recursive_box' {
  return kind === 'container_box' || kind === 'recursive_box';
}

export function isBoxKind(kind: EntityKind): boolean {
  return kind !== 'player';
}
