import { serve } from '@hono/node-server';
import { createApiApp } from './app.js';
import { createJwtVerifier } from './auth.js';
import { InMemoryApiRepository } from './repository/inMemoryRepository.js';
import { PostgresApiRepository } from './repository/postgresRepository.js';
import type { ApiRepository } from './repository/types.js';

function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') {
    return ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:4173'];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function main(): void {
  const portRaw = process.env['API_PORT'] ?? '3001';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid API_PORT value: "${portRaw}"`);
  }

  const storageMode = (process.env['API_STORAGE'] ?? 'memory').trim().toLowerCase();
  let repository: ApiRepository;
  if (storageMode === 'postgres') {
    const databaseUrl = process.env['DATABASE_URL'];
    if (!databaseUrl || databaseUrl.trim() === '') {
      throw new Error('DATABASE_URL is required when API_STORAGE=postgres');
    }
    repository = new PostgresApiRepository(databaseUrl);
  } else if (storageMode === 'memory') {
    repository = new InMemoryApiRepository({ seed: true });
  } else {
    throw new Error(`Unsupported API_STORAGE mode: "${storageMode}" (expected "memory" or "postgres")`);
  }

  const jwtSecret = process.env['SUPABASE_JWT_SECRET'];
  const jwksUrl = process.env['SUPABASE_JWKS_URL'];
  const jwtVerifier = createJwtVerifier({
    ...(jwtSecret ? { secret: jwtSecret } : {}),
    ...(jwksUrl ? { jwksUrl } : {}),
  });

  const trustProxyHeaders = process.env['TRUST_PROXY_HEADERS'] === 'true';
  const replayCompressionRaw = process.env['REPLAY_COMPRESSION']?.trim().toLowerCase();
  const replayCompression = replayCompressionRaw === 'zstd' ? 'zstd' : 'gzip';

  const app = createApiApp({
    repository,
    jwtVerifier,
    corsOrigins: parseCorsOrigins(process.env['CORS_ORIGINS']),
    trustProxyHeaders,
    replayCompression,
  });

  const server = serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(
        `[parabox-api] listening on http://localhost:${info.port}/api/v1 (storage=${storageMode}, codec=${replayCompression})`,
      );
    },
  );

  const shutdown = (): void => {
    server.close(() => {
      const closePromise = repository.close?.();
      if (closePromise) {
        void closePromise.finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
