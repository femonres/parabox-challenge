import {
  API_PAYLOAD_LIMITS,
  CURRENT_LEVEL_SCHEMA_VERSION,
  LevelDefinitionSchema,
  type LevelDefinition,
} from '@parabox/shared';
import { encodeUtf8 } from '@parabox/game-engine';
import { clonePlainValue } from '../document/clone.js';

export type LevelUpcaster = (raw: Record<string, unknown>) => Record<string, unknown>;

export interface MigrateLevelOptions {
  /**
   * Optional custom upcaster table (`fromVersion -> upcaster`).
   * Defaults to the built-in `LEVEL_UPCASTERS` registry.
   */
  readonly upcasters?: Readonly<Record<number, LevelUpcaster>>;
  /**
   * Target schema version to migrate to. Defaults to `CURRENT_LEVEL_SCHEMA_VERSION`.
   */
  readonly targetVersion?: number;
}

export type MigrateLevelErrorCode =
  | 'INVALID_LEVEL_OBJECT'
  | 'MISSING_SCHEMA_VERSION'
  | 'INVALID_SCHEMA_VERSION'
  | 'UNSUPPORTED_FUTURE_SCHEMA_VERSION'
  | 'MISSING_UPCASTER'
  | 'UPCASTER_FAILED';

export type MigrateLevelResult =
  | {
      readonly ok: true;
      readonly data: Record<string, unknown>;
      readonly migratedFromVersion: number;
      readonly migratedToVersion: number;
    }
  | {
      readonly ok: false;
      readonly code: MigrateLevelErrorCode;
      readonly message: string;
    };

export type DeserializeLevelErrorCode =
  | MigrateLevelErrorCode
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'SCHEMA_VALIDATION_FAILED';

export type DeserializeLevelResult =
  | {
      readonly ok: true;
      readonly level: LevelDefinition;
      readonly migratedFromVersion: number;
    }
  | {
      readonly ok: false;
      readonly code: DeserializeLevelErrorCode;
      readonly message: string;
      readonly issues?: ReadonlyArray<string>;
    };

/**
 * Registry of sequential schema upcasters (`v -> v + 1`) up to `CURRENT_LEVEL_SCHEMA_VERSION`.
 * Version 1 is the initial schema, so no built-in migrations are registered yet.
 */
export const LEVEL_UPCASTERS: Readonly<Record<number, LevelUpcaster>> = {};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Runs sequential schema upcasters (`v -> v + 1`) up to `targetVersion`
 * (defaults to `CURRENT_LEVEL_SCHEMA_VERSION`), never mutating `raw`.
 */
export function migrateLevel(raw: unknown, options?: MigrateLevelOptions): MigrateLevelResult {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: 'INVALID_LEVEL_OBJECT',
      message: 'Level payload must be a JSON object',
    };
  }

  const rawVersion = raw.levelSchemaVersion;
  if (rawVersion === undefined) {
    return {
      ok: false,
      code: 'MISSING_SCHEMA_VERSION',
      message: 'Missing required levelSchemaVersion field',
    };
  }
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 1) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
      message: `levelSchemaVersion must be a positive integer (got ${String(rawVersion)})`,
    };
  }

  const targetVersion = options?.targetVersion ?? CURRENT_LEVEL_SCHEMA_VERSION;
  if (!Number.isInteger(targetVersion) || targetVersion < 1) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
      message: `targetVersion must be a positive integer (got ${String(targetVersion)})`,
    };
  }

  if (rawVersion > targetVersion) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FUTURE_SCHEMA_VERSION',
      message: `Unsupported future levelSchemaVersion ${rawVersion} (maximum supported is ${targetVersion})`,
    };
  }

  const upcasters = options?.upcasters ?? LEVEL_UPCASTERS;
  let current = clonePlainValue(raw) as Record<string, unknown>;
  let currentVersion = rawVersion;

  while (currentVersion < targetVersion) {
    const upcaster = upcasters[currentVersion];
    if (typeof upcaster !== 'function') {
      return {
        ok: false,
        code: 'MISSING_UPCASTER',
        message: `No upcaster registered to migrate levelSchemaVersion ${currentVersion} -> ${currentVersion + 1}`,
      };
    }

    let next: unknown;
    try {
      next = upcaster(current);
    } catch (err) {
      return {
        ok: false,
        code: 'UPCASTER_FAILED',
        message: `Upcaster v${currentVersion} -> v${currentVersion + 1} threw: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (!isPlainObject(next) || next.levelSchemaVersion !== currentVersion + 1) {
      return {
        ok: false,
        code: 'UPCASTER_FAILED',
        message: `Upcaster v${currentVersion} -> v${currentVersion + 1} did not return a valid object with levelSchemaVersion ${currentVersion + 1}`,
      };
    }

    current = next;
    currentVersion += 1;
  }

  return {
    ok: true,
    data: current,
    migratedFromVersion: rawVersion,
    migratedToVersion: currentVersion,
  };
}

/**
 * Safely parses (if string), enforces the 256 KB UTF-8 limit, runs `migrateLevel`,
 * and validates the result against `LevelDefinitionSchema` without throwing.
 */
export function deserializeLevel(
  input: string | unknown,
  options?: MigrateLevelOptions,
): DeserializeLevelResult {
  let raw: unknown = input;

  if (typeof input === 'string') {
    const byteLength = encodeUtf8(input).byteLength;
    const maxBytes = API_PAYLOAD_LIMITS.levelJsonBytes;
    if (byteLength > maxBytes) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Level JSON payload is ${byteLength} bytes, exceeding limit of ${maxBytes} bytes`,
      };
    }

    try {
      raw = JSON.parse(input) as unknown;
    } catch (err) {
      return {
        ok: false,
        code: 'INVALID_JSON',
        message: `Malformed level JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const migrated = migrateLevel(raw, options);
  if (!migrated.ok) {
    return {
      ok: false,
      code: migrated.code,
      message: migrated.message,
    };
  }

  const parsed = LevelDefinitionSchema.safeParse(migrated.data);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'SCHEMA_VALIDATION_FAILED',
      message: 'Level failed schema validation after migration',
      issues: parsed.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
        return `${path}: ${issue.message}`;
      }),
    };
  }

  return {
    ok: true,
    level: parsed.data,
    migratedFromVersion: migrated.migratedFromVersion,
  };
}
