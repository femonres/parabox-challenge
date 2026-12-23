import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';

describe('EditorView — @parabox/level-editor integration, GR-09 validation, and Playtest', () => {
  it('supports painting cells, undo/redo, and canonical JSON export/import', () => {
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

    // Undo removes the wall; Redo restores it
    const undoBtn = screen.getByTestId('editor-undo');
    const redoBtn = screen.getByTestId('editor-redo');
    expect(undoBtn.hasAttribute('disabled')).toBe(false);

    fireEvent.click(undoBtn);
    expect(screen.getByTestId('editor-cell-0-1').getAttribute('data-wall')).toBe('false');

    fireEvent.click(redoBtn);
    expect(screen.getByTestId('editor-cell-0-1').getAttribute('data-wall')).toBe('true');

    // Export canonical JSON, mutate title in JSON, and re-import
    fireEvent.click(screen.getByTestId('editor-export-json'));
    const textarea = screen.getByTestId('editor-json-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toContain('"levelSchemaVersion": 1');

    const updatedJson = textarea.value.replace('"Basic Push"', '"Imported Puzzle"');
    fireEvent.change(textarea, { target: { value: updatedJson } });
    fireEvent.click(screen.getByTestId('editor-import-json'));

    expect((screen.getByTestId('editor-title-input') as HTMLInputElement).value).toBe(
      'Imported Puzzle',
    );
  });

  it('reports EVEN_SIDE_WITH_OPENING (GR-09 rule #4) when resizing an open container space to an even dimension', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    // Load recursive_container template (container-outer opens LEFT & RIGHT into space "inner")
    fireEvent.change(screen.getByTestId('editor-template-select'), {
      target: { value: 'recursive_container' },
    });

    // Select space "inner" from editor-space-list
    const spaceList = screen.getByTestId('editor-space-list');
    const innerBtn = within(spaceList).getByTestId('editor-space-inner');
    fireEvent.click(innerBtn);

    // Resize height from 5 to 4 (even height breaks LEFT/RIGHT openings!)
    fireEvent.change(screen.getByTestId('editor-space-height'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('editor-resize-btn'));

    const validationPanel = screen.getByTestId('editor-validation-panel');
    expect(validationPanel.textContent).toContain('EVEN_SIDE_WITH_OPENING');
    expect(screen.getByTestId('editor-validation-status').textContent).toContain('NOT PUBLISHABLE');
    expect(screen.getByTestId('editor-playtest-btn').hasAttribute('disabled')).toBe(true);
  });

  it('adds a new space and switches active space selection cleanly', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    fireEvent.change(screen.getByTestId('editor-new-space-id'), { target: { value: 'vault-x' } });
    fireEvent.click(screen.getByTestId('editor-add-space-btn'));

    const spaceList = screen.getByTestId('editor-space-list');
    const vaultBtn = within(spaceList).getByTestId('editor-space-vault-x');
    expect(vaultBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('runs Playtest flow and attaches solved replay to satisfy competitive publication', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('nav-editor'));

    // Switch basic_push template to competitive -> requires verification replay
    fireEvent.change(screen.getByTestId('editor-category-select'), {
      target: { value: 'competitive' },
    });
    expect(screen.getByTestId('editor-validation-status').textContent).toContain('NOT PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain(
      'COMPETITIVE_REPLAY_REQUIRED',
    );

    // Launch playtest
    fireEvent.click(screen.getByTestId('editor-playtest-btn'));
    expect(screen.getByTestId('playtest-banner')).toBeDefined();

    // Solve Basic Push in 1 move RIGHT (pushes box-1 from (2,2) to goal (3,2))
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(screen.getByTestId('playtest-banner').textContent).toContain(
      'verified replay attached',
    );

    // Return to editor -> competitive level is now verified and publishable!
    fireEvent.click(screen.getByTestId('return-to-editor-btn'));
    expect(screen.getByTestId('editor-validation-status').textContent).toBe('PUBLISHABLE');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('verified');
    expect(screen.getByTestId('editor-validation-panel').textContent).toContain('Eligible');
  });
});
