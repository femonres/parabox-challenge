import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import {
  AUTH_TOKEN_STORAGE_KEY,
  CLIENT_ID_STORAGE_KEY,
  PLAYER_NAME_STORAGE_KEY,
} from '../data/playerPrefs';

const DEFAULT_DESKTOP_WIDTH = 1280;
const DEFAULT_DESKTOP_HEIGHT = 800;

function resetViewportAndSession(): void {
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: DEFAULT_DESKTOP_WIDTH,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: DEFAULT_DESKTOP_HEIGHT,
    });
    if (window.location.search) {
      window.history.replaceState(null, '', '/');
    }
    try {
      window.localStorage.removeItem(PLAYER_NAME_STORAGE_KEY);
      window.localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup issues in restricted environments
    }
  }
}

beforeEach(() => {
  resetViewportAndSession();
});

afterEach(() => {
  cleanup();
  resetViewportAndSession();
});
