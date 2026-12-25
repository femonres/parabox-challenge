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

    // Export canonical v3 JSON, mutate title, and re-import
    await page.getByTestId('editor-export-json').click();
    const jsonTextarea = page.getByTestId('editor-json-textarea');
    await expect(jsonTextarea).toHaveValue(/"levelSchemaVersion": 3/);
    const exportedJson = await jsonTextarea.inputValue();
    expect(exportedJson).toContain('"Basic Push"');

    const updatedJson = exportedJson.replace('"Basic Push"', '"Imported Puzzle"');
    await jsonTextarea.fill(updatedJson);
    await page.getByTestId('editor-import-json').click();

    await expect(titleInput).toHaveValue('Imported Puzzle');
  });

  test('inspects perimeter openings, supports v3 Option B tools (swap_box/infinity_box/epsilon_box/flipH/special tiles), and enforces v3 Rules #4 and #5', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-editor').click();
    await expect(page.getByTestId('editor-grid')).toBeVisible();

    // Verify v3 Option B tools & Special Tile preset selector
    await expect(page.getByTestId('editor-tool-swap_box')).toBeVisible();
    await expect(page.getByTestId('editor-tool-infinity_box')).toBeVisible();
    await expect(page.getByTestId('editor-tool-epsilon_box')).toBeVisible();
    const tilePresetSelect = page.getByTestId('editor-tile-preset-select');
    await expect(tilePresetSelect).toBeVisible();
    await tilePresetSelect.selectOption('ice');
    await expect(tilePresetSelect).toHaveValue('ice');

    await page.getByTestId('editor-template-select').selectOption('multi_opening_swallow');
    const inspector = page.getByTestId('editor-perimeter-inspector');
    await expect(inspector).toContainText('UP · Exit Only');
    await expect(inspector).toContainText('LEFT · Entry + Exit');
    await expect(inspector).toContainText('RIGHT · Entry + Exit');
    await expect(inspector).toContainText('DOWN · Closed');

    const immovableCheckbox = page.getByTestId('inspector-immovable-checkbox');
    await expect(immovableCheckbox).not.toBeChecked();
    await immovableCheckbox.click();
    await expect(immovableCheckbox).toBeChecked();

    const flipHCheckbox = page.getByTestId('inspector-fliph-checkbox');
    await expect(flipHCheckbox).not.toBeChecked();
    await flipHCheckbox.click();
    await expect(flipHCheckbox).toBeChecked();

    const themeSelect = page.getByTestId('editor-space-theme-select');
    await themeSelect.selectOption('indigo');
    await expect(themeSelect).toHaveValue('indigo');

    const spaceList = page.getByTestId('editor-space-list');
    const innerSpaceBtn = spaceList.getByTestId('editor-space-inner');
    await innerSpaceBtn.click();
    await expect(innerSpaceBtn).toHaveAttribute('aria-pressed', 'true');

    // Seal all openings on space "inner" -> Rule #4 NO_OPEN_BORDER_CELLS blocks publish & Playtest
    await page.getByTestId('editor-tool-wall').click();
    await page.getByTestId('editor-cell-1-0').click();
    await page.getByTestId('editor-cell-3-0').click();
    await page.getByTestId('editor-cell-0-2').click();
    await page.getByTestId('editor-cell-4-2').click();

    const validationPanel = page.getByTestId('editor-validation-panel');
    await expect(validationPanel).toContainText('NO_OPEN_BORDER_CELLS');
    await expect(page.getByTestId('editor-validation-status')).toContainText('NOT PUBLISHABLE');
    await expect(page.getByTestId('editor-playtest-btn')).toBeDisabled();

    // Erase required Player Goal on basic_push -> Rule #5 MISSING_REQUIRED_PLAYER_GOAL
    await page.getByTestId('editor-template-select').selectOption('basic_push');
    await page.getByTestId('editor-tool-erase').click();
    await page.getByTestId('editor-cell-2-2').click();
    await expect(validationPanel).toContainText('MISSING_REQUIRED_PLAYER_GOAL');
    await expect(page.getByTestId('editor-validation-status')).toContainText('NOT PUBLISHABLE');

    // Generate certified procedural base
    await page.getByTestId('editor-generate-procedural-btn').click();
    await expect(page.getByTestId('editor-title-input')).toHaveValue(/Procedural Base/);
    await expect(page.getByTestId('editor-validation-status')).toHaveText('PUBLISHABLE');
    await expect(validationPanel).toContainText('verified');
    await expectNoHorizontalOverflow(page);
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
