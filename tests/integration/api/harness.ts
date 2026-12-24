import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type LevelCategory,
  type LevelDefinition,
  type ReplayCompressionCodec,
  type SolvabilityStatus,
} from '@parabox/shared';
import {
  InMemoryApiRepository,
  PostgresApiRepository,
  SlidingWindowRateLimiter,
  createApiApp,
  createJwtVerifier,
  signJwtForTests,
  type ApiRepository,
  type RateLimitsConfig,
  type SignTestJwtOptions,
} from '@parabox/api';

export type ApiTestBackend = 'in-memory' | 'postgres';
export type ApiAppInstance = ReturnType<typeof createApiApp>;

export const QA_JWT_SECRET = 'qa-integration-test-only-hs256-secret-0123456789';
export const DEFAULT_QA_CLOCK_ISO = '2026-12-23T12:00:00.000Z';

function resolveTestDatabaseUrl(): string | undefined {
  const url = (
    process.env['PARABOX_TEST_DATABASE_URL'] ?? process.env['TEST_DATABASE_URL']
  )?.trim();
  return url && url.length > 0 ? url : undefined;
}

export function getConfiguredBackends(): ReadonlyArray<ApiTestBackend> {
  return resolveTestDatabaseUrl() !== undefined ? ['in-memory', 'postgres'] : ['in-memory'];
}

export interface ApiHarnessOptions {
  readonly initialIso?: string;
  readonly corsOrigins?: ReadonlyArray<string>;
  readonly rateLimits?: Partial<RateLimitsConfig>;
  readonly replayCompression?: ReplayCompressionCodec;
  readonly trustProxyHeaders?: boolean;
}

export interface ApiTestHarness {
  readonly backend: ApiTestBackend;
  readonly app: ApiAppInstance;
  readonly repository: ApiRepository;
  readonly clock: () => number;
  nowMs(): number;
  setIso(iso: string): void;
  advanceMs(ms: number): void;
  mintToken(userId: string, options?: SignTestJwtOptions): Promise<string>;
  close(): Promise<void>;
}

export function createApiTestHarness(
  backend: ApiTestBackend,
  options?: ApiHarnessOptions,
): ApiTestHarness {
  let currentMs = Date.parse(options?.initialIso ?? DEFAULT_QA_CLOCK_ISO);
  const clock = (): number => currentMs;

  let repository: ApiRepository;
  let pgRepo: PostgresApiRepository | null = null;

  if (backend === 'postgres') {
    const dbUrl = resolveTestDatabaseUrl();
    if (!dbUrl) {
      throw new Error(
        'PARABOX_TEST_DATABASE_URL (or TEST_DATABASE_URL) must be set when creating a postgres test harness',
      );
    }
    pgRepo = new PostgresApiRepository(dbUrl);
    repository = pgRepo;
  } else {
    repository = new InMemoryApiRepository({ seed: true });
  }

  const jwtVerifier = createJwtVerifier({ secret: QA_JWT_SECRET, clock });
  const rateLimiter = new SlidingWindowRateLimiter({ clock });

  const app = createApiApp({
    repository,
    jwtVerifier,
    rateLimiter,
    clock,
    ...(options?.corsOrigins !== undefined ? { corsOrigins: options.corsOrigins } : {}),
    ...(options?.rateLimits !== undefined ? { rateLimits: options.rateLimits } : {}),
    ...(options?.replayCompression !== undefined
      ? { replayCompression: options.replayCompression }
      : {}),
    trustProxyHeaders: options?.trustProxyHeaders ?? true,
  });

  return {
    backend,
    app,
    repository,
    clock,
    nowMs: (): number => currentMs,
    setIso: (iso: string): void => {
      currentMs = Date.parse(iso);
    },
    advanceMs: (ms: number): void => {
      currentMs += ms;
    },
    mintToken: (userId: string, tokenOptions?: SignTestJwtOptions): Promise<string> => {
      const iat = tokenOptions?.issuedAtSeconds ?? Math.floor(currentMs / 1000);
      const exp = tokenOptions?.expiresIn ?? iat + 3_600;
      return signJwtForTests(userId, QA_JWT_SECRET, {
        ...tokenOptions,
        issuedAtSeconds: iat,
        expiresIn: exp,
      });
    },
    close: async (): Promise<void> => {
      if (pgRepo !== null) {
        await pgRepo.close();
      }
    },
  };
}

/**
 * Builds a deterministic 5x5 push puzzle solved in 1 move (`RIGHT`), or 3 moves (`UP, DOWN, RIGHT`),
 * or 5 moves (`UP, DOWN, UP, DOWN, RIGHT`).
 */
export function buildPushPuzzleDefinition(
  levelId: string,
  category: LevelCategory,
  solvabilityStatus: SolvabilityStatus = 'unverified',
): LevelDefinition {
  return {
    levelId,
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: `QA Puzzle ${levelId}`,
    category,
    solvabilityStatus,
    defaultTimeLimitMs: 120_000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        walls: [],
        goals: [
          {
            goalId: 'goal-box-1',
            position: { x: 3, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          {
            goalId: 'goal-player-1',
            position: { x: 2, y: 2 },
            kind: 'player',
            requiredColor: null,
            required: true,
          },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      {
        entityId: 'player-1',
        kind: 'player',
        spaceId: 'root',
        position: { x: 1, y: 2 },
      },
      {
        entityId: 'box-1',
        kind: 'solid_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
      },
    ],
  };
}
