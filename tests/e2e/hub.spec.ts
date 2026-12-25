import {
  InMemoryApiRepository,
  SEED_IDS,
  SlidingWindowRateLimiter,
  createApiApp,
  createJwtVerifier,
  signJwtForTests,
} from '../../apps/api/dist/index.js';
import {
  closeMobileDrawerIfOpen,
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  isMobilePlayMode,
  openMobileDrawerIfNeeded,
  test,
} from './helpers.js';

const HUB_E2E_JWT_SECRET = 'qa-e2e-hub-hs256-secret-key-0123456789';

test.describe('Hub View — offline safety and end-to-end Web ↔ Hono API integration', () => {
  test('renders Hub View safely in offline local mode without console errors or horizontal overflow', async ({
    page,
  }) => {
    await gotoApp(page);
    await page.getByTestId('nav-hub').click();

    await expect(page.getByTestId('hub-connection-status')).toHaveText('Offline (Local Mode)');
    await expect(page.getByTestId('hub-api-url')).toHaveValue('http://127.0.0.1:3001/api/v1');
    await expect(page.getByTestId('hub-daily-card')).toBeVisible();
    await expect(page.getByTestId('hub-levels-list')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('executes full async flow against real Hono API: connect, daily, leaderboard ties, watch replay, friends, private challenge, and ranked solve', async ({
    page,
  }) => {
    const baseMs = Date.parse('2026-12-23T12:00:00.000Z');
    const startedWallMs = Date.now();
    const clock = (): number => baseMs + (Date.now() - startedWallMs);

    const repo = new InMemoryApiRepository({ seed: true });
    const jwtVerifier = createJwtVerifier({ secret: HUB_E2E_JWT_SECRET, clock });
    const rateLimiter = new SlidingWindowRateLimiter({ clock });
    const apiApp = createApiApp({
      repository: repo,
      jwtVerifier,
      rateLimiter,
      clock,
      corsOrigins: ['http://127.0.0.1:4173', 'http://localhost:5173', 'http://127.0.0.1:5173'],
    });

    const aliceToken = await signJwtForTests(SEED_IDS.aliceId, HUB_E2E_JWT_SECRET, {
      issuedAtSeconds: Math.floor(baseMs / 1000),
      expiresIn: Math.floor(baseMs / 1000) + 3_600,
    });

    await page.route('http://127.0.0.1:3001/api/v1/**', async (route): Promise<void> => {
      const req = route.request();
      const method = req.method();
      const headers = await req.allHeaders();
      const postData = req.postDataBuffer();

      const requestInit: RequestInit = {
        method,
        headers,
        ...(postData !== null && method !== 'GET' && method !== 'HEAD'
          ? { body: new Uint8Array(postData) }
          : {}),
      };

      const apiResponse = await apiApp.request(req.url(), requestInit);
      const responseHeaders: Record<string, string> = {};
      apiResponse.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      await route.fulfill({
        status: apiResponse.status,
        headers: responseHeaders,
        ...(apiResponse.status !== 204 && apiResponse.status !== 304
          ? { body: Buffer.from(await apiResponse.arrayBuffer()) }
          : {}),
      });
    });

    await gotoApp(page);
    await page.getByTestId('nav-hub').click();
    await expectNoHorizontalOverflow(page);

    // 1. Connect with Alice's signed JWT
    await page.getByTestId('hub-jwt-input').fill(aliceToken);
    await page.getByTestId('hub-connect-btn').click();
    await expect(page.getByTestId('hub-connection-status')).toContainText('@Alice_Parabox');

    // 2. Verify Daily Challenge & Published Levels loaded from Hono API
    const dailyCard = page.getByTestId('hub-daily-card');
    await expect(dailyCard).toContainText('Intro Recursive Push');
    await expect(dailyCard).toContainText('2026-12-23');

    const levelsList = page.getByTestId('hub-levels-list');
    await expect(levelsList).toContainText('Intro Recursive Push');
    await expect(levelsList).toContainText('Twin Containers');

    // 3. Open Global Leaderboard and verify shared RANK() ties (#1 / #1 / #3)
    await page.getByTestId(`hub-level-leaderboard-${SEED_IDS.level1Id}`).click();
    const lbRows = page.getByTestId('hub-leaderboard-rows');
    await expect(lbRows).toContainText('#1 (tie)');
    await expect(lbRows).toContainText('@Alice_Parabox');
    await expect(lbRows).toContainText('@Bob_Recursive');
    await expect(lbRows).toContainText('#3');
    await expect(lbRows).toContainText('@Carol_Solver');

    // 4. Watch Replay (decompresses gzip BYTEA from API and verifies in ReplayView)
    await page.getByTestId(`hub-watch-replay-${SEED_IDS.solution1AliceId}`).click();
    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    const badge = page.getByTestId('replay-verification-badge');
    await expect(badge).toHaveAttribute('data-verdict', 'VERIFIED');
    await expect(badge).toContainText('VERIFIED');
    await expect(page.getByTestId('replay-step-counter')).toHaveText('0 / 6');

    // 5. Return to Hub, verify Friends + send request to Carol, and join Private Challenge PBOX-SEED01
    await page.getByTestId('nav-hub').click();
    await page.getByTestId('hub-refresh-btn').click();

    const friendsList = page.getByTestId('hub-friends-list');
    await expect(friendsList).toContainText('@Bob_Recursive');
    await expect(friendsList).toContainText('accepted');

    await page.getByTestId('hub-friend-username-input').fill('Carol_Solver');
    await page.getByTestId('hub-friend-send-btn').click();
    await expect(friendsList).toContainText('@Carol_Solver');
    await expect(friendsList).toContainText('pending');
    await expect(friendsList).toContainText('outgoing');

    await page.getByTestId('hub-challenge-code-input').fill(SEED_IDS.privateChallengeCode);
    await page.getByTestId('hub-challenge-join-btn').click();
    const challengeDetail = page.getByTestId('hub-challenge-detail');
    await expect(challengeDetail).toContainText(SEED_IDS.privateChallengeCode);
    await expect(challengeDetail).toContainText('Intro Recursive Push');
    await expect(challengeDetail).toContainText('@Alice_Parabox');
    await expect(challengeDetail).toContainText('@Bob_Recursive');

    // 6. Launch Play Ranked on Intro Recursive Push, solve in 6 moves on Phaser 3 board, and submit
    await page.getByTestId(`hub-level-play-${SEED_IDS.level1Id}`).click();
    const attemptBanner = page.getByTestId('async-attempt-banner');
    await expect(attemptBanner).toBeVisible();
    if (await isMobilePlayMode(page)) {
      await expect(attemptBanner).toContainText('Intro Recursive Push');
      await openMobileDrawerIfNeeded(page);
      await expect(page.getByTestId('mode-select')).toHaveValue('competitive');
      await closeMobileDrawerIfOpen(page);
    } else {
      await expect(attemptBanner).toContainText('mode: competitive');
    }

    await expectRealPhaserBoard(page);
    await expectNoHorizontalOverflow(page);

    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-right').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();
    await page.getByTestId('touch-left').click();

    await expect(page.getByTestId('hud-status')).toHaveText('solved');
    await expect(page.getByTestId('hud-moves')).toHaveText('6');
    await expect(page.getByTestId('victory-overlay')).toBeVisible();

    const submitBtn = page.getByTestId('submit-solution-btn');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    const submitResult = page.getByTestId('async-submit-result');
    await expect(submitResult).toBeVisible();
    await expect(submitResult).toContainText('Verified!');
    await expect(submitResult).toContainText('#1');
    await expect(submitResult).toContainText('6 moves');
  });
});
