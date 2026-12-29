import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { buildReplayFromInputs } from '@parabox/game-engine';
import { createStarterTemplates } from '@parabox/level-editor';
import { App } from '../App';

const LEVEL_ID_1 = '11111111-1111-4111-8111-111111111111';
const LEVEL_ID_2 = '22222222-2222-4222-8222-222222222222';
const VERSION_ID_1 = '33333333-3333-4333-8333-333333333333';
const VERSION_ID_2 = '44444444-4444-4444-8444-444444444444';
const USER_ALICE = '55555555-5555-4555-8555-555555555555';
const USER_BOB = '66666666-6666-4666-8666-666666666666';
const USER_CAROL = '77777777-7777-4777-8777-777777777777';
const ATTEMPT_ID = '88888888-8888-4888-8888-888888888888';
const SOLUTION_ID_1 = '99999999-9999-4999-8999-999999999999';
const SOLUTION_ID_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FRIENDSHIP_IN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FRIENDSHIP_OUT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CHALLENGE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ISO_NOW = '2026-12-23T20:00:00.000Z';

const BASIC_PUSH_LEVEL = createStarterTemplates()[0]!.level;
const BASIC_PUSH_REPLAY = buildReplayFromInputs(
  BASIC_PUSH_LEVEL,
  { mode: 'competitive', maxUndoCount: 10 },
  [{ type: 'move', direction: 'RIGHT' }],
  { levelVersionId: VERSION_ID_1, executionTimeMs: 1_200 },
);

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildLevelSummary(id: string, title: string, versionId: string) {
  return {
    id,
    authorId: USER_ALICE,
    authorUsername: 'alice',
    title,
    visibility: 'public' as const,
    category: 'competitive' as const,
    solvabilityStatus: 'verified' as const,
    competitiveEnabled: true,
    publishedVersionId: versionId,
    defaultTimeLimitMs: 120_000,
    createdAt: ISO_NOW,
    updatedAt: ISO_NOW,
  };
}

function createApiRouterMock() {
  const level1 = buildLevelSummary(LEVEL_ID_1, 'Basic Push Ranked', VERSION_ID_1);
  const level2 = buildLevelSummary(LEVEL_ID_2, 'Second Page Puzzle', VERSION_ID_2);

  return vi.fn<typeof fetch>(async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const url = new URL(urlStr);
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (method === 'GET' && path === '/health') {
      return jsonResp({
        status: 'ok',
        service: 'parabox-api',
        version: '0.1.0',
        engineRulesVersion: '2.0.0',
      });
    }

    if (method === 'GET' && path === '/profiles/me') {
      return jsonResp({
        id: USER_ALICE,
        username: 'alice',
        avatarUrl: null,
        createdAt: ISO_NOW,
      });
    }

    if (method === 'PATCH' && path === '/profiles/me') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { username?: string };
      return jsonResp({
        id: USER_ALICE,
        username: body.username ?? 'alice',
        avatarUrl: null,
        createdAt: ISO_NOW,
      });
    }

    if (method === 'GET' && path === '/challenges/daily/today') {
      return jsonResp({
        challengeDate: '2026-12-23',
        levelVersionId: VERSION_ID_1,
        level: level1,
      });
    }

    if (method === 'GET' && path === '/levels') {
      const cursor = url.searchParams.get('cursor');
      if (cursor === 'next-levels-cursor') {
        return jsonResp({
          items: [level2],
          nextCursor: null,
          hasMore: false,
        });
      }
      return jsonResp({
        items: [level1],
        nextCursor: 'next-levels-cursor',
        hasMore: true,
      });
    }

    if (method === 'POST' && path === '/levels') {
      return jsonResp(
        {
          level: level1,
          versionId: VERSION_ID_1,
          definition: BASIC_PUSH_LEVEL,
        },
        201,
      );
    }

    if (method === 'POST' && path === `/levels/${LEVEL_ID_1}/publish`) {
      return jsonResp({
        level: level1,
        publishedVersionId: VERSION_ID_1,
        validation: {
          valid: true,
          errors: [],
          warnings: [],
          metrics: {
            spaceCount: 1,
            entityCount: 2,
            maxAcyclicDepth: 0,
            cyclicSpaceIds: [],
          },
        },
      });
    }

    if (method === 'GET' && path === `/levels/${LEVEL_ID_1}`) {
      return jsonResp({
        level: level1,
        versionId: VERSION_ID_1,
        definition: BASIC_PUSH_LEVEL,
      });
    }

    if (method === 'POST' && path === `/levels/${LEVEL_ID_1}/attempts`) {
      return jsonResp(
        {
          attemptId: ATTEMPT_ID,
          levelVersionId: VERSION_ID_1,
          mode: 'competitive',
          maxUndoCount: 10,
          startedAt: ISO_NOW,
          status: 'active',
        },
        201,
      );
    }

    if (method === 'POST' && path === `/levels/${LEVEL_ID_1}/solutions`) {
      return jsonResp(
        {
          solutionId: SOLUTION_ID_1,
          attemptId: ATTEMPT_ID,
          levelVersionId: VERSION_ID_1,
          moveCount: 1,
          undoCount: 0,
          durationMs: 1_840,
          finalStateHash: BASIC_PUSH_REPLAY.finalResult.finalStateHash,
          rank: 1,
          improved: true,
        },
        201,
      );
    }

    if (
      method === 'GET' &&
      (path === `/levels/${LEVEL_ID_1}/leaderboard` ||
        path === '/challenges/daily/2026-12-23/leaderboard')
    ) {
      const scope = url.searchParams.get('scope') ?? 'global';
      const rows =
        scope === 'friends'
          ? [
              {
                rank: 1,
                solutionId: SOLUTION_ID_1,
                userId: USER_ALICE,
                username: 'alice',
                avatarUrl: null,
                moveCount: 1,
                durationMs: 1_200,
                achievedAt: ISO_NOW,
              },
            ]
          : [
              {
                rank: 1,
                solutionId: SOLUTION_ID_1,
                userId: USER_ALICE,
                username: 'alice',
                avatarUrl: null,
                moveCount: 1,
                durationMs: 1_200,
                achievedAt: ISO_NOW,
              },
              {
                rank: 1,
                solutionId: SOLUTION_ID_2,
                userId: USER_BOB,
                username: 'bob',
                avatarUrl: null,
                moveCount: 1,
                durationMs: 1_200,
                achievedAt: ISO_NOW,
              },
            ];
      return jsonResp({
        items: rows,
        nextCursor: null,
        hasMore: false,
      });
    }

    if (method === 'GET' && path === `/solutions/${SOLUTION_ID_1}/replay`) {
      return jsonResp({
        solutionId: SOLUTION_ID_1,
        levelVersionId: VERSION_ID_1,
        userId: USER_ALICE,
        username: 'alice',
        moveCount: 1,
        durationMs: 1_200,
        replayPayload: BASIC_PUSH_REPLAY,
      });
    }

    if (method === 'GET' && path === '/friends') {
      return jsonResp({
        items: [
          {
            friendshipId: FRIENDSHIP_IN,
            user: {
              id: USER_BOB,
              username: 'bob',
              avatarUrl: null,
              createdAt: ISO_NOW,
            },
            status: 'pending',
            direction: 'incoming',
            createdAt: ISO_NOW,
          },
        ],
        nextCursor: null,
        hasMore: false,
      });
    }

    if (method === 'POST' && path === '/friends/requests') {
      return jsonResp(
        {
          friendshipId: FRIENDSHIP_OUT,
          user: {
            id: USER_CAROL,
            username: 'carol',
            avatarUrl: null,
            createdAt: ISO_NOW,
          },
          status: 'pending',
          direction: 'outgoing',
          createdAt: ISO_NOW,
        },
        201,
      );
    }

    if (method === 'PATCH' && path === `/friends/requests/${FRIENDSHIP_IN}`) {
      return jsonResp({
        friendshipId: FRIENDSHIP_IN,
        user: {
          id: USER_BOB,
          username: 'bob',
          avatarUrl: null,
          createdAt: ISO_NOW,
        },
        status: 'accepted',
        direction: 'incoming',
        createdAt: ISO_NOW,
      });
    }

    if (method === 'DELETE' && path.startsWith('/friends/')) {
      return new Response(null, { status: 204 });
    }

    if (method === 'POST' && path === '/challenges/private') {
      return jsonResp(
        {
          id: CHALLENGE_ID,
          creatorId: USER_ALICE,
          levelVersionId: VERSION_ID_1,
          inviteCode: 'PBOX-ALPHA1',
          expiresAt: '2026-12-30T20:00:00.000Z',
          createdAt: ISO_NOW,
        },
        201,
      );
    }

    if (
      (method === 'GET' && path === '/challenges/private/PBOX-ALPHA1') ||
      (method === 'POST' && path === '/challenges/private/PBOX-ALPHA1/join')
    ) {
      return jsonResp({
        challenge: {
          id: CHALLENGE_ID,
          creatorId: USER_ALICE,
          levelVersionId: VERSION_ID_1,
          inviteCode: 'PBOX-ALPHA1',
          expiresAt: '2026-12-30T20:00:00.000Z',
          createdAt: ISO_NOW,
        },
        level: level1,
        participants: [
          {
            userId: USER_ALICE,
            username: 'alice',
            avatarUrl: null,
            joinedAt: ISO_NOW,
            solutionId: SOLUTION_ID_1,
            moveCount: 1,
            durationMs: 1_200,
          },
        ],
      });
    }

    return jsonResp(
      {
        error: {
          code: 'NOT_FOUND',
          message: `Unhandled route ${method} ${path}`,
          requestId: 'req_unhandled',
        },
      },
      404,
    );
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HubView & Async API Integration', () => {
  it('makes ZERO automatic fetch requests on App mount or switching to Hub offline', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(createApiRouterMock());
    render(<App />);
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('home-card-hub'));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('hub-connection-status').textContent).toContain('Offline');
  });

  it('connects, loads daily/levels with cursor pagination, shows tied leaderboard, and opens Watch Replay in ReplayView', async () => {
    const fetchMock = createApiRouterMock();
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);

    render(<App />);
    fireEvent.click(screen.getByTestId('home-card-hub'));

    fireEvent.change(screen.getByTestId('hub-jwt-input'), { target: { value: 'mock-jwt-alice' } });
    fireEvent.click(screen.getByTestId('hub-connect-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('hub-connection-status').textContent).toContain('@alice');
    });

    // Save updated profile username
    fireEvent.change(screen.getByTestId('hub-profile-username'), {
      target: { value: 'alice_prime' },
    });
    fireEvent.click(screen.getByTestId('hub-profile-save-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-connection-status').textContent).toContain('@alice_prime');
    });

    // Daily card and first page of levels are rendered
    expect(screen.getByTestId('hub-daily-card').textContent).toContain('2026-12-23');
    expect(screen.getByTestId('hub-levels-list').textContent).toContain('Basic Push Ranked');

    // Cursor pagination loads page 2
    fireEvent.click(screen.getByTestId('hub-levels-next-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-levels-list').textContent).toContain('Second Page Puzzle');
    });

    // Load leaderboard (shows shared #1 tie for alice & bob)
    fireEvent.click(screen.getByTestId(`hub-level-leaderboard-${LEVEL_ID_1}`));
    await waitFor(() => {
      const rows = screen.getByTestId('hub-leaderboard-rows');
      expect(rows.textContent).toContain('#1 (tie)');
      expect(rows.textContent).toContain('@alice');
      expect(rows.textContent).toContain('@bob');
    });

    // Switch scope to friends -> filters to @alice
    fireEvent.change(screen.getByTestId('hub-leaderboard-scope'), { target: { value: 'friends' } });
    await waitFor(() => {
      expect(screen.getByTestId('hub-leaderboard-rows').textContent).not.toContain('@bob');
    });

    // Watch Replay transitions straight to ReplayView with authoritative VERIFIED badge
    fireEvent.click(screen.getByTestId(`hub-watch-replay-${SOLUTION_ID_1}`));
    await waitFor(() => {
      const badge = screen.getByTestId('replay-verification-badge');
      expect(badge.getAttribute('data-verdict')).toBe('VERIFIED');
      expect(badge.textContent).toContain('VERIFIED');
    });
  });

  it('executes full Ranked Play flow: start attempt -> solve -> submit solution showing rank & improved', async () => {
    const fetchMock = createApiRouterMock();
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);

    render(<App />);
    fireEvent.click(screen.getByTestId('home-card-hub'));
    fireEvent.change(screen.getByTestId('hub-jwt-input'), { target: { value: 'mock-jwt-alice' } });
    fireEvent.click(screen.getByTestId('hub-connect-btn'));

    await waitFor(() => {
      expect(screen.getByTestId(`hub-level-play-${LEVEL_ID_1}`)).toBeDefined();
    });

    // Launch ranked level attempt
    fireEvent.click(screen.getByTestId(`hub-level-play-${LEVEL_ID_1}`));
    await waitFor(() => {
      expect(screen.getByTestId('async-attempt-banner')).toBeDefined();
    });

    const submitBtn = screen.getByTestId('submit-solution-btn');
    expect(submitBtn.hasAttribute('disabled')).toBe(true);

    // Solve Basic Push in 1 move RIGHT
    fireEvent.click(screen.getByTestId('touch-right'));
    expect(screen.getByTestId('hud-status').textContent).toBe('solved');
    expect(submitBtn.hasAttribute('disabled')).toBe(false);

    // Submit authoritative replay to server
    fireEvent.click(submitBtn);
    await waitFor(() => {
      const resultBox = screen.getByTestId('async-submit-result');
      expect(resultBox.textContent).toContain('#1');
      expect(resultBox.textContent).toContain('1840 ms');
      expect(resultBox.textContent).toContain('improved');
    });
  });

  it('manages friends (send/accept/remove), private challenges (create/join), and Editor API publish', async () => {
    const fetchMock = createApiRouterMock();
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);

    render(<App />);
    fireEvent.click(screen.getByTestId('home-card-hub'));
    fireEvent.change(screen.getByTestId('hub-jwt-input'), { target: { value: 'mock-jwt-alice' } });
    fireEvent.click(screen.getByTestId('hub-connect-btn'));

    await waitFor(() => {
      expect(screen.getByTestId(`hub-friend-accept-${FRIENDSHIP_IN}`)).toBeDefined();
    });

    // Accept incoming friend request from bob
    fireEvent.click(screen.getByTestId(`hub-friend-accept-${FRIENDSHIP_IN}`));
    await waitFor(() => {
      expect(screen.getByTestId('hub-friends-list').textContent).toContain('accepted');
    });

    // Send friend request to carol
    fireEvent.change(screen.getByTestId('hub-friend-username-input'), {
      target: { value: 'carol' },
    });
    fireEvent.click(screen.getByTestId('hub-friend-send-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-friends-list').textContent).toContain('@carol');
    });

    // Remove friendship
    fireEvent.click(screen.getByTestId(`hub-friend-remove-${FRIENDSHIP_OUT}`));
    await waitFor(() => {
      expect(screen.getByTestId('hub-friends-list').textContent).not.toContain('@carol');
    });

    // Create private challenge & join by invite code
    fireEvent.click(screen.getByTestId('hub-challenge-create-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-challenge-detail').textContent).toContain('PBOX-ALPHA1');
    });

    fireEvent.change(screen.getByTestId('hub-challenge-code-input'), {
      target: { value: 'pbox-alpha1' },
    });
    fireEvent.click(screen.getByTestId('hub-challenge-join-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-challenge-detail').textContent).toContain('@alice');
    });

    // Switch to Editor View and publish via API
    fireEvent.click(screen.getByTestId('nav-editor'));
    const publishBtn = screen.getByTestId('editor-publish-api-btn');
    expect(publishBtn.hasAttribute('disabled')).toBe(false);

    fireEvent.click(publishBtn);
    await waitFor(() => {
      expect(screen.getByTestId('editor-publish-api-status').textContent).toContain('Published');
    });
  });
});
