import { serve } from '@hono/node-server';
import { createApiApp } from './app.js';
import { createJwtVerifier } from './auth.js';
import { resolveServerConfig } from './config.js';
import { InMemoryApiRepository } from './repository/inMemoryRepository.js';
import { PostgresApiRepository } from './repository/postgresRepository.js';
import type { ApiRepository } from './repository/types.js';

function main(): void {
  const config = resolveServerConfig(process.env);

  const repository: ApiRepository =
    config.storageMode === 'postgres'
      ? new PostgresApiRepository(config.databaseUrl!)
      : new InMemoryApiRepository({ seed: true });

  const jwtVerifier = createJwtVerifier({
    ...(config.jwtSecret ? { secret: config.jwtSecret } : {}),
    ...(config.jwksUrl ? { jwksUrl: config.jwksUrl } : {}),
  });

  const app = createApiApp({
    repository,
    jwtVerifier,
    corsOrigins: config.corsOrigins,
    allowLanCors: config.corsAllowLan,
    trustProxyHeaders: config.trustProxyHeaders,
    replayCompression: config.replayCompression,
    allowQuickGuestAuth: config.allowQuickGuestAuth,
    ...(config.jwtSecret !== undefined ? { guestJwtSecret: config.jwtSecret } : {}),
  });

  const server = serve(
    {
      fetch: app.fetch,
      hostname: config.host,
      port: config.port,
    },
    (info) => {
      console.log(
        `[parabox-api] listening on http://localhost:${info.port}/api/v1 ` +
          `(hostname=${config.host}, storage=${config.storageMode}, codec=${config.replayCompression}, corsAllowLan=${config.corsAllowLan}, guestAuth=${config.allowQuickGuestAuth && Boolean(config.jwtSecret)})`,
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
