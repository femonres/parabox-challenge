import Phaser from 'phaser';
import type {
  ColorId,
  Direction,
  EngineEvent,
  GoalDefinition,
  GridPos,
  SpaceId,
} from '@parabox/shared';
import {
  DIRECTIONS,
  inspectSpaceOpenings,
  isSpaceWall,
  type CompiledSpace,
  type EngineState,
  type EntityState,
  type SpaceSideOpeningInfo,
} from '@parabox/game-engine';
import { BOARD_COLORS, resolveColorSwatch, resolveSpaceTheme } from './palette';

export const MAX_VISUAL_DEPTH = 4;
export const MIN_SUBCELL_PX = 1.5;

const BOARD_PADDING = 36;
const HEADER_HEIGHT = 28;

export interface BoardRenderOptions {
  readonly themeColors?: ReadonlyMap<SpaceId, ColorId | null>;
  readonly peekOut?: boolean;
}

interface BoardGeometry {
  readonly originX: number;
  readonly originY: number;
  readonly cellSize: number;
  readonly boardWidth: number;
  readonly boardHeight: number;
}

interface EntityMoveOffset {
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
}

const spaceOpeningCache = new WeakMap<
  CompiledSpace,
  Record<Direction, SpaceSideOpeningInfo>
>();

function getSpaceOpenings(space: CompiledSpace): Record<Direction, SpaceSideOpeningInfo> {
  const cached = spaceOpeningCache.get(space);
  if (cached) {
    return cached;
  }
  const walls: GridPos[] = [];
  for (let y = 0; y < space.height; y += 1) {
    for (let x = 0; x < space.width; x += 1) {
      if (isSpaceWall(space, { x, y })) {
        walls.push({ x, y });
      }
    }
  }
  const info = inspectSpaceOpenings({
    width: space.width,
    height: space.height,
    walls,
  });
  spaceOpeningCache.set(space, info);
  return info;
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
  private themeColors: ReadonlyMap<SpaceId, ColorId | null> = new Map();
  private peekOut = false;
  private lastDirection: Direction = 'RIGHT';
  private activeTweens: Phaser.Tweens.Tween[] = [];
  private moveOffsets: Map<string, EntityMoveOffset> = new Map();
  private moveProgress = 1;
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

  public syncState(
    state: EngineState,
    events: ReadonlyArray<EngineEvent>,
    options?: BoardRenderOptions,
  ): void {
    this.currentState = state;
    if (options?.themeColors !== undefined) {
      this.themeColors = options.themeColors;
    }
    if (options?.peekOut !== undefined) {
      this.peekOut = options.peekOut;
    }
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
    this.moveOffsets.clear();
    this.moveProgress = 1;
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
    this.moveOffsets.clear();
    this.moveProgress = 1;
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
    this.clearTweens();

    const reduced = prefersReducedMotion();
    const hasPortalEvent = events.some(
      (e) => e.type === 'entered_box' || e.type === 'exited_box',
    );

    if (!reduced && !hasPortalEvent && !this.peekOut) {
      const movedEvents = events.filter((e) => e.type === 'entity_moved');
      if (movedEvents.length > 0) {
        this.moveOffsets.clear();
        for (const ev of movedEvents) {
          if (ev.type === 'entity_moved') {
            this.moveOffsets.set(ev.entityId, {
              fromX: ev.fromPos.x,
              fromY: ev.fromPos.y,
              toX: ev.toPos.x,
              toY: ev.toPos.y,
            });
          }
        }
        this.moveProgress = 0;
        const driver = { t: 0 };
        this.drawCurrentFrame(state);
        const moveTween = this.tweens.add({
          targets: driver,
          t: 1,
          duration: 95,
          ease: 'Cubic.easeOut',
          onUpdate: () => {
            if (this.isShutDown || this.currentState !== state) return;
            this.moveProgress = driver.t;
            this.drawCurrentFrame(state);
          },
          onComplete: () => {
            if (this.isShutDown || this.currentState !== state) return;
            this.moveOffsets.clear();
            this.moveProgress = 1;
            this.drawCurrentFrame(state);
          },
        });
        this.activeTweens.push(moveTween);
        this.animateEvents(events, state);
        return;
      }
    }

    this.drawCurrentFrame(state);
    this.animateEvents(events, state);
  }

  private drawCurrentFrame(state: EngineState): void {
    const g = this.boardGraphics;
    const fx = this.effectGraphics;
    if (!g || !fx || this.isShutDown) {
      return;
    }

    g.clear();

    const player = state.entities.get(state.compiled.playerEntityId);
    const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
    const activeSpace = state.compiled.spacesById.get(activeSpaceId);
    if (!activeSpace) {
      return;
    }

    const depth = player?.containmentStack.length ?? 0;
    const parentInstanceId = depth > 0 ? player?.containmentStack[depth - 1] : undefined;
    const parentEntityId =
      parentInstanceId !== undefined
        ? state.compiled.instanceToEntityId.get(parentInstanceId)
        : undefined;
    const parentEntity =
      parentEntityId !== undefined ? state.entities.get(parentEntityId) : undefined;
    const parentSpace =
      parentEntity !== undefined
        ? state.compiled.spacesById.get(parentEntity.spaceId)
        : undefined;

    // Peek Out mode: temporarily zoom out to show full parent space highlighting active container
    if (this.peekOut && parentEntity && parentSpace) {
      const parentGeom = this.computeGeometry(parentSpace);
      if (this.headerText) {
        this.headerText.setText(
          `PEEK OUT · PARENT ${parentSpace.spaceId} (${parentSpace.width}x${parentSpace.height}) · INSIDE ${parentInstanceId ?? ''}`,
        );
      }

      this.drawOuterFrame(g, parentGeom, parentSpace, undefined, false);
      this.drawSpaceContents(
        g,
        state,
        parentSpace,
        parentGeom.originX,
        parentGeom.originY,
        parentGeom.cellSize,
        0,
        false,
      );

      // Highlight the container the player is currently inside
      const hx = parentGeom.originX + parentEntity.position.x * parentGeom.cellSize;
      const hy = parentGeom.originY + parentEntity.position.y * parentGeom.cellSize;
      g.lineStyle(4, BOARD_COLORS.openingEntryExit, 0.95);
      g.strokeRoundedRect(hx - 3, hy - 3, parentGeom.cellSize + 6, parentGeom.cellSize + 6, 8);
      return;
    }

    const geom = this.computeGeometry(activeSpace);

    if (this.headerText) {
      const stackLabel =
        depth > 0 ? `DEPTH ${depth} · VIA ${parentInstanceId ?? ''}` : 'ROOT SPACE';
      this.headerText.setText(
        `SPACE ${activeSpace.spaceId} (${activeSpace.width}x${activeSpace.height}) · ${stackLabel}`,
      );
    }

    // Attenuated parent-space context backdrop ring when nested inside a container
    if (parentEntity && parentSpace) {
      this.drawParentContextHalo(g, geom, state, parentSpace, parentEntity);
    }

    this.drawOuterFrame(g, geom, activeSpace, parentEntity, depth > 0);
    this.drawSpaceContents(
      g,
      state,
      activeSpace,
      geom.originX,
      geom.originY,
      geom.cellSize,
      0,
      true,
    );
  }

  private drawParentContextHalo(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    state: EngineState,
    parentSpace: CompiledSpace,
    parentEntity: EntityState,
  ): void {
    const parentTheme = resolveSpaceTheme(
      this.themeColors.get(parentSpace.spaceId),
      parentSpace.spaceId,
      parentSpace.spaceId === state.compiled.rootSpaceId,
    );
    const haloPad = 24;
    const rx = geom.originX - haloPad;
    const ry = geom.originY - haloPad;
    const rw = geom.boardWidth + haloPad * 2;
    const rh = geom.boardHeight + haloPad * 2;

    g.fillStyle(parentTheme.floorA, 0.42);
    g.fillRoundedRect(rx, ry, rw, rh, 14);
    g.lineStyle(1.5, parentTheme.phaser, 0.32);
    g.strokeRoundedRect(rx, ry, rw, rh, 14);

    // Subtle directional cues showing what borders the parent container (wall/neighboring cell)
    const dirOffsets: ReadonlyArray<{
      readonly dir: Direction;
      readonly dx: number;
      readonly dy: number;
    }> = [
      { dir: 'UP', dx: 0, dy: -1 },
      { dir: 'DOWN', dx: 0, dy: 1 },
      { dir: 'LEFT', dx: -1, dy: 0 },
      { dir: 'RIGHT', dx: 1, dy: 0 },
    ];

    for (const item of dirOffsets) {
      const nx = parentEntity.position.x + item.dx;
      const ny = parentEntity.position.y + item.dy;
      const outOfBounds =
        nx < 0 || ny < 0 || nx >= parentSpace.width || ny >= parentSpace.height;
      const blockedByWall = !outOfBounds && isSpaceWall(parentSpace, { x: nx, y: ny });

      const stripColor =
        outOfBounds || blockedByWall ? parentTheme.wallBevel : parentTheme.floorB;
      const stripAlpha = outOfBounds || blockedByWall ? 0.55 : 0.25;

      g.fillStyle(stripColor, stripAlpha);
      if (item.dir === 'UP') {
        g.fillRect(geom.originX, ry + 2, geom.boardWidth, 10);
      } else if (item.dir === 'DOWN') {
        g.fillRect(geom.originX, geom.originY + geom.boardHeight + 12, geom.boardWidth, 10);
      } else if (item.dir === 'LEFT') {
        g.fillRect(rx + 2, geom.originY, 10, geom.boardHeight);
      } else {
        g.fillRect(geom.originX + geom.boardWidth + 12, geom.originY, 10, geom.boardHeight);
      }
    }
  }

  private drawOuterFrame(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    activeSpace: CompiledSpace,
    parentEntity: EntityState | undefined,
    showPerimeterOpenings: boolean,
  ): void {
    const pad = 10;
    const frameX = geom.originX - pad;
    const frameY = geom.originY - pad;
    const frameW = geom.boardWidth + pad * 2;
    const frameH = geom.boardHeight + pad * 2;

    const spaceTheme = resolveSpaceTheme(
      this.themeColors.get(activeSpace.spaceId),
      activeSpace.spaceId,
      false,
    );

    let borderColor: number = spaceTheme.phaser;
    if (parentEntity !== undefined) {
      if (parentEntity.color !== null) {
        borderColor = resolveColorSwatch(parentEntity.color).phaser;
      } else if (parentEntity.kind === 'recursive_box') {
        borderColor = BOARD_COLORS.recursiveBorder;
      } else {
        borderColor = spaceTheme.phaser;
      }
    }

    g.fillStyle(BOARD_COLORS.frameBg, 1);
    g.fillRoundedRect(frameX, frameY, frameW, frameH, 10);
    g.lineStyle(parentEntity ? 3 : 2, borderColor, 0.92);
    g.strokeRoundedRect(frameX, frameY, frameW, frameH, 10);

    // Highlight real perimeter openings on the active nested room
    if (showPerimeterOpenings) {
      this.drawPerimeterExitOpenings(g, geom, activeSpace);
    }
  }

  private drawPerimeterExitOpenings(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    space: CompiledSpace,
  ): void {
    const openings = getSpaceOpenings(space);

    for (const dir of DIRECTIONS) {
      const info = openings[dir];
      if (!info.canExit) {
        continue;
      }

      for (const cell of info.openCells) {
        const isCentralEntry =
          info.canEnter &&
          info.centralCell !== null &&
          cell.x === info.centralCell.x &&
          cell.y === info.centralCell.y;

        const color = isCentralEntry
          ? BOARD_COLORS.openingEntryExit
          : BOARD_COLORS.openingExitOnly;

        const cx = geom.originX + cell.x * geom.cellSize;
        const cy = geom.originY + cell.y * geom.cellSize;
        const barThickness = isCentralEntry ? 6 : 5;
        const barSpan = Math.max(10, Math.floor(geom.cellSize * 0.68));
        const offset = Math.floor((geom.cellSize - barSpan) / 2);

        g.fillStyle(color, 0.95);
        if (dir === 'UP') {
          g.fillRoundedRect(cx + offset, geom.originY - 12, barSpan, barThickness, 2);
          if (!isCentralEntry) {
            const mx = cx + geom.cellSize / 2;
            g.fillTriangle(mx - 4, geom.originY - 13, mx + 4, geom.originY - 13, mx, geom.originY - 18);
          }
        } else if (dir === 'DOWN') {
          const by = geom.originY + geom.boardHeight + 6;
          g.fillRoundedRect(cx + offset, by, barSpan, barThickness, 2);
          if (!isCentralEntry) {
            const mx = cx + geom.cellSize / 2;
            g.fillTriangle(mx - 4, by + 6, mx + 4, by + 6, mx, by + 11);
          }
        } else if (dir === 'LEFT') {
          g.fillRoundedRect(geom.originX - 12, cy + offset, barThickness, barSpan, 2);
          if (!isCentralEntry) {
            const my = cy + geom.cellSize / 2;
            g.fillTriangle(geom.originX - 13, my - 4, geom.originX - 13, my + 4, geom.originX - 18, my);
          }
        } else {
          const bx = geom.originX + geom.boardWidth + 6;
          g.fillRoundedRect(bx, cy + offset, barThickness, barSpan, 2);
          if (!isCentralEntry) {
            const my = cy + geom.cellSize / 2;
            g.fillTriangle(bx + 6, my - 4, bx + 6, my + 4, bx + 11, my);
          }
        }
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
    previewDepth: number,
    allowInterpolation: boolean,
  ): void {
    const isMini = previewDepth > 0;
    const satisfiedGoals = new Set(state.goalProgress.satisfiedGoalIds);
    const spaceTheme = resolveSpaceTheme(
      this.themeColors.get(space.spaceId),
      space.spaceId,
      space.spaceId === state.compiled.rootSpaceId,
    );

    // 1. Floor tiles & walls using synchronized space theme color
    for (let y = 0; y < space.height; y += 1) {
      for (let x = 0; x < space.width; x += 1) {
        const px = originX + x * cellSize;
        const py = originY + y * cellSize;
        const wall = isSpaceWall(space, { x, y });

        if (wall) {
          g.fillStyle(spaceTheme.wallFill, 1);
          g.fillRect(px, py, cellSize, cellSize);
          if (!isMini && cellSize >= 18) {
            const bevel = Math.max(2, Math.floor(cellSize * 0.1));
            g.fillStyle(spaceTheme.wallBevel, 0.85);
            g.fillRect(px, py, cellSize, bevel);
            g.fillRect(px, py, bevel, cellSize);
            g.fillStyle(spaceTheme.wallShadow, 0.9);
            g.fillRect(px, py + cellSize - bevel, cellSize, bevel);
            g.fillRect(px + cellSize - bevel, py, bevel, cellSize);
          }
        } else {
          const checker = (x + y) % 2 === 0 ? spaceTheme.floorA : spaceTheme.floorB;
          g.fillStyle(checker, 1);
          g.fillRect(px, py, cellSize, cellSize);
          if (!isMini) {
            g.lineStyle(1, BOARD_COLORS.gridLine, 0.55);
            g.strokeRect(px, py, cellSize, cellSize);
          }
        }
      }
    }

    // 2. Special Tiles (GR-01 extension point)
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

    // 4. Entities in this space (supporting smooth interpolation when active)
    const entitiesInSpace: EntityState[] = [];
    for (const entity of state.entities.values()) {
      if (entity.spaceId === space.spaceId) {
        entitiesInSpace.push(entity);
      }
    }

    for (const entity of entitiesInSpace) {
      let drawX = entity.position.x;
      let drawY = entity.position.y;
      if (allowInterpolation && this.moveProgress < 1) {
        const offset = this.moveOffsets.get(entity.entityId);
        if (offset) {
          drawX = offset.fromX + (offset.toX - offset.fromX) * this.moveProgress;
          drawY = offset.fromY + (offset.toY - offset.fromY) * this.moveProgress;
        }
      }
      const px = originX + drawX * cellSize;
      const py = originY + drawY * cellSize;
      this.drawEntity(g, state, entity, px, py, cellSize, previewDepth);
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
    const margin = Math.max(1, cellSize * 0.15);
    const size = Math.max(2, cellSize - margin * 2);

    const strokeWidth = isMini ? 1 : goal.required ? 2.5 : 1.5;
    const alpha = goal.required ? 0.95 : 0.6;

    if (satisfied) {
      g.fillStyle(BOARD_COLORS.goalSatisfiedFill, isMini ? 0.45 : 0.25);
      g.fillRoundedRect(
        px + margin * 0.5,
        py + margin * 0.5,
        Math.max(2, cellSize - margin),
        Math.max(2, cellSize - margin),
        isMini ? 1 : 5,
      );
    }

    if (goal.kind === 'player') {
      const strokeColor = satisfied
        ? BOARD_COLORS.goalSatisfiedFill
        : goal.required
          ? BOARD_COLORS.goalPlayerStroke
          : BOARD_COLORS.goalOptionalStroke;
      const outerR = Math.max(1.5, size * 0.45);
      g.lineStyle(strokeWidth, strokeColor, alpha);
      g.strokeCircle(cx, cy, outerR);

      // Differentiated player-silhouette emblem inside Player Goal
      if (!isMini && cellSize >= 20) {
        const headR = Math.max(2.5, outerR * 0.34);
        g.fillStyle(strokeColor, satisfied ? 0.9 : 0.55);
        g.fillCircle(cx, cy - outerR * 0.22, headR);
        g.fillRoundedRect(
          cx - outerR * 0.46,
          cy + outerR * 0.14,
          outerR * 0.92,
          outerR * 0.36,
          3,
        );
      } else {
        g.fillStyle(strokeColor, 0.7);
        g.fillCircle(cx, cy, Math.max(1, outerR * 0.38));
      }
      return;
    }

    if (goal.kind === 'colored') {
      const swatch = resolveColorSwatch(goal.requiredColor);
      const strokeColor = satisfied ? BOARD_COLORS.goalSatisfiedFill : swatch.phaser;
      g.lineStyle(strokeWidth, strokeColor, alpha);
      g.strokeRoundedRect(px + margin, py + margin, size, size, isMini ? 1 : 4);
      const r = Math.max(1.5, size * 0.28);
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

    // Box goal: recessed square socket with inner corner brackets
    const strokeColor = satisfied
      ? BOARD_COLORS.goalSatisfiedFill
      : goal.required
        ? BOARD_COLORS.goalBoxStroke
        : BOARD_COLORS.goalOptionalStroke;
    g.lineStyle(strokeWidth, strokeColor, alpha);
    g.strokeRoundedRect(px + margin, py + margin, size, size, isMini ? 1 : 4);
    if (!isMini && size >= 16) {
      const inner = Math.max(3, size * 0.24);
      g.lineStyle(1.2, strokeColor, 0.45);
      g.strokeRect(px + margin + inner, py + margin + inner, size - inner * 2, size - inner * 2);
    }
  }

  private drawEntity(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    entity: EntityState,
    px: number,
    py: number,
    cellSize: number,
    previewDepth: number,
  ): void {
    const isMini = previewDepth > 0;
    const inset = isMini ? Math.max(0.5, cellSize * 0.06) : Math.max(3, cellSize * 0.08);
    const x = px + inset;
    const y = py + inset;
    const size = Math.max(1.5, cellSize - inset * 2);

    if (entity.kind === 'player') {
      this.drawPlayer(g, x, y, size, isMini);
      return;
    }

    if (entity.kind === 'solid_box') {
      g.fillStyle(BOARD_COLORS.solidBoxFill, 1);
      g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
      g.lineStyle(isMini ? 0.8 : 2, BOARD_COLORS.solidBoxLight, 0.9);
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
      g.lineStyle(isMini ? 0.8 : 2, swatch.phaserLight, 0.95);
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

    // container_box or recursive_box (with live Droste recursion up to MAX_VISUAL_DEPTH)
    this.drawContainerEntity(g, state, entity, x, y, size, previewDepth);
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
    const radius = Math.max(1.2, size * 0.42);

    if (!isMini) {
      g.fillStyle(BOARD_COLORS.playerFill, 0.24);
      g.fillCircle(cx, cy, radius * 1.18);
    }

    g.fillStyle(BOARD_COLORS.playerFill, 1);
    g.fillCircle(cx, cy, radius);
    if (radius >= 2.5) {
      g.lineStyle(isMini ? 0.8 : 2.5, BOARD_COLORS.playerRim, 0.95);
      g.strokeCircle(cx, cy, radius);
    }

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
    previewDepth: number,
  ): void {
    const isMini = previewDepth > 0;
    const isRecursive = entity.kind === 'recursive_box';
    const targetSpace =
      entity.targetSpaceId !== null
        ? state.compiled.spacesById.get(entity.targetSpaceId)
        : undefined;

    const targetTheme =
      entity.targetSpaceId !== null
        ? resolveSpaceTheme(
            this.themeColors.get(entity.targetSpaceId),
            entity.targetSpaceId,
            entity.targetSpaceId === state.compiled.rootSpaceId,
          )
        : resolveColorSwatch(entity.color);

    const explicitSwatch = entity.color !== null ? resolveColorSwatch(entity.color) : null;
    const fillColor = explicitSwatch ? explicitSwatch.phaserDark : targetTheme.phaserDark;
    const borderColor = explicitSwatch
      ? explicitSwatch.phaser
      : isRecursive
        ? BOARD_COLORS.recursiveBorder
        : targetTheme.phaser;

    g.fillStyle(fillColor, 1);
    g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
    g.lineStyle(isMini ? Math.max(0.8, 1.4 - previewDepth * 0.2) : 3, borderColor, 1);
    g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);

    if (isRecursive && !isMini && size >= 24) {
      g.lineStyle(1.5, BOARD_COLORS.recursiveBorder, 0.72);
      g.strokeRoundedRect(x + 3, y + 3, size - 6, size - 6, 4);
    }

    // Immovable metal corner brackets & rivets
    if (entity.immovable && size >= 12) {
      this.drawImmovableRivets(g, x, y, size, isMini);
    }

    // Clone indicator badge (shared space with >= 2 physical instances, GR-05)
    const refCount =
      entity.targetSpaceId !== null
        ? (state.compiled.refsByTargetSpaceId.get(entity.targetSpaceId)?.length ?? 0)
        : 0;
    if (refCount >= 2 && !isMini && size >= 24) {
      this.drawCloneCornerBadge(g, x, y, size);
    }

    // Real perimeter openings carved proportionally along each side (Option A v2.0.0)
    if (targetSpace) {
      this.drawRealPerimeterOpeningsOnBox(g, x, y, size, targetSpace, isMini);
    }

    if (!targetSpace || size < 6) {
      return;
    }

    const innerPad = isMini ? Math.max(1, size * 0.1) : Math.max(6, size * 0.13);
    const innerX = x + innerPad;
    const innerY = y + innerPad;
    const innerSize = size - innerPad * 2;
    if (innerSize < 3) {
      return;
    }

    const miniCell = Math.min(innerSize / targetSpace.width, innerSize / targetSpace.height);

    // Live Droste reflection: cut off ONLY by MAX_VISUAL_DEPTH or subpixel cell threshold!
    if (previewDepth >= MAX_VISUAL_DEPTH || miniCell < MIN_SUBCELL_PX) {
      this.drawLeafCore(g, innerX, innerY, innerSize, borderColor, isRecursive);
      return;
    }

    const miniW = miniCell * targetSpace.width;
    const miniH = miniCell * targetSpace.height;
    const miniOriginX = innerX + (innerSize - miniW) / 2;
    const miniOriginY = innerY + (innerSize - miniH) / 2;

    this.drawSpaceContents(
      g,
      state,
      targetSpace,
      miniOriginX,
      miniOriginY,
      miniCell,
      previewDepth + 1,
      true,
    );
  }

  private drawRealPerimeterOpeningsOnBox(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    targetSpace: CompiledSpace,
    isMini: boolean,
  ): void {
    const openings = getSpaceOpenings(targetSpace);
    const notch = isMini ? Math.max(1.2, size * 0.12) : 5;
    const barThick = isMini ? 1.2 : 2.5;

    for (const dir of DIRECTIONS) {
      const info = openings[dir];
      if (!info.canExit) {
        continue;
      }
      const sideLen = dir === 'UP' || dir === 'DOWN' ? targetSpace.width : targetSpace.height;
      const slotSpan = size / sideLen;
      const gapSpan = Math.max(isMini ? 1.5 : 4, slotSpan * 0.72);

      for (const cell of info.openCells) {
        const slotIndex = dir === 'UP' || dir === 'DOWN' ? cell.x : cell.y;
        const slotStart = slotIndex * slotSpan + (slotSpan - gapSpan) / 2;
        const isCentralEntry =
          info.canEnter &&
          info.centralCell !== null &&
          cell.x === info.centralCell.x &&
          cell.y === info.centralCell.y;
        const accentColor = isCentralEntry
          ? BOARD_COLORS.openingEntryExit
          : BOARD_COLORS.openingExitOnly;

        g.fillStyle(BOARD_COLORS.background, 1);
        if (dir === 'UP') {
          g.fillRect(x + slotStart, y - 1.5, gapSpan, notch + 1.5);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x + slotStart, y - 1, gapSpan, barThick);
          if (!isMini && !isCentralEntry) {
            const mx = x + slotStart + gapSpan / 2;
            g.fillTriangle(mx - 2.5, y - 1.5, mx + 2.5, y - 1.5, mx, y - 5);
          }
        } else if (dir === 'DOWN') {
          g.fillRect(x + slotStart, y + size - notch, gapSpan, notch + 1.5);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x + slotStart, y + size - barThick + 0.5, gapSpan, barThick);
          if (!isMini && !isCentralEntry) {
            const mx = x + slotStart + gapSpan / 2;
            g.fillTriangle(mx - 2.5, y + size + 1.5, mx + 2.5, y + size + 1.5, mx, y + size + 5);
          }
        } else if (dir === 'LEFT') {
          g.fillRect(x - 1.5, y + slotStart, notch + 1.5, gapSpan);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x - 1, y + slotStart, barThick, gapSpan);
          if (!isMini && !isCentralEntry) {
            const my = y + slotStart + gapSpan / 2;
            g.fillTriangle(x - 1.5, my - 2.5, x - 1.5, my + 2.5, x - 5, my);
          }
        } else {
          g.fillRect(x + size - notch, y + slotStart, notch + 1.5, gapSpan);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x + size - barThick + 0.5, y + slotStart, barThick, gapSpan);
          if (!isMini && !isCentralEntry) {
            const my = y + slotStart + gapSpan / 2;
            g.fillTriangle(x + size + 1.5, my - 2.5, x + size + 1.5, my + 2.5, x + size + 5, my);
          }
        }
      }
    }
  }

  private drawImmovableRivets(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    isMini: boolean,
  ): void {
    const rivetR = isMini ? 1 : 2.3;
    const pad = isMini ? 2.5 : 5;
    g.fillStyle(BOARD_COLORS.immovableRivet, 0.92);
    g.fillCircle(x + pad, y + pad, rivetR);
    g.fillCircle(x + size - pad, y + pad, rivetR);
    g.fillCircle(x + pad, y + size - pad, rivetR);
    g.fillCircle(x + size - pad, y + size - pad, rivetR);

    if (!isMini) {
      g.lineStyle(2, BOARD_COLORS.immovableMetal, 0.85);
      const arm = Math.max(5, size * 0.16);
      // Top-left & bottom-right steel brackets
      g.strokePoints([
        new Phaser.Geom.Point(x + 1, y + arm),
        new Phaser.Geom.Point(x + 1, y + 1),
        new Phaser.Geom.Point(x + arm, y + 1),
      ]);
      g.strokePoints([
        new Phaser.Geom.Point(x + size - arm, y + size - 1),
        new Phaser.Geom.Point(x + size - 1, y + size - 1),
        new Phaser.Geom.Point(x + size - 1, y + size - arm),
      ]);
    }
  }

  private drawCloneCornerBadge(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
  ): void {
    const bx = x + size - 10;
    const by = y + 10;
    g.fillStyle(BOARD_COLORS.background, 0.9);
    g.fillRoundedRect(bx - 7, by - 5, 14, 10, 3);
    g.lineStyle(1.4, BOARD_COLORS.cloneLink, 0.95);
    g.strokeCircle(bx - 2.2, by, 2.6);
    g.strokeCircle(bx + 2.2, by, 2.6);
  }

  private drawLeafCore(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    accentColor: number,
    isRecursive: boolean,
  ): void {
    g.lineStyle(1, accentColor, 0.6);
    g.strokeRect(x + size * 0.12, y + size * 0.12, size * 0.76, size * 0.76);
    if (isRecursive && size >= 6) {
      const cx = x + size / 2;
      const cy = y + size / 2;
      const r = Math.max(1.2, size * 0.14);
      g.lineStyle(1, accentColor, 0.85);
      g.strokeCircle(cx - r * 0.9, cy, r);
      g.strokeCircle(cx + r * 0.9, cy, r);
    }
  }

  private animateEvents(events: ReadonlyArray<EngineEvent>, state: EngineState): void {
    if (events.length === 0 || prefersReducedMotion() || !this.cameras?.main) {
      return;
    }

    const fx = this.effectGraphics;
    const cam = this.cameras.main;
    const player = state.entities.get(state.compiled.playerEntityId);
    const activeSpace = state.compiled.spacesById.get(
      player?.spaceId ?? state.compiled.rootSpaceId,
    );
    if (!activeSpace) {
      return;
    }
    const geom = this.computeGeometry(activeSpace);

    const swallowed = events.find((e) => e.type === 'entered_box' && e.cause === 'swallowed');
    const entered = events.find((e) => e.type === 'entered_box' && e.entityKind === 'player');
    const exited = events.find((e) => e.type === 'exited_box' && e.entityKind === 'player');
    const rejected = events.find((e) => e.type === 'action_rejected');
    const solved = events.find((e) => e.type === 'level_solved');

    if (swallowed && swallowed.type === 'entered_box' && fx) {
      const container = state.entities.get(swallowed.containerEntityId);
      const targetPos = container && container.spaceId === activeSpace.spaceId
        ? container.position
        : swallowed.fromPos;
      const cx = geom.originX + (targetPos.x + 0.5) * geom.cellSize;
      const cy = geom.originY + (targetPos.y + 0.5) * geom.cellSize;
      const driver = { r: geom.cellSize * 0.75, alpha: 0.95 };
      const swallowTween = this.tweens.add({
        targets: driver,
        r: geom.cellSize * 0.12,
        alpha: 0,
        duration: 220,
        ease: 'Cubic.easeIn',
        onUpdate: () => {
          if (this.isShutDown || !this.effectGraphics) return;
          this.effectGraphics.clear();
          this.effectGraphics.lineStyle(3, BOARD_COLORS.swallowGlow, driver.alpha);
          this.effectGraphics.strokeCircle(cx, cy, driver.r);
          this.effectGraphics.lineStyle(1.5, BOARD_COLORS.openingEntryExit, driver.alpha * 0.8);
          this.effectGraphics.strokeCircle(cx, cy, driver.r * 0.6);
        },
        onComplete: () => {
          this.effectGraphics?.clear();
        },
      });
      this.activeTweens.push(swallowTween);
    }

    if (entered && entered.type === 'entered_box') {
      // Directed zoom into interior space
      cam.setZoom(0.78);
      const offsetX = entered.direction === 'RIGHT' ? -12 : entered.direction === 'LEFT' ? 12 : 0;
      const offsetY = entered.direction === 'DOWN' ? -12 : entered.direction === 'UP' ? 12 : 0;
      cam.setScroll(offsetX, offsetY);

      const zoomTween = this.tweens.add({
        targets: cam,
        zoom: 1,
        scrollX: 0,
        scrollY: 0,
        duration: 210,
        ease: 'Cubic.easeOut',
      });
      this.activeTweens.push(zoomTween);

      if (fx) {
        const px = geom.originX + (entered.toPos.x + 0.5) * geom.cellSize;
        const py = geom.originY + (entered.toPos.y + 0.5) * geom.cellSize;
        fx.clear();
        fx.lineStyle(3, BOARD_COLORS.openingEntryExit, 0.9);
        fx.strokeCircle(px, py, geom.cellSize * 0.55);
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0,
          duration: 240,
          ease: 'Quad.easeOut',
          onComplete: () => {
            this.effectGraphics?.clear();
            this.effectGraphics?.setAlpha(1);
          },
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if (exited && exited.type === 'exited_box') {
      cam.setZoom(1.2);
      const offsetX = exited.direction === 'RIGHT' ? 10 : exited.direction === 'LEFT' ? -10 : 0;
      const offsetY = exited.direction === 'DOWN' ? 10 : exited.direction === 'UP' ? -10 : 0;
      cam.setScroll(offsetX, offsetY);

      const zoomTween = this.tweens.add({
        targets: cam,
        zoom: 1,
        scrollX: 0,
        scrollY: 0,
        duration: 210,
        ease: 'Cubic.easeOut',
      });
      this.activeTweens.push(zoomTween);

      if (fx) {
        const px = geom.originX + (exited.toPos.x + 0.5) * geom.cellSize;
        const py = geom.originY + (exited.toPos.y + 0.5) * geom.cellSize;
        fx.clear();
        fx.lineStyle(3, BOARD_COLORS.containerBorder, 0.9);
        fx.strokeCircle(px, py, geom.cellSize * 0.5);
        fx.setAlpha(1);
        const fxTween = this.tweens.add({
          targets: fx,
          alpha: 0,
          duration: 240,
          ease: 'Quad.easeOut',
          onComplete: () => {
            this.effectGraphics?.clear();
            this.effectGraphics?.setAlpha(1);
          },
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if (rejected && rejected.type === 'action_rejected') {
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
        const flashColor =
          rejected.reason === 'BLOCKED_BY_IMMOVABLE'
            ? BOARD_COLORS.immovableMetal
            : BOARD_COLORS.rejectFlash;
        fx.clear();
        fx.lineStyle(3, flashColor, 0.85);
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
          onComplete: () => {
            this.effectGraphics?.clear();
            this.effectGraphics?.setAlpha(1);
          },
        });
        this.activeTweens.push(fxTween);
      }
      return;
    }

    if ((solved || state.status === 'solved') && fx) {
      const centerX = geom.originX + geom.boardWidth / 2;
      const centerY = geom.originY + geom.boardHeight / 2;
      const maxR = Math.max(geom.boardWidth, geom.boardHeight) * 0.62;
      const driver = { p: 0 };

      const solveTween = this.tweens.add({
        targets: driver,
        p: 1,
        duration: 420,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          if (this.isShutDown || !this.effectGraphics) return;
          const t = driver.p;
          const alpha = 1 - t * 0.85;
          this.effectGraphics.clear();
          this.effectGraphics.lineStyle(4, BOARD_COLORS.solvedGlow, alpha);
          this.effectGraphics.strokeRoundedRect(
            geom.originX - 12,
            geom.originY - 12,
            geom.boardWidth + 24,
            geom.boardHeight + 24,
            12,
          );
          this.effectGraphics.lineStyle(2.5, BOARD_COLORS.openingEntryExit, alpha * 0.85);
          this.effectGraphics.strokeCircle(centerX, centerY, maxR * t);

          // 8 deterministic geometric celebration sparks radiating outward
          for (let i = 0; i < 8; i += 1) {
            const angle = (i * Math.PI) / 4;
            const dist = maxR * (0.25 + 0.7 * t);
            const sx = centerX + Math.cos(angle) * dist;
            const sy = centerY + Math.sin(angle) * dist;
            this.effectGraphics.fillStyle(
              i % 2 === 0 ? BOARD_COLORS.solvedGlow : BOARD_COLORS.openingExitOnly,
              alpha,
            );
            this.effectGraphics.fillCircle(sx, sy, Math.max(2, 5 * (1 - t * 0.6)));
          }
        },
        onComplete: () => {
          if (this.isShutDown || !this.effectGraphics) return;
          this.effectGraphics.clear();
          this.effectGraphics.lineStyle(3, BOARD_COLORS.solvedGlow, 0.45);
          this.effectGraphics.strokeRoundedRect(
            geom.originX - 12,
            geom.originY - 12,
            geom.boardWidth + 24,
            geom.boardHeight + 24,
            12,
          );
        },
      });
      this.activeTweens.push(solveTween);
    }
  }
}
