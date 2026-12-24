import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';

describe('PlayView — local recursive gameplay, PV-01 controls, Peek Out, Victory Overlay, and GR-08 modes', () => {
  it('supports PV-01 touch controls, Peek Out toggle when nested, and directional movement', () => {
    render(<App />);

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-active-space')).toBe('root');
    expect(stage.getAttribute('data-player-pos')).toBe('1,2');
    expect(stage.getAttribute('data-containment-depth')).toBe('0');
    expect(stage.getAttribute('data-peek-out')).toBe('false');
    expect(screen.queryByTestId('peek-out-btn')).toBeNull();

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

    // Peek Out button appears when nested at depth >= 1
    const peekBtn = screen.getByTestId('peek-out-btn');
    fireEvent.click(peekBtn);
    expect(stage.getAttribute('data-peek-out')).toBe('true');
    fireEvent.click(peekBtn);
    expect(stage.getAttribute('data-peek-out')).toBe('false');

    // Holding Space also activates Peek Out
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    expect(stage.getAttribute('data-peek-out')).toBe('true');
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    expect(stage.getAttribute('data-peek-out')).toBe('false');
  });

  it('enforces GR-08 rules differently in normal vs competitive mode', () => {
    render(<App />);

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

    // Switch to competitive mode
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

  it('solves Recursive Threshold, displays scoped Victory Overlay without auto-advance, and opens verified Replay View', () => {
    render(<App />);

    // 7-move solution: R, R, R, L, L, L, U
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-right'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-left'));
    fireEvent.click(screen.getByTestId('touch-up'));

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-engine-status')).toBe('solved');
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(screen.getByTestId('hud-moves').textContent).toBe('7');
    expect(screen.getByTestId('hud-progress').textContent).toBe('100%');

    // Victory overlay appears inside board stage; NO auto-advance countdown in Quick Play catalog
    const overlay = screen.getByTestId('victory-overlay');
    expect(overlay.textContent).toContain('Level Complete!');
    expect(screen.queryByTestId('victory-countdown')).toBeNull();

    // Stay dismisses overlay
    fireEvent.click(screen.getByTestId('victory-stay-btn'));
    expect(screen.queryByTestId('victory-overlay')).toBeNull();

    // Open recorded replay directly in Replay Player
    fireEvent.click(screen.getByTestId('open-replay-btn'));
    const badge = screen.getByTestId('replay-verification-badge');
    expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
    expect(badge.textContent).toContain('VERIFIED');
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');
  });

  it('solves Multi-Gate Swallow (Eat/Swallow + exit-only top gap) and Ouroboros Paradox via keyboard', () => {
    render(<App />);

    const levelSelect = screen.getByTestId('level-select');
    fireEvent.change(levelSelect, { target: { value: 'multi-gate-swallow' } });
    levelSelect.blur();

    // 1. RIGHT swallows prey-1 into eater-1
    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    expect(screen.getByTestId('hud-last-event').textContent).toContain('swallowed');

    // Finish swallow puzzle: R, R, U, U, U
    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    fireEvent.keyDown(window, { code: 'ArrowUp', key: 'ArrowUp' });
    fireEvent.keyDown(window, { code: 'ArrowUp', key: 'ArrowUp' });
    fireEvent.keyDown(window, { code: 'ArrowUp', key: 'ArrowUp' });
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');

    // Switch to Ouroboros and verify keyboard guard on select focus
    fireEvent.change(levelSelect, { target: { value: 'ouroboros-paradox' } });
    levelSelect.focus();
    fireEvent.keyDown(levelSelect, { code: 'KeyD', key: 'd' });
    expect(screen.getByTestId('hud-moves').textContent).toBe('0');

    levelSelect.blur();
    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-active-space')).toBe('loop');
    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    expect(stage.getAttribute('data-containment-depth')).toBe('1');
    expect(stage.getAttribute('data-player-pos')).toBe('0,2');

    fireEvent.keyDown(window, { code: 'KeyW', key: 'w' });
    fireEvent.keyDown(window, { code: 'KeyS', key: 's' });
    fireEvent.keyDown(window, { code: 'KeyA', key: 'a' });
    expect(stage.getAttribute('data-containment-depth')).toBe('0');
    fireEvent.keyDown(window, { code: 'ArrowDown', key: 'ArrowDown' });
    expect(stage.getAttribute('data-engine-status')).toBe('solved');
  });
});
