import { ServerError, type AuthContext } from '@colyseus/core';
import {
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  type JWTVerifyOptions,
} from 'jose';
import * as z from 'zod';
import { UsernameSchema } from '@parabox/shared';
import type { AuthenticatedUser, ClockFn, MultiplayerJwtVerifier } from './types.js';

const UuidSchema = z.uuid();
const BEARER_RE = /^Bearer\s+(\S+)$/i;
const MAX_TOKEN_LENGTH = 8_192;

export interface JwtVerifierConfig {
  readonly secret?: string;
  readonly jwksUrl?: string;
  readonly issuer?: string;
  readonly audience?: string;
  readonly clock?: ClockFn;
}

export interface SignMultiplayerTestJwtOptions {
  readonly expiresIn?: string | number;
  readonly issuer?: string;
  readonly audience?: string;
  readonly email?: string;
  readonly role?: string;
  readonly username?: string;
  readonly issuedAtSeconds?: number;
}

function buildAuthenticatedUser(payload: Record<string, unknown>): AuthenticatedUser {
  const subResult = UuidSchema.safeParse(payload['sub']);
  if (!subResult.success) {
    throw new ServerError(401, 'Invalid JWT subject claim');
  }

  const email = typeof payload['email'] === 'string' ? payload['email'] : undefined;
  const role = typeof payload['role'] === 'string' ? payload['role'] : undefined;
  const rawUsername = payload['username'];
  const usernameResult =
    typeof rawUsername === 'string' ? UsernameSchema.safeParse(rawUsername) : undefined;
  const username = usernameResult?.success ? usernameResult.data : undefined;

  return {
    userId: subResult.data,
    ...(email !== undefined ? { email } : {}),
    ...(role !== undefined ? { role } : {}),
    ...(username !== undefined ? { username } : {}),
  };
}

export function createMultiplayerJwtVerifier(
  config: JwtVerifierConfig,
): MultiplayerJwtVerifier {
  const hasSecret = typeof config.secret === 'string' && config.secret.trim().length > 0;
  const hasJwks = typeof config.jwksUrl === 'string' && config.jwksUrl.trim().length > 0;

  if (!hasSecret && !hasJwks) {
    throw new Error(
      'Multiplayer JWT verifier requires SUPABASE_JWT_SECRET or SUPABASE_JWKS_URL. Copy .env.example to .env and configure SUPABASE_JWT_SECRET.',
    );
  }

  const secretKey = hasSecret ? new TextEncoder().encode(config.secret) : undefined;
  const jwks = hasJwks ? createRemoteJWKSet(new URL(config.jwksUrl!)) : undefined;
  const clock = config.clock;

  return {
    async verify(token: string): Promise<AuthenticatedUser> {
      const trimmed = token.trim();
      if (trimmed.length === 0 || trimmed.length > MAX_TOKEN_LENGTH) {
        throw new ServerError(401, 'Invalid bearer token');
      }

      const baseOptions: JWTVerifyOptions = {
        ...(config.issuer !== undefined ? { issuer: config.issuer } : {}),
        ...(config.audience !== undefined ? { audience: config.audience } : {}),
        ...(clock !== undefined ? { currentDate: new Date(clock()) } : {}),
      };

      try {
        if (jwks !== undefined) {
          const { payload } = await jwtVerify(trimmed, jwks, {
            ...baseOptions,
            algorithms: ['RS256', 'ES256', 'EdDSA'],
          });
          return buildAuthenticatedUser(payload);
        }

        const { payload } = await jwtVerify(trimmed, secretKey!, {
          ...baseOptions,
          algorithms: ['HS256'],
        });
        return buildAuthenticatedUser(payload);
      } catch (err) {
        if (err instanceof ServerError) {
          throw err;
        }
        throw new ServerError(401, 'Invalid or expired authentication token');
      }
    },
  };
}

/**
 * Helper for tests and local CLI token generation matching Supabase HS256 JWT semantics.
 * Never embeds a default secret.
 */
export async function signMultiplayerTestJwt(
  userId: string,
  secret: string,
  options?: SignMultiplayerTestJwtOptions,
): Promise<string> {
  if (secret.trim().length === 0) {
    throw new Error('JWT secret must not be empty');
  }
  const key = new TextEncoder().encode(secret);
  const jwt = new SignJWT({
    role: options?.role ?? 'authenticated',
    ...(options?.email !== undefined ? { email: options.email } : {}),
    ...(options?.username !== undefined ? { username: options.username } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId);

  if (options?.issuer !== undefined) {
    jwt.setIssuer(options.issuer);
  }
  if (options?.audience !== undefined) {
    jwt.setAudience(options.audience);
  }
  if (options?.issuedAtSeconds !== undefined) {
    jwt.setIssuedAt(options.issuedAtSeconds);
  } else {
    jwt.setIssuedAt();
  }
  jwt.setExpirationTime(options?.expiresIn ?? '1h');

  return jwt.sign(key);
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = BEARER_RE.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

export function extractAuthToken(
  context: Pick<AuthContext, 'token' | 'headers'>,
  options: unknown,
): string | null {
  if (typeof context.token === 'string' && context.token.trim().length > 0) {
    return context.token.trim();
  }

  const headerToken = extractBearerToken(context.headers.get('authorization'));
  if (headerToken !== null) {
    return headerToken;
  }

  if (options !== null && typeof options === 'object' && !Array.isArray(options)) {
    const rawToken = (options as Record<string, unknown>)['token'];
    if (typeof rawToken === 'string' && rawToken.trim().length > 0) {
      return rawToken.trim();
    }
  }

  return null;
}

export function deriveFallbackUsername(user: AuthenticatedUser): string {
  if (user.email) {
    const localPart = user.email.split('@')[0] ?? '';
    const sanitized = localPart.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    if (sanitized.length >= 3 && UsernameSchema.safeParse(sanitized).success) {
      return sanitized;
    }
  }

  const compactId = user.userId.replace(/-/g, '').slice(0, 8);
  return `player_${compactId}`;
}
