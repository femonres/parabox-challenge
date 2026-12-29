import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';

describe('EditorView v3 — swap/infinity/epsilon tools, flipH/flipV, SpecialTile presets, v1→v3 upcast, and Playtest', () => {
  it('supports painting cells, undo/redo, canonical v3 JSON export/import, and chained v1→v2→v3 upcaster', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-open-editor'));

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

    // Export canonical v3 JSON, mutate title, and re-import
    fireEvent.click(screen.getByTestId('editor-export-json'));
    const textarea = screen.getByTestId('editor-json-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toContain('"levelSchemaVersion": 3');

    const updatedJson = textarea.value.replace('"Basic Push"', '"Imported v3 Puzzle"');
    fireEvent.change(textarea, { target: { value: updatedJson } });
    fireEvent.click(screen.getByTestId('editor-import-json'));
    expect((screen.getByTestId('editor-title-input') as HTMLInputElement).value).toBe(
      'Imported v3 Puzzle',
    );

    // Import legacy v1 JSON -> automatically upcasts v1 -> v2 -> v3 via LEVEL_UPCASTERS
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

  it('supports v3 tools (swap_box, infinity_box, epsilon_box), flipH/flipV flags, and SpecialTile presets', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-open-editor'));

    // Paint swap_box at (1, 1)
    fireEvent.click(screen.getByTestId('editor-tool-swap_box'));
    fireEvent.click(screen.getByTestId('editor-cell-1-1'));
    expect(screen.getByTestId('editor-cell-1-1').getAttribute('data-entity-kind')).toBe('swap_box');

    // Paint infinity_box at (1, 3) and toggle flipH & flipV in inspector
    fireEvent.click(screen.getByTestId('editor-tool-infinity_box'));
    fireEvent.click(screen.getByTestId('editor-cell-1-3'));
    expect(screen.getByTestId('editor-cell-1-3').getAttribute('data-entity-kind')).toBe(
      'infinity_box',
    );

    const flipH = screen.getByTestId('inspector-fliph-checkbox') as HTMLInputElement;
    const flipV = screen.getByTestId('inspector-flipv-checkbox') as HTMLInputElement;
    expect(flipH.checked).toBe(false);
    expect(flipV.checked).toBe(false);
    fireEvent.click(flipH);
    fireEvent.click(flipV);
    expect((screen.getByTestId('inspector-fliph-checkbox') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('inspector-flipv-checkbox') as HTMLInputElement).checked).toBe(true);

    // Paint epsilon_box at (3, 3)
    fireEvent.click(screen.getByTestId('editor-tool-epsilon_box'));
    fireEvent.click(screen.getByTestId('editor-cell-3-3'));
    expect(screen.getByTestId('editor-cell-3-3').getAttribute('data-entity-kind')).toBe(
      'epsilon_box',
    );
    expect(screen.getByTestId('editor-perimeter-inspector').textContent).toContain('__eps:');

    // Paint v3 SpecialTile presets: pressure_plate, gate, one_way, ice
    fireEvent.click(screen.getByTestId('editor-tool-special_tile'));
    fireEvent.change(screen.getByTestId('editor-tile-preset-select'), {
      target: { value: 'pressure_plate' },
    });
    fireEvent.click(screen.getByTestId('editor-cell-2-1'));
    expect(screen.getByTestId('editor-cell-2-1').getAttribute('data-tile-type')).toBe(
      'pressure_plate',
    );

    fireEvent.change(screen.getByTestId('editor-tile-preset-select'), {
      target: { value: 'ice' },
    });
    fireEvent.click(screen.getByTestId('editor-cell-3-1'));
    expect(screen.getByTestId('editor-cell-3-1').getAttribute('data-tile-type')).toBe('ice');

    fireEvent.change(screen.getByTestId('editor-tile-preset-select'), {
      target: { value: 'one_way' },
    });
    fireEvent.change(screen.getByTestId('editor-tile-direction-select'), {
      target: { value: 'UP' },
    });
    fireEvent.click(screen.getByTestId('editor-cell-2-3'));
    expect(screen.getByTestId('editor-cell-2-3').getAttribute('data-tile-type')).toBe('one_way');

    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
  });

  it('inspects derived perimeter openings, supports themeColor/immovable, and enforces Rules #4 and #5', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('home-open-editor'));

    fireEvent.change(screen.getByTestId('editor-template-select'), {
      target: { value: 'multi_opening_swallow' },
    });

    const inspector = screen.getByTestId('editor-perimeter-inspector');
    expect(inspector.textContent).toContain('UP · Exit Only');
    expect(inspector.textContent).toContain('LEFT · Entry + Exit');
    expect(inspector.textContent).toContain('RIGHT · Entry + Exit');
    expect(inspector.textContent).toContain('DOWN · Closed');

    const immovableCheckbox = screen.getByTestId('inspector-immovable-checkbox') as HTMLInputElement;
    expect(immovableCheckbox.checked).toBe(false);
    fireEvent.click(immovableCheckbox);
    expect((screen.getByTestId('inspector-immovable-checkbox') as HTMLInputElement).checked).toBe(
      true,
    );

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
    fireEvent.click(screen.getByTestId('home-open-editor'));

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
    fireEvent.click(screen.getByTestId('home-open-editor'));

    fireEvent.change(screen.getByTestId('editor-category-select'), {
      target: { value: 'competitive' },
    });
    expect(screen.getByTestId('editor-validation-status').textContent).toContain('NOT PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain(
      'COMPETITIVE_REPLAY_REQUIRED',
    );

    fireEvent.click(screen.getByTestId('editor-playtest-btn'));
    expect(screen.getByTestId('playtest-banner')).toBeDefined();

    fireEvent.click(screen.getByTestId('touch-right'));
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(screen.getByTestId('playtest-banner').textContent).toContain(
      'verified replay attached',
    );
    expect(screen.queryByTestId('victory-countdown')).toBeNull();

    fireEvent.click(screen.getByTestId('return-to-editor-btn'));
    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('verified');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('Eligible');
  });
});
