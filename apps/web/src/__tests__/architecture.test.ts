import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..');
const PHASER_DIR = path.join(SRC_DIR, 'phaser');

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      results.push(...collectSourceFiles(fullPath));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Architectural separation — React vs Phaser 3 (ADR-0005 / ADR-0008)', () => {
  it('src/phaser/** never invokes step(), createInitialState(), validateLevel(), or verifyReplay()', () => {
    const phaserFiles = collectSourceFiles(PHASER_DIR);
    expect(phaserFiles.length).toBeGreaterThanOrEqual(3);

    const forbiddenPatterns: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
      { label: 'step() call', regex: /\bstep\s*\(/ },
      { label: 'step import', regex: /\bimport\b[^;]*\bstep\b[^;]*from/ },
      { label: 'createInitialState', regex: /\bcreateInitialState\b/ },
      { label: 'validateLevel', regex: /\bvalidateLevel\b/ },
      { label: 'verifyReplay', regex: /\bverifyReplay\b/ },
      { label: '@parabox/level-editor import', regex: /@parabox\/level-editor/ },
      { label: 'fetch() network call', regex: /\bfetch\s*\(/ },
      { label: 'paraboxApiClient import', regex: /paraboxApiClient/ },
      { label: '@colyseus/sdk import', regex: /@colyseus\/sdk/ },
      { label: 'colyseusClient import', regex: /colyseusClient/ },
    ];

    for (const filePath of phaserFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(SRC_DIR, filePath);
      for (const rule of forbiddenPatterns) {
        expect(rule.regex.test(content), `Forbidden ${rule.label} found in ${rel}`).toBe(false);
      }
    }
  });

  it('RecursiveBoardScene implements v3 RTT ping-pong, Nested Viewports, logarithmic zoom, and Option B rendering without visitedSpaces cutoff', () => {
    const sceneContent = fs.readFileSync(path.join(PHASER_DIR, 'RecursiveBoardScene.ts'), 'utf8');
    expect(sceneContent).toContain('MAX_VISUAL_DEPTH = 4');
    expect(sceneContent).toContain('inspectSpaceOpenings');
    expect(sceneContent).toContain('getActiveParentContext');
    expect(sceneContent).toContain('getEffectiveSpace');
    expect(sceneContent).toContain('getVirtualAnchorEntity');
    expect(sceneContent).toContain('getChannelStates');
    expect(sceneContent).toContain('isGateOpenAt');
    expect(sceneContent).toContain('transformDirection');
    expect(sceneContent).toContain('renderTexture');
    expect(sceneContent).toContain('Math.pow');
    expect(sceneContent).not.toContain('visitedSpaces');
  });

  it('production TypeScript files under src/** contain zero explicit any annotations', () => {
    const prodFiles = collectSourceFiles(SRC_DIR);
    expect(prodFiles.length).toBeGreaterThanOrEqual(8);

    const explicitAnyRegex = /:\s*any\b|\bas\s+any\b|<any>/;
    for (const filePath of prodFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(SRC_DIR, filePath);
      expect(explicitAnyRegex.test(content), `Explicit any found in ${rel}`).toBe(false);
    }
  });
});
