import {
  DEFAULT_MULTIPLAYER_COUNTDOWN_MS,
  DEFAULT_RECONNECTION_GRACE_SECONDS,
} from '@parabox/shared';
import { createMultiplayerJwtVerifier } from './auth.js';
import { parseCorsOrigins } from './cors.js';
import { createMultiplayerServer } from './createServer.js';
import { InMemoryMultiplayerRepository } from './repositories/inMemoryRepository.js';
import { PostgresMultiplayerRepository } from './repositories/postgresRepository.js';
import type { MultiplayerRepository } from './types.js';

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid ${name} value: "${raw}" (expected positive integer)`);
  }
  return parsed;
}

function parseNonNegativeIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid ${name} value: "${raw}" (expected non-negative integer)`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const host = process.env['MULTIPLAYER_HOST']?.trim() || '0.0.0.0';
  const port = parsePositiveIntEnv('MULTIPLAYER_PORT', 2567);
  if (port > 65535) {
    throw new Error(`Invalid MULTIPLAYER_PORT value: "${port}" (expected 1..65535)`);
  }

  const jwtSecret = process.env['SUPABASE_JWT_SECRET']?.trim();
  const jwksUrl = process.env['SUPABASE_JWKS_URL']?.trim();
  if (!jwtSecret && !jwksUrl) {
    console.error(
      '[parabox-multiplayer] Missing JWT verification config: copy .env.example to .env and set SUPABASE_JWT_SECRET (or SUPABASE_JWKS_URL). Refusing to start fail-open.',
    );
    process.exit(1);
  }

  const storageMode = (process.env['MULTIPLAYER_STORAGE'] ?? 'memory').trim().toLowerCase();
  let repository: MultiplayerRepository;
  if (storageMode === 'postgres') {
    const databaseUrl = process.env['DATABASE_URL']?.trim();
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required when MULTIPLAYER_STORAGE=postgres');
    }
    repository = new PostgresMultiplayerRepository(databaseUrl);
  } else if (storageMode === 'memory') {
    repository = new InMemoryMultiplayerRepository({ seed: true });
  } else {
    throw new Error(
      `Unsupported MULTIPLAYER_STORAGE mode: "${storageMode}" (expected "memory" or "postgres")`,
    );
  }

  const jwtVerifier = createMultiplayerJwtVerifier({
    ...(jwtSecret ? { secret: jwtSecret } : {}),
    ...(jwksUrl ? { jwksUrl } : {}),
  });

  const corsOrigins = parseCorsOrigins(process.env['CORS_ORIGINS']);
  const corsAllowLan = process.env['CORS_ALLOW_LAN'] === 'true';
  const allowQuickGuestAuth = process.env['ALLOW_QUICK_GUEST_AUTH'] === 'true';
  const graceSeconds = parsePositiveIntEnv(
    'MULTIPLAYER_GRACE_SECONDS',
    DEFAULT_RECONNECTION_GRACE_SECONDS,
  );
  const countdownMs = parseNonNegativeIntEnv(
    'MULTIPLAYER_COUNTDOWN_MS',
    DEFAULT_MULTIPLAYER_COUNTDOWN_MS,
  );

  const handle = createMultiplayerServer({
    repository,
    jwtVerifier,
    allowQuickGuestAuth,
    ...(jwtSecret ? { guestJwtSecret: jwtSecret } : {}),
    corsOrigins,
    corsAllowLan,
    graceSeconds,
    countdownMs,
    greet: false,
    gracefullyShutdown: false,
  });

  const boundPort = await handle.listen(port, host);
  console.log(
    `[parabox-multiplayer] listening on http://${host}:${boundPort} (storage=${storageMode}, corsAllowLan=${corsAllowLan}, guestAuthEnabled=${Boolean(allowQuickGuestAuth && jwtSecret)})`,
  );

  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    void handle
      .shutdown()
      .then(() => process.exit(0))
      .catch((err: unknown) => {
        console.error('[parabox-multiplayer] error during shutdown:', err);
        process.exit(1);
      });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
