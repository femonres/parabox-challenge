import {
  expect,
  expectNoHorizontalOverflow,
  expectNoVerticalOverflow,
  expectRealPhaserBoard,
  gotoHome,
  gotoPlayFromHome,
  test,
} from './helpers.js';

const TOUCH_FOCUS_VIEWPORTS = [
  { label: 'phone portrait', width: 390, height: 844, expectedLayout: 'portrait' },
  { label: 'phone landscape', width: 844, height: 390, expectedLayout: 'landscape' },
  { label: 'tablet portrait', width: 820, height: 1180, expectedLayout: 'portrait' },
  { label: 'tablet landscape', width: 1024, height: 768, expectedLayout: 'landscape' },
] as const;

test.describe('Home View & Automatic Touch Focus Mode', () => {
  test('renders 4-card Home menu, saves/clears Server Settings modal, and supports round-trip navigation via nav-home', async ({
    page,
  }) => {
    await gotoHome(page);
    await expectNoHorizontalOverflow(page);

    // 4 primary cards + utility header controls
    await expect(page.getByTestId('home-card-play')).toBeVisible();
    await expect(page.getByTestId('home-card-multiplayer')).toBeVisible();
    await expect(page.getByTestId('home-card-hub')).toBeVisible();
    await expect(page.getByTestId('home-card-studio')).toBeVisible();

    await expect(page.getByTestId('home-continue-campaign-btn')).toBeVisible();
    await expect(page.getByTestId('home-open-play')).toBeVisible();
    await expect(page.getByTestId('home-open-editor')).toBeVisible();
    await expect(page.getByTestId('home-open-replay')).toBeVisible();
    await expect(page.getByTestId('player-identity-btn')).toBeVisible();
    await expect(page.getByTestId('server-settings-btn')).toBeVisible();
    await expect(page.getByTestId('audio-mute-btn')).toBeVisible();
    await expect(page.getByTestId('nav-home')).toHaveCount(0);

    // Open Server & Player Settings modal, save nickname, verify reflection in header & Home
    await page.getByTestId('server-settings-btn').click();
    const modal = page.getByTestId('server-settings-modal');
    await expect(modal).toBeVisible();
    await page.getByTestId('settings-player-name-input').fill('QA_Navigator');
    await page.getByTestId('settings-api-url-input').fill('http://127.0.0.1:3001');
    await page.getByTestId('settings-save-btn').click();
    await expect(modal).toBeHidden();

    await expect(page.getByTestId('player-identity-btn')).toContainText('@QA_Navigator');
    await expect(page.getByTestId('home-view')).toContainText('@QA_Navigator');

    // Clear session from modal and verify reset
    await page.getByTestId('player-identity-btn').click();
    await expect(modal).toBeVisible();
    await page.getByTestId('settings-clear-session-btn').click();
    await expect(page.getByTestId('settings-player-name-input')).toHaveValue('');
    await page.getByTestId('settings-save-btn').click();
    await expect(modal).toBeHidden();
    await expect(page.getByTestId('player-identity-btn')).toContainText('Set Name');

    // Round-trip navigation via nav-home across Campaign, Editor, Replay, and Hub
    await page.getByTestId('home-continue-campaign-btn').click();
    await expect(page.getByTestId('campaign-map')).toBeVisible();
    await expect(page.getByTestId('nav-home')).toBeVisible();
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-view')).toBeVisible();

    await page.getByTestId('home-open-editor').click();
    await expect(page.getByTestId('editor-grid')).toBeVisible();
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-view')).toBeVisible();

    await page.getByTestId('home-open-replay').click();
    await expect(page.getByTestId('replay-verification-badge')).toBeVisible();
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-view')).toBeVisible();

    await page.getByTestId('home-card-hub').click();
    await expect(page.getByTestId('hub-connection-status')).toBeVisible();
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-view')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  for (const vp of TOUCH_FOCUS_VIEWPORTS) {
    test(`activates Touch Focus Mode (${vp.expectedLayout}) at ${vp.width}x${vp.height} (${vp.label}) with zero overflow and real Phaser input`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoPlayFromHome(page);

      // Global header must stay hidden while Touch Focus Mode is active
      await expect(page.locator('header.app-header')).toHaveCount(0);
      await expect(page.locator(`[data-focus-layout="${vp.expectedLayout}"]`)).toBeVisible();
      await expect(page.getByTestId('focus-back-btn')).toBeVisible();
      await expect(page.getByTestId('mobile-drawer-btn')).toBeVisible();

      await expectRealPhaserBoard(page);
      await expectNoHorizontalOverflow(page);
      await expectNoVerticalOverflow(page);

      // Real recursive movement inside Touch Focus Mode
      const stage = page.getByTestId('game-board-stage');
      await expect(stage).toHaveAttribute('data-active-space', 'root');
      await page.getByTestId('touch-right').click();
      await expect(stage).toHaveAttribute('data-active-space', 'inner');
      await expect(page.getByTestId('hud-moves')).toHaveText('1');

      // Exit Touch Focus back to Home View and restore global header
      await page.getByTestId('focus-back-btn').click();
      await expect(page.getByTestId('home-view')).toBeVisible();
      await expect(page.locator('header.app-header')).toBeVisible();
    });
  }
});
