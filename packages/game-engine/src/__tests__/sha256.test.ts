import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalJsonValue,
  computeBoardHash,
  computeStateHash,
  createInitialState,
  encodeUtf8,
  sha256Hex,
  step,
} from '../index.js';
import { makeBoxGoal, makeLevel, makePlayerGoal, makeSpace } from './fixtures.js';

describe('SHA-256 pure TS implementation (GE-01, FIPS 180-4)', () => {
  const vectors: ReadonlyArray<{ label: string; input: string; expected: string }> = [
    {
      label: '1. empty string',
      input: '',
      expected: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
    {
      label: '2. "abc"',
      input: 'abc',
      expected: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    },
    {
      label: '3. 55-byte boundary (single block with 0x80 + 8-byte len)',
      input: 'a'.repeat(55),
      expected: '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318',
    },
    {
      label: '4. 56-byte boundary (triggers second padding block)',
      input: 'a'.repeat(56),
      expected: 'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a',
    },
    {
      label: '5. 64-byte exact block',
      input: 'a'.repeat(64),
      expected: 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb',
    },
    {
      label: '6. NIST 448-bit multi-block message',
      input: 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      expected: '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    },
    {
      label: '7. multi-byte UTF-8 ("café — 日本語")',
      input: 'café — 日本語',
      expected: createHash('sha256').update('café — 日本語', 'utf8').digest('hex'),
    },
    {
      label: '8. surrogate pair emoji + 1000-byte message',
      input: '📦'.repeat(10) + 'Parabox!'.repeat(120),
      expected: createHash('sha256')
        .update('📦'.repeat(10) + 'Parabox!'.repeat(120), 'utf8')
        .digest('hex'),
    },
  ];

  for (const v of vectors) {
    it(`matches NIST/UTF-8 vector ${v.label}`, () => {
      const nodeExpected = createHash('sha256').update(v.input, 'utf8').digest('hex');
      expect(v.expected).toBe(nodeExpected);
      expect(sha256Hex(v.input)).toBe(v.expected);
    });
  }

  it('matches TextEncoder UTF-8 bytes including lone surrogates -> U+FFFD', () => {
    const sample = 'hi\uD800world\uDC00!';
    const encoder = new TextEncoder();
    expect(Array.from(encodeUtf8(sample))).toEqual(Array.from(encoder.encode(sample)));
    expect(sha256Hex(sample)).toBe(createHash('sha256').update(encoder.encode(sample)).digest('hex'));
  });

  it('canonicalJsonValue sorts nested object keys deterministically and normalizes -0/undefined', () => {
    const a = canonicalJsonValue({ z: 1, a: { d: -0, b: undefined, c: [1, undefined, NaN] } });
    const b = canonicalJsonValue({ a: { c: [1, null, null], d: 0 }, z: 1 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).toBe('{"a":{"c":[1,null,null],"d":0},"z":1}');
  });

  it('computeStateHash changes with moveCount/undoCount while computeBoardHash stays board-pure', () => {
    const level = makeLevel(
      'hash-purity',
      [makeSpace('root', 5, 3, { goals: [makeBoxGoal('g1', 4, 1), makePlayerGoal('gp', 0, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 1 } },
      ],
    );
    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const r1 = step(init.state, { type: 'move', direction: 'RIGHT' });
    const r2 = step(r1.nextState, { type: 'undo' });

    expect(r2.accepted).toBe(true);
    expect(r2.nextState.moveCount).toBe(1);
    expect(r2.nextState.undoCount).toBe(1);
    expect(r2.nextState.stateHash).toBe(computeStateHash(r2.nextState));
    expect(r2.nextState.stateHash).not.toBe(init.state.stateHash);
    expect(computeBoardHash(r2.nextState)).toBe(computeBoardHash(init.state));
  });
});
