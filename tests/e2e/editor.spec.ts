import {
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

test.describe('Editor View — cell painting, undo/redo, JSON serialization, GR-09 validation, and Playtest', () => {
  test('paints walls, supports undo/redo, exports/imports canonical JSON, and fits without horizontal overflow', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-editor').click();
    await expect(page.getByTestId('editor-grid')).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const titleInput = page.getByTestId('editor-title-input');
    await expect(titleInput).toHaveValue('Basic Push');

    // Paint a wall at (0, 1)
    await page.getByTestId('editor-tool-wall').click();
    const cell = page.getByTestId('editor-cell-0-1');
    await expect(cell).toHaveAttribute('data-wall', 'false');
    await cell.click();
    await expect(cell).toHaveAttribute('data-wall', 'true');

    // Undo removes wall; Redo restores wall
    const undoBtn = page.getByTestId('editor-undo');
    const redoBtn = page.getByTestId('editor-redo');
    await expect(undoBtn).toBeEnabled();

    await undoBtn.click();
    await expect(cell).toHaveAttribute('data-wall', 'false');
    await expect(redoBtn).toBeEnabled();

    await redoBtn.click();
    await expect(cell).toHaveAttribute('data-wall', 'true');

    // Export canonical JSON, mutate title, and re-import
    await page.getByTestId('editor-export-json').click();
    const jsonTextarea = page.getByTestId('editor-json-textarea');
    await expect(jsonTextarea).toHaveValue(/"levelSchemaVersion": 1/);
    const exportedJson = await jsonTextarea.inputValue();
    expect(exportedJson).toContain('"Basic Push"');

    const updatedJson = exportedJson.replace('"Basic Push"', '"Imported Puzzle"');
    await jsonTextarea.fill(updatedJson);
    await page.getByTestId('editor-import-json').click();

    await expect(titleInput).toHaveValue('Imported Puzzle');
  });

  test('enforces GR-09 rule #4 (EVEN_SIDE_WITH_OPENING) and blocks invalid Playtest', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-editor').click();
    await expect(page.getByTestId('editor-grid')).toBeVisible();

    await page.getByTestId('editor-template-select').selectOption('recursive_container');
    const spaceList = page.getByTestId('editor-space-list');
    const innerSpaceBtn = spaceList.getByTestId('editor-space-inner');
    await innerSpaceBtn.click();
    await expect(innerSpaceBtn).toHaveAttribute('aria-pressed', 'true');

    const heightInput = page.getByTestId('editor-space-height');
    await expect(heightInput).toHaveValue('5');
    await heightInput.fill('4');
    await page.getByTestId('editor-resize-btn').click();

    const validationPanel = page.getByTestId('editor-validation-panel');
    await expect(validationPanel).toContainText('EVEN_SIDE_WITH_OPENING');
    await expect(page.getByTestId('editor-validation-status')).toContainText('NOT PUBLISHABLE');
    await expect(page.getByTestId('editor-playtest-btn')).toBeDisabled();
  });

  test('completes Playtest verification flow to unlock competitive publication', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-editor').click();
    await expect(page.getByTestId('editor-grid')).toBeVisible();

    // Switch template round-trip back to basic_push and set category to competitive
    await page.getByTestId('editor-template-select').selectOption('recursive_container');
    await page.getByTestId('editor-template-select').selectOption('basic_push');
    await page.getByTestId('editor-category-select').selectOption('competitive');

    const validationPanel = page.getByTestId('editor-validation-panel');
    const validationStatus = page.getByTestId('editor-validation-status');
    await expect(validationPanel).toContainText('COMPETITIVE_REPLAY_REQUIRED');
    await expect(validationStatus).toContainText('NOT PUBLISHABLE');

    const playtestBtn = page.getByTestId('editor-playtest-btn');
    await expect(playtestBtn).toBeEnabled();
    await playtestBtn.click();

    const playtestBanner = page.getByTestId('playtest-banner');
    await expect(playtestBanner).toBeVisible();
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    // Solve Basic Push in 1 move RIGHT
    await page.getByTestId('touch-right').click();
    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(playtestBanner).toContainText('verified replay attached');

    // Return to editor and confirm verified competitive eligibility
    await page.getByTestId('return-to-editor-btn').click();
    await expect(validationStatus).toHaveText('PUBLISHABLE');
    await expect(validationPanel).toContainText('verified');
    await expect(validationPanel).toContainText('Eligible');
  });
});
