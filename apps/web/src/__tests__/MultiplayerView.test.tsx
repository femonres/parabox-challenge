import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, extractMiniBoardView, step } from '@parabox/game-engine';
import { App } from '../App';
import { MultiplayerView } from '../components/MultiplayerView';
import { CURATED_LEVELS } from '../data/catalog';
import {
  CloseCode,
  ParaboxMultiplayerClient,
  type ColyseusRoomLike,
  type ColyseusSdkLike,
  type SignalLike,
} from '../multiplayer/colyseusClient';

const LEVEL_VER_1 = '11111111-1111-4111-8111-111111111111';
const LEVEL_VER_2 = '22222222-2222-4222-8222-222222222222';
const LEVEL_ID_1 = '33333333-3333-4333-8333-333333333333';
const LEVEL_ID_2 = '44444444-4444-4444-8444-444444444444';
const HOST_USER_ID = '55555555-5555-4555-8555-555555555555';
const RIVAL_USER_ID = '66666666-6666-4666-8666-666666666666';

function createSignal<TCallback extends (...args: never[]) => void>(): SignalLike<TCallback> & {
  emit: (...args: Parameters<TCallback>) => void;
} {
  const listeners = new Set<TCallback>();
  const register = ((cb: TCallback) => {
    listeners.add(cb);
    return undefined;
  }) as SignalLike<TCallback> & {
    emit: (...args: Parameters<TCallback>) => void;
  };
  register.remove = (cb: TCallback) => {
    listeners.delete(cb);
  };
  register.emit = (...args: Parameters<TCallback>) => {
    for (const cb of Array.from(listeners)) {
      cb(...args);
    }
  };
  return register;
}

interface TestRoomHarness {
  readonly room: ColyseusRoomLike;
  readonly sent: Array<{ readonly type: string; readonly payload: unknown }>;
  emitState: (state: unknown) => void;
  emitMessage: (type: string, payload: unknown) => void;
  emitDrop: (code: number, reason?: string) => void;
  emitReconnect: () => void;
  emitLeave: (code: number, reason?: string) => void;
}

function createTestRoomHarness(roomId: string, sessionId: string): TestRoomHarness {
  const onStateChange = createSignal<(state: unknown) => void>();
  const onDrop = createSignal<(code: number, reason?: string) => void>();
  const onReconnect = createSignal<() => void>();
  const onLeave = createSignal<(code: number, reason?: string) => void>();
  const onError = createSignal<(code: number, message?: string) => void>();
  const messageHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const sent: Array<{ readonly type: string; readonly payload: unknown }> = [];

  const room: ColyseusRoomLike = {
    roomId,
    sessionId,
    state: undefined,
    onStateChange,
    onDrop,
    onReconnect,
    onLeave,
    onError,
    onMessage: (type, cb) => {
      let bucket = messageHandlers.get(type);
      if (!bucket) {
        bucket = new Set();
        messageHandlers.set(type, bucket);
      }
      bucket.add(cb);
      return () => {
        bucket?.delete(cb);
      };
    },
    send: (type, payload) => {
      sent.push({ type, payload });
    },
    leave: vi.fn(async () => CloseCode.CONSENTED),
  };

  return {
    room,
    sent,
    emitState: (nextState) => {
      (room as { state?: unknown }).state = nextState;
      onStateChange.emit(nextState);
    },
    emitMessage: (type, payload) => {
      const bucket = messageHandlers.get(type);
      if (!bucket) return;
      for (const cb of Array.from(bucket)) {
        cb(payload);
      }
    },
    emitDrop: (code, reason) => onDrop.emit(code, reason),
    emitReconnect: () => onReconnect.emit(),
    emitLeave: (code, reason) => onLeave.emit(code, reason),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('MultiplayerView & Live Tab Integration (Phase 5B-Web)', () => {
  it('navigates to Live tab without auto-fetching and shares JWT token with Hub tab', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<App />);

    fireEvent.click(screen.getByTestId('nav-hub'));
    fireEvent.change(screen.getByTestId('hub-jwt-input'), {
      target: { value: 'shared-jwt-secret-token' },
    });

    fireEvent.click(screen.getByTestId('nav-multiplayer'));
    const mpTokenInput = screen.getByTestId('mp-token-input') as HTMLInputElement;
    expect(mpTokenInput.value).toBe('shared-jwt-secret-token');
    expect(screen.getByTestId('mp-server-url-input')).toBeTruthy();
    expect(screen.getByTestId('mp-create-room-form')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('completes full lifecycle: discovery -> create room -> host level select & ready -> live match + MP-02 SVG patch -> reconnect -> null match GR-11 -> rematch MP-06', async () => {
    const level = CURATED_LEVELS[0]!.level;
    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const harness = createTestRoomHarness('room-lan-42', 'sess-host');
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return jsonResponse({
          status: 'ok',
          service: 'parabox-multiplayer',
          version: '0.1.0',
          engineRulesVersion: '3.0.0',
        });
      }
      if (url.endsWith('/levels')) {
        return jsonResponse({
          items: [
            {
              levelVersionId: LEVEL_VER_1,
              levelId: LEVEL_ID_1,
              title: level.title,
              defaultTimeLimitMs: 120_000,
            },
            {
              levelVersionId: LEVEL_VER_2,
              levelId: LEVEL_ID_2,
              title: 'Multi-Gate Swallow',
              defaultTimeLimitMs: 150_000,
            },
          ],
        });
      }
      if (url.endsWith('/rooms')) {
        return jsonResponse({
          items: [
            {
              roomId: 'room-open-99',
              levelVersionId: LEVEL_VER_1,
              mode: 'first_to_solve',
              phase: 'waiting',
              playerCount: 1,
              maxPlayers: 4,
              isPrivate: false,
            },
          ],
        });
      }
      return jsonResponse({ error: { message: 'Not Found' } }, 404);
    });

    const mockSdk: ColyseusSdkLike = {
      auth: { token: undefined },
      create: vi.fn(async () => harness.room),
      joinById: vi.fn(async () => harness.room),
    };

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'eyJ.host.jwt',
      fetchImpl: mockFetch,
      sdkFactory: () => mockSdk,
    });

    render(
      <MultiplayerView
        serverUrl="ws://127.0.0.1:2567"
        token="eyJ.host.jwt"
        onServerUrlChange={vi.fn()}
        onTokenChange={vi.fn()}
        client={client}
      />,
    );

    // 1. Discovery check
    fireEvent.click(screen.getByTestId('mp-health-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('mp-health-status').textContent).toContain('Online');
      expect(screen.getByTestId('mp-public-rooms-list').textContent).toContain('room-open-99');
    });

    // 2. Create room
    fireEvent.click(screen.getByTestId('mp-create-room-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('mp-room-id').textContent).toBe('room-lan-42');
    });

    // 3. Emit lobby state & room_sync with host + rival
    const initialMiniBoard = extractMiniBoardView(init.state);
    act(() => {
      harness.emitState({
        roomId: 'room-lan-42',
        phase: 'waiting',
        mode: 'competitive_moves',
        maxPlayers: 4,
        maxUndoCount: 10,
        timeLimitMs: 120_000,
        allowProgressTiebreak: false,
        isPrivate: false,
        levelVersionId: LEVEL_VER_1,
        levelTitle: level.title,
        hostUserId: HOST_USER_ID,
        matchNumber: 1,
        startedAtMs: 0,
        countdownEndsAtMs: 0,
        endsAtMs: 0,
        players: {
          'sess-host': {
            sessionId: 'sess-host',
            userId: HOST_USER_ID,
            username: 'alice_host',
            connected: true,
            ready: false,
            moveCount: 0,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            finishedAtMs: 0,
            durationMs: 0,
          },
          'sess-rival': {
            sessionId: 'sess-rival',
            userId: RIVAL_USER_ID,
            username: 'bob_rival',
            connected: true,
            ready: true,
            moveCount: 0,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            finishedAtMs: 0,
            durationMs: 0,
          },
        },
      });
      harness.emitMessage('room_sync', {
        type: 'room_sync',
        roomId: 'room-lan-42',
        matchNumber: 1,
        levelVersionId: LEVEL_VER_1,
        levelTitle: level.title,
        level,
        appliedInputs: [],
        stateHash: init.state.stateHash,
        moveCount: 0,
        undoCount: 0,
        progressBps: 0,
        opponentMiniBoards: {
          [RIVAL_USER_ID]: initialMiniBoard,
        },
      });
    });

    expect(screen.getByTestId('mp-lobby-players').textContent).toContain('alice_host');
    expect(screen.getByTestId('mp-lobby-players').textContent).toContain('HOST');
    expect(screen.getByTestId('mp-lobby-players').textContent).toContain('bob_rival');

    // Host level selection & Random Verified (MP-07)
    fireEvent.change(screen.getByTestId('mp-host-level-select'), {
      target: { value: LEVEL_VER_2 },
    });
    fireEvent.click(screen.getByTestId('mp-host-random-level-btn'));
    fireEvent.click(screen.getByTestId('mp-ready-btn'));

    expect(harness.sent).toContainEqual({
      type: 'select_level',
      payload: { type: 'select_level', levelVersionId: LEVEL_VER_2 },
    });
    expect(harness.sent).toContainEqual({
      type: 'select_level',
      payload: { type: 'select_level', random: true },
    });
    expect(harness.sent).toContainEqual({
      type: 'ready',
      payload: { type: 'ready', ready: true },
    });

    // 4. Countdown phase
    act(() => {
      harness.emitState({
        ...(harness.room.state as Record<string, unknown>),
        phase: 'countdown',
        countdownEndsAtMs: Date.now() + 3000,
      });
    });
    expect(screen.getByTestId('mp-countdown-banner')).toBeTruthy();

    // 5. Active match (`playing`) + authoritative input & live MP-02 SVG mini-board update
    const now = Date.now();
    act(() => {
      harness.emitState({
        ...(harness.room.state as Record<string, unknown>),
        phase: 'playing',
        startedAtMs: now,
        endsAtMs: now + 120_000,
      });
      harness.emitMessage('match_start', {
        type: 'match_start',
        roomId: 'room-lan-42',
        levelVersionId: LEVEL_VER_1,
        startedAtMs: now,
        endsAtMs: now + 120_000,
        matchNumber: 1,
        levelTitle: level.title,
        level,
        config: {
          mode: 'competitive_moves',
          maxPlayers: 4,
          maxUndoCount: 10,
          timeLimitMs: 120_000,
          allowProgressTiebreak: false,
        },
      });
      harness.emitMessage('opponent_miniboard_patch', {
        type: 'opponent_miniboard_patch',
        userId: RIVAL_USER_ID,
        update: initialMiniBoard,
      });
    });

    expect(screen.getByTestId('game-board-stage')).toBeTruthy();
    expect(screen.getByTestId('mp-timer').textContent).toMatch(/^\d{2}:\d{2}$/);
    expect(screen.getByTestId('mp-move-count').textContent).toBe('0');

    // Verify rival SVG mini-board exists & updates live on incremental MiniBoardPatch
    const initialSvg = screen.getByTestId('mp-miniboard-svg-sess-rival');
    const playerIdx = init.state.compiled.entityIndexById.get(init.state.compiled.playerEntityId)!;
    const beforeEntityEl = initialSvg.querySelector(`[data-entity-index="${playerIdx}"]`);
    expect(beforeEntityEl).toBeTruthy();
    const initialX = beforeEntityEl!.getAttribute('data-x');

    // Rival steps RIGHT on server -> incremental MiniBoardPatch
    const rivalNext = step(init.state, { type: 'move', direction: 'RIGHT' }).nextState;
    const rivalPlayerPos = rivalNext.entities.get(rivalNext.compiled.playerEntityId)!.position;

    act(() => {
      harness.emitMessage('opponent_miniboard_patch', {
        type: 'opponent_miniboard_patch',
        userId: RIVAL_USER_ID,
        update: {
          v: 1,
          activeSpaceIndex: initialMiniBoard.activeSpaceIndex,
          updated: [[playerIdx, rivalPlayerPos.x, rivalPlayerPos.y]],
          removedEntityIndices: [],
          satisfiedRequired: rivalNext.goalProgress.satisfiedRequired,
          progressBps: rivalNext.goalProgress.progressBps,
          moveCount: 1,
          undoCount: 0,
          status: 'playing',
        },
      });
    });

    const updatedEntityEl = screen
      .getByTestId('mp-miniboard-svg-sess-rival')
      .querySelector(`[data-entity-index="${playerIdx}"]`);
    expect(updatedEntityEl?.getAttribute('data-x')).toBe(String(rivalPlayerPos.x));
    expect(updatedEntityEl?.getAttribute('data-x')).not.toBe(initialX);

    // Local player clicks Touch RIGHT -> waits for server action_applied to update authoritative board
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(harness.sent).toContainEqual({
      type: 'move',
      payload: { type: 'move', seq: 1, direction: 'RIGHT' },
    });
    expect(screen.getByTestId('mp-move-count').textContent).toBe('0');

    const localStep = step(init.state, { type: 'move', direction: 'RIGHT' });
    act(() => {
      harness.emitMessage('action_applied', {
        type: 'action_applied',
        seq: 1,
        events: [...localStep.events],
        stateHash: localStep.stateHash,
        moveCount: localStep.nextState.moveCount,
        undoCount: localStep.nextState.undoCount,
        progressBps: localStep.nextState.goalProgress.progressBps,
      });
    });
    expect(screen.getByTestId('mp-move-count').textContent).toBe('1');
    expect(screen.getByTestId('game-board-stage').getAttribute('data-move-count')).toBe('1');

    // 6. Reconnection banner (MP-04)
    act(() => {
      harness.emitDrop(1006, 'wifi_hiccup');
    });
    expect(screen.getByTestId('mp-reconnecting-banner')).toBeTruthy();

    act(() => {
      harness.emitReconnect();
    });
    expect(screen.queryByTestId('mp-reconnecting-banner')).toBeNull();

    // 7. Match finished as NULL MATCH (GR-11) + Host Rematch (MP-06)
    act(() => {
      harness.emitState({
        ...(harness.room.state as Record<string, unknown>),
        phase: 'finished',
      });
      harness.emitMessage('match_finished', {
        type: 'match_finished',
        roomId: 'room-lan-42',
        mode: 'competitive_moves',
        finishedAtMs: now + 120_000,
        matchNumber: 1,
        isNullMatch: true,
        reason: 'null_match',
        standings: [
          {
            userId: HOST_USER_ID,
            username: 'alice_host',
            rank: null,
            outcome: 'aborted',
            moveCount: 1,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            durationMs: null,
          },
          {
            userId: RIVAL_USER_ID,
            username: 'bob_rival',
            rank: null,
            outcome: 'aborted',
            moveCount: 1,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            durationMs: null,
          },
        ],
      });
    });

    expect(screen.getByTestId('mp-results-panel')).toBeTruthy();
    expect(screen.getByTestId('mp-null-match-banner').textContent).toContain(
      'Match Null — No player solved in time',
    );

    // Host clicks Rematch
    fireEvent.click(screen.getByTestId('mp-rematch-btn'));
    expect(harness.sent).toContainEqual({
      type: 'rematch',
      payload: { type: 'rematch' },
    });

    // Server resets room back to waiting for Match #2
    act(() => {
      harness.emitMessage('rematch_reset', {
        type: 'rematch_reset',
        roomId: 'room-lan-42',
        matchNumber: 2,
        levelVersionId: LEVEL_VER_1,
        levelTitle: level.title,
      });
      harness.emitState({
        ...(harness.room.state as Record<string, unknown>),
        phase: 'waiting',
        matchNumber: 2,
      });
    });

    expect(screen.queryByTestId('mp-results-panel')).toBeNull();
    expect(screen.getByTestId('mp-ready-btn')).toBeTruthy();
    expect(screen.getByTestId('mp-room-id').textContent).toBe('room-lan-42');
  });

  it('joins an existing room by Room ID from the discovery panel', async () => {
    const harness = createTestRoomHarness('room-join-77', 'sess-guest');
    const joinSpy = vi.fn(async () => harness.room);
    const mockSdk: ColyseusSdkLike = {
      auth: { token: undefined },
      create: vi.fn(async () => harness.room),
      joinById: joinSpy,
    };

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'eyJ.guest.jwt',
      sdkFactory: () => mockSdk,
    });

    render(
      <MultiplayerView
        serverUrl="ws://127.0.0.1:2567"
        token="eyJ.guest.jwt"
        onServerUrlChange={vi.fn()}
        onTokenChange={vi.fn()}
        client={client}
      />,
    );

    fireEvent.change(screen.getByTestId('mp-join-room-id-input'), {
      target: { value: 'room-join-77' },
    });
    fireEvent.click(screen.getByTestId('mp-join-room-btn'));

    await waitFor(() => {
      expect(joinSpy).toHaveBeenCalledWith('room-join-77', { token: 'eyJ.guest.jwt' });
      expect(screen.getByTestId('mp-room-id').textContent).toBe('room-join-77');
    });
  });

  it('allows toggling Ready during countdown to cancel and pre-populates baseline opponent SVG mini-boards on match_start before first incremental patch', async () => {
    const level = CURATED_LEVELS[0]!.level;
    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const harness = createTestRoomHarness('room-baseline-88', 'sess-host');
    const mockSdk: ColyseusSdkLike = {
      auth: { token: undefined },
      create: vi.fn(async () => harness.room),
      joinById: vi.fn(async () => harness.room),
    };

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'eyJ.host.jwt',
      sdkFactory: () => mockSdk,
    });

    render(
      <MultiplayerView
        serverUrl="ws://127.0.0.1:2567"
        token="eyJ.host.jwt"
        onServerUrlChange={vi.fn()}
        onTokenChange={vi.fn()}
        client={client}
      />,
    );

    fireEvent.click(screen.getByTestId('mp-create-room-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('mp-room-id').textContent).toBe('room-baseline-88');
    });

    const now = Date.now();
    act(() => {
      harness.emitState({
        roomId: 'room-baseline-88',
        phase: 'countdown',
        mode: 'first_to_solve',
        maxPlayers: 4,
        maxUndoCount: 10,
        timeLimitMs: 120_000,
        allowProgressTiebreak: false,
        isPrivate: false,
        levelVersionId: LEVEL_VER_1,
        levelTitle: level.title,
        hostUserId: HOST_USER_ID,
        matchNumber: 1,
        startedAtMs: 0,
        countdownEndsAtMs: now + 3_000,
        endsAtMs: 0,
        players: {
          'sess-host': {
            sessionId: 'sess-host',
            userId: HOST_USER_ID,
            username: 'alice_host',
            connected: true,
            ready: true,
            moveCount: 0,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            finishedAtMs: 0,
            durationMs: 0,
          },
          'sess-rival': {
            sessionId: 'sess-rival',
            userId: RIVAL_USER_ID,
            username: 'bob_rival',
            connected: true,
            ready: true,
            moveCount: 0,
            undoCount: 0,
            progressBps: 0,
            solved: false,
            finishedAtMs: 0,
            durationMs: 0,
          },
        },
      });
    });

    // Ready button must stay enabled during countdown so a player can cancel
    const readyBtn = screen.getByTestId('mp-ready-btn') as HTMLButtonElement;
    expect(readyBtn.disabled).toBe(false);
    expect(readyBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(readyBtn);
    expect(harness.sent).toContainEqual({
      type: 'ready',
      payload: { type: 'ready', ready: false },
    });

    // Start match WITHOUT emitting any full opponent_miniboard_patch first
    act(() => {
      harness.emitState({
        ...(harness.room.state as Record<string, unknown>),
        phase: 'playing',
        startedAtMs: now,
        endsAtMs: now + 120_000,
      });
      harness.emitMessage('match_start', {
        type: 'match_start',
        roomId: 'room-baseline-88',
        levelVersionId: LEVEL_VER_1,
        startedAtMs: now,
        endsAtMs: now + 120_000,
        matchNumber: 1,
        levelTitle: level.title,
        level,
        config: {
          mode: 'first_to_solve',
          maxPlayers: 4,
          maxUndoCount: 10,
          timeLimitMs: 120_000,
          allowProgressTiebreak: false,
        },
      });
    });

    // Baseline SVG mini-board is immediately rendered at t=0 with all entities in active space
    const expectedBaseline = extractMiniBoardView(init.state);
    const svgAtStart = screen.getByTestId('mp-miniboard-svg-sess-rival');
    expect(svgAtStart.getAttribute('data-entity-count')).toBe(
      String(expectedBaseline.entities.length),
    );
    expect(expectedBaseline.entities.length).toBeGreaterThanOrEqual(2);

    // Send an incremental MiniBoardPatch that only updates the player position
    const playerIdx = init.state.compiled.entityIndexById.get(init.state.compiled.playerEntityId)!;
    const rivalMoved = step(init.state, { type: 'move', direction: 'RIGHT' }).nextState;
    const rivalPos = rivalMoved.entities.get(rivalMoved.compiled.playerEntityId)!.position;

    act(() => {
      harness.emitMessage('opponent_miniboard_patch', {
        type: 'opponent_miniboard_patch',
        userId: RIVAL_USER_ID,
        update: {
          v: 1,
          activeSpaceIndex: expectedBaseline.activeSpaceIndex,
          updated: [[playerIdx, rivalPos.x, rivalPos.y]],
          removedEntityIndices: [],
          satisfiedRequired: rivalMoved.goalProgress.satisfiedRequired,
          progressBps: rivalMoved.goalProgress.progressBps,
          moveCount: 1,
          undoCount: 0,
          status: 'playing',
        },
      });
    });

    // Unmoved entities from baseline are preserved while player moved to rivalPos
    const svgAfterPatch = screen.getByTestId('mp-miniboard-svg-sess-rival');
    expect(svgAfterPatch.getAttribute('data-entity-count')).toBe(
      String(expectedBaseline.entities.length),
    );
    const playerDot = svgAfterPatch.querySelector(`[data-entity-index="${playerIdx}"]`);
    expect(playerDot?.getAttribute('data-x')).toBe(String(rivalPos.x));
    expect(playerDot?.getAttribute('data-y')).toBe(String(rivalPos.y));
  });
});
