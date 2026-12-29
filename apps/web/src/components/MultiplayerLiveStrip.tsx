import { useMemo } from 'react';
import type { LevelDefinition, MiniBoardView } from '@parabox/shared';
import {
  compileStaticLevel,
  isSpaceWall,
  normalizeLimits,
  type CompiledSpace,
  type CompiledStaticLevel,
  type EntityState,
} from '@parabox/game-engine';
import { resolveColorSwatch } from '../phaser/palette';

export interface MultiplayerOpponentSummary {
  readonly sessionId: string;
  readonly displayName: string;
  readonly avatarInitials?: string;
  readonly accentColor?: string;
  readonly status: 'playing' | 'solved' | 'disconnected';
  readonly moveCount: number;
  readonly progressBps: number;
  readonly miniBoard?: MiniBoardView;
}

export interface MultiplayerLiveStripProps {
  readonly opponents?: ReadonlyArray<MultiplayerOpponentSummary>;
  readonly compiledLevel?: CompiledStaticLevel | null;
  readonly level?: LevelDefinition | null;
  readonly layout?: 'horizontal' | 'vertical';
}

const MINI_CELL_SIZE = 10;

interface MiniBoardSvgProps {
  readonly sessionId: string;
  readonly displayName: string;
  readonly miniBoard: MiniBoardView;
  readonly compiledLevel: CompiledStaticLevel | null;
}

function resolveMiniSpace(
  compiledLevel: CompiledStaticLevel | null,
  miniBoard: MiniBoardView,
): {
  readonly width: number;
  readonly height: number;
  readonly space: CompiledSpace | null;
} {
  if (compiledLevel) {
    const spaceId = compiledLevel.orderedSpaceIds[miniBoard.activeSpaceIndex];
    if (spaceId !== undefined) {
      const space = compiledLevel.spacesById.get(spaceId) ?? null;
      if (space) {
        return { width: space.width, height: space.height, space };
      }
    }
  }

  let maxX = 4;
  let maxY = 4;
  for (const [, x, y] of miniBoard.entities) {
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    width: Math.min(16, Math.max(5, maxX + 1)),
    height: Math.min(16, Math.max(5, maxY + 1)),
    space: null,
  };
}

function resolveEntityStyle(def: EntityState | undefined, entityIndex: number): {
  readonly shape: 'circle' | 'box' | 'container';
  readonly fill: string;
  readonly stroke: string;
} {
  if (!def) {
    if (entityIndex === 0) {
      return { shape: 'circle', fill: '#38bdf8', stroke: '#e0f2fe' };
    }
    return { shape: 'box', fill: '#f59e0b', stroke: '#fde68a' };
  }

  switch (def.kind) {
    case 'player':
      return { shape: 'circle', fill: '#38bdf8', stroke: '#e0f2fe' };
    case 'colored_box': {
      const swatch = resolveColorSwatch(def.color);
      return { shape: 'box', fill: swatch.hex, stroke: '#f8fafc' };
    }
    case 'solid_box':
      return { shape: 'box', fill: '#d97706', stroke: '#fcd34d' };
    case 'swap_box':
      return { shape: 'box', fill: '#ea580c', stroke: '#fdba74' };
    case 'container_box': {
      const swatch = def.color ? resolveColorSwatch(def.color) : null;
      return {
        shape: 'container',
        fill: '#0f172a',
        stroke: swatch ? swatch.hex : '#60a5fa',
      };
    }
    case 'recursive_box':
      return { shape: 'container', fill: '#1e1330', stroke: '#c084fc' };
    case 'infinity_box':
      return { shape: 'container', fill: '#1c1438', stroke: '#fbbf24' };
    case 'epsilon_box':
      return { shape: 'container', fill: '#0b2a38', stroke: '#67e8f9' };
  }
}

function OpponentMiniBoardSvg({
  sessionId,
  displayName,
  miniBoard,
  compiledLevel,
}: MiniBoardSvgProps) {
  const { width, height, space } = resolveMiniSpace(compiledLevel, miniBoard);
  const viewW = width * MINI_CELL_SIZE;
  const viewH = height * MINI_CELL_SIZE;

  const walls: Array<{ readonly x: number; readonly y: number }> = [];
  if (space) {
    for (let y = 0; y < space.height; y += 1) {
      for (let x = 0; x < space.width; x += 1) {
        if (isSpaceWall(space, { x, y })) {
          walls.push({ x, y });
        }
      }
    }
  }

  return (
    <svg
      className="mp-miniboard-svg"
      data-testid={`mp-miniboard-svg-${sessionId}`}
      data-active-space-index={String(miniBoard.activeSpaceIndex)}
      data-entity-count={String(miniBoard.entities.length)}
      viewBox={`0 0 ${viewW} ${viewH}`}
      role="img"
      aria-label={`${displayName} mini-board: space #${miniBoard.activeSpaceIndex}, depth ${miniBoard.playerDepth}, ${miniBoard.moveCount} moves`}
    >
      <rect x={0} y={0} width={viewW} height={viewH} rx={2} fill="#0b1222" />

      {walls.map((w) => (
        <rect
          key={`w-${w.x}-${w.y}`}
          x={w.x * MINI_CELL_SIZE + 0.4}
          y={w.y * MINI_CELL_SIZE + 0.4}
          width={MINI_CELL_SIZE - 0.8}
          height={MINI_CELL_SIZE - 0.8}
          rx={1}
          fill="#2d3e5e"
        />
      ))}

      {space?.goals.map((goal) => {
        const stroke =
          goal.kind === 'player'
            ? '#38bdf8'
            : goal.kind === 'colored' && goal.requiredColor
              ? resolveColorSwatch(goal.requiredColor).hex
              : '#fbbf24';
        return (
          <rect
            key={`g-${goal.goalId}`}
            x={goal.position.x * MINI_CELL_SIZE + 1.5}
            y={goal.position.y * MINI_CELL_SIZE + 1.5}
            width={MINI_CELL_SIZE - 3}
            height={MINI_CELL_SIZE - 3}
            rx={goal.kind === 'player' ? 3.5 : 1.2}
            fill="none"
            stroke={stroke}
            strokeWidth={1.1}
            strokeDasharray={goal.required ? undefined : '2 1.5'}
          />
        );
      })}

      {miniBoard.entities.map(([entityIndex, x, y]) => {
        const entityId = compiledLevel?.orderedEntityIds[entityIndex];
        const def = entityId ? compiledLevel?.initialBoardState.get(entityId) : undefined;
        const style = resolveEntityStyle(def, entityIndex);
        const cx = x * MINI_CELL_SIZE + MINI_CELL_SIZE / 2;
        const cy = y * MINI_CELL_SIZE + MINI_CELL_SIZE / 2;

        if (style.shape === 'circle') {
          return (
            <circle
              key={`e-${entityIndex}`}
              data-entity-index={String(entityIndex)}
              data-x={String(x)}
              data-y={String(y)}
              cx={cx}
              cy={cy}
              r={MINI_CELL_SIZE * 0.34}
              fill={style.fill}
              stroke={style.stroke}
              strokeWidth={1.1}
            />
          );
        }

        return (
          <rect
            key={`e-${entityIndex}`}
            data-entity-index={String(entityIndex)}
            data-x={String(x)}
            data-y={String(y)}
            x={x * MINI_CELL_SIZE + 1.2}
            y={y * MINI_CELL_SIZE + 1.2}
            width={MINI_CELL_SIZE - 2.4}
            height={MINI_CELL_SIZE - 2.4}
            rx={style.shape === 'container' ? 1.5 : 1.2}
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth={style.shape === 'container' ? 1.5 : 0.9}
          />
        );
      })}
    </svg>
  );
}

/**
 * Live opponent telemetry & MP-02 MiniBoard SVG strip for Colyseus real-time rooms.
 * Stays unmounted (0px) during solo / offline play when `opponents` is empty.
 */
export function MultiplayerLiveStrip({
  opponents = [],
  compiledLevel = null,
  level = null,
  layout = 'horizontal',
}: MultiplayerLiveStripProps) {
  const resolvedCompiled = useMemo(() => {
    if (compiledLevel) {
      return compiledLevel;
    }
    if (!level) {
      return null;
    }
    try {
      return compileStaticLevel(level, normalizeLimits(level.limits));
    } catch {
      return null;
    }
  }, [compiledLevel, level]);

  if (opponents.length === 0) {
    return null;
  }

  return (
    <section
      className={`multiplayer-live-strip ${
        layout === 'vertical' ? 'multiplayer-live-strip-vertical' : ''
      }`}
      data-testid="multiplayer-live-strip"
      data-layout={layout}
      aria-label="Live multiplayer opponents"
    >
      {opponents.map((opp) => {
        const pct = Math.max(0, Math.min(100, Math.floor(opp.progressBps / 100)));
        const initials =
          opp.avatarInitials ??
          opp.displayName
            .trim()
            .slice(0, 2)
            .toUpperCase();

        return (
          <div
            key={opp.sessionId}
            className={`mp-opponent-chip mp-opponent-${opp.status}`}
            data-testid={`mp-opponent-${opp.sessionId}`}
          >
            {opp.miniBoard ? (
              <OpponentMiniBoardSvg
                sessionId={opp.sessionId}
                displayName={opp.displayName}
                miniBoard={opp.miniBoard}
                compiledLevel={resolvedCompiled}
              />
            ) : (
              <span
                className="mp-avatar"
                style={opp.accentColor ? { borderColor: opp.accentColor } : undefined}
                aria-hidden="true"
              >
                {initials}
              </span>
            )}
            <div className="mp-opponent-meta">
              <div className="mp-opponent-row">
                <strong className="mp-opponent-name">{opp.displayName}</strong>
                <span className="mp-opponent-moves mono">
                  {opp.status === 'solved' ? `✓ ${opp.moveCount}` : `${opp.moveCount}m`}
                </span>
              </div>
              <div
                className="mp-progress-track"
                aria-label={`${opp.displayName} progress ${pct}%`}
              >
                <div className="mp-progress-fill" style={{ width: `${pct}%` }} />
              </div>
              {opp.miniBoard ? (
                <div className="mp-opponent-subrow">
                  <span
                    className="mp-miniboard-pill mono"
                    title={`Space #${opp.miniBoard.activeSpaceIndex} · depth ${opp.miniBoard.playerDepth}`}
                  >
                    D{opp.miniBoard.playerDepth}
                  </span>
                  <span className="mp-opponent-pct mono">{pct}%</span>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </section>
  );
}
