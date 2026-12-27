import {
  InMemoryMultiplayerRepository,
  MULTIPLAYER_SEED_IDS,
  createMultiplayerServer,
  signMultiplayerTestJwt,
  type MultiplayerServerHandle,
} from '../../apps/multiplayer/dist/index.js';
import {
  attachRuntimeErrorGuards,
  expect,
  expectNoHorizontalOverflow,
  expectRealPhaserBoard,
  gotoApp,
  test,
} from './helpers.js';

const MP_E2E_JWT_SECRET = 'qa-e2e-multiplayer-hs256-secret-key-0123456789';

test.describe('Multiplayer View — offline safety and live 2-player Colyseus match', () => {
  test.describe.configure({ mode: 'serial' });

  test('renders Live multiplayer tab safely without automatic network calls or horizontal overflow', async ({
    page,
  }) => {
    const serverRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes(':2567')) {
        serverRequests.push(url);
      }
    });

    await gotoApp(page);
    await page.getByTestId('nav-multiplayer').click();

    await expect(page.getByTestId('mp-health-status')).toHaveText('Not checked');
    await expect(page.getByTestId('mp-create-room-form')).toBeVisible();
    await expect(page.getByTestId('mp-public-rooms-list')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(serverRequests).toEqual([]);
  });

  test('runs a full live 2-player race (lobby, MP-07 level select, countdown, Phaser 3 moves, MP-02 SVG mini-board, results, MP-06 rematch)', async ({
    browser,
    page,
  }, testInfo) => {
    const repo = new InMemoryMultiplayerRepository({ seed: true });
    let serverHandle: MultiplayerServerHandle | null = createMultiplayerServer({
      repository: repo,
      jwtSecret: MP_E2E_JWT_SECRET,
      host: '127.0.0.1',
      port: 0,
      countdownMs: 300,
      miniBoardIntervalMs: 40,
      corsOrigins: ['http://127.0.0.1:4173', 'http://localhost:5173', 'http://127.0.0.1:5173'],
    });
    const port = await serverHandle.listen(0, '127.0.0.1');
    const wsUrl = `ws://127.0.0.1:${port}`;

    const aliceToken = await signMultiplayerTestJwt(
      MULTIPLAYER_SEED_IDS.aliceId,
      MP_E2E_JWT_SECRET,
    );
    const bobToken = await signMultiplayerTestJwt(
      MULTIPLAYER_SEED_IDS.bobId,
      MP_E2E_JWT_SECRET,
    );

    const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
    const bobContext = await browser.newContext({ viewport });
    const bobPage = await bobContext.newPage();
    const bobErrors = attachRuntimeErrorGuards(bobPage);

    try {
      const appUrl = testInfo.project.use.baseURL ?? 'http://127.0.0.1:4173';

      // Both players open Live Multiplayer tab
      await gotoApp(page);
      await page.getByTestId('nav-multiplayer').click();
      await expectNoHorizontalOverflow(page);

      await bobPage.goto(appUrl);
      await expect(bobPage.getByTestId('nav-multiplayer')).toBeVisible();
      await bobPage.getByTestId('nav-multiplayer').click();
      await expectNoHorizontalOverflow(bobPage);

      // Connect and check server health on both contexts
      await page.getByTestId('mp-server-url-input').fill(wsUrl);
      await page.getByTestId('mp-token-input').fill(aliceToken);
      await page.getByTestId('mp-health-btn').click();
      await expect(page.getByTestId('mp-health-status')).toContainText('Online');

      await bobPage.getByTestId('mp-server-url-input').fill(wsUrl);
      await bobPage.getByTestId('mp-token-input').fill(bobToken);
      await bobPage.getByTestId('mp-health-btn').click();
      await expect(bobPage.getByTestId('mp-health-status')).toContainText('Online');

      // Alice unchecks random level, selects Intro Recursive Push, and creates public room
      const randomCheckbox = page.getByTestId('mp-create-random-level-checkbox');
      if (await randomCheckbox.isChecked()) {
        await randomCheckbox.uncheck();
      }
      const createLevelSelect = page.getByTestId('mp-create-level-select');
      await expect(createLevelSelect).toBeEnabled();
      await createLevelSelect.selectOption(MULTIPLAYER_SEED_IDS.version1Id);
      await page.getByTestId('mp-create-room-btn').click();

      const roomIdEl = page.getByTestId('mp-room-id');
      await expect(roomIdEl).toBeVisible();
      const roomId = (await roomIdEl.textContent())?.trim() ?? '';
      expect(roomId.length).toBeGreaterThan(0);

      // Bob refreshes public rooms list and joins Alice's room
      await bobPage.getByTestId('mp-refresh-rooms-btn').click();
      const joinPublicBtn = bobPage.getByTestId(`mp-join-public-${roomId}`);
      await expect(joinPublicBtn).toBeVisible();
      await joinPublicBtn.click();

      await expect(bobPage.getByTestId('mp-room-id')).toHaveText(roomId);

      // Both players see full roster and HOST badge
      const aliceRoster = page.getByTestId('mp-lobby-players');
      const bobRoster = bobPage.getByTestId('mp-lobby-players');
      await expect(aliceRoster).toContainText('Alice_Parabox');
      await expect(aliceRoster).toContainText('Bob_Recursive');
      await expect(aliceRoster).toContainText('HOST');
      await expect(bobRoster).toContainText('Alice_Parabox');
      await expect(bobRoster).toContainText('Bob_Recursive');
      await expect(bobRoster).toContainText('HOST');

      // MP-07: Host switches level to Twin Containers and back to Intro Recursive Push
      const hostLevelSelect = page.getByTestId('mp-host-level-select');
      await hostLevelSelect.selectOption(MULTIPLAYER_SEED_IDS.version2Id);
      await expect(bobPage.locator('.mp-level-card-info')).toContainText('Twin Containers');
      await hostLevelSelect.selectOption(MULTIPLAYER_SEED_IDS.version1Id);
      await expect(bobPage.locator('.mp-level-card-info')).toContainText('Intro Recursive Push');

      // Both players tap Ready -> countdown -> live playing on Phaser 3 boards
      await page.getByTestId('mp-ready-btn').click();
      await bobPage.getByTestId('mp-ready-btn').click();

      await expectRealPhaserBoard(page);
      await expectRealPhaserBoard(bobPage);
      await expectNoHorizontalOverflow(page);
      await expectNoHorizontalOverflow(bobPage);

      // Alice executes move 1 (RIGHT) -> Alice move count updates & Bob sees live MP-02 SVG mini-board update
      await page.getByTestId('touch-right').click();
      await expect(page.getByTestId('mp-move-count')).toHaveText('1');

      const bobLiveStrip = bobPage.getByTestId('multiplayer-live-strip');
      await expect(bobLiveStrip).toBeVisible();
      const aliceMiniSvg = bobPage.locator('[data-testid^="mp-miniboard-svg-"]').first();
      await expect(aliceMiniSvg).toBeVisible();
      await expect(aliceMiniSvg.locator('circle').first()).toHaveAttribute('data-x', '2');

      // Alice completes the remaining 5 moves of Intro Recursive Push (RIGHT, RIGHT, LEFT, LEFT, LEFT)
      await page.getByTestId('touch-right').click();
      await page.getByTestId('touch-right').click();
      await page.getByTestId('touch-left').click();
      await page.getByTestId('touch-left').click();
      await page.getByTestId('touch-left').click();

      // Both contexts transition to authoritative results panel
      const aliceResults = page.getByTestId('mp-results-panel');
      const bobResults = bobPage.getByTestId('mp-results-panel');
      await expect(aliceResults).toBeVisible();
      await expect(bobResults).toBeVisible();

      await expect(aliceResults).toContainText('#1');
      await expect(aliceResults).toContainText('Alice_Parabox');
      await expect(aliceResults).toContainText('win');
      await expect(aliceResults).toContainText('Bob_Recursive');
      await expect(aliceResults).toContainText('loss');

      await expectNoHorizontalOverflow(page);
      await expectNoHorizontalOverflow(bobPage);

      // MP-06: Host triggers Rematch -> both return to waiting lobby for Match #2
      await page.getByTestId('mp-rematch-btn').click();
      await expect(page.getByTestId('mp-lobby-players')).toBeVisible();
      await expect(bobPage.getByTestId('mp-lobby-players')).toBeVisible();
      await expect(page.getByTestId('mp-ready-btn')).toBeVisible();
      await expect(bobPage.getByTestId('mp-ready-btn')).toBeVisible();
      await expect(page.getByLabel('Room lobby')).toContainText('Match #2');
      await expect(bobPage.getByLabel('Room lobby')).toContainText('Match #2');
    } finally {
      bobErrors.detach();
      await bobPage.close().catch(() => undefined);
      await bobContext.close().catch(() => undefined);
      if (serverHandle) {
        await serverHandle.shutdown();
        serverHandle = null;
      }
      expect(
        bobErrors.errors,
        `Unexpected browser console/page errors on opponent page:\n${bobErrors.errors.join('\n')}`,
      ).toEqual([]);
    }
  });
});
