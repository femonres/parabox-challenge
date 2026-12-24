import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  ColorId,
  EngineAction,
  EngineEvent,
  LevelDefinition,
  SpaceId,
} from '@parabox/shared';
import type { EngineState } from '@parabox/game-engine';
import {
  PhaserBoardAdapter,
  type BoardRendererType,
} from '../phaser/PhaserBoardAdapter';

export interface GameBoardProps {
  readonly state: EngineState;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly level?: LevelDefinition;
  readonly readOnly?: boolean;
  readonly onAction?: (action: EngineAction) => void;
  readonly overlay?: ReactNode;
}

export function GameBoard({
  state,
  events,
  level,
  readOnly = false,
  onAction,
  overlay,
}: GameBoardProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<PhaserBoardAdapter | null>(null);
  const [rendererType, setRendererType] = useState<BoardRendererType>('fallback');
  const [peekOut, setPeekOut] = useState<boolean>(false);

  const player = state.entities.get(state.compiled.playerEntityId);
  const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
  const playerPos = player?.position ?? { x: 0, y: 0 };
  const containmentDepth = player?.containmentStack.length ?? 0;
  const activeSpace = state.compiled.spacesById.get(activeSpaceId);

  const themeColors = useMemo(() => {
    const map = new Map<SpaceId, ColorId | null>();
    if (level) {
      for (const space of level.spaces) {
        map.set(space.spaceId, space.themeColor ?? null);
      }
    }
    return map;
  }, [level]);

  // Reset peek-out automatically whenever player returns to root depth 0
  useEffect(() => {
    if (containmentDepth === 0 && peekOut) {
      setPeekOut(false);
    }
  }, [containmentDepth, peekOut]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }
    const adapter = new PhaserBoardAdapter({
      readOnly,
      ...(onAction ? { onAction } : {}),
      onPeekOutChange: (nextPeek) => {
        setPeekOut(nextPeek);
      },
      onRendererChange: (nextRenderer) => {
        setRendererType(nextRenderer);
      },
    });
    adapterRef.current = adapter;
    adapter.mount(host);
    adapter.syncState(state, events, { themeColors, peekOut: false });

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
    adapterRef.current?.syncState(state, events, {
      themeColors,
      peekOut: containmentDepth > 0 && peekOut,
    });
  }, [state, events, themeColors, peekOut, containmentDepth]);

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
          {containmentDepth > 0 ? (
            <button
              type="button"
              className={`btn btn-sm ${peekOut ? 'btn-primary' : 'btn-outline'}`}
              data-testid="peek-out-btn"
              aria-pressed={peekOut}
              title="Peek outside into parent space (or hold Space)"
              onClick={() => setPeekOut((prev) => !prev)}
            >
              {peekOut ? '◉ Peeking Out' : '◎ Peek Out'}
            </button>
          ) : null}
          <span className="pill pill-subtle">
            {readOnly ? 'Read-Only Viewport' : 'WASD / Arrows · Space Peek · Z Undo · R Reset'}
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
        data-peek-out={containmentDepth > 0 && peekOut ? 'true' : 'false'}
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

        {overlay}
      </div>
    </div>
  );
}
