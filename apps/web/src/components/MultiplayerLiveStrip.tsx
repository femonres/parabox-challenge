import type { MiniBoardView } from '@parabox/shared';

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
}

/**
 * Reserved live opponent telemetry & MP-02 MiniBoard strip for Phase 5 Colyseus rooms.
 * Stays unmounted (0px) during solo / offline play when `opponents` is empty.
 */
export function MultiplayerLiveStrip({ opponents = [] }: MultiplayerLiveStripProps) {
  if (opponents.length === 0) {
    return null;
  }

  return (
    <section
      className="multiplayer-live-strip"
      data-testid="multiplayer-live-strip"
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
            <span
              className="mp-avatar"
              style={opp.accentColor ? { borderColor: opp.accentColor } : undefined}
              aria-hidden="true"
            >
              {initials}
            </span>
            <div className="mp-opponent-meta">
              <div className="mp-opponent-row">
                <strong className="mp-opponent-name">{opp.displayName}</strong>
                <span className="mp-opponent-moves mono">
                  {opp.status === 'solved' ? `✓ ${opp.moveCount}` : `${opp.moveCount}m`}
                </span>
              </div>
              <div className="mp-progress-track" aria-label={`${opp.displayName} progress ${pct}%`}>
                <div className="mp-progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
            {opp.miniBoard ? (
              <span
                className="mp-miniboard-pill mono"
                title={`Space #${opp.miniBoard.activeSpaceIndex} · depth ${opp.miniBoard.playerDepth}`}
              >
                D{opp.miniBoard.playerDepth}
              </span>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
