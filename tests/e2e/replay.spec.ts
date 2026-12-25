import {
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

interface ReplayJsonShape {
  finalResult: {
    finalStateHash: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

function isReplayJsonShape(value: unknown): value is ReplayJsonShape {
  if (typeof value !== 'object' || value === null || !('finalResult' in value)) {
    return false;
  }
  const finalResult = (value as { finalResult: unknown }).finalResult;
  return (
    typeof finalResult === 'object' &&
    finalResult !== null &&
    'finalStateHash' in finalResult &&
    typeof (finalResult as { finalStateHash: unknown }).finalStateHash === 'string'
  );
}

test.describe('Replay View — deterministic verification, playback controls, checkpoints, and tamper detection', () => {
  test('renders verified replay on read-only Phaser 3 board and supports step, playback, scrubber, and restart', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-replay').click();

    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const badge = page.getByTestId('replay-verification-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(badge).toContainText('VERIFIED');

    const stage = page.getByTestId('game-board-stage');
    const stepCounter = page.getByTestId('replay-step-counter');
    const stepHash = page.getByTestId('replay-step-hash');

    await expect(stepCounter).toHaveText('0 / 7');
    const initialHash = await stepHash.textContent();
    expect(initialHash).toBeTruthy();
    if (initialHash === null) {
      throw new Error('Expected initial replay step hash to be non-null');
    }

    // Read-only viewport must ignore keyboard movement inputs
    await page.keyboard.press('ArrowRight');
    await expect(stepCounter).toHaveText('0 / 7');
    await expect(stage).toHaveAttribute('data-move-count', '0');

    // Step forward into inner container space
    await page.getByTestId('replay-step-forward').click();
    await expect(stepCounter).toHaveText('1 / 7');
    await expect(stage).toHaveAttribute('data-active-space', 'inner');
    await expect(stage).toHaveAttribute('data-containment-depth', '1');
    await expect(stepHash).not.toHaveText(initialHash);

    // Start playback and verify automatic progression, then scrub to final solved step
    const playPauseBtn = page.getByTestId('replay-play-pause');
    await playPauseBtn.click();
    await expect(playPauseBtn).toContainText('Pause');
    await expect(stepCounter).not.toHaveText('1 / 7');

    // Scrub to step 7 -> stops playback and displays solved state
    const scrubber = page.getByTestId('replay-scrubber');
    await scrubber.fill('7');
    await expect(stepCounter).toHaveText('7 / 7');
    await expect(stage).toHaveAttribute('data-engine-status', 'solved');

    // Step back -> 6 / 7
    await page.getByTestId('replay-step-back').click();
    await expect(stepCounter).toHaveText('6 / 7');

    // Restart -> 0 / 7 and restores initial state hash
    await page.getByTestId('replay-restart').click();
    await expect(stepCounter).toHaveText('0 / 7');
    await expect(stepHash).toHaveText(initialHash);
  });

  test('verifies periodic @25 checkpoints and rejects tampered stepHash and finalStateHash payloads', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-replay').click();

    const sampleSelect = page.getByTestId('replay-sample-select');
    const badge = page.getByTestId('replay-verification-badge');

    // 1. v3.0.0 Option B showcase (Infinity Mirror Lab, 13 moves)
    await sampleSelect.selectOption('sample-infinity-mirror-lab');
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(page.getByTestId('replay-step-counter')).toHaveText('0 / 13');

    // 2. 28-move sample with periodic checkpoint @25
    await sampleSelect.selectOption('sample-checkpoint-25');
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(badge).toContainText('Checkpoints (every 25): 1');

    // 2. Built-in tampered stepHashes[0] sample
    await sampleSelect.selectOption('sample-tampered');
    await expect(badge).toHaveAttribute('data-verdict', 'INVALID');
    await expect(badge).toContainText('STEP_HASH_MISMATCH');

    // 3. Manual tampering of finalStateHash on Chromatic Nest via JSON editor
    await sampleSelect.selectOption('sample-chromatic-nest');
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');

    const jsonInput = page.getByTestId('replay-json-input');
    const rawJson = await jsonInput.inputValue();
    const parsed: unknown = JSON.parse(rawJson);
    if (!isReplayJsonShape(parsed)) {
      throw new Error('Unexpected ReplayPayload JSON shape in replay-json-input');
    }

    const origHash = parsed.finalResult.finalStateHash;
    const tamperedChar = origHash.endsWith('a') ? 'b' : 'a';
    parsed.finalResult.finalStateHash = `${origHash.slice(0, -1)}${tamperedChar}`;

    await jsonInput.fill(JSON.stringify(parsed, null, 2));
    await page.getByTestId('replay-load-json-btn').click();

    await expect(badge).toHaveAttribute('data-verdict', 'INVALID');
    await expect(badge).toContainText('FINAL_HASH_MISMATCH');
  });
});
