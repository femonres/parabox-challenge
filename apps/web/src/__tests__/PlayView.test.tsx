import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';

describe('PlayView — local recursive gameplay, PV-01 controls, and GR-08 modes', () => {
  it('supports PV-01 touch controls including ready toggle and directional movement', () => {
    render(<App />);

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-active-space')).toBe('root');
    expect(stage.getAttribute('data-player-pos')).toBe('1,2');
    expect(stage.getAttribute('data-containment-depth')).toBe('0');

    const readyBtn = screen.getByTestId('touch-ready');
    expect(readyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(readyBtn.getAttribute('data-ready')).toBe('false');

    fireEvent.click(readyBtn);
    expect(readyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(readyBtn.getAttribute('data-ready')).toBe('true');

    // Move RIGHT enters container into inner space
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(stage.getAttribute('data-active-space')).toBe('inner');
    expect(stage.getAttribute('data-player-pos')).toBe('0,2');
    expect(stage.getAttribute('data-containment-depth')).toBe('1');
    expect(screen.getByTestId('hud-moves').textContent).toBe('1');
    expect(screen.getByTestId('hud-last-event').textContent).toContain('entered_box');
  });

  it('enforces GR-08 rules differently in normal vs competitive mode', () => {
    render(<App />);

    // Normal mode: undo keeps moveCount, reset clears moveCount & undoCount
    expect(screen.getByTestId('hud-remaining-undos').textContent).toBe('∞');
    fireEvent.click(screen.getByTestId('touch-up'));
    expect(screen.getByTestId('hud-moves').textContent).toBe('1');

    fireEvent.click(screen.getByTestId('touch-undo'));
    expect(screen.getByTestId('hud-moves').textContent).toBe('1');
    expect(screen.getByTestId('hud-undos').textContent).toBe('1');
    expect(screen.getByTestId('hud-remaining-undos').textContent).toBe('∞');

    fireEvent.click(screen.getByTestId('touch-reset'));
    expect(screen.getByTestId('hud-moves').textContent).toBe('0');
    expect(screen.getByTestId('hud-undos').textContent).toBe('0');

    // Switch to competitive mode: max 10 undos and reset retains accumulated cost
    fireEvent.change(screen.getByTestId('mode-select'), { target: { value: 'competitive' } });
    expect(screen.getByTestId('hud-remaining-undos').textContent).toBe('10');

    fireEvent.click(screen.getByTestId('touch-up'));
    fireEvent.click(screen.getByTestId('touch-undo'));
    expect(screen.getByTestId('hud-moves').textContent).toBe('1');
    expect(screen.getByTestId('hud-undos').textContent).toBe('1');
    expect(screen.getByTestId('hud-remaining-undos').textContent).toBe('9');

    fireEvent.click(screen.getByTestId('touch-reset'));
    expect(screen.getByTestId('hud-moves').textContent).toBe('1');
    expect(screen.getByTestId('hud-undos').textContent).toBe('1');
    expect(screen.getByTestId('hud-remaining-undos').textContent).toBe('9');
  });

  it('solves the recursive threshold puzzle and transitions to verified Replay View', () => {
    render(<App />);

    // 7-move solution for intro-recursive-entry: R, R, R, L, L, L, U
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-up'));

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-engine-status')).toBe('solved');
    expect(stage.getAttribute('data-active-space')).toBe('root');
    expect(stage.getAttribute('data-containment-depth')).toBe('0');
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(screen.getByTestId('hud-moves').textContent).toBe('7');
    expect(screen.getByTestId('hud-progress').textContent).toBe('100%');

    // Open recorded replay directly in Replay Player
    fireEvent.click(screen.getByTestId('open-replay-btn'));
    const badge = screen.getByTestId('replay-verification-badge');
    expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
    expect(badge.textContent).toContain('VERIFIED');
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');
  });

  it('ignores keyboard shortcuts when focus is inside a select element and handles global keyboard moves', () => {
    render(<App />);

    const levelSelect = screen.getByTestId('level-select');
    levelSelect.focus();
    fireEvent.keyDown(levelSelect, { code: 'KeyD', key: 'd' });
    expect(screen.getByTestId('hud-moves').textContent).toBe('0');

    // Switch to Ouroboros self-containment paradox and play with keyboard
    fireEvent.change(levelSelect, { target: { value: 'ouroboros-paradox' } });
    levelSelect.blur();

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-active-space')).toBe('loop');
    expect(stage.getAttribute('data-containment-depth')).toBe('0');

    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    expect(stage.getAttribute('data-active-space')).toBe('loop');
    expect(stage.getAttribute('data-containment-depth')).toBe('1');
    expect(stage.getAttribute('data-player-pos')).toBe('0,2');

    // Solve rest via keyboard: Up, Down, Left (exit to depth 0), Down
    fireEvent.keyDown(window, { code: 'KeyW', key: 'w' });
    fireEvent.keyDown(window, { code: 'KeyS', key: 's' });
    fireEvent.keyDown(window, { code: 'KeyA', key: 'a' });
    expect(stage.getAttribute('data-containment-depth')).toBe('0');
    fireEvent.keyDown(window, { code: 'ArrowDown', key: 'ArrowDown' });
    expect(stage.getAttribute('data-engine-status')).toBe('solved');
  });
});
