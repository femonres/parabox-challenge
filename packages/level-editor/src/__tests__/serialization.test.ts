import { describe, expect, it } from 'vitest';
import { API_PAYLOAD_LIMITS, type LevelDefinition } from '@parabox/shared';
import {
  canonicalizeLevel,
  createBlankLevel,
  deserializeLevel,
  migrateLevel,
  serializeLevel,
  type LevelUpcaster,
} from '../index.js';

function createUnsortedLevel(): LevelDefinition {
  return {
    levelId: 'unsorted-1',
    levelSchemaVersion: 1,
    title: 'Unsorted Level',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: 180_000,
    rootSpaceId: 'root',
    limits: {
      maxSpaces: 16,
      maxGridWidth: 16,
    },
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        walls: [
          { x: 4, y: 4 },
          { x: 1, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 }, // duplicate kept intentionally for validation
        ],
        goals: [
          { goalId: 'goal-b', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'goal-A', position: { x: 3, y: 3 }, kind: 'player', requiredColor: null, required: false },
        ],
        specialTiles: [
          {
            tileId: 'tile-z',
            position: { x: 0, y: 1 },
            tileType: 'custom',
            config: { z: 1, a: -0, nested: { b: 2, a: 1 } },
          },
          {
            tileId: 'tile-a',
            position: { x: 0, y: 2 },
            tileType: 'custom',
            config: {},
          },
        ],
      },
      {
        spaceId: 'Alpha',
        width: 5,
        height: 5,
        walls: [],
        goals: [],
        specialTiles: [],
      },
    ],
    entities: [
      {
        entityId: 'player-1',
        kind: 'player',
        spaceId: 'root',
        position: { x: 1, y: 2 },
        initialContainmentStack: ['inst-b', 'inst-a'], // LIFO order preserved
      },
      {
        entityId: 'Box-1',
        kind: 'solid_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
      },
    ],
  };
}

describe('canonicalizeLevel and serializeLevel', () => {
  it('orders spaces, walls, goals, specialTiles, config keys, and entities with binary order', () => {
    const unsorted = createUnsortedLevel();
    const canonical = canonicalizeLevel(unsorted);

    // Original untouched
    expect(unsorted.spaces.map((s) => s.spaceId)).toEqual(['root', 'Alpha']);
    expect(unsorted.entities.map((e) => e.entityId)).toEqual(['player-1', 'Box-1']);

    // Binary ASCII order: uppercase before lowercase ('Alpha' < 'root', 'Box-1' < 'player-1', 'goal-A' < 'goal-b')
    expect(canonical.spaces.map((s) => s.spaceId)).toEqual(['Alpha', 'root']);
    expect(canonical.entities.map((e) => e.entityId)).toEqual(['Box-1', 'player-1']);

    const root = canonical.spaces[1]!;
    expect(root.walls).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 4, y: 4 },
    ]);
    expect(root.goals.map((g) => g.goalId)).toEqual(['goal-A', 'goal-b']);
    expect(root.specialTiles.map((t) => t.tileId)).toEqual(['tile-a', 'tile-z']);
    expect(Object.keys(root.specialTiles[1]!.config)).toEqual(['a', 'nested', 'z']);
    expect(Object.is(root.specialTiles[1]!.config.a, 0)).toBe(true);
    expect(Object.keys(root.specialTiles[1]!.config.nested as Record<string, unknown>)).toEqual([
      'a',
      'b',
    ]);
    expect(Object.keys(canonical.limits!)).toEqual(['maxGridWidth', 'maxSpaces']);

    // LIFO stack order preserved
    expect(canonical.entities[1]?.initialContainmentStack).toEqual(['inst-b', 'inst-a']);
  });

  it('produces identical canonical JSON regardless of input order and round-trips cleanly', () => {
    const a = createUnsortedLevel();
    const b: LevelDefinition = {
      ...a,
      spaces: [...a.spaces].reverse(),
      entities: [...a.entities].reverse(),
    };
    const sa = serializeLevel(a);
    const sb = serializeLevel(b);
    expect(sa.ok).toBe(true);
    expect(sb.ok).toBe(true);
    if (sa.ok && sb.ok) {
      expect(sa.json).toBe(sb.json);
      const parsed = deserializeLevel(sa.json);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.migratedFromVersion).toBe(1);
        expect(parsed.level).toEqual(sa.level);
      }
    }

    const pretty = serializeLevel(a, { pretty: true });
    expect(pretty.ok).toBe(true);
    if (pretty.ok) {
      expect(pretty.json).toContain('\n  ');
    }
  });

  it('enforces the 256 KB UTF-8 limit on both serializeLevel and deserializeLevel', () => {
    const base = createBlankLevel();
    const hugeWalls = Array.from({ length: 16_000 }, (_, i) => ({
      x: i % 32,
      y: Math.floor(i / 32),
    }));
    const oversized: LevelDefinition = {
      ...base,
      spaces: [{ ...base.spaces[0]!, walls: hugeWalls }],
    };

    const ser = serializeLevel(oversized);
    expect(ser.ok).toBe(false);
    if (!ser.ok) {
      expect(ser.code).toBe('LEVEL_TOO_LARGE');
      expect(ser.byteLength).toBeGreaterThan(API_PAYLOAD_LIMITS.levelJsonBytes);
      expect(ser.maxBytes).toBe(API_PAYLOAD_LIMITS.levelJsonBytes);
    }

    // Multibyte UTF-8 string whose JS length < 256 KB but UTF-8 byte length > 256 KB
    const multibytePayload = JSON.stringify({ title: '😀'.repeat(70_000) });
    expect(multibytePayload.length).toBeLessThan(API_PAYLOAD_LIMITS.levelJsonBytes);
    const deser = deserializeLevel(multibytePayload);
    expect(deser.ok).toBe(false);
    if (!deser.ok) {
      expect(deser.code).toBe('PAYLOAD_TOO_LARGE');
    }
  });
});

describe('migrateLevel and deserializeLevel error handling', () => {
  it('rejects malformed JSON, non-objects, invalid versions, and unsupported future versions', () => {
    expect(deserializeLevel('{bad json').ok).toBe(false);
    const badJson = deserializeLevel('{bad json');
    if (!badJson.ok) expect(badJson.code).toBe('INVALID_JSON');

    expect(migrateLevel(null)).toMatchObject({ ok: false, code: 'INVALID_LEVEL_OBJECT' });
    expect(migrateLevel([])).toMatchObject({ ok: false, code: 'INVALID_LEVEL_OBJECT' });
    expect(migrateLevel({})).toMatchObject({ ok: false, code: 'MISSING_SCHEMA_VERSION' });
    expect(migrateLevel({ levelSchemaVersion: 0 })).toMatchObject({
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
    });
    expect(migrateLevel({ levelSchemaVersion: -3 })).toMatchObject({
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
    });
    expect(migrateLevel({ levelSchemaVersion: 1.5 })).toMatchObject({
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
    });
    expect(migrateLevel({ levelSchemaVersion: 2 })).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_FUTURE_SCHEMA_VERSION',
    });

    const invalidSchema = deserializeLevel({ levelSchemaVersion: 1, title: '' });
    expect(invalidSchema.ok).toBe(false);
    if (!invalidSchema.ok) {
      expect(invalidSchema.code).toBe('SCHEMA_VALIDATION_FAILED');
      expect(invalidSchema.issues?.length).toBeGreaterThan(0);
    }
  });

  it('chains sequential upcasters (v1 -> v2 -> v3) without mutating input', () => {
    const rawV1 = {
      ...createBlankLevel(),
      title: 'Legacy',
      levelSchemaVersion: 1,
    };
    const upcasters: Record<number, LevelUpcaster> = {
      1: (raw) => ({
        ...raw,
        levelSchemaVersion: 2,
        title: `${String(raw.title)} [v2]`,
      }),
      2: (raw) => ({
        ...raw,
        levelSchemaVersion: 3,
        title: `${String(raw.title)} [v3]`,
      }),
    };

    const migrated = migrateLevel(rawV1, { upcasters, targetVersion: 3 });
    expect(migrated.ok).toBe(true);
    expect(rawV1.levelSchemaVersion).toBe(1);
    expect(rawV1.title).toBe('Legacy');
    if (migrated.ok) {
      expect(migrated.migratedFromVersion).toBe(1);
      expect(migrated.migratedToVersion).toBe(3);
      expect(migrated.data.levelSchemaVersion).toBe(3);
      expect(migrated.data.title).toBe('Legacy [v2] [v3]');
    }

    // Missing intermediate upcaster
    expect(
      migrateLevel(rawV1, { upcasters: { 1: upcasters[1]! }, targetVersion: 3 }),
    ).toMatchObject({ ok: false, code: 'MISSING_UPCASTER' });

    // Throwing upcaster
    expect(
      migrateLevel(rawV1, {
        upcasters: {
          1: () => {
            throw new Error('boom');
          },
        },
        targetVersion: 2,
      }),
    ).toMatchObject({ ok: false, code: 'UPCASTER_FAILED' });

    // Mis-versioned upcaster output
    expect(
      migrateLevel(rawV1, {
        upcasters: {
          1: (raw) => ({ ...raw, levelSchemaVersion: 99 }),
        },
        targetVersion: 2,
      }),
    ).toMatchObject({ ok: false, code: 'UPCASTER_FAILED' });
  });
});
