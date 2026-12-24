import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';

describe('EditorView v2 — perimeter openings, immovable/themeColor, procedural base, v1 upcast, and Playtest', () => {
  it('supports painting cells, undo/redo, and canonical v2 JSON export/import plus v1→v2 upcaster', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    const titleInput = screen.getByTestId('editor-title-input') as HTMLInputElement;
    expect(titleInput.value).toBe('Basic Push');

    // Paint wall at (0,1)
    fireEvent.click(screen.getByTestId('editor-tool-wall'));
    const cell = screen.getByTestId('editor-cell-0-1');
    expect(cell.getAttribute('data-wall')).toBe('false');
    fireEvent.click(cell);
    expect(screen.getByTestId('editor-cell-0-1').getAttribute('data-wall')).toBe('true');

    // Undo / Redo
    fireEvent.click(screen.getByTestId('editor-undo'));
    expect(screen.getByTestId('editor-cell-0-1').getAttribute('data-wall')).toBe('false');
    fireEvent.click(screen.getByTestId('editor-redo'));
    expect(screen.getByTestId('editor-cell-0-1').getAttribute('data-wall')).toBe('true');

    // Export canonical v2 JSON, mutate title, and re-import
    fireEvent.click(screen.getByTestId('editor-export-json'));
    const textarea = screen.getByTestId('editor-json-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toContain('"levelSchemaVersion": 2');

    const updatedJson = textarea.value.replace('"Basic Push"', '"Imported v2 Puzzle"');
    fireEvent.change(textarea, { target: { value: updatedJson } });
    fireEvent.click(screen.getByTestId('editor-import-json'));
    expect((screen.getByTestId('editor-title-input') as HTMLInputElement).value).toBe(
      'Imported v2 Puzzle',
    );

    // Import legacy v1 JSON -> automatically upcasts to v2 via LEVEL_UPCASTERS[1]
    const legacyV1 = {
      levelId: 'legacy-v1-test',
      levelSchemaVersion: 1,
      title: 'Legacy V1 Room',
      category: 'community',
      solvabilityStatus: 'unverified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          walls: [],
          goals: [
            {
              goalId: 'g1',
              position: { x: 3, y: 2 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        { entityId: 'p1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
        { entityId: 'b1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
      ],
    };
    fireEvent.change(textarea, { target: { value: JSON.stringify(legacyV1) } });
    fireEvent.click(screen.getByTestId('editor-import-json'));
    expect((screen.getByTestId('editor-title-input') as HTMLInputElement).value).toBe(
      'Legacy V1 Room',
    );
    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
  });

  it('inspects derived perimeter openings, supports themeColor/immovable, and enforces v2 Rules #4 and #5', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    // Load multi_opening_swallow template (5x5 inner space with Exit Only UP and Entry+Exit LEFT/RIGHT)
    fireEvent.change(screen.getByTestId('editor-template-select'), {
      target: { value: 'multi_opening_swallow' },
    });

    const inspector = screen.getByTestId('editor-perimeter-inspector');
    expect(inspector.textContent).toContain('UP · Exit Only');
    expect(inspector.textContent).toContain('LEFT · Entry + Exit');
    expect(inspector.textContent).toContain('RIGHT · Entry + Exit');
    expect(inspector.textContent).toContain('DOWN · Closed');

    // Toggle immovable flag on container
    const immovableCheckbox = screen.getByTestId('inspector-immovable-checkbox') as HTMLInputElement;
    expect(immovableCheckbox.checked).toBe(false);
    fireEvent.click(immovableCheckbox);
    expect((screen.getByTestId('inspector-immovable-checkbox') as HTMLInputElement).checked).toBe(
      true,
    );

    // Change space themeColor
    fireEvent.change(screen.getByTestId('editor-space-theme-select'), {
      target: { value: 'indigo' },
    });
    expect((screen.getByTestId('editor-space-theme-select') as HTMLSelectElement).value).toBe(
      'indigo',
    );

    // Seal all openings of space "inner" -> Rule #4 NO_OPEN_BORDER_CELLS blocks publish & Playtest
    const spaceList = screen.getByTestId('editor-space-list');
    fireEvent.click(within(spaceList).getByTestId('editor-space-inner'));
    fireEvent.click(screen.getByTestId('editor-tool-wall'));
    fireEvent.click(screen.getByTestId('editor-cell-1-0'));
    fireEvent.click(screen.getByTestId('editor-cell-3-0'));
    fireEvent.click(screen.getByTestId('editor-cell-0-2'));
    fireEvent.click(screen.getByTestId('editor-cell-4-2'));

    expect(screen.getByTestId('editor-validation-panel').textContent).toContain(
      'NO_OPEN_BORDER_CELLS',
    );
    expect(screen.getByTestId('editor-validation-status').textContent).toContain('NOT PUBLISHABLE');
    expect(screen.getByTestId('editor-playtest-btn').hasAttribute('disabled')).toBe(true);

    // Switch back to basic_push and erase required Player Goal -> Rule #5 MISSING_REQUIRED_PLAYER_GOAL
    fireEvent.change(screen.getByTestId('editor-template-select'), {
      target: { value: 'basic_push' },
    });
    fireEvent.click(screen.getByTestId('editor-tool-erase'));
    fireEvent.click(screen.getByTestId('editor-cell-2-2'));
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain(
      'MISSING_REQUIRED_PLAYER_GOAL',
    );
  });

  it('generates a certified procedural base and supports adding spaces cleanly', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    fireEvent.click(screen.getByTestId('editor-generate-procedural-btn'));
    expect((screen.getByTestId('editor-title-input') as HTMLInputElement).value).toContain(
      'Procedural Base',
    );
    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('verified');

    fireEvent.change(screen.getByTestId('editor-new-space-id'), { target: { value: 'vault-x' } });
    fireEvent.click(screen.getByTestId('editor-add-space-btn'));
    const spaceList = screen.getByTestId('editor-space-list');
    expect(within(spaceList).getByTestId('editor-space-vault-x').getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('runs Playtest flow and attaches solved replay to satisfy competitive publication', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    fireEvent.change(screen.getByTestId('editor-category-select'), {
      target: { value: 'competitive' },
    });
    expect(screen.getByTestId('editor-validation-status').textContent).toContain('NOT PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain(
      'COMPETITIVE_REPLAY_REQUIRED',
    );

    fireEvent.click(screen.getByTestId('editor-playtest-btn'));
    expect(screen.getByTestId('playtest-banner')).toBeDefined();

    // Solve Basic Push in 1 move RIGHT (pushes box to (3,2) and player lands on (2,2) player goal)
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(screen.getByTestId('playtest-banner').textContent).toContain(
      'verified replay attached',
    );
    // No auto-advance countdown during Editor Playtest
    expect(screen.queryByTestId('victory-countdown')).toBeNull();

    fireEvent.click(screen.getByTestId('return-to-editor-btn'));
    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('verified');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('Eligible');
  });
});
