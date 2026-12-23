import Phaser from 'phaser';
import type {
  Direction,
  EngineEvent,
  GoalDefinition,
  Openings,
  SpaceId,
} from '@parabox/shared';
import {
  DIRECTIONS,
  getCentralOpeningCell,
  isSpaceWall,
  type CompiledSpace,
  type EngineState,
  type EntityState,
} from '@parabox/game-engine';
import { BOARD_COLORS, resolveColorSwatch } from './palette';

const MAX_PREVIEW_DEPTH = 2;
const BOARD_PADDING = 28;
const HEADER_HEIGHT = 28;

interface BoardGeometry {
  readonly originX: number;
  readonly originY: number;
  readonly cellSize: number;
  readonly boardWidth: number;
  readonly boardHeight: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class RecursiveBoardScene extends Phaser.Scene {
  private boardGraphics: Phaser.GameObjects.Graphics | null = null;
  private effectGraphics: Phaser.GameObjects.Graphics | null = null;
  private headerText: Phaser.GameObjects.Text | null = null;
  private currentState: EngineState | null = null;
  private lastDirection: Direction = 'RIGHT';
  private activeTweens: Phaser.Tweens.Tween[] = [];
  private isReady = false;
  private isShutDown = false;

  constructor() {
    super({ key: 'RecursiveBoardScene' });
  }

  public create(): void {
    this.isShutDown = false;
    this.cameras.main.setBackgroundColor(BOARD_COLORS.background);

    this.boardGraphics = this.add.graphics();
    this.effectGraphics = this.add.graphics();
    this.headerText = this.add.text(14, 8, '', {
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: '12px',
      color: '#93c5fd',
    });

    this.isReady = true;
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.handleShutdown, this);

    if (this.currentState !== null) {
      this.redraw(this.currentState, []);
    }
  }

  public syncState(state: EngineState, events: ReadonlyArray<EngineEvent>): void {
    this.currentState = state;
    this.updateLastDirection(events);
    if (!this.isReady || this.isShutDown) {
      return;
    }
    this.redraw(state, events);
  }

  private handleResize(): void {
    if (!this.isReady || this.isShutDown || this.currentState === null) {
      return;
    }
    this.redraw(this.currentState, []);
  }

  private handleShutdown(): void {
    this.isShutDown = true;
    this.isReady = false;
    this.clearTweens();
    if (this.scale) {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    }
    this.boardGraphics = null;
    this.effectGraphics = null;
    this.headerText = null;
  }

  private clearTweens(): void {
    for (const tween of this.activeTweens) {
      tween.stop();
    }
    this.activeTweens = [];
    if (this.cameras?.main) {
      this.cameras.main.setZoom(1);
      this.cameras.main.setScroll(0, 0);
    }
  }

  private updateLastDirection(events: ReadonlyArray<EngineEvent>): void {
    for (const event of events) {
      if (
        event.type === 'entity_moved' ||
        event.type === 'entered_box' ||
        event.type === 'exited_box'
      ) {
        if (event.entityKind === 'player') {
          this.lastDirection = event.direction;
        }
      } else if (event.type === 'action_rejected' && event.direction !== undefined) {
        this.lastDirection = event.direction;
      }
    }
  }

  private computeGeometry(space: CompiledSpace): BoardGeometry {
    const viewW = Math.max(120, this.scale.width);
    const viewH = Math.max(120, this.scale.height);
    const availW = Math.max(80, viewW - BOARD_PADDING * 2);
    const availH = Math.max(80, viewH - BOARD_PADDING * 2 - HEADER_HEIGHT);

    const cellSize = Math.max(
      14,
      Math.floor(Math.min(availW / space.width, availH / space.height)),
    );
    const boardWidth = cellSize * space.width;
    const boardHeight = cellSize * space.height;
    const originX = Math.floor((viewW - boardWidth) / 2);
    const originY = Math.floor(HEADER_HEIGHT + (viewH - HEADER_HEIGHT - boardHeight) / 2);

    return { originX, originY, cellSize, boardWidth, boardHeight };
  }

  private redraw(state: EngineState, events: ReadonlyArray<EngineEvent>): void {
    const g = this.boardGraphics;
    const fx = this.effectGraphics;
    if (!g || !fx || this.isShutDown) {
      return;
    }

    g.clear();
    fx.clear();

    const player = state.entities.get(state.compiled.playerEntityId);
    const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
    const activeSpace = state.compiled.spacesById.get(activeSpaceId);
    if (!activeSpace) {
      return;
    }

    const geom = this.computeGeometry(activeSpace);
    const depth = player?.containmentStack.length ?? 0;
    const parentInstanceId = depth > 0 ? player?.containmentStack[depth - 1] : undefined;
    const parentEntityId =
      parentInstanceId !== undefined
        ? state.compiled.instanceToEntityId.get(parentInstanceId)
        : undefined;
    const parentEntity =
      parentEntityId !== undefined ? state.entities.get(parentEntityId) : undefined;

    if (this.headerText) {
      const stackLabel =
        depth > 0 ? `DEPTH ${depth} · VIA ${parentInstanceId ?? ''}` : 'ROOT SPACE';
      this.headerText.setText(
        `SPACE ${activeSpace.spaceId} (${activeSpace.width}x${activeSpace.height}) · ${stackLabel}`,
      );
    }

    this.drawOuterFrame(g, geom, activeSpace, parentEntity);
    this.drawSpaceContents(
      g,
      state,
      activeSpace,
      geom.originX,
      geom.originY,
      geom.cellSize,
      new Set<SpaceId>([activeSpace.spaceId]),
      0,
    );

    this.animateEvents(events, geom, state);
  }

  private drawOuterFrame(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    activeSpace: CompiledSpace,
    parentEntity: EntityState | undefined,
  ): void {
    const pad = 10;
    const frameX = geom.originX - pad;
    const frameY = geom.originY - pad;
    const frameW = geom.boardWidth + pad * 2;
    const frameH = geom.boardHeight + pad * 2;

    let borderColor: number = BOARD_COLORS.frameStroke;
    if (parentEntity !== undefined) {
      if (parentEntity.color !== null) {
        borderColor = resolveColorSwatch(parentEntity.color).phaser;
      } else if (parentEntity.kind === 'recursive_box') {
        borderColor = BOARD_COLORS.recursiveBorder;
      } else {
        borderColor = BOARD_COLORS.containerBorder;
      }
    }

    g.fillStyle(BOARD_COLORS.frameBg, 1);
    g.fillRoundedRect(frameX, frameY, frameW, frameH, 10);
    g.lineStyle(parentEntity ? 3 : 2, borderColor, 0.95);
    g.strokeRoundedRect(frameX, frameY, frameW, frameH, 10);

    // Highlight active exit openings along the perimeter when inside a container.
    if (parentEntity?.openings) {
      this.drawPerimeterExitOpenings(g, geom, activeSpace, parentEntity.openings);
    }
  }

  private drawPerimeterExitOpenings(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    space: CompiledSpace,
    openings: Openings,
  ): void {
    for (const dir of DIRECTIONS) {
      if (!openings[dir]) {
        continue;
      }
      const center = getCentralOpeningCell(space.width, space.height, dir);
      if (center === null) {
        continue;
      }

      const cx = geom.originX + center.x * geom.cellSize;
      const cy = geom.originY + center.y * geom.cellSize;
      const barThickness = 6;
      const barSpan = Math.max(12, Math.floor(geom.cellSize * 0.72));
      const offset = Math.floor((geom.cellSize - barSpan) / 2);

      g.fillStyle(BOARD_COLORS.openingGlow, 0.95);
      if (dir === 'UP') {
        g.fillRoundedRect(cx + offset, geom.originY - 12, barSpan, barThickness, 3);
      } else if (dir === 'DOWN') {
        g.fillRoundedRect(
          cx + offset,
          geom.originY + geom.boardHeight + 6,
          barSpan,
          barThickness,
          3,
        );
      } else if (dir === 'LEFT') {
        g.fillRoundedRect(geom.originX - 12, cy + offset, barThickness, barSpan, 3);
      } else {
        g.fillRoundedRect(
          geom.originX + geom.boardWidth + 6,
          cy + offset,
          barThickness,
          barSpan,
          3,
        );
      }
    }
  }

  private drawSpaceContents(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    space: CompiledSpace,
    originX: number,
    originY: number,
    cellSize: number,
    visitedSpaces: ReadonlySet<SpaceId>,
    previewDepth: number,
  ): void {
    const isMini = previewDepth > 0;
    const satisfiedGoals = new Set(state.goalProgress.satisfiedGoalIds);

    // 1. Floor tiles & walls
    for (let y = 0; y < space.height; y += 1) {
      for (let x = 0; x < space.width; x += 1) {
        const px = originX + x * cellSize;
        const py = originY + y * cellSize;
        const wall = isSpaceWall(space, { x, y });

        if (wall) {
          g.fillStyle(BOARD_COLORS.wallFill, 1);
          g.fillRect(px, py, cellSize, cellSize);
          if (!isMini && cellSize >= 18) {
            const bevel = Math.max(2, Math.floor(cellSize * 0.1));
            g.fillStyle(BOARD_COLORS.wallBevel, 0.85);
            g.fillRect(px, py, cellSize, bevel);
            g.fillRect(px, py, bevel, cellSize);
            g.fillStyle(BOARD_COLORS.wallShadow, 0.9);
            g.fillRect(px, py + cellSize - bevel, cellSize, bevel);
            g.fillRect(px + cellSize - bevel, py, bevel, cellSize);
          }
        } else {
          const checker = (x + y) % 2 === 0 ? BOARD_COLORS.floorA : BOARD_COLORS.floorB;
          g.fillStyle(checker, 1);
          g.fillRect(px, py, cellSize, cellSize);
          if (!isMini) {
            g.lineStyle(1, BOARD_COLORS.gridLine, 0.65);
            g.strokeRect(px, py, cellSize, cellSize);
          }
        }
      }
    }

    // 2. Special Tiles (GR-01 MVP extension point)
    if (!isMini) {
      for (const tile of space.specialTiles) {
        const cx = originX + (tile.position.x + 0.5) * cellSize;
        const cy = originY + (tile.position.y + 0.5) * cellSize;
        const r = Math.max(4, cellSize * 0.24);
        g.lineStyle(1.5, BOARD_COLORS.specialTileStroke, 0.55);
        g.strokePoints(
          [
            new Phaser.Geom.Point(cx, cy - r),
            new Phaser.Geom.Point(cx + r, cy),
            new Phaser.Geom.Point(cx, cy + r),
            new Phaser.Geom.Point(cx - r, cy),
          ],
          true,
        );
        g.fillStyle(BOARD_COLORS.specialTileStroke, 0.45);
        g.fillCircle(cx, cy, Math.max(2, cellSize * 0.06));
      }
    }

    // 3. Goals (GR-07)
    for (const goal of space.goals) {
      const satisfied = satisfiedGoals.has(goal.goalId);
      this.drawGoal(g, goal, originX, originY, cellSize, satisfied, isMini);
    }

    // 4. Entities in this space
    const entitiesInSpace: EntityState[] = [];
    for (const entity of state.entities.values()) {
      if (entity.spaceId === space.spaceId) {
        entitiesInSpace.push(entity);
      }
    }

    for (const entity of entitiesInSpace) {
      const px = originX + entity.position.x * cellSize;
      const py = originY + entity.position.y * cellSize;
      this.drawEntity(g, state, entity, px, py, cellSize, visitedSpaces, previewDepth);
    }
  }

  private drawGoal(
    g: Phaser.GameObjects.Graphics,
    goal: GoalDefinition,
    originX: number,
    originY: number,
    cellSize: number,
    satisfied: boolean,
    isMini: boolean,
  ): void {
    const px = originX + goal.position.x * cellSize;
    const py = originY + goal.position.y * cellSize;
    const cx = px + cellSize / 2;
    const cy = py + cellSize / 2;
    const margin = Math.max(2, cellSize * 0.16);
    const size = Math.max(4, cellSize - margin * 2);

    const strokeWidth = isMini ? 1 : goal.required ? 2.5 : 1.5;
    const alpha = goal.required ? 0.95 : 0.6;

    if (satisfied) {
      g.fillStyle(BOARD_COLORS.goalSatisfiedFill, isMini ? 0.45 : 0.24);
      g.fillRoundedRect(px + margin * 0.5, py + margin * 0.5, cellSize - margin, cellSize - margin, 4);
    }

    if (goal.kind === 'player') {
      const strokeColor = satisfied
        ? BOARD_COLORS.goalSatisfiedFill
        : goal.required
          ? BOARD_COLORS.goalPlayerStroke
          : BOARD_COLORS.goalOptionalStroke;
      g.lineStyle(strokeWidth, strokeColor, alpha);
      g.strokeCircle(cx, cy, Math.max(2, size * 0.44));
      if (!isMini) {
        g.strokeCircle(cx, cy, Math.max(2, size * 0.22));
      }
      return;
    }

    if (goal.kind === 'colored') {
      const swatch = resolveColorSwatch(goal.requiredColor);
      const strokeColor = satisfied ? BOARD_COLORS.goalSatisfiedFill : swatch.phaser;
      g.lineStyle(strokeWidth, strokeColor, alpha);
      g.strokeRoundedRect(px + margin, py + margin, size, size, isMini ? 1 : 4);
      const r = Math.max(2, size * 0.28);
      g.fillStyle(swatch.phaser, satisfied ? 0.95 : 0.65);
      g.fillPoints(
        [
          new Phaser.Geom.Point(cx, cy - r),
          new Phaser.Geom.Point(cx + r, cy),
          new Phaser.Geom.Point(cx, cy + r),
          new Phaser.Geom.Point(cx - r, cy),
        ],
        true,
      );
      return;
    }

    // Box goal
    const strokeColor = satisfied
      ? BOARD_COLORS.goalSatisfiedFill
      : goal.required
        ? BOARD_COLORS.goalBoxStroke
        : BOARD_COLORS.goalOptionalStroke;
    g.lineStyle(strokeWidth, strokeColor, alpha);
    g.strokeRoundedRect(px + margin, py + margin, size, size, isMini ? 1 : 4);
    if (!isMini && !goal.required) {
      // Optional corner ticks distinguish optional goals clearly
      g.fillStyle(BOARD_COLORS.goalOptionalStroke, 0.8);
      g.fillCircle(px + margin, py + margin, 2);
      g.fillCircle(px + margin + size, py + margin + size, 2);
    }
  }

  private drawEntity(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    entity: EntityState,
    px: number,
    py: number,
    cellSize: number,
    visitedSpaces: ReadonlySet<SpaceId>,
    previewDepth: number,
  ): void {
    const isMini = previewDepth > 0;
    const inset = isMini ? Math.max(1, cellSize * 0.08) : Math.max(3, cellSize * 0.09);
    const x = px + inset;
    const y = py + inset;
    const size = Math.max(3, cellSize - inset * 2);

    if (entity.kind === 'player') {
      this.drawPlayer(g, x, y, size, isMini);
      return;
    }

    if (entity.kind === 'solid_box') {
      g.fillStyle(BOARD_COLORS.solidBoxFill, 1);
      g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
      g.lineStyle(isMini ? 1 : 2, BOARD_COLORS.solidBoxLight, 0.9);
      g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);
      if (!isMini && size >= 20) {
        const inner = Math.max(4, size * 0.22);
        g.lineStyle(1.5, BOARD_COLORS.solidBoxDark, 0.75);
        g.strokeRect(x + inner, y + inner, size - inner * 2, size - inner * 2);
      }
      return;
    }

    if (entity.kind === 'colored_box') {
      const swatch = resolveColorSwatch(entity.color);
      g.fillStyle(swatch.phaser, 1);
      g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
      g.lineStyle(isMini ? 1 : 2, swatch.phaserLight, 0.95);
      g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);
      if (!isMini && size >= 18) {
        const cx = x + size / 2;
        const cy = y + size / 2;
        const r = size * 0.2;
        g.fillStyle(swatch.phaserDark, 0.85);
        g.fillPoints(
          [
            new Phaser.Geom.Point(cx, cy - r),
            new Phaser.Geom.Point(cx + r, cy),
            new Phaser.Geom.Point(cx, cy + r),
            new Phaser.Geom.Point(cx - r, cy),
          ],
          true,
        );
      }
      return;
    }

    // container_box or recursive_box
    this.drawContainerEntity(g, state, entity, x, y, size, visitedSpaces, previewDepth);
  }

  private drawPlayer(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    isMini: boolean,
  ): void {
    const cx = x + size / 2;
    const cy = y + size / 2;
    const radius = Math.max(2, size * 0.42);

    if (!isMini) {
      g.fillStyle(BOARD_COLORS.playerFill, 0.22);
      g.fillCircle(cx, cy, radius * 1.18);
    }

    g.fillStyle(BOARD_COLORS.playerFill, 1);
    g.fillCircle(cx, cy, radius);
    g.lineStyle(isMini ? 1 : 2.5, BOARD_COLORS.playerRim, 0.95);
    g.strokeCircle(cx, cy, radius);

    if (!isMini && size >= 18) {
      const eyeOffset = radius * 0.28;
      let dx = 0;
      let dy = 0;
      if (this.lastDirection === 'UP') dy = -eyeOffset;
      else if (this.lastDirection === 'DOWN') dy = eyeOffset;
      else if (this.lastDirection === 'LEFT') dx = -eyeOffset;
      else dx = eyeOffset;

      const eyeR = Math.max(2, radius * 0.17);
      g.fillStyle(BOARD_COLORS.playerEye, 1);
      if (this.lastDirection === 'LEFT' || this.lastDirection === 'RIGHT') {
        g.fillCircle(cx + dx, cy - radius * 0.22, eyeR);
        g.fillCircle(cx + dx, cy + radius * 0.22, eyeR);
      } else {
        g.fillCircle(cx - radius * 0.22, cy + dy, eyeR);
        g.fillCircle(cx + radius * 0.22, cy + dy, eyeR);
      }
    }
  }

  private drawContainerEntity(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    entity: EntityState,
    x: number,
    y: number,
    size: number,
    visitedSpaces: ReadonlySet<SpaceId>,
    previewDepth: number,
  ): void {
    const isMini = previewDepth > 0;
    const isRecursive = entity.kind === 'recursive_box';
    const hasColor = entity.color !== null;
    const swatch = resolveColorSwatch(entity.color);

    const fillColor = hasColor
      ? swatch.phaserDark
      : isRecursive
        ? BOARD_COLORS.recursiveFill
        : BOARD_COLORS.containerFill;
    const borderColor = hasColor
      ? swatch.phaser
      : isRecursive
        ? BOARD_COLORS.recursiveBorder
        : BOARD_COLORS.containerBorder;

    g.fillStyle(fillColor, 1);
    g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
    g.lineStyle(isMini ? 1 : 3, borderColor, 1);
    g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);

    if (isRecursive && !isMini && size >= 24) {
      g.lineStyle(1.5, BOARD_COLORS.recursiveBorder, 0.7);
      g.strokeRoundedRect(x + 3, y + 3, size - 6, size - 6, 4);
    }

    // Active opening notches centered on each open side (GR-03)
    if (entity.openings) {
      this.drawBoxOpenings(g, x, y, size, entity.openings, isMini);
    }

    // Interior miniature preview of targetSpaceId
    if (entity.targetSpaceId === null || size < 14) {
      return;
    }

    const innerPad = isMini ? Math.max(2, size * 0.14) : Math.max(6, size * 0.14);
    const innerX = x + innerPad;
    const innerY = y + innerPad;
    const innerSize = size - innerPad * 2;
    if (innerSize < 6) {
      return;
    }

    const targetSpace = state.compiled.spacesById.get(entity.targetSpaceId);
    if (!targetSpace) {
      return;
    }

    // Detect self-containment / cycle or max visual preview depth
    const isCycle = visitedSpaces.has(entity.targetSpaceId);
    if (isCycle || previewDepth >= MAX_PREVIEW_DEPTH) {
      this.drawRecursionGlyph(g, innerX, innerY, innerSize, borderColor);
      return;
    }

    const miniCell = Math.min(innerSize / targetSpace.width, innerSize / targetSpace.height);
    if (miniCell < 2.2) {
      this.drawRecursionGlyph(g, innerX, innerY, innerSize, borderColor);
      return;
    }

    const miniW = miniCell * targetSpace.width;
    const miniH = miniCell * targetSpace.height;
    const miniOriginX = innerX + (innerSize - miniW) / 2;
    const miniOriginY = innerY + (innerSize - miniH) / 2;

    const nextVisited = new Set(visitedSpaces);
    nextVisited.add(entity.targetSpaceId);

    this.drawSpaceContents(
      g,
      state,
      targetSpace,
      miniOriginX,
      miniOriginY,
      miniCell,
      nextVisited,
      previewDepth + 1,
    );
  }

  private drawBoxOpenings(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    openings: Openings,
    isMini: boolean,
  ): void {
    const gap = Math.max(3, Math.floor(size * 0.34));
    const notch = isMini ? 2 : 5;
    const centerOffset = (size - gap) / 2;

    for (const dir of DIRECTIONS) {
      if (!openings[dir]) {
        continue;
      }
      g.fillStyle(BOARD_COLORS.background, 1);
      if (dir === 'UP') {
        g.fillRect(x + centerOffset, y - 2, gap, notch + 2);
        g.fillStyle(BOARD_COLORS.openingGlow, 0.95);
        g.fillRect(x + centerOffset, y - 1, gap, isMini ? 1 : 2.5);
      } else if (dir === 'DOWN') {
        g.fillRect(x + centerOffset, y + size - notch, gap, notch + 2);
        g.fillStyle(BOARD_COLORS.openingGlow, 0.95);
        g.fillRect(x + centerOffset, y + size - (isMini ? 1 : 2), gap, isMini ? 1 : 2.5);
      } else if (dir === 'LEFT') {
        g.fillRect(x - 2, y + centerOffset, notch + 2, gap);
        g.fillStyle(BOARD_COLORS.openingGlow, 0.95);
        g.fillRect(x - 1, y + centerOffset, isMini ? 1 : 2.5, gap);
      } else {
        g.fillRect(x + size - notch, y + centerOffset, notch + 2, gap);
        g.fillStyle(BOARD_COLORS.openingGlow, 0.95);
        g.fillRect(x + size - (isMini ? 1 : 2), y + centerOffset, isMini ? 1 : 2.5, gap);
      }
    }
  }

  private drawRecursionGlyph(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    accentColor: number,
  ): void {
    const cx = x + size / 2;
    const cy = y + size / 2;
    g.lineStyle(1.5, accentColor, 0.65);
    g.strokeRect(x + size * 0.1, y + size * 0.1, size * 0.8, size * 0.8);
    g.lineStyle(1.5, accentColor, 0.9);
    const loopR = Math.max(2, size * 0.15);
    g.strokeCircle(cx - loopR * 0.95, cy, loopR);
    g.strokeCircle(cx + loopR * 0.95, cy, loopR);
  }

  private animateEvents(
    events: ReadonlyArray<EngineEvent>,
    geom: BoardGeometry,
    state: EngineState,
  ): void {
    this.clearTweens();
    if (events.length === 0 || prefersReducedMotion() || !this.cameras?.main) {
      return;
    }

    const fx = this.effectGraphics;
    const cam = this.cameras.main;

    const entered = events.find((e) => e.type === 'entered_box' && e.entityKind === 'player');
    const exited = events.find((e) => e.type === 'exited_box' && e.entityKind === 'player');
    const rejected = events.find((e) => e.type === 'action_rejected');
    const solved = events.find((e) => e.type === 'level_solved');

    if (entered && entered.type === 'entered_box') {
      // GR-03: shrink cue + zoom into interior space
      cam.setZoom(0.76);
      const zoomTween = this.tweens.add({
        targets: cam,
        zoom: 1,
        duration: 220,
        ease: 'Cubic.easeOut',
      });
      this.activeTweens.push(zoomTween);

      if (fx) {
        const px = geom.originX + (entered.toPos.x + 0.5) * geom.cellSize;
        const py = geom.originY + (entered.toPos.y + 0.5) * geom.cellSize;
        fx.lineStyle(3, BOARD_COLORS.openingGlow, 0.9);
        fx.strokeCircle(px, py, geom.cellSize * 0.55);
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0,
          duration: 240,
          ease: 'Quad.easeOut',
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if (exited && exited.type === 'exited_box') {
      // GR-04: expansion / zoom-out from exited container
      cam.setZoom(1.22);
      const zoomTween = this.tweens.add({
        targets: cam,
        zoom: 1,
        duration: 220,
        ease: 'Cubic.easeOut',
      });
      this.activeTweens.push(zoomTween);

      if (fx) {
        const px = geom.originX + (exited.toPos.x + 0.5) * geom.cellSize;
        const py = geom.originY + (exited.toPos.y + 0.5) * geom.cellSize;
        fx.lineStyle(3, BOARD_COLORS.containerBorder, 0.9);
        fx.strokeCircle(px, py, geom.cellSize * 0.5);
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0,
          duration: 240,
          ease: 'Quad.easeOut',
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if (rejected && rejected.type === 'action_rejected') {
      // Brief directional micro-bump on rejected move
      let bumpX = 0;
      let bumpY = 0;
      if (rejected.direction === 'LEFT') bumpX = 5;
      else if (rejected.direction === 'RIGHT') bumpX = -5;
      else if (rejected.direction === 'UP') bumpY = 5;
      else if (rejected.direction === 'DOWN') bumpY = -5;
      else bumpX = 4;

      cam.setScroll(bumpX, bumpY);
      const bumpTween = this.tweens.add({
        targets: cam,
        scrollX: 0,
        scrollY: 0,
        duration: 130,
        ease: 'Back.easeOut',
      });
      this.activeTweens.push(bumpTween);

      if (fx) {
        fx.lineStyle(3, BOARD_COLORS.rejectFlash, 0.85);
        fx.strokeRoundedRect(
          geom.originX - 10,
          geom.originY - 10,
          geom.boardWidth + 20,
          geom.boardHeight + 20,
          10,
        );
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0,
          duration: 180,
          ease: 'Quad.easeOut',
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if (solved || state.status === 'solved') {
      if (fx) {
        fx.lineStyle(4, BOARD_COLORS.solvedGlow, 0.95);
        fx.strokeRoundedRect(
          geom.originX - 12,
          geom.originY - 12,
          geom.boardWidth + 24,
          geom.boardHeight + 24,
          12,
        );
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0.25,
          duration: 360,
          ease: 'Sine.easeInOut',
        });
        this.activeTweens.push(fxTween);
      }
    }
  }
}
