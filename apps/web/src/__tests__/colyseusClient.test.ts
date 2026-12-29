import { describe, expect, it, vi } from 'vitest';
import {
  MULTIPLAYER_ROOM_NAME,
  type MiniBoardPatch,
  type MiniBoardView,
} from '@parabox/shared';
import { createInitialState, step } from '@parabox/game-engine';
import { getDefaultApiBaseUrl } from '../api/paraboxApiClient';
import { CURATED_LEVELS } from '../data/catalog';
import {
  CloseCode,
  getDefaultMultiplayerUrl,
  normalizeRoomState,
  ParaboxMultiplayerClient,
  ParaboxMultiplayerError,
  toHttpDiscoveryUrl,
  type ColyseusRoomLike,
  type ColyseusSdkLike,
  type SignalLike,
} from '../multiplayer/colyseusClient';
import {
  applyMiniBoardUpdate,
  reconstructAuthoritativeState,
} from '../multiplayer/miniBoardPatch';

const LEVEL_VER_1 = '11111111-1111-4111-8111-111111111111';
const LEVEL_ID_1 = '22222222-2222-4222-8222-222222222222';
const USER_1 = '33333333-3333-4333-8333-333333333333';
const USER_2 = '44444444-4444-4444-8444-444444444444';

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

export interface MockColyseusRoom extends ColyseusRoomLike {
  emitState: (nextState: unknown) => void;
  emitMessage: (type: string, payload: unknown) => void;
  emitDrop: (code: number, reason?: string) => void;
  emitReconnect: () => void;
  emitLeave: (code: number, reason?: string) => void;
  emitError: (code: number, message?: string) => void;
  sentMessages: Array<{ readonly type: string; readonly payload: unknown }>;
  leaveMock: ReturnType<typeof vi.fn>;
}

function createMockRoom(roomId = 'room-abc', sessionId = 'sess-1'): MockColyseusRoom {
  const onStateChange = createSignal<(state: unknown) => void>();
  const onDrop = createSignal<(code: number, reason?: string) => void>();
  const onReconnect = createSignal<() => void>();
  const onLeave = createSignal<(code: number, reason?: string) => void>();
  const onError = createSignal<(code: number, message?: string) => void>();
  const messageHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const sentMessages: Array<{ readonly type: string; readonly payload: unknown }> = [];
  const leaveMock = vi.fn(async () => CloseCode.CONSENTED);

  const room: MockColyseusRoom = {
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
      sentMessages.push({ type, payload });
    },
    leave: leaveMock,
    sentMessages,
    leaveMock,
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
    emitError: (code, message) => onError.emit(code, message),
  };

  return room;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

describe('LAN auto-detection & HTTP discovery URL mapping', () => {
  it('derives LAN URLs for non-loopback hostnames and falls back to 127.0.0.1 locally', () => {
    expect(getDefaultMultiplayerUrl({ protocol: 'http:', hostname: 'localhost' })).toBe(
      'ws://127.0.0.1:2567',
    );
    expect(getDefaultMultiplayerUrl({ protocol: 'http:', hostname: '127.0.0.1' })).toBe(
      'ws://127.0.0.1:2567',
    );
    expect(getDefaultMultiplayerUrl({ protocol: 'http:', hostname: '192.168.1.42' })).toBe(
      'ws://192.168.1.42:2567',
    );
    expect(getDefaultMultiplayerUrl({ protocol: 'https:', hostname: 'play.parabox.local' })).toBe(
      'wss://play.parabox.local:2567',
    );

    expect(getDefaultApiBaseUrl({ protocol: 'http:', hostname: 'localhost' })).toBe(
      'http://127.0.0.1:3001/api/v1',
    );
    expect(getDefaultApiBaseUrl({ protocol: 'http:', hostname: '192.168.1.42' })).toBe(
      'http://192.168.1.42:3001/api/v1',
    );
    expect(getDefaultApiBaseUrl({ protocol: 'https:', hostname: 'parabox.lan' })).toBe(
      'https://parabox.lan:3001/api/v1',
    );

    expect(toHttpDiscoveryUrl('ws://192.168.1.42:2567/')).toBe('http://192.168.1.42:2567');
    expect(toHttpDiscoveryUrl('wss://live.parabox.dev/')).toBe('https://live.parabox.dev');
  });
});

describe('applyMiniBoardUpdate (MP-02) & reconstructAuthoritativeState', () => {
  it('applies full MiniBoardView and incremental MiniBoardPatch including updates and removals', () => {
    const initialFull: MiniBoardView = {
      v: 1,
      activeSpaceIndex: 0,
      playerDepth: 0,
      parentContainerIndex: null,
      entities: [
        [2, 3, 2],
        [0, 1, 1],
        [1, 2, 1],
      ],
      satisfiedRequired: 0,
      totalRequired: 2,
      progressBps: 0,
      moveCount: 0,
      undoCount: 0,
      status: 'playing',
    };

    const normalized = applyMiniBoardUpdate(undefined, initialFull);
    expect(normalized.entities).toEqual([
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 2],
    ]);

    const patch: MiniBoardPatch = {
      v: 1,
      activeSpaceIndex: 0,
      updated: [
        [0, 2, 1],
        [3, 4, 2],
      ],
      removedEntityIndices: [1],
      satisfiedRequired: 1,
      progressBps: 5000,
      moveCount: 4,
      undoCount: 1,
      status: 'playing',
    };

    const patched = applyMiniBoardUpdate(normalized, patch);
    expect(patched.activeSpaceIndex).toBe(0);
    expect(patched.totalRequired).toBe(2);
    expect(patched.satisfiedRequired).toBe(1);
    expect(patched.progressBps).toBe(5000);
    expect(patched.moveCount).toBe(4);
    expect(patched.undoCount).toBe(1);
    expect(patched.entities).toEqual([
      [0, 2, 1],
      [2, 3, 2],
      [3, 4, 2],
    ]);
  });

  it('deterministically reconstructs EngineState from appliedInputs and verifies stateHash parity', () => {
    const level = CURATED_LEVELS[0]!.level;
    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const actions = [
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'undo' as const },
    ];

    let serverState = init.state;
    for (const action of actions) {
      serverState = step(serverState, action).nextState;
    }

    const okResult = reconstructAuthoritativeState(level, 10, actions, serverState.stateHash);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.hashMatched).toBe(true);
      expect(okResult.state.stateHash).toBe(serverState.stateHash);
      expect(okResult.state.moveCount).toBe(serverState.moveCount);
      expect(okResult.state.undoCount).toBe(1);
    }

    const mismatch = reconstructAuthoritativeState(level, 10, actions, '0'.repeat(64));
    expect(mismatch.ok).toBe(true);
    if (mismatch.ok) {
      expect(mismatch.hashMatched).toBe(false);
    }
  });
});

describe('ParaboxMultiplayerClient — HTTP discovery, auth, schema normalization, and WS events', () => {
  it('validates /health, /levels, and /rooms via Zod schemas', async () => {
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
              title: 'Recursive Threshold',
              defaultTimeLimitMs: 120_000,
            },
          ],
        });
      }
      if (url.endsWith('/rooms')) {
        return jsonResponse({
          items: [
            {
              roomId: 'room-xyz',
              levelVersionId: LEVEL_VER_1,
              mode: 'competitive_moves',
              phase: 'waiting',
              playerCount: 2,
              maxPlayers: 4,
              isPrivate: false,
            },
          ],
        });
      }
      return jsonResponse({ error: { message: 'Not found' } }, 404);
    });

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'jwt-test-token',
      fetchImpl: mockFetch,
    });

    const health = await client.checkHealth();
    expect(health.service).toBe('parabox-multiplayer');
    expect(health.engineRulesVersion).toBe('3.0.0');

    const levels = await client.listVerifiedLevels();
    expect(levels).toHaveLength(1);
    expect(levels[0]!.title).toBe('Recursive Threshold');

    const rooms = await client.listPublicRooms();
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.roomId).toBe('room-xyz');
  });

  it('rejects room creation when JWT token is missing', async () => {
    const client = new ParaboxMultiplayerClient({ serverUrl: 'ws://127.0.0.1:2567', token: '' });
    await expect(client.createRoom({ randomLevel: true })).rejects.toThrow(
      ParaboxMultiplayerError,
    );
  });

  it('sets auth token, creates/joins rooms, binds events, and sends validated client messages', async () => {
    const mockRoom = createMockRoom('room-live-1', 'sess-host');
    const createSpy = vi.fn(async () => mockRoom);
    const joinSpy = vi.fn(async () => mockRoom);
    const mockSdk: ColyseusSdkLike = {
      auth: { token: undefined },
      create: createSpy,
      joinById: joinSpy,
    };

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'eyJ.host.token',
      sdkFactory: () => mockSdk,
    });

    const room = await client.createRoom({
      mode: 'competitive_moves',
      maxPlayers: 4,
      maxUndoCount: 8,
      randomLevel: true,
      isPrivate: true,
    });

    expect(mockSdk.auth.token).toBe('eyJ.host.token');
    expect(createSpy).toHaveBeenCalledWith(
      MULTIPLAYER_ROOM_NAME,
      expect.objectContaining({
        mode: 'competitive_moves',
        maxPlayers: 4,
        maxUndoCount: 8,
        randomLevel: true,
        isPrivate: true,
        token: 'eyJ.host.token',
      }),
    );

    const onStateChange = vi.fn();
    const onActionRejected = vi.fn();
    const onDrop = vi.fn();
    const onReconnect = vi.fn();
    const onLeave = vi.fn();
    const unbind = client.bindRoom(room, {
      onStateChange,
      onActionRejected,
      onDrop,
      onReconnect,
      onLeave,
    });

    // Simulate @colyseus/schema MapSchema via native Map
    const playersMap = new Map([
      [
        'sess-host',
        {
          sessionId: 'sess-host',
          userId: USER_1,
          username: 'alice_host',
          connected: true,
          ready: true,
          moveCount: 3,
          undoCount: 1,
          progressBps: 5000,
          solved: false,
          finishedAtMs: 0,
          durationMs: 0,
        },
      ],
      [
        'sess-guest',
        {
          sessionId: 'sess-guest',
          userId: USER_2,
          username: 'bob_rival',
          connected: true,
          ready: false,
          moveCount: 0,
          undoCount: 0,
          progressBps: 0,
          solved: false,
          finishedAtMs: 0,
          durationMs: 0,
        },
      ],
    ]);

    mockRoom.emitState({
      roomId: 'room-live-1',
      phase: 'waiting',
      mode: 'competitive_moves',
      maxPlayers: 4,
      maxUndoCount: 8,
      timeLimitMs: 120_000,
      allowProgressTiebreak: false,
      isPrivate: true,
      levelVersionId: LEVEL_VER_1,
      levelTitle: 'Recursive Threshold',
      hostUserId: USER_1,
      matchNumber: 1,
      startedAtMs: 0,
      countdownEndsAtMs: 0,
      endsAtMs: 0,
      players: playersMap,
    });

    expect(onStateChange).toHaveBeenCalledTimes(1);
    const normalized = normalizeRoomState(mockRoom.state, 'room-live-1');
    expect(normalized.players).toHaveLength(2);
    expect(normalized.hostUserId).toBe(USER_1);
    expect(normalized.startedAtMs).toBeNull();

    // Outbound client messages
    client.sendReady(room, true);
    client.sendMove(room, 1, 'RIGHT');
    client.sendUndo(room, 2);
    client.sendReset(room, 3);
    client.sendSelectLevel(room, { random: true });
    client.sendRematch(room);

    expect(mockRoom.sentMessages).toEqual([
      { type: 'ready', payload: { type: 'ready', ready: true } },
      { type: 'move', payload: { type: 'move', seq: 1, direction: 'RIGHT' } },
      { type: 'undo', payload: { type: 'undo', seq: 2 } },
      { type: 'reset', payload: { type: 'reset', seq: 3 } },
      { type: 'select_level', payload: { type: 'select_level', random: true } },
      { type: 'rematch', payload: { type: 'rematch' } },
    ]);

    // Inbound server event & reconnection lifecycle
    mockRoom.emitMessage('action_rejected', {
      type: 'action_rejected',
      seq: 4,
      reason: 'RATE_LIMITED',
    });
    expect(onActionRejected).toHaveBeenCalledWith({
      type: 'action_rejected',
      seq: 4,
      reason: 'RATE_LIMITED',
    });

    mockRoom.emitDrop(1006, 'network_drop');
    expect(onDrop).toHaveBeenCalledWith(1006, 'network_drop');

    mockRoom.emitReconnect();
    expect(onReconnect).toHaveBeenCalledTimes(1);

    mockRoom.emitLeave(CloseCode.FAILED_TO_RECONNECT, 'timeout');
    expect(onLeave).toHaveBeenCalledWith({
      code: CloseCode.FAILED_TO_RECONNECT,
      reason: 'timeout',
      failedToReconnect: true,
    });

    unbind();
    await client.leaveRoom(room);
    expect(mockRoom.leaveMock).toHaveBeenCalledWith(true);
  });

  it('buffers early server events (e.g. room_sync from onJoin) received before bindRoom and replays them in order without duplication', async () => {
    const level = CURATED_LEVELS[0]!.level;
    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const mockRoom = createMockRoom('room-early-sync', 'sess-joiner');
    const mockSdk: ColyseusSdkLike = {
      auth: { token: undefined },
      create: vi.fn(async () => mockRoom),
      joinById: vi.fn(async () => mockRoom),
    };

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://127.0.0.1:2567',
      token: 'eyJ.joiner.token',
      sdkFactory: () => mockSdk,
    });

    const room = await client.joinRoomById('room-early-sync');

    // Emit early events BEFORE bindRoom is called (simulating ParaboxRoom.onJoin sending room_sync immediately)
    mockRoom.emitMessage('room_sync', {
      type: 'room_sync',
      roomId: 'room-early-sync',
      matchNumber: 1,
      levelVersionId: LEVEL_VER_1,
      levelTitle: level.title,
      level,
      appliedInputs: [],
      stateHash: init.state.stateHash,
      moveCount: 0,
      undoCount: 0,
      progressBps: 0,
    });
    mockRoom.emitMessage('action_rejected', {
      type: 'action_rejected',
      seq: 1,
      reason: 'MATCH_NOT_PLAYING',
    });

    const receivedOrder: string[] = [];
    const onRoomSync = vi.fn(() => {
      receivedOrder.push('room_sync');
    });
    const onActionRejected = vi.fn(() => {
      receivedOrder.push('action_rejected');
    });

    const unbind = client.bindRoom(room, {
      onRoomSync,
      onActionRejected,
    });

    expect(receivedOrder).toEqual(['room_sync', 'action_rejected']);
    expect(onRoomSync).toHaveBeenCalledTimes(1);
    expect(onActionRejected).toHaveBeenCalledTimes(1);

    // Subsequent live messages are dispatched exactly once (temporary listeners were unsubscribed)
    mockRoom.emitMessage('action_rejected', {
      type: 'action_rejected',
      seq: 2,
      reason: 'RATE_LIMITED',
    });
    expect(onActionRejected).toHaveBeenCalledTimes(2);

    unbind();
  });

  it('requests a validated quick guest token via POST /guest-token and validates health.guestAuthEnabled', async () => {
    const guestClientId = '77777777-7777-4777-8777-777777777777';
    const guestUserId = '88888888-8888-4888-8888-888888888888';

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'http://192.168.1.50:2567/health') {
        return jsonResponse({
          status: 'ok',
          service: 'parabox-multiplayer',
          version: '0.1.0',
          engineRulesVersion: '3.0.0',
          guestAuthEnabled: true,
        });
      }
      if (url === 'http://192.168.1.50:2567/guest-token' && init?.method === 'POST') {
        const parsedBody = JSON.parse(String(init.body)) as {
          username: string;
          clientId?: string;
        };
        if (parsedBody.username === 'disabled_err') {
          return jsonResponse(
            {
              error: {
                code: 'FORBIDDEN',
                message: 'Quick guest auth is disabled on this server.',
              },
            },
            403,
          );
        }
        return jsonResponse({
          token: 'eyJ.guest.token.123',
          userId: guestUserId,
          username: parsedBody.username,
          expiresInSeconds: 86_400,
        });
      }
      return jsonResponse({ error: { message: 'Not Found' } }, 404);
    });

    const client = new ParaboxMultiplayerClient({
      serverUrl: 'ws://192.168.1.50:2567',
      fetchImpl: mockFetch,
    });

    const health = await client.checkHealth();
    expect(health.guestAuthEnabled).toBe(true);

    const tokenRes = await client.requestGuestToken('  Nova_42  ', guestClientId);
    expect(tokenRes).toEqual({
      token: 'eyJ.guest.token.123',
      userId: guestUserId,
      username: 'Nova_42',
      expiresInSeconds: 86_400,
    });

    // Rejects invalid username client-side without issuing HTTP request
    await expect(client.requestGuestToken('ab')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    // Propagates server HTTP 403 error code cleanly
    await expect(client.requestGuestToken('disabled_err')).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
  });
});
