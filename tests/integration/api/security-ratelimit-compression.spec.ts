import { gzipSync, zstdCompressSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { API_PAYLOAD_LIMITS, ApiErrorResponseSchema, ENGINE_RULES_VERSION, HealthResponseSchema } from '@parabox/shared';
import { SEED_IDS, decompressReplayPayload, signJwtForTests } from '@parabox/api';
import {
  buildPushPuzzleDefinition,
  createApiTestHarness,
  type ApiHarnessOptions,
  type ApiTestHarness,
} from './harness.js';

describe('API Security, Boundary JWT Auth, Rate Limiting (API-03), Compression/Zip Bombs & CORS', () => {
  const activeHarnesses: ApiTestHarness[] = [];

  const createHarness = (options?: ApiHarnessOptions): ApiTestHarness => {
    const harness = createApiTestHarness('in-memory', options);
    activeHarnesses.push(harness);
    return harness;
  };

  afterEach(async () => {
    while (activeHarnesses.length > 0) {
      const harness = activeHarnesses.pop();
      if (harness) {
        await harness.close();
      }
    }
  });

  it('rejects missing, malformed, expired, and wrong-secret JWTs on protected and optional-auth routes', async () => {
    const harness = createHarness();
    const { app } = harness;

    const validToken = await harness.mintToken(SEED_IDS.aliceId, {
      issuedAtSeconds: Math.floor(harness.nowMs() / 1000),
      expiresIn: Math.floor(harness.nowMs() / 1000) + 60,
    });
    const wrongSecretToken = await signJwtForTests(
      SEED_IDS.aliceId,
      'incorrect-signing-secret-9876543210',
    );

    // Sanity check: valid token passes protected & optional routes
    expect(
      (
        await app.request('/api/v1/profiles/me', {
          headers: { Authorization: `Bearer ${validToken}` },
        })
      ).status,
    ).toBe(200);

    // Protected route rejections
    for (const headers of [
      undefined,
      { Authorization: 'Bearer not-a-jwt' },
      { Authorization: 'Basic dXNlcjpwYXNz' },
      { Authorization: `Bearer ${wrongSecretToken}` },
    ]) {
      const res = await app.request('/api/v1/profiles/me', headers ? { headers } : undefined);
      expect(res.status).toBe(401);
      const err = ApiErrorResponseSchema.parse(await res.json());
      expect(err.error.code).toBe('UNAUTHORIZED');
      expect(res.headers.get('X-Request-Id')).toBe(err.error.requestId);
    }

    // Optional-auth routes MUST NOT silently downgrade invalid Authorization headers to anonymous
    for (const path of ['/api/v1/health', '/api/v1/levels', '/api/v1/challenges/daily/today']) {
      for (const badAuth of ['Bearer malformed.jwt.token', `Bearer ${wrongSecretToken}`]) {
        const res = await app.request(path, {
          headers: { Authorization: badAuth },
        });
        expect(res.status).toBe(401);
        expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe('UNAUTHORIZED');
      }
    }

    // Advance deterministic clock past JWT expiration
    harness.advanceMs(65_000);
    const expiredProtected = await app.request('/api/v1/profiles/me', {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(expiredProtected.status).toBe(401);

    const expiredOptional = await app.request('/api/v1/levels', {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(expiredOptional.status).toBe(401);
  });

  it('enforces multi-layer rate limits (user + IP) on solution submissions and challenge joins with 429 headers', async () => {
    const harness = createHarness({
      rateLimits: {
        submitSolutionPerMinByUser: 2,
        submitSolutionPerMinByIp: 3,
        joinPrivateChallengePerMin: 2,
      },
    });
    const { app } = harness;
    const aliceToken = await harness.mintToken(SEED_IDS.aliceId);
    const bobToken = await harness.mintToken(SEED_IDS.bobId);
    const carolToken = await harness.mintToken(SEED_IDS.carolId);

    const sendSolutionProbe = (token: string, ip: string) =>
      app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify({}),
      });

    // User layer: Alice allowed twice from distinct IPs, 3rd hits user limit (limit=2)
    const r1 = await sendSolutionProbe(aliceToken, '198.51.100.1');
    expect(r1.status).toBe(400);
    expect(r1.headers.get('RateLimit-Limit')).toBe('2');
    expect(r1.headers.get('RateLimit-Remaining')).toBe('1');

    const r2 = await sendSolutionProbe(aliceToken, '198.51.100.2');
    expect(r2.status).toBe(400);
    expect(r2.headers.get('RateLimit-Remaining')).toBe('0');

    const r3 = await sendSolutionProbe(aliceToken, '198.51.100.3');
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(r3.headers.get('RateLimit-Limit')).toBe('2');
    expect(r3.headers.get('RateLimit-Remaining')).toBe('0');
    expect(r3.headers.get('RateLimit-Reset')).toBeTruthy();
    const r3Err = ApiErrorResponseSchema.parse(await r3.json());
    expect(r3Err.error.code).toBe('RATE_LIMITED');
    expect(r3.headers.get('X-Request-Id')).toBe(r3Err.error.requestId);

    // IP layer: Bob (2x) + Carol (1x) fill shared IP limit=3; 4th request from same IP hits 429
    expect((await sendSolutionProbe(bobToken, '203.0.113.9')).status).toBe(400);
    expect((await sendSolutionProbe(bobToken, '203.0.113.9')).status).toBe(400);
    expect((await sendSolutionProbe(carolToken, '203.0.113.9')).status).toBe(400);
    const ipBlocked = await sendSolutionProbe(carolToken, '203.0.113.9');
    expect(ipBlocked.status).toBe(429);
    expect(Number(ipBlocked.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(ipBlocked.headers.get('RateLimit-Limit')).toBe('3');
    expect(ApiErrorResponseSchema.parse(await ipBlocked.json()).error.code).toBe('RATE_LIMITED');

    // Join private challenge brute-force limit (limit=2)
    const join1 = await app.request(`/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'X-Forwarded-For': '192.0.2.50' },
    });
    expect(join1.status).toBe(200);

    const join2 = await app.request(`/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'X-Forwarded-For': '192.0.2.50' },
    });
    expect(join2.status).toBe(200);

    const join3 = await app.request(`/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'X-Forwarded-For': '192.0.2.50' },
    });
    expect(join3.status).toBe(429);
    expect(Number(join3.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(join3.headers.get('RateLimit-Limit')).toBe('2');
    expect(join3.headers.get('RateLimit-Remaining')).toBe('0');
    expect(ApiErrorResponseSchema.parse(await join3.json()).error.code).toBe('RATE_LIMITED');

    // Window resets after advancing 60 seconds
    harness.advanceMs(60_000);
    const afterReset = await app.request(
      `/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${carolToken}`, 'X-Forwarded-For': '192.0.2.50' },
      },
    );
    expect(afterReset.status).toBe(200);
  });

  it('blocks gzip/zstd zip bombs (> 2 MB), oversized compressed (> 512 KB), > 16 KB standard JSON, and > 256 KB level JSON with 413', async () => {
    const harness = createHarness();
    const { app } = harness;
    const aliceToken = await harness.mintToken(SEED_IDS.aliceId);

    // 1. Gzip & zstd zip bombs (> 2 MB decompressed while < 512 KB compressed)
    const bombSource = Buffer.alloc(API_PAYLOAD_LIMITS.replayUncompressedBytes + 512 * 1024, 0x41);
    const gzipBomb = gzipSync(bombSource);
    const zstdBomb = zstdCompressSync(bombSource);
    expect(gzipBomb.byteLength).toBeLessThan(API_PAYLOAD_LIMITS.replayCompressedBytes);
    expect(zstdBomb.byteLength).toBeLessThan(API_PAYLOAD_LIMITS.replayCompressedBytes);

    await expect(decompressReplayPayload(gzipBomb, 'gzip')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
    await expect(decompressReplayPayload(zstdBomb, 'zstd')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });

    for (const [encoding, payload] of [
      ['gzip', gzipBomb],
      ['zstd', zstdBomb],
    ] as const) {
      const res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
          'Content-Encoding': encoding,
        },
        body: payload,
      });
      expect(res.status).toBe(413);
      expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
    }

    // 2. Oversized compressed payload > 512 KB -> 413
    const oversizedCompressed = Buffer.alloc(API_PAYLOAD_LIMITS.replayCompressedBytes + 128, 0x5a);
    for (const encoding of ['gzip', 'zstd'] as const) {
      const res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
          'Content-Encoding': encoding,
        },
        body: oversizedCompressed,
      });
      expect(res.status).toBe(413);
      expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
    }

    // 3. Standard JSON endpoint > 16 KB -> 413
    const oversizedProfileBody = JSON.stringify({
      username: 'a'.repeat(API_PAYLOAD_LIMITS.defaultJsonBytes + 256),
    });
    const profileTooLargeRes = await app.request('/api/v1/profiles/me', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
      },
      body: oversizedProfileBody,
    });
    expect(profileTooLargeRes.status).toBe(413);
    expect(ApiErrorResponseSchema.parse(await profileTooLargeRes.json()).error.code).toBe(
      'PAYLOAD_TOO_LARGE',
    );

    // 4. Level JSON endpoint > 256 KB -> 413
    const baseLevel = buildPushPuzzleDefinition('oversized-level', 'community');
    const oversizedLevelBody = JSON.stringify({
      title: 'Oversized Level',
      visibility: 'private',
      definition: {
        ...baseLevel,
        title: 'x'.repeat(API_PAYLOAD_LIMITS.levelJsonBytes + 1024),
      },
    });
    const levelTooLargeRes = await app.request('/api/v1/levels', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
      },
      body: oversizedLevelBody,
    });
    expect(levelTooLargeRes.status).toBe(413);
    expect(ApiErrorResponseSchema.parse(await levelTooLargeRes.json()).error.code).toBe(
      'PAYLOAD_TOO_LARGE',
    );
  });

  it('enforces allowlisted CORS origins on GET and OPTIONS preflight requests', async () => {
    const harness = createHarness({
      corsOrigins: ['http://127.0.0.1:4173'],
    });
    const { app } = harness;

    const allowedGet = await app.request('/api/v1/health', {
      headers: { Origin: 'http://127.0.0.1:4173' },
    });
    expect(allowedGet.status).toBe(200);
    expect(allowedGet.headers.get('Access-Control-Allow-Origin')).toBe('http://127.0.0.1:4173');
    expect(ENGINE_RULES_VERSION).toBe('3.0.0');
    expect(HealthResponseSchema.parse(await allowedGet.json()).engineRulesVersion).toBe(
      ENGINE_RULES_VERSION,
    );

    const allowedPreflight = await app.request('/api/v1/levels', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:4173',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://127.0.0.1:4173',
    );

    const rejectedGet = await app.request('/api/v1/health', {
      headers: { Origin: 'https://malicious.example.invalid' },
    });
    expect(rejectedGet.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const rejectedPreflight = await app.request('/api/v1/levels', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://malicious.example.invalid',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(rejectedPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
