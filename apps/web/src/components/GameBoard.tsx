import { useEffect, useRef, useState } from 'react';
import type { EngineAction, EngineEvent } from '@parabox/shared';
import type { EngineState } from '@parabox/game-engine';
import {
  PhaserBoardAdapter,
  type BoardRendererType,
} from '../phaser/PhaserBoardAdapter';

export interface GameBoardProps {
  readonly state: EngineState;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly readOnly?: boolean;
  readonly onAction?: (action: EngineAction) => void;
}

export function GameBoard({
  state,
  events,
  readOnly = false,
  onAction,
}: GameBoardProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<PhaserBoardAdapter | null>(null);
  const [rendererType, setRendererType] = useState<BoardRendererType>('fallback');

  const player = state.entities.get(state.compiled.playerEntityId);
  const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
  const playerPos = player?.position ?? { x: 0, y: 0 };
  const containmentDepth = player?.containmentStack.length ?? 0;
  const activeSpace = state.compiled.spacesById.get(activeSpaceId);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }
    const adapter = new PhaserBoardAdapter({
      readOnly,
      ...(onAction ? { onAction } : {}),
      onRendererChange: (nextRenderer) => {
        setRendererType(nextRenderer);
      },
    });
    adapterRef.current = adapter;
    adapter.mount(host);
    adapter.syncState(state, events);

    return () => {
      adapter.destroy();
      adapterRef.current = null;
    };
    // Mount Phaser once per GameBoard lifecycle; state/callbacks sync in dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    adapterRef.current?.setReadOnly(readOnly);
  }, [readOnly]);

  useEffect(() => {
    adapterRef.current?.setOnAction(onAction);
  }, [onAction]);

  useEffect(() => {
    adapterRef.current?.syncState(state, events);
  }, [state, events]);

  const stackTrail =
    player && player.containmentStack.length > 0
      ? `${state.compiled.rootSpaceId} → ${player.containmentStack.join(' → ')}`
      : `${activeSpaceId} (root)`;

  return (
    <div className="board-shell">
      <div className="board-toolbar">
        <div className="board-breadcrumb" title={stackTrail}>
          <span className="pill pill-accent">Space: {activeSpaceId}</span>
          <span className="pill pill-muted">Depth: {containmentDepth}</span>
          {player && player.containmentStack.length > 0 ? (
            <span className="board-stack-trail">{player.containmentStack.join(' › ')}</span>
          ) : null}
        </div>
        <div className="board-meta-tags">
          <span className="pill pill-subtle">
            {readOnly ? 'Read-Only Viewport' : 'WASD / Arrows · Z Undo · R Reset'}
          </span>
          <span className="pill pill-renderer">{rendererType.toUpperCase()}</span>
        </div>
      </div>

      <div
        className={`board-stage ${state.status === 'solved' ? 'board-stage-solved' : ''}`}
        data-testid="game-board-stage"
        data-active-space={activeSpaceId}
        data-player-pos={`${playerPos.x},${playerPos.y}`}
        data-containment-depth={String(containmentDepth)}
        data-engine-status={state.status}
        data-move-count={String(state.moveCount)}
        data-renderer-type={rendererType}
        role="region"
        aria-label={`Puzzle board in space ${activeSpaceId}, player at column ${playerPos.x} row ${playerPos.y}, depth ${containmentDepth}`}
      >
        <div ref={canvasHostRef} className="board-canvas-host" />

        {rendererType === 'fallback' && activeSpace ? (
          <div className="board-fallback-overlay" aria-hidden="true">
            <div className="board-fallback-badge">
              Headless Canvas Fallback · {activeSpace.spaceId} ({activeSpace.width}×
              {activeSpace.height})
            </div>
            <div className="board-fallback-coords">
              Player @ ({playerPos.x}, {playerPos.y}) · Depth {containmentDepth} · Moves{' '}
              {state.moveCount}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
