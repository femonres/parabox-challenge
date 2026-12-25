import { describe, expect, it } from 'vitest';
import { LevelDefinitionSchema, type EntityDefinition } from '@parabox/shared';
import {
  buildReplayFromInputs,
  computeStateHash,
  createInitialState,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import {
  DEFAULT_LEVEL_TIME_LIMIT_MS,
  DEFAULT_MAX_HISTORY,
  applyEditorCommand,
  canRedoEditor,
  canUndoEditor,
  createBlankLevel,
  createEditorDocument,
  createGateTile,
  createIceTile,
  createOneWayTile,
  createPressurePlateTile,
  createStarterTemplates,
  markEditorClean,
  redoEditor,
  solveLevelBfs,
  undoEditor,
} from '../index.js';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

describe('createBlankLevel and createStarterTemplates (v3.0.0)', () => {
  it('creates a valid 5x5 v3 blank level with required box + player goals and 1-move solvability', () => {
    const level = createBlankLevel();
    expect(LevelDefinitionSchema.safeParse(level).success).toBe(true);
    expect(level.levelSchemaVersion).toBe(3);
    expect(level.defaultTimeLimitMs).toBe(DEFAULT_LEVEL_TIME_LIMIT_MS);
    expect(level.category).toBe('community');
    expect(level.solvabilityStatus).toBe('unverified');
    expect(level.spaces).toHaveLength(1);
    expect(level.spaces[0]?.width).toBe(5);
    expect(level.spaces[0]?.height).toBe(5);
    expect(level.entities.filter((e) => e.kind === 'player')).toHaveLength(1);
    expect(level.entities.filter((e) => e.kind === 'solid_box')).toHaveLength(1);
    expect(level.spaces[0]?.goals.filter((g) => g.kind === 'box' && g.required)).toHaveLength(1);
    expect(level.spaces[0]?.goals.filter((g) => g.kind === 'player' && g.required)).toHaveLength(1);

    const validation = validateLevel(level);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.warnings).toEqual([]);

    const replay = buildReplayFromInputs(level, { mode: 'normal' }, [
      { type: 'move', direction: 'RIGHT' },
    ]);
    expect(verifyReplay(level, replay)).toMatchObject({ valid: true, solved: true });
  });

  it('supports custom dimensions and metadata in createBlankLevel', () => {
    const small = createBlankLevel({
      levelId: 'custom-1',
      title: 'Tiny Grid',
      rootSpaceId: 'main',
      width: 3,
      height: 3,
      category: 'official',
      defaultTimeLimitMs: 90_000,
    });
    expect(LevelDefinitionSchema.safeParse(small).success).toBe(true);
    expect(validateLevel(small).valid).toBe(true);
    expect(small.rootSpaceId).toBe('main');
    expect(small.defaultTimeLimitMs).toBe(90_000);
    expect(small.category).toBe('official');

    const narrow = createBlankLevel({ width: 1, height: 3 });
    expect(validateLevel(narrow).valid).toBe(true);
  });

  it('provides 6 valid, warning-free, solvable v3 starter templates including flip_swap_tiles and infinity_epsilon', () => {
    const templates = createStarterTemplates();
    expect(templates.map((t) => t.id)).toEqual([
      'basic_push',
      'multi_opening_swallow',
      'recursive_container',
      'shared_space',
      'flip_swap_tiles',
      'infinity_epsilon',
    ]);

    for (const tpl of templates) {
      expect(LevelDefinitionSchema.safeParse(tpl.level).success).toBe(true);
      const validation = validateLevel(tpl.level);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
      expect(validation.warnings).toEqual([]);
    }

    const basic = templates[0]!;
    expect(
      verifyReplay(
        basic.level,
        buildReplayFromInputs(basic.level, { mode: 'normal' }, [
          { type: 'move', direction: 'RIGHT' },
        ]),
      ),
    ).toMatchObject({ valid: true, solved: true });

    // multi_opening_swallow: swallow RIGHT, enter RIGHT, move RIGHT, move UP, step onto (1,0), exit lateral gap (1,0) UP -> (2,1)
    const multi = templates[1]!;
    const multiReplay = buildReplayFromInputs(multi.level, { mode: 'normal' }, [
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'UP' },
      { type: 'move', direction: 'UP' },
      { type: 'move', direction: 'UP' },
    ]);
    expect(verifyReplay(multi.level, multiReplay)).toMatchObject({ valid: true, solved: true });

    const recursive = templates[2]!;
    expect(validateLevel(recursive.level).metrics.cyclicSpaceIds).toEqual(['inner']);
    expect(
      verifyReplay(
        recursive.level,
        buildReplayFromInputs(recursive.level, { mode: 'normal' }, [
          { type: 'move', direction: 'RIGHT' },
          { type: 'move', direction: 'RIGHT' },
          { type: 'move', direction: 'RIGHT' },
        ]),
      ),
    ).toMatchObject({ valid: true, solved: true });

    const shared = templates[3]!;
    const sharedRefs = shared.level.entities.filter(
      (e) =>
        (e.kind === 'container_box' || e.kind === 'recursive_box') &&
        e.targetSpaceId === 'shared',
    );
    expect(sharedRefs).toHaveLength(2);
    expect(
      verifyReplay(
        shared.level,
        buildReplayFromInputs(shared.level, { mode: 'normal' }, [
          { type: 'move', direction: 'RIGHT' },
          { type: 'move', direction: 'RIGHT' },
          { type: 'move', direction: 'RIGHT' },
        ]),
      ),
    ).toMatchObject({ valid: true, solved: true });

    const flipSwap = templates[4]!;
    const flipSolve = solveLevelBfs(flipSwap.level, { mode: 'normal' });
    expect(flipSolve.solved).toBe(true);
    if (flipSolve.solved) {
      expect(flipSolve.portalTransitions).toBeGreaterThanOrEqual(1);
      expect(
        verifyReplay(flipSwap.level, buildReplayFromInputs(flipSwap.level, { mode: 'normal' }, flipSolve.inputs)),
      ).toMatchObject({ valid: true, solved: true });
    }

    const infEps = templates[5]!;
    const infSolve = solveLevelBfs(infEps.level, { mode: 'normal' });
    expect(infSolve.solved).toBe(true);
    if (infSolve.solved) {
      expect(
        verifyReplay(infEps.level, buildReplayFromInputs(infEps.level, { mode: 'normal' }, infSolve.inputs)),
      ).toMatchObject({ valid: true, solved: true });
    }
  });
});

describe('EditorDocument v3 commands, immutability, and undo/redo', () => {
  it('applies commands purely without mutating frozen prior documents', () => {
    const doc0 = deepFreeze(createEditorDocument());
    expect(doc0.maxHistory).toBe(DEFAULT_MAX_HISTORY);
    expect(doc0.dirty).toBe(false);
    expect(canUndoEditor(doc0)).toBe(false);
    expect(canRedoEditor(doc0)).toBe(false);

    const r1 = applyEditorCommand(doc0, {
      type: 'update_metadata',
      title: 'Renamed Puzzle',
      category: 'official',
      solvabilityStatus: 'author_tested',
      defaultTimeLimitMs: 120_000,
      limits: { maxContainmentDepth: 8 },
    });
    expect(r1.ok).toBe(true);
    deepFreeze(r1.document);
    expect(doc0.level.title).toBe('Untitled Level');
    expect(r1.document.level.title).toBe('Renamed Puzzle');
    expect(r1.document.level.category).toBe('official');
    expect(r1.document.level.limits?.maxContainmentDepth).toBe(8);
    expect(r1.document.dirty).toBe(true);

    const badMeta = applyEditorCommand(r1.document, { type: 'update_metadata', title: '   ' });
    expect(badMeta.ok).toBe(false);
    expect(badMeta.document).toBe(r1.document);

    const clean = markEditorClean(r1.document);
    expect(clean.dirty).toBe(false);
    expect(markEditorClean(clean)).toBe(clean);
  });

  it('supports set_space_theme_color without changing logical stateHash (GR-12)', () => {
    const doc0 = deepFreeze(createEditorDocument());
    const init0 = createInitialState(doc0.level, { mode: 'normal' });
    expect(init0.ok).toBe(true);
    if (!init0.ok) return;

    const colored = applyEditorCommand(doc0, {
      type: 'set_space_theme_color',
      spaceId: 'root',
      themeColor: 'amber',
    });
    expect(colored.ok).toBe(true);
    expect(colored.document.level.spaces[0]?.themeColor).toBe('amber');
    expect(colored.document.dirty).toBe(true);

    const init1 = createInitialState(colored.document.level, { mode: 'normal' });
    expect(init1.ok).toBe(true);
    if (!init1.ok) return;
    expect(computeStateHash(init1.state)).toBe(computeStateHash(init0.state));

    // No-op when setting same themeColor
    const noop = applyEditorCommand(colored.document, {
      type: 'set_space_theme_color',
      spaceId: 'root',
      themeColor: 'amber',
    });
    expect(noop.ok).toBe(true);
    expect(noop.document).toBe(colored.document);

    // Clear with null
    const cleared = applyEditorCommand(colored.document, {
      type: 'set_space_theme_color',
      spaceId: 'root',
      themeColor: null,
    });
    expect(cleared.ok).toBe(true);
    expect(cleared.document.level.spaces[0]?.themeColor).toBeNull();

    // Unknown space / invalid color rejected
    expect(
      applyEditorCommand(doc0, {
        type: 'set_space_theme_color',
        spaceId: 'missing',
        themeColor: 'red',
      }).ok,
    ).toBe(false);
    expect(
      applyEditorCommand(doc0, {
        type: 'set_space_theme_color',
        spaceId: 'root',
        themeColor: '',
      }).ok,
    ).toBe(false);
  });

  it('manages spaces: add, select, resize with clipping & player relocation, remove semantics', () => {
    let doc = deepFreeze(createEditorDocument());

    expect(
      applyEditorCommand(doc, { type: 'add_space', spaceId: '   ', width: 5, height: 5 }).ok,
    ).toBe(false);
    expect(
      applyEditorCommand(doc, { type: 'add_space', spaceId: 'root', width: 5, height: 5 }).ok,
    ).toBe(false);
    expect(
      applyEditorCommand(doc, { type: 'add_space', spaceId: 'bad', width: 33, height: 5 }).ok,
    ).toBe(false);

    const addRes = applyEditorCommand(doc, {
      type: 'add_space',
      spaceId: 'sub',
      width: 5,
      height: 5,
    });
    expect(addRes.ok).toBe(true);
    doc = deepFreeze(addRes.document);
    expect(doc.selectedSpaceId).toBe('sub');
    const historyAfterAdd = doc.past.length;

    const cleanDoc = deepFreeze(markEditorClean(doc));
    const selRes = applyEditorCommand(cleanDoc, { type: 'select_space', spaceId: 'root' });
    expect(selRes.ok).toBe(true);
    expect(selRes.document.selectedSpaceId).toBe('root');
    expect(selRes.document.past.length).toBe(historyAfterAdd);
    expect(selRes.document.dirty).toBe(false);
    expect(applyEditorCommand(cleanDoc, { type: 'select_space', spaceId: 'nope' }).ok).toBe(false);

    doc = deepFreeze(selRes.document);
    const placeContainer = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'cont-1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 4, y: 4 },
        instanceId: 'inst-1',
        targetSpaceId: 'sub',
        color: null,
      },
    });
    expect(placeContainer.ok).toBe(true);
    doc = deepFreeze(placeContainer.document);

    const placeInnerBox = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'inner-box',
        kind: 'solid_box',
        spaceId: 'sub',
        position: { x: 2, y: 2 },
      },
    });
    expect(placeInnerBox.ok).toBe(true);
    doc = deepFreeze(placeInnerBox.document);

    expect(applyEditorCommand(doc, { type: 'remove_space', spaceId: 'root' }).ok).toBe(false);

    const selSub = applyEditorCommand(doc, { type: 'select_space', spaceId: 'sub' }).document;
    const remRes = applyEditorCommand(deepFreeze(selSub), {
      type: 'remove_space',
      spaceId: 'sub',
    });
    expect(remRes.ok).toBe(true);
    expect(remRes.document.selectedSpaceId).toBe('root');
    expect(remRes.document.level.spaces.map((s) => s.spaceId)).toEqual(['root']);
    expect(remRes.document.level.entities.some((e) => e.entityId === 'inner-box')).toBe(false);
    expect(remRes.document.level.entities.some((e) => e.entityId === 'cont-1')).toBe(true);

    const validationAfterRemove = validateLevel(remRes.document.level);
    expect(validationAfterRemove.valid).toBe(false);
    expect(validationAfterRemove.errors.some((e) => e.code === 'INVALID_SPACE_REFERENCE')).toBe(
      true,
    );

    const movedPlayer = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'player-new',
        kind: 'player',
        spaceId: 'sub',
        position: { x: 0, y: 0 },
      },
    });
    expect(movedPlayer.ok).toBe(true);
    expect(movedPlayer.document.level.entities.filter((e) => e.kind === 'player')).toHaveLength(1);
    expect(
      applyEditorCommand(deepFreeze(movedPlayer.document), { type: 'remove_space', spaceId: 'sub' })
        .ok,
    ).toBe(false);
  });

  it('resize_space clips out-of-bounds items, relocates sole player, and rejects when full', () => {
    let doc = createEditorDocument();
    doc = applyEditorCommand(doc, {
      type: 'set_wall',
      spaceId: 'root',
      position: { x: 4, y: 4 },
      present: true,
    }).document;
    doc = applyEditorCommand(doc, {
      type: 'upsert_special_tile',
      spaceId: 'root',
      tile: {
        tileId: 'tile-far',
        position: { x: 4, y: 3 },
        tileType: 'marker',
        config: { note: 'clip-me' },
      },
    }).document;
    doc = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'player-1',
        kind: 'player',
        spaceId: 'root',
        position: { x: 4, y: 2 },
      },
    }).document;
    deepFreeze(doc);

    const resized = applyEditorCommand(doc, {
      type: 'resize_space',
      spaceId: 'root',
      width: 2,
      height: 2,
    });
    expect(resized.ok).toBe(true);
    const root = resized.document.level.spaces[0]!;
    expect(root.width).toBe(2);
    expect(root.height).toBe(2);
    expect(root.walls).toEqual([]);
    expect(root.goals).toEqual([]);
    expect(root.specialTiles).toEqual([]);
    const player = resized.document.level.entities.find((e) => e.kind === 'player')!;
    expect(player.position).toEqual({ x: 1, y: 1 });
    expect(resized.document.level.entities.some((e) => e.entityId === 'box-1')).toBe(false);

    const walled = applyEditorCommand(resized.document, {
      type: 'set_wall',
      spaceId: 'root',
      position: { x: 0, y: 0 },
      present: true,
    }).document;
    const failedResize = applyEditorCommand(deepFreeze(walled), {
      type: 'resize_space',
      spaceId: 'root',
      width: 1,
      height: 1,
    });
    expect(failedResize.ok).toBe(false);
    expect(failedResize.document).toBe(walled);
  });

  it('handles walls, goals, specialTiles, entities, container immovable props, initial stack, and replace_level', () => {
    let doc = createEditorDocument();

    expect(
      applyEditorCommand(doc, {
        type: 'set_wall',
        spaceId: 'root',
        position: { x: 1, y: 2 },
        present: true,
      }).ok,
    ).toBe(false);

    doc = applyEditorCommand(doc, {
      type: 'set_wall',
      spaceId: 'root',
      position: { x: 2, y: 2 },
      present: true,
    }).document;
    expect(doc.level.entities.some((e) => e.entityId === 'box-1')).toBe(false);

    const noopWall = applyEditorCommand(doc, {
      type: 'set_wall',
      spaceId: 'root',
      position: { x: 2, y: 2 },
      present: true,
    });
    expect(noopWall.ok).toBe(true);
    expect(noopWall.document).toBe(doc);

    doc = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'cont-1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
        instanceId: 'inst-1',
        targetSpaceId: 'root',
        color: null,
      },
    }).document;
    expect(doc.level.spaces[0]?.walls).toEqual([]);

    expect(
      applyEditorCommand(doc, {
        type: 'upsert_entity',
        entity: {
          entityId: 'box-overlap',
          kind: 'solid_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
        },
      }).ok,
    ).toBe(false);

    expect(
      applyEditorCommand(doc, {
        type: 'upsert_entity',
        entity: {
          entityId: 'cont-dup',
          kind: 'recursive_box',
          spaceId: 'root',
          position: { x: 0, y: 0 },
          instanceId: 'inst-1',
          targetSpaceId: 'root',
          color: 'red',
        },
      }).ok,
    ).toBe(false);

    expect(applyEditorCommand(doc, { type: 'remove_entity', entityId: 'player-1' }).ok).toBe(false);
    expect(
      applyEditorCommand(doc, {
        type: 'upsert_entity',
        entity: {
          entityId: 'player-1',
          kind: 'solid_box',
          spaceId: 'root',
          position: { x: 1, y: 2 },
        },
      }).ok,
    ).toBe(false);

    // update_container_props v3 (kind, color, immovable, flipH, flipV, infinity_box, epsilon_box)
    const updCont = applyEditorCommand(doc, {
      type: 'update_container_props',
      entityId: 'cont-1',
      kind: 'recursive_box',
      color: 'green',
      immovable: true,
      flipH: true,
      flipV: false,
    });
    expect(updCont.ok).toBe(true);
    doc = updCont.document;
    const cont = doc.level.entities.find((e) => e.entityId === 'cont-1') as Extract<
      EntityDefinition,
      { kind: 'recursive_box' }
    >;
    expect(cont.kind).toBe('recursive_box');
    expect(cont.color).toBe('green');
    expect(cont.immovable).toBe(true);
    expect(cont.flipH).toBe(true);
    expect(cont.flipV).toBe(false);

    // Switch to infinity_box, then epsilon_box (strips targetSpaceId), then reject invalid transition without targetSpaceId
    const toInf = applyEditorCommand(doc, {
      type: 'update_container_props',
      entityId: 'cont-1',
      kind: 'infinity_box',
    });
    expect(toInf.ok).toBe(true);
    doc = toInf.document;

    const toEpsBad = applyEditorCommand(doc, {
      type: 'update_container_props',
      entityId: 'cont-1',
      kind: 'epsilon_box',
      targetSpaceId: 'root',
    });
    expect(toEpsBad.ok).toBe(false);

    const toEps = applyEditorCommand(doc, {
      type: 'update_container_props',
      entityId: 'cont-1',
      kind: 'epsilon_box',
    });
    expect(toEps.ok).toBe(true);
    doc = toEps.document;
    const epsEntity = doc.level.entities.find((e) => e.entityId === 'cont-1')!;
    expect(epsEntity.kind).toBe('epsilon_box');
    expect('targetSpaceId' in epsEntity).toBe(false);

    expect(
      applyEditorCommand(doc, {
        type: 'update_container_props',
        entityId: 'cont-1',
        kind: 'container_box',
      }).ok,
    ).toBe(false);

    const backToCont = applyEditorCommand(doc, {
      type: 'update_container_props',
      entityId: 'cont-1',
      kind: 'recursive_box',
      targetSpaceId: 'root',
    });
    expect(backToCont.ok).toBe(true);
    doc = backToCont.document;

    // Special tile preset helpers + swap_box entity support
    const withSwap = applyEditorCommand(doc, {
      type: 'upsert_entity',
      entity: {
        entityId: 'swap-1',
        kind: 'swap_box',
        spaceId: 'root',
        position: { x: 0, y: 1 },
        color: 'amber',
      },
    });
    expect(withSwap.ok).toBe(true);
    expect(createPressurePlateTile('p', { x: 0, y: 0 }, 'c').tileType).toBe('pressure_plate');
    expect(createGateTile('g', { x: 1, y: 0 }, 'c', true).config).toEqual({
      channel: 'c',
      inverted: true,
    });
    expect(createOneWayTile('o', { x: 2, y: 0 }, 'RIGHT').config).toEqual({ direction: 'RIGHT' });
    expect(createIceTile('i', { x: 3, y: 0 }).tileType).toBe('ice');

    expect(
      applyEditorCommand(doc, {
        type: 'update_container_props',
        entityId: 'player-1',
        color: 'red',
      }).ok,
    ).toBe(false);

    // set_entity_initial_stack preserves immovable/flipH/flipV on container when stripped
    doc = applyEditorCommand(doc, {
      type: 'set_entity_initial_stack',
      entityId: 'cont-1',
      initialContainmentStack: ['inst-1'],
    }).document;
    expect(
      doc.level.entities.find((e) => e.entityId === 'cont-1')?.initialContainmentStack,
    ).toEqual(['inst-1']);
    doc = applyEditorCommand(doc, {
      type: 'set_entity_initial_stack',
      entityId: 'cont-1',
      initialContainmentStack: [],
    }).document;
    const stripped = doc.level.entities.find((e) => e.entityId === 'cont-1') as Extract<
      EntityDefinition,
      { kind: 'recursive_box' }
    >;
    expect('initialContainmentStack' in stripped).toBe(false);
    expect(stripped.immovable).toBe(true);
    expect(stripped.flipH).toBe(true);
    expect(stripped.flipV).toBe(false);

    // upsert_goal & remove_goal
    doc = applyEditorCommand(doc, {
      type: 'upsert_goal',
      spaceId: 'root',
      goal: {
        goalId: 'goal-2',
        position: { x: 0, y: 0 },
        kind: 'colored',
        requiredColor: 'green',
        required: false,
      },
    }).document;
    expect(doc.level.spaces[0]?.goals).toHaveLength(2);
    expect(
      applyEditorCommand(doc, {
        type: 'upsert_goal',
        spaceId: 'root',
        goal: {
          goalId: 'goal-bad',
          position: { x: 0, y: 1 },
          kind: 'colored',
          requiredColor: null,
          required: false,
        },
      }).ok,
    ).toBe(false);
    doc = applyEditorCommand(doc, {
      type: 'remove_goal',
      spaceId: 'root',
      goalId: 'goal-2',
    }).document;
    expect(doc.level.spaces[0]?.goals).toHaveLength(1);

    // upsert_special_tile & remove_special_tile
    const mutableCfg = { enabled: true };
    doc = applyEditorCommand(doc, {
      type: 'upsert_special_tile',
      spaceId: 'root',
      tile: {
        tileId: 'tile-1',
        position: { x: 0, y: 0 },
        tileType: 'ice',
        config: mutableCfg,
      },
    }).document;
    mutableCfg.enabled = false;
    expect(doc.level.spaces[0]?.specialTiles[0]?.config).toEqual({ enabled: true });
    doc = applyEditorCommand(doc, {
      type: 'remove_special_tile',
      spaceId: 'root',
      tileId: 'tile-1',
    }).document;
    expect(doc.level.spaces[0]?.specialTiles).toEqual([]);

    const sharedTpl = createStarterTemplates()[3]!.level;
    const replaced = applyEditorCommand(doc, { type: 'replace_level', level: sharedTpl });
    expect(replaced.ok).toBe(true);
    expect(replaced.document.level.levelId).toBe(sharedTpl.levelId);
    expect(applyEditorCommand(doc, { type: 'remove_entity', entityId: 'cont-1' }).ok).toBe(true);
  });

  it('supports undo/redo, clears future on branch edit, and enforces maxHistory cap', () => {
    let doc = createEditorDocument(undefined, { maxHistory: 3 });

    for (let i = 1; i <= 5; i += 1) {
      const res = applyEditorCommand(doc, {
        type: 'update_metadata',
        title: `Step ${i}`,
      });
      expect(res.ok).toBe(true);
      doc = res.document;
    }

    expect(doc.level.title).toBe('Step 5');
    expect(doc.past).toHaveLength(3);
    expect(canUndoEditor(doc)).toBe(true);

    const u1 = undoEditor(doc);
    expect(u1.level.title).toBe('Step 4');
    const u2 = undoEditor(u1);
    expect(u2.level.title).toBe('Step 3');
    const u3 = undoEditor(u2);
    expect(u3.level.title).toBe('Step 2');
    expect(canUndoEditor(u3)).toBe(false);
    expect(undoEditor(u3)).toBe(u3);
    expect(canRedoEditor(u3)).toBe(true);

    const r1 = redoEditor(u3);
    expect(r1.level.title).toBe('Step 3');

    const branch = applyEditorCommand(r1, {
      type: 'update_metadata',
      title: 'Branch',
    }).document;
    expect(canRedoEditor(branch)).toBe(false);
    expect(redoEditor(branch)).toBe(branch);
  });
});
