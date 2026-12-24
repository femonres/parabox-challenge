import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type EngineAction,
  type EngineEvent,
  type EngineMode,
  type EngineModeConfig,
  type LevelDefinition,
  type ReplayPayload,
  type SubmitSolutionResponse,
} from '@parabox/shared';
import {
  createInitialState,
  createReplayRecorder,
  finalizeReplay,
  recordReplayStep,
  step,
  type EngineState,
  type ReplayRecorderState,
} from '@parabox/game-engine';
import { formatApiError, type ParaboxApiClient } from '../api/paraboxApiClient';
import { playSoundForEvents } from '../audio/soundSynth';
import {
  computeCampaignStars,
  getNextCampaignLevel,
  type CampaignLevelEntry,
} from '../data/campaign';
import { CURATED_LEVELS, findCatalogLevel } from '../data/catalog';
import { GameBoard } from './GameBoard';
import type { AsyncAttemptLaunch } from './HubView';
import { TouchControls } from './TouchControls';

const AUTO_ADVANCE_MS = 2_800;

export interface PlaytestSession {
  readonly id: number;
  readonly level: LevelDefinition;
}

export interface AsyncAttemptSession extends AsyncAttemptLaunch {
  readonly id: number;
}

export interface CampaignPlaySession {
  readonly id: number;
  readonly kind: 'campaign' | 'procedural';
  readonly campaignLevelId?: string;
  readonly worldTitle: string;
  readonly stageLabel: string;
  readonly parMoves: number;
  readonly level: LevelDefinition;
}

export interface PlayViewProps {
  readonly playtest: PlaytestSession | null;
  readonly asyncAttempt: AsyncAttemptSession | null;
  readonly campaignSession: CampaignPlaySession | null;
  readonly apiClient: ParaboxApiClient;
  readonly onExitPlaytest: () => void;
  readonly onClearPlaytest: () => void;
  readonly onExitAsyncAttempt: () => void;
  readonly onClearAsyncAttempt: () => void;
  readonly onExitCampaign: () => void;
  readonly onClearCampaign: () => void;
  readonly onCampaignSolved: (campaignLevelId: string, moves: number, parMoves: number) => void;
  readonly onAdvanceCampaignLevel: (nextEntry: CampaignLevelEntry) => void;
  readonly onPlaytestSolved: (level: LevelDefinition, replay: ReplayPayload) => void;
  readonly onOpenReplay: (level: LevelDefinition, replay: ReplayPayload, label: string) => void;
}

interface PlaySessionState {
  readonly level: LevelDefinition;
  readonly mode: EngineMode;
  readonly state: EngineState;
  readonly recorder: ReplayRecorderState;
  readonly lastEvents: ReadonlyArray<EngineEvent>;
  readonly actionSeq: number;
  readonly startedAtMs: number;
  readonly capturedSolvedReplay: ReplayPayload | null;
  readonly initError: string | null;
}

function buildModeConfig(mode: EngineMode, maxUndoCount?: number | null): EngineModeConfig {
  if (mode === 'competitive') {
    return {
      mode: 'competitive',
      maxUndoCount:
        maxUndoCount !== undefined && maxUndoCount !== null
          ? maxUndoCount
          : DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
    };
  }
  return { mode: 'normal' };
}

function createSession(
  level: LevelDefinition,
  mode: EngineMode,
  options?: { readonly maxUndoCount?: number | null; readonly levelVersionId?: string },
): PlaySessionState {
  const modeConfig = buildModeConfig(mode, options?.maxUndoCount);
  const init = createInitialState(level, modeConfig);
  if (!init.ok) {
    const fallbackLevel = CURATED_LEVELS[0]!.level;
    const fallbackInit = createInitialState(fallbackLevel, modeConfig);
    if (!fallbackInit.ok) {
      throw new Error('Built-in fallback level failed initialization');
    }
    return {
      level: fallbackLevel,
      mode,
      state: fallbackInit.state,
      recorder: createReplayRecorder(fallbackInit.state),
      lastEvents: [],
      actionSeq: 0,
      startedAtMs: Date.now(),
      capturedSolvedReplay: null,
      initError: `Failed to initialize "${level.title}": ${init.errors.map((e) => e.code).join(', ')}`,
    };
  }

  return {
    level,
    mode,
    state: init.state,
    recorder: createReplayRecorder(init.state, {
      ...(options?.levelVersionId !== undefined ? { levelVersionId: options.levelVersionId } : {}),
    }),
    lastEvents: [],
    actionSeq: 0,
    startedAtMs: Date.now(),
    capturedSolvedReplay: null,
    initError: null,
  };
}

function formatLastEvent(events: ReadonlyArray<EngineEvent>): string {
  if (events.length === 0) {
    return 'ready';
  }
  const solved = events.find((e) => e.type === 'level_solved');
  if (solved && solved.type === 'level_solved') {
    return `level_solved (${solved.moveCount} moves)`;
  }
  const rejected = events.find((e) => e.type === 'action_rejected');
  if (rejected && rejected.type === 'action_rejected') {
    return `action_rejected (${rejected.reason})`;
  }
  const swallowed = events.find((e) => e.type === 'entered_box' && e.cause === 'swallowed');
  if (swallowed && swallowed.type === 'entered_box') {
    return `entered_box [swallowed] (${swallowed.fromSpaceId} → ${swallowed.toSpaceId})`;
  }
  const entered = events.find((e) => e.type === 'entered_box');
  if (entered && entered.type === 'entered_box') {
    return `entered_box (${entered.fromSpaceId} → ${entered.toSpaceId}, depth ${entered.newContainmentDepth})`;
  }
  const exited = events.find((e) => e.type === 'exited_box');
  if (exited && exited.type === 'exited_box') {
    return `exited_box (${exited.fromSpaceId} → ${exited.toSpaceId}, depth ${exited.newContainmentDepth})`;
  }
  const undo = events.find((e) => e.type === 'undo_applied');
  if (undo && undo.type === 'undo_applied') {
    return `undo_applied (undos: ${undo.undoCount})`;
  }
  const reset = events.find((e) => e.type === 'reset_applied');
  if (reset && reset.type === 'reset_applied') {
    return `reset_applied (moves: ${reset.moveCount})`;
  }
  const last = events[events.length - 1];
  if (last && last.type === 'entity_moved') {
    return `entity_moved (${last.direction})`;
  }
  return last?.type ?? 'ready';
}

export function PlayView({
  playtest,
  asyncAttempt,
  campaignSession,
  apiClient,
  onExitPlaytest,
  onClearPlaytest,
  onExitAsyncAttempt,
  onClearAsyncAttempt,
  onExitCampaign,
  onClearCampaign,
  onCampaignSolved,
  onAdvanceCampaignLevel,
  onPlaytestSolved,
  onOpenReplay,
}: PlayViewProps) {
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>(CURATED_LEVELS[0]!.id);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [isSubmittingSolution, setIsSubmittingSolution] = useState<boolean>(false);
  const [submitResult, setSubmitResult] = useState<SubmitSolutionResponse | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [victoryDismissed, setVictoryDismissed] = useState<boolean>(false);
  const [countdownMs, setCountdownMs] = useState<number | null>(null);

  const [session, setSession] = useState<PlaySessionState>(() => {
    if (asyncAttempt) {
      return createSession(asyncAttempt.definition, asyncAttempt.attempt?.mode ?? 'competitive', {
        maxUndoCount: asyncAttempt.attempt?.maxUndoCount,
        levelVersionId: asyncAttempt.levelVersionId,
      });
    }
    if (campaignSession) {
      return createSession(campaignSession.level, 'normal');
    }
    if (playtest) {
      return createSession(
        playtest.level,
        playtest.level.category === 'competitive' ? 'competitive' : 'normal',
      );
    }
    return createSession(CURATED_LEVELS[0]!.level, 'normal');
  });

  const lastNotifiedPlaytestRef = useRef<ReplayPayload | null>(null);
  const lastNotifiedCampaignSolveRef = useRef<number | null>(null);
  const lastPlaytestIdRef = useRef<number | null>(playtest?.id ?? null);
  const lastAsyncIdRef = useRef<number | null>(asyncAttempt?.id ?? null);
  const lastCampaignIdRef = useRef<number | null>(campaignSession?.id ?? null);

  // Sync whenever a new playtest session is launched from Editor View.
  useEffect(() => {
    if (playtest && playtest.id !== lastPlaytestIdRef.current) {
      lastPlaytestIdRef.current = playtest.id;
      lastNotifiedPlaytestRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      const defaultMode: EngineMode =
        playtest.level.category === 'competitive' ? 'competitive' : 'normal';
      setSession(createSession(playtest.level, defaultMode));
    } else if (!playtest && lastPlaytestIdRef.current !== null && !asyncAttempt && !campaignSession) {
      lastPlaytestIdRef.current = null;
      lastNotifiedPlaytestRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      const catalogEntry = findCatalogLevel(selectedCatalogId) ?? CURATED_LEVELS[0]!;
      setSession((prev) => createSession(catalogEntry.level, prev.mode));
    } else if (!playtest) {
      lastPlaytestIdRef.current = null;
      lastNotifiedPlaytestRef.current = null;
    }
  }, [playtest, asyncAttempt, campaignSession, selectedCatalogId]);

  // Sync whenever a new async ranked attempt is launched from Hub View.
  useEffect(() => {
    if (asyncAttempt && asyncAttempt.id !== lastAsyncIdRef.current) {
      lastAsyncIdRef.current = asyncAttempt.id;
      setSubmitResult(null);
      setSubmitError(null);
      setIsSubmittingSolution(false);
      setVictoryDismissed(false);
      setCountdownMs(null);
      setSession(
        createSession(asyncAttempt.definition, asyncAttempt.attempt?.mode ?? 'competitive', {
          maxUndoCount: asyncAttempt.attempt?.maxUndoCount,
          levelVersionId: asyncAttempt.levelVersionId,
        }),
      );
    } else if (!asyncAttempt && lastAsyncIdRef.current !== null && !playtest && !campaignSession) {
      lastAsyncIdRef.current = null;
      setSubmitResult(null);
      setSubmitError(null);
      setVictoryDismissed(false);
      setCountdownMs(null);
      const catalogEntry = findCatalogLevel(selectedCatalogId) ?? CURATED_LEVELS[0]!;
      setSession((prev) => createSession(catalogEntry.level, prev.mode));
    } else if (!asyncAttempt) {
      lastAsyncIdRef.current = null;
    }
  }, [asyncAttempt, playtest, campaignSession, selectedCatalogId]);

  // Sync whenever a new campaign or procedural session is launched from Campaign View.
  useEffect(() => {
    if (campaignSession && campaignSession.id !== lastCampaignIdRef.current) {
      lastCampaignIdRef.current = campaignSession.id;
      lastNotifiedCampaignSolveRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      setSession(createSession(campaignSession.level, 'normal'));
    } else if (!campaignSession && lastCampaignIdRef.current !== null && !playtest && !asyncAttempt) {
      lastCampaignIdRef.current = null;
      lastNotifiedCampaignSolveRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      const catalogEntry = findCatalogLevel(selectedCatalogId) ?? CURATED_LEVELS[0]!;
      setSession((prev) => createSession(catalogEntry.level, prev.mode));
    } else if (!campaignSession) {
      lastCampaignIdRef.current = null;
      lastNotifiedCampaignSolveRef.current = null;
    }
  }, [campaignSession, playtest, asyncAttempt, selectedCatalogId]);

  // Play procedural Web Audio feedback after each dispatched action.
  useEffect(() => {
    if (session.actionSeq > 0 && session.lastEvents.length > 0) {
      playSoundForEvents(session.lastEvents);
    }
  }, [session.actionSeq, session.lastEvents]);

  // Notify Editor View cleanly after React commits a solved playtest replay.
  useEffect(() => {
    if (
      playtest &&
      session.level.levelId === playtest.level.levelId &&
      session.capturedSolvedReplay !== null &&
      session.capturedSolvedReplay !== lastNotifiedPlaytestRef.current
    ) {
      lastNotifiedPlaytestRef.current = session.capturedSolvedReplay;
      onPlaytestSolved(playtest.level, session.capturedSolvedReplay);
    }
  }, [playtest, session.level.levelId, session.capturedSolvedReplay, onPlaytestSolved]);

  // Record campaign solve progress cleanly after React commits solved state.
  useEffect(() => {
    if (
      campaignSession &&
      campaignSession.kind === 'campaign' &&
      campaignSession.campaignLevelId !== undefined &&
      session.level.levelId === campaignSession.level.levelId &&
      session.state.status === 'solved' &&
      lastNotifiedCampaignSolveRef.current !== campaignSession.id
    ) {
      lastNotifiedCampaignSolveRef.current = campaignSession.id;
      onCampaignSolved(
        campaignSession.campaignLevelId,
        session.state.moveCount,
        campaignSession.parMoves,
      );
    }
  }, [
    campaignSession,
    session.level.levelId,
    session.state.status,
    session.state.moveCount,
    onCampaignSolved,
  ]);

  const nextCampaignLevel = useMemo(() => {
    if (campaignSession?.kind === 'campaign' && campaignSession.campaignLevelId) {
      return getNextCampaignLevel(campaignSession.campaignLevelId) ?? null;
    }
    return null;
  }, [campaignSession]);

  const nextCatalogEntry = useMemo(() => {
    if (playtest || asyncAttempt || campaignSession) {
      return null;
    }
    const idx = CURATED_LEVELS.findIndex((c) => c.id === selectedCatalogId);
    if (idx === -1 || idx + 1 >= CURATED_LEVELS.length) {
      return null;
    }
    return CURATED_LEVELS[idx + 1] ?? null;
  }, [playtest, asyncAttempt, campaignSession, selectedCatalogId]);

  // Auto-advance timer: strictly enabled ONLY in Campaign progression when next level exists
  // (never during Playtest, Ranked Async Attempt, or Quick Play catalog).
  const autoAdvanceEligible =
    campaignSession !== null &&
    campaignSession.kind === 'campaign' &&
    session.level.levelId === campaignSession.level.levelId &&
    nextCampaignLevel !== null &&
    !playtest &&
    !asyncAttempt &&
    session.state.status === 'solved' &&
    !victoryDismissed;

  useEffect(() => {
    if (!autoAdvanceEligible || !nextCampaignLevel) {
      setCountdownMs(null);
      return;
    }

    const startedAt = Date.now();
    setCountdownMs(AUTO_ADVANCE_MS);

    const interval = window.setInterval(() => {
      const remaining = Math.max(0, AUTO_ADVANCE_MS - (Date.now() - startedAt));
      setCountdownMs(remaining);
      if (remaining <= 0) {
        window.clearInterval(interval);
        onAdvanceCampaignLevel(nextCampaignLevel);
      }
    }, 100);

    return () => {
      window.clearInterval(interval);
    };
  }, [autoAdvanceEligible, nextCampaignLevel, onAdvanceCampaignLevel]);

  const handleAction = useCallback((action: EngineAction) => {
    setSession((prev) => {
      const result = step(prev.state, action);
      const nextRecorder = recordReplayStep(prev.recorder, action, result);
      const nextState = result.nextState;

      let capturedSolvedReplay = prev.capturedSolvedReplay;
      if (result.accepted && nextState.status === 'solved' && prev.state.status !== 'solved') {
        const elapsedMs = Math.max(0, Date.now() - prev.startedAtMs);
        capturedSolvedReplay = finalizeReplay(nextRecorder, nextState, elapsedMs);
      }

      return {
        ...prev,
        state: nextState,
        recorder: nextRecorder,
        lastEvents: result.events,
        actionSeq: prev.actionSeq + 1,
        capturedSolvedReplay,
      };
    });

    if (action.type === 'reset' || action.type === 'undo') {
      setVictoryDismissed(false);
    }
  }, []);

  const handleCatalogChange = (nextLevelId: string) => {
    setSelectedCatalogId(nextLevelId);
    const entry = findCatalogLevel(nextLevelId);
    if (!entry) {
      return;
    }
    if (playtest) {
      onClearPlaytest();
    }
    if (asyncAttempt) {
      onClearAsyncAttempt();
    }
    if (campaignSession) {
      onClearCampaign();
    }
    setSubmitResult(null);
    setSubmitError(null);
    setVictoryDismissed(false);
    setCountdownMs(null);
    setSession((prev) => createSession(entry.level, prev.mode));
  };

  const handleModeChange = (nextMode: EngineMode) => {
    setVictoryDismissed(false);
    setCountdownMs(null);
    setSession((prev) =>
      createSession(prev.level, nextMode, {
        ...(asyncAttempt ? { levelVersionId: asyncAttempt.levelVersionId } : {}),
      }),
    );
  };

  const handleSubmitAsyncSolution = async () => {
    if (!asyncAttempt?.attempt || session.state.status !== 'solved') {
      return;
    }
    setIsSubmittingSolution(true);
    setSubmitError(null);
    try {
      const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
      const replayPayload =
        session.capturedSolvedReplay ??
        finalizeReplay(session.recorder, session.state, elapsedMs);
      const result = await apiClient.submitSolution(asyncAttempt.apiLevelId, {
        attemptId: asyncAttempt.attempt.attemptId,
        replayPayload,
      });
      setSubmitResult(result);
    } catch (err) {
      setSubmitError(formatApiError(err));
    } finally {
      setIsSubmittingSolution(false);
    }
  };

  const handleOpenRecordedReplay = () => {
    setVictoryDismissed(true);
    const elapsedMs = Math.max(0, Date.now() - session.startedAtMs);
    const replay =
      session.capturedSolvedReplay ??
      finalizeReplay(session.recorder, session.state, elapsedMs);
    const suffix = session.state.status === 'solved' ? 'Solved' : 'Attempt';
    onOpenReplay(
      session.level,
      replay,
      `Recorded · ${session.level.title} (${session.state.moveCount} moves, ${suffix})`,
    );
  };

  const handleVictoryNext = () => {
    if (nextCampaignLevel) {
      onAdvanceCampaignLevel(nextCampaignLevel);
      return;
    }
    if (nextCatalogEntry) {
      handleCatalogChange(nextCatalogEntry.id);
    }
  };

  const activeCatalogEntry = useMemo(
    () => (playtest || asyncAttempt || campaignSession ? undefined : findCatalogLevel(selectedCatalogId)),
    [playtest, asyncAttempt, campaignSession, selectedCatalogId],
  );

  const effectiveParMoves = campaignSession?.parMoves ?? activeCatalogEntry?.parMoves ?? null;
  const earnedStars =
    effectiveParMoves !== null && session.state.status === 'solved'
      ? computeCampaignStars(session.state.moveCount, effectiveParMoves)
      : null;

  const player = session.state.entities.get(session.state.compiled.playerEntityId);
  const activeSpaceId = player?.spaceId ?? session.state.compiled.rootSpaceId;
  const containmentDepth = player?.containmentStack.length ?? 0;
  const remainingUndos =
    session.state.maxUndoCount === null
      ? '∞'
      : String(Math.max(0, session.state.maxUndoCount - session.state.undoCount));
  const progressPercent = Math.floor(session.state.goalProgress.progressBps / 100);
  const goalsText =
    session.state.goalProgress.totalOptional > 0
      ? `${session.state.goalProgress.satisfiedRequired}/${session.state.goalProgress.totalRequired} (+${session.state.goalProgress.satisfiedOptional}/${session.state.goalProgress.totalOptional} opt)`
      : `${session.state.goalProgress.satisfiedRequired}/${session.state.goalProgress.totalRequired}`;
  const lastEventText = formatLastEvent(session.lastEvents);

  const showVictoryOverlay = session.state.status === 'solved' && !victoryDismissed;
  const hasNextLevel = nextCampaignLevel !== null || nextCatalogEntry !== null;

  const victoryOverlayNode = showVictoryOverlay ? (
    <div className="victory-overlay" data-testid="victory-overlay" role="status" aria-live="polite">
      <div className="victory-card">
        <div className="victory-kicker">
          {earnedStars !== null ? '★'.repeat(earnedStars) + '☆'.repeat(3 - earnedStars) : '✓ SOLVED'}
        </div>
        <h3 className="victory-title">Level Complete!</h3>
        <p className="victory-stats mono">
          {session.state.moveCount} moves
          {effectiveParMoves !== null ? ` · Par ${effectiveParMoves}` : ''}
        </p>

        {countdownMs !== null && nextCampaignLevel ? (
          <p className="victory-countdown mono" data-testid="victory-countdown">
            Next: {nextCampaignLevel.stageLabel} {nextCampaignLevel.title} in{' '}
            {(countdownMs / 1000).toFixed(1)}s…
          </p>
        ) : null}

        <div className="victory-actions">
          {hasNextLevel ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="victory-next-btn"
              onClick={handleVictoryNext}
            >
              Next Level →
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            data-testid="victory-stay-btn"
            onClick={() => setVictoryDismissed(true)}
          >
            Stay
          </button>
          <button
            type="button"
            className="btn btn-accent btn-sm"
            data-testid="victory-replay-btn"
            onClick={handleOpenRecordedReplay}
          >
            ▶ Inspect Replay
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="view-grid view-grid-play">
      <div className="primary-column">
        {campaignSession ? (
          <div className="banner banner-campaign" data-testid="campaign-banner" role="status">
            <div className="banner-content">
              <strong>
                {campaignSession.worldTitle} · {campaignSession.stageLabel}{' '}
                {campaignSession.level.title}
              </strong>
              <span>
                Par: <strong>{campaignSession.parMoves} moves</strong>
                {campaignSession.kind === 'campaign'
                  ? ' · Auto-advances on completion'
                  : ' · Certified procedural puzzle'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onExitCampaign}
            >
              ← Back to Map
            </button>
          </div>
        ) : null}

        {asyncAttempt ? (
          <div className="banner banner-playtest" data-testid="async-attempt-banner" role="status">
            <div className="banner-content">
              <strong>{asyncAttempt.sourceLabel}</strong>
              <span>
                {asyncAttempt.attempt
                  ? `Server Attempt ${asyncAttempt.attempt.attemptId.slice(0, 8)} · mode: ${asyncAttempt.attempt.mode} · started ${asyncAttempt.attempt.startedAt}`
                  : 'Guest preview (connect with a JWT in Hub to submit ranked solutions).'}
              </span>
              {submitResult || submitError ? (
                <div
                  className={`async-submit-box ${submitError ? 'async-submit-error' : 'async-submit-ok'}`}
                  data-testid="async-submit-result"
                >
                  {submitError ? (
                    <span>Submission failed: {submitError}</span>
                  ) : submitResult ? (
                    <span>
                      Verified! Rank:{' '}
                      <strong>
                        {submitResult.rank !== null ? `#${submitResult.rank}` : 'Unranked'}
                      </strong>{' '}
                      · {submitResult.moveCount} moves · Server time:{' '}
                      <strong>{submitResult.durationMs} ms</strong> ·{' '}
                      <strong>
                        {submitResult.improved ? 'New Personal Best (improved)' : 'Verified'}
                      </strong>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="inline-actions">
              <button
                type="button"
                className="btn btn-success"
                data-testid="submit-solution-btn"
                disabled={
                  !asyncAttempt.attempt ||
                  session.state.status !== 'solved' ||
                  isSubmittingSolution ||
                  submitResult !== null
                }
                onClick={() => void handleSubmitAsyncSolution()}
              >
                {isSubmittingSolution
                  ? 'Submitting…'
                  : submitResult
                    ? '✓ Submitted'
                    : 'Submit Solution'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onExitAsyncAttempt}
              >
                ← Back to Hub
              </button>
            </div>
          </div>
        ) : null}

        {playtest ? (
          <div className="banner banner-playtest" data-testid="playtest-banner" role="status">
            <div className="banner-content">
              <strong>Editor Playtest: {playtest.level.title}</strong>
              <span>
                {session.capturedSolvedReplay
                  ? `Solved in ${session.capturedSolvedReplay.moveCount} moves — verified replay attached to editor!`
                  : 'Solve this level to attach an authoritative verification replay for publishing.'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="return-to-editor-btn"
              onClick={onExitPlaytest}
            >
              ← Return to Editor
            </button>
          </div>
        ) : null}

        {session.initError ? (
          <div className="banner banner-error" role="alert">
            {session.initError}
          </div>
        ) : null}

        <div className="panel toolbar-row">
          <div className="field-group">
            <label className="field-label" htmlFor="play-level-select">
              Puzzle
            </label>
            <select
              id="play-level-select"
              className="select-control"
              data-testid="level-select"
              value={selectedCatalogId}
              onChange={(e) => handleCatalogChange(e.target.value)}
            >
              {CURATED_LEVELS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.level.title} ({entry.level.category})
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="play-mode-select">
              Rules Mode (GR-08)
            </label>
            <select
              id="play-mode-select"
              className="select-control"
              data-testid="mode-select"
              value={session.mode}
              onChange={(e) => handleModeChange(e.target.value as EngineMode)}
            >
              <option value="normal">Normal (Unlimited Undo, Reset Clears)</option>
              <option value="competitive">
                Competitive (Max {DEFAULT_COMPETITIVE_MAX_UNDO_COUNT} Undos, Persistent Cost)
              </option>
            </select>
          </div>

          <div className="toolbar-cta">
            <button
              type="button"
              className="btn btn-accent"
              data-testid="open-replay-btn"
              onClick={handleOpenRecordedReplay}
            >
              ▶ Inspect Replay
            </button>
          </div>
        </div>

        <GameBoard
          state={session.state}
          events={session.lastEvents}
          level={session.level}
          onAction={handleAction}
          overlay={victoryOverlayNode}
        />

        <TouchControls
          onAction={handleAction}
          isReady={isReady}
          onToggleReady={() => setIsReady((prev) => !prev)}
        />
      </div>

      <aside className="side-column" aria-label="Puzzle telemetry and guide">
        <section className="panel hud-panel">
          <div className="panel-header">
            <h2>Live Telemetry</h2>
            <span
              className={`status-badge ${
                session.state.status === 'solved' ? 'status-badge-solved' : 'status-badge-playing'
              }`}
              data-testid="hud-status"
              role="status"
              aria-live="polite"
            >
              {session.state.status}
            </span>
          </div>

          <div className="hud-metrics-grid">
            <div className="metric-card">
              <span className="metric-label">Moves</span>
              <span className="metric-value" data-testid="hud-moves">
                {session.state.moveCount}
              </span>
            </div>
            <div className="metric-card">
              <span className="metric-label">Undos Used</span>
              <span className="metric-value" data-testid="hud-undos">
                {session.state.undoCount}
              </span>
            </div>
            <div className="metric-card">
              <span className="metric-label">Remaining Undos</span>
              <span className="metric-value" data-testid="hud-remaining-undos">
                {remainingUndos}
              </span>
            </div>
            <div className="metric-card">
              <span className="metric-label">Goals</span>
              <span className="metric-value" data-testid="hud-goals">
                {goalsText}
              </span>
            </div>
            <div className="metric-card">
              <span className="metric-label">Progress</span>
              <span className="metric-value" data-testid="hud-progress">
                {progressPercent}%
              </span>
            </div>
            <div className="metric-card">
              <span className="metric-label">Depth</span>
              <span className="metric-value" data-testid="hud-depth">
                {containmentDepth}
              </span>
            </div>
          </div>

          <div className="progress-track" aria-hidden="true">
            <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>

          <dl className="hud-details">
            <div className="hud-detail-row">
              <dt>Active Space</dt>
              <dd data-testid="hud-space">{activeSpaceId}</dd>
            </div>
            <div className="hud-detail-row">
              <dt>State Hash (SHA-256)</dt>
              <dd
                className="mono"
                data-testid="hud-hash"
                data-full-hash={session.state.stateHash}
                title={session.state.stateHash}
              >
                {session.state.stateHash.slice(0, 16)}…
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Last Event</dt>
              <dd className="mono" data-testid="hud-last-event" aria-live="polite">
                {lastEventText}
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Recorded Inputs</dt>
              <dd className="mono">
                {session.recorder.inputs.length} inputs · {session.recorder.checkpoints.length}{' '}
                checkpoints
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel info-panel">
          <h3>{session.level.title}</h3>
          <p className="muted-copy">
            {activeCatalogEntry?.tagline ??
              (campaignSession
                ? `${campaignSession.worldTitle} — Par ${campaignSession.parMoves} moves.`
                : 'Custom level loaded from the Parabox Challenge Level Editor or API.')}
          </p>
          {activeCatalogEntry ? (
            <div className="tag-list">
              {activeCatalogEntry.mechanics.map((mech) => (
                <span key={mech} className="pill pill-subtle">
                  {mech}
                </span>
              ))}
            </div>
          ) : null}

          <div className="legend-list" aria-label="Visual legend">
            <div className="legend-item">
              <span className="legend-swatch swatch-player" />
              <span>Player (hold Space or Peek Out when nested)</span>
            </div>
            <div className="legend-item">
              <span className="legend-swatch swatch-entry-exit" />
              <span>Cyan notch = Central Entry + Exit / Swallow gate</span>
            </div>
            <div className="legend-item">
              <span className="legend-swatch swatch-exit-only" />
              <span>Amber notch = Lateral / Even Exit-Only gate</span>
            </div>
            <div className="legend-item">
              <span className="legend-swatch swatch-recursive" />
              <span>Recursive Box (live Droste reflection)</span>
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
