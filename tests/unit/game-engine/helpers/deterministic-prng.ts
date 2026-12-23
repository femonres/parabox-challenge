/**
 * Deterministic Mulberry32 PRNG strictly for test harnesses (never used inside packages/game-engine).
 */
export interface DeterministicPrng {
  readonly seed: number;
  nextUint32(): number;
  nextFloat(): number;
  nextInt(minInclusive: number, maxInclusive: number): number;
  pick<T>(items: ReadonlyArray<T>): T;
}

export function createDeterministicPrng(seed: number): DeterministicPrng {
  let state = seed >>> 0;

  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };

  const nextFloat = (): number => nextUint32() / 4294967296;

  const nextInt = (minInclusive: number, maxInclusive: number): number => {
    if (maxInclusive < minInclusive) {
      throw new Error(`Invalid range [${minInclusive}, ${maxInclusive}]`);
    }
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + (nextUint32() % span);
  };

  const pick = <T>(items: ReadonlyArray<T>): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    return items[nextInt(0, items.length - 1)]!;
  };

  return {
    seed: seed >>> 0,
    nextUint32,
    nextFloat,
    nextInt,
    pick,
  };
}
