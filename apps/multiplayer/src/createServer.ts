import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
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
  GuestTokenRequestSchema,
  GuestTokenResponseSchema,
  MINIBOARD_BROADCAST_INTERVAL_MS,
  MULTIPLAYER_ROOM_NAME,
  MultiplayerRoomSummarySchema,
  VerifiedLevelOptionSchema,
  type MultiplayerRoomSummary,
  type VerifiedLevelOption,
} from '@parabox/shared';
import { createMultiplayerJwtVerifier, signMultiplayerTestJwt } from './auth.js';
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
const MAX_GUEST_TOKEN_BODY_BYTES = 4_096;
const GUEST_TOKEN_RATE_LIMIT_MAX = 15;
const GUEST_TOKEN_RATE_LIMIT_WINDOW_MS = 60_000;
const GUEST_TOKEN_EXPIRES_IN_SECONDS = 86_400;

type HttpRequestListener = (req: IncomingMessage, res: ServerResponse) => void;

interface IpRateBucket {
  count: number;
  resetAtMs: number;
}

class IpFixedWindowRateLimiter {
  private readonly buckets = new Map<string, IpRateBucket>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly clock: () => number,
    private readonly maxTrackedIps = 10_000,
  ) {}

  consume(ip: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = this.clock();
    if (this.buckets.size >= this.maxTrackedIps) {
      this.prune(now);
    }

    const existing = this.buckets.get(ip);
    if (!existing || now >= existing.resetAtMs) {
      if (!existing && this.buckets.size >= this.maxTrackedIps) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(this.windowMs / 1000)),
        };
      }
      this.buckets.set(ip, {
        count: 1,
        resetAtMs: now + this.windowMs,
      });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (existing.count >= this.maxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000)),
      };
    }

    existing.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  clear(): void {
    this.buckets.clear();
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAtMs) {
        this.buckets.delete(key);
      }
    }
  }
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body exceeds maximum allowed size');
    this.name = 'PayloadTooLargeError';
  }
}

function normalizeClientIp(remoteAddress: string | undefined): string {
  if (!remoteAddress) return 'unknown';
  return remoteAddress.startsWith('::ffff:') ? remoteAddress.slice(7) : remoteAddress;
}

function extractPathname(rawUrl: string | undefined): string {
  try {
    return new URL(rawUrl ?? '/', 'http://localhost').pathname;
  } catch {
    return '';
  }
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string>,
): void {
  if (res.writableEnded || res.headersSent) {
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readBoundedBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  const rawContentLength = req.headers['content-length'];
  if (typeof rawContentLength === 'string') {
    const parsedLength = Number(rawContentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      req.resume();
      throw new PayloadTooLargeError();
    }
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finishError = (err: Error): void => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.resume();
        finishError(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err: Error) => {
      finishError(err);
    });

    req.on('aborted', () => {
      finishError(new Error('Request aborted'));
    });
  });
}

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
  const allowQuickGuestAuth = options?.allowQuickGuestAuth ?? false;
  const rawGuestSecret = options?.guestJwtSecret ?? options?.jwtSecret;
  const effectiveGuestSecret =
    typeof rawGuestSecret === 'string' && rawGuestSecret.trim().length > 0
      ? rawGuestSecret
      : undefined;
  const guestAuthEnabled = Boolean(allowQuickGuestAuth && effectiveGuestSecret);
  const guestRateLimiter = new IpFixedWindowRateLimiter(
    GUEST_TOKEN_RATE_LIMIT_MAX,
    GUEST_TOKEN_RATE_LIMIT_WINDOW_MS,
    clock,
  );

  // Strip wildcard origin from Colyseus's global CORS defaults so disallowed origins are never reflected.
  const sanitizedDefaults: typeof ORIGINAL_CORS_DEFAULTS = {
    ...ORIGINAL_CORS_DEFAULTS,
    'Access-Control-Allow-Origin': 'null',
    'Access-Control-Allow-Credentials': 'false',
  };
  matchMaker.controller.DEFAULT_CORS_HEADERS = sanitizedDefaults;
  matchMaker.controller.getCorsHeaders = (headers: Headers): Record<string, string> =>
    buildCorsHeaders(headers.get('origin'), allowedOrigins, allowLan);

  const handleGuestTokenRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : null;
    const corsHeaders = buildCorsHeaders(originHeader, allowedOrigins, allowLan);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Headers':
          'Origin, X-Requested-With, Content-Type, Accept, Authorization',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Max-Age': '2592000',
        ...corsHeaders,
      });
      res.end();
      return;
    }

    if (req.method !== 'POST') {
      sendJson(
        res,
        405,
        { error: { code: 'VALIDATION_ERROR', message: 'Method not allowed' } },
        { ...corsHeaders, Allow: 'POST, OPTIONS' },
      );
      return;
    }

    if (!allowQuickGuestAuth) {
      sendJson(
        res,
        403,
        { error: { code: 'FORBIDDEN', message: 'Quick guest authentication is disabled' } },
        corsHeaders,
      );
      return;
    }

    if (!effectiveGuestSecret) {
      sendJson(
        res,
        503,
        { error: { code: 'UNAVAILABLE', message: 'Quick guest authentication is unavailable' } },
        corsHeaders,
      );
      return;
    }

    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    const rateResult = guestRateLimiter.consume(clientIp);
    if (!rateResult.allowed) {
      sendJson(
        res,
        429,
        { error: { code: 'RATE_LIMITED', message: 'Too many guest token requests' } },
        { ...corsHeaders, 'Retry-After': String(rateResult.retryAfterSeconds) },
      );
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readBoundedBody(req, MAX_GUEST_TOKEN_BODY_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(
          res,
          413,
          {
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: `Request body exceeds ${MAX_GUEST_TOKEN_BODY_BYTES} bytes`,
            },
          },
          corsHeaders,
        );
        return;
      }
      sendJson(
        res,
        400,
        { error: { code: 'VALIDATION_ERROR', message: 'Failed to read request body' } },
        corsHeaders,
      );
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      sendJson(
        res,
        400,
        { error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' } },
        corsHeaders,
      );
      return;
    }

    const validation = GuestTokenRequestSchema.safeParse(parsedJson);
    if (!validation.success) {
      sendJson(
        res,
        400,
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid guest token request payload' } },
        corsHeaders,
      );
      return;
    }

    const userId = validation.data.clientId ?? randomUUID();
    const { username } = validation.data;
    const issuedAtSeconds = Math.floor(clock() / 1000);
    const token = await signMultiplayerTestJwt(userId, effectiveGuestSecret, {
      username,
      expiresIn: issuedAtSeconds + GUEST_TOKEN_EXPIRES_IN_SECONDS,
      role: 'authenticated',
      issuedAtSeconds,
    });

    const responseBody = GuestTokenResponseSchema.parse({
      token,
      userId,
      username,
      expiresInSeconds: GUEST_TOKEN_EXPIRES_IN_SECONDS,
    });
    sendJson(res, 200, responseBody, corsHeaders);
  };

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
        guestAuthEnabled,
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
  let guestRouteAttached = false;

  const attachGuestTokenInterceptor = (): void => {
    if (guestRouteAttached) return;
    guestRouteAttached = true;

    const existingListeners = httpServer.listeners('request') as HttpRequestListener[];
    httpServer.removeAllListeners('request');
    httpServer.on('request', (req: IncomingMessage, res: ServerResponse) => {
      if (extractPathname(req.url) === '/guest-token') {
        void handleGuestTokenRequest(req, res).catch(() => {
          const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : null;
          sendJson(
            res,
            500,
            { error: { code: 'INTERNAL_ERROR', message: 'Failed to issue guest token' } },
            buildCorsHeaders(originHeader, allowedOrigins, allowLan),
          );
        });
        return;
      }

      for (const listener of existingListeners) {
        listener.call(httpServer, req, res);
      }
    });
  };

  return {
    server,
    httpServer,
    async listen(port = options?.port ?? 2567, host = options?.host ?? '0.0.0.0'): Promise<number> {
      await server.listen(port, host);
      attachGuestTokenInterceptor();
      const address = httpServer.address() as AddressInfo | null;
      boundPort = address?.port ?? port;
      return boundPort;
    },
    async shutdown(): Promise<void> {
      if (closed) return;
      closed = true;
      guestRateLimiter.clear();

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
