import { gzipSync, zstdCompressSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  ArchiveLevelResponseSchema,
  LeaderboardPageSchema,
  LevelDetailResponseSchema,
  LevelsPageSchema,
  PublishLevelResponseSchema,
  ReplayResponseSchema,
  StartAttemptResponseSchema,
  SubmitSolutionResponseSchema,
} from '@parabox/shared';
import { buildReplayFromInputs, verifyReplay } from '@parabox/game-engine';
import { SEED_IDS } from '@parabox/api';
import {
  buildPushPuzzleDefinition,
  createApiTestHarness,
  getConfiguredBackends,
  type ApiTestHarness,
} from './harness.js';

function flipLastHexChar(hex: string): string {
  const last = hex.at(-1) ?? '0';
  const replacement = last === '0' ? '1' : '0';
  return `${hex.slice(0, -1)}${replacement}`;
}

for (const backend of getConfiguredBackends()) {
  describe(`[${backend}] Async Flow, Versioning, Compression & Anti-Cheat`, () => {
    const activeHarnesses: ApiTestHarness[] = [];

    const createHarness = (): ApiTestHarness => {
      const harness = createApiTestHarness(backend);
      activeHarnesses.push(harness);
      return harness;
    };

    afterEach(async () => {
      while (activeHarnesses.length > 0) {
        const harness = activeHarnesses.pop();
        if (harness) {
          await harness.close();
        }
      }
    });

    it('enforces create -> immutable PATCH -> GR-09 publish -> gzip/zstd/plain submit -> DB-02 upsert -> DB-03 archive', async () => {
      const harness = createHarness();
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);
      const bobToken = await harness.mintToken(SEED_IDS.bobId);
      const carolToken = await harness.mintToken(SEED_IDS.carolId);

      // 1. Create draft level (spoofed competitive/verified metadata is ignored by server)
      const draftDef = buildPushPuzzleDefinition('qa-async-draft', 'competitive', 'verified');
      const createRes = await app.request('/api/v1/levels', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: 'QA Async Flow Draft',
          visibility: 'private',
          definition: draftDef,
        }),
      });
      expect(createRes.status).toBe(201);
      const created = LevelDetailResponseSchema.parse(await createRes.json());
      expect(created.level.solvabilityStatus).toBe('unverified');
      expect(created.level.competitiveEnabled).toBe(false);
      expect(created.definition.levelSchemaVersion).toBe(3);
      const levelId = created.level.id;
      const version1Id = created.versionId;

      try {
        // 2. PATCH generates a new immutable version (API-05)
        const updatedDef = buildPushPuzzleDefinition('qa-async-v2', 'competitive', 'unverified');
        const patchRes = await app.request(`/api/v1/levels/${levelId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${aliceToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: 'QA Async Flow V2',
            definition: updatedDef,
          }),
        });
        expect(patchRes.status).toBe(200);
        const patched = LevelDetailResponseSchema.parse(await patchRes.json());
        expect(patched.versionId).not.toBe(version1Id);
        const version2Id = patched.versionId;

        // 3. Attempting to publish competitive level without verificationReplay fails GR-09 (422)
        const failPublishRes = await app.request(`/api/v1/levels/${levelId}/publish`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${aliceToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ visibility: 'public' }),
        });
        expect(failPublishRes.status).toBe(422);
        expect(ApiErrorResponseSchema.parse(await failPublishRes.json()).error.code).toBe(
          'LEVEL_VALIDATION_FAILED',
        );

        // 4. Publish competitive level with valid verificationReplay -> verified + competitiveEnabled
        const publishReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'competitive', maxUndoCount: 10 },
          [{ type: 'move', direction: 'RIGHT' }],
          { levelVersionId: version2Id, executionTimeMs: 900 },
        );
        expect(publishReplay.engineRulesVersion).toBe('3.0.0');
        const publishRes = await app.request(`/api/v1/levels/${levelId}/publish`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${aliceToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            visibility: 'public',
            verificationReplay: publishReplay,
          }),
        });
        expect(publishRes.status).toBe(200);
        const published = PublishLevelResponseSchema.parse(await publishRes.json());
        expect(published.publishedVersionId).toBe(version2Id);
        expect(published.level.solvabilityStatus).toBe('verified');
        expect(published.level.competitiveEnabled).toBe(true);

        // 5. Start competitive attempt 1 (Bob) and submit 3-move gzip replay with spoofed executionTimeMs: 1
        const attempt1Res = await app.request(`/api/v1/levels/${levelId}/attempts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            levelVersionId: version2Id,
            mode: 'competitive',
          }),
        });
        expect(attempt1Res.status).toBe(201);
        const attempt1 = StartAttemptResponseSchema.parse(await attempt1Res.json());
        expect(attempt1.mode).toBe('competitive');
        expect(attempt1.maxUndoCount).toBe(10);

        harness.advanceMs(7_500);
        const threeMoveReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'competitive', maxUndoCount: 10 },
          [
            { type: 'move', direction: 'UP' },
            { type: 'move', direction: 'DOWN' },
            { type: 'move', direction: 'RIGHT' },
          ],
          { levelVersionId: version2Id, executionTimeMs: 1 },
        );
        const gzipBody = gzipSync(
          Buffer.from(
            JSON.stringify({ attemptId: attempt1.attemptId, replayPayload: threeMoveReplay }),
            'utf8',
          ),
        );
        const submit1Res = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
            'Content-Encoding': 'gzip',
          },
          body: gzipBody,
        });
        expect(submit1Res.status).toBe(201);
        const sol1 = SubmitSolutionResponseSchema.parse(await submit1Res.json());
        expect(sol1.moveCount).toBe(3);
        expect(sol1.durationMs).toBe(7_500);
        expect(sol1.improved).toBe(true);

        // 6. Reusing completed attemptId -> 409 CONFLICT
        const reuseRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            attemptId: attempt1.attemptId,
            replayPayload: threeMoveReplay,
          }),
        });
        expect(reuseRes.status).toBe(409);
        expect(ApiErrorResponseSchema.parse(await reuseRes.json()).error.code).toBe('CONFLICT');

        // 7. Start attempt 2 (Bob) to test anti-cheat rejections before worse submit
        const attempt2Res = await app.request(`/api/v1/levels/${levelId}/attempts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            levelVersionId: version2Id,
            mode: 'competitive',
          }),
        });
        expect(attempt2Res.status).toBe(201);
        const attempt2 = StartAttemptResponseSchema.parse(await attempt2Res.json());

        // 7a. Tampered stepHash -> 422 REPLAY_VERIFICATION_FAILED (STEP_HASH_MISMATCH)
        const tamperedHashes = [...threeMoveReplay.stepHashes];
        tamperedHashes[0] = flipLastHexChar(tamperedHashes[0]!);
        const tamperedRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            attemptId: attempt2.attemptId,
            replayPayload: { ...threeMoveReplay, stepHashes: tamperedHashes },
          }),
        });
        expect(tamperedRes.status).toBe(422);
        const tamperedErr = ApiErrorResponseSchema.parse(await tamperedRes.json());
        expect(tamperedErr.error.code).toBe('REPLAY_VERIFICATION_FAILED');
        expect(tamperedErr.error.details?.['reason']).toBe('STEP_HASH_MISMATCH');

        // 7b. Unsolved replay -> 422 REPLAY_VERIFICATION_FAILED (REPLAY_NOT_SOLVED)
        const unsolvedReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'competitive', maxUndoCount: 10 },
          [{ type: 'move', direction: 'UP' }],
          { levelVersionId: version2Id, executionTimeMs: 500 },
        );
        const unsolvedRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            attemptId: attempt2.attemptId,
            replayPayload: unsolvedReplay,
          }),
        });
        expect(unsolvedRes.status).toBe(422);
        const unsolvedErr = ApiErrorResponseSchema.parse(await unsolvedRes.json());
        expect(unsolvedErr.error.code).toBe('REPLAY_VERIFICATION_FAILED');
        expect(unsolvedErr.error.details?.['reason']).toBe('REPLAY_NOT_SOLVED');

        // 7c. Normal-mode replay submitted to competitive attempt -> 422 MODE_CONFIG_MISMATCH
        const normalReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'normal' },
          [{ type: 'move', direction: 'RIGHT' }],
          { levelVersionId: version2Id, executionTimeMs: 500 },
        );
        const modeMismatchRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            attemptId: attempt2.attemptId,
            replayPayload: normalReplay,
          }),
        });
        expect(modeMismatchRes.status).toBe(422);
        const mismatchErr = ApiErrorResponseSchema.parse(await modeMismatchRes.json());
        expect(mismatchErr.error.code).toBe('REPLAY_VERIFICATION_FAILED');
        expect(mismatchErr.error.details?.['reason']).toBe('MODE_CONFIG_MISMATCH');

        // 8. DB-02 worse solution (plain JSON, 5 moves): preserves solutionId, improved=false
        harness.advanceMs(9_000);
        const fiveMoveReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'competitive', maxUndoCount: 10 },
          [
            { type: 'move', direction: 'UP' },
            { type: 'move', direction: 'DOWN' },
            { type: 'move', direction: 'UP' },
            { type: 'move', direction: 'DOWN' },
            { type: 'move', direction: 'RIGHT' },
          ],
          { levelVersionId: version2Id, executionTimeMs: 1 },
        );
        const worseRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            attemptId: attempt2.attemptId,
            replayPayload: fiveMoveReplay,
          }),
        });
        expect(worseRes.status).toBe(201);
        const worseSol = SubmitSolutionResponseSchema.parse(await worseRes.json());
        expect(worseSol.solutionId).toBe(sol1.solutionId);
        expect(worseSol.improved).toBe(false);

        const storedAfterWorseRes = await app.request(`/api/v1/solutions/${sol1.solutionId}/replay`);
        expect(storedAfterWorseRes.status).toBe(200);
        const storedAfterWorse = ReplayResponseSchema.parse(await storedAfterWorseRes.json());
        expect(storedAfterWorse.moveCount).toBe(3);
        expect(storedAfterWorse.durationMs).toBe(7_500);

        // 9. DB-02 better solution via Content-Encoding: zstd (1 move, 2500ms): preserves solutionId, improved=true
        const attempt3Res = await app.request(`/api/v1/levels/${levelId}/attempts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            levelVersionId: version2Id,
            mode: 'competitive',
          }),
        });
        expect(attempt3Res.status).toBe(201);
        const attempt3 = StartAttemptResponseSchema.parse(await attempt3Res.json());

        harness.advanceMs(2_500);
        const oneMoveReplay = buildReplayFromInputs(
          updatedDef,
          { mode: 'competitive', maxUndoCount: 10 },
          [{ type: 'move', direction: 'RIGHT' }],
          { levelVersionId: version2Id, executionTimeMs: 1 },
        );
        const zstdBody = zstdCompressSync(
          Buffer.from(
            JSON.stringify({ attemptId: attempt3.attemptId, replayPayload: oneMoveReplay }),
            'utf8',
          ),
        );
        const betterRes = await app.request(`/api/v1/levels/${levelId}/solutions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bobToken}`,
            'Content-Type': 'application/json',
            'Content-Encoding': 'zstd',
          },
          body: zstdBody,
        });
        expect(betterRes.status).toBe(201);
        const betterSol = SubmitSolutionResponseSchema.parse(await betterRes.json());
        expect(betterSol.solutionId).toBe(sol1.solutionId);
        expect(betterSol.improved).toBe(true);
        expect(betterSol.moveCount).toBe(1);
        expect(betterSol.durationMs).toBe(2_500);

        // 10. GET /solutions/:id/replay returns valid ReplayPayload verifiable with verifyReplay
        const replayRes = await app.request(`/api/v1/solutions/${sol1.solutionId}/replay`);
        expect(replayRes.status).toBe(200);
        const loadedReplay = ReplayResponseSchema.parse(await replayRes.json());
        expect(loadedReplay.moveCount).toBe(1);
        expect(loadedReplay.durationMs).toBe(2_500);
        const verified = verifyReplay(updatedDef, loadedReplay.replayPayload, {
          expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
        });
        expect(verified.valid).toBe(true);
        if (!verified.valid) {
          throw new Error(`Expected valid replay verification, got ${verified.reason}`);
        }
        expect(verified.solved).toBe(true);

        // Verify leaderboard contains Bob #1 before archiving
        const lbBeforeRes = await app.request(`/api/v1/levels/${levelId}/leaderboard`);
        expect(lbBeforeRes.status).toBe(200);
        const lbBefore = LeaderboardPageSchema.parse(await lbBeforeRes.json());
        expect(lbBefore.items).toHaveLength(1);
        expect(lbBefore.items[0]?.solutionId).toBe(sol1.solutionId);
      } finally {
        // 11. DB-03 Archive published level with versions & solutions
        const archiveRes = await app.request(`/api/v1/levels/${levelId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${aliceToken}` },
        });
        expect(archiveRes.status).toBe(200);
        const archived = ArchiveLevelResponseSchema.parse(await archiveRes.json());
        expect(archived.archived).toBe(true);
        expect(archived.deleted).toBe(false);
        expect(archived.archivedAt).not.toBeNull();
      }

      // 12. Archived level is hidden from GET /levels and public leaderboard, while owner retains replay access
      const publicLevelsRes = await app.request('/api/v1/levels?limit=100');
      expect(publicLevelsRes.status).toBe(200);
      const publicLevels = LevelsPageSchema.parse(await publicLevelsRes.json());
      expect(publicLevels.items.some((l) => l.id === levelId)).toBe(false);

      const lbAfterCarolRes = await app.request(`/api/v1/levels/${levelId}/leaderboard`, {
        headers: { Authorization: `Bearer ${carolToken}` },
      });
      expect(lbAfterCarolRes.status).toBe(403);

      // Historical replay on archived level remains accessible to its owner (Bob), hidden from third parties (Carol)
      const ownerReplayRes = await app.request(`/api/v1/solutions/${SEED_IDS.solution4BobArchivedId}/replay`, {
        headers: { Authorization: `Bearer ${bobToken}` },
      });
      expect(ownerReplayRes.status).toBe(200);

      const thirdPartyReplayRes = await app.request(
        `/api/v1/solutions/${SEED_IDS.solution4BobArchivedId}/replay`,
        {
          headers: { Authorization: `Bearer ${carolToken}` },
        },
      );
      expect(thirdPartyReplayRes.status).toBe(403);
    });
  });
}
