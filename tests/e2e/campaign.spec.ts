import {
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

test.describe('Campaign View — v3.0.0 5-world map, progression, celebration auto-advance, Unlock All (∞), and BFS Procedural Generator', () => {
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

  test('solves 1-1 (13 moves), auto-advances to 1-2, solves 1-2 (10 moves) with Stay, and unlocks World 5 Infinity Horizon (∞)', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-campaign').click();

    await page.getByTestId('campaign-node-w1-1-threshold').click();
    const banner = page.getByTestId('campaign-banner');
    await expect(banner).toContainText('1-1');
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    // Solve 1-1 Anchored Alcove in 13 moves: R, R, R, R, U, R, L, D, L, L, L, U, U
    const w11Moves = [
      'touch-right',
      'touch-right',
      'touch-right',
      'touch-right',
      'touch-up',
      'touch-right',
      'touch-left',
      'touch-down',
      'touch-left',
      'touch-left',
      'touch-left',
      'touch-up',
      'touch-up',
    ] as const;
    for (const btnId of w11Moves) {
      await page.getByTestId(btnId).click();
    }

    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await expect(page.getByTestId('victory-countdown')).toContainText('1-2');

    // Auto-advance occurs after 2.8s without needing Stay/Next click
    await expect(banner).toContainText('1-2', { timeout: 8_000 });
    await expect(page.getByTestId('hud-status')).toHaveText('playing');

    // Solve 1-2 Corner Backstop in 10 moves: D, L, D, R, R, R, R, U, U, U, then cancel auto-advance with Stay
    const w12Moves = [
      'touch-down',
      'touch-left',
      'touch-down',
      'touch-right',
      'touch-right',
      'touch-right',
      'touch-right',
      'touch-up',
      'touch-up',
      'touch-up',
    ] as const;
    for (const btnId of w12Moves) {
      await page.getByTestId(btnId).click();
    }

    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await expect(page.getByTestId('victory-countdown')).toContainText('1-3');
    await page.getByTestId('victory-stay-btn').click();
    await expect(page.getByTestId('victory-overlay')).toBeHidden();
    await expect(banner).toContainText('1-2');

    // Return to Campaign Map, click Unlock All, and launch World 5 Infinity Horizon (∞)
    await page.getByTestId('nav-campaign').click();
    await page.getByTestId('campaign-unlock-all-btn').click();
    const node52 = page.getByTestId('campaign-node-w5-2-infinity-horizon');
    await expect(node52).toHaveAttribute('data-status', 'unlocked');
    await expect(node52).toBeEnabled();
    await node52.click();

    await expect(banner).toContainText('5-2');
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);
  });

  test('generates anti-trivial BFS-certified procedural puzzle (standard Par >= 12) and launches on real Phaser 3 board', async ({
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
    const panelText = await proceduralPanel.textContent();
    const match = panelText?.match(/Par\s+(\d+)/) ?? null;
    expect(match).not.toBeNull();
    if (match !== null) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(12);
    }

    await page.getByTestId('campaign-gen-play-btn').click();
    await expect(page.getByTestId('campaign-banner')).toContainText('parabox-e2e-seed');
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);
  });
});
