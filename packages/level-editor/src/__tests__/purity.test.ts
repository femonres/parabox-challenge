import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      results.push(...collectSourceFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'node: protocol import', regex: /from\s+['"]node:/ },
  { label: 'react import', regex: /from\s+['"]react/ },
  { label: 'phaser import', regex: /from\s+['"]phaser/ },
  { label: 'DOM window', regex: /\bwindow\b/ },
  {
    label: 'DOM document API',
    regex: /\btypeof\s+document\b|\bdocument\.(?!level\b|selectedSpaceId\b|past\b|future\b|maxHistory\b|dirty\b)\w+/,
  },
  { label: 'globalThis', regex: /\bglobalThis\b/ },
  { label: 'Node process', regex: /\bprocess\b/ },
  { label: 'Node Buffer', regex: /\bBuffer\b/ },
  { label: 'TextEncoder', regex: /\bTextEncoder\b/ },
  { label: 'TextDecoder', regex: /\bTextDecoder\b/ },
  { label: 'fetch API', regex: /\bfetch\s*\(/ },
  { label: 'Date.now()', regex: /\bDate\.now\s*\(/ },
  { label: 'performance.now()', regex: /\bperformance\.now\s*\(/ },
  { label: 'Math.random()', regex: /\bMath\.random\s*\(/ },
  { label: 'localeCompare', regex: /\.localeCompare\s*\(/ },
  { label: 'structuredClone', regex: /\bstructuredClone\s*\(/ },
  { label: 'crypto global', regex: /\bcrypto\b/ },
];

const IMPORT_RE = /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

describe('Static purity audit for packages/level-editor/src', () => {
  const files = collectSourceFiles(SRC_ROOT);

  it('finds all production source modules', () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  it('only imports from @parabox/shared, @parabox/game-engine, or relative .js modules', () => {
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      IMPORT_RE.lastIndex = 0;
      while ((match = IMPORT_RE.exec(content)) !== null) {
        const spec = match[1]!;
        const allowed =
          spec === '@parabox/shared' ||
          spec === '@parabox/game-engine' ||
          ((spec.startsWith('./') || spec.startsWith('../')) && spec.endsWith('.js'));
        expect(allowed, `Disallowed import "${spec}" in ${path.relative(SRC_ROOT, file)}`).toBe(
          true,
        );
      }
    }
  });

  it('contains zero forbidden browser, Node IO, clock, RNG, or locale-dependent APIs', () => {
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      // Strip comments so JSDoc references like "never localeCompare" do not trigger false positives.
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const { label, regex } of FORBIDDEN_PATTERNS) {
        expect(
          regex.test(codeOnly),
          `Forbidden ${label} found in ${path.relative(SRC_ROOT, file)}`,
        ).toBe(false);
      }
    }
  });
});
