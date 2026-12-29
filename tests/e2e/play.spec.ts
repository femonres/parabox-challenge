import {
  closeMobileDrawerIfOpen,
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoPlayFromHome,
  isMobilePlayMode,
  openMobileDrawerIfNeeded,
  openRecordedReplayFromPlay,
  selectPlayLevel,
  selectPlayMode,
  swipeOnBoard,
  test,
} from './helpers.js';

test.describe('Play View — v3.0.0 Phaser 3 RTT, Mobile Game Mode, Swipe, Focus Mode & Recursive Puzzles', () => {
  test('renders real Phaser 3 board, supports PV-01 controls, audio mute, peek-out, mobile drawer/swipe, or desktop Focus Mode', async ({
    page,
  }) => {
    await gotoPlayFromHome(page);
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const stage = page.getByTestId('game-board-stage');
    await expect(stage).toHaveAttribute('data-active-space', 'root');
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(stage).toHaveAttribute('data-engine-status', 'playing');

    const isMobile = await isMobilePlayMode(page);
    if (isMobile) {
      await expect(page.getByTestId('mobile-game-bar')).toBeVisible();
      await openMobileDrawerIfNeeded(page);
      await expect(page.getByTestId('mobile-details-drawer')).toBeVisible();
      await expect(page.getByTestId('level-select')).toBeVisible();
      await closeMobileDrawerIfOpen(page);
    } else {
      const focusBtn = page.getByTestId('focus-mode-btn');
      await expect(focusBtn).toBeVisible();
      await expect(focusBtn).toHaveAttribute('aria-pressed', 'false');
      await focusBtn.click();
      await expect(focusBtn).toHaveAttribute('aria-pressed', 'true');
      await focusBtn.click();
      await expect(focusBtn).toHaveAttribute('aria-pressed', 'false');
    }

    const touchControls = page.getByTestId('touch-controls');
    await expect(touchControls).toBeVisible();
    await expect(page.getByTestId('touch-up')).toBeVisible();
    await expect(page.getByTestId('touch-down')).toBeVisible();
    await expect(page.getByTestId('touch-left')).toBeVisible();
    await expect(page.getByTestId('touch-right')).toBeVisible();
    await expect(page.getByTestId('touch-undo')).toBeVisible();
    await expect(page.getByTestId('touch-reset')).toBeVisible();

    const readyBtn = page.getByTestId('touch-ready');
    await expect(readyBtn).toBeVisible();
    await expect(readyBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(readyBtn).toHaveAttribute('data-ready', 'false');
    await readyBtn.click();
    await expect(readyBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(readyBtn).toHaveAttribute('data-ready', 'true');
    await readyBtn.click();
    await expect(readyBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle WebAudio mute button in header
    const muteBtn = page.getByTestId('audio-mute-btn');
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

    // Exercise swipe gesture directly on game-board-stage (UP -> (1,1))
    await swipeOnBoard(page, 'UP');
    await expect(stage).toHaveAttribute('data-player-pos', '1,1');
    await expect(page.getByTestId('hud-moves')).toHaveText('1');

    await page.getByTestId('touch-down').click();
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');
    await expect(page.getByTestId('hud-moves')).toHaveText('2');

    await page.getByTestId('touch-left').click();
    await expect(stage).toHaveAttribute('data-player-pos', '0,2');
    await expect(page.getByTestId('hud-moves')).toHaveText('3');

    await page.getByTestId('touch-undo').click();
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');
    await expect(page.getByTestId('hud-moves')).toHaveText('3');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await closeMobileDrawerIfOpen(page);

    await expect(page.getByTestId('peek-out-btn')).toHaveCount(0);
    await page.getByTestId('touch-right').click();
    await expect(stage).toHaveAttribute('data-active-space', 'inner');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');

    const peekOutBtn = page.getByTestId('peek-out-btn');
    await expect(peekOutBtn).toBeVisible();
    await expect(stage).toHaveAttribute('data-peek-out', 'false');
    await peekOutBtn.click();
    await expect(peekOutBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(stage).toHaveAttribute('data-peek-out', 'true');
    await peekOutBtn.click();
    await expect(stage).toHaveAttribute('data-peek-out', 'false');

    await page.getByTestId('touch-reset').click();
    await expect(stage).toHaveAttribute('data-active-space', 'root');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');
    await expect(page.getByTestId('hud-moves')).toHaveText('0');
  });

  test('solves Recursive Threshold (7 moves), verifies entry/exit telemetry, and opens verified Replay View', async ({
    page,
  }) => {
    await gotoPlayFromHome(page);
    await expectRealPhaserBoard(page);

    const stage = page.getByTestId('game-board-stage');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('level-select')).toHaveValue('intro-recursive-entry');
    await closeMobileDrawerIfOpen(page);

    // 1. Enter container into inner space
    await page.getByTestId('touch-right').click();
    await expect(stage).toHaveAttribute('data-active-space', 'inner');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expect(page.getByTestId('hud-depth')).toHaveText('1');

    // 2-3. Push inner box onto inner goal
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-space')).toHaveText('inner');
    await expect(page.getByTestId('hud-progress')).toHaveText('50%');
    await closeMobileDrawerIfOpen(page);

    // 4-6. Return to left edge and exit back to root space
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await expect(stage).toHaveAttribute('data-active-space', 'root');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(page.getByTestId('hud-depth')).toHaveText('0');

    // 7. Move UP onto root player goal -> solved + celebration overlay
    await page.getByTestId('touch-up').click();
    await expect(stage).toHaveAttribute('data-engine-status', 'solved');
    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(page.getByTestId('hud-moves')).toHaveText('7');
    await expect(page.getByTestId('hud-goals')).toHaveText('2/2');

    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await page.getByTestId('victory-stay-btn').click();
    await expect(page.getByTestId('victory-overlay')).toBeHidden();

    // Open recorded replay directly in Replay View
    await openRecordedReplayFromPlay(page);
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const badge = page.getByTestId('replay-verification-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(badge).toContainText('VERIFIED');
    await expect(page.getByTestId('replay-step-counter')).toHaveText('0 / 7');
  });

  test('enforces GR-08 undo/reset rules across normal and competitive modes', async ({ page }) => {
    await gotoPlayFromHome(page);

    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('mode-select')).toHaveValue('normal');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');
    await closeMobileDrawerIfOpen(page);

    await page.getByTestId('touch-up').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');

    await page.getByTestId('touch-undo').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');
    await closeMobileDrawerIfOpen(page);

    await page.getByTestId('touch-reset').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('0');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-undos')).toHaveText('0');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');
    await closeMobileDrawerIfOpen(page);

    // Competitive mode: max 10 undos and reset retains accumulated move/undo cost
    await selectPlayMode(page, 'competitive');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('10');
    await closeMobileDrawerIfOpen(page);

    await page.getByTestId('touch-up').click();
    await page.getByTestId('touch-undo').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('9');
    await closeMobileDrawerIfOpen(page);

    await page.getByTestId('touch-reset').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await openMobileDrawerIfNeeded(page);
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('9');
    await closeMobileDrawerIfOpen(page);
  });

  test('solves Ouroboros Paradox (GR-06) via keyboard and runs Infinity Mirror Lab (v3.0.0 RTT/∞/ε) on real Phaser 3 board', async ({
    page,
  }) => {
    await gotoPlayFromHome(page);
    await expectRealPhaserBoard(page);

    await selectPlayLevel(page, 'ouroboros-paradox');

    const stage = page.getByTestId('game-board-stage');
    await expect(stage).toHaveAttribute('data-active-space', 'loop');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(page.getByTestId('hud-depth')).toHaveText('0');

    // Depth 0 -> 1 (self-entry)
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-active-space', 'loop');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expect(stage).toHaveAttribute('data-player-pos', '0,2');
    await expect(page.getByTestId('hud-depth')).toHaveText('1');

    // Push sealed box onto goal and exit back to depth 0
    await page.keyboard.press('KeyW');
    await page.keyboard.press('KeyS');
    await page.keyboard.press('KeyA');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(page.getByTestId('hud-depth')).toHaveText('0');

    // Move down onto player goal -> solved
    await page.keyboard.press('ArrowDown');
    await expect(stage).toHaveAttribute('data-engine-status', 'solved');
    await expect(page.getByTestId('hud-status')).toHaveText('solved');

    // Switch to v3.0.0 Infinity Mirror Lab showcase (RTT/Nested Viewports + swap/flipH/∞/ε)
    await selectPlayLevel(page, 'infinity-mirror-lab');
    await expectRealPhaserBoard(page);
    await expect(stage).toHaveAttribute('data-active-space', 'lab');
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');

    // Step DOWN into epsilon_box (ε) -> __eps:inst-eps-lab:1 at depth 1 without errors
    await page.getByTestId('touch-down').click();
    await expect(stage).toHaveAttribute('data-active-space', '__eps:inst-eps-lab:1');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expectNoHorizontalOverflow(page);
  });
});
