import { describe, expect, it } from 'vitest';
import {
  InMemoryApiRepository,
  SEED_IDS,
  createApiApp,
  createJwtVerifier,
  isAllowedCorsOrigin,
  isPrivateLanHostname,
  mintDevJwtFromArgs,
  resolveServerConfig,
} from '../index.js';

const TEST_SECRET = 'dev-ergonomics-test-hs256-secret-0123456789';

describe('dev ergonomics, LAN CORS, server config, and dev:token CLI helper', () => {
  it('validates private LAN hostnames strictly', () => {
    expect(isPrivateLanHostname('localhost')).toBe(true);
    expect(isPrivateLanHostname('127.0.0.1')).toBe(true);
    expect(isPrivateLanHostname('10.0.0.1')).toBe(true);
    expect(isPrivateLanHostname('10.255.255.254')).toBe(true);
    expect(isPrivateLanHostname('172.16.0.1')).toBe(true);
    expect(isPrivateLanHostname('172.31.255.255')).toBe(true);
    expect(isPrivateLanHostname('192.168.0.10')).toBe(true);
    expect(isPrivateLanHostname('parabox-dev.local')).toBe(true);
    expect(isPrivateLanHostname('My-Mac.LOCAL')).toBe(true);

    expect(isPrivateLanHostname('172.15.255.255')).toBe(false);
    expect(isPrivateLanHostname('172.32.0.1')).toBe(false);
    expect(isPrivateLanHostname('192.169.1.1')).toBe(false);
    expect(isPrivateLanHostname('11.0.0.1')).toBe(false);
    expect(isPrivateLanHostname('010.0.0.1')).toBe(false);
    expect(isPrivateLanHostname('192.168.1.999')).toBe(false);
    expect(isPrivateLanHostname('evil.example.com')).toBe(false);
    expect(isPrivateLanHostname('192.168.1.1.evil.com')).toBe(false);
    expect(isPrivateLanHostname('.local')).toBe(false);
  });

  it('allows LAN origins only when allowLanCors is true and blocks external origins', async () => {
    const repo = new InMemoryApiRepository({ seed: true });
    const jwtVerifier = createJwtVerifier({ secret: TEST_SECRET });
    const explicitOrigins = ['http://localhost:5173'];

    const lanApp = createApiApp({
      repository: repo,
      jwtVerifier,
      corsOrigins: explicitOrigins,
      allowLanCors: true,
    });

    const allowedLanOrigins = [
      'http://localhost:5173',
      'http://127.0.0.1:4173',
      'http://192.168.1.42:5173',
      'https://192.168.1.42:8443',
      'http://10.0.0.12:5173',
      'http://172.16.5.9:5173',
      'http://172.31.255.1:3000',
      'http://parabox-mac.local:5173',
    ];
    for (const origin of allowedLanOrigins) {
      const res = await lanApp.request('/api/v1/health', { headers: { Origin: origin } });
      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
      expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
      expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    }

    const blockedOrigins = [
      'https://evil.example.com',
      'http://172.15.0.1:5173',
      'http://172.32.0.1:5173',
      'http://192.169.0.1:5173',
      'http://192.168.1.1.evil.com:5173',
      'http://user:pass@192.168.1.42:5173',
      'ftp://192.168.1.42:5173',
    ];
    for (const origin of blockedOrigins) {
      const res = await lanApp.request('/api/v1/health', { headers: { Origin: origin } });
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }

    // Strict mode (default allowLanCors: false) rejects private LAN origins not in corsOrigins
    const strictApp = createApiApp({
      repository: repo,
      jwtVerifier,
      corsOrigins: explicitOrigins,
      allowLanCors: false,
    });
    const strictLanRes = await strictApp.request('/api/v1/health', {
      headers: { Origin: 'http://192.168.1.42:5173' },
    });
    expect(strictLanRes.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const strictExplicitRes = await strictApp.request('/api/v1/health', {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(strictExplicitRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    );

    expect(isAllowedCorsOrigin('http://192.168.1.42:5173/path', new Set(explicitOrigins), true)).toBe(
      false,
    );
  });

  it('resolves server config with API_HOST default 0.0.0.0 and actionable JWT missing error', () => {
    const defaults = resolveServerConfig({ SUPABASE_JWT_SECRET: TEST_SECRET });
    expect(defaults.host).toBe('0.0.0.0');
    expect(defaults.port).toBe(3001);
    expect(defaults.storageMode).toBe('memory');
    expect(defaults.corsAllowLan).toBe(false);
    expect(defaults.trustProxyHeaders).toBe(false);
    expect(defaults.replayCompression).toBe('gzip');

    const custom = resolveServerConfig({
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
      API_STORAGE: 'postgres',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
      SUPABASE_JWKS_URL: 'http://localhost:54321/auth/v1/.well-known/jwks.json',
      CORS_ALLOW_LAN: 'true',
      TRUST_PROXY_HEADERS: 'true',
      REPLAY_COMPRESSION: 'zstd',
      CORS_ORIGINS: 'http://192.168.1.50:5173, http://localhost:5173',
    });
    expect(custom).toMatchObject({
      host: '127.0.0.1',
      port: 4000,
      storageMode: 'postgres',
      corsAllowLan: true,
      trustProxyHeaders: true,
      replayCompression: 'zstd',
      corsOrigins: ['http://192.168.1.50:5173', 'http://localhost:5173'],
    });

    expect(() => resolveServerConfig({})).toThrowError(/\.env\.example/);
    expect(() => resolveServerConfig({ SUPABASE_JWT_SECRET: '   ' })).toThrowError(
      /SUPABASE_JWT_SECRET.*SUPABASE_JWKS_URL/s,
    );
    expect(() => resolveServerConfig({ SUPABASE_JWT_SECRET: TEST_SECRET, API_PORT: '0' })).toThrowError(
      /API_PORT/,
    );
    expect(() =>
      resolveServerConfig({ SUPABASE_JWT_SECRET: TEST_SECRET, API_STORAGE: 'postgres' }),
    ).toThrowError(/DATABASE_URL/);
    expect(() =>
      resolveServerConfig({ SUPABASE_JWT_SECRET: TEST_SECRET, API_STORAGE: 'sqlite' }),
    ).toThrowError(/API_STORAGE/);
  });

  it('mints verifiable HS256 dev JWTs for aliases and custom UUIDs and fails closed on bad inputs', async () => {
    const env = { SUPABASE_JWT_SECRET: TEST_SECRET };
    const verifier = createJwtVerifier({ secret: TEST_SECRET });

    // Default alias is alice
    const def = await mintDevJwtFromArgs([], env);
    expect(def.alias).toBe('alice');
    expect(def.userId).toBe(SEED_IDS.aliceId);
    expect(def.expiresIn).toBe('24h');
    expect((await verifier.verify(def.token)).userId).toBe(SEED_IDS.aliceId);

    for (const [alias, expectedId] of [
      ['alice', SEED_IDS.aliceId],
      ['BOB', SEED_IDS.bobId],
      ['carol', SEED_IDS.carolId],
    ] as const) {
      const minted = await mintDevJwtFromArgs([alias, '--expires', '12h'], env);
      expect(minted.userId).toBe(expectedId);
      expect(minted.expiresIn).toBe('12h');
      expect((await verifier.verify(minted.token)).userId).toBe(expectedId);
    }

    const customUuid = '99999999-1111-4222-8333-444444444444';
    const custom = await mintDevJwtFromArgs([customUuid, '--expires=600'], env);
    expect(custom.alias).toBeNull();
    expect(custom.userId).toBe(customUuid);
    expect((await verifier.verify(custom.token)).userId).toBe(customUuid);

    await expect(mintDevJwtFromArgs(['alice'], {})).rejects.toThrowError(/\.env/);
    await expect(mintDevJwtFromArgs(['alice'], { SUPABASE_JWT_SECRET: '  ' })).rejects.toThrowError(
      /SUPABASE_JWT_SECRET/,
    );
    await expect(mintDevJwtFromArgs(['unknown_user'], env)).rejects.toThrowError(/Invalid user/);
    await expect(mintDevJwtFromArgs(['alice', '--expires', '0h'], env)).rejects.toThrowError(
      /Invalid --expires/,
    );
    await expect(mintDevJwtFromArgs(['alice', '--bogus'], env)).rejects.toThrowError(
      /Unknown option/,
    );
    await expect(mintDevJwtFromArgs(['alice', 'bob'], env)).rejects.toThrowError(
      /Unexpected extra argument/,
    );
  });
});
