import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { CAMPAIGN_PROGRESS_STORAGE_KEY } from '../data/campaignProgress';
import {
  AUTH_TOKEN_STORAGE_KEY,
  CLIENT_ID_STORAGE_KEY,
  PLAYER_NAME_STORAGE_KEY,
} from '../data/playerPrefs';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem(CAMPAIGN_PROGRESS_STORAGE_KEY);
});

describe('HomeView, ServerSettingsModal & ?join= Deep-Link Routing (Phase 5.5)', () => {
  it('opens on clean HomeView with 4 intuitive cards, identity chip, audio, and settings modal', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<App />);

    // HomeView is active by default with zero automatic network requests
    expect(screen.getByTestId('home-view')).toBeTruthy();
    expect(screen.getByTestId('home-card-play')).toBeTruthy();
    expect(screen.getByTestId('home-card-multiplayer')).toBeTruthy();
    expect(screen.getByTestId('home-card-hub')).toBeTruthy();
    expect(screen.getByTestId('home-card-studio')).toBeTruthy();
    expect(screen.queryByTestId('nav-home')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Header utilities: Set Name chip, Audio Mute, and Settings Gear
    const identityBtn = screen.getByTestId('player-identity-btn');
    expect(identityBtn.textContent).toContain('Set Name');
    expect(screen.getByTestId('audio-mute-btn')).toBeTruthy();

    // Open Settings Modal via gear button and persist nickname + token
    fireEvent.click(screen.getByTestId('server-settings-btn'));
    expect(screen.getByTestId('server-settings-modal')).toBeTruthy();

    fireEvent.change(screen.getByTestId('settings-player-name-input'), {
      target: { value: 'Nova_Pilot' },
    });
    fireEvent.change(screen.getByTestId('mp-token-input'), {
      target: { value: 'eyJ.persisted.token' },
    });
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    expect(screen.queryByTestId('server-settings-modal')).toBeNull();
    expect(screen.getByTestId('player-identity-btn').textContent).toContain('@Nova_Pilot');
    expect(window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY)).toBe('Nova_Pilot');
    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe('eyJ.persisted.token');
    expect(window.localStorage.getItem(CLIENT_ID_STORAGE_KEY)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // Clear Session resets nickname and token cleanly
    fireEvent.click(screen.getByTestId('player-identity-btn'));
    fireEvent.click(screen.getByTestId('settings-clear-session-btn'));
    fireEvent.click(screen.getByTestId('settings-save-btn'));
    expect(screen.getByTestId('player-identity-btn').textContent).toContain('Set Name');
    expect(window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('navigates between Home cards and secondary views with compact ← Menu bar', () => {
    render(<App />);

    // Free Play button opens PlayView with compact nav header
    fireEvent.click(screen.getByTestId('home-open-play'));
    expect(screen.getByTestId('game-board-stage')).toBeTruthy();
    expect(screen.getByTestId('nav-home')).toBeTruthy();
    expect(screen.getByTestId('nav-campaign')).toBeTruthy();
    expect(screen.getByTestId('nav-multiplayer')).toBeTruthy();

    // Return to Home via ← Menu
    fireEvent.click(screen.getByTestId('nav-home'));
    expect(screen.getByTestId('home-view')).toBeTruthy();

    // Studio card Editor & Replays buttons
    fireEvent.click(screen.getByTestId('home-open-editor'));
    expect(screen.getByTestId('editor-title-input')).toBeTruthy();

    fireEvent.click(screen.getByTestId('nav-home'));
    fireEvent.click(screen.getByTestId('home-open-replay'));
    expect(screen.getByTestId('replay-verification-badge')).toBeTruthy();
  });

  it('shows Continue Campaign and launches next unsolved level when campaign progress exists', () => {
    window.localStorage.setItem(
      CAMPAIGN_PROGRESS_STORAGE_KEY,
      JSON.stringify({
        completed: {
          'w1-1-threshold': { bestMoves: 13, stars: 3 },
        },
        unlockAll: false,
      }),
    );

    render(<App />);
    const continueBtn = screen.getByTestId('home-continue-campaign-btn');
    expect(continueBtn.textContent).toContain('Continue Campaign');
    expect(continueBtn.textContent).toContain('1-2');

    fireEvent.click(continueBtn);
    expect(screen.getByTestId('campaign-banner').textContent).toContain('1-2');
  });

  it('routes ?join=<ROOM_ID> directly to MultiplayerView with pre-filled room code', async () => {
    window.history.replaceState(null, '', '/?join=LANROOM77');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'parabox-multiplayer',
            version: '0.1.0',
            engineRulesVersion: '3.0.0',
            guestAuthEnabled: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);

    // Opened directly into MultiplayerView (bypassing HomeView)
    expect(screen.queryByTestId('home-view')).toBeNull();
    expect(screen.getByTestId('mp-invite-banner').textContent).toContain('LANROOM77');
    expect((screen.getByTestId('mp-join-room-id-input') as HTMLInputElement).value).toBe(
      'LANROOM77',
    );

    await waitFor(() => {
      expect(screen.getByTestId('mp-guest-card')).toBeTruthy();
    });
  });
});
