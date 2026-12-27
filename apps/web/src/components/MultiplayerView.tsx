import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  DEFAULT_RECONNECTION_GRACE_SECONDS,
  MAX_MULTIPLAYER_PLAYERS,
  MIN_MULTIPLAYER_PLAYERS,
  type EngineAction,
  type EngineEvent,
  type HealthResponse,
  type LevelDefinition,
  type MiniBoardView,
  type MultiplayerMode,
  type MultiplayerRoomSummary,
  type MultiplayerStandingEntry,
  type VerifiedLevelOption,
  type WsActionAppliedEvent,
  type WsActionRejectedEvent,
  type WsMatchFinishedEvent,
  type WsMatchStartEvent,
  type WsOpponentMiniBoardPatchEvent,
  type WsPlayerFinishedEvent,
  type WsRematchResetEvent,
  type WsRoomSyncEvent,
} from '@parabox/shared';
import {
  extractMiniBoardView,
  getActiveParentContext,
  step,
  type EngineState,
} from '@parabox/game-engine';
import { playRejectSound, playSoundForEvents, playVictorySound } from '../audio/soundSynth';
import {
  formatMultiplayerError,
  normalizeRoomState,
  ParaboxMultiplayerClient,
  type ColyseusRoomLike,
  type MultiplayerPlayerView,
  type MultiplayerRoomStateView,
} from '../multiplayer/colyseusClient';
import {
  applyMiniBoardUpdate,
  reconstructAuthoritativeState,
} from '../multiplayer/miniBoardPatch';
import { GameBoard } from './GameBoard';
import {
  MultiplayerLiveStrip,
  type MultiplayerOpponentSummary,
} from './MultiplayerLiveStrip';
import { TouchControls } from './TouchControls';

const MOBILE_MEDIA_QUERY = '(max-width: 768px)';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    setIsMobile(mql.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return isMobile;
}

function formatClockMs(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationMs(ms: number | null): string {
  if (ms === null) {
    return '—';
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatModeLabel(mode: MultiplayerMode): string {
  return mode === 'first_to_solve' ? 'First to Solve' : 'Competitive Moves';
}

export interface MultiplayerViewProps {
  readonly serverUrl: string;
  readonly token: string;
  readonly onServerUrlChange: (nextUrl: string) => void;
  readonly onTokenChange: (nextToken: string) => void;
  readonly client?: ParaboxMultiplayerClient;
  readonly onActiveMatchChange?: (isActiveMatch: boolean) => void;
}

export function MultiplayerView({
  serverUrl,
  token,
  onServerUrlChange,
  onTokenChange,
  client: injectedClient,
  onActiveMatchChange,
}: MultiplayerViewProps) {
  const isMobile = useIsMobileViewport();

  const client = useMemo(
    () =>
      injectedClient ??
      new ParaboxMultiplayerClient({
        serverUrl,
        token,
      }),
    [injectedClient, serverUrl, token],
  );

  // Discovery & Lobby setup state (ZERO automatic network calls on mount)
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [busyDiscovery, setBusyDiscovery] = useState<boolean>(false);
  const [busyRoomAction, setBusyRoomAction] = useState<boolean>(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [verifiedLevels, setVerifiedLevels] = useState<ReadonlyArray<VerifiedLevelOption>>([]);
  const [publicRooms, setPublicRooms] = useState<ReadonlyArray<MultiplayerRoomSummary>>([]);

  // Create room form state
  const [createMode, setCreateMode] = useState<MultiplayerMode>('first_to_solve');
  const [createMaxPlayers, setCreateMaxPlayers] = useState<number>(4);
  const [createMaxUndoCount, setCreateMaxUndoCount] = useState<number>(
    DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  );
  const [createIsPrivate, setCreateIsPrivate] = useState<boolean>(false);
  const [createRandomLevel, setCreateRandomLevel] = useState<boolean>(true);
  const [createLevelVersionId, setCreateLevelVersionId] = useState<string>('');
  const [joinRoomIdInput, setJoinRoomIdInput] = useState<string>('');

  // Active Colyseus room state
  const roomRef = useRef<ColyseusRoomLike | null>(null);
  const unbindRoomRef = useRef<(() => void) | null>(null);
  const [connectedSessionId, setConnectedSessionId] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<MultiplayerRoomStateView | null>(null);
  const roomStateRef = useRef<MultiplayerRoomStateView | null>(null);
  roomStateRef.current = roomState;

  const [activeLevel, setActiveLevel] = useState<LevelDefinition | null>(null);
  const activeLevelRef = useRef<LevelDefinition | null>(null);
  activeLevelRef.current = activeLevel;

  const [engineState, setEngineState] = useState<EngineState | null>(null);
  const engineStateRef = useRef<EngineState | null>(null);
  engineStateRef.current = engineState;

  const [lastEvents, setLastEvents] = useState<ReadonlyArray<EngineEvent>>([]);
  const [authoritativeMoves, setAuthoritativeMoves] = useState<number>(0);
  const [authoritativeUndos, setAuthoritativeUndos] = useState<number>(0);
  const [authoritativeProgressBps, setAuthoritativeProgressBps] = useState<number>(0);
  const [miniBoardsByUserId, setMiniBoardsByUserId] = useState<
    Readonly<Record<string, MiniBoardView>>
  >({});
  const matchBaselineMiniBoardRef = useRef<MiniBoardView | null>(null);

  const [reconnecting, setReconnecting] = useState<boolean>(false);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [hashMismatch, setHashMismatch] = useState<boolean>(false);
  const [matchFinished, setMatchFinished] = useState<WsMatchFinishedEvent | null>(null);
  const [peekOut, setPeekOut] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copiedRoomId, setCopiedRoomId] = useState<boolean>(false);

  const seqRef = useRef<number>(0);
  const pendingActionsRef = useRef<Map<number, EngineAction>>(new Map());
  const clientRef = useRef<ParaboxMultiplayerClient>(client);
  clientRef.current = client;

  const isInRoom = connectedSessionId !== null && roomState !== null;
  const isPlayingPhase = isInRoom && roomState.phase === 'playing';

  useEffect(() => {
    onActiveMatchChange?.(isPlayingPhase);
    return () => {
      onActiveMatchChange?.(false);
    };
  }, [isPlayingPhase, onActiveMatchChange]);

  // Lightweight live timer tick during countdown and playing phases
  useEffect(() => {
    if (!roomState || (roomState.phase !== 'countdown' && roomState.phase !== 'playing')) {
      return undefined;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [roomState]);

  const resetLocalRoomState = useCallback(() => {
    unbindRoomRef.current?.();
    unbindRoomRef.current = null;
    roomRef.current = null;
    setConnectedSessionId(null);
    setRoomState(null);
    setActiveLevel(null);
    setEngineState(null);
    setLastEvents([]);
    setAuthoritativeMoves(0);
    setAuthoritativeUndos(0);
    setAuthoritativeProgressBps(0);
    setMiniBoardsByUserId({});
    matchBaselineMiniBoardRef.current = null;
    setReconnecting(false);
    setMatchFinished(null);
    setHashMismatch(false);
    setPeekOut(false);
    seqRef.current = 0;
    pendingActionsRef.current.clear();
  }, []);

  // Ensure room connection is always cleaned up on unmount
  useEffect(() => {
    return () => {
      const activeRoom = roomRef.current;
      unbindRoomRef.current?.();
      unbindRoomRef.current = null;
      roomRef.current = null;
      if (activeRoom) {
        void clientRef.current.leaveRoom(activeRoom, true);
      }
    };
  }, []);

  const attachRoom = useCallback(
    (room: ColyseusRoomLike) => {
      unbindRoomRef.current?.();
      roomRef.current = room;
      setConnectedSessionId(room.sessionId);
      setRoomError(null);
      setNoticeBanner(null);
      setMatchFinished(null);
      setReconnecting(false);
      setHashMismatch(false);
      setMiniBoardsByUserId({});
      matchBaselineMiniBoardRef.current = null;
      seqRef.current = 0;
      pendingActionsRef.current.clear();

      const initialNormalized = normalizeRoomState(room.state, room.roomId);
      roomStateRef.current = initialNormalized;
      setRoomState(initialNormalized);

      const unbind = client.bindRoom(room, {
        onStateChange: (nextState) => {
          roomStateRef.current = nextState;
          setRoomState(nextState);
          const me = nextState.players.find((p) => p.sessionId === room.sessionId);
          if (me) {
            setAuthoritativeMoves(me.moveCount);
            setAuthoritativeUndos(me.undoCount);
            setAuthoritativeProgressBps(me.progressBps);
          }
        },
        onRoomSync: (event: WsRoomSyncEvent) => {
          activeLevelRef.current = event.level;
          setActiveLevel(event.level);
          if (event.availableLevels && event.availableLevels.length > 0) {
            setVerifiedLevels(event.availableLevels);
          }
          const maxUndo =
            roomStateRef.current?.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT;
          const rebuilt = reconstructAuthoritativeState(
            event.level,
            maxUndo,
            event.appliedInputs,
            event.stateHash,
          );
          if (rebuilt.ok) {
            engineStateRef.current = rebuilt.state;
            setEngineState(rebuilt.state);
            setLastEvents(rebuilt.lastEvents);
            setHashMismatch(!rebuilt.hashMatched);
          } else {
            setRoomError(rebuilt.error);
          }
          setAuthoritativeMoves(event.moveCount);
          setAuthoritativeUndos(event.undoCount);
          setAuthoritativeProgressBps(event.progressBps);
          seqRef.current = Math.max(seqRef.current, event.appliedInputs.length);
          pendingActionsRef.current.clear();

          if (event.opponentMiniBoards) {
            setMiniBoardsByUserId({ ...event.opponentMiniBoards });
          }
          setReconnecting(false);
        },
        onMatchStart: (event: WsMatchStartEvent) => {
          const levelForMatch = event.level ?? activeLevelRef.current;
          if (event.level) {
            activeLevelRef.current = event.level;
            setActiveLevel(event.level);
          }
          setMatchFinished(null);
          setNoticeBanner(null);
          setRoomError(null);
          setHashMismatch(false);
          setPeekOut(false);
          seqRef.current = 0;
          pendingActionsRef.current.clear();
          setAuthoritativeMoves(0);
          setAuthoritativeUndos(0);
          setAuthoritativeProgressBps(0);

          if (levelForMatch) {
            const rebuilt = reconstructAuthoritativeState(
              levelForMatch,
              event.config.maxUndoCount,
              [],
            );
            if (rebuilt.ok) {
              engineStateRef.current = rebuilt.state;
              setEngineState(rebuilt.state);
              setLastEvents([]);

              const baseline = extractMiniBoardView(rebuilt.state);
              matchBaselineMiniBoardRef.current = baseline;
              const seededMiniBoards: Record<string, MiniBoardView> = {};
              const players = roomStateRef.current?.players ?? [];
              for (const player of players) {
                if (player.sessionId !== room.sessionId && player.userId.length > 0) {
                  seededMiniBoards[player.userId] = baseline;
                }
              }
              setMiniBoardsByUserId(seededMiniBoards);
            } else {
              matchBaselineMiniBoardRef.current = null;
              setMiniBoardsByUserId({});
              setRoomError(rebuilt.error);
            }
          } else {
            matchBaselineMiniBoardRef.current = null;
            setMiniBoardsByUserId({});
          }
        },
        onActionApplied: (event: WsActionAppliedEvent) => {
          const confirmedAction = pendingActionsRef.current.get(event.seq);
          for (const key of pendingActionsRef.current.keys()) {
            if (key <= event.seq) {
              pendingActionsRef.current.delete(key);
            }
          }

          if (confirmedAction && engineStateRef.current) {
            const stepResult = step(engineStateRef.current, confirmedAction);
            engineStateRef.current = stepResult.nextState;
            setEngineState(stepResult.nextState);
            setHashMismatch(stepResult.stateHash !== event.stateHash);
          }

          setLastEvents(event.events);
          setAuthoritativeMoves(event.moveCount);
          setAuthoritativeUndos(event.undoCount);
          setAuthoritativeProgressBps(event.progressBps);
          setRoomError(null);
          playSoundForEvents(event.events);
        },
        onOpponentMiniBoardPatch: (event: WsOpponentMiniBoardPatchEvent) => {
          setMiniBoardsByUserId((prev) => ({
            ...prev,
            [event.userId]: applyMiniBoardUpdate(
              prev[event.userId] ?? matchBaselineMiniBoardRef.current ?? undefined,
              event.update,
            ),
          }));
        },
        onActionRejected: (event: WsActionRejectedEvent) => {
          pendingActionsRef.current.delete(event.seq);
          setNoticeBanner(`Action #${event.seq} rejected (${event.reason}).`);
          playRejectSound();
        },
        onPlayerFinished: (event: WsPlayerFinishedEvent) => {
          const player = roomStateRef.current?.players.find((p) => p.userId === event.userId);
          const name = player?.username ?? 'A player';
          setNoticeBanner(
            `${name} solved in ${event.moveCount} moves (${formatDurationMs(event.durationMs)}).`,
          );
        },
        onMatchFinished: (event: WsMatchFinishedEvent) => {
          setMatchFinished(event);
          setReconnecting(false);
          if (!event.isNullMatch && event.reason !== 'null_match' && event.reason !== 'aborted') {
            playVictorySound();
          }
        },
        onRematchReset: (event: WsRematchResetEvent) => {
          setMatchFinished(null);
          setNoticeBanner(`Rematch #${event.matchNumber} ready — ${event.levelTitle}.`);
          setRoomError(null);
          setHashMismatch(false);
          setMiniBoardsByUserId({});
          matchBaselineMiniBoardRef.current = null;
          setPeekOut(false);
          seqRef.current = 0;
          pendingActionsRef.current.clear();
          setAuthoritativeMoves(0);
          setAuthoritativeUndos(0);
          setAuthoritativeProgressBps(0);
        },
        onDrop: () => {
          setReconnecting(true);
          setNoticeBanner(
            `Connection interrupted — attempting to reconnect within ${DEFAULT_RECONNECTION_GRACE_SECONDS}s grace window...`,
          );
        },
        onReconnect: () => {
          setReconnecting(false);
          setNoticeBanner('Reconnected to room — authoritative state synchronized.');
        },
        onLeave: ({ code, reason, failedToReconnect }) => {
          resetLocalRoomState();
          if (failedToReconnect) {
            setDiscoveryError(
              `Reconnection grace window (${DEFAULT_RECONNECTION_GRACE_SECONDS}s) expired. You left the room.`,
            );
          } else if (code !== 4000 && code !== 1000 && reason) {
            setDiscoveryError(`Disconnected from room (${code}): ${reason}`);
          }
        },
        onError: (code, message) => {
          setRoomError(`Room error (${code}): ${message ?? 'Unknown error'}`);
        },
        onProtocolWarning: (warning) => {
          setNoticeBanner(warning);
        },
      });

      unbindRoomRef.current = unbind;
    },
    [client, resetLocalRoomState],
  );

  const handleCheckServer = useCallback(async () => {
    setBusyDiscovery(true);
    setDiscoveryError(null);
    try {
      const nextHealth = await client.checkHealth();
      setHealth(nextHealth);
      const [levelsRes, roomsRes] = await Promise.allSettled([
        client.listVerifiedLevels(),
        client.listPublicRooms(),
      ]);
      if (levelsRes.status === 'fulfilled') {
        setVerifiedLevels(levelsRes.value);
        if (levelsRes.value.length > 0 && !createLevelVersionId) {
          setCreateLevelVersionId(levelsRes.value[0]!.levelVersionId);
        }
      }
      if (roomsRes.status === 'fulfilled') {
        setPublicRooms(roomsRes.value);
      }
    } catch (err) {
      setHealth(null);
      setDiscoveryError(formatMultiplayerError(err));
    } finally {
      setBusyDiscovery(false);
    }
  }, [client, createLevelVersionId]);

  const handleRefreshDiscovery = useCallback(async () => {
    setBusyDiscovery(true);
    setDiscoveryError(null);
    try {
      const [levels, rooms] = await Promise.all([
        client.listVerifiedLevels(),
        client.listPublicRooms(),
      ]);
      setVerifiedLevels(levels);
      setPublicRooms(rooms);
      if (levels.length > 0 && !createLevelVersionId) {
        setCreateLevelVersionId(levels[0]!.levelVersionId);
      }
    } catch (err) {
      setDiscoveryError(formatMultiplayerError(err));
    } finally {
      setBusyDiscovery(false);
    }
  }, [client, createLevelVersionId]);

  const handleCreateRoom = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      setBusyRoomAction(true);
      setDiscoveryError(null);
      try {
        const useRandom = createRandomLevel || createLevelVersionId.trim().length === 0;
        const room = await client.createRoom({
          mode: createMode,
          maxPlayers: createMaxPlayers,
          maxUndoCount: createMaxUndoCount,
          isPrivate: createIsPrivate,
          randomLevel: useRandom,
          ...(!useRandom ? { levelVersionId: createLevelVersionId.trim() } : {}),
        });
        attachRoom(room);
      } catch (err) {
        setDiscoveryError(formatMultiplayerError(err));
      } finally {
        setBusyRoomAction(false);
      }
    },
    [
      attachRoom,
      client,
      createIsPrivate,
      createLevelVersionId,
      createMaxPlayers,
      createMaxUndoCount,
      createMode,
      createRandomLevel,
    ],
  );

  const handleJoinRoom = useCallback(
    async (targetRoomId: string) => {
      const trimmed = targetRoomId.trim();
      if (trimmed.length === 0) {
        setDiscoveryError('Enter a Room ID to join.');
        return;
      }
      setBusyRoomAction(true);
      setDiscoveryError(null);
      try {
        const room = await client.joinRoomById(trimmed);
        attachRoom(room);
      } catch (err) {
        setDiscoveryError(formatMultiplayerError(err));
      } finally {
        setBusyRoomAction(false);
      }
    },
    [attachRoom, client],
  );

  const handleJoinSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      void handleJoinRoom(joinRoomIdInput);
    },
    [handleJoinRoom, joinRoomIdInput],
  );

  const handleLeaveRoom = useCallback(async () => {
    const activeRoom = roomRef.current;
    resetLocalRoomState();
    if (activeRoom) {
      await client.leaveRoom(activeRoom, true);
    }
  }, [client, resetLocalRoomState]);

  const myPlayer: MultiplayerPlayerView | null = useMemo(() => {
    if (!roomState || !connectedSessionId) {
      return null;
    }
    return roomState.players.find((p) => p.sessionId === connectedSessionId) ?? null;
  }, [connectedSessionId, roomState]);

  const isHost = Boolean(
    myPlayer && roomState?.hostUserId && myPlayer.userId === roomState.hostUserId,
  );

  const handleToggleReady = useCallback(() => {
    const room = roomRef.current;
    if (
      !room ||
      !roomState ||
      reconnecting ||
      (roomState.phase !== 'waiting' && roomState.phase !== 'countdown')
    ) {
      return;
    }
    const nextReady = !(myPlayer?.ready ?? false);
    try {
      client.sendReady(room, nextReady);
    } catch (err) {
      setRoomError(formatMultiplayerError(err));
    }
  }, [client, myPlayer?.ready, reconnecting, roomState]);

  const handleHostSelectLevel = useCallback(
    (levelVersionId: string) => {
      const room = roomRef.current;
      if (!room || !isHost || !levelVersionId) {
        return;
      }
      try {
        client.sendSelectLevel(room, { levelVersionId });
      } catch (err) {
        setRoomError(formatMultiplayerError(err));
      }
    },
    [client, isHost],
  );

  const handleHostRandomLevel = useCallback(() => {
    const room = roomRef.current;
    if (!room || !isHost) {
      return;
    }
    try {
      client.sendSelectLevel(room, { random: true });
    } catch (err) {
      setRoomError(formatMultiplayerError(err));
    }
  }, [client, isHost]);

  const handleRematch = useCallback(() => {
    const room = roomRef.current;
    if (!room || !isHost || reconnecting || roomState?.phase !== 'finished') {
      return;
    }
    try {
      client.sendRematch(room);
    } catch (err) {
      setRoomError(formatMultiplayerError(err));
    }
  }, [client, isHost, reconnecting, roomState?.phase]);

  const handleGameAction = useCallback(
    (action: EngineAction) => {
      const room = roomRef.current;
      const currentState = roomStateRef.current;
      if (!room || !currentState || currentState.phase !== 'playing' || reconnecting) {
        return;
      }
      if (myPlayer?.solved) {
        return;
      }

      const nextSeq = seqRef.current + 1;
      seqRef.current = nextSeq;
      pendingActionsRef.current.set(nextSeq, action);

      try {
        if (action.type === 'move') {
          client.sendMove(room, nextSeq, action.direction);
        } else if (action.type === 'undo') {
          client.sendUndo(room, nextSeq);
        } else {
          client.sendReset(room, nextSeq);
        }
      } catch (err) {
        pendingActionsRef.current.delete(nextSeq);
        setRoomError(formatMultiplayerError(err));
      }
    },
    [client, myPlayer?.solved, reconnecting],
  );

  const handleCopyRoomId = useCallback(async () => {
    if (!roomState?.roomId || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(roomState.roomId);
      setCopiedRoomId(true);
      window.setTimeout(() => setCopiedRoomId(false), 1800);
    } catch {
      // Ignore clipboard denials in sandbox/headless
    }
  }, [roomState?.roomId]);

  const opponents: ReadonlyArray<MultiplayerOpponentSummary> = useMemo(() => {
    if (!roomState || !connectedSessionId) {
      return [];
    }
    const baseline =
      roomState.phase === 'playing' ? (matchBaselineMiniBoardRef.current ?? undefined) : undefined;
    return roomState.players
      .filter((p) => p.sessionId !== connectedSessionId)
      .map((p): MultiplayerOpponentSummary => {
        const miniBoard = miniBoardsByUserId[p.userId] ?? baseline;
        return {
          sessionId: p.sessionId,
          displayName: p.username,
          status: !p.connected ? 'disconnected' : p.solved ? 'solved' : 'playing',
          moveCount: p.moveCount,
          progressBps: p.progressBps,
          ...(miniBoard ? { miniBoard } : {}),
        };
      });
  }, [connectedSessionId, miniBoardsByUserId, roomState]);

  const standingsToRender: ReadonlyArray<MultiplayerStandingEntry> = useMemo(() => {
    if (matchFinished) {
      return matchFinished.standings;
    }
    if (!roomState) {
      return [];
    }
    return roomState.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      rank: null,
      outcome: roomState.phase === 'aborted' ? 'aborted' : p.solved ? 'win' : 'loss',
      moveCount: p.moveCount,
      undoCount: p.undoCount,
      progressBps: p.progressBps,
      solved: p.solved,
      durationMs: p.durationMs,
    }));
  }, [matchFinished, roomState]);

  const timerText = useMemo(() => {
    if (!roomState) {
      return '00:00';
    }
    if (roomState.endsAtMs !== null) {
      return formatClockMs(Math.max(0, roomState.endsAtMs - nowMs));
    }
    if (roomState.startedAtMs !== null) {
      return formatClockMs(Math.max(0, nowMs - roomState.startedAtMs));
    }
    return formatClockMs(roomState.timeLimitMs);
  }, [nowMs, roomState]);

  const countdownSeconds = useMemo(() => {
    if (!roomState || roomState.phase !== 'countdown') {
      return 0;
    }
    if (roomState.countdownEndsAtMs !== null) {
      return Math.max(1, Math.ceil((roomState.countdownEndsAtMs - nowMs) / 1000));
    }
    return 3;
  }, [nowMs, roomState]);

  const canPeekOut = useMemo(() => {
    if (!engineState) {
      return false;
    }
    const player = engineState.entities.get(engineState.compiled.playerEntityId);
    const depth = player?.containmentStack.length ?? 0;
    return depth > 0 || getActiveParentContext(engineState) !== null;
  }, [engineState]);

  // ---------------------------------------------------------------------------
  // 1. DISCOVERY & CONNECTION VIEW (not currently inside a room)
  // ---------------------------------------------------------------------------
  if (!isInRoom || !roomState) {
    return (
      <div className="view-grid view-grid-mp-lobby">
        <div className="primary-column">
          <section className="panel" aria-label="Multiplayer server connection">
            <div className="panel-header">
              <div>
                <h2>Real-Time Multiplayer (Colyseus)</h2>
                <p className="muted-copy">
                  Authoritative simultaneous races for {MIN_MULTIPLAYER_PLAYERS}–
                  {MAX_MULTIPLAYER_PLAYERS} players with live opponent mini-boards and LAN support.
                </p>
              </div>
              <span
                className={`pill ${health ? 'pill-accent' : 'pill-muted'}`}
                data-testid="mp-health-status"
              >
                {health
                  ? `Online · ${health.service} · v${health.engineRulesVersion}`
                  : 'Not checked'}
              </span>
            </div>

            <div className="mp-connect-grid">
              <label className="field">
                <span className="field-label">Multiplayer Server URL</span>
                <input
                  type="url"
                  className="text-input mono"
                  data-testid="mp-server-url-input"
                  value={serverUrl}
                  onChange={(e) => onServerUrlChange(e.target.value)}
                  placeholder="ws://127.0.0.1:2567"
                />
              </label>

              <label className="field">
                <span className="field-label">Supabase JWT Token (shared with Hub)</span>
                <input
                  type="password"
                  className="text-input mono"
                  data-testid="mp-token-input"
                  value={token}
                  onChange={(e) => onTokenChange(e.target.value)}
                  placeholder="Paste JWT access token"
                />
              </label>

              <div className="mp-connect-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="mp-health-btn"
                  disabled={busyDiscovery}
                  onClick={() => void handleCheckServer()}
                >
                  {busyDiscovery ? 'Checking…' : 'Check Server'}
                </button>
              </div>
            </div>

            {discoveryError ? (
              <div className="banner banner-error" role="alert" style={{ marginTop: '0.75rem' }}>
                {discoveryError}
              </div>
            ) : null}
          </section>

          <section className="panel" aria-label="Create multiplayer room">
            <div className="panel-header">
              <h3>Create Room</h3>
              <span className="pill pill-subtle">Authoritative · Competitive Rules</span>
            </div>

            <form
              className="mp-create-form"
              data-testid="mp-create-room-form"
              onSubmit={(e) => void handleCreateRoom(e)}
            >
              <div className="mp-form-grid">
                <label className="field">
                  <span className="field-label">Victory Mode</span>
                  <select
                    className="select-input"
                    data-testid="mp-create-mode-select"
                    value={createMode}
                    onChange={(e) => setCreateMode(e.target.value as MultiplayerMode)}
                  >
                    <option value="first_to_solve">First to Solve (Speed Race)</option>
                    <option value="competitive_moves">Competitive Moves (Timed Fewest Moves)</option>
                  </select>
                </label>

                <label className="field">
                  <span className="field-label">
                    Max Players ({MIN_MULTIPLAYER_PLAYERS}–{MAX_MULTIPLAYER_PLAYERS})
                  </span>
                  <input
                    type="number"
                    className="text-input mono"
                    data-testid="mp-create-max-players-input"
                    min={MIN_MULTIPLAYER_PLAYERS}
                    max={MAX_MULTIPLAYER_PLAYERS}
                    value={createMaxPlayers}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      if (Number.isFinite(val)) {
                        setCreateMaxPlayers(
                          Math.max(MIN_MULTIPLAYER_PLAYERS, Math.min(MAX_MULTIPLAYER_PLAYERS, val)),
                        );
                      }
                    }}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Max Undos</span>
                  <input
                    type="number"
                    className="text-input mono"
                    data-testid="mp-create-max-undo-input"
                    min={0}
                    max={50}
                    value={createMaxUndoCount}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      if (Number.isFinite(val)) {
                        setCreateMaxUndoCount(Math.max(0, Math.min(50, val)));
                      }
                    }}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Verified Level (MP-07)</span>
                  <select
                    className="select-input"
                    data-testid="mp-create-level-select"
                    disabled={createRandomLevel || verifiedLevels.length === 0}
                    value={createLevelVersionId}
                    onChange={(e) => setCreateLevelVersionId(e.target.value)}
                  >
                    {verifiedLevels.length === 0 ? (
                      <option value="">Click Check Server to load levels</option>
                    ) : (
                      verifiedLevels.map((lvl) => (
                        <option key={lvl.levelVersionId} value={lvl.levelVersionId}>
                          {lvl.title} ({Math.round(lvl.defaultTimeLimitMs / 1000)}s)
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>

              <div className="mp-checkbox-row">
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    data-testid="mp-create-random-level-checkbox"
                    checked={createRandomLevel}
                    onChange={(e) => setCreateRandomLevel(e.target.checked)}
                  />
                  <span>Random Verified Level</span>
                </label>

                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    data-testid="mp-create-private-checkbox"
                    checked={createIsPrivate}
                    onChange={(e) => setCreateIsPrivate(e.target.checked)}
                  />
                  <span>Private Room (join by Room ID only)</span>
                </label>
              </div>

              <div className="mp-form-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  data-testid="mp-create-room-btn"
                  disabled={busyRoomAction}
                >
                  {busyRoomAction ? 'Creating…' : 'Create Room'}
                </button>
              </div>
            </form>
          </section>
        </div>

        <aside className="side-column">
          <section className="panel" aria-label="Join room by code">
            <div className="panel-header">
              <h3>Join by Room ID</h3>
            </div>

            <form className="mp-join-form" onSubmit={handleJoinSubmit}>
              <label className="field">
                <span className="field-label">Room ID</span>
                <input
                  type="text"
                  className="text-input mono"
                  data-testid="mp-join-room-id-input"
                  value={joinRoomIdInput}
                  onChange={(e) => setJoinRoomIdInput(e.target.value)}
                  placeholder="e.g. abc123xyz"
                />
              </label>
              <button
                type="submit"
                className="btn btn-secondary"
                data-testid="mp-join-room-btn"
                disabled={busyRoomAction}
              >
                {busyRoomAction ? 'Joining…' : 'Join Room'}
              </button>
            </form>
          </section>

          <section className="panel" aria-label="Active public rooms">
            <div className="panel-header">
              <h3>Public Rooms</h3>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                data-testid="mp-refresh-rooms-btn"
                disabled={busyDiscovery}
                onClick={() => void handleRefreshDiscovery()}
              >
                {busyDiscovery ? 'Loading…' : 'Refresh'}
              </button>
            </div>

            <div className="hub-list" data-testid="mp-public-rooms-list">
              {publicRooms.length === 0 ? (
                <p className="muted-copy">
                  No open public rooms listed. Click Refresh or create a new room.
                </p>
              ) : (
                publicRooms.map((room) => (
                  <div key={room.roomId} className="hub-list-item">
                    <div className="hub-item-info">
                      <strong className="mono">{room.roomId}</strong>
                      <div className="hub-item-meta">
                        <span className="pill pill-subtle">{formatModeLabel(room.mode)}</span>
                        <span className="pill pill-muted">{room.phase}</span>
                        <span className="mono">
                          {room.playerCount}/{room.maxPlayers}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      data-testid={`mp-join-public-${room.roomId}`}
                      disabled={busyRoomAction || room.phase !== 'waiting'}
                      onClick={() => void handleJoinRoom(room.roomId)}
                    >
                      Join
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. WAITING / COUNTDOWN LOBBY
  // ---------------------------------------------------------------------------
  if (roomState.phase === 'waiting' || roomState.phase === 'countdown') {
    const myReady = myPlayer?.ready ?? false;
    const readyCount = roomState.players.filter((p) => p.ready).length;

    return (
      <div className="view-grid view-grid-mp-lobby">
        <div className="primary-column">
          {reconnecting ? (
            <div className="banner banner-warning" data-testid="mp-reconnecting-banner" role="alert">
              Reconnecting to room ({DEFAULT_RECONNECTION_GRACE_SECONDS}s grace window)…
            </div>
          ) : null}

          {roomState.phase === 'countdown' ? (
            <div
              className="banner banner-campaign mp-countdown-banner"
              data-testid="mp-countdown-banner"
              role="status"
            >
              <strong>Match #{roomState.matchNumber} starting in {countdownSeconds}s!</strong>
              <span>Get ready — board unlocks automatically.</span>
            </div>
          ) : null}

          {noticeBanner ? (
            <div className="banner banner-info" role="status">
              {noticeBanner}
            </div>
          ) : null}

          {roomError ? (
            <div className="banner banner-error" role="alert">
              {roomError}
            </div>
          ) : null}

          <section className="panel" aria-label="Room lobby">
            <div className="panel-header">
              <div>
                <h2>
                  Room{' '}
                  <code className="mp-room-code" data-testid="mp-room-id">
                    {roomState.roomId}
                  </code>
                </h2>
                <p className="muted-copy">
                  Match #{roomState.matchNumber} · {formatModeLabel(roomState.mode)} ·{' '}
                  {roomState.isPrivate ? 'Private' : 'Public'} · Max {roomState.maxPlayers} players
                  · {roomState.maxUndoCount} undos
                </p>
              </div>

              <div className="mp-lobby-header-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => void handleCopyRoomId()}
                >
                  {copiedRoomId ? 'Copied!' : 'Copy ID'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  data-testid="mp-leave-room-btn"
                  onClick={() => void handleLeaveRoom()}
                >
                  Leave Room
                </button>
              </div>
            </div>

            <div className="mp-level-card">
              <div className="mp-level-card-info">
                <span className="field-label">Selected Verified Level</span>
                <strong>
                  {roomState.levelTitle || activeLevel?.title || roomState.levelVersionId || 'Syncing…'}
                </strong>
                <span className="muted-copy mono">
                  Time limit: {formatClockMs(roomState.timeLimitMs)}
                </span>
              </div>

              {isHost && roomState.phase === 'waiting' ? (
                <div className="mp-host-level-controls">
                  <select
                    className="select-input"
                    data-testid="mp-host-level-select"
                    aria-label="Select verified level for room"
                    value={roomState.levelVersionId}
                    onChange={(e) => handleHostSelectLevel(e.target.value)}
                  >
                    {verifiedLevels.length === 0 ? (
                      <option value={roomState.levelVersionId}>
                        {roomState.levelTitle || roomState.levelVersionId}
                      </option>
                    ) : (
                      verifiedLevels.map((lvl) => (
                        <option key={lvl.levelVersionId} value={lvl.levelVersionId}>
                          {lvl.title}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    data-testid="mp-host-random-level-btn"
                    onClick={handleHostRandomLevel}
                  >
                    🎲 Random Verified
                  </button>
                </div>
              ) : (
                <span className="pill pill-muted">
                  {roomState.phase === 'countdown' ? 'Level locked' : 'Host selects level'}
                </span>
              )}
            </div>

            <div className="mp-ready-bar">
              <button
                type="button"
                className={`btn mp-ready-btn ${myReady ? 'btn-success' : 'btn-primary'}`}
                data-testid="mp-ready-btn"
                aria-pressed={myReady}
                disabled={
                  reconnecting ||
                  (roomState.phase !== 'waiting' && roomState.phase !== 'countdown')
                }
                onClick={handleToggleReady}
              >
                {myReady
                  ? roomState.phase === 'countdown'
                    ? '✓ Ready (Cancel Countdown)'
                    : '✓ Ready (Click to Unready)'
                  : '○ Tap to Ready Up'}
              </button>
              <span className="muted-copy mono">
                {readyCount}/{roomState.players.length} ready · needs ≥{MIN_MULTIPLAYER_PLAYERS}{' '}
                players
              </span>
            </div>
          </section>
        </div>

        <aside className="side-column">
          <section className="panel" aria-label="Room players roster">
            <div className="panel-header">
              <h3>
                Players ({roomState.players.length}/{roomState.maxPlayers})
              </h3>
            </div>

            <ul className="mp-roster-list" data-testid="mp-lobby-players">
              {roomState.players.map((player) => {
                const isPlayerHost = roomState.hostUserId === player.userId;
                const isMe = player.sessionId === connectedSessionId;
                return (
                  <li key={player.sessionId} className="mp-roster-item">
                    <div className="mp-roster-name">
                      <strong>
                        {player.username}
                        {isMe ? ' (You)' : ''}
                      </strong>
                      {isPlayerHost ? <span className="pill pill-accent">HOST</span> : null}
                    </div>
                    <span
                      className={`pill ${
                        !player.connected
                          ? 'pill-danger'
                          : player.ready
                            ? 'pill-emerald'
                            : 'pill-muted'
                      }`}
                    >
                      {!player.connected ? 'Offline' : player.ready ? 'Ready' : 'Waiting'}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. FINISHED / ABORTED RESULTS & REMATCH VIEW
  // ---------------------------------------------------------------------------
  if (roomState.phase === 'finished' || roomState.phase === 'aborted') {
    const isNullMatch =
      matchFinished?.isNullMatch === true || matchFinished?.reason === 'null_match';
    const isAborted =
      roomState.phase === 'aborted' || matchFinished?.reason === 'aborted';

    return (
      <div className="mp-results-wrap">
        <section className="panel mp-results-panel" data-testid="mp-results-panel">
          {reconnecting ? (
            <div className="banner banner-warning" data-testid="mp-reconnecting-banner" role="alert">
              Reconnecting to room ({DEFAULT_RECONNECTION_GRACE_SECONDS}s grace window)…
            </div>
          ) : null}
          <div className="panel-header">
            <div>
              <h2>
                Match #{matchFinished?.matchNumber ?? roomState.matchNumber} Results
              </h2>
              <p className="muted-copy">
                Room <code className="mono">{roomState.roomId}</code> ·{' '}
                {formatModeLabel(matchFinished?.mode ?? roomState.mode)} ·{' '}
                {roomState.levelTitle || activeLevel?.title}
              </p>
            </div>
            <span className={`pill ${isAborted ? 'pill-danger' : 'pill-accent'}`}>
              {isNullMatch ? 'NULL MATCH' : isAborted ? 'ABORTED' : 'FINISHED'}
            </span>
          </div>

          {isNullMatch ? (
            <div
              className="banner banner-warning mp-null-match-banner"
              data-testid="mp-null-match-banner"
              role="status"
            >
              <strong>Match Null — No player solved in time</strong>
              <span>GR-11: No ranking points awarded when all players time out unsolved.</span>
            </div>
          ) : null}

          {isAborted && !isNullMatch ? (
            <div className="banner banner-error" role="status">
              Match aborted because fewer than {MIN_MULTIPLAYER_PLAYERS} active players remained.
            </div>
          ) : null}

          {roomError ? (
            <div className="banner banner-error" role="alert">
              {roomError}
            </div>
          ) : null}

          <div className="hub-leaderboard-table-wrap">
            <table className="hub-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Outcome</th>
                  <th>Moves</th>
                  <th>Undos</th>
                  <th>Progress</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {standingsToRender.map((entry) => (
                  <tr key={entry.userId}>
                    <td className="mono">{entry.rank !== null ? `#${entry.rank}` : '—'}</td>
                    <td>
                      <strong>{entry.username}</strong>
                      {myPlayer?.userId === entry.userId ? ' (You)' : ''}
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          entry.outcome === 'win'
                            ? 'pill-emerald'
                            : entry.outcome === 'tie'
                              ? 'pill-accent'
                              : 'pill-muted'
                        }`}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="mono">{entry.moveCount}</td>
                    <td className="mono">{entry.undoCount}</td>
                    <td className="mono">{Math.floor(entry.progressBps / 100)}%</td>
                    <td className="mono">{formatDurationMs(entry.durationMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mp-results-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="mp-rematch-btn"
              disabled={!isHost || roomState.phase !== 'finished' || reconnecting}
              title={
                !isHost
                  ? 'Only the room host can initiate a rematch'
                  : roomState.phase !== 'finished'
                    ? 'Rematch unavailable for aborted matches'
                    : 'Start a rematch in the same room'
              }
              onClick={handleRematch}
            >
              ↺ Rematch
            </button>
            <button
              type="button"
              className="btn btn-outline"
              data-testid="mp-leave-room-btn"
              onClick={() => void handleLeaveRoom()}
            >
              Leave Room
            </button>
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 4. ACTIVE LIVE MATCH VIEW (`phase === 'playing'`)
  // ---------------------------------------------------------------------------
  const mySolved = Boolean(myPlayer?.solved);
  const undoDisabled =
    reconnecting ||
    mySolved ||
    authoritativeUndos >= roomState.maxUndoCount ||
    !engineState ||
    engineState.undoHead === null;

  return (
    <div className={isMobile ? 'mobile-play-shell mp-match-mobile' : 'mp-match-desktop'}>
      <div className="mp-match-topbar">
        <div className="mp-match-title-block">
          <strong className="mp-match-level-title">
            {roomState.levelTitle || activeLevel?.title || 'Live Match'}
          </strong>
          <span className="pill pill-subtle mono">#{roomState.matchNumber}</span>
        </div>

        <div className="mp-match-metrics">
          <span className="mobile-stat-pill" title="Authoritative move count">
            M <strong data-testid="mp-move-count">{authoritativeMoves}</strong>
          </span>
          <span className="mobile-stat-pill" title="Remaining match time">
            ⏱ <strong data-testid="mp-timer">{timerText}</strong>
          </span>
          <span className="mobile-stat-pill" title="Undos used / budget">
            ↶{' '}
            <strong>
              {authoritativeUndos}/{roomState.maxUndoCount}
            </strong>
          </span>
          <span className="mobile-stat-pill" title="Goal completion">
            <strong>{Math.floor(authoritativeProgressBps / 100)}%</strong>
          </span>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            data-testid="mp-leave-room-btn"
            onClick={() => void handleLeaveRoom()}
          >
            Leave
          </button>
        </div>
      </div>

      {reconnecting ? (
        <div
          className="banner banner-warning banner-compact"
          data-testid="mp-reconnecting-banner"
          role="alert"
        >
          Reconnecting to authoritative room ({DEFAULT_RECONNECTION_GRACE_SECONDS}s grace)… Inputs
          paused.
        </div>
      ) : null}

      {mySolved ? (
        <div className="banner banner-campaign banner-compact" role="status">
          ✓ Solved in {authoritativeMoves} moves! Waiting for match completion…
        </div>
      ) : null}

      {noticeBanner && !reconnecting ? (
        <div className="banner banner-info banner-compact" role="status">
          {noticeBanner}
        </div>
      ) : null}

      {hashMismatch ? (
        <div className="banner banner-warning banner-compact" role="alert">
          Visual state hash differs from server; awaiting next sync.
        </div>
      ) : null}

      {roomError ? (
        <div className="banner banner-error banner-compact" role="alert">
          {roomError}
        </div>
      ) : null}

      <MultiplayerLiveStrip
        opponents={opponents}
        compiledLevel={engineState?.compiled ?? null}
        level={activeLevel}
      />

      <div className={isMobile ? 'mobile-board-slot' : 'mp-match-board-area'}>
        {engineState ? (
          <GameBoard
            state={engineState}
            events={lastEvents}
            {...(activeLevel ? { level: activeLevel } : {})}
            readOnly={reconnecting || mySolved}
            onAction={handleGameAction}
            compactMobile={isMobile}
            peekOut={peekOut}
            onPeekOutChange={setPeekOut}
          />
        ) : (
          <div className="panel mp-sync-placeholder" role="status">
            Syncing authoritative level state from server…
          </div>
        )}
      </div>

      <TouchControls
        onAction={handleGameAction}
        isReady={myPlayer?.ready ?? true}
        onToggleReady={() => undefined}
        moveDisabled={reconnecting || mySolved || !engineState}
        undoDisabled={undoDisabled}
        resetDisabled={reconnecting || mySolved || !engineState}
        compactMobile={isMobile}
        canPeekOut={canPeekOut}
        peekOut={peekOut}
        onTogglePeekOut={() => setPeekOut((prev) => !prev)}
      />
    </div>
  );
}
