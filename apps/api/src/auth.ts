import type { MiddlewareHandler } from 'hono';
import {
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  type JWTVerifyOptions,
} from 'jose';
import * as z from 'zod';
import { unauthorized } from './errors.js';
import type { ApiEnv, AuthUser, ClockFn, JwtVerifier } from './types.js';

const UuidSchema = z.uuid();
const BEARER_RE = /^Bearer\s+(\S+)$/i;

export interface JwtVerifierConfig {
  readonly secret?: string;
  readonly jwksUrl?: string;
  readonly issuer?: string;
  readonly audience?: string;
  readonly clock?: ClockFn;
}

export interface SignTestJwtOptions {
  readonly expiresIn?: string | number;
  readonly issuer?: string;
  readonly audience?: string;
  readonly email?: string;
  readonly role?: string;
  readonly username?: string;
  readonly issuedAtSeconds?: number;
}

function buildUserFromPayload(payload: Record<string, unknown>): AuthUser {
  const subResult = UuidSchema.safeParse(payload['sub']);
  if (!subResult.success) {
    throw unauthorized('Invalid JWT subject claim');
  }
  const email = typeof payload['email'] === 'string' ? payload['email'] : undefined;
  const role = typeof payload['role'] === 'string' ? payload['role'] : undefined;
  return {
    userId: subResult.data,
    ...(email !== undefined ? { email } : {}),
    ...(role !== undefined ? { role } : {}),
  };
}

export function createJwtVerifier(config: JwtVerifierConfig): JwtVerifier {
  const hasSecret = typeof config.secret === 'string' && config.secret.length > 0;
  const hasJwks = typeof config.jwksUrl === 'string' && config.jwksUrl.length > 0;

  if (!hasSecret && !hasJwks) {
    throw new Error('JwtVerifier requires either `secret` or `jwksUrl`');
  }

  const secretKey = hasSecret ? new TextEncoder().encode(config.secret) : undefined;
  const jwks = hasJwks ? createRemoteJWKSet(new URL(config.jwksUrl!)) : undefined;
  const clock = config.clock;

  return {
    async verify(token: string): Promise<AuthUser> {
      if (token.length === 0 || token.length > 8192) {
        throw unauthorized('Invalid bearer token');
      }

      const baseOptions: JWTVerifyOptions = {
        ...(config.issuer !== undefined ? { issuer: config.issuer } : {}),
        ...(config.audience !== undefined ? { audience: config.audience } : {}),
        ...(clock !== undefined ? { currentDate: new Date(clock()) } : {}),
      };

      try {
        if (jwks !== undefined) {
          const { payload } = await jwtVerify(token, jwks, {
            ...baseOptions,
            algorithms: ['RS256', 'ES256', 'EdDSA'],
          });
          return buildUserFromPayload(payload);
        }

        const { payload } = await jwtVerify(token, secretKey!, {
          ...baseOptions,
          algorithms: ['HS256'],
        });
        return buildUserFromPayload(payload);
      } catch (err) {
        if (err instanceof Error && err.name === 'ApiError') {
          throw err;
        }
        throw unauthorized('Invalid or expired authentication token');
      }
    },
  };
}

/**
 * Helper for tests to mint HS256 JWTs matching Supabase `sub` claim semantics.
 * Never embeds a default secret.
 */
export async function signJwtForTests(
  userId: string,
  secret: string,
  options?: SignTestJwtOptions,
): Promise<string> {
  if (secret.length === 0) {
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

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (authorizationHeader === undefined) {
    return null;
  }
  const trimmed = authorizationHeader.trim();
  const match = BEARER_RE.exec(trimmed);
  return match?.[1] ?? null;
}

export function optionalAuthMiddleware(jwtVerifier: JwtVerifier): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const authHeader = c.req.header('authorization');
    if (authHeader === undefined || authHeader.trim() === '') {
      c.set('user', null);
      await next();
      return;
    }

    const token = extractBearerToken(authHeader);
    if (token === null) {
      throw unauthorized('Authorization header must use Bearer token scheme');
    }

    const user = await jwtVerifier.verify(token);
    c.set('user', user);
    await next();
  };
}

export function requireAuthMiddleware(): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    if (c.get('user') === null) {
      throw unauthorized('Authentication required');
    }
    await next();
  };
}
