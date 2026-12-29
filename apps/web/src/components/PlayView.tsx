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
  getActiveParentContext,
  getChannelStates,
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
import { useViewportMode } from '../hooks/useViewportMode';
import { GameBoard } from './GameBoard';
import type { AsyncAttemptLaunch } from './HubView';
import {
  MultiplayerLiveStrip,
  type MultiplayerOpponentSummary,
} from './MultiplayerLiveStrip';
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
  readonly opponents?: ReadonlyArray<MultiplayerOpponentSummary>;
  readonly audioMuted?: boolean;
  readonly onToggleMute?: () => void;
  readonly onNavigateHome?: () => void;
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
  readonly lastGateOpened: boolean;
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
      lastGateOpened: false,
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
    lastGateOpened: false,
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
  const swapped = events.find((e) => e.type === 'entity_moved' && e.cause === 'swapped');
  if (swapped && swapped.type === 'entity_moved') {
    return `entity_moved [swapped] (${swapped.direction})`;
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

function didAnyChannelActivate(prevState: EngineState, nextState: EngineState): boolean {
  if (prevState.compiled.pressurePlates.length === 0) {
    return false;
  }
  const prevChannels = getChannelStates(prevState);
  const nextChannels = getChannelStates(nextState);
  for (const [channel, active] of nextChannels) {
    if (active && prevChannels.get(channel) !== true) {
      return true;
    }
  }
  return false;
}

export function PlayView({
  playtest,
  asyncAttempt,
  campaignSession,
  apiClient,
  opponents = [],
  audioMuted = false,
  onToggleMute,
  onNavigateHome,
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
  const viewport = useViewportMode();
  const isTouchFocus = viewport.isTouchFocus;
  const isLandscapeFocus = isTouchFocus && viewport.orientation === 'landscape';
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>(CURATED_LEVELS[0]!.id);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [peekOut, setPeekOut] = useState<boolean>(false);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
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

  // Close mobile drawer cleanly on Escape or viewport switch to desktop
  useEffect(() => {
    if (!isTouchFocus && mobileDrawerOpen) {
      setMobileDrawerOpen(false);
    }
  }, [isTouchFocus, mobileDrawerOpen]);

  useEffect(() => {
    if (!mobileDrawerOpen) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileDrawerOpen]);

  // Sync whenever a new playtest session is launched from Editor View.
  useEffect(() => {
    if (playtest && playtest.id !== lastPlaytestIdRef.current) {
      lastPlaytestIdRef.current = playtest.id;
      lastNotifiedPlaytestRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      setPeekOut(false);
      const defaultMode: EngineMode =
        playtest.level.category === 'competitive' ? 'competitive' : 'normal';
      setSession(createSession(playtest.level, defaultMode));
    } else if (!playtest && lastPlaytestIdRef.current !== null && !asyncAttempt && !campaignSession) {
      lastPlaytestIdRef.current = null;
      lastNotifiedPlaytestRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      setPeekOut(false);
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
      setPeekOut(false);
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
      setPeekOut(false);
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
      setPeekOut(false);
      setSession(createSession(campaignSession.level, 'normal'));
    } else if (!campaignSession && lastCampaignIdRef.current !== null && !playtest && !asyncAttempt) {
      lastCampaignIdRef.current = null;
      lastNotifiedCampaignSolveRef.current = null;
      setVictoryDismissed(false);
      setCountdownMs(null);
      setPeekOut(false);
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
      playSoundForEvents(session.lastEvents, { gateOpened: session.lastGateOpened });
    }
  }, [session.actionSeq, session.lastEvents, session.lastGateOpened]);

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
      const gateOpened = result.accepted && didAnyChannelActivate(prev.state, nextState);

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
        lastGateOpened: gateOpened,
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
    setPeekOut(false);
    setSession((prev) => createSession(entry.level, prev.mode));
  };

  const handleModeChange = (nextMode: EngineMode) => {
    setVictoryDismissed(false);
    setCountdownMs(null);
    setPeekOut(false);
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
    setMobileDrawerOpen(false);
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
  const parentCtx = useMemo(() => getActiveParentContext(session.state), [session.state]);
  const canPeekOut = containmentDepth > 0 || parentCtx !== null;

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

  const bannersNode = (
    <>
      {campaignSession ? (
        <div
          className={`banner banner-campaign ${isTouchFocus ? 'banner-compact' : ''}`}
          data-testid="campaign-banner"
          role="status"
        >
          <div className="banner-content">
            <strong>
              {campaignSession.stageLabel} · {campaignSession.level.title}
            </strong>
            {!isTouchFocus ? (
              <span>
                {campaignSession.worldTitle} · Par: <strong>{campaignSession.parMoves} moves</strong>
                {campaignSession.kind === 'campaign'
                  ? ' · Auto-advances on completion'
                  : ' · Certified procedural puzzle'}
              </span>
            ) : (
              <span>Par {campaignSession.parMoves}</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onExitCampaign}
          >
            ← Map
          </button>
        </div>
      ) : null}

      {asyncAttempt ? (
        <div
          className={`banner banner-playtest ${isTouchFocus ? 'banner-compact' : ''}`}
          data-testid="async-attempt-banner"
          role="status"
        >
          <div className="banner-content">
            <strong>{asyncAttempt.sourceLabel}</strong>
            {!isTouchFocus ? (
              <span>
                {asyncAttempt.attempt
                  ? `Server Attempt ${asyncAttempt.attempt.attemptId.slice(0, 8)} · mode: ${asyncAttempt.attempt.mode} · started ${asyncAttempt.attempt.startedAt}`
                  : 'Guest preview (connect with a JWT in Hub to submit ranked solutions).'}
              </span>
            ) : null}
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
              className="btn btn-success btn-sm"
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
              className="btn btn-secondary btn-sm"
              onClick={onExitAsyncAttempt}
            >
              ← Hub
            </button>
          </div>
        </div>
      ) : null}

      {playtest ? (
        <div
          className={`banner banner-playtest ${isTouchFocus ? 'banner-compact' : ''}`}
          data-testid="playtest-banner"
          role="status"
        >
          <div className="banner-content">
            <strong>Playtest: {playtest.level.title}</strong>
            <span>
              {session.capturedSolvedReplay
                ? `Solved in ${session.capturedSolvedReplay.moveCount} moves — verified replay attached!`
                : 'Solve this level to attach an authoritative verification replay.'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            data-testid="return-to-editor-btn"
            onClick={onExitPlaytest}
          >
            ← Editor
          </button>
        </div>
      ) : null}

      {session.initError ? (
        <div className="banner banner-error" role="alert">
          {session.initError}
        </div>
      ) : null}
    </>
  );

  const legendNode = (
    <div className="legend-list" aria-label="Visual legend">
      <div className="legend-item">
        <span className="legend-swatch swatch-player" />
        <span>Player (Space / Peek Out to inspect parent room)</span>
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
        <span className="legend-swatch swatch-swap" />
        <span>Swap Box (⇄ trades places when blocked)</span>
      </div>
      <div className="legend-item">
        <span className="legend-swatch swatch-infinity" />
        <span>∞ Infinity Shell / ε Epsilon Fractal Chamber</span>
      </div>
      <div className="legend-item">
        <span className="legend-swatch swatch-ice" />
        <span>Ice · One-Way · Pressure Plate &amp; Channel Gate</span>
      </div>
    </div>
  );

  const handleFocusBack = () => {
    if (playtest) {
      onExitPlaytest();
      return;
    }
    if (asyncAttempt) {
      onExitAsyncAttempt();
      return;
    }
    if (campaignSession) {
      onExitCampaign();
      return;
    }
    onNavigateHome?.();
  };

  const mobileDetailsDrawerNode = mobileDrawerOpen ? (
    <div
      className="mobile-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setMobileDrawerOpen(false);
        }
      }}
    >
      <div
        id="mobile-details-drawer"
        className="mobile-details-drawer"
        data-testid="mobile-details-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Puzzle controls and telemetry"
      >
        <div className="panel-header">
          <h2>Puzzle Details &amp; Settings</h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close puzzle details"
            onClick={() => setMobileDrawerOpen(false)}
          >
            ✕ Close
          </button>
        </div>

        <div className="form-stack">
          <div className="field-group">
            <label className="field-label" htmlFor="play-level-select">
              Puzzle
            </label>
            <select
              id="play-level-select"
              className="select-control"
              data-testid="level-select"
              value={selectedCatalogId}
              onChange={(e) => {
                handleCatalogChange(e.target.value);
                setMobileDrawerOpen(false);
              }}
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

          <button
            type="button"
            className="btn btn-accent"
            data-testid="open-replay-btn"
            onClick={handleOpenRecordedReplay}
          >
            ▶ Inspect Replay
          </button>

          {onNavigateHome ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setMobileDrawerOpen(false);
                onNavigateHome();
              }}
            >
              ← Main Menu
            </button>
          ) : null}
        </div>

        <div className="hud-metrics-grid" style={{ marginTop: '0.8rem' }}>
          <div className="metric-card">
            <span className="metric-label">Undos Used</span>
            <span
              className="metric-value"
              data-testid={!isLandscapeFocus ? 'hud-undos' : undefined}
            >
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
            <span className="metric-label">Progress</span>
            <span className="metric-value" data-testid="hud-progress">
              {progressPercent}%
            </span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Active Space</span>
            <span
              className="metric-value mono"
              style={{ fontSize: '0.88rem' }}
              data-testid="hud-space"
            >
              {activeSpaceId}
            </span>
          </div>
        </div>

        <dl className="hud-details">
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

        {legendNode}
      </div>
    </div>
  ) : null;

  // =========================================================================
  // TOUCH FOCUS MODE — LANDSCAPE (Phone & Tablet horizontal: 3-column console)
  // =========================================================================
  if (isLandscapeFocus) {
    return (
      <div
        className="focus-shell focus-shell-landscape"
        data-focus-layout="landscape"
      >
        <aside className="focus-rail focus-rail-left" aria-label="Navigation and directional pad">
          <div className="focus-rail-header" data-testid="mobile-game-bar">
            <button
              type="button"
              className="btn btn-secondary btn-icon-compact"
              data-testid="focus-back-btn"
              aria-label="Back to menu"
              onClick={handleFocusBack}
            >
              ←
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon-compact"
              data-testid="mobile-drawer-btn"
              aria-expanded={mobileDrawerOpen}
              aria-controls="mobile-details-drawer"
              aria-label="Toggle puzzle details and controls"
              onClick={() => setMobileDrawerOpen((prev) => !prev)}
            >
              ⋮
            </button>
          </div>

          <div className="focus-rail-title" title={session.level.title}>
            {session.level.title}
          </div>

          <div className="focus-rail-dpad-wrap">
            <TouchControls
              layout="dpad-only"
              onAction={handleAction}
              isReady={isReady}
              onToggleReady={() => setIsReady((prev) => !prev)}
              compactMobile
            />
          </div>
        </aside>

        <div className="focus-center-board">
          {(campaignSession || asyncAttempt || playtest || session.initError) ? (
            <div className="focus-floating-banners">{bannersNode}</div>
          ) : null}
          <GameBoard
            state={session.state}
            events={session.lastEvents}
            level={session.level}
            onAction={handleAction}
            overlay={victoryOverlayNode}
            compactMobile
            peekOut={peekOut}
            onPeekOutChange={setPeekOut}
          />
        </div>

        <aside className="focus-rail focus-rail-right" aria-label="Puzzle telemetry and actions">
          <div className="focus-stats-compact">
            <span className="mobile-stat-pill" title="Moves">
              M <strong data-testid="hud-moves">{session.state.moveCount}</strong>
            </span>
            <span className="mobile-stat-pill" title="Goals">
              G <strong data-testid="hud-goals">{goalsText}</strong>
            </span>
            <span className="mobile-stat-pill" title="Undos used">
              ↶ <strong data-testid="hud-undos">{session.state.undoCount}</strong>
            </span>
            <span className="mobile-stat-pill" title="Depth">
              D <strong data-testid="hud-depth">{containmentDepth}</strong>
            </span>
            <span
              className={`status-badge status-badge-xs ${
                session.state.status === 'solved' ? 'status-badge-solved' : 'status-badge-playing'
              }`}
              data-testid="hud-status"
              role="status"
              aria-live="polite"
            >
              {session.state.status}
            </span>
          </div>

          <TouchControls
            layout="actions-only"
            onAction={handleAction}
            isReady={isReady}
            onToggleReady={() => setIsReady((prev) => !prev)}
            compactMobile
            showReady={false}
            canPeekOut={canPeekOut}
            peekOut={peekOut}
            onTogglePeekOut={() => setPeekOut((prev) => !prev)}
            audioMuted={audioMuted}
            {...(onToggleMute ? { onToggleMute } : {})}
          />

          <MultiplayerLiveStrip layout="vertical" opponents={opponents} />
        </aside>

        {mobileDetailsDrawerNode}
      </div>
    );
  }

  // =========================================================================
  // TOUCH FOCUS MODE — PORTRAIT (Phone & Tablet vertical: 100dvh, zero scroll)
  // =========================================================================
  if (isTouchFocus) {
    return (
      <div
        className="mobile-play-shell focus-shell focus-shell-portrait"
        data-focus-layout="portrait"
      >
        <header className="mobile-game-bar focus-topbar" data-testid="mobile-game-bar">
          <button
            type="button"
            className="btn btn-secondary btn-icon-compact"
            data-testid="focus-back-btn"
            aria-label="Back to menu"
            onClick={handleFocusBack}
          >
            ←
          </button>
          <div className="mobile-bar-title" title={session.level.title}>
            {session.level.title}
          </div>
          <div className="mobile-bar-pills">
            <span className="mobile-stat-pill" title="Moves">
              M <strong data-testid="hud-moves">{session.state.moveCount}</strong>
            </span>
            <span className="mobile-stat-pill" title="Goals">
              G <strong data-testid="hud-goals">{goalsText}</strong>
            </span>
            <span className="mobile-stat-pill" title="Depth">
              D <strong data-testid="hud-depth">{containmentDepth}</strong>
            </span>
            <span
              className={`status-badge status-badge-xs ${
                session.state.status === 'solved' ? 'status-badge-solved' : 'status-badge-playing'
              }`}
              data-testid="hud-status"
              role="status"
              aria-live="polite"
            >
              {session.state.status}
            </span>
            {onToggleMute ? (
              <button
                type="button"
                className={`btn btn-icon-compact ${audioMuted ? 'btn-outline' : 'btn-secondary'}`}
                data-testid="audio-mute-btn"
                aria-pressed={audioMuted}
                aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
                onClick={onToggleMute}
              >
                {audioMuted ? '🔇' : '🔊'}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-icon-compact"
              data-testid="mobile-drawer-btn"
              aria-expanded={mobileDrawerOpen}
              aria-controls="mobile-details-drawer"
              aria-label="Toggle puzzle details and controls"
              onClick={() => setMobileDrawerOpen((prev) => !prev)}
            >
              ⋮
            </button>
          </div>
        </header>

        {bannersNode}

        <MultiplayerLiveStrip layout="horizontal" opponents={opponents} />

        <div className="mobile-board-slot">
          <GameBoard
            state={session.state}
            events={session.lastEvents}
            level={session.level}
            onAction={handleAction}
            overlay={victoryOverlayNode}
            compactMobile
            peekOut={peekOut}
            onPeekOutChange={setPeekOut}
          />
        </div>

        <TouchControls
          onAction={handleAction}
          isReady={isReady}
          onToggleReady={() => setIsReady((prev) => !prev)}
          compactMobile
          canPeekOut={canPeekOut}
          peekOut={peekOut}
          onTogglePeekOut={() => setPeekOut((prev) => !prev)}
        />

        {mobileDetailsDrawerNode}
      </div>
    );
  }

  // =========================================================================
  // DESKTOP PUZZLE STUDIO (>= 769px) with optional Focus Mode
  // =========================================================================
  return (
    <div className={`view-grid view-grid-play ${focusMode ? 'view-grid-play-focus' : ''}`}>
      <div className="primary-column">
        {bannersNode}

        <MultiplayerLiveStrip opponents={opponents} />

        {focusMode ? (
          <div className="panel focus-toolbar-row">
            <div className="focus-pills">
              <strong>{session.level.title}</strong>
              <span className="pill pill-accent mono">
                Moves: <span data-testid="hud-moves">{session.state.moveCount}</span>
              </span>
              <span className="pill pill-muted mono">
                Goals: <span data-testid="hud-goals">{goalsText}</span>
              </span>
              <span className="pill pill-muted mono">
                Depth: <span data-testid="hud-depth">{containmentDepth}</span>
              </span>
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
            <div className="inline-actions">
              <button
                type="button"
                className="btn btn-accent btn-sm"
                data-testid="open-replay-btn"
                onClick={handleOpenRecordedReplay}
              >
                ▶ Replay
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid="focus-mode-btn"
                aria-pressed={true}
                onClick={() => setFocusMode(false)}
              >
                ⤡ Exit Focus
              </button>
            </div>
          </div>
        ) : (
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

            <div className="toolbar-cta inline-actions">
              <button
                type="button"
                className="btn btn-outline"
                data-testid="focus-mode-btn"
                aria-pressed={false}
                title="Hide secondary panels for distraction-free play"
                onClick={() => setFocusMode(true)}
              >
                ⛶ Focus Mode
              </button>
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
        )}

        <GameBoard
          state={session.state}
          events={session.lastEvents}
          level={session.level}
          onAction={handleAction}
          overlay={victoryOverlayNode}
          peekOut={peekOut}
          onPeekOutChange={setPeekOut}
        />

        <TouchControls
          onAction={handleAction}
          isReady={isReady}
          onToggleReady={() => setIsReady((prev) => !prev)}
        />
      </div>

      {!focusMode ? (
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

            {legendNode}
          </section>
        </aside>
      ) : null}
    </div>
  );
}
