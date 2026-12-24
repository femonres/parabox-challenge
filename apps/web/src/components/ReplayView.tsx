import { useEffect, useMemo, useState } from 'react';
import {
  CHECKPOINT_INTERVAL,
  ReplayPayloadSchema,
  type EngineAction,
  type EngineEvent,
  type LevelDefinition,
  type ReplayCheckpoint,
  type ReplayPayload,
  type ReplayVerificationResult,
} from '@parabox/shared';
import {
  createInitialState,
  step,
  verifyReplay,
  type EngineState,
} from '@parabox/game-engine';
import { createStarterTemplates } from '@parabox/level-editor';
import { ALL_CAMPAIGN_LEVELS } from '../data/campaign';
import { CURATED_LEVELS } from '../data/catalog';
import { SAMPLE_REPLAYS } from '../data/sampleReplays';
import { GameBoard } from './GameBoard';

export interface ReplayEntry {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly level: LevelDefinition;
  readonly replay: ReplayPayload;
}

export interface ReplayViewProps {
  readonly recordedReplays: ReadonlyArray<ReplayEntry>;
  readonly activeReplayId: string | null;
  readonly onSelectReplayId: (id: string) => void;
  readonly extraLevels: ReadonlyArray<LevelDefinition>;
}

interface ReplayFrame {
  readonly stepIndex: number;
  readonly state: EngineState;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly input: EngineAction | null;
  readonly validMoveSeq: number;
  readonly checkpoint: ReplayCheckpoint | null;
}

interface CustomLoadedReplay {
  readonly level: LevelDefinition;
  readonly replay: ReplayPayload;
  readonly label: string;
}

const SPEED_OPTIONS = [0.5, 1, 2, 4] as const;

function formatActionLabel(action: EngineAction | null): string {
  if (action === null) {
    return 'Initial state';
  }
  if (action.type === 'move') {
    return `move ${action.direction}`;
  }
  return action.type;
}

function buildReplayFrames(
  level: LevelDefinition,
  replay: ReplayPayload,
): ReadonlyArray<ReplayFrame> {
  const init = createInitialState(level, replay.modeConfig);
  if (!init.ok) {
    const fallbackInit = createInitialState(CURATED_LEVELS[0]!.level, { mode: 'normal' });
    if (!fallbackInit.ok) {
      return [];
    }
    return [
      {
        stepIndex: 0,
        state: fallbackInit.state,
        events: [],
        input: null,
        validMoveSeq: 0,
        checkpoint: null,
      },
    ];
  }

  const checkpointByMoveSeq = new Map<number, ReplayCheckpoint>(
    replay.checkpoints.map((cp) => [cp.moveSeq, cp]),
  );

  let currentState = init.state;
  let validMoveSeq = 0;
  const frames: ReplayFrame[] = [
    {
      stepIndex: 0,
      state: currentState,
      events: [],
      input: null,
      validMoveSeq: 0,
      checkpoint: null,
    },
  ];

  for (let i = 0; i < replay.inputs.length; i += 1) {
    const input = replay.inputs[i]!;
    const res = step(currentState, input);
    if (!res.accepted) {
      frames.push({
        stepIndex: i + 1,
        state: currentState,
        events: res.events,
        input,
        validMoveSeq,
        checkpoint: null,
      });
      break;
    }
    currentState = res.nextState;
    if (res.countsAsValidMove) {
      validMoveSeq += 1;
    }
    frames.push({
      stepIndex: i + 1,
      state: currentState,
      events: res.events,
      input,
      validMoveSeq,
      checkpoint: res.countsAsValidMove ? (checkpointByMoveSeq.get(validMoveSeq) ?? null) : null,
    });
  }

  return frames;
}

export function ReplayView({
  recordedReplays,
  activeReplayId,
  onSelectReplayId,
  extraLevels,
}: ReplayViewProps) {
  const starterLevels = useMemo(
    () => createStarterTemplates().map((tpl) => tpl.level),
    [],
  );

  const allEntries: ReadonlyArray<ReplayEntry> = useMemo(
    () => [...recordedReplays, ...SAMPLE_REPLAYS],
    [recordedReplays],
  );

  const selectedEntry = useMemo(() => {
    if (activeReplayId !== null) {
      const found = allEntries.find((entry) => entry.id === activeReplayId);
      if (found) {
        return found;
      }
    }
    return allEntries[0]!;
  }, [allEntries, activeReplayId]);

  const [customLoaded, setCustomLoaded] = useState<CustomLoadedReplay | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonInput, setJsonInput] = useState<string>(() =>
    JSON.stringify(selectedEntry.replay, null, 2),
  );
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [animateTransition, setAnimateTransition] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);

  // Sync textarea and reset cursor when selecting a different replay from dropdown or PlayView.
  useEffect(() => {
    setCustomLoaded(null);
    setJsonError(null);
    setJsonInput(JSON.stringify(selectedEntry.replay, null, 2));
    setCurrentStep(0);
    setAnimateTransition(false);
    setIsPlaying(false);
  }, [selectedEntry]);

  const activeLevel = customLoaded?.level ?? selectedEntry.level;
  const activeReplay = customLoaded?.replay ?? selectedEntry.replay;
  const activeLabel = customLoaded?.label ?? selectedEntry.label;

  const verification: ReplayVerificationResult | null = useMemo(() => {
    if (jsonError !== null) {
      return null;
    }
    return verifyReplay(activeLevel, activeReplay);
  }, [activeLevel, activeReplay, jsonError]);

  const frames = useMemo(
    () => buildReplayFrames(activeLevel, activeReplay),
    [activeLevel, activeReplay],
  );

  const maxStep = Math.max(0, frames.length - 1);
  const safeStep = Math.min(currentStep, maxStep);
  const activeFrame = frames[safeStep] ?? frames[0]!;

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    if (safeStep >= maxStep) {
      setIsPlaying(false);
      return;
    }
    const intervalMs = Math.max(90, Math.round(520 / speed));
    const timer = window.setInterval(() => {
      setCurrentStep((prev) => {
        if (prev >= maxStep) {
          setIsPlaying(false);
          return prev;
        }
        setAnimateTransition(true);
        return prev + 1;
      });
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, safeStep, maxStep, speed]);

  const handleTogglePlay = () => {
    if (maxStep === 0) {
      return;
    }
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeStep >= maxStep) {
      setCurrentStep(0);
      setAnimateTransition(false);
    }
    setIsPlaying(true);
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    setAnimateTransition(false);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    setAnimateTransition(true);
    setCurrentStep((prev) => Math.min(maxStep, prev + 1));
  };

  const handleRestart = () => {
    setIsPlaying(false);
    setAnimateTransition(false);
    setCurrentStep(0);
  };

  const handleScrub = (nextStep: number) => {
    setIsPlaying(false);
    setAnimateTransition(false);
    setCurrentStep(Math.max(0, Math.min(maxStep, nextStep)));
  };

  const handleLoadJson = () => {
    setIsPlaying(false);
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(jsonInput) as unknown;
    } catch (err) {
      setJsonError(`INVALID_JSON: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    const schemaResult = ReplayPayloadSchema.safeParse(parsedRaw);
    if (!schemaResult.success) {
      const firstIssue = schemaResult.error.issues[0];
      const path = firstIssue?.path.length ? `${firstIssue.path.join('.')}: ` : '';
      setJsonError(`SCHEMA_VALIDATION_FAILED: ${path}${firstIssue?.message ?? 'Invalid payload'}`);
      return;
    }

    const replay = schemaResult.data;
    const candidateLevels: LevelDefinition[] = [
      ...recordedReplays.map((r) => r.level),
      ...extraLevels,
      ...CURATED_LEVELS.map((c) => c.level),
      ...ALL_CAMPAIGN_LEVELS.map((c) => c.level),
      ...starterLevels,
    ];
    const matchedLevel =
      candidateLevels.find((lvl) => lvl.levelId === replay.levelId) ?? selectedEntry.level;

    setJsonError(null);
    setCustomLoaded({
      level: matchedLevel,
      replay,
      label: `Custom JSON · ${replay.levelId} (${replay.inputs.length} inputs)`,
    });
    setCurrentStep(0);
    setAnimateTransition(false);
  };

  const isVerified = jsonError === null && verification !== null && verification.valid;

  return (
    <div className="view-grid view-grid-replay">
      <div className="primary-column">
        <div className="panel toolbar-row">
          <div className="field-group field-group-grow">
            <label className="field-label" htmlFor="replay-sample-select">
              Replay Source
            </label>
            <select
              id="replay-sample-select"
              className="select-control"
              data-testid="replay-sample-select"
              value={selectedEntry.id}
              onChange={(e) => onSelectReplayId(e.target.value)}
            >
              {recordedReplays.length > 0 ? (
                <optgroup label="Recorded Sessions">
                  {recordedReplays.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Curated & Verification Samples">
                {SAMPLE_REPLAYS.map((sample) => (
                  <option key={sample.id} value={sample.id}>
                    {sample.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="replay-speed-select">
              Speed
            </label>
            <select
              id="replay-speed-select"
              className="select-control"
              value={String(speed)}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {SPEED_OPTIONS.map((opt) => (
                <option key={opt} value={String(opt)}>
                  {opt}x
                </option>
              ))}
            </select>
          </div>
        </div>

        <GameBoard
          state={activeFrame.state}
          events={animateTransition ? activeFrame.events : []}
          level={activeLevel}
          readOnly
        />

        <section className="panel replay-controls-panel" aria-label="Replay playback controls">
          <div className="replay-transport-row">
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="replay-restart"
              onClick={handleRestart}
              disabled={safeStep === 0}
            >
              ⏮ Restart
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="replay-step-back"
              onClick={handleStepBack}
              disabled={safeStep === 0}
            >
              ◀ Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="replay-play-pause"
              onClick={handleTogglePlay}
              disabled={maxStep === 0}
            >
              {isPlaying ? '⏸ Pause' : '▶ Play'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="replay-step-forward"
              onClick={handleStepForward}
              disabled={safeStep >= maxStep}
            >
              Step ▶
            </button>
            <span className="step-counter mono" data-testid="replay-step-counter">
              {safeStep} / {maxStep}
            </span>
          </div>

          <div className="scrubber-row">
            <input
              type="range"
              className="scrubber-input"
              aria-label="Replay step scrubber"
              data-testid="replay-scrubber"
              min={0}
              max={maxStep}
              value={safeStep}
              onChange={(e) => handleScrub(Number.parseInt(e.target.value, 10))}
            />
          </div>

          <div className="replay-step-summary">
            <span>
              Action: <strong>{formatActionLabel(activeFrame.input)}</strong>
            </span>
            <span>
              Moves: <strong>{activeFrame.state.moveCount}</strong> · Undos:{' '}
              <strong>{activeFrame.state.undoCount}</strong>
            </span>
            <span
              className="mono hash-chip"
              data-testid="replay-step-hash"
              data-full-hash={activeFrame.state.stateHash}
              title={activeFrame.state.stateHash}
            >
              {activeFrame.state.stateHash}
            </span>
          </div>
        </section>
      </div>

      <aside className="side-column">
        <section className="panel">
          <div className="panel-header">
            <h2>Authoritative Verify (GR-12)</h2>
          </div>

          <div
            className={`verify-badge ${isVerified ? 'verify-badge-valid' : 'verify-badge-invalid'}`}
            data-testid="replay-verification-badge"
            data-verdict={isVerified ? 'VERIFIED' : 'INVALID'}
            role="status"
            aria-live="polite"
          >
            <div className="verify-badge-title">
              {isVerified ? 'VERIFIED' : 'INVALID'}
            </div>
            {jsonError ? (
              <p className="verify-badge-detail">{jsonError}</p>
            ) : verification && verification.valid ? (
              <div className="verify-badge-meta">
                <span>
                  Status: <strong>{verification.solved ? 'Solved' : verification.status}</strong>
                </span>
                <span>
                  Validated Moves: <strong>{verification.validatedMoveSeqs}</strong>
                </span>
                <span>
                  Checkpoints (every {CHECKPOINT_INTERVAL}):{' '}
                  <strong>{verification.validatedCheckpoints}</strong>
                </span>
              </div>
            ) : verification && !verification.valid ? (
              <div className="verify-badge-meta">
                <span>
                  Reason: <strong>{verification.reason}</strong>
                </span>
                {verification.failedInputIndex !== undefined ? (
                  <span>Failed Input Index: {verification.failedInputIndex}</span>
                ) : null}
                {verification.failedMoveSeq !== undefined ? (
                  <span>Failed Valid Move #: {verification.failedMoveSeq}</span>
                ) : null}
                {verification.rejectedReason ? (
                  <span>Engine Rejection: {verification.rejectedReason}</span>
                ) : null}
                {verification.expectedHash ? (
                  <code className="hash-diff">Expected: {verification.expectedHash.slice(0, 20)}…</code>
                ) : null}
                {verification.actualHash ? (
                  <code className="hash-diff">Actual: {verification.actualHash.slice(0, 20)}…</code>
                ) : null}
              </div>
            ) : null}
          </div>

          <dl className="hud-details">
            <div className="hud-detail-row">
              <dt>Replay</dt>
              <dd>{activeLabel}</dd>
            </div>
            <div className="hud-detail-row">
              <dt>Level ID</dt>
              <dd className="mono">{activeReplay.levelId}</dd>
            </div>
            <div className="hud-detail-row">
              <dt>Mode</dt>
              <dd className="mono">
                {activeReplay.modeConfig.mode}
                {activeReplay.modeConfig.maxUndoCount !== undefined
                  ? ` (maxUndo=${activeReplay.modeConfig.maxUndoCount})`
                  : ''}
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Rules / Format</dt>
              <dd className="mono">
                v{activeReplay.engineRulesVersion} · fmt v{activeReplay.replayFormatVersion}
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Initial Hash</dt>
              <dd className="mono" title={activeReplay.initialStateHash}>
                {activeReplay.initialStateHash.slice(0, 16)}…
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Final Hash</dt>
              <dd className="mono" title={activeReplay.finalResult.finalStateHash}>
                {activeReplay.finalResult.finalStateHash.slice(0, 16)}…
              </dd>
            </div>
          </dl>

          <div className="checkpoints-block">
            <h3>Checkpoints (Every {CHECKPOINT_INTERVAL} Valid Moves)</h3>
            {activeReplay.checkpoints.length === 0 ? (
              <p className="muted-copy">
                No periodic checkpoints yet (fewer than {CHECKPOINT_INTERVAL} valid moves). Select{' '}
                <strong>Checkpoint Relay (28 moves)</strong> to inspect a live @25 checkpoint.
              </p>
            ) : (
              <ul className="checkpoint-list">
                {activeReplay.checkpoints.map((cp) => (
                  <li key={cp.moveSeq} className="checkpoint-item">
                    <span className="pill pill-ok">@{cp.moveSeq}</span>
                    <span className="mono">{cp.stateHash.slice(0, 14)}…</span>
                    <span className="muted-copy">
                      {cp.entitiesSnapshot.length} entities
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Load / Tamper Replay JSON</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="replay-load-json-btn"
              onClick={handleLoadJson}
            >
              Verify JSON
            </button>
          </div>
          <p className="muted-copy">
            Paste any <code>ReplayPayload</code> JSON or alter a hash character below and click{' '}
            <strong>Verify JSON</strong> to run <code>verifyReplay</code>.
          </p>
          <textarea
            className="json-textarea"
            data-testid="replay-json-input"
            aria-label="Replay JSON payload"
            rows={8}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
          />
        </section>
      </aside>
    </div>
  );
}
