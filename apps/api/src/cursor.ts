import * as z from 'zod';
import { IsoDateTimeSchema } from '@parabox/shared';
import { validationError } from './errors.js';

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const MAX_CURSOR_BYTES = 512;

export const CreatedIdCursorSchema = z.strictObject({
  k: z.literal('ci'),
  createdAt: IsoDateTimeSchema,
  id: z.uuid(),
});

export const LeaderboardCursorSchema = z.strictObject({
  k: z.literal('lb'),
  moveCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  solutionId: z.uuid(),
});

export const RoomCursorSchema = z.strictObject({
  k: z.literal('rm'),
  createdAt: IsoDateTimeSchema,
  roomId: z.string().min(1).max(64),
});

export type CreatedIdCursor = z.infer<typeof CreatedIdCursorSchema>;
export type LeaderboardCursor = z.infer<typeof LeaderboardCursorSchema>;
export type RoomCursor = z.infer<typeof RoomCursorSchema>;

export function encodeCursor(payload: unknown): string {
  const json = JSON.stringify(payload);
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeCursor<T extends z.ZodType>(token: string, schema: T): z.infer<T> {
  if (
    token.length === 0 ||
    token.length > MAX_CURSOR_BYTES ||
    !BASE64URL_RE.test(token)
  ) {
    throw validationError('Invalid pagination cursor', { field: 'cursor' });
  }

  let parsed: unknown;
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.byteLength === 0 || raw.byteLength > MAX_CURSOR_BYTES) {
      throw new Error('Cursor byte length out of bounds');
    }
    const text = raw.toString('utf8');
    // Reject non-canonical base64url strings that decode with trailing bits or whitespace tampering.
    if (Buffer.from(text, 'utf8').toString('base64url') !== token) {
      throw new Error('Non-canonical base64url cursor');
    }
    parsed = JSON.parse(text);
  } catch {
    throw validationError('Invalid pagination cursor', { field: 'cursor' });
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw validationError('Invalid pagination cursor', { field: 'cursor' });
  }
  return result.data;
}
