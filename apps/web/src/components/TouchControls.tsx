import type { EngineAction } from '@parabox/shared';

export interface TouchControlsProps {
  readonly onAction: (action: EngineAction) => void;
  readonly isReady: boolean;
  readonly onToggleReady: () => void;
  readonly moveDisabled?: boolean;
  readonly undoDisabled?: boolean;
  readonly resetDisabled?: boolean;
  readonly compactMobile?: boolean;
  readonly canPeekOut?: boolean;
  readonly peekOut?: boolean;
  readonly onTogglePeekOut?: () => void;
}

export function TouchControls({
  onAction,
  isReady,
  onToggleReady,
  moveDisabled = false,
  undoDisabled = false,
  resetDisabled = false,
  compactMobile = false,
  canPeekOut = false,
  peekOut = false,
  onTogglePeekOut,
}: TouchControlsProps) {
  return (
    <section
      className={`touch-controls-panel ${compactMobile ? 'touch-controls-mobile' : ''}`}
      data-testid="touch-controls"
      aria-label="Touch and quick controls"
    >
      <div className="touch-dpad" role="group" aria-label="Directional movement pad">
        <div className="touch-dpad-spacer" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-pad"
          data-testid="touch-up"
          aria-label="Move Up"
          disabled={moveDisabled}
          onClick={() => onAction({ type: 'move', direction: 'UP' })}
        >
          ▲
        </button>
        <div className="touch-dpad-spacer" aria-hidden="true" />

        <button
          type="button"
          className="btn btn-pad"
          data-testid="touch-left"
          aria-label="Move Left"
          disabled={moveDisabled}
          onClick={() => onAction({ type: 'move', direction: 'LEFT' })}
        >
          ◀
        </button>
        <div className="touch-dpad-center" aria-hidden="true">
          ●
        </div>
        <button
          type="button"
          className="btn btn-pad"
          data-testid="touch-right"
          aria-label="Move Right"
          disabled={moveDisabled}
          onClick={() => onAction({ type: 'move', direction: 'RIGHT' })}
        >
          ▶
        </button>

        <div className="touch-dpad-spacer" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-pad"
          data-testid="touch-down"
          aria-label="Move Down"
          disabled={moveDisabled}
          onClick={() => onAction({ type: 'move', direction: 'DOWN' })}
        >
          ▼
        </button>
        <div className="touch-dpad-spacer" aria-hidden="true" />
      </div>

      <div
        className={`touch-actions ${compactMobile ? 'touch-actions-mobile' : ''}`}
        role="group"
        aria-label="Session actions"
      >
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="touch-undo"
          aria-label="Undo last move"
          disabled={undoDisabled}
          onClick={() => onAction({ type: 'undo' })}
        >
          ↶ Undo
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="touch-reset"
          aria-label="Reset puzzle"
          disabled={resetDisabled}
          onClick={() => onAction({ type: 'reset' })}
        >
          ↺ Reset
        </button>
        {compactMobile && canPeekOut && onTogglePeekOut ? (
          <button
            type="button"
            className={`btn ${peekOut ? 'btn-primary' : 'btn-outline'}`}
            data-testid="peek-out-btn"
            aria-pressed={peekOut}
            aria-label={peekOut ? 'Stop peeking outside' : 'Peek outside into parent space'}
            onClick={onTogglePeekOut}
          >
            {peekOut ? '◉ Peeking' : '◎ Peek'}
          </button>
        ) : null}
        <button
          type="button"
          className={`btn ${isReady ? 'btn-success' : 'btn-outline'}`}
          data-testid="touch-ready"
          aria-pressed={isReady}
          data-ready={isReady ? 'true' : 'false'}
          onClick={onToggleReady}
        >
          {isReady ? '✓ Ready' : '○ Ready'}
        </button>
      </div>
    </section>
  );
}
