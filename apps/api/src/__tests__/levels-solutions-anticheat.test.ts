import { gzipSync, zstdCompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  ArchiveLevelResponseSchema,
  LevelDetailResponseSchema,
  LevelsPageSchema,
  PublishLevelResponseSchema,
  ReplayResponseSchema,
  StartAttemptResponseSchema,
  SubmitSolutionResponseSchema,
  type LevelDefinition,
} from '@parabox/shared';
import { buildReplayFromInputs, verifyReplay } from '@parabox/game-engine';
import {
  InMemoryApiRepository,
  SEED_IDS,
  SlidingWindowRateLimiter,
  createApiApp,
  createJwtVerifier,
  signJwtForTests,
} from '../index.js';

const TEST_SECRET = 'levels-test-hs256-secret-key-0123456789';

function makeSimpleLevel(
  levelId: string,
  category: LevelDefinition['category'],
  solvabilityStatus: LevelDefinition['solvabilityStatus'] = 'unverified',
  includePlayerGoal = true,
): LevelDefinition {
  return {
    levelId,
    levelSchemaVersion: 3,
    title: `Test Level ${levelId}`,
    category,
    solvabilityStatus,
    defaultTimeLimitMs: 120000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [],
        goals: [
          {
            goalId: 'g1',
            position: { x: 3, y: 2 },
            kind: 'box',
            requiredColor: null,
            required: true,
          },
          ...(includePlayerGoal
            ? [
                {
                  goalId: 'g_player',
                  position: { x: 2, y: 2 },
                  kind: 'player' as const,
                  requiredColor: null,
                  required: true,
                },
              ]
            : []),
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  };
}

function createHarness() {
  let nowMs = Date.parse('2026-12-23T12:00:00.000Z');
  const clock = () => nowMs;
  const repo = new InMemoryApiRepository({ seed: true });
  const app = createApiApp({
    repository: repo,
    jwtVerifier: createJwtVerifier({ secret: TEST_SECRET, clock }),
    rateLimiter: new SlidingWindowRateLimiter({ clock }),
    clock,
  });

  return {
    app,
    repo,
    advanceMs(ms: number) {
      nowMs += ms;
    },
    token(userId: string) {
      return signJwtForTests(userId, TEST_SECRET, {
        issuedAtSeconds: Math.floor(nowMs / 1000),
        expiresIn: Math.floor((nowMs + 3_600_000) / 1000),
      });
    },
  };
}

describe('levels CRUD, publication GR-09, attempts, solutions, and anti-cheat', () => {
  it('supports create, immutable PATCH versioning, visibility filtering, and DB-03 soft-delete', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);
    const carolToken = await token(SEED_IDS.carolId);

    // Public list excludes friends-only level #3 and archived level #4
    const anonListRes = await app.request('/api/v1/levels');
    expect(anonListRes.status).toBe(200);
    const anonList = LevelsPageSchema.parse(await anonListRes.json());
    expect(anonList.items.map((l) => l.id)).toEqual([SEED_IDS.level2Id, SEED_IDS.level1Id]);

    // Bob (Alice's friend) sees friends-only level #3
    const bobToken = await token(SEED_IDS.bobId);
    const bobListRes = await app.request('/api/v1/levels', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    const bobList = LevelsPageSchema.parse(await bobListRes.json());
    expect(bobList.items.map((l) => l.id)).toContain(SEED_IDS.level3Id);
    expect(bobList.items.map((l) => l.id)).not.toContain(SEED_IDS.level4ArchivedId);

    // Client tries to spoof category='competitive' & solvabilityStatus='verified' on create
    const spoofedDef = makeSimpleLevel('custom-draft-1', 'competitive', 'verified');
    const createRes = await app.request('/api/v1/levels', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Custom Draft',
        visibility: 'private',
        definition: spoofedDef,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = LevelDetailResponseSchema.parse(await createRes.json());
    expect(created.level.category).toBe('community');
    expect(created.level.solvabilityStatus).toBe('unverified');
    expect(created.level.competitiveEnabled).toBe(false);
    expect(created.level.publishedVersionId).toBeNull();

    // Carol cannot access Alice's private level
    const carolGet = await app.request(`/api/v1/levels/${created.level.id}`, {
      headers: { Authorization: `Bearer ${carolToken}` },
    });
    expect(carolGet.status).toBe(403);

    // PATCH with new definition creates new immutable level_version
    const v2Def = makeSimpleLevel('custom-draft-1', 'community', 'unverified');
    v2Def.defaultTimeLimitMs = 150000;
    const patchRes = await app.request(`/api/v1/levels/${created.level.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Custom Draft v2', definition: v2Def }),
    });
    expect(patchRes.status).toBe(200);
    const patched = LevelDetailResponseSchema.parse(await patchRes.json());
    expect(patched.versionId).not.toBe(created.versionId);
    expect(patched.level.defaultTimeLimitMs).toBe(150000);

    // DELETE soft-deletes (archived_at) because versions exist (DB-03)
    const delRes = await app.request(`/api/v1/levels/${created.level.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    expect(delRes.status).toBe(200);
    const archived = ArchiveLevelResponseSchema.parse(await delRes.json());
    expect(archived.archived).toBe(true);
    expect(archived.deleted).toBe(false);
    expect(archived.archivedAt).not.toBeNull();

    // Archived level excluded from mine=true listing
    const mineRes = await app.request('/api/v1/levels?mine=true', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const mine = LevelsPageSchema.parse(await mineRes.json());
    expect(mine.items.map((l) => l.id)).not.toContain(created.level.id);
  });

  it('enforces GR-09 3-category publication policy via validateForPublish', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);

    // 1. Community publishes with author tested (no replay)
    const communityDef = makeSimpleLevel('pub-community', 'community');
    const cCreate = LevelDetailResponseSchema.parse(
      await (
        await app.request('/api/v1/levels', {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Community Level', visibility: 'public', definition: communityDef }),
        })
      ).json(),
    );
    const cPubRes = await app.request(`/api/v1/levels/${cCreate.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAuthorTested: true }),
    });
    expect(cPubRes.status).toBe(200);
    const cPub = PublishLevelResponseSchema.parse(await cPubRes.json());
    expect(cPub.level.category).toBe('community');
    expect(cPub.level.solvabilityStatus).toBe('author_tested');
    expect(cPub.level.competitiveEnabled).toBe(false);

    // 2. Official fails without replay or manualValidationDocumented, succeeds with manualValidationDocumented
    const officialDef = makeSimpleLevel('pub-official', 'official');
    const oCreate = LevelDetailResponseSchema.parse(
      await (
        await app.request('/api/v1/levels', {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Official Level', visibility: 'public', definition: officialDef }),
        })
      ).json(),
    );
    const oFailRes = await app.request(`/api/v1/levels/${oCreate.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(oFailRes.status).toBe(422);
    expect(ApiErrorResponseSchema.parse(await oFailRes.json()).error.code).toBe(
      'LEVEL_VALIDATION_FAILED',
    );
    const oOkRes = await app.request(`/api/v1/levels/${oCreate.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ manualValidationDocumented: true }),
    });
    expect(oOkRes.status).toBe(200);
    const oOk = PublishLevelResponseSchema.parse(await oOkRes.json());
    expect(oOk.level.solvabilityStatus).toBe('author_tested');
    expect(oOk.level.competitiveEnabled).toBe(false);

    // 3. Competitive fails without solved replay, succeeds with valid gzip replay
    const compDef = makeSimpleLevel('pub-competitive', 'competitive');
    const kCreate = LevelDetailResponseSchema.parse(
      await (
        await app.request('/api/v1/levels', {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Competitive Level', visibility: 'public', definition: compDef }),
        })
      ).json(),
    );
    const kFailRes = await app.request(`/api/v1/levels/${kCreate.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAuthorTested: true }),
    });
    expect(kFailRes.status).toBe(422);

    const solvedReplay = buildReplayFromInputs(
      compDef,
      { mode: 'competitive', maxUndoCount: 10 },
      [{ type: 'move', direction: 'RIGHT' }],
    );
    const kOkRes = await app.request(`/api/v1/levels/${kCreate.level.id}/publish`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: gzipSync(JSON.stringify({ verificationReplay: solvedReplay })),
    });
    expect(kOkRes.status).toBe(200);
    const kOk = PublishLevelResponseSchema.parse(await kOkRes.json());
    expect(kOk.level.category).toBe('competitive');
    expect(kOk.level.solvabilityStatus).toBe('verified');
    expect(kOk.level.competitiveEnabled).toBe(true);
  });

  it('rejects publishing a level without a required Player Goal (v3.0.0 GR-07/GR-09)', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);

    const noPlayerGoalDef = makeSimpleLevel('pub-no-player-goal', 'community', 'unverified', false);
    const nCreate = LevelDetailResponseSchema.parse(
      await (
        await app.request('/api/v1/levels', {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'No Player Goal',
            visibility: 'public',
            definition: noPlayerGoalDef,
          }),
        })
      ).json(),
    );
    const nFailRes = await app.request(`/api/v1/levels/${nCreate.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAuthorTested: true }),
    });
    expect(nFailRes.status).toBe(422);
    const nFailErr = ApiErrorResponseSchema.parse(await nFailRes.json());
    expect(nFailErr.error.code).toBe('LEVEL_VALIDATION_FAILED');
    const structuralErrors = nFailErr.error.details?.['structuralErrors'] as Array<{
      code?: string;
    }>;
    expect(structuralErrors.some((e) => e.code === 'MISSING_REQUIRED_PLAYER_GOAL')).toBe(true);
  });

  it('verifies solutions in plain JSON, gzip, and zstd, uses server clock (GR-10), preserves solutionId (DB-02), and rejects cheating', async () => {
    const { app, repo, token, advanceMs } = createHarness();
    const carolToken = await token(SEED_IDS.carolId);
    const aliceToken = await token(SEED_IDS.aliceId);

    const level1Detail = LevelDetailResponseSchema.parse(
      await (await app.request(`/api/v1/levels/${SEED_IDS.level1Id}`)).json(),
    );
    const optimalInputs = [
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'LEFT' as const },
      { type: 'move' as const, direction: 'LEFT' as const },
      { type: 'move' as const, direction: 'LEFT' as const },
    ];
    const optimalReplay = buildReplayFromInputs(
      level1Detail.definition,
      { mode: 'competitive', maxUndoCount: 10 },
      optimalInputs,
      { levelVersionId: level1Detail.versionId, executionTimeMs: 1 }, // spoofed client time!
    );

    // 1. Start attempt & submit via plain JSON improving Carol's seeded 7-move score to 6-move / 5000ms
    const start1 = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: level1Detail.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    advanceMs(5000);
    const submit1Res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: start1.attemptId, replayPayload: optimalReplay }),
    });
    expect(submit1Res.status).toBe(201);
    const submit1 = SubmitSolutionResponseSchema.parse(await submit1Res.json());
    expect(submit1.solutionId).toBe(SEED_IDS.solution3CarolId); // DB-02 preserved ID!
    expect(submit1.improved).toBe(true);
    expect(submit1.durationMs).toBe(5000); // Ignored client executionTimeMs=1
    expect(submit1.moveCount).toBe(6);
    expect(submit1.rank).toBe(1);

    // Reusing completed attemptId returns 409 CONFLICT
    const reuseRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: start1.attemptId, replayPayload: optimalReplay }),
    });
    expect(reuseRes.status).toBe(409);

    // 2. Submit via gzip (worse duration -> improved: false, preserves existing best)
    const start2 = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: level1Detail.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    advanceMs(12_000);
    const submit2Res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${carolToken}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: gzipSync(JSON.stringify({ attemptId: start2.attemptId, replayPayload: optimalReplay })),
    });
    expect(submit2Res.status).toBe(201);
    const submit2 = SubmitSolutionResponseSchema.parse(await submit2Res.json());
    expect(submit2.improved).toBe(false);
    expect(submit2.solutionId).toBe(SEED_IDS.solution3CarolId);
    expect(submit2.rank).toBe(1);

    // 3. Submit via zstd (better duration -> improved: true)
    const start3 = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: level1Detail.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    advanceMs(2500);
    const submit3Res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${carolToken}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'zstd',
      },
      body: zstdCompressSync(
        JSON.stringify({ attemptId: start3.attemptId, replayPayload: optimalReplay }),
      ),
    });
    expect(submit3Res.status).toBe(201);
    const submit3 = SubmitSolutionResponseSchema.parse(await submit3Res.json());
    expect(submit3.improved).toBe(true);
    expect(submit3.durationMs).toBe(2500);

    // 4. Read back replay via GET /solutions/:id/replay and verify against game-engine v3.0.0
    const replayRes = await app.request(`/api/v1/solutions/${submit3.solutionId}/replay`);
    expect(replayRes.status).toBe(200);
    const replayDto = ReplayResponseSchema.parse(await replayRes.json());
    expect(replayDto.replayPayload.engineRulesVersion).toBe('3.0.0');
    expect(replayDto.replayPayload.levelSchemaVersion).toBe(3);
    expect(verifyReplay(level1Detail.definition, replayDto.replayPayload).valid).toBe(true);

    // 5. Anti-cheat: STEP_HASH_MISMATCH
    const badHashAttempt = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: level1Detail.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    const tamperedHash = {
      ...optimalReplay,
      stepHashes: ['0'.repeat(64), ...optimalReplay.stepHashes.slice(1)],
    };
    const tamperedRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: badHashAttempt.attemptId, replayPayload: tamperedHash }),
    });
    expect(tamperedRes.status).toBe(422);
    const tamperedErr = ApiErrorResponseSchema.parse(await tamperedRes.json());
    expect(tamperedErr.error.code).toBe('REPLAY_VERIFICATION_FAILED');
    expect(tamperedErr.error.details?.['reason']).toBe('STEP_HASH_MISMATCH');

    // 6. Anti-cheat: unsolved replay rejected
    const unsolvedReplay = buildReplayFromInputs(
      level1Detail.definition,
      { mode: 'competitive', maxUndoCount: 10 },
      [{ type: 'move', direction: 'RIGHT' }],
    );
    const unsolvedRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: badHashAttempt.attemptId, replayPayload: unsolvedReplay }),
    });
    expect(unsolvedRes.status).toBe(422);
    expect(ApiErrorResponseSchema.parse(await unsolvedRes.json()).error.details?.['reason']).toBe(
      'REPLAY_NOT_SOLVED',
    );

    // 7. Anti-cheat: MODE_CONFIG_MISMATCH
    const normalReplay = buildReplayFromInputs(
      level1Detail.definition,
      { mode: 'normal' },
      optimalInputs,
      { levelVersionId: level1Detail.versionId },
    );
    const modeMismatchRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: badHashAttempt.attemptId, replayPayload: normalReplay }),
    });
    expect(modeMismatchRes.status).toBe(422);
    expect(
      ApiErrorResponseSchema.parse(await modeMismatchRes.json()).error.details?.['reason'],
    ).toBe('MODE_CONFIG_MISMATCH');

    // Carol cannot submit using Alice's active attempt
    const hijackRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: badHashAttempt.attemptId, replayPayload: optimalReplay }),
    });
    expect(hijackRes.status).toBe(403);

    // Ensure Alice's attempt stayed active after rejections
    expect((await repo.getAttemptById(badHashAttempt.attemptId))?.status).toBe('active');

    // 8. HTTP-level gzip zip bomb rejected with 413 PAYLOAD_TOO_LARGE
    const bomb = gzipSync(Buffer.alloc(3 * 1024 * 1024, 0x42));
    const bombRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: bomb,
    });
    expect(bombRes.status).toBe(413);
    expect(ApiErrorResponseSchema.parse(await bombRes.json()).error.code).toBe('PAYLOAD_TOO_LARGE');

    // 9. Compressed body rejected on endpoints that do not accept compression
    const compCreateRes = await app.request('/api/v1/levels', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: gzipSync(JSON.stringify({ title: 'X', definition: makeSimpleLevel('x', 'community') })),
    });
    expect(compCreateRes.status).toBe(400);

    // 10. Archived level rejects new attempts (409) and Bob's archived replay is hidden from Carol (403)
    const archivedAttemptRes = await app.request(
      `/api/v1/levels/${SEED_IDS.level4ArchivedId}/attempts`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ levelVersionId: SEED_IDS.version4ArchivedId, mode: 'competitive' }),
      },
    );
    expect(archivedAttemptRes.status).toBe(409);

    const carolArchivedReplay = await app.request(
      `/api/v1/solutions/${SEED_IDS.solution4BobArchivedId}/replay`,
      { headers: { Authorization: `Bearer ${carolToken}` } },
    );
    expect(carolArchivedReplay.status).toBe(403);

    const bobToken = await token(SEED_IDS.bobId);
    const bobOwnArchivedReplay = await app.request(
      `/api/v1/solutions/${SEED_IDS.solution4BobArchivedId}/replay`,
      { headers: { Authorization: `Bearer ${bobToken}` } },
    );
    expect(bobOwnArchivedReplay.status).toBe(200);
  });

  it('publishes and authoritatively verifies a v3.0.0 solution using swap_box, pressure_plate, and gate', async () => {
    const { app, token, advanceMs } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);
    const bobToken = await token(SEED_IDS.bobId);

    const v3Def: LevelDefinition = {
      levelId: 'v3-swap-plate-gate',
      levelSchemaVersion: 3,
      title: 'Swap Gate Trial',
      category: 'competitive',
      solvabilityStatus: 'unverified',
      defaultTimeLimitMs: 180000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 3,
          themeColor: 'indigo',
          walls: [
            { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
            { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 },
            { x: 4, y: 1 },
          ],
          goals: [
            { goalId: 'g_box', position: { x: 2, y: 1 }, kind: 'box', requiredColor: null, required: true },
            { goalId: 'g_player', position: { x: 3, y: 1 }, kind: 'player', requiredColor: null, required: true },
          ],
          specialTiles: [
            { tileId: 'pp1', position: { x: 2, y: 1 }, tileType: 'pressure_plate', config: { channel: 'alpha' } },
            { tileId: 'gt1', position: { x: 3, y: 1 }, tileType: 'gate', config: { channel: 'alpha', inverted: false } },
          ],
        },
      ],
      entities: [
        { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'swap_1', kind: 'swap_box', spaceId: 'root', position: { x: 2, y: 1 }, color: null },
      ],
    };

    const created = LevelDetailResponseSchema.parse(
      await (
        await app.request('/api/v1/levels', {
          method: 'POST',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: v3Def.title, visibility: 'public', definition: v3Def }),
        })
      ).json(),
    );

    const replay = buildReplayFromInputs(
      v3Def,
      { mode: 'competitive', maxUndoCount: 10 },
      [
        { type: 'move', direction: 'RIGHT' },
        { type: 'move', direction: 'RIGHT' },
      ],
      { levelVersionId: created.versionId },
    );
    expect(replay.engineRulesVersion).toBe('3.0.0');
    expect(replay.levelSchemaVersion).toBe(3);
    expect(replay.finalResult.solved).toBe(true);

    const publishRes = await app.request(`/api/v1/levels/${created.level.id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationReplay: replay }),
    });
    expect(publishRes.status).toBe(200);
    const published = PublishLevelResponseSchema.parse(await publishRes.json());
    expect(published.level.solvabilityStatus).toBe('verified');
    expect(published.level.competitiveEnabled).toBe(true);

    const attempt = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${created.level.id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${bobToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: created.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    advanceMs(3200);
    const submitRes = await app.request(`/api/v1/levels/${created.level.id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: attempt.attemptId, replayPayload: replay }),
    });
    expect(submitRes.status).toBe(201);
    const submitted = SubmitSolutionResponseSchema.parse(await submitRes.json());
    expect(submitted.moveCount).toBe(2);
    expect(submitted.durationMs).toBe(3200);
    expect(submitted.rank).toBe(1);

    const readBack = ReplayResponseSchema.parse(
      await (await app.request(`/api/v1/solutions/${submitted.solutionId}/replay`)).json(),
    );
    expect(readBack.replayPayload.engineRulesVersion).toBe('3.0.0');
    expect(readBack.replayPayload.levelSchemaVersion).toBe(3);
    expect(verifyReplay(v3Def, readBack.replayPayload).valid).toBe(true);
  });
});
