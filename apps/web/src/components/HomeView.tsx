import { ALL_CAMPAIGN_LEVELS } from '../data/campaign';
import type { CampaignProgressState } from '../data/campaignProgress';

export interface HomeViewProps {
  readonly playerName: string;
  readonly campaignProgress: CampaignProgressState;
  readonly onContinueCampaign: () => void;
  readonly onOpenCampaignMap: () => void;
  readonly onOpenFreePlay: () => void;
  readonly onOpenMultiplayer: () => void;
  readonly onOpenHub: () => void;
  readonly onOpenEditor: () => void;
  readonly onOpenReplay: () => void;
}

export function HomeView({
  playerName,
  campaignProgress,
  onContinueCampaign,
  onOpenCampaignMap,
  onOpenFreePlay,
  onOpenMultiplayer,
  onOpenHub,
  onOpenEditor,
  onOpenReplay,
}: HomeViewProps) {
  const totalLevels = ALL_CAMPAIGN_LEVELS.length;
  const completedEntries = Object.values(campaignProgress.completed);
  const completedCount = completedEntries.length;
  const totalStars = completedEntries.reduce((sum, entry) => sum + entry.stars, 0);
  const maxStars = totalLevels * 3;
  const nextUnsolved = ALL_CAMPAIGN_LEVELS.find((lvl) => !campaignProgress.completed[lvl.id]);
  const canContinue = completedCount > 0 && nextUnsolved !== undefined;

  return (
    <section className="home-view" data-testid="home-view" aria-label="Main menu">
      <div className="home-hero">
        <p className="home-eyebrow">
          {playerName ? `Welcome back, @${playerName}` : 'Recursive Box Puzzles'}
        </p>
        <h2 className="home-headline">Push worlds inside worlds.</h2>
        <p className="home-subcopy">
          Solve mind-bending recursive rooms solo, race friends online or over local Wi-Fi, or
          craft your own paradoxes.
        </p>
      </div>

      <div className="home-cards-grid">
        <article className="home-card home-card-play" data-testid="home-card-play">
          <div className="home-card-head">
            <span className="home-card-icon" aria-hidden="true">
              ▣
            </span>
            <span className="pill pill-accent mono">
              {completedCount}/{totalLevels} · ★ {totalStars}/{maxStars}
            </span>
          </div>
          <h3 className="home-card-title">Play &amp; Campaign</h3>
          <p className="home-card-desc">
            Journey across 5 handcrafted worlds of recursive boxes, or jump into curated free-play
            puzzles anytime.
          </p>
          <div className="home-card-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="home-continue-campaign-btn"
              onClick={onContinueCampaign}
            >
              {canContinue ? `Continue Campaign (${nextUnsolved.stageLabel})` : 'Play Campaign'}
            </button>
            {canContinue ? (
              <button
                type="button"
                className="btn btn-outline"
                data-testid="home-open-campaign"
                onClick={onOpenCampaignMap}
              >
                World Map
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="home-open-play"
              onClick={onOpenFreePlay}
            >
              Free Play
            </button>
          </div>
        </article>

        <button
          type="button"
          className="home-card home-card-interactive home-card-multiplayer"
          data-testid="home-card-multiplayer"
          onClick={onOpenMultiplayer}
        >
          <div className="home-card-head">
            <span className="home-card-icon" aria-hidden="true">
              ⚡
            </span>
            <span className="pill pill-emerald">2–8 Players · Live</span>
          </div>
          <h3 className="home-card-title">Multiplayer (Online / LAN)</h3>
          <p className="home-card-desc">
            Race friends simultaneously on verified puzzles with live rival mini-boards, room
            codes, and 1-click invite links.
          </p>
          <span className="home-card-cta">Enter Lobby →</span>
        </button>

        <button
          type="button"
          className="home-card home-card-interactive home-card-hub"
          data-testid="home-card-hub"
          onClick={onOpenHub}
        >
          <div className="home-card-head">
            <span className="home-card-icon" aria-hidden="true">
              🏆
            </span>
            <span className="pill pill-subtle">Daily &amp; Leaderboards</span>
          </div>
          <h3 className="home-card-title">Daily &amp; Rankings</h3>
          <p className="home-card-desc">
            Compete on today&apos;s verified Daily Challenge, compare global &amp; friend rankings,
            and create private async challenges.
          </p>
          <span className="home-card-cta">Open Rankings →</span>
        </button>

        <article className="home-card home-card-studio" data-testid="home-card-studio">
          <div className="home-card-head">
            <span className="home-card-icon" aria-hidden="true">
              ✦
            </span>
            <span className="pill pill-muted">Create &amp; Inspect</span>
          </div>
          <h3 className="home-card-title">Level Studio &amp; Replays</h3>
          <p className="home-card-desc">
            Design custom recursive puzzles with verified playtesting, or step through deterministic
            solution replays frame by frame.
          </p>
          <div className="home-card-actions">
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="home-open-editor"
              onClick={onOpenEditor}
            >
              Editor
            </button>
            <button
              type="button"
              className="btn btn-outline"
              data-testid="home-open-replay"
              onClick={onOpenReplay}
            >
              Replays
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
