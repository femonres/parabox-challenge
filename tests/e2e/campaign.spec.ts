import {
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

test.describe('Campaign View — 5-world map, progression, celebration auto-advance, and Procedural Generator', () => {
  test('renders campaign map without horizontal overflow and enforces initial progression locks', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-campaign').click();

    await expect(page.getByTestId('campaign-map')).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const node1 = page.getByTestId('campaign-node-w1-1-threshold');
    const node2 = page.getByTestId('campaign-node-w1-2-push-first');

    await expect(node1).toBeVisible();
    await expect(node1).toHaveAttribute('data-status', 'unlocked');
    await expect(node1).toBeEnabled();

    await expect(node2).toBeVisible();
    await expect(node2).toHaveAttribute('data-status', 'locked');
    await expect(node2).toBeDisabled();
  });

  test('solves 1-1, displays victory overlay countdown, auto-advances to 1-2, and supports Stay cancellation', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-campaign').click();

    await page.getByTestId('campaign-node-w1-1-threshold').click();
    const banner = page.getByTestId('campaign-banner');
    await expect(banner).toContainText('1-1');
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    // Solve 1-1 First Threshold in 7 moves: R, R, R, L, L, L, U
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-up').click();

    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await expect(page.getByTestId('victory-countdown')).toContainText('1-2');

    // Auto-advance occurs after 2.8s without needing Stay/Next click
    await expect(banner).toContainText('1-2', { timeout: 8_000 });
    await expect(page.getByTestId('hud-status')).toHaveText('playing');

    // Solve 1-2 Push Before Enter in 4 moves: R, R, R, R, then click Stay to cancel auto-advance
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();

    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await expect(page.getByTestId('victory-countdown')).toContainText('1-3');
    await page.getByTestId('victory-stay-btn').click();
    await expect(page.getByTestId('victory-overlay')).toBeHidden();
    await expect(banner).toContainText('1-2');
  });

  test('generates deterministic BFS-certified procedural puzzle and plays it on real Phaser 3 board', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-campaign').click();

    const proceduralPanel = page.getByTestId('procedural-panel');
    await expect(proceduralPanel).toBeVisible();

    await page.getByTestId('campaign-gen-difficulty').selectOption('standard');
    await page.getByTestId('campaign-gen-seed').fill('parabox-e2e-seed');
    await page.getByTestId('campaign-gen-btn').click();

    await expect(proceduralPanel).toContainText('parabox-e2e-seed');
    await expect(proceduralPanel).toContainText('Par ');

    await page.getByTestId('campaign-gen-play-btn').click();
    await expect(page.getByTestId('campaign-banner')).toContainText('parabox-e2e-seed');
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);
  });
});
