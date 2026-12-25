import { useMemo, useState } from 'react';
import type { LevelDefinition, ProceduralDifficulty, ReplayPayload } from '@parabox/shared';
import {
  generateProceduralLevel,
  type GeneratedProceduralLevel,
} from '@parabox/level-editor';
import {
  ALL_CAMPAIGN_LEVELS,
  CAMPAIGN_WORLDS,
  type CampaignLevelEntry,
} from '../data/campaign';
import {
  isCampaignLevelUnlocked,
  type CampaignProgressState,
} from '../data/campaignProgress';

export interface CampaignViewProps {
  readonly progress: CampaignProgressState;
  readonly onToggleUnlockAll: () => void;
  readonly onPlayCampaignLevel: (entry: CampaignLevelEntry) => void;
  readonly onPlayProceduralLevel: (generated: GeneratedProceduralLevel) => void;
  readonly onEditProceduralLevel: (level: LevelDefinition, verificationReplay: ReplayPayload) => void;
}

const DIFFICULTY_OPTIONS: ReadonlyArray<{
  readonly id: ProceduralDifficulty;
  readonly label: string;
  readonly hint: string;
}> = [
  { id: 'intro', label: 'Intro', hint: '8–14 moves · Container entry, exit & obstacles' },
  { id: 'standard', label: 'Standard', hint: '12–22 moves · Swallow, Swap & Flip containers' },
  { id: 'advanced', label: 'Advanced', hint: '15–28 moves · Plates, Gates, Ice & Clones' },
  { id: 'paradox', label: 'Paradox', hint: '14–30 moves · Ouroboros, ∞ & ε spaces' },
];

function createRandomSeed(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let suffix = '';
  const now = Date.now() ^ Math.floor(Math.random() * 0xfffffff);
  let value = now >>> 0;
  for (let i = 0; i < 6; i += 1) {
    suffix += alphabet[value % alphabet.length];
    value = Math.floor(value / alphabet.length) ^ ((i + 1) * 17);
  }
  return `parabox-${suffix}`;
}

function renderStars(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars));
}

export function CampaignView({
  progress,
  onToggleUnlockAll,
  onPlayCampaignLevel,
  onPlayProceduralLevel,
  onEditProceduralLevel,
}: CampaignViewProps) {
  const [difficulty, setDifficulty] = useState<ProceduralDifficulty>('standard');
  const [seed, setSeed] = useState<string>('parabox-2026');
  const [generated, setGenerated] = useState<GeneratedProceduralLevel | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const completedCount = useMemo(
    () => ALL_CAMPAIGN_LEVELS.filter((lvl) => progress.completed[lvl.id] !== undefined).length,
    [progress.completed],
  );
  const totalStars = useMemo(
    () =>
      ALL_CAMPAIGN_LEVELS.reduce(
        (sum, lvl) => sum + (progress.completed[lvl.id]?.stars ?? 0),
        0,
      ),
    [progress.completed],
  );
  const maxStars = ALL_CAMPAIGN_LEVELS.length * 3;

  const handleGenerate = () => {
    const cleanSeed = seed.trim() || 'parabox-2026';
    setGenError(null);
    try {
      const result = generateProceduralLevel({
        seed: cleanSeed,
        difficulty,
        title: `Procedural (${difficulty}) · ${cleanSeed}`,
      });
      setGenerated(result);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRandomSeed = () => {
    const nextSeed = createRandomSeed();
    setSeed(nextSeed);
  };

  return (
    <div className="view-grid view-grid-campaign">
      <div className="primary-column">
        <section className="panel" data-testid="campaign-map">
          <div className="panel-header">
            <div>
              <h2>Solo Campaign Map — 5 Worlds</h2>
              <p className="muted-copy">
                Progress: <strong>{completedCount}</strong> / {ALL_CAMPAIGN_LEVELS.length} levels ·{' '}
                <strong>{totalStars}</strong> / {maxStars} ★
              </p>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${progress.unlockAll ? 'btn-success' : 'btn-outline'}`}
              data-testid="campaign-unlock-all-btn"
              aria-pressed={progress.unlockAll}
              onClick={onToggleUnlockAll}
            >
              {progress.unlockAll ? '🔓 All Unlocked' : '🔒 Unlock All'}
            </button>
          </div>

          <div className="campaign-worlds-stack">
            {CAMPAIGN_WORLDS.map((world) => {
              const worldSolved = world.levels.filter(
                (lvl) => progress.completed[lvl.id] !== undefined,
              ).length;

              return (
                <div
                  key={world.id}
                  className="campaign-world-card"
                  style={{ borderLeftColor: world.accent }}
                >
                  <div className="campaign-world-header">
                    <div>
                      <h3>{world.title}</h3>
                      <p className="muted-copy">{world.subtitle}</p>
                    </div>
                    <span className="pill pill-subtle">
                      {worldSolved} / {world.levels.length} cleared
                    </span>
                  </div>

                  <div className="campaign-nodes-grid">
                    {world.levels.map((entry) => {
                      const record = progress.completed[entry.id];
                      const unlocked = isCampaignLevelUnlocked(progress, entry.id);
                      const status = record ? 'completed' : unlocked ? 'unlocked' : 'locked';

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className={`campaign-node campaign-node-${status}`}
                          data-testid={`campaign-node-${entry.id}`}
                          data-status={status}
                          data-stars={String(record?.stars ?? 0)}
                          disabled={!unlocked}
                          onClick={() => onPlayCampaignLevel(entry)}
                        >
                          <div className="campaign-node-top">
                            <span className="pill pill-accent mono">{entry.stageLabel}</span>
                            <span className="campaign-node-stars" aria-label={`${record?.stars ?? 0} of 3 stars`}>
                              {record ? renderStars(record.stars) : unlocked ? '▶ Play' : '🔒'}
                            </span>
                          </div>
                          <strong className="campaign-node-title">{entry.title}</strong>
                          <span className="campaign-node-summary">{entry.summary}</span>
                          <div className="campaign-node-footer mono">
                            <span>Par: {entry.parMoves}</span>
                            {record ? <span>Best: {record.bestMoves}</span> : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <aside className="side-column" aria-label="Infinite procedural puzzle generator">
        <section className="panel" data-testid="procedural-panel">
          <div className="panel-header">
            <h2>Infinite Procedural Generator</h2>
            <span className="pill pill-ok">BFS Certified</span>
          </div>
          <p className="muted-copy">
            Generate deterministic <code>v3.0.0</code> BFS anti-triviality puzzles from any shareable
            seed. Every puzzle is solved by BFS and verified via <code>verifyReplay</code>.
          </p>

          <div className="form-stack" style={{ marginTop: '0.8rem' }}>
            <div className="field-group">
              <label className="field-label" htmlFor="campaign-gen-difficulty">
                Difficulty Tier
              </label>
              <select
                id="campaign-gen-difficulty"
                className="select-control"
                data-testid="campaign-gen-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as ProceduralDifficulty)}
              >
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="campaign-gen-seed">
                Deterministic Seed
              </label>
              <div className="inline-form" style={{ marginBottom: 0 }}>
                <input
                  id="campaign-gen-seed"
                  type="text"
                  className="text-input mono"
                  data-testid="campaign-gen-seed"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-testid="campaign-gen-random-btn"
                  onClick={handleRandomSeed}
                >
                  🎲 Random
                </button>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              data-testid="campaign-gen-btn"
              onClick={handleGenerate}
            >
              ✦ Generate Certified Puzzle
            </button>
          </div>

          {genError ? (
            <div className="banner banner-error" role="alert" style={{ marginTop: '0.75rem' }}>
              {genError}
            </div>
          ) : null}

          {generated ? (
            <div className="procedural-result-card">
              <div className="panel-header">
                <strong>{generated.level.title}</strong>
                <span className="pill pill-accent mono">Par {generated.parMoves}</span>
              </div>
              <dl className="hud-details">
                <div className="hud-detail-row">
                  <dt>Seed</dt>
                  <dd className="mono">{generated.seed}</dd>
                </div>
                <div className="hud-detail-row">
                  <dt>Difficulty</dt>
                  <dd className="mono">{generated.difficulty}</dd>
                </div>
                <div className="hud-detail-row">
                  <dt>Spaces / Entities</dt>
                  <dd className="mono">
                    {generated.level.spaces.length} spaces · {generated.level.entities.length}{' '}
                    entities
                  </dd>
                </div>
                <div className="hud-detail-row">
                  <dt>Replay Hash</dt>
                  <dd className="mono">
                    {generated.verificationReplay.finalResult.finalStateHash.slice(0, 14)}…
                  </dd>
                </div>
              </dl>

              <div className="inline-actions" style={{ marginTop: '0.8rem' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="campaign-gen-play-btn"
                  onClick={() => onPlayProceduralLevel(generated)}
                >
                  ▶ Play Generated
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-testid="campaign-gen-edit-btn"
                  onClick={() =>
                    onEditProceduralLevel(generated.level, generated.verificationReplay)
                  }
                >
                  ✎ Open in Editor
                </button>
              </div>
            </div>
          ) : null}
        </section>
      </aside>
    </div>
  );
}
