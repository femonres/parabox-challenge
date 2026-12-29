import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';

describe('ReplayView — authoritative verifyReplay badge, stepping, scrubber, and tamper detection', () => {
  it('renders VERIFIED badge, steps forward/back/scrubber/restart, and keeps board read-only', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-open-replay'));

    const badge = screen.getByTestId('replay-verification-badge');
    expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
    expect(badge.textContent).toContain('VERIFIED');

    const initialHash = screen.getByTestId('replay-step-hash').textContent;
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');

    // Keyboard input must NOT mutate readOnly replay viewport
    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');

    // Step forward into inner space
    fireEvent.click(screen.getByTestId('replay-step-forward'));
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('1 / 7');
    expect(screen.getByTestId('game-board-stage').getAttribute('data-active-space')).toBe('inner');
    expect(screen.getByTestId('replay-step-hash').textContent).not.toBe(initialHash);

    // Scrub to final solved frame
    fireEvent.change(screen.getByTestId('replay-scrubber'), { target: { value: '7' } });
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('7 / 7');
    expect(screen.getByTestId('game-board-stage').getAttribute('data-engine-status')).toBe('solved');

    // Step back and restart
    fireEvent.click(screen.getByTestId('replay-step-back'));
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('6 / 7');

    fireEvent.click(screen.getByTestId('replay-restart'));
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');
    expect(screen.getByTestId('replay-step-hash').textContent).toBe(initialHash);
  });

  it('displays @25 periodic checkpoint on the 28-move sample and detects tampered replays as INVALID', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-open-replay'));

    // Select 28-move checkpoint sample
    fireEvent.change(screen.getByTestId('replay-sample-select'), {
      target: { value: 'sample-checkpoint-25' },
    });
    const badge = screen.getByTestId('replay-verification-badge');
    expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
    expect(badge.textContent).toContain('Checkpoints (every 25): 1');

    // Select tampered sample
    fireEvent.change(screen.getByTestId('replay-sample-select'), {
      target: { value: 'sample-tampered' },
    });
    expect(screen.getByTestId('replay-verification-badge').getAttribute('data-verdict')).toBe(
      'INVALID',
    );
    expect(screen.getByTestId('replay-verification-badge').textContent).toContain(
      'STEP_HASH_MISMATCH',
    );

    // Load manually tampered finalStateHash JSON
    fireEvent.change(screen.getByTestId('replay-sample-select'), {
      target: { value: 'sample-chromatic-nest' },
    });
    expect(screen.getByTestId('replay-verification-badge').getAttribute('data-verdict')).toBe(
      'VERIFIED',
    );

    const jsonInput = screen.getByTestId('replay-json-input') as HTMLTextAreaElement;
    const parsed = JSON.parse(jsonInput.value) as {
      finalResult: { finalStateHash: string };
    };
    const origHash = parsed.finalResult.finalStateHash;
    parsed.finalResult.finalStateHash = `${origHash.slice(0, -1)}${origHash.endsWith('a') ? 'b' : 'a'}`;

    fireEvent.change(jsonInput, { target: { value: JSON.stringify(parsed, null, 2) } });
    fireEvent.click(screen.getByTestId('replay-load-json-btn'));

    expect(screen.getByTestId('replay-verification-badge').getAttribute('data-verdict')).toBe(
      'INVALID',
    );
    expect(screen.getByTestId('replay-verification-badge').textContent).toContain(
      'FINAL_HASH_MISMATCH',
    );
  });
});
