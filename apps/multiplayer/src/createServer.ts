import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  CloseCode,
  createEndpoint,
  createRouter,
  defineRoom,
  defineServer,
  matchMaker,
} from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  API_PAYLOAD_LIMITS,
  API_RATE_LIMITS,
  DEFAULT_MULTIPLAYER_COUNTDOWN_MS,
  DEFAULT_RECONNECTION_GRACE_SECONDS,
  ENGINE_RULES_VERSION,
  MINIBOARD_BROADCAST_INTERVAL_MS,
  MULTIPLAYER_ROOM_NAME,
  MultiplayerRoomSummarySchema,
  VerifiedLevelOptionSchema,
  type MultiplayerRoomSummary,
  type VerifiedLevelOption,
} from '@parabox/shared';
import { createMultiplayerJwtVerifier } from './auth.js';
import { buildCorsHeaders, DEFAULT_CORS_ORIGINS } from './cors.js';
import { DEFAULT_MAX_VIOLATIONS_BEFORE_DISCONNECT } from './rateLimiter.js';
import { InMemoryMultiplayerRepository } from './repositories/inMemoryRepository.js';
import { createParaboxRoomClass } from './room.js';
import type {
  MultiplayerRepository,
  MultiplayerServerHandle,
  MultiplayerServerOptions,
  ParaboxRoomMetadata,
  RoomRuntimeDeps,
} from './types.js';

const ACTIVE_DISCOVERY_PHASES = new Set(['waiting', 'countdown', 'playing']);
const ORIGINAL_CORS_DEFAULTS = { ...matchMaker.controller.DEFAULT_CORS_HEADERS };
const ORIGINAL_GET_CORS_HEADERS = matchMaker.controller.getCorsHeaders;

export function createMultiplayerServer(
  options?: MultiplayerServerOptions,
): MultiplayerServerHandle {
  const repository: MultiplayerRepository =
    options?.repository ?? new InMemoryMultiplayerRepository({ seed: true });
  const jwtVerifier =
    options?.jwtVerifier ??
    createMultiplayerJwtVerifier({
      ...(options?.jwtSecret !== undefined ? { secret: options.jwtSecret } : {}),
      ...(options?.jwksUrl !== undefined ? { jwksUrl: options.jwksUrl } : {}),
      ...(options?.clock !== undefined ? { clock: options.clock } : {}),
    });

  const clock = options?.clock ?? (() => Date.now());
  const deps: RoomRuntimeDeps = {
    repository,
    jwtVerifier,
    countdownMs: options?.countdownMs ?? DEFAULT_MULTIPLAYER_COUNTDOWN_MS,
    graceSeconds: options?.graceSeconds ?? DEFAULT_RECONNECTION_GRACE_SECONDS,
    miniBoardIntervalMs: options?.miniBoardIntervalMs ?? MINIBOARD_BROADCAST_INTERVAL_MS,
    clock,
    random: options?.random ?? Math.random,
    rateLimiter: {
      sustainedPerSec:
        options?.rateLimiter?.sustainedPerSec ?? API_RATE_LIMITS.wsSustainedMessagesPerSec,
      burstCapacity: options?.rateLimiter?.burstCapacity ?? API_RATE_LIMITS.wsBurstMessages,
      maxViolationsBeforeDisconnect:
        options?.rateLimiter?.maxViolationsBeforeDisconnect ??
        DEFAULT_MAX_VIOLATIONS_BEFORE_DISCONNECT,
    },
  };

  const allowedOrigins = new Set<string>(options?.corsOrigins ?? DEFAULT_CORS_ORIGINS);
  const allowLan = options?.corsAllowLan ?? false;

  // Strip wildcard origin from Colyseus's global CORS defaults so disallowed origins are never reflected.
  const sanitizedDefaults: typeof ORIGINAL_CORS_DEFAULTS = {
    ...ORIGINAL_CORS_DEFAULTS,
    'Access-Control-Allow-Origin': 'null',
    'Access-Control-Allow-Credentials': 'false',
  };
  matchMaker.controller.DEFAULT_CORS_HEADERS = sanitizedDefaults;
  matchMaker.controller.getCorsHeaders = (headers: Headers): Record<string, string> =>
    buildCorsHeaders(headers.get('origin'), allowedOrigins, allowLan);

  const httpServer = createServer();
  const transport = new WebSocketTransport({
    server: httpServer,
    maxPayload: API_PAYLOAD_LIMITS.defaultJsonBytes,
  });

  const routes = createRouter({
    health: createEndpoint('/health', { method: 'GET' }, async () => {
      return Response.json({
        status: 'ok',
        service: '@parabox/multiplayer',
        version: '0.1.0',
        engineRulesVersion: ENGINE_RULES_VERSION,
        storage: repository.storageKind,
      });
    }),
    levels: createEndpoint('/levels', { method: 'GET' }, async () => {
      const levels = await repository.listVerifiedLevels();
      const items: VerifiedLevelOption[] = levels.map((lvl) =>
        VerifiedLevelOptionSchema.parse({
          levelVersionId: lvl.levelVersionId,
          levelId: lvl.levelId,
          title: lvl.title,
          defaultTimeLimitMs: lvl.defaultTimeLimitMs,
        }),
      );
      return Response.json({ items });
    }),
    rooms: createEndpoint('/rooms', { method: 'GET' }, async () => {
      const cachedRooms = await matchMaker.query({ name: MULTIPLAYER_ROOM_NAME });
      const items: MultiplayerRoomSummary[] = [];

      for (const room of cachedRooms) {
        const meta = room.metadata as Partial<ParaboxRoomMetadata> | undefined;
        if (room.private === true || meta?.isPrivate === true) {
          continue;
        }
        if (!meta?.phase || !ACTIVE_DISCOVERY_PHASES.has(meta.phase)) {
          continue;
        }
        if (!meta.levelVersionId || !meta.mode || meta.maxPlayers === undefined) {
          continue;
        }
        items.push(
          MultiplayerRoomSummarySchema.parse({
            roomId: room.roomId,
            levelVersionId: meta.levelVersionId,
            mode: meta.mode,
            phase: meta.phase,
            playerCount: room.clients,
            maxPlayers: meta.maxPlayers,
            isPrivate: false,
          }),
        );
      }

      return Response.json({ items });
    }),
  });

  const ConfiguredRoom = createParaboxRoomClass(deps);
  const server = defineServer({
    transport,
    greet: options?.greet ?? false,
    gracefullyShutdown: options?.gracefullyShutdown ?? false,
    rooms: {
      [MULTIPLAYER_ROOM_NAME]: defineRoom(ConfiguredRoom),
    },
    routes,
  });

  let boundPort = 0;
  let closed = false;

  return {
    server,
    httpServer,
    async listen(port = options?.port ?? 2567, host = options?.host ?? '0.0.0.0'): Promise<number> {
      await server.listen(port, host);
      const address = httpServer.address() as AddressInfo | null;
      boundPort = address?.port ?? port;
      return boundPort;
    },
    async shutdown(): Promise<void> {
      if (closed) return;
      closed = true;

      try {
        await Promise.all(matchMaker.disconnectAll(CloseCode.SERVER_SHUTDOWN));
      } catch {
        // Rooms may already be disposed during shutdown.
      }

      try {
        if (matchMaker.state !== matchMaker.MatchMakerState.SHUTTING_DOWN) {
          await server.gracefullyShutdown(false);
        }
      } catch {
        // Ignore duplicate shutdown attempts across sequential test servers.
      }

      try {
        transport.shutdown();
      } catch {
        // Transport may already be closed.
      }

      if (httpServer.listening) {
        httpServer.closeAllConnections?.();
        await new Promise<void>((resolve) => {
          httpServer.close(() => resolve());
        });
      }

      matchMaker.controller.DEFAULT_CORS_HEADERS = { ...ORIGINAL_CORS_DEFAULTS };
      matchMaker.controller.getCorsHeaders = ORIGINAL_GET_CORS_HEADERS;

      await repository.close?.();
    },
    getPort(): number {
      const address = httpServer.address() as AddressInfo | null;
      return address?.port ?? boundPort;
    },
  };
}
