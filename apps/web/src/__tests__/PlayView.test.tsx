import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { MultiplayerLiveStrip } from '../components/MultiplayerLiveStrip';

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
});

function mockMobileViewport(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('max-width: 768px') ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('PlayView v3 — recursive gameplay, PV-01 controls, Focus Mode, Mobile Game Mode, Swipe, and MultiplayerLiveStrip', () => {
  it('supports PV-01 touch controls, Peek Out toggle when nested, direct swipe gestures, and Focus Mode', () => {
    render(<App />);

    const stage = screen.getByTestId('game-board-stage');
    expect(stage.getAttribute('data-active-space')).toBe('root');
    expect(stage.getAttribute('data-player-pos')).toBe('1,2');
    expect(stage.getAttribute('data-containment-depth')).toBe('0');
    expect(stage.getAttribute('data-peek-out')).toBe('false');
    expect(screen.queryByTestId('peek-out-btn')).toBeNull();
    expect(screen.queryByTestId('multiplayer-live-strip')).toBeNull();

    // Desktop Focus Mode toggle
    const focusBtn = screen.getByTestId('focus-mode-btn');
    expect(focusBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(focusBtn);
    expect(screen.getByTestId('focus-mode-btn').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('hud-moves').textContent).toBe('0');
    fireEvent.click(screen.getByTestId('focus-mode-btn'));
    expect(screen.getByTestId('focus-mode-btn').getAttribute('aria-pressed')).toBe('false');

    const readyBtn = screen.getByTestId('touch-ready');
    expect(readyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(readyBtn.getAttribute('data-ready')).toBe('false');

    fireEvent.click(readyBtn);
    expect(readyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(readyBtn.getAttribute('data-ready')).toBe('true');

    // Direct Touch Swipe RIGHT on game-board-stage (>= 24px) enters container into inner space
    fireEvent.touchStart(stage, {
      changedTouches: [{ identifier: 1, clientX: 100, clientY: 120 }],
    });
    fireEvent.touchEnd(stage, {
      changedTouches: [{ identifier: 1, clientX: 165, clientY: 124 }],
    });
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

  it('renders Mobile Game Mode (<= 768px) with compact top bar, thumb Peek button, and toggleable details drawer', () => {
    mockMobileViewport(true);
    render(<App />);

    expect(screen.getByTestId('mobile-game-bar')).toBeDefined();
    expect(screen.getByTestId('hud-moves').textContent).toBe('0');
    expect(screen.getByTestId('hud-goals').textContent).toBe('0/2');
    expect(screen.getByTestId('hud-depth').textContent).toBe('0');
    expect(screen.getByTestId('hud-status').textContent).toBe('playing');
    expect(screen.getByTestId('touch-controls')).toBeDefined();
    expect(screen.getByTestId('audio-mute-btn')).toBeDefined();
    expect(screen.queryByTestId('mobile-details-drawer')).toBeNull();
    expect(screen.queryByTestId('peek-out-btn')).toBeNull();

    // Enter inner container -> peek-out-btn appears directly inside thumb controls
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(screen.getByTestId('hud-depth').textContent).toBe('1');
    const mobilePeek = screen.getByTestId('peek-out-btn');
    fireEvent.click(mobilePeek);
    expect(screen.getByTestId('game-board-stage').getAttribute('data-peek-out')).toBe('true');

    // Open mobile details drawer via ⋮ button
    const drawerBtn = screen.getByTestId('mobile-drawer-btn');
    expect(drawerBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(drawerBtn);
    expect(drawerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('mobile-details-drawer')).toBeDefined();
    expect(screen.getByTestId('level-select')).toBeDefined();
    expect(screen.getByTestId('mode-select')).toBeDefined();
    expect(screen.getByTestId('open-replay-btn')).toBeDefined();
    expect(screen.getByTestId('hud-hash')).toBeDefined();
    expect(screen.getByTestId('hud-last-event').textContent).toContain('entered_box');

    // Escape closes drawer cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('mobile-details-drawer')).toBeNull();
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

    const overlay = screen.getByTestId('victory-overlay');
    expect(overlay.textContent).toContain('Level Complete!');
    expect(screen.queryByTestId('victory-countdown')).toBeNull();

    fireEvent.click(screen.getByTestId('victory-stay-btn'));
    expect(screen.queryByTestId('victory-overlay')).toBeNull();

    fireEvent.click(screen.getByTestId('open-replay-btn'));
    const badge = screen.getByTestId('replay-verification-badge');
    expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
    expect(badge.textContent).toContain('VERIFIED');
    expect(screen.getByTestId('replay-step-counter').textContent).toBe('0 / 7');
  });

  it('solves Multi-Gate Swallow, Ouroboros Paradox, and Infinity Mirror Lab (v3 Option B)', () => {
    render(<App />);

    const levelSelect = screen.getByTestId('level-select');
    fireEvent.change(levelSelect, { target: { value: 'multi-gate-swallow' } });
    levelSelect.blur();

    fireEvent.keyDown(window, { code: 'ArrowRight', key: 'ArrowRight' });
    expect(screen.getByTestId('hud-last-event').textContent).toContain('swallowed');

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

    // Switch to Infinity Mirror Lab and verify virtual ∞ space exit works seamlessly
    fireEvent.change(levelSelect, { target: { value: 'infinity-mirror-lab' } });
    levelSelect.blur();
    fireEvent.keyDown(window, { code: 'ArrowLeft', key: 'ArrowLeft' });
    fireEvent.keyDown(window, { code: 'ArrowLeft', key: 'ArrowLeft' });
    expect(stage.getAttribute('data-active-space')).toContain('__inf:');
  });

  it('MultiplayerLiveStrip renders hidden when empty and displays Phase 5 opponent progress chips when populated', () => {
    const { rerender } = render(<MultiplayerLiveStrip opponents={[]} />);
    expect(screen.queryByTestId('multiplayer-live-strip')).toBeNull();

    rerender(
      <MultiplayerLiveStrip
        opponents={[
          {
            sessionId: 'sess-1',
            displayName: 'Nova',
            status: 'playing',
            moveCount: 9,
            progressBps: 5000,
            miniBoard: {
              v: 1,
              activeSpaceIndex: 1,
              playerDepth: 2,
              parentContainerIndex: 0,
              entities: [],
              satisfiedRequired: 1,
              totalRequired: 2,
              progressBps: 5000,
              moveCount: 9,
              undoCount: 0,
              status: 'playing',
            },
          },
        ]}
      />,
    );
    const strip = screen.getByTestId('multiplayer-live-strip');
    expect(strip.textContent).toContain('Nova');
    expect(strip.textContent).toContain('9m');
    expect(strip.textContent).toContain('D2');
  });
});
