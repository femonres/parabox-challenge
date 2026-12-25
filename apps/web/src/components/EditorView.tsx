import { useEffect, useMemo, useState } from 'react';
import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type ColorId,
  type Direction,
  type EntityDefinition,
  type GoalDefinition,
  type LevelCategory,
  type LevelDefinition,
  type LevelVisibility,
  type ReplayPayload,
  type SpaceDefinition,
} from '@parabox/shared';
import { DIRECTIONS, inspectSpaceOpenings, isContainerKind } from '@parabox/game-engine';
import {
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
  deserializeLevel,
  generateProceduralLevel,
  markEditorClean,
  redoEditor,
  serializeLevel,
  suggestCentralOpeningCells,
  undoEditor,
  validateForPublish,
  type EditorCommand,
  type EditorDocument,
} from '@parabox/level-editor';
import { formatApiError, type ParaboxApiClient } from '../api/paraboxApiClient';
import { COLOR_PALETTE, resolveColorSwatch, SPACE_THEME_OPTIONS } from '../phaser/palette';

export type EditorTool =
  | 'select'
  | 'wall'
  | 'erase'
  | 'player'
  | 'solid_box'
  | 'colored_box'
  | 'swap_box'
  | 'container_box'
  | 'recursive_box'
  | 'infinity_box'
  | 'epsilon_box'
  | 'goal_box'
  | 'goal_colored'
  | 'goal_player'
  | 'special_tile';

export type SpecialTilePreset = 'pressure_plate' | 'gate' | 'gate_inverted' | 'one_way' | 'ice';

interface ToolOption {
  readonly id: EditorTool;
  readonly label: string;
  readonly short: string;
}

const EDITOR_TOOLS: ReadonlyArray<ToolOption> = [
  { id: 'select', label: 'Select / Inspect', short: 'Sel' },
  { id: 'wall', label: 'Wall', short: 'Wall' },
  { id: 'erase', label: 'Erase Cell', short: 'Clr' },
  { id: 'player', label: 'Player', short: 'Ply' },
  { id: 'solid_box', label: 'Solid Box', short: 'Box' },
  { id: 'colored_box', label: 'Colored Box', short: 'ClrBox' },
  { id: 'swap_box', label: 'Swap Box', short: '⇄Swp' },
  { id: 'container_box', label: 'Container Box', short: 'Cont' },
  { id: 'recursive_box', label: 'Recursive Box', short: '↻Rec' },
  { id: 'infinity_box', label: 'Infinity Box (∞)', short: '∞Inf' },
  { id: 'epsilon_box', label: 'Epsilon Box (ε)', short: 'εEps' },
  { id: 'goal_box', label: 'Box Goal', short: 'G:Box' },
  { id: 'goal_colored', label: 'Colored Goal', short: 'G:Clr' },
  { id: 'goal_player', label: 'Player Goal', short: 'G:Ply' },
  { id: 'special_tile', label: 'Special Tile', short: 'Tile' },
] as const;

const GR09_RULES: ReadonlyArray<{ readonly rule: 1 | 2 | 3 | 4 | 5 | 6 | 7; readonly label: string }> = [
  { rule: 1, label: 'Exactly one initial player' },
  { rule: 2, label: 'Valid space & stack references' },
  { rule: 3, label: 'Unique IDs & no cell collisions' },
  { rule: 4, label: 'Real open perimeter cells on containers (v3)' },
  { rule: 5, label: 'Exactly 1 required Player Goal & valid box goals (GR-07)' },
  { rule: 6, label: 'Containment depth & limits compliance' },
  { rule: 7, label: 'Deterministic load & dry-run execution' },
];

export interface EditorViewProps {
  readonly document: EditorDocument;
  readonly onDocumentChange: (nextDoc: EditorDocument, invalidateReplay?: boolean) => void;
  readonly verificationReplay: ReplayPayload | null;
  readonly onAttachVerificationReplay: (replay: ReplayPayload) => void;
  readonly onClearVerificationReplay: () => void;
  readonly onLaunchPlaytest: (level: LevelDefinition) => void;
  readonly onOpenReplay: (level: LevelDefinition, replay: ReplayPayload, label: string) => void;
  readonly apiClient: ParaboxApiClient;
}

function nextUniqueId(prefix: string, existing: ReadonlySet<string>): string {
  let index = 1;
  while (existing.has(`${prefix}-${index}`)) {
    index += 1;
  }
  return `${prefix}-${index}`;
}

function collectEntityIds(level: LevelDefinition): Set<string> {
  return new Set(level.entities.map((e) => e.entityId));
}

type AnyContainerEntity = Extract<
  EntityDefinition,
  { kind: 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box' }
>;

function isContainerEntity(entity: EntityDefinition): entity is AnyContainerEntity {
  return isContainerKind(entity.kind);
}

function collectInstanceIds(level: LevelDefinition): Set<string> {
  const ids = new Set<string>();
  for (const entity of level.entities) {
    if (isContainerEntity(entity)) {
      ids.add(entity.instanceId);
    }
  }
  return ids;
}

function collectGoalIds(level: LevelDefinition): Set<string> {
  const ids = new Set<string>();
  for (const space of level.spaces) {
    for (const goal of space.goals) {
      ids.add(goal.goalId);
    }
  }
  return ids;
}

function collectTileIds(level: LevelDefinition): Set<string> {
  const ids = new Set<string>();
  for (const space of level.spaces) {
    for (const tile of space.specialTiles) {
      ids.add(tile.tileId);
    }
  }
  return ids;
}

export function EditorView({
  document,
  onDocumentChange,
  verificationReplay,
  onAttachVerificationReplay,
  onClearVerificationReplay,
  onLaunchPlaytest,
  onOpenReplay,
  apiClient,
}: EditorViewProps) {
  const templates = useMemo(() => createStarterTemplates(), []);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('basic_push');
  const [activeTool, setActiveTool] = useState<EditorTool>('wall');
  const [activeColor, setActiveColor] = useState<ColorId>('blue');
  const [containerColor, setContainerColor] = useState<ColorId | ''>('');
  const [goalRequired, setGoalRequired] = useState<boolean>(true);
  const [tilePreset, setTilePreset] = useState<SpecialTilePreset>('pressure_plate');
  const [tileChannel, setTileChannel] = useState<string>('alpha');
  const [tileDirection, setTileDirection] = useState<Direction>('RIGHT');
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string>(document.level.title);
  const [newSpaceId, setNewSpaceId] = useState<string>('sub-1');
  const [jsonText, setJsonText] = useState<string>('');
  const [proceduralSeedCounter, setProceduralSeedCounter] = useState<number>(1);
  const [statusMessage, setStatusMessage] = useState<{
    readonly tone: 'info' | 'error' | 'success';
    readonly text: string;
  } | null>(null);
  const [markAuthorTested, setMarkAuthorTested] = useState<boolean>(false);
  const [manualValidationDocumented, setManualValidationDocumented] = useState<boolean>(false);
  const [publishVisibility, setPublishVisibility] = useState<LevelVisibility>('public');
  const [isPublishingApi, setIsPublishingApi] = useState<boolean>(false);
  const [apiPublishStatus, setApiPublishStatus] = useState<{
    readonly tone: 'info' | 'error' | 'success';
    readonly text: string;
  } | null>(null);

  const selectedSpace: SpaceDefinition =
    document.level.spaces.find((s) => s.spaceId === document.selectedSpaceId) ??
    document.level.spaces[0]!;

  const [widthDraft, setWidthDraft] = useState<string>(String(selectedSpace.width));
  const [heightDraft, setHeightDraft] = useState<string>(String(selectedSpace.height));

  useEffect(() => {
    setTitleDraft(document.level.title);
  }, [document.level.title]);

  useEffect(() => {
    setWidthDraft(String(selectedSpace.width));
    setHeightDraft(String(selectedSpace.height));
  }, [selectedSpace.spaceId, selectedSpace.width, selectedSpace.height]);

  const containerEntities = useMemo(
    () => document.level.entities.filter(isContainerEntity),
    [document.level.entities],
  );

  const inspectedEntity = useMemo(() => {
    if (selectedEntityId !== null) {
      const found = document.level.entities.find((e) => e.entityId === selectedEntityId);
      if (found) {
        return found;
      }
    }
    return containerEntities[0] ?? null;
  }, [document.level.entities, selectedEntityId, containerEntities]);

  const selectedSpaceOpeningSuggestions = useMemo(
    () => suggestCentralOpeningCells(selectedSpace),
    [selectedSpace],
  );

  const selectedSpacePerimeter = useMemo(
    () => inspectSpaceOpenings(selectedSpace),
    [selectedSpace],
  );

  const centralCellsByKey = useMemo(() => {
    const map = new Map<string, Direction[]>();
    for (const suggestion of selectedSpaceOpeningSuggestions) {
      if (suggestion.oddSide && suggestion.cell) {
        const key = `${suggestion.cell.x},${suggestion.cell.y}`;
        const list = map.get(key) ?? [];
        list.push(suggestion.side);
        map.set(key, list);
      }
    }
    return map;
  }, [selectedSpaceOpeningSuggestions]);

  const publishValidation = useMemo(
    () =>
      validateForPublish(document.level, {
        ...(verificationReplay !== null ? { verificationReplay } : {}),
        markAuthorTested,
        manualValidationDocumented,
      }),
    [document.level, verificationReplay, markAuthorTested, manualValidationDocumented],
  );

  const runCommand = (command: EditorCommand, invalidateReplay = true): boolean => {
    const res = applyEditorCommand(document, command);
    if (!res.ok) {
      setStatusMessage({ tone: 'error', text: res.error ?? 'Editor command rejected' });
      return false;
    }
    onDocumentChange(res.document, invalidateReplay);
    setStatusMessage(null);
    return true;
  };

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (templateId === 'blank') {
      const blank = createBlankLevel();
      onDocumentChange(createEditorDocument(blank), true);
      setSelectedEntityId(null);
      setStatusMessage({ tone: 'info', text: 'Loaded blank 5×5 v3 level.' });
      return;
    }
    const found = templates.find((t) => t.id === templateId);
    if (!found) {
      return;
    }
    onDocumentChange(createEditorDocument(found.level), true);
    setSelectedEntityId(null);
    setStatusMessage({ tone: 'info', text: `Loaded starter template "${found.name}".` });
  };

  const handleGenerateProceduralBase = () => {
    const seed = `editor-base-${proceduralSeedCounter}`;
    setProceduralSeedCounter((prev) => prev + 1);
    try {
      const generated = generateProceduralLevel({
        seed,
        difficulty: 'standard',
        title: `Procedural Base #${proceduralSeedCounter}`,
      });
      const res = applyEditorCommand(document, {
        type: 'replace_level',
        level: generated.level,
      });
      if (res.ok) {
        onDocumentChange(res.document, false);
        onAttachVerificationReplay(generated.verificationReplay);
        setSelectedEntityId(null);
        setStatusMessage({
          tone: 'success',
          text: `Generated certified procedural base (seed "${seed}", Par ${generated.parMoves} moves).`,
        });
      }
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleTitleChange = (value: string) => {
    setTitleDraft(value);
    if (value.trim().length > 0 && value.length <= 120) {
      runCommand({ type: 'update_metadata', title: value }, false);
    }
  };

  const handleCategoryChange = (category: LevelCategory) => {
    runCommand({ type: 'update_metadata', category }, false);
  };

  const handleAddSpace = () => {
    const trimmed = newSpaceId.trim();
    if (!trimmed) {
      setStatusMessage({ tone: 'error', text: 'Enter a non-empty spaceId first.' });
      return;
    }
    const ok = runCommand({ type: 'add_space', spaceId: trimmed, width: 5, height: 5 }, true);
    if (ok) {
      const existingSpaceIds = new Set(document.level.spaces.map((s) => s.spaceId));
      existingSpaceIds.add(trimmed);
      setNewSpaceId(nextUniqueId('sub', existingSpaceIds));
      setStatusMessage({ tone: 'success', text: `Added odd-sized 5×5 space "${trimmed}".` });
    }
  };

  const handleResizeSpace = () => {
    const width = Number.parseInt(widthDraft, 10);
    const height = Number.parseInt(heightDraft, 10);
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      setStatusMessage({ tone: 'error', text: 'Width and height must be positive integers.' });
      return;
    }
    const ok = runCommand(
      { type: 'resize_space', spaceId: selectedSpace.spaceId, width, height },
      true,
    );
    if (ok) {
      setStatusMessage({
        tone: 'info',
        text: `Resized "${selectedSpace.spaceId}" to ${width}×${height}.`,
      });
    }
  };

  const handleCellClick = (x: number, y: number) => {
    const pos = { x, y };
    const existingWall = selectedSpace.walls.some((w) => w.x === x && w.y === y);
    const existingEntity = document.level.entities.find(
      (e) => e.spaceId === selectedSpace.spaceId && e.position.x === x && e.position.y === y,
    );
    const existingGoal = selectedSpace.goals.find((g) => g.position.x === x && g.position.y === y);
    const existingTile = selectedSpace.specialTiles.find(
      (t) => t.position.x === x && t.position.y === y,
    );

    if (activeTool === 'select') {
      if (existingEntity) {
        setSelectedEntityId(existingEntity.entityId);
        setStatusMessage({
          tone: 'info',
          text: `Selected ${existingEntity.kind} "${existingEntity.entityId}" at (${x}, ${y}).`,
        });
      } else {
        setStatusMessage({
          tone: 'info',
          text: `Cell (${x}, ${y}) in "${selectedSpace.spaceId}"${existingGoal ? ` · goal ${existingGoal.goalId}` : ''}${existingWall ? ' · wall' : ''}.`,
        });
      }
      return;
    }

    if (activeTool === 'wall') {
      runCommand({
        type: 'set_wall',
        spaceId: selectedSpace.spaceId,
        position: pos,
        present: !existingWall,
      });
      return;
    }

    if (activeTool === 'erase') {
      let currentDoc = document;
      let changed = false;

      if (existingWall) {
        const res = applyEditorCommand(currentDoc, {
          type: 'set_wall',
          spaceId: selectedSpace.spaceId,
          position: pos,
          present: false,
        });
        if (res.ok) {
          currentDoc = res.document;
          changed = true;
        }
      }
      if (existingEntity && existingEntity.kind !== 'player') {
        const res = applyEditorCommand(currentDoc, {
          type: 'remove_entity',
          entityId: existingEntity.entityId,
        });
        if (res.ok) {
          currentDoc = res.document;
          changed = true;
          if (selectedEntityId === existingEntity.entityId) {
            setSelectedEntityId(null);
          }
        }
      }
      if (existingGoal) {
        const res = applyEditorCommand(currentDoc, {
          type: 'remove_goal',
          spaceId: selectedSpace.spaceId,
          goalId: existingGoal.goalId,
        });
        if (res.ok) {
          currentDoc = res.document;
          changed = true;
        }
      }
      if (existingTile) {
        const res = applyEditorCommand(currentDoc, {
          type: 'remove_special_tile',
          spaceId: selectedSpace.spaceId,
          tileId: existingTile.tileId,
        });
        if (res.ok) {
          currentDoc = res.document;
          changed = true;
        }
      }

      if (changed) {
        onDocumentChange(currentDoc, true);
        setStatusMessage({ tone: 'info', text: `Cleared cell (${x}, ${y}).` });
      } else if (existingEntity?.kind === 'player') {
        setStatusMessage({
          tone: 'error',
          text: 'Cannot erase the sole player entity; use the Player tool to relocate it.',
        });
      }
      return;
    }

    if (activeTool === 'player') {
      const existingPlayer = document.level.entities.find((e) => e.kind === 'player');
      runCommand({
        type: 'upsert_entity',
        entity: {
          entityId: existingPlayer?.entityId ?? 'player-1',
          kind: 'player',
          spaceId: selectedSpace.spaceId,
          position: pos,
        },
      });
      return;
    }

    if (activeTool === 'solid_box') {
      const entityId = nextUniqueId('box', collectEntityIds(document.level));
      const ok = runCommand({
        type: 'upsert_entity',
        entity: {
          entityId,
          kind: 'solid_box',
          spaceId: selectedSpace.spaceId,
          position: pos,
        },
      });
      if (ok) {
        setSelectedEntityId(entityId);
      }
      return;
    }

    if (activeTool === 'colored_box') {
      const entityId = nextUniqueId(`box-${activeColor}`, collectEntityIds(document.level));
      const ok = runCommand({
        type: 'upsert_entity',
        entity: {
          entityId,
          kind: 'colored_box',
          spaceId: selectedSpace.spaceId,
          position: pos,
          color: activeColor,
        },
      });
      if (ok) {
        setSelectedEntityId(entityId);
      }
      return;
    }

    if (activeTool === 'swap_box') {
      const entityId = nextUniqueId('swap', collectEntityIds(document.level));
      const ok = runCommand({
        type: 'upsert_entity',
        entity: {
          entityId,
          kind: 'swap_box',
          spaceId: selectedSpace.spaceId,
          position: pos,
          color: containerColor ? containerColor : null,
        },
      });
      if (ok) {
        setSelectedEntityId(entityId);
      }
      return;
    }

    if (
      activeTool === 'container_box' ||
      activeTool === 'recursive_box' ||
      activeTool === 'infinity_box'
    ) {
      const prefix =
        activeTool === 'recursive_box'
          ? 'recursive'
          : activeTool === 'infinity_box'
            ? 'inf'
            : 'container';
      const entityId = nextUniqueId(prefix, collectEntityIds(document.level));
      const instanceId = nextUniqueId('inst', collectInstanceIds(document.level));
      const alternateSpace = document.level.spaces.find((s) => s.spaceId !== selectedSpace.spaceId);
      const targetSpaceId =
        activeTool === 'recursive_box' || activeTool === 'infinity_box'
          ? selectedSpace.spaceId
          : (alternateSpace?.spaceId ?? selectedSpace.spaceId);

      const ok = runCommand({
        type: 'upsert_entity',
        entity: {
          entityId,
          kind: activeTool,
          spaceId: selectedSpace.spaceId,
          position: pos,
          instanceId,
          targetSpaceId,
          color: containerColor ? containerColor : null,
          immovable: false,
          flipH: false,
          flipV: false,
        },
      });
      if (ok) {
        setSelectedEntityId(entityId);
      }
      return;
    }

    if (activeTool === 'epsilon_box') {
      const entityId = nextUniqueId('eps', collectEntityIds(document.level));
      const instanceId = nextUniqueId('inst-eps', collectInstanceIds(document.level));
      const ok = runCommand({
        type: 'upsert_entity',
        entity: {
          entityId,
          kind: 'epsilon_box',
          spaceId: selectedSpace.spaceId,
          position: pos,
          instanceId,
          color: containerColor ? containerColor : 'cyan',
          immovable: false,
          flipH: false,
          flipV: false,
        },
      });
      if (ok) {
        setSelectedEntityId(entityId);
      }
      return;
    }

    if (activeTool === 'goal_box' || activeTool === 'goal_colored' || activeTool === 'goal_player') {
      const goalId = existingGoal?.goalId ?? nextUniqueId('goal', collectGoalIds(document.level));
      const goal: GoalDefinition =
        activeTool === 'goal_colored'
          ? {
              goalId,
              position: pos,
              kind: 'colored',
              requiredColor: activeColor,
              required: goalRequired,
            }
          : activeTool === 'goal_player'
            ? {
                goalId,
                position: pos,
                kind: 'player',
                requiredColor: null,
                required: goalRequired,
              }
            : {
                goalId,
                position: pos,
                kind: 'box',
                requiredColor: null,
                required: goalRequired,
              };

      runCommand({
        type: 'upsert_goal',
        spaceId: selectedSpace.spaceId,
        goal,
      });
      return;
    }

    if (activeTool === 'special_tile') {
      const tileId = existingTile?.tileId ?? nextUniqueId('tile', collectTileIds(document.level));
      const channel = tileChannel.trim() || 'alpha';
      const tile =
        tilePreset === 'pressure_plate'
          ? createPressurePlateTile(tileId, pos, channel)
          : tilePreset === 'gate'
            ? createGateTile(tileId, pos, channel, false)
            : tilePreset === 'gate_inverted'
              ? createGateTile(tileId, pos, channel, true)
              : tilePreset === 'one_way'
                ? createOneWayTile(tileId, pos, tileDirection)
                : createIceTile(tileId, pos);
      runCommand({
        type: 'upsert_special_tile',
        spaceId: selectedSpace.spaceId,
        tile,
      });
    }
  };

  const handleExportJson = () => {
    const result = serializeLevel(document.level, { pretty: true });
    if (!result.ok) {
      setStatusMessage({ tone: 'error', text: `${result.code}: ${result.message}` });
      return;
    }
    setJsonText(result.json);
    onDocumentChange(markEditorClean(document), false);
    setStatusMessage({
      tone: 'success',
      text: `Exported canonical v${CURRENT_LEVEL_SCHEMA_VERSION} JSON (${result.byteLength} bytes).`,
    });
  };

  const handleImportJson = () => {
    const result = deserializeLevel(jsonText);
    if (!result.ok) {
      const detail = result.issues?.length ? ` (${result.issues[0]})` : '';
      setStatusMessage({ tone: 'error', text: `${result.code}: ${result.message}${detail}` });
      return;
    }
    const ok = runCommand({ type: 'replace_level', level: result.level }, true);
    if (ok) {
      setSelectedEntityId(null);
      const migrationNote =
        result.migratedFromVersion < CURRENT_LEVEL_SCHEMA_VERSION
          ? `migrated v${result.migratedFromVersion} → v${CURRENT_LEVEL_SCHEMA_VERSION}`
          : `schema v${result.migratedFromVersion}`;
      setStatusMessage({
        tone: 'success',
        text: `Imported "${result.level.title}" (${migrationNote}).`,
      });
    }
  };

  const handlePublishToApi = async () => {
    if (!apiClient.hasToken()) {
      setApiPublishStatus({
        tone: 'error',
        text: 'Connect with a JWT in Hub before publishing to the API.',
      });
      return;
    }
    setIsPublishingApi(true);
    setApiPublishStatus({ tone: 'info', text: 'Uploading draft & running server validation…' });
    try {
      const created = await apiClient.createLevel({
        title: document.level.title,
        visibility: publishVisibility,
        definition: document.level,
      });
      const published = await apiClient.publishLevel(created.level.id, {
        visibility: publishVisibility,
        markAuthorTested,
        manualValidationDocumented,
        enableCompetitiveRanking:
          document.level.category === 'competitive' || publishValidation.competitiveEligible,
        ...(verificationReplay !== null ? { verificationReplay } : {}),
      });
      onDocumentChange(markEditorClean(document), false);
      setApiPublishStatus({
        tone: 'success',
        text: `Published "${published.level.title}" (${published.level.solvabilityStatus}) · v:${published.publishedVersionId.slice(0, 8)}`,
      });
    } catch (err) {
      setApiPublishStatus({
        tone: 'error',
        text: formatApiError(err),
      });
    } finally {
      setIsPublishingApi(false);
    }
  };

  const inspectedContainer =
    inspectedEntity && isContainerEntity(inspectedEntity) ? inspectedEntity : null;
  const inspectedTargetSpace =
    inspectedContainer && inspectedContainer.kind !== 'epsilon_box'
      ? (document.level.spaces.find((s) => s.spaceId === inspectedContainer.targetSpaceId) ?? null)
      : null;
  const inspectedTargetPerimeter = useMemo(
    () => (inspectedTargetSpace ? inspectSpaceOpenings(inspectedTargetSpace) : null),
    [inspectedTargetSpace],
  );

  const structuralErrorsByRule = useMemo(() => {
    const map = new Map<number, number>();
    for (const issue of publishValidation.structural.errors) {
      map.set(issue.rule, (map.get(issue.rule) ?? 0) + 1);
    }
    return map;
  }, [publishValidation.structural.errors]);

  return (
    <div className="view-grid view-grid-editor">
      <div className="editor-left-column">
        <section className="panel">
          <div className="panel-header">
            <h2>Level Setup (v3)</h2>
            <div className="inline-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="editor-undo"
                disabled={!canUndoEditor(document)}
                onClick={() => onDocumentChange(undoEditor(document), true)}
              >
                ↶ Undo
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="editor-redo"
                disabled={!canRedoEditor(document)}
                onClick={() => onDocumentChange(redoEditor(document), true)}
              >
                ↷ Redo
              </button>
            </div>
          </div>

          <div className="form-stack">
            <div className="field-group">
              <label className="field-label" htmlFor="editor-template-select">
                Starter Template
              </label>
              <select
                id="editor-template-select"
                className="select-control"
                data-testid="editor-template-select"
                value={selectedTemplateId}
                onChange={(e) => handleTemplateChange(e.target.value)}
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
                <option value="blank">Blank 5×5 Level</option>
              </select>
            </div>

            <button
              type="button"
              className="btn btn-accent btn-sm"
              data-testid="editor-generate-procedural-btn"
              onClick={handleGenerateProceduralBase}
            >
              ✦ Generate Procedural Base
            </button>

            <div className="field-group">
              <label className="field-label" htmlFor="editor-title-input">
                Title
              </label>
              <input
                id="editor-title-input"
                type="text"
                className="text-input"
                data-testid="editor-title-input"
                value={titleDraft}
                maxLength={120}
                onChange={(e) => handleTitleChange(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="editor-category-select">
                Category (GR-09 Policy)
              </label>
              <select
                id="editor-category-select"
                className="select-control"
                data-testid="editor-category-select"
                value={document.level.category}
                onChange={(e) => handleCategoryChange(e.target.value as LevelCategory)}
              >
                <option value="community">Community (structural + optional author-tested)</option>
                <option value="official">Official (verified replay or manual validation)</option>
                <option value="competitive">Competitive (verified replay required)</option>
              </select>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Spaces ({document.level.spaces.length})</h2>
          </div>

          <div className="space-list" data-testid="editor-space-list" role="list">
            {document.level.spaces.map((space) => {
              const isSelected = space.spaceId === selectedSpace.spaceId;
              const isRoot = space.spaceId === document.level.rootSpaceId;
              const entityCount = document.level.entities.filter(
                (e) => e.spaceId === space.spaceId,
              ).length;
              return (
                <div
                  key={space.spaceId}
                  className={`space-item ${isSelected ? 'space-item-active' : ''}`}
                  role="listitem"
                >
                  <button
                    type="button"
                    className="space-select-btn"
                    data-testid={`editor-space-${space.spaceId}`}
                    aria-pressed={isSelected}
                    onClick={() => runCommand({ type: 'select_space', spaceId: space.spaceId }, false)}
                  >
                    <span className="space-name">
                      {space.spaceId}
                      {isRoot ? ' ★' : ''}
                    </span>
                    <span className="space-meta">
                      {space.width}×{space.height} · {entityCount} ent
                    </span>
                  </button>
                  {!isRoot ? (
                    <button
                      type="button"
                      className="btn-icon-danger"
                      data-testid={`editor-remove-space-${space.spaceId}`}
                      aria-label={`Remove space ${space.spaceId}`}
                      onClick={() => runCommand({ type: 'remove_space', spaceId: space.spaceId })}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="inline-form">
            <input
              type="text"
              className="text-input"
              aria-label="New space ID"
              placeholder="New spaceId"
              data-testid="editor-new-space-id"
              value={newSpaceId}
              onChange={(e) => setNewSpaceId(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="editor-add-space-btn"
              onClick={handleAddSpace}
            >
              + Add
            </button>
          </div>

          <div className="resize-row">
            <label className="mini-field">
              <span>W</span>
              <input
                type="number"
                min={1}
                max={32}
                className="number-input"
                aria-label="Space width"
                data-testid="editor-space-width"
                value={widthDraft}
                onChange={(e) => setWidthDraft(e.target.value)}
              />
            </label>
            <label className="mini-field">
              <span>H</span>
              <input
                type="number"
                min={1}
                max={32}
                className="number-input"
                aria-label="Space height"
                data-testid="editor-space-height"
                value={heightDraft}
                onChange={(e) => setHeightDraft(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="editor-resize-btn"
              onClick={handleResizeSpace}
            >
              Resize
            </button>
          </div>

          <div className="field-group" style={{ marginBottom: '0.65rem' }}>
            <label className="field-label" htmlFor="editor-space-theme-select">
              Space Theme Color (Visual)
            </label>
            <select
              id="editor-space-theme-select"
              className="select-control"
              data-testid="editor-space-theme-select"
              value={selectedSpace.themeColor ?? ''}
              onChange={(e) =>
                runCommand(
                  {
                    type: 'set_space_theme_color',
                    spaceId: selectedSpace.spaceId,
                    themeColor: e.target.value ? e.target.value : null,
                  },
                  false,
                )
              }
            >
              <option value="">Auto (by spaceId)</option>
              {SPACE_THEME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="opening-hints" aria-label="Selected space perimeter opening status">
            {DIRECTIONS.map((dir) => {
              const info = selectedSpacePerimeter[dir];
              const badgeClass = info.canEnter
                ? 'pill-ok'
                : info.exitOnly
                  ? 'pill-exit-only'
                  : 'pill-muted';
              const label = info.canEnter
                ? 'Entry+Exit'
                : info.exitOnly
                  ? `Exit Only (${info.openCells.length})`
                  : 'Closed';
              return (
                <span key={dir} className={`pill ${badgeClass}`}>
                  {dir}: {label}
                </span>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Tool Palette</h2>
          </div>

          <div className="tool-grid" role="group" aria-label="Editor painting tools">
            {EDITOR_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className={`tool-btn ${activeTool === tool.id ? 'tool-btn-active' : ''}`}
                data-testid={`editor-tool-${tool.id}`}
                aria-pressed={activeTool === tool.id}
                onClick={() => setActiveTool(tool.id)}
              >
                <span className="tool-short">{tool.short}</span>
                <span className="tool-label">{tool.label}</span>
              </button>
            ))}
          </div>

          <div className="palette-options">
            <div className="field-group">
              <label className="field-label" htmlFor="editor-color-select">
                Brush Color (Colored Box / Goal)
              </label>
              <select
                id="editor-color-select"
                className="select-control"
                value={activeColor}
                onChange={(e) => setActiveColor(e.target.value)}
              >
                {COLOR_PALETTE.map((swatch) => (
                  <option key={swatch.id} value={swatch.id}>
                    {swatch.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="editor-container-color-select">
                New Container Color (Optional)
              </label>
              <select
                id="editor-container-color-select"
                className="select-control"
                value={containerColor}
                onChange={(e) => setContainerColor(e.target.value)}
              >
                <option value="">None (Theme Sync)</option>
                {COLOR_PALETTE.map((swatch) => (
                  <option key={swatch.id} value={swatch.id}>
                    {swatch.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={goalRequired}
                onChange={(e) => setGoalRequired(e.target.checked)}
              />
              <span>New goals are required (GR-07)</span>
            </label>

            <div className="field-group">
              <label className="field-label" htmlFor="editor-tile-preset-select">
                Special Tile Preset (v3)
              </label>
              <select
                id="editor-tile-preset-select"
                className="select-control"
                data-testid="editor-tile-preset-select"
                value={tilePreset}
                onChange={(e) => setTilePreset(e.target.value as SpecialTilePreset)}
              >
                <option value="pressure_plate">Pressure Plate (Channel)</option>
                <option value="gate">Gate (Opens on Active Channel)</option>
                <option value="gate_inverted">Inverted Gate (Closes on Active)</option>
                <option value="one_way">One-Way Arrow</option>
                <option value="ice">Ice (Frictionless Slide)</option>
              </select>
            </div>

            {tilePreset === 'pressure_plate' ||
            tilePreset === 'gate' ||
            tilePreset === 'gate_inverted' ? (
              <div className="field-group">
                <label className="field-label" htmlFor="editor-tile-channel-input">
                  Tile Channel
                </label>
                <input
                  id="editor-tile-channel-input"
                  type="text"
                  className="text-input mono"
                  data-testid="editor-tile-channel-input"
                  value={tileChannel}
                  onChange={(e) => setTileChannel(e.target.value)}
                />
              </div>
            ) : null}

            {tilePreset === 'one_way' ? (
              <div className="field-group">
                <label className="field-label" htmlFor="editor-tile-direction-select">
                  One-Way Direction
                </label>
                <select
                  id="editor-tile-direction-select"
                  className="select-control"
                  data-testid="editor-tile-direction-select"
                  value={tileDirection}
                  onChange={(e) => setTileDirection(e.target.value as Direction)}
                >
                  {DIRECTIONS.map((dir) => (
                    <option key={dir} value={dir}>
                      {dir}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <div className="editor-center-column">
        <section className="panel editor-canvas-panel">
          <div className="panel-header">
            <div>
              <h2>
                Grid: <code>{selectedSpace.spaceId}</code> ({selectedSpace.width}×
                {selectedSpace.height})
              </h2>
              <p className="muted-copy">
                Click cells to apply <strong>{activeTool}</strong>. Non-wall border cells act as
                real perimeter gates; ◈ marks odd-side central entry cells.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="editor-playtest-btn"
              disabled={!publishValidation.structural.valid}
              onClick={() => onLaunchPlaytest(document.level)}
            >
              ▶ Playtest Level
            </button>
          </div>

          {statusMessage ? (
            <div
              className={`banner banner-${statusMessage.tone}`}
              role={statusMessage.tone === 'error' ? 'alert' : 'status'}
            >
              {statusMessage.text}
            </div>
          ) : null}

          <div className="editor-grid-scroll">
            <div
              className="editor-grid"
              data-testid="editor-grid"
              style={{
                gridTemplateColumns: `repeat(${selectedSpace.width}, minmax(34px, 52px))`,
              }}
            >
              {Array.from({ length: selectedSpace.height }, (_, y) =>
                Array.from({ length: selectedSpace.width }, (__, x) => {
                  const isWall = selectedSpace.walls.some((w) => w.x === x && w.y === y);
                  const entity = document.level.entities.find(
                    (e) =>
                      e.spaceId === selectedSpace.spaceId &&
                      e.position.x === x &&
                      e.position.y === y,
                  );
                  const goal = selectedSpace.goals.find(
                    (g) => g.position.x === x && g.position.y === y,
                  );
                  const tile = selectedSpace.specialTiles.find(
                    (t) => t.position.x === x && t.position.y === y,
                  );
                  const centralSides = centralCellsByKey.get(`${x},${y}`);
                  const isSelectedEnt =
                    entity !== undefined && entity.entityId === inspectedEntity?.entityId;

                  const entitySwatch =
                    entity && 'color' in entity && entity.color
                      ? resolveColorSwatch(entity.color)
                      : null;
                  const goalSwatch =
                    goal?.requiredColor ? resolveColorSwatch(goal.requiredColor) : null;

                  let glyph = '';
                  let cellTone = '';
                  if (isWall) {
                    glyph = '▓';
                    cellTone = 'cell-wall';
                  } else if (entity) {
                    if (entity.kind === 'player') {
                      glyph = 'P';
                      cellTone = 'cell-player';
                    } else if (entity.kind === 'solid_box') {
                      glyph = 'B';
                      cellTone = 'cell-solid-box';
                    } else if (entity.kind === 'colored_box') {
                      glyph = 'C';
                      cellTone = 'cell-colored-box';
                    } else if (entity.kind === 'swap_box') {
                      glyph = '⇄';
                      cellTone = 'cell-swap-box';
                    } else if (entity.kind === 'container_box') {
                      glyph = '▣';
                      cellTone = 'cell-container';
                    } else if (entity.kind === 'infinity_box') {
                      glyph = '∞';
                      cellTone = 'cell-infinity';
                    } else if (entity.kind === 'epsilon_box') {
                      glyph = 'ε';
                      cellTone = 'cell-epsilon';
                    } else {
                      glyph = '↻';
                      cellTone = 'cell-recursive';
                    }
                  } else if (goal) {
                    glyph = goal.kind === 'player' ? '◎' : goal.kind === 'colored' ? '◆' : '□';
                    cellTone = 'cell-goal';
                  } else if (tile) {
                    if (tile.tileType === 'pressure_plate') {
                      glyph = '⬡';
                    } else if (tile.tileType === 'gate') {
                      glyph = '▦';
                    } else if (tile.tileType === 'ice') {
                      glyph = '❄';
                    } else if (tile.tileType === 'one_way') {
                      const d = tile.config.direction;
                      glyph = d === 'UP' ? '↑' : d === 'DOWN' ? '↓' : d === 'LEFT' ? '←' : '→';
                    } else {
                      glyph = '◇';
                    }
                    cellTone = 'cell-special';
                  }

                  return (
                    <button
                      key={`${x}-${y}`}
                      type="button"
                      className={`editor-cell ${cellTone} ${isSelectedEnt ? 'editor-cell-selected' : ''}`}
                      data-testid={`editor-cell-${x}-${y}`}
                      data-wall={isWall ? 'true' : 'false'}
                      data-entity-kind={entity?.kind ?? ''}
                      data-goal-kind={goal?.kind ?? ''}
                      data-tile-type={tile?.tileType ?? ''}
                      aria-label={`Cell ${x},${y}${isWall ? ' wall' : ''}${entity ? ` ${entity.kind} ${entity.entityId}` : ''}${goal ? ` ${goal.kind} goal` : ''}${tile ? ` ${tile.tileType} tile` : ''}`}
                      style={{
                        ...(entitySwatch ? { borderColor: entitySwatch.hex } : {}),
                        ...(!entity && goalSwatch ? { borderColor: goalSwatch.hex } : {}),
                      }}
                      onClick={() => handleCellClick(x, y)}
                    >
                      <span className="cell-glyph">{glyph}</span>
                      {goal && entity ? (
                        <span className="cell-subbadge" title={`Goal: ${goal.kind}`}>
                          G
                        </span>
                      ) : null}
                      {centralSides ? (
                        <span
                          className="cell-center-hint"
                          title={`Central opening cell for ${centralSides.join(', ')}`}
                        >
                          ◈
                        </span>
                      ) : null}
                      {entity &&
                      isContainerEntity(entity) &&
                      (entity.immovable || entity.flipH || entity.flipV) ? (
                        <span
                          className="cell-openings-dots"
                          title={[
                            entity.immovable ? 'Immovable' : '',
                            entity.flipH ? 'FlipH' : '',
                            entity.flipV ? 'FlipV' : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          aria-hidden="true"
                        >
                          {entity.immovable ? '🔒' : ''}
                          {entity.flipH ? '↔' : ''}
                          {entity.flipV ? '↕' : ''}
                        </span>
                      ) : null}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        </section>

        <section className="panel" data-testid="editor-perimeter-inspector">
          <div className="panel-header">
            <h2>Container &amp; Perimeter Openings Inspector</h2>
            {containerEntities.length > 0 ? (
              <select
                className="select-control select-compact"
                aria-label="Inspect container entity"
                value={inspectedContainer?.entityId ?? ''}
                onChange={(e) => setSelectedEntityId(e.target.value)}
              >
                {containerEntities.map((c) => (
                  <option key={c.entityId} value={c.entityId}>
                    {c.entityId} ({c.instanceId} →{' '}
                    {c.kind === 'epsilon_box' ? `__eps:${c.instanceId}:1` : c.targetSpaceId})
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {inspectedContainer ? (
            <div className="inspector-body">
              <div className="inspector-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="inspector-kind">
                    Container Kind
                  </label>
                  <select
                    id="inspector-kind"
                    className="select-control"
                    value={inspectedContainer.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as AnyContainerEntity['kind'];
                      if (nextKind === 'epsilon_box') {
                        runCommand({
                          type: 'update_container_props',
                          entityId: inspectedContainer.entityId,
                          kind: 'epsilon_box',
                        });
                      } else {
                        const fallbackTarget =
                          inspectedContainer.kind !== 'epsilon_box'
                            ? inspectedContainer.targetSpaceId
                            : document.level.rootSpaceId;
                        runCommand({
                          type: 'update_container_props',
                          entityId: inspectedContainer.entityId,
                          kind: nextKind,
                          targetSpaceId: fallbackTarget,
                        });
                      }
                    }}
                  >
                    <option value="container_box">container_box</option>
                    <option value="recursive_box">recursive_box</option>
                    <option value="infinity_box">infinity_box (∞)</option>
                    <option value="epsilon_box">epsilon_box (ε)</option>
                  </select>
                </div>

                {inspectedContainer.kind !== 'epsilon_box' ? (
                  <div className="field-group">
                    <label className="field-label" htmlFor="inspector-target">
                      Target Space (targetSpaceId)
                    </label>
                    <select
                      id="inspector-target"
                      className="select-control"
                      value={inspectedContainer.targetSpaceId}
                      onChange={(e) =>
                        runCommand({
                          type: 'update_container_props',
                          entityId: inspectedContainer.entityId,
                          targetSpaceId: e.target.value,
                        })
                      }
                    >
                      {document.level.spaces.map((s) => (
                        <option key={s.spaceId} value={s.spaceId}>
                          {s.spaceId} ({s.width}×{s.height})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="field-group">
                    <span className="field-label">Virtual Chamber Chain</span>
                    <span className="pill pill-accent mono">
                      __eps:{inspectedContainer.instanceId}:k (3×3)
                    </span>
                  </div>
                )}

                <div className="field-group">
                  <label className="field-label" htmlFor="inspector-color">
                    Orthogonal Color (GR-01)
                  </label>
                  <select
                    id="inspector-color"
                    className="select-control"
                    value={inspectedContainer.color ?? ''}
                    onChange={(e) =>
                      runCommand({
                        type: 'update_container_props',
                        entityId: inspectedContainer.entityId,
                        color: e.target.value ? e.target.value : null,
                      })
                    }
                  >
                    <option value="">None (Syncs with Space Theme)</option>
                    {COLOR_PALETTE.map((swatch) => (
                      <option key={swatch.id} value={swatch.id}>
                        {swatch.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="inspector-flags-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    data-testid="inspector-immovable-checkbox"
                    checked={inspectedContainer.immovable === true}
                    onChange={(e) =>
                      runCommand({
                        type: 'update_container_props',
                        entityId: inspectedContainer.entityId,
                        immovable: e.target.checked,
                      })
                    }
                  />
                  <span>
                    <strong>Immovable</strong> (cannot be pushed/swallowed)
                  </span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    data-testid="inspector-fliph-checkbox"
                    checked={inspectedContainer.flipH === true}
                    onChange={(e) =>
                      runCommand({
                        type: 'update_container_props',
                        entityId: inspectedContainer.entityId,
                        flipH: e.target.checked,
                      })
                    }
                  />
                  <span>
                    <strong>Flip H (↔)</strong> mirror LEFT/RIGHT
                  </span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    data-testid="inspector-flipv-checkbox"
                    checked={inspectedContainer.flipV === true}
                    onChange={(e) =>
                      runCommand({
                        type: 'update_container_props',
                        entityId: inspectedContainer.entityId,
                        flipV: e.target.checked,
                      })
                    }
                  />
                  <span>
                    <strong>Flip V (↕)</strong> mirror UP/DOWN
                  </span>
                </label>
              </div>

              {inspectedContainer.kind === 'epsilon_box' ? (
                <p className="muted-copy">
                  Virtual <code>3×3</code> wall-free chambers — all 4 sides open Entry + Exit
                  recursively into <code>__eps:{inspectedContainer.instanceId}:k</code>.
                </p>
              ) : (
                <div className="openings-inspector">
                  <span className="field-label">
                    Derived Perimeter Openings of <code>{inspectedContainer.targetSpaceId}</code>{' '}
                    (paint/erase border walls in target space to configure)
                  </span>
                  <div className="openings-toggle-grid">
                    {DIRECTIONS.map((dir) => {
                      const info = inspectedTargetPerimeter?.[dir];
                      const statusLabel = !info
                        ? 'Missing Space'
                        : info.canEnter
                          ? 'Entry + Exit'
                          : info.exitOnly
                            ? 'Exit Only'
                            : 'Closed';
                      const cardClass = !info
                        ? 'opening-toggle-error'
                        : info.canEnter
                          ? 'opening-toggle-on'
                          : info.exitOnly
                            ? 'opening-toggle-exit-only'
                            : '';
                      const cellsSummary =
                        info && info.openCells.length > 0
                          ? info.openCells.map((c) => `(${c.x},${c.y})`).join(' ')
                          : 'all walled';

                      return (
                        <div key={dir} className={`opening-toggle ${cardClass}`}>
                          <span>
                            <strong>
                              {dir} · {statusLabel}
                            </strong>
                            <small>{cellsSummary}</small>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="muted-copy">
              Place a <code>container_box</code>, <code>recursive_box</code>,{' '}
              <code>infinity_box</code>, or <code>epsilon_box</code> on the grid to inspect its
              perimeter gates, flip axes, immovable flag, and orthogonal color.
            </p>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Canonical Level JSON (v3 + v1/v2 Upcaster)</h2>
            <div className="inline-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="editor-export-json"
                onClick={handleExportJson}
              >
                Export JSON
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="editor-import-json"
                onClick={handleImportJson}
              >
                Import JSON
              </button>
            </div>
          </div>

          <textarea
            className="json-textarea"
            data-testid="editor-json-textarea"
            aria-label="Level definition JSON"
            rows={7}
            placeholder="Export v3 canonical JSON, or paste a v1/v2/v3 LevelDefinition JSON and click Import JSON (older levels automatically upcast to v3)."
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
          />
        </section>
      </div>

      <aside className="editor-right-column">
        <section className="panel" data-testid="editor-validation-panel">
          <div className="panel-header">
            <h2>GR-09 Validation</h2>
            <span
              className={`status-badge ${
                publishValidation.publishable ? 'status-badge-solved' : 'status-badge-error'
              }`}
              data-testid="editor-validation-status"
              role="status"
            >
              {publishValidation.publishable ? 'PUBLISHABLE' : 'NOT PUBLISHABLE'}
            </span>
          </div>

          <dl className="hud-details">
            <div className="hud-detail-row">
              <dt>Solvability</dt>
              <dd className="mono">{publishValidation.effectiveSolvabilityStatus}</dd>
            </div>
            <div className="hud-detail-row">
              <dt>Competitive Ranking</dt>
              <dd className="mono">
                {publishValidation.competitiveEligible ? 'Eligible ✓' : 'Locked'}
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Payload Size</dt>
              <dd className="mono">
                {publishValidation.serializedBytes.toLocaleString()} /{' '}
                {publishValidation.maxSerializedBytes.toLocaleString()} B
              </dd>
            </div>
            <div className="hud-detail-row">
              <dt>Acyclic Depth</dt>
              <dd className="mono">
                {publishValidation.structural.metrics.maxAcyclicDepth} (spaces:{' '}
                {publishValidation.structural.metrics.spaceCount}, entities:{' '}
                {publishValidation.structural.metrics.entityCount})
              </dd>
            </div>
            {publishValidation.structural.metrics.cyclicSpaceIds.length > 0 ? (
              <div className="hud-detail-row">
                <dt>Cyclic Spaces (GR-06)</dt>
                <dd className="mono">
                  {publishValidation.structural.metrics.cyclicSpaceIds.join(', ')}
                </dd>
              </div>
            ) : null}
          </dl>

          {document.level.category === 'community' ? (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={markAuthorTested}
                onChange={(e) => setMarkAuthorTested(e.target.checked)}
              />
              <span>Mark as author-tested</span>
            </label>
          ) : null}

          {document.level.category === 'official' ? (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={manualValidationDocumented}
                onChange={(e) => setManualValidationDocumented(e.target.checked)}
              />
              <span>Manual official validation documented</span>
            </label>
          ) : null}

          {verificationReplay ? (
            <div className="verification-attach-box">
              <div className="verification-attach-title">
                Attached Verification Replay ({verificationReplay.moveCount} moves)
              </div>
              <div className="inline-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    onOpenReplay(
                      document.level,
                      verificationReplay,
                      `Playtest · ${document.level.title} (${verificationReplay.moveCount} moves)`,
                    )
                  }
                >
                  Open Replay
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={onClearVerificationReplay}
                >
                  Clear
                </button>
              </div>
            </div>
          ) : null}

          <div className="rules-checklist">
            <h3>7 Structural Rules (v3.0.0)</h3>
            <ul>
              {GR09_RULES.map((item) => {
                const errCount = structuralErrorsByRule.get(item.rule) ?? 0;
                return (
                  <li key={item.rule} className={errCount > 0 ? 'rule-fail' : 'rule-pass'}>
                    <span className="rule-mark">{errCount > 0 ? '✕' : '✓'}</span>
                    <span>
                      #{item.rule} {item.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {publishValidation.structural.errors.length > 0 ? (
            <div className="issues-block">
              <h3>Structural Errors</h3>
              <ul className="issue-list">
                {publishValidation.structural.errors.map((issue, idx) => (
                  <li key={`${issue.code}-${idx}`} className="issue-item issue-error">
                    <strong>
                      Rule #{issue.rule} · {issue.code}
                    </strong>
                    <span>{issue.message}</span>
                    {issue.path ? <code className="issue-path">{issue.path}</code> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {publishValidation.errors.length > 0 ? (
            <div className="issues-block">
              <h3>Publish Policy Requirements</h3>
              <ul className="issue-list">
                {publishValidation.errors.map((err, idx) => (
                  <li key={`${err.code}-${idx}`} className="issue-item issue-error">
                    <strong>{err.code}</strong>
                    <span>{err.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {publishValidation.warnings.length > 0 ? (
            <div className="issues-block">
              <h3>Warnings</h3>
              <ul className="issue-list">
                {publishValidation.warnings.map((warn, idx) => (
                  <li key={`${warn.code}-${idx}`} className="issue-item issue-warn">
                    <strong>
                      Rule #{warn.rule} · {warn.code}
                    </strong>
                    <span>{warn.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Publish to API</h2>
          </div>

          <div className="form-stack">
            <div className="field-group">
              <label className="field-label" htmlFor="editor-publish-visibility">
                Visibility
              </label>
              <select
                id="editor-publish-visibility"
                className="select-control"
                value={publishVisibility}
                onChange={(e) => setPublishVisibility(e.target.value as LevelVisibility)}
              >
                <option value="public">Public</option>
                <option value="friends">Friends Only</option>
                <option value="private">Private</option>
              </select>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              data-testid="editor-publish-api-btn"
              disabled={!apiClient.hasToken() || !publishValidation.publishable || isPublishingApi}
              onClick={() => void handlePublishToApi()}
            >
              {isPublishingApi ? 'Publishing…' : 'Publish Level to API'}
            </button>

            <div
              className={`publish-api-status ${
                apiPublishStatus ? `publish-api-status-${apiPublishStatus.tone}` : ''
              }`}
              data-testid="editor-publish-api-status"
              role="status"
              aria-live="polite"
            >
              {apiPublishStatus
                ? apiPublishStatus.text
                : apiClient.hasToken()
                  ? publishValidation.publishable
                    ? 'Connected · Ready to publish to API.'
                    : 'Resolve GR-09 validation requirements before publishing.'
                  : 'Connect with a Bearer JWT in Hub to publish to the API.'}
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
