import { describe, expect, it } from 'vitest';
import {
  API_PAYLOAD_LIMITS,
  LevelDefinitionSchema,
  type LevelDefinition,
} from '@parabox/shared';
import { validateLevel } from '@parabox/game-engine';
import {
  LEVEL_UPCASTERS,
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
    levelSchemaVersion: 3,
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
        themeColor: 'indigo',
        walls: [
          { x: 4, y: 4 },
          { x: 1, y: 0 },
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
        goals: [
          { goalId: 'goal-b', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'goal-A', position: { x: 3, y: 3 }, kind: 'player', requiredColor: null, required: true },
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
        initialContainmentStack: ['inst-b', 'inst-a'],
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

describe('canonicalizeLevel and serializeLevel (v3)', () => {
  it('orders spaces, walls, goals, specialTiles, config keys, and entities with binary order while preserving themeColor', () => {
    const unsorted = createUnsortedLevel();
    const canonical = canonicalizeLevel(unsorted);

    expect(unsorted.spaces.map((s) => s.spaceId)).toEqual(['root', 'Alpha']);
    expect(unsorted.entities.map((e) => e.entityId)).toEqual(['player-1', 'Box-1']);

    expect(canonical.spaces.map((s) => s.spaceId)).toEqual(['Alpha', 'root']);
    expect(canonical.entities.map((e) => e.entityId)).toEqual(['Box-1', 'player-1']);

    const root = canonical.spaces[1]!;
    expect(root.themeColor).toBe('indigo');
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
        expect(parsed.migratedFromVersion).toBe(3);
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

    const multibytePayload = JSON.stringify({ title: '😀'.repeat(70_000) });
    expect(multibytePayload.length).toBeLessThan(API_PAYLOAD_LIMITS.levelJsonBytes);
    const deser = deserializeLevel(multibytePayload);
    expect(deser.ok).toBe(false);
    if (!deser.ok) {
      expect(deser.code).toBe('PAYLOAD_TOO_LARGE');
    }
  });
});

describe('migrateLevel and built-in v1 -> v2 -> v3 upcasters', () => {
  it('migrates real v1 container levels through v2 into valid v3 levels with +2 perimeter ring and required Player Goal', () => {
    expect(typeof LEVEL_UPCASTERS[1]).toBe('function');
    expect(typeof LEVEL_UPCASTERS[2]).toBe('function');

    const v1Level = {
      levelId: 'legacy-v1-box',
      levelSchemaVersion: 1,
      title: 'Legacy Box',
      category: 'community',
      solvabilityStatus: 'unverified',
      defaultTimeLimitMs: 180_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 3,
          walls: [{ x: 3, y: 1 }],
          goals: [],
          specialTiles: [],
        },
        {
          spaceId: 'inner',
          width: 3,
          height: 3,
          walls: [],
          goals: [
            {
              goalId: 'g-box',
              position: { x: 1, y: 1 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'cont',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'inner',
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: true },
          color: null,
        },
        { entityId: 'b', kind: 'solid_box', spaceId: 'inner', position: { x: 1, y: 0 } },
      ],
    };

    const deser = deserializeLevel(v1Level);
    expect(deser.ok).toBe(true);
    // Original v1 input untouched
    expect(v1Level.levelSchemaVersion).toBe(1);
    expect('openings' in v1Level.entities[1]!).toBe(true);

    if (!deser.ok) return;
    expect(deser.migratedFromVersion).toBe(1);
    expect(deser.level.levelSchemaVersion).toBe(3);
    expect(() => LevelDefinitionSchema.parse(deser.level)).not.toThrow();

    // `inner` expanded from 3x3 -> 5x5 with LEFT (0,2) and RIGHT (4,2) open, rest of perimeter walled
    const inner = deser.level.spaces.find((s) => s.spaceId === 'inner')!;
    expect(inner.width).toBe(5);
    expect(inner.height).toBe(5);
    expect(inner.walls.some((w) => w.x === 0 && w.y === 2)).toBe(false);
    expect(inner.walls.some((w) => w.x === 4 && w.y === 2)).toBe(false);
    expect(inner.walls.some((w) => w.x === 2 && w.y === 0)).toBe(true);
    expect(inner.walls.some((w) => w.x === 2 && w.y === 4)).toBe(true);

    // Interior entities and goals shifted by (+1, +1)
    expect(inner.goals[0]!.position).toEqual({ x: 2, y: 2 });
    const box = deser.level.entities.find((e) => e.entityId === 'b')!;
    expect(box.position).toEqual({ x: 2, y: 1 });

    // `openings` stripped
    expect('openings' in deser.level.entities.find((e) => e.entityId === 'cont')!).toBe(false);

    // Required Player Goal guaranteed
    const playerGoals = deser.level.spaces.flatMap((s) =>
      s.goals.filter((g) => g.kind === 'player' && g.required),
    );
    expect(playerGoals).toHaveLength(1);

    // Migrated level passes full validateLevel!
    const validation = validateLevel(deser.level);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
  });

  it('migrates v2 levels losslessly to v3 via LEVEL_UPCASTERS[2]', () => {
    const v2Level = {
      ...createBlankLevel(),
      levelSchemaVersion: 2,
      spaces: createBlankLevel().spaces.map((s) => ({ ...s, themeColor: 'amber' })),
    };
    const deser = deserializeLevel(v2Level);
    expect(deser.ok).toBe(true);
    expect(v2Level.levelSchemaVersion).toBe(2);
    if (!deser.ok) return;
    expect(deser.migratedFromVersion).toBe(2);
    expect(deser.level.levelSchemaVersion).toBe(3);
    expect(deser.level.spaces[0]?.themeColor).toBe('amber');
    expect(validateLevel(deser.level).valid).toBe(true);
  });

  it('rejects malformed JSON, non-objects, invalid versions, and unsupported future versions', () => {
    const badJson = deserializeLevel('{bad json');
    expect(badJson.ok).toBe(false);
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
    expect(migrateLevel({ levelSchemaVersion: 4 })).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_FUTURE_SCHEMA_VERSION',
    });

    const invalidSchema = deserializeLevel({ levelSchemaVersion: 3, title: '' });
    expect(invalidSchema.ok).toBe(false);
    if (!invalidSchema.ok) {
      expect(invalidSchema.code).toBe('SCHEMA_VALIDATION_FAILED');
      expect(invalidSchema.issues?.length).toBeGreaterThan(0);
    }
  });

  it('chains sequential custom upcasters (v1 -> v2 -> v3) without mutating input', () => {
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

    expect(
      migrateLevel(rawV1, { upcasters: { 1: upcasters[1]! }, targetVersion: 3 }),
    ).toMatchObject({ ok: false, code: 'MISSING_UPCASTER' });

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
