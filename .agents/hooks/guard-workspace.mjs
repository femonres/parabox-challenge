#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
  process.exit(0);
}

function decide(decision, reason) {
  process.stdout.write(JSON.stringify({ decision, reason }));
  process.exit(0);
}

const raw = readStdin().trim();
if (!raw) {
  allow();
}

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  allow();
}

const toolName = payload?.toolCall?.name ?? '';
const args = payload?.toolCall?.args ?? {};
const workspacePaths = Array.isArray(payload?.workspacePaths) ? payload.workspacePaths : [];
const artifactDir = typeof payload?.artifactDirectoryPath === 'string' ? payload.artifactDirectoryPath : '';

if (toolName === 'write_file' || toolName === 'edit_file') {
  const target = args.Path ?? args.path ?? args.TargetFile ?? '';
  if (typeof target !== 'string' || !target) {
    allow();
  }

  const base = path.basename(target);
  const secretPatterns = [
    /^\.env($|\.(?!example$).*)/i,
    /\.(pem|key|p12|pfx)$/i,
    /^id_(rsa|ed25519)/i,
    /credentials.*\.json$/i,
  ];

  if (secretPatterns.some((rx) => rx.test(base))) {
    decide('deny', `Blocked write to potential secret file: ${base}`);
  }

  const resolvedTarget = path.resolve(target);
  if (workspacePaths.length > 0) {
    const insideWorkspace = workspacePaths.some((ws) => {
      const resolvedWs = path.resolve(ws);
      return resolvedTarget === resolvedWs || resolvedTarget.startsWith(resolvedWs + path.sep);
    });
    const insideArtifacts =
      artifactDir.length > 0 &&
      (resolvedTarget === path.resolve(artifactDir) ||
        resolvedTarget.startsWith(path.resolve(artifactDir) + path.sep));

    if (!insideWorkspace && !insideArtifacts) {
      decide('deny', `Blocked write outside workspace/artifact boundaries: ${resolvedTarget}`);
    }

    const allowedPrefixesRaw = process.env.PARABOX_ALLOWED_PREFIXES ?? '';
    if (allowedPrefixesRaw.trim().length > 0 && insideWorkspace) {
      const prefixes = allowedPrefixesRaw
        .split(',')
        .map((p) => p.trim().replace(/^\/+|\/+$/g, ''))
        .filter(Boolean);
      const primaryWs = path.resolve(workspacePaths[0]);
      const rel = path.relative(primaryWs, resolvedTarget).split(path.sep).join('/');
      const matchesPrefix = prefixes.some((prefix) => rel === prefix || rel.startsWith(prefix + '/'));
      if (!matchesPrefix) {
        decide(
          'deny',
          `Blocked write to "${rel}" outside PARABOX_ALLOWED_PREFIXES (${prefixes.join(', ')})`
        );
      }
    }
  }

  allow();
}

if (toolName === 'run_command') {
  const cmd = String(args.CommandLine ?? args.command ?? '');

  const denyPatterns = [
    { rx: /\brm\s+-rf\s+(\/|~|\/\*)(\s|$)/i, reason: 'Blocked destructive filesystem deletion command.' },
    { rx: /\bgit\s+push\s+(--force|-f)\b/i, reason: 'Blocked force-push command.' },
    { rx: /\bgit\s+reset\s+--hard\s+origin\//i, reason: 'Blocked hard reset against remote branch.' },
    { rx: /\bDROP\s+(DATABASE|SCHEMA)\b/i, reason: 'Blocked destructive SQL DROP DATABASE/SCHEMA.' },
    { rx: /\bsupabase\s+(db\s+push|projects\s+delete)\b/i, reason: 'Blocked remote Supabase mutation/deletion.' },
    { rx: /\bgcloud\s+projects\s+delete\b/i, reason: 'Blocked destructive gcloud project deletion.' },
    { rx: /\b(npm|pnpm|yarn)\s+publish\b/i, reason: 'Blocked unauthorized package publish.' },
  ];

  for (const rule of denyPatterns) {
    if (rule.rx.test(cmd)) {
      decide('deny', rule.reason);
    }
  }

  const askPatterns = [
    { rx: /\bgit\s+push\b/i, reason: 'Remote git push requires explicit user confirmation.' },
    { rx: /\bsupabase\s+link\b/i, reason: 'Linking a remote Supabase project requires user confirmation.' },
    { rx: /\bsupabase\s+deploy\b/i, reason: 'Deploying to Supabase requires user confirmation.' },
  ];

  for (const rule of askPatterns) {
    if (rule.rx.test(cmd)) {
      decide('ask', rule.reason);
    }
  }

  allow();
}

allow();
