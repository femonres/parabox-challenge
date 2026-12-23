import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type * as z from 'zod';
import { ApiErrorResponseSchema, type ApiErrorCode } from '@parabox/shared';

export interface ApiErrorOptions {
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;
  readonly cause?: unknown;
}

export class ApiError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: ApiErrorCode;
  public readonly details?: Record<string, unknown>;
  public readonly headers?: Record<string, string>;

  constructor(
    status: ContentfulStatusCode,
    code: ApiErrorCode,
    message: string,
    options?: ApiErrorOptions,
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (options?.details !== undefined) {
      this.details = options.details;
    }
    if (options?.headers !== undefined) {
      this.headers = options.headers;
    }
  }
}

export function formatZodIssues(error: z.ZodError): Record<string, unknown> {
  return {
    issues: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code,
      message: issue.message,
    })),
  };
}

export function validationError(message: string, details?: Record<string, unknown>): ApiError {
  return new ApiError(400, 'VALIDATION_ERROR', message, details ? { details } : undefined);
}

export function unauthorized(message = 'Authentication required'): ApiError {
  return new ApiError(401, 'UNAUTHORIZED', message);
}

export function forbidden(message = 'You do not have permission to access this resource'): ApiError {
  return new ApiError(403, 'FORBIDDEN', message);
}

export function notFound(message = 'Resource not found'): ApiError {
  return new ApiError(404, 'NOT_FOUND', message);
}

export function conflict(message: string, details?: Record<string, unknown>): ApiError {
  return new ApiError(409, 'CONFLICT', message, details ? { details } : undefined);
}

export function payloadTooLarge(message: string, details?: Record<string, unknown>): ApiError {
  return new ApiError(413, 'PAYLOAD_TOO_LARGE', message, details ? { details } : undefined);
}

export function replayVerificationFailed(
  message: string,
  details?: Record<string, unknown>,
): ApiError {
  return new ApiError(
    422,
    'REPLAY_VERIFICATION_FAILED',
    message,
    details ? { details } : undefined,
  );
}

export function levelValidationFailed(
  message: string,
  details?: Record<string, unknown>,
): ApiError {
  return new ApiError(
    422,
    'LEVEL_VALIDATION_FAILED',
    message,
    details ? { details } : undefined,
  );
}

export function rateLimited(
  message: string,
  headers: Record<string, string>,
  details?: Record<string, unknown>,
): ApiError {
  return new ApiError(429, 'RATE_LIMITED', message, {
    headers,
    ...(details ? { details } : {}),
  });
}

export function internalError(message = 'Internal server error', cause?: unknown): ApiError {
  return new ApiError(500, 'INTERNAL_ERROR', message, cause !== undefined ? { cause } : undefined);
}

export function toErrorResponse(c: Context, err: unknown, requestId: string): Response {
  const apiErr = err instanceof ApiError ? err : internalError('Internal server error', err);
  const body = ApiErrorResponseSchema.parse({
    error: {
      code: apiErr.code,
      message: apiErr.message,
      ...(apiErr.details !== undefined ? { details: apiErr.details } : {}),
      requestId,
    },
  });

  const headers: Record<string, string> = {
    'X-Request-Id': requestId,
    ...(apiErr.headers ?? {}),
  };

  for (const [key, value] of Object.entries(headers)) {
    c.header(key, value);
  }

  return c.json(body, apiErr.status);
}
