import {
  test as base,
  expect,
  type ConsoleMessage,
  type Page,
} from '@playwright/test';

export interface RuntimeErrorCollector {
  readonly errors: string[];
  readonly detach: () => void;
}

/**
 * Attaches listeners for browser `console` (`type === 'error'`) and uncaught `pageerror`
 * events so any runtime error in Chromium, Firefox, or WebKit fails the test explicitly.
 */
export function attachRuntimeErrorGuards(page: Page): RuntimeErrorCollector {
  const errors: string[] = [];

  const onConsole = (message: ConsoleMessage): void => {
    if (message.type() === 'error') {
      errors.push(`[console.error] ${message.text()}`);
    }
  };

  const onPageError = (error: Error): void => {
    errors.push(`[pageerror] ${error.message}`);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  return {
    errors,
    detach: (): void => {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    },
  };
}

export const test = base.extend<{ runtimeErrorGuard: void }>({
  runtimeErrorGuard: [
    async ({ page }, use): Promise<void> => {
      const collector = attachRuntimeErrorGuards(page);
      await use();
      collector.detach();
      expect(
        collector.errors,
        `Unexpected browser console/page errors:\n${collector.errors.join('\n')}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Navigates to the web app root and waits for the Home View main menu to render.
 */
export async function gotoHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home-view')).toBeVisible();
}

/**
 * Navigates from Home View into Free Play (`PlayView`) and waits for the board stage.
 */
export async function gotoPlayFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  await page.getByTestId('home-open-play').click();
  await expect(page.getByTestId('game-board-stage')).toBeVisible();
}

/**
 * Navigates from Home View into the Campaign Map (`CampaignView`).
 */
export async function gotoCampaignFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  const openMapBtn = page.getByTestId('home-open-campaign');
  if (await openMapBtn.isVisible()) {
    await openMapBtn.click();
  } else {
    await page.getByTestId('home-continue-campaign-btn').click();
  }
  await expect(page.getByTestId('campaign-map')).toBeVisible();
}

/**
 * Navigates from Home View into Live Multiplayer (`MultiplayerView`).
 */
export async function gotoMultiplayerFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  await page.getByTestId('home-card-multiplayer').click();
  await expect(page.getByTestId('mp-health-status')).toBeVisible();
}

/**
 * Navigates from Home View into the Async Hub (`HubView`).
 */
export async function gotoHubFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  await page.getByTestId('home-card-hub').click();
  await expect(page.getByTestId('hub-connection-status')).toBeVisible();
}

/**
 * Navigates from Home View into Level Studio (`EditorView`).
 */
export async function gotoEditorFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  await page.getByTestId('home-open-editor').click();
  await expect(page.getByTestId('editor-grid')).toBeVisible();
}

/**
 * Navigates from Home View into Deterministic Replay (`ReplayView`).
 */
export async function gotoReplayFromHome(page: Page): Promise<void> {
  await gotoHome(page);
  await page.getByTestId('home-open-replay').click();
  await expect(page.getByTestId('replay-verification-badge')).toBeVisible();
}

/**
 * Exits an active Campaign PlayView back to the Campaign Map across Desktop and Touch Focus modes.
 */
export async function exitPlayToCampaign(page: Page): Promise<void> {
  const focusBack = page.getByTestId('focus-back-btn');
  if (await focusBack.isVisible()) {
    await focusBack.click();
  } else {
    await page.getByTestId('nav-campaign').click();
  }
  await expect(page.getByTestId('campaign-map')).toBeVisible();
}

/**
 * Opens `server-settings-modal` from the global header, configures Multiplayer server URL
 * (and optional JWT token), and saves before entering MultiplayerView.
 */
export async function configureMultiplayerViaSettingsModal(
  page: Page,
  serverUrl: string,
  token?: string,
): Promise<void> {
  await page.getByTestId('server-settings-btn').click();
  const modal = page.getByTestId('server-settings-modal');
  await expect(modal).toBeVisible();
  await page.getByTestId('mp-server-url-input').fill(serverUrl);
  if (token !== undefined) {
    await page.getByTestId('mp-token-input').fill(token);
  }
  await page.getByTestId('settings-save-btn').click();
  await expect(modal).toBeHidden();
}

/**
 * Intercepts requests to the default Colyseus port (`127.0.0.1:2567`) so offline/initial-mount
 * health auto-checks resolve cleanly to `Offline` without `net::ERR_CONNECTION_REFUSED` errors.
 */
export async function mockDefaultMultiplayerOffline(
  page: Page,
  onRequest?: (url: string) => void,
): Promise<void> {
  await page.route('http://127.0.0.1:2567/**', async (route): Promise<void> => {
    onRequest?.(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: 'Offline' } }),
    });
  });
}

/**
 * Verifies that Phaser 3 initialized a real WebGL or 2D Canvas renderer (not fallback)
 * and mounted a visible `<canvas>` with real dimensions (>= 150x150).
 */
export async function expectRealPhaserBoard(page: Page): Promise<void> {
  const stage = page.getByTestId('game-board-stage');
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute('data-renderer-type', /^(webgl|canvas)$/);

  const canvas = stage.locator('canvas');
  await expect(canvas).toBeVisible();

  await expect(async () => {
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.width).toBeGreaterThanOrEqual(150);
      expect(box.height).toBeGreaterThanOrEqual(150);
    }
  }).toPass();
}

/**
 * Verifies that the current viewport has no horizontal layout overflow.
 */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate((): { scrollWidth: number; innerWidth: number } => {
    const browserGlobal = globalThis as unknown as {
      readonly innerWidth: number;
      readonly document: {
        readonly documentElement: {
          readonly scrollWidth: number;
        };
      };
    };
    return {
      scrollWidth: browserGlobal.document.documentElement.scrollWidth,
      innerWidth: browserGlobal.innerWidth,
    };
  });

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
}

/**
 * Verifies that the current viewport has no vertical layout overflow (`scrollHeight <= innerHeight + 2`).
 */
export async function expectNoVerticalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate((): { scrollHeight: number; innerHeight: number } => {
    const browserGlobal = globalThis as unknown as {
      readonly innerHeight: number;
      readonly document: {
        readonly documentElement: {
          readonly scrollHeight: number;
        };
      };
    };
    return {
      scrollHeight: browserGlobal.document.documentElement.scrollHeight,
      innerHeight: browserGlobal.innerHeight,
    };
  });

  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 2);
}

/**
 * Returns true when PlayView is rendered in Mobile Game Mode (<= 768px) with `mobile-drawer-btn`.
 */
export async function isMobilePlayMode(page: Page): Promise<boolean> {
  await expect(
    page.locator('[data-testid="mobile-drawer-btn"], [data-testid="level-select"]').first(),
  ).toBeVisible();
  return page.getByTestId('mobile-drawer-btn').isVisible();
}

/**
 * Opens `mobile-details-drawer` when running in Mobile Game Mode; no-op on desktop.
 */
export async function openMobileDrawerIfNeeded(page: Page): Promise<boolean> {
  const isMobile = await isMobilePlayMode(page);
  if (!isMobile) {
    return false;
  }
  const drawer = page.getByTestId('mobile-details-drawer');
  if (!(await drawer.isVisible())) {
    await page.getByTestId('mobile-drawer-btn').click();
    await expect(drawer).toBeVisible();
  }
  return true;
}

/**
 * Closes `mobile-details-drawer` if currently open.
 */
export async function closeMobileDrawerIfOpen(page: Page): Promise<void> {
  const drawer = page.getByTestId('mobile-details-drawer');
  if (await drawer.isVisible()) {
    await page.getByRole('button', { name: 'Close puzzle details' }).click();
    await expect(drawer).toBeHidden();
  }
}

/**
 * Selects a catalog level in PlayView (handling mobile drawer transparently) and blurs the select.
 */
export async function selectPlayLevel(page: Page, levelId: string): Promise<void> {
  const isMobile = await openMobileDrawerIfNeeded(page);
  const levelSelect = page.getByTestId('level-select');
  await levelSelect.selectOption(levelId);
  if (isMobile) {
    await expect(page.getByTestId('mobile-details-drawer')).toBeHidden();
  } else {
    await levelSelect.blur();
  }
}

/**
 * Selects a rules mode (`normal` | `competitive`) in PlayView across desktop and mobile.
 */
export async function selectPlayMode(
  page: Page,
  mode: 'normal' | 'competitive',
): Promise<void> {
  const isMobile = await openMobileDrawerIfNeeded(page);
  const modeSelect = page.getByTestId('mode-select');
  await modeSelect.selectOption(mode);
  if (isMobile) {
    await closeMobileDrawerIfOpen(page);
  }
}

/**
 * Opens the recorded replay from PlayView (inside the mobile drawer on <= 768px viewports).
 */
export async function openRecordedReplayFromPlay(page: Page): Promise<void> {
  await openMobileDrawerIfNeeded(page);
  await page.getByTestId('open-replay-btn').click();
}

/**
 * Performs a directional pointer swipe gesture directly on `game-board-stage`.
 */
export async function swipeOnBoard(
  page: Page,
  direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT',
): Promise<void> {
  const stage = page.getByTestId('game-board-stage');
  await expect(stage).toBeVisible();
  const box = await stage.boundingBox();
  if (box === null) {
    throw new Error('Expected game-board-stage boundingBox to be non-null');
  }
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const delta = 64;
  const dx = direction === 'RIGHT' ? delta : direction === 'LEFT' ? -delta : 0;
  const dy = direction === 'DOWN' ? delta : direction === 'UP' ? -delta : 0;

  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 6 });
  await page.mouse.up();
}
