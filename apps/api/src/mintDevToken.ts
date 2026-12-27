import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as z from 'zod';
import { signJwtForTests } from './auth.js';
import { SEED_IDS } from './seedFixtures.js';

const UuidSchema = z.uuid();
const DURATION_RE = /^[1-9]\d*[smhd]$/;
const SECONDS_RE = /^[1-9]\d*$/;

const SEED_USER_ALIASES: Readonly<Record<string, string>> = {
  alice: SEED_IDS.aliceId,
  bob: SEED_IDS.bobId,
  carol: SEED_IDS.carolId,
};

export interface MintDevTokenResult {
  readonly token: string;
  readonly userId: string;
  readonly alias: string | null;
  readonly expiresIn: string;
}

export interface MintDevTokenOptions {
  readonly issuedAtSeconds?: number;
}

function parseArgs(args: ReadonlyArray<string>): {
  readonly target: string;
  readonly expiresIn: string;
} {
  let target: string | undefined;
  let expiresIn = '24h';

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === '--expires') {
      const next = args[i + 1];
      if (!next) {
        throw new Error('Flag --expires requires a duration value (e.g. 24h, 30m, 3600).');
      }
      expiresIn = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--expires=')) {
      const val = arg.slice('--expires='.length);
      if (!val) {
        throw new Error('Flag --expires requires a duration value (e.g. 24h, 30m, 3600).');
      }
      expiresIn = val;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(
        `Unknown option "${arg}". Usage: dev:token [alice|bob|carol|<uuid>] [--expires 24h]`,
      );
    }
    if (target !== undefined) {
      throw new Error(
        `Unexpected extra argument "${arg}". Usage: dev:token [alice|bob|carol|<uuid>] [--expires 24h]`,
      );
    }
    target = arg;
  }

  return {
    target: target ?? 'alice',
    expiresIn,
  };
}

/**
 * Pure helper to mint a local HS256 development JWT using `SUPABASE_JWT_SECRET` from `env`.
 * Fails closed when the secret is missing or when user/expires arguments are invalid.
 */
export async function mintDevJwtFromArgs(
  args: ReadonlyArray<string>,
  env: Record<string, string | undefined>,
  options?: MintDevTokenOptions,
): Promise<MintDevTokenResult> {
  const secret = env['SUPABASE_JWT_SECRET']?.trim();
  if (!secret) {
    throw new Error(
      'Missing SUPABASE_JWT_SECRET. Copy .env.example to .env at the repository root and set SUPABASE_JWT_SECRET, ' +
        'or export it in your shell before running dev:token.',
    );
  }

  const { target, expiresIn } = parseArgs(args);

  if (!DURATION_RE.test(expiresIn) && !SECONDS_RE.test(expiresIn)) {
    throw new Error(
      `Invalid --expires value "${expiresIn}". Expected a positive duration like "24h", "30m", "60s", or "3600".`,
    );
  }

  const lower = target.trim().toLowerCase();
  const aliasId = SEED_USER_ALIASES[lower];
  let userId: string;
  let alias: string | null = null;

  if (aliasId !== undefined) {
    userId = aliasId;
    alias = lower;
  } else {
    const parsedUuid = UuidSchema.safeParse(target.trim());
    if (!parsedUuid.success) {
      throw new Error(
        `Invalid user "${target}". Expected one of "alice", "bob", "carol", or a valid UUID.`,
      );
    }
    userId = parsedUuid.data;
  }

  // Convert pure numeric strings into relative seconds (`now + N`) or duration string for jose.
  const joseExpiresIn = SECONDS_RE.test(expiresIn) ? `${expiresIn}s` : expiresIn;
  const token = await signJwtForTests(userId, secret, {
    expiresIn: joseExpiresIn,
    ...(options?.issuedAtSeconds !== undefined
      ? { issuedAtSeconds: options.issuedAtSeconds }
      : {}),
  });

  return { token, userId, alias, expiresIn };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  mintDevJwtFromArgs(process.argv.slice(2), process.env)
    .then((result) => {
      const label = result.alias ? `${result.alias} (${result.userId})` : result.userId;
      console.error(
        `[parabox-api] Minted dev JWT for ${label}, expires in ${result.expiresIn}`,
      );
      console.log(result.token);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[parabox-api] ${message}`);
      process.exit(1);
    });
}
