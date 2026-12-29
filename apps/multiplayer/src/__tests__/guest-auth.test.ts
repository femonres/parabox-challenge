import { Client, type Room } from '@colyseus/sdk';
import {
  GuestTokenResponseSchema,
  HealthResponseSchema,
  MULTIPLAYER_ROOM_NAME,
} from '@parabox/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createMultiplayerJwtVerifier,
  createMultiplayerServer,
  InMemoryMultiplayerRepository,
  MULTIPLAYER_SEED_IDS,
  signMultiplayerTestJwt,
  type MultiplayerServerHandle,
} from '../index.js';

const TEST_SECRET = 'guest-auth-test-only-secret-32bytes-ok!!';
const ALLOWED_LAN_ORIGIN = 'http://192.168.1.42:5173';
const DISALLOWED_ORIGIN = 'https://evil.example.com';

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 3_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

describe('Quick guest auth (JWT username claim & POST /guest-token)', () => {
  let serverHandle: MultiplayerServerHandle | null = null;
  let activeRooms: Room[] = [];
  let port = 0;

  async function bootServer(options?: {
    allowQuickGuestAuth?: boolean;
    guestJwtSecret?: string;
    useVerifierOnly?: boolean;
    clock?: () => number;
  }): Promise<void> {
    const repository = new InMemoryMultiplayerRepository({ seed: true });
    const verifier = createMultiplayerJwtVerifier({
      secret: TEST_SECRET,
      ...(options?.clock !== undefined ? { clock: options.clock } : {}),
    });

    serverHandle = createMultiplayerServer({
      repository,
      ...(options?.useVerifierOnly ? { jwtVerifier: verifier } : { jwtSecret: TEST_SECRET }),
      ...(options?.allowQuickGuestAuth !== undefined
        ? { allowQuickGuestAuth: options.allowQuickGuestAuth }
        : {}),
      ...(options?.guestJwtSecret !== undefined
        ? { guestJwtSecret: options.guestJwtSecret }
        : {}),
      ...(options?.clock !== undefined ? { clock: options.clock } : {}),
      port: 0,
      host: '127.0.0.1',
      corsOrigins: ['http://127.0.0.1:5173'],
      corsAllowLan: true,
    });
    port = await serverHandle.listen(0, '127.0.0.1');
  }

  afterEach(async () => {
    for (const room of activeRooms) {
      try {
        await room.leave(true);
      } catch {
        // Room may already be disposed.
      }
    }
    activeRooms = [];
    if (serverHandle) {
      await serverHandle.shutdown();
      serverHandle = null;
    }
  });

  it('validates optional username claim in JWT via UsernameSchema without sockets', async () => {
    const nowMs = 1_750_000_000_000;
    const verifier = createMultiplayerJwtVerifier({
      secret: TEST_SECRET,
      clock: () => nowMs,
    });

    const validToken = await signMultiplayerTestJwt(
      '11111111-1111-4111-8111-111111111111',
      TEST_SECRET,
      {
        username: 'Guest_Player-1',
        issuedAtSeconds: Math.floor(nowMs / 1000),
        expiresIn: Math.floor(nowMs / 1000) + 3600,
      },
    );
    const validUser = await verifier.verify(validToken);
    expect(validUser.username).toBe('Guest_Player-1');

    const invalidToken = await signMultiplayerTestJwt(
      '22222222-2222-4222-8222-222222222222',
      TEST_SECRET,
      {
        username: 'bad name!',
        issuedAtSeconds: Math.floor(nowMs / 1000),
        expiresIn: Math.floor(nowMs / 1000) + 3600,
      },
    );
    const invalidUser = await verifier.verify(invalidToken);
    expect(invalidUser.username).toBeUndefined();
  });

  it('is fail-closed (403) by default and reports guestAuthEnabled=false in /health', async () => {
    await bootServer();

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    const health = HealthResponseSchema.parse(await healthRes.json());
    expect(health.guestAuthEnabled).toBe(false);

    const preflightRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'OPTIONS',
      headers: {
        Origin: ALLOWED_LAN_ORIGIN,
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get('access-control-allow-origin')).toBe(ALLOWED_LAN_ORIGIN);
    expect(preflightRes.headers.get('access-control-allow-methods')).toContain('POST');

    const deniedRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ALLOWED_LAN_ORIGIN,
      },
      body: JSON.stringify({ username: 'BlockedGuest' }),
    });
    expect(deniedRes.status).toBe(403);
    expect(deniedRes.headers.get('access-control-allow-origin')).toBe(ALLOWED_LAN_ORIGIN);
    const body = (await deniedRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('returns 503 and guestAuthEnabled=false when enabled without a signing secret', async () => {
    await bootServer({
      allowQuickGuestAuth: true,
      useVerifierOnly: true,
    });

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    const health = HealthResponseSchema.parse(await healthRes.json());
    expect(health.guestAuthEnabled).toBe(false);

    const unavailableRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'NoSecretGuest' }),
    });
    expect(unavailableRes.status).toBe(503);
    const body = (await unavailableRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAVAILABLE');
  });

  it('issues a valid 24h guest JWT accepted by ParaboxRoom.onAuth with visible username', async () => {
    await bootServer({ allowQuickGuestAuth: true });

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    const health = HealthResponseSchema.parse(await healthRes.json());
    expect(health.guestAuthEnabled).toBe(true);

    const requestedClientId = '99999999-9999-4999-8999-999999999901';
    const tokenRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ALLOWED_LAN_ORIGIN,
      },
      body: JSON.stringify({ username: 'LanGuest_01', clientId: requestedClientId }),
    });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get('access-control-allow-origin')).toBe(ALLOWED_LAN_ORIGIN);
    expect(tokenRes.headers.get('cache-control')).toBe('no-store');

    const guest = GuestTokenResponseSchema.parse(await tokenRes.json());
    expect(guest.userId).toBe(requestedClientId);
    expect(guest.username).toBe('LanGuest_01');
    expect(guest.expiresInSeconds).toBe(86_400);

    const disallowedRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: DISALLOWED_ORIGIN,
      },
      body: JSON.stringify({ username: 'LanGuest_02' }),
    });
    expect(disallowedRes.status).toBe(200);
    expect(disallowedRes.headers.get('access-control-allow-origin')).toBe('null');
    expect(disallowedRes.headers.get('access-control-allow-credentials')).toBe('false');

    const client = new Client(`http://127.0.0.1:${port}`);
    client.auth.token = guest.token;
    const room = await client.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
    });
    activeRooms.push(room);

    await waitFor(
      () => {
        const players = (room.state as { players?: Map<string, { userId: string; username: string }> })
          .players;
        if (!players) return false;
        for (const player of players.values()) {
          if (player.userId === guest.userId && player.username === 'LanGuest_01') {
            return true;
          }
        }
        return false;
      },
      'guest username replicated in room.state.players',
    );
  });

  it('rejects invalid payloads (400), oversized bodies (413), and unsupported methods (405)', async () => {
    await bootServer({ allowQuickGuestAuth: true });

    const invalidCases = [
      '{not-json',
      JSON.stringify({ username: 'ab' }),
      JSON.stringify({ username: 'bad name!' }),
      JSON.stringify({ username: 'ValidUser', extraField: true }),
      JSON.stringify({ username: 'ValidUser', clientId: 'not-a-uuid' }),
    ];

    for (const payload of invalidCases) {
      const res = await fetch(`http://127.0.0.1:${port}/guest-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      expect(res.status).toBe(400);
    }

    const oversizedRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ValidUser', padding: 'x'.repeat(5_000) }),
    });
    expect(oversizedRes.status).toBe(413);

    const getRes = await fetch(`http://127.0.0.1:${port}/guest-token`, { method: 'GET' });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST, OPTIONS');
  });

  it('enforces per-IP rate limit of 15 req/min with 429 and Retry-After', async () => {
    let nowMs = 1_750_000_000_000;
    await bootServer({
      allowQuickGuestAuth: true,
      clock: () => nowMs,
    });

    for (let i = 0; i < 15; i += 1) {
      const res = await fetch(`http://127.0.0.1:${port}/guest-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `Guest_${i}` }),
      });
      expect(res.status).toBe(200);
    }

    const limitedRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Guest_Blocked' }),
    });
    expect(limitedRes.status).toBe(429);
    const retryAfter = Number(limitedRes.headers.get('retry-after'));
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);

    nowMs += 60_000;
    const recoveredRes = await fetch(`http://127.0.0.1:${port}/guest-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Guest_Recovered' }),
    });
    expect(recoveredRes.status).toBe(200);
  });
});
