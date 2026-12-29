import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Direction } from '@parabox/shared';
import { App } from '../App';
import { findCampaignLevelById } from '../data/campaign';
import { CAMPAIGN_PROGRESS_STORAGE_KEY } from '../data/campaignProgress';

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.removeItem(CAMPAIGN_PROGRESS_STORAGE_KEY);
});

const DIR_TESTID: Record<Direction, string> = {
  UP: 'touch-up',
  DOWN: 'touch-down',
  LEFT: 'touch-left',
  RIGHT: 'touch-right',
};

function clickSolution(campaignId: string): void {
  const entry = findCampaignLevelById(campaignId)!;
  for (const action of entry.solutionInputs) {
    if (action.type === 'move') {
      fireEvent.click(screen.getByTestId(DIR_TESTID[action.direction]));
    }
  }
}

describe('CampaignView v3 — 5-world map, progression, celebration auto-advance, and Infinite Procedural Generator', () => {
  it('displays 15 challenging campaign nodes with progressive unlocking, solves 1-1 (13 moves), and auto-advances to 1-2', () => {
    vi.useFakeTimers();
    render(<App />);

    fireEvent.click(screen.getByTestId('home-continue-campaign-btn'));
    expect(screen.getByTestId('campaign-map')).toBeDefined();

    const node1 = screen.getByTestId('campaign-node-w1-1-threshold');
    const node2 = screen.getByTestId('campaign-node-w1-2-push-first');
    expect(node1.getAttribute('data-status')).toBe('unlocked');
    expect(node2.getAttribute('data-status')).toBe('locked');
    expect(node2.hasAttribute('disabled')).toBe(true);

    // Launch 1-1 Anchored Alcove
    fireEvent.click(node1);
    expect(screen.getByTestId('campaign-banner').textContent).toContain('1-1');

    // Solve 1-1 via its BFS-optimal 13-move sequence
    clickSolution('w1-1-threshold');

    expect(screen.getByTestId('victory-overlay')).toBeDefined();
    expect(screen.getByTestId('victory-countdown').textContent).toContain('1-2');

    // Advance timer past 2.8s -> automatically transitions to 1-2 Corner Backstop
    act(() => {
      vi.advanceTimersByTime(3_000);
    });

    expect(screen.getByTestId('campaign-banner').textContent).toContain('1-2');
    expect(screen.getByTestId('hud-status').textContent).toBe('playing');

    // Returning to Campaign Map shows 1-1 completed with 3 stars and 1-2 unlocked
    fireEvent.click(screen.getByTestId('nav-campaign'));
    expect(screen.getByTestId('campaign-node-w1-1-threshold').getAttribute('data-status')).toBe(
      'completed',
    );
    expect(screen.getByTestId('campaign-node-w1-1-threshold').getAttribute('data-stars')).toBe('3');
    expect(screen.getByTestId('campaign-node-w1-2-push-first').getAttribute('data-status')).toBe(
      'unlocked',
    );
  });

  it('cancels auto-advance when clicking Stay and supports Unlock All including Infinity & Epsilon levels', () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByTestId('home-continue-campaign-btn'));

    // Unlock all makes World 5 Infinity & Epsilon Finale clickable immediately
    fireEvent.click(screen.getByTestId('campaign-unlock-all-btn'));
    expect(screen.getByTestId('campaign-node-w5-2-infinity-horizon').getAttribute('data-status')).toBe(
      'unlocked',
    );
    const node53 = screen.getByTestId('campaign-node-w5-3-epsilon-abyss');
    expect(node53.getAttribute('data-status')).toBe('unlocked');

    // Launch 1-1, solve, click Stay -> stays on 1-1 even after 5 seconds
    fireEvent.click(screen.getByTestId('campaign-node-w1-1-threshold'));
    clickSolution('w1-1-threshold');

    expect(screen.getByTestId('victory-countdown')).toBeDefined();
    fireEvent.click(screen.getByTestId('victory-stay-btn'));
    expect(screen.queryByTestId('victory-overlay')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('campaign-banner').textContent).toContain('1-1');
  });

  it('generates deterministic v3 BFS-certified procedural puzzles and launches them in Play or Editor', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-continue-campaign-btn'));

    const panel = screen.getByTestId('procedural-panel');
    expect(panel).toBeDefined();

    fireEvent.change(screen.getByTestId('campaign-gen-difficulty'), {
      target: { value: 'paradox' },
    });
    fireEvent.change(screen.getByTestId('campaign-gen-seed'), {
      target: { value: 'seed-droste-42' },
    });
    fireEvent.click(screen.getByTestId('campaign-gen-btn'));

    expect(panel.textContent).toContain('seed-droste-42');
    expect(panel.textContent).toContain('Par');

    // Open in PlayView
    fireEvent.click(screen.getByTestId('campaign-gen-play-btn'));
    expect(screen.getByTestId('campaign-banner').textContent).toContain('seed-droste-42');

    // Return to Campaign, randomize seed, generate again, and open in Editor with verified replay
    fireEvent.click(screen.getByTestId('nav-campaign'));
    fireEvent.click(screen.getByTestId('campaign-gen-random-btn'));
    fireEvent.click(screen.getByTestId('campaign-gen-btn'));
    fireEvent.click(screen.getByTestId('campaign-gen-edit-btn'));

    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('verified');
  });
});
