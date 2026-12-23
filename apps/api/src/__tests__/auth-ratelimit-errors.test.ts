import { describe, expect, it } from 'vitest';
import { ApiErrorResponseSchema, HealthResponseSchema } from '@parabox/shared';
import {
  InMemoryApiRepository,
  SEED_IDS,
  SlidingWindowRateLimiter,
  createApiApp,
  createJwtVerifier,
  signJwtForTests,
} from '../index.js';

const TEST_SECRET = 'unit-test-only-hs256-secret-value-0123456789';

function createTestHarness(initialMs = Date.parse('2026-12-23T12:00:00.000Z')) {
  let nowMs = initialMs;
  const clock = () => nowMs;
  const repo = new InMemoryApiRepository({ seed: true });
  const jwtVerifier = createJwtVerifier({ secret: TEST_SECRET, clock });
  const rateLimiter = new SlidingWindowRateLimiter({ clock });
  const app = createApiApp({
    repository: repo,
    jwtVerifier,
    rateLimiter,
    clock,
    corsOrigins: ['http://localhost:5173'],
    trustProxyHeaders: true,
    rateLimits: {
      publicReadPerMinByIp: 3,
      authenticatedReadPerMinByUser: 3,
    },
  });

  return {
    app,
    repo,
    advanceMs(ms: number) {
      nowMs += ms;
    },
  };
}

describe('auth, rate limiting, CORS, and standard error envelopes', () => {
  it('returns valid health response with X-Request-Id and allowlisted CORS headers', async () => {
    const { app } = createTestHarness();
    const res = await app.request('/api/v1/health', {
      headers: {
        Origin: 'http://localhost:5173',
        'X-Request-Id': 'req_custom_123',
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('X-Request-Id')).toBe('req_custom_123');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('RateLimit-Limit')).toBe('3');
    expect(res.headers.get('RateLimit-Remaining')).toBe('2');

    const json = await res.json();
    expect(HealthResponseSchema.parse(json)).toMatchObject({
      status: 'ok',
      service: 'parabox-api',
      engineRulesVersion: '1.0.0',
    });

    // Disallowed origin must not reflect Access-Control-Allow-Origin
    const badOriginRes = await app.request('/api/v1/health', {
      headers: { Origin: 'https://evil.example.invalid' },
    });
    expect(badOriginRes.headers.get('Access-Control-Allow-Origin')).toBeNull();

    // OPTIONS preflight
    const preflight = await app.request('/api/v1/health', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
  });

  it('rejects missing, invalid-signature, malformed, and expired JWTs with 401 envelope', async () => {
    const { app, advanceMs } = createTestHarness();
    const validToken = await signJwtForTests(SEED_IDS.aliceId, TEST_SECRET, {
      issuedAtSeconds: Math.floor(Date.parse('2026-12-23T12:00:00.000Z') / 1000),
      expiresIn: Math.floor(Date.parse('2026-12-23T12:01:00.000Z') / 1000),
    });
    const wrongSigToken = await signJwtForTests(SEED_IDS.aliceId, 'different-secret-key-value-999');

    // Valid token succeeds
    const okRes = await app.request('/api/v1/profiles/me', {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(okRes.status).toBe(200);

    // Missing token
    const missingRes = await app.request('/api/v1/profiles/me');
    expect(missingRes.status).toBe(401);
    const missingErr = ApiErrorResponseSchema.parse(await missingRes.json());
    expect(missingErr.error.code).toBe('UNAUTHORIZED');
    expect(missingRes.headers.get('X-Request-Id')).toBe(missingErr.error.requestId);

    // Wrong signature
    const badSigRes = await app.request('/api/v1/profiles/me', {
      headers: { Authorization: `Bearer ${wrongSigToken}` },
    });
    expect(badSigRes.status).toBe(401);
    expect(ApiErrorResponseSchema.parse(await badSigRes.json()).error.code).toBe('UNAUTHORIZED');

    // Malformed scheme
    const badSchemeRes = await app.request('/api/v1/profiles/me', {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });
    expect(badSchemeRes.status).toBe(401);

    // Expired token via deterministic clock advance
    advanceMs(65_000);
    const expiredRes = await app.request('/api/v1/profiles/me', {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(expiredRes.status).toBe(401);
    expect(ApiErrorResponseSchema.parse(await expiredRes.json()).error.code).toBe('UNAUTHORIZED');
  });

  it('rejects invalid UUID params and unknown routes with standard ApiErrorResponseSchema', async () => {
    const { app } = createTestHarness();
    const badUuidRes = await app.request('/api/v1/levels/not-a-uuid');
    expect(badUuidRes.status).toBe(400);
    const badUuidErr = ApiErrorResponseSchema.parse(await badUuidRes.json());
    expect(badUuidErr.error.code).toBe('VALIDATION_ERROR');
    expect(badUuidRes.headers.get('X-Request-Id')).toBe(badUuidErr.error.requestId);

    const notFoundRes = await app.request('/api/v1/does-not-exist');
    expect(notFoundRes.status).toBe(404);
    const notFoundErr = ApiErrorResponseSchema.parse(await notFoundRes.json());
    expect(notFoundErr.error.code).toBe('NOT_FOUND');
  });

  it('enforces sliding-window rate limits deterministically with Retry-After and RateLimit-* headers', async () => {
    const { app, advanceMs } = createTestHarness();
    const headers = { 'X-Forwarded-For': '203.0.113.10' };

    for (let i = 0; i < 3; i += 1) {
      const r = await app.request('/api/v1/health', { headers });
      expect(r.status).toBe(200);
      expect(r.headers.get('RateLimit-Remaining')).toBe(String(2 - i));
    }

    const limitedRes = await app.request('/api/v1/health', { headers });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get('RateLimit-Limit')).toBe('3');
    expect(limitedRes.headers.get('RateLimit-Remaining')).toBe('0');
    expect(Number(limitedRes.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(ApiErrorResponseSchema.parse(await limitedRes.json()).error.code).toBe('RATE_LIMITED');

    // Different IP still succeeds
    const otherIpRes = await app.request('/api/v1/health', {
      headers: { 'X-Forwarded-For': '203.0.113.11' },
    });
    expect(otherIpRes.status).toBe(200);

    // Advance past window -> original IP allowed again
    advanceMs(60_001);
    const recoveredRes = await app.request('/api/v1/health', { headers });
    expect(recoveredRes.status).toBe(200);
  });
});
