import type { ReplayCompressionCodec } from '@parabox/shared';

export const DEFAULT_CORS_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
] as const;

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MDNS_LOCAL_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.local$/;

export interface ResolvedServerConfig {
  readonly host: string;
  readonly port: number;
  readonly storageMode: 'memory' | 'postgres';
  readonly databaseUrl?: string;
  readonly jwtSecret?: string;
  readonly jwksUrl?: string;
  readonly corsOrigins: string[];
  readonly corsAllowLan: boolean;
  readonly trustProxyHeaders: boolean;
  readonly allowQuickGuestAuth: boolean;
  readonly replayCompression: ReplayCompressionCodec;
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') {
    return [...DEFAULT_CORS_ORIGINS];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

/**
 * Matches localhost, loopback IPv4 (`127.0.0.1`), RFC1918 private IPv4 ranges,
 * and mDNS `*.local` hostnames.
 */
export function isPrivateLanHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase();
  if (host === 'localhost') {
    return true;
  }

  const ipv4Match = IPV4_RE.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b, c, d] = octets as [number, number, number, number];
    // Reject leading zeros such as "010.0.0.1"
    if (
      String(a) !== ipv4Match[1] ||
      String(b) !== ipv4Match[2] ||
      String(c) !== ipv4Match[3] ||
      String(d) !== ipv4Match[4]
    ) {
      return false;
    }
    if (a === 127 && b === 0 && c === 0 && d === 1) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }

  return MDNS_LOCAL_RE.test(host);
}

export function isAllowedCorsOrigin(
  origin: string,
  allowedOrigins: ReadonlySet<string>,
  allowLanCors: boolean,
): boolean {
  if (origin.length === 0) {
    return false;
  }
  if (allowedOrigins.has(origin)) {
    return true;
  }
  if (!allowLanCors) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }
  if (origin !== parsed.origin) {
    return false;
  }

  return isPrivateLanHostname(parsed.hostname);
}

/**
 * Parses and strictly validates API server environment variables.
 * Fails closed with an actionable message if JWT verification secrets are missing.
 */
export function resolveServerConfig(
  env: Record<string, string | undefined>,
): ResolvedServerConfig {
  const hostRaw = env['API_HOST']?.trim();
  const host = hostRaw && hostRaw.length > 0 ? hostRaw : '0.0.0.0';

  const portRaw = env['API_PORT']?.trim() || '3001';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid API_PORT value: "${portRaw}"`);
  }

  const storageRaw = (env['API_STORAGE'] ?? 'memory').trim().toLowerCase();
  if (storageRaw !== 'memory' && storageRaw !== 'postgres') {
    throw new Error(
      `Unsupported API_STORAGE mode: "${storageRaw}" (expected "memory" or "postgres")`,
    );
  }
  const databaseUrl = env['DATABASE_URL']?.trim() || undefined;
  if (storageRaw === 'postgres' && !databaseUrl) {
    throw new Error('DATABASE_URL is required when API_STORAGE=postgres');
  }

  const jwtSecret = env['SUPABASE_JWT_SECRET']?.trim() || undefined;
  const jwksUrl = env['SUPABASE_JWKS_URL']?.trim() || undefined;
  if (!jwtSecret && !jwksUrl) {
    throw new Error(
      'Missing JWT verification configuration: neither SUPABASE_JWT_SECRET nor SUPABASE_JWKS_URL is set. ' +
        'Copy .env.example to .env at the repository root and set SUPABASE_JWT_SECRET (or SUPABASE_JWKS_URL), ' +
        'or export it in your shell before starting @parabox/api.',
    );
  }

  const corsOrigins = parseCorsOrigins(env['CORS_ORIGINS']);
  const corsAllowLan = env['CORS_ALLOW_LAN']?.trim().toLowerCase() === 'true';
  const trustProxyHeaders = env['TRUST_PROXY_HEADERS']?.trim().toLowerCase() === 'true';
  const allowQuickGuestAuth = env['ALLOW_QUICK_GUEST_AUTH']?.trim().toLowerCase() === 'true';
  const replayCompressionRaw = env['REPLAY_COMPRESSION']?.trim().toLowerCase();
  const replayCompression: ReplayCompressionCodec =
    replayCompressionRaw === 'zstd' ? 'zstd' : 'gzip';

  return {
    host,
    port,
    storageMode: storageRaw,
    ...(databaseUrl !== undefined ? { databaseUrl } : {}),
    ...(jwtSecret !== undefined ? { jwtSecret } : {}),
    ...(jwksUrl !== undefined ? { jwksUrl } : {}),
    corsOrigins,
    corsAllowLan,
    trustProxyHeaders,
    allowQuickGuestAuth,
    replayCompression,
  };
}
