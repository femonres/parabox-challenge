import {
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

test.describe('Play View — Phaser 3 rendering, PV-01 touch controls, GR-08 modes, and recursive puzzles', () => {
  test('renders real Phaser 3 board without horizontal overflow and supports PV-01 touch controls', async ({
    page,
  }) => {
    await gotoApp(page);
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const stage = page.getByTestId('game-board-stage');
    await expect(stage).toHaveAttribute('data-active-space', 'root');
    await expect(stage).toHaveAttribute('data-player-pos', '1,2');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(stage).toHaveAttribute('data-engine-status', 'playing');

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
    await expect(readyBtn).toHaveAttribute('data-ready', 'false');

    // Toggle WebAudio mute button in header
    const muteBtn = page.getByTestId('audio-mute-btn');
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

    // Exercise all 4 PV-01 directional buttons + undo + peek-out + reset
    await page.getByTestId('touch-up').click();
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
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-moves')).toHaveText('3');

    await expect(page.getByTestId('peek-out-btn')).toHaveCount(0);
    await page.getByTestId('touch-right').click();
    await expect(stage).toHaveAttribute('data-active-space', 'inner');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expect(page.getByTestId('hud-last-event')).toContainText('entered_box');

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
    await expect(page.getByTestId('hud-undos')).toHaveText('0');
  });

  test('solves Recursive Threshold (7 moves), verifies entry/exit telemetry, and opens verified Replay View', async ({
    page,
  }) => {
    await gotoApp(page);
    await expectRealPhaserBoard(page);

    const stage = page.getByTestId('game-board-stage');
    await expect(page.getByTestId('level-select')).toHaveValue('intro-recursive-entry');

    // 1. Enter container into inner space
    await page.getByTestId('touch-right').click();
    await expect(stage).toHaveAttribute('data-active-space', 'inner');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expect(page.getByTestId('hud-space')).toHaveText('inner');
    await expect(page.getByTestId('hud-depth')).toHaveText('1');
    await expect(page.getByTestId('hud-last-event')).toContainText('entered_box');

    // 2-3. Push inner box onto inner goal
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await expect(page.getByTestId('hud-progress')).toHaveText('50%');

    // 4-6. Return to left edge and exit back to root space
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await expect(stage).toHaveAttribute('data-active-space', 'root');
    await expect(stage).toHaveAttribute('data-containment-depth', '0');
    await expect(page.getByTestId('hud-space')).toHaveText('root');
    await expect(page.getByTestId('hud-depth')).toHaveText('0');
    await expect(page.getByTestId('hud-last-event')).toContainText('exited_box');

    // 7. Move UP onto root player goal -> solved + celebration overlay
    await page.getByTestId('touch-up').click();
    await expect(stage).toHaveAttribute('data-engine-status', 'solved');
    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(page.getByTestId('hud-moves')).toHaveText('7');
    await expect(page.getByTestId('hud-goals')).toHaveText('2/2');
    await expect(page.getByTestId('hud-progress')).toHaveText('100%');
    await expect(page.getByTestId('hud-last-event')).toContainText('level_solved');

    await expect(page.getByTestId('victory-overlay')).toBeVisible();
    await page.getByTestId('victory-stay-btn').click();
    await expect(page.getByTestId('victory-overlay')).toBeHidden();

    // Open recorded replay directly in Replay View
    await page.getByTestId('open-replay-btn').click();
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const badge = page.getByTestId('replay-verification-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(badge).toContainText('VERIFIED');
    await expect(page.getByTestId('replay-step-counter')).toHaveText('0 / 7');
  });

  test('enforces GR-08 undo/reset rules across normal and competitive modes', async ({ page }) => {
    await gotoApp(page);

    // Normal mode: unlimited undos (∞) and reset clears accumulated cost
    await expect(page.getByTestId('mode-select')).toHaveValue('normal');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');

    await page.getByTestId('touch-up').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');

    await page.getByTestId('touch-undo').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');

    await page.getByTestId('touch-reset').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('0');
    await expect(page.getByTestId('hud-undos')).toHaveText('0');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('∞');

    // Competitive mode: max 10 undos and reset retains accumulated move/undo cost
    await page.getByTestId('mode-select').selectOption('competitive');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('10');

    await page.getByTestId('touch-up').click();
    await page.getByTestId('touch-undo').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('9');

    await page.getByTestId('touch-reset').click();
    await expect(page.getByTestId('hud-moves')).toHaveText('1');
    await expect(page.getByTestId('hud-undos')).toHaveText('1');
    await expect(page.getByTestId('hud-remaining-undos')).toHaveText('9');
  });

  test('solves Ouroboros Paradox (GR-06 self-containment) via global keyboard controls', async ({
    page,
  }) => {
    await gotoApp(page);
    await expectRealPhaserBoard(page);

    const levelSelect = page.getByTestId('level-select');
    await levelSelect.selectOption('ouroboros-paradox');
    // Blur select so PhaserBoardAdapter global keydown listener captures keyboard input
    await levelSelect.blur();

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
    await expect(page.getByTestId('hud-progress')).toHaveText('100%');
  });
});
