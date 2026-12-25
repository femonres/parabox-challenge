import Phaser from 'phaser';
import type {
  ColorId,
  Direction,
  EngineEvent,
  GoalDefinition,
  GridPos,
  SpaceId,
  SpecialTileDefinition,
} from '@parabox/shared';
import {
  DIRECTIONS,
  getActiveParentContext,
  getChannelStates,
  getEffectiveSpace,
  getVirtualAnchorEntity,
  inspectSpaceOpenings,
  isGateOpenAt,
  isSpaceWall,
  parseVirtualSpaceId,
  transformDirection,
  type ActiveParentContext,
  type CompiledSpace,
  type EngineState,
  type EntityState,
  type SpaceSideOpeningInfo,
} from '@parabox/game-engine';
import {
  BOARD_COLORS,
  resolveChannelSwatch,
  resolveColorSwatch,
  resolveSpaceTheme,
  type ColorSwatch,
} from './palette';

export const MAX_VISUAL_DEPTH = 4;
export const MIN_SUBCELL_PX = 1.5;

const BOARD_PADDING = 28;
const HEADER_HEIGHT = 26;
const NESTED_VIEWPORT_FILL = 0.7;
const RT_SIZE = 192;
const MAX_RTT_SPACES = 20;
const PORTAL_TRANSITION_MS = 250;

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
  readonly frameX: number;
  readonly frameY: number;
  readonly frameSize: number;
}

interface EntityWaypointPath {
  readonly waypoints: ReadonlyArray<GridPos>;
  readonly isSwap: boolean;
  readonly swapArcSign: number;
}

interface CrossingEntityAnim {
  readonly entity: EntityState;
  readonly startX: number;
  readonly startY: number;
  readonly startSize: number;
  readonly endX: number;
  readonly endY: number;
  readonly endSize: number;
}

interface RttStampRequest {
  readonly targetSpaceId: SpaceId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly flipH: boolean;
  readonly flipV: boolean;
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

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function readStringConfig(tile: SpecialTileDefinition, key: string): string | null {
  const val = tile.config[key];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

function readDirectionConfig(tile: SpecialTileDefinition): Direction {
  const dir = tile.config.direction;
  if (dir === 'UP' || dir === 'DOWN' || dir === 'LEFT' || dir === 'RIGHT') {
    return dir;
  }
  return 'RIGHT';
}

export class RecursiveBoardScene extends Phaser.Scene {
  private parentGraphics: Phaser.GameObjects.Graphics | null = null;
  private parentRttLayer: Phaser.GameObjects.RenderTexture | null = null;
  private veilGraphics: Phaser.GameObjects.Graphics | null = null;
  private boardGraphics: Phaser.GameObjects.Graphics | null = null;
  private activeRttLayer: Phaser.GameObjects.RenderTexture | null = null;
  private foregroundGraphics: Phaser.GameObjects.Graphics | null = null;
  private effectGraphics: Phaser.GameObjects.Graphics | null = null;
  private headerText: Phaser.GameObjects.Text | null = null;

  private rttScratch: Phaser.GameObjects.Graphics | null = null;
  private rttPoolA: Map<SpaceId, Phaser.GameObjects.RenderTexture> = new Map();
  private rttPoolB: Map<SpaceId, Phaser.GameObjects.RenderTexture> = new Map();
  private rttSupported = false;

  private currentState: EngineState | null = null;
  private themeColors: ReadonlyMap<SpaceId, ColorId | null> = new Map();
  private peekOut = false;
  private lastDirection: Direction = 'RIGHT';
  private activeTweens: Phaser.Tweens.Tween[] = [];
  private movePaths: Map<string, EntityWaypointPath> = new Map();
  private moveProgress = 1;
  private hiddenCrossingIds: Set<string> = new Set();
  private isReady = false;
  private isShutDown = false;

  constructor() {
    super({ key: 'RecursiveBoardScene' });
  }

  public create(): void {
    this.isShutDown = false;
    this.cameras.main.setBackgroundColor(BOARD_COLORS.background);

    this.rttSupported =
      this.game.renderer?.type === Phaser.WEBGL &&
      typeof this.make?.renderTexture === 'function' &&
      typeof this.add?.renderTexture === 'function';

    const viewW = Math.max(120, Math.floor(this.scale.width));
    const viewH = Math.max(120, Math.floor(this.scale.height));

    this.parentGraphics = this.add.graphics().setDepth(1);
    if (this.rttSupported) {
      try {
        this.parentRttLayer = this.add
          .renderTexture(0, 0, viewW, viewH)
          .setOrigin(0, 0)
          .setDepth(2);
        this.activeRttLayer = this.add
          .renderTexture(0, 0, viewW, viewH)
          .setOrigin(0, 0)
          .setDepth(5);
        this.rttScratch = this.make.graphics({ x: 0, y: 0 }, false);
      } catch {
        this.rttSupported = false;
        this.destroyRttResources();
      }
    }

    this.veilGraphics = this.add.graphics().setDepth(3);
    this.boardGraphics = this.add.graphics().setDepth(4);
    this.foregroundGraphics = this.add.graphics().setDepth(6);
    this.effectGraphics = this.add.graphics().setDepth(7);
    this.headerText = this.add
      .text(12, 7, '', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: '11px',
        color: '#93c5fd',
      })
      .setDepth(8);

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
    const viewW = Math.max(120, Math.floor(this.scale.width));
    const viewH = Math.max(120, Math.floor(this.scale.height));
    try {
      this.parentRttLayer?.resize(viewW, viewH);
      this.activeRttLayer?.resize(viewW, viewH);
    } catch {
      this.rttSupported = false;
      this.destroyRttResources();
    }
    this.clearTweens();
    this.redraw(this.currentState, []);
  }

  private handleShutdown(): void {
    this.isShutDown = true;
    this.isReady = false;
    this.clearTweens();
    if (this.scale) {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    }
    this.destroyRttResources();
    this.parentGraphics = null;
    this.veilGraphics = null;
    this.boardGraphics = null;
    this.foregroundGraphics = null;
    this.effectGraphics = null;
    this.headerText = null;
  }

  private destroyRttResources(): void {
    for (const rt of this.rttPoolA.values()) {
      try {
        rt.destroy();
      } catch {
        // Ignore teardown errors
      }
    }
    for (const rt of this.rttPoolB.values()) {
      try {
        rt.destroy();
      } catch {
        // Ignore teardown errors
      }
    }
    this.rttPoolA.clear();
    this.rttPoolB.clear();
    try {
      this.parentRttLayer?.destroy();
    } catch {
      // Ignore
    }
    try {
      this.activeRttLayer?.destroy();
    } catch {
      // Ignore
    }
    try {
      this.rttScratch?.destroy();
    } catch {
      // Ignore
    }
    this.parentRttLayer = null;
    this.activeRttLayer = null;
    this.rttScratch = null;
  }

  private clearTweens(): void {
    for (const tween of this.activeTweens) {
      tween.stop();
    }
    this.activeTweens = [];
    this.movePaths.clear();
    this.moveProgress = 1;
    this.hiddenCrossingIds.clear();
    this.foregroundGraphics?.clear();
    this.effectGraphics?.clear();
    this.effectGraphics?.setAlpha(1);
    this.resetCamera();
  }

  private resetCamera(): void {
    if (!this.cameras?.main) {
      return;
    }
    const cam = this.cameras.main;
    cam.setZoom(1);
    cam.setScroll(0, 0);
    if (this.headerText) {
      this.headerText.setScale(1);
      this.headerText.setPosition(12, 7);
    }
  }

  private applyVirtualCamera(scale: number, focusX: number, focusY: number): void {
    const cam = this.cameras?.main;
    if (!cam) {
      return;
    }
    const viewW = Math.max(120, this.scale.width);
    const viewH = Math.max(120, this.scale.height);
    const safeScale = clamp(scale, 0.14, 6.0);
    cam.setZoom(safeScale);
    cam.centerOn(focusX, focusY);

    if (this.headerText) {
      const inv = 1 / safeScale;
      const topLeftX = focusX - (viewW * 0.5) * inv;
      const topLeftY = focusY - (viewH * 0.5) * inv;
      this.headerText.setScale(inv);
      this.headerText.setPosition(topLeftX + 12 * inv, topLeftY + 7 * inv);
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

  private resolveTheme(state: EngineState, spaceId: SpaceId): ColorSwatch {
    const parsedVirtual = parseVirtualSpaceId(spaceId);
    if (parsedVirtual) {
      if (parsedVirtual.kind === 'inf') {
        const base = resolveColorSwatch('purple');
        return {
          ...base,
          floorA: BOARD_COLORS.infinityFloorA,
          floorB: BOARD_COLORS.infinityFloorB,
        };
      }
      const base = resolveColorSwatch('cyan');
      return {
        ...base,
        floorA: BOARD_COLORS.epsilonFloorA,
        floorB: BOARD_COLORS.epsilonFloorB,
      };
    }

    return resolveSpaceTheme(
      this.themeColors.get(spaceId),
      spaceId,
      spaceId === state.compiled.rootSpaceId,
    );
  }

  private getEntitiesInSpace(state: EngineState, spaceId: SpaceId): EntityState[] {
    const list: EntityState[] = [];
    for (const entity of state.entities.values()) {
      if (entity.spaceId === spaceId) {
        list.push(entity);
      }
    }
    const anchor = getVirtualAnchorEntity(state.compiled, spaceId);
    if (anchor) {
      list.push(anchor);
    }
    return list;
  }

  private computeGeometry(space: CompiledSpace, nested: boolean): BoardGeometry {
    const viewW = Math.max(120, this.scale.width);
    const viewH = Math.max(120, this.scale.height);
    const availW = Math.max(80, viewW - BOARD_PADDING * 2);
    const availH = Math.max(80, viewH - BOARD_PADDING * 2 - HEADER_HEIGHT);

    const fillRatio = nested ? NESTED_VIEWPORT_FILL : 1;
    const maxW = availW * fillRatio;
    const maxH = availH * fillRatio;

    const cellSize = Math.max(
      12,
      Math.floor(Math.min(maxW / space.width, maxH / space.height)),
    );
    const boardWidth = cellSize * space.width;
    const boardHeight = cellSize * space.height;
    const originX = Math.floor((viewW - boardWidth) / 2);
    const originY = Math.floor(HEADER_HEIGHT + (viewH - HEADER_HEIGHT - boardHeight) / 2);

    const pad = nested ? 8 : 10;
    const frameSize = Math.max(boardWidth, boardHeight) + pad * 2;
    const frameX = Math.floor(originX + boardWidth / 2 - frameSize / 2);
    const frameY = Math.floor(originY + boardHeight / 2 - frameSize / 2);

    return {
      originX,
      originY,
      cellSize,
      boardWidth,
      boardHeight,
      frameX,
      frameY,
      frameSize,
    };
  }

  private redraw(state: EngineState, events: ReadonlyArray<EngineEvent>): void {
    // Rapid-input safety: immediately finalize/cancel prior animation without blocking inputs.
    this.clearTweens();

    const reduced = prefersReducedMotion();
    const player = state.entities.get(state.compiled.playerEntityId);
    const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
    const activeSpace = getEffectiveSpace(state.compiled, activeSpaceId);
    if (!activeSpace) {
      return;
    }

    const parentCtx = getActiveParentContext(state);

    if (!reduced && !this.peekOut && events.length > 0) {
      // 1. Check for player portal transition (logarithmic zoom + threshold crossing)
      const portalHandled = this.tryStartPortalTransition(state, events, activeSpace, parentCtx);
      if (portalHandled) {
        this.animateSecondaryEffects(events, state, activeSpace, parentCtx !== null);
        return;
      }

      // 2. Check for smooth movement / swap / multi-cell ice slide trajectories
      const pathHandled = this.tryStartMovePathAnimation(state, events, activeSpace, parentCtx);
      if (pathHandled) {
        this.animateSecondaryEffects(events, state, activeSpace, parentCtx !== null);
        return;
      }
    }

    this.drawCurrentFrame(state);
    this.animateSecondaryEffects(events, state, activeSpace, parentCtx !== null);
  }

  private tryStartPortalTransition(
    state: EngineState,
    events: ReadonlyArray<EngineEvent>,
    activeSpace: CompiledSpace,
    parentCtx: ActiveParentContext | null,
  ): boolean {
    let lastPlayerPortal: Extract<EngineEvent, { type: 'entered_box' | 'exited_box' }> | null =
      null;
    for (const ev of events) {
      if ((ev.type === 'entered_box' || ev.type === 'exited_box') && ev.entityKind === 'player') {
        lastPlayerPortal = ev;
      }
    }
    if (!lastPlayerPortal) {
      return false;
    }

    const viewW = Math.max(120, this.scale.width);
    const viewH = Math.max(120, this.scale.height);
    const viewCenterX = viewW / 2;
    const viewCenterY = viewH / 2;

    if (lastPlayerPortal.type === 'entered_box' && parentCtx !== null) {
      const parentSpace = getEffectiveSpace(state.compiled, parentCtx.parentSpaceId);
      if (!parentSpace) {
        return false;
      }
      const activeGeom = this.computeGeometry(activeSpace, true);
      const standaloneParent = this.computeGeometry(parentSpace, false);
      const parentCellSize = activeGeom.frameSize;
      const flipH = parentCtx.parentContainer.flipH;
      const flipV = parentCtx.parentContainer.flipV;

      const pcCol = flipH
        ? parentSpace.width - 1 - parentCtx.parentContainer.position.x
        : parentCtx.parentContainer.position.x;
      const pcRow = flipV
        ? parentSpace.height - 1 - parentCtx.parentContainer.position.y
        : parentCtx.parentContainer.position.y;

      const parentGridOriginX = activeGeom.frameX - pcCol * parentCellSize;
      const parentGridOriginY = activeGeom.frameY - pcRow * parentCellSize;
      const parentCenterX = parentGridOriginX + (parentSpace.width * parentCellSize) / 2;
      const parentCenterY = parentGridOriginY + (parentSpace.height * parentCellSize) / 2;

      const s0 = clamp(standaloneParent.cellSize / parentCellSize, 0.2, 0.72);

      // Collect entities that crossed into activeSpace during this step
      const crossings: CrossingEntityAnim[] = [];
      for (const ev of events) {
        if (ev.type === 'entered_box' && ev.toSpaceId === activeSpace.spaceId) {
          const ent = state.entities.get(ev.entityId);
          if (!ent || ent.spaceId !== activeSpace.spaceId) continue;
          const fromCol = flipH ? parentSpace.width - 1 - ev.fromPos.x : ev.fromPos.x;
          const fromRow = flipV ? parentSpace.height - 1 - ev.fromPos.y : ev.fromPos.y;
          crossings.push({
            entity: ent,
            startX: parentGridOriginX + (fromCol + 0.5) * parentCellSize,
            startY: parentGridOriginY + (fromRow + 0.5) * parentCellSize,
            startSize: parentCellSize * 0.84,
            endX: activeGeom.originX + (ent.position.x + 0.5) * activeGeom.cellSize,
            endY: activeGeom.originY + (ent.position.y + 0.5) * activeGeom.cellSize,
            endSize: activeGeom.cellSize * 0.84,
          });
          this.hiddenCrossingIds.add(ent.entityId);
        }
      }

      this.drawCurrentFrame(state);

      const driver = { t: 0 };
      const applyStep = (t: number) => {
        const ease = easeInOutCubic(clamp(t, 0, 1));
        const scale = s0 * Math.pow(1 / s0, ease);
        const u = Math.abs(1 / s0 - 1) > 1e-4 ? (1 / scale - 1) / (1 / s0 - 1) : 1 - ease;
        const focusX = viewCenterX + (parentCenterX - viewCenterX) * u;
        const focusY = viewCenterY + (parentCenterY - viewCenterY) * u;
        this.applyVirtualCamera(scale, focusX, focusY);
        this.drawCrossingEntities(state, crossings, ease);
      };

      applyStep(0);
      const tween = this.tweens.add({
        targets: driver,
        t: 1,
        duration: PORTAL_TRANSITION_MS,
        ease: 'Linear',
        onUpdate: () => {
          if (this.isShutDown || this.currentState !== state) return;
          applyStep(driver.t);
        },
        onComplete: () => {
          if (this.isShutDown || this.currentState !== state) return;
          this.hiddenCrossingIds.clear();
          this.foregroundGraphics?.clear();
          this.resetCamera();
          this.drawCurrentFrame(state);
        },
      });
      this.activeTweens.push(tween);
      return true;
    }

    if (lastPlayerPortal.type === 'exited_box') {
      const hasParent = parentCtx !== null;
      const activeGeom = this.computeGeometry(activeSpace, hasParent);
      const container =
        state.entities.get(lastPlayerPortal.containerEntityId) ??
        getVirtualAnchorEntity(state.compiled, activeSpace.spaceId);
      if (!container || container.spaceId !== activeSpace.spaceId) {
        return false;
      }

      const fromSpace = getEffectiveSpace(state.compiled, lastPlayerPortal.fromSpaceId);
      const contCenterX = activeGeom.originX + (container.position.x + 0.5) * activeGeom.cellSize;
      const contCenterY = activeGeom.originY + (container.position.y + 0.5) * activeGeom.cellSize;

      const desiredBoxPixels = Math.min(viewW, viewH - HEADER_HEIGHT) * NESTED_VIEWPORT_FILL;
      const s0 = clamp(desiredBoxPixels / activeGeom.cellSize, 1.85, 4.4);

      const crossings: CrossingEntityAnim[] = [];
      const contInset = Math.max(3, activeGeom.cellSize * 0.08);
      const contInnerSize = Math.max(4, activeGeom.cellSize - contInset * 2);
      const miniPad = Math.max(4, contInnerSize * 0.12);
      const miniArea = Math.max(4, contInnerSize - miniPad * 2);

      for (const ev of events) {
        if (ev.type === 'exited_box' && ev.toSpaceId === activeSpace.spaceId) {
          const ent = state.entities.get(ev.entityId);
          if (!ent || ent.spaceId !== activeSpace.spaceId) continue;

          let startX = contCenterX;
          let startY = contCenterY;
          let startSize = activeGeom.cellSize * 0.25;
          if (fromSpace) {
            const miniCell = Math.min(miniArea / fromSpace.width, miniArea / fromSpace.height);
            const miniW = miniCell * fromSpace.width;
            const miniH = miniCell * fromSpace.height;
            const miniOX = contCenterX - miniW / 2;
            const miniOY = contCenterY - miniH / 2;
            const fx = container.flipH ? fromSpace.width - 1 - ev.fromPos.x : ev.fromPos.x;
            const fy = container.flipV ? fromSpace.height - 1 - ev.fromPos.y : ev.fromPos.y;
            startX = miniOX + (fx + 0.5) * miniCell;
            startY = miniOY + (fy + 0.5) * miniCell;
            startSize = Math.max(3, miniCell * 0.84);
          }

          crossings.push({
            entity: ent,
            startX,
            startY,
            startSize,
            endX: activeGeom.originX + (ent.position.x + 0.5) * activeGeom.cellSize,
            endY: activeGeom.originY + (ent.position.y + 0.5) * activeGeom.cellSize,
            endSize: activeGeom.cellSize * 0.84,
          });
          this.hiddenCrossingIds.add(ent.entityId);
        }
      }

      this.drawCurrentFrame(state);

      const driver = { t: 0 };
      const applyStep = (t: number) => {
        const ease = easeInOutCubic(clamp(t, 0, 1));
        const scale = s0 * Math.pow(1 / s0, ease);
        const u = Math.abs(1 / s0 - 1) > 1e-4 ? (1 / scale - 1) / (1 / s0 - 1) : 1 - ease;
        const focusX = viewCenterX + (contCenterX - viewCenterX) * u;
        const focusY = viewCenterY + (contCenterY - viewCenterY) * u;
        this.applyVirtualCamera(scale, focusX, focusY);
        this.drawCrossingEntities(state, crossings, ease);
      };

      applyStep(0);
      const tween = this.tweens.add({
        targets: driver,
        t: 1,
        duration: PORTAL_TRANSITION_MS,
        ease: 'Linear',
        onUpdate: () => {
          if (this.isShutDown || this.currentState !== state) return;
          applyStep(driver.t);
        },
        onComplete: () => {
          if (this.isShutDown || this.currentState !== state) return;
          this.hiddenCrossingIds.clear();
          this.foregroundGraphics?.clear();
          this.resetCamera();
          this.drawCurrentFrame(state);
        },
      });
      this.activeTweens.push(tween);
      return true;
    }

    return false;
  }

  private drawCrossingEntities(
    state: EngineState,
    crossings: ReadonlyArray<CrossingEntityAnim>,
    ease: number,
  ): void {
    const fg = this.foregroundGraphics;
    if (!fg || this.isShutDown) {
      return;
    }
    fg.clear();
    for (const c of crossings) {
      const x = c.startX + (c.endX - c.startX) * ease;
      const y = c.startY + (c.endY - c.startY) * ease;
      const size = c.startSize * Math.pow(c.endSize / Math.max(1, c.startSize), ease);
      const cellSize = size / 0.84;
      this.drawEntity(
        fg,
        state,
        c.entity,
        x - cellSize / 2,
        y - cellSize / 2,
        cellSize,
        0,
        null,
      );
    }
  }

  private tryStartMovePathAnimation(
    state: EngineState,
    events: ReadonlyArray<EngineEvent>,
    activeSpace: CompiledSpace,
    _parentCtx: ActiveParentContext | null,
  ): boolean {
    const movedInActive = events.filter(
      (e): e is Extract<EngineEvent, { type: 'entity_moved' }> =>
        e.type === 'entity_moved' && e.spaceId === activeSpace.spaceId,
    );
    if (movedInActive.length === 0) {
      return false;
    }

    const waypointsByEntity = new Map<string, GridPos[]>();
    const swapEntityIds = new Set<string>();
    let swapOrder = 0;
    const swapSignByEntity = new Map<string, number>();

    for (const ev of movedInActive) {
      let list = waypointsByEntity.get(ev.entityId);
      if (!list) {
        list = [{ x: ev.fromPos.x, y: ev.fromPos.y }];
        waypointsByEntity.set(ev.entityId, list);
      }
      list.push({ x: ev.toPos.x, y: ev.toPos.y });
      if (ev.cause === 'swapped') {
        swapEntityIds.add(ev.entityId);
        if (!swapSignByEntity.has(ev.entityId)) {
          swapSignByEntity.set(ev.entityId, swapOrder % 2 === 0 ? 1 : -1);
          swapOrder += 1;
        }
      }
    }

    let maxSegments = 1;
    this.movePaths.clear();
    for (const [entityId, pts] of waypointsByEntity) {
      maxSegments = Math.max(maxSegments, pts.length - 1);
      this.movePaths.set(entityId, {
        waypoints: pts,
        isSwap: swapEntityIds.has(entityId),
        swapArcSign: swapSignByEntity.get(entityId) ?? 1,
      });
    }

    const duration =
      swapEntityIds.size > 0
        ? 135
        : Math.min(220, 95 + Math.max(0, maxSegments - 1) * 35);

    this.moveProgress = 0;
    const driver = { t: 0 };
    this.drawCurrentFrame(state);

    const moveTween = this.tweens.add({
      targets: driver,
      t: 1,
      duration,
      ease: maxSegments > 1 ? 'Quad.easeOut' : 'Cubic.easeOut',
      onUpdate: () => {
        if (this.isShutDown || this.currentState !== state) return;
        this.moveProgress = driver.t;
        this.drawCurrentFrame(state);
      },
      onComplete: () => {
        if (this.isShutDown || this.currentState !== state) return;
        this.movePaths.clear();
        this.moveProgress = 1;
        this.drawCurrentFrame(state);
      },
    });
    this.activeTweens.push(moveTween);
    return true;
  }

  private sampleEntityPosition(
    entity: EntityState,
    allowInterpolation: boolean,
  ): { readonly x: number; readonly y: number } {
    if (!allowInterpolation || this.moveProgress >= 1) {
      return entity.position;
    }
    const path = this.movePaths.get(entity.entityId);
    if (!path || path.waypoints.length < 2) {
      return entity.position;
    }
    const segCount = path.waypoints.length - 1;
    const scaled = clamp(this.moveProgress, 0, 1) * segCount;
    const segIdx = Math.min(segCount - 1, Math.floor(scaled));
    const localT = scaled - segIdx;
    const a = path.waypoints[segIdx]!;
    const b = path.waypoints[segIdx + 1]!;
    let x = a.x + (b.x - a.x) * localT;
    let y = a.y + (b.y - a.y) * localT;

    if (path.isSwap) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const arc = Math.sin(clamp(this.moveProgress, 0, 1) * Math.PI) * 0.22 * path.swapArcSign;
      x += (-dy / len) * arc;
      y += (dx / len) * arc;
    }
    return { x, y };
  }

  /**
   * 2-pass WebGL Ping-Pong Render-to-Texture cache for all visible spaces (O(numSpaces)).
   * Produces up to 3 recursive bounces inside every container with native GPU flipH/flipV.
   */
  private updatePingPongRenderTextures(
    state: EngineState,
    activeSpaceId: SpaceId,
    parentSpaceId: SpaceId | null,
  ): boolean {
    if (!this.rttSupported || !this.rttScratch) {
      return false;
    }

    try {
      const visibleSpaces = this.collectVisibleSpacesForRtt(state, activeSpaceId, parentSpaceId);
      const neededIds = new Set(visibleSpaces.map((s) => s.spaceId));

      // Evict stale virtual space textures when switching levels or exiting deep virtual stacks
      if (this.rttPoolA.size > MAX_RTT_SPACES) {
        for (const key of Array.from(this.rttPoolA.keys())) {
          if (!neededIds.has(key)) {
            this.rttPoolA.get(key)?.destroy();
            this.rttPoolB.get(key)?.destroy();
            this.rttPoolA.delete(key);
            this.rttPoolB.delete(key);
          }
        }
      }

      const ensurePair = (spaceId: SpaceId): {
        readonly a: Phaser.GameObjects.RenderTexture;
        readonly b: Phaser.GameObjects.RenderTexture;
      } => {
        let a = this.rttPoolA.get(spaceId);
        let b = this.rttPoolB.get(spaceId);
        if (!a || !b) {
          a = this.make.renderTexture({ width: RT_SIZE, height: RT_SIZE }, false);
          b = this.make.renderTexture({ width: RT_SIZE, height: RT_SIZE }, false);
          a.setOrigin(0, 0);
          b.setOrigin(0, 0);
          this.rttPoolA.set(spaceId, a);
          this.rttPoolB.set(spaceId, b);
        }
        return { a, b };
      };

      const layoutBySpace = new Map<
        SpaceId,
        { readonly originX: number; readonly originY: number; readonly cellSize: number }
      >();

      // Pass 1: Render base contents of each space into rttPoolA (leaf-core inside nested boxes)
      for (const space of visibleSpaces) {
        const { a } = ensurePair(space.spaceId);
        const cellSize = Math.min(RT_SIZE / space.width, RT_SIZE / space.height);
        const w = cellSize * space.width;
        const h = cellSize * space.height;
        const originX = (RT_SIZE - w) / 2;
        const originY = (RT_SIZE - h) / 2;
        layoutBySpace.set(space.spaceId, { originX, originY, cellSize });

        this.rttScratch.clear();
        this.drawSpaceContents(
          this.rttScratch,
          state,
          space,
          originX,
          originY,
          cellSize,
          MAX_VISUAL_DEPTH, // Base pass draws leaf core inside containers
          false,
          false,
          false,
          null,
          null,
        );
        a.clear();
        a.draw(this.rttScratch, 0, 0);
      }

      // Ping-pong Passes 2 & 3: Stamp target space RenderTextures inside each container with GPU flipH/flipV
      const runBounce = (
        srcPool: Map<SpaceId, Phaser.GameObjects.RenderTexture>,
        dstPool: Map<SpaceId, Phaser.GameObjects.RenderTexture>,
      ) => {
        for (const space of visibleSpaces) {
          const src = srcPool.get(space.spaceId);
          const dst = dstPool.get(space.spaceId);
          const layout = layoutBySpace.get(space.spaceId);
          if (!src || !dst || !layout) continue;

          dst.clear();
          src.setOrigin(0, 0).setDisplaySize(RT_SIZE, RT_SIZE).setFlip(false, false);
          dst.draw(src, 0, 0);

          const entities = this.getEntitiesInSpace(state, space.spaceId);
          for (const ent of entities) {
            if (ent.targetSpaceId === null) continue;
            const childRt = srcPool.get(ent.targetSpaceId);
            if (!childRt) continue;

            const inset = Math.max(0.5, layout.cellSize * 0.06);
            const x = layout.originX + ent.position.x * layout.cellSize + inset;
            const y = layout.originY + ent.position.y * layout.cellSize + inset;
            const boxSize = Math.max(2, layout.cellSize - inset * 2);
            const innerPad = Math.max(1, boxSize * 0.1);
            const innerSize = boxSize - innerPad * 2;
            if (innerSize < 2) continue;

            childRt
              .setOrigin(0, 0)
              .setDisplaySize(innerSize, innerSize)
              .setFlipX(ent.flipH)
              .setFlipY(ent.flipV);
            dst.draw(childRt, x + innerPad, y + innerPad);
            childRt.setDisplaySize(RT_SIZE, RT_SIZE).setFlip(false, false);
          }
        }
      };

      runBounce(this.rttPoolA, this.rttPoolB);
      runBounce(this.rttPoolB, this.rttPoolA);
      return true;
    } catch {
      this.rttSupported = false;
      this.destroyRttResources();
      return false;
    }
  }

  private collectVisibleSpacesForRtt(
    state: EngineState,
    activeSpaceId: SpaceId,
    parentSpaceId: SpaceId | null,
  ): CompiledSpace[] {
    const collected = new Map<SpaceId, CompiledSpace>();
    const queue: SpaceId[] = [activeSpaceId];
    if (parentSpaceId !== null) {
      queue.push(parentSpaceId);
    }
    for (const staticId of state.compiled.orderedSpaceIds) {
      queue.push(staticId);
    }

    let head = 0;
    while (head < queue.length && collected.size < MAX_RTT_SPACES) {
      const id = queue[head]!;
      head += 1;
      if (collected.has(id)) continue;
      const space = getEffectiveSpace(state.compiled, id);
      if (!space) continue;
      collected.set(id, space);

      const entities = this.getEntitiesInSpace(state, id);
      for (const ent of entities) {
        if (ent.targetSpaceId !== null && !collected.has(ent.targetSpaceId)) {
          queue.push(ent.targetSpaceId);
        }
      }
    }
    return Array.from(collected.values());
  }

  private flushRttStamps(
    layer: Phaser.GameObjects.RenderTexture | null,
    stamps: ReadonlyArray<RttStampRequest>,
  ): void {
    if (!layer) {
      return;
    }
    layer.clear();
    if (stamps.length === 0) {
      return;
    }
    for (const req of stamps) {
      const rt = this.rttPoolA.get(req.targetSpaceId);
      if (!rt) continue;
      rt.setOrigin(0, 0)
        .setDisplaySize(req.width, req.height)
        .setFlipX(req.flipH)
        .setFlipY(req.flipV);
      layer.draw(rt, req.x, req.y);
      rt.setDisplaySize(RT_SIZE, RT_SIZE).setFlip(false, false);
    }
  }

  private drawCurrentFrame(state: EngineState): void {
    const pg = this.parentGraphics;
    const vg = this.veilGraphics;
    const g = this.boardGraphics;
    if (!pg || !vg || !g || this.isShutDown) {
      return;
    }

    pg.clear();
    vg.clear();
    g.clear();
    this.parentRttLayer?.clear();
    this.activeRttLayer?.clear();

    const player = state.entities.get(state.compiled.playerEntityId);
    const activeSpaceId = player?.spaceId ?? state.compiled.rootSpaceId;
    const activeSpace = getEffectiveSpace(state.compiled, activeSpaceId);
    if (!activeSpace) {
      return;
    }

    const depth = player?.containmentStack.length ?? 0;
    const parentCtx = getActiveParentContext(state);
    const parentSpace =
      parentCtx !== null ? getEffectiveSpace(state.compiled, parentCtx.parentSpaceId) : undefined;

    const useRtt = this.updatePingPongRenderTextures(
      state,
      activeSpace.spaceId,
      parentSpace?.spaceId ?? null,
    );

    const parentStamps: RttStampRequest[] | null = useRtt ? [] : null;
    const activeStamps: RttStampRequest[] | null = useRtt ? [] : null;

    // Peek Out mode: zoom out cleanly to full parent space highlighting active container
    if (this.peekOut && parentCtx && parentSpace) {
      const parentGeom = this.computeGeometry(parentSpace, false);
      if (this.headerText) {
        const flipBadge = this.formatFlipBadge(parentCtx.parentContainer);
        this.headerText.setText(
          `PEEK OUT · PARENT ${parentSpace.spaceId} (${parentSpace.width}×${parentSpace.height}) · INSIDE ${parentCtx.parentContainer.instanceId ?? ''}${flipBadge}`,
        );
      }

      this.drawOuterFrame(g, parentGeom, state, parentSpace, undefined, false);
      this.drawSpaceContents(
        g,
        state,
        parentSpace,
        parentGeom.originX,
        parentGeom.originY,
        parentGeom.cellSize,
        0,
        false,
        false,
        false,
        activeStamps,
        null,
      );

      // Highlight the container the player is currently inside
      const hx = parentGeom.originX + parentCtx.parentContainer.position.x * parentGeom.cellSize;
      const hy = parentGeom.originY + parentCtx.parentContainer.position.y * parentGeom.cellSize;
      g.lineStyle(4, BOARD_COLORS.openingEntryExit, 0.95);
      g.strokeRoundedRect(hx - 3, hy - 3, parentGeom.cellSize + 6, parentGeom.cellSize + 6, 8);

      if (useRtt && activeStamps) {
        this.flushRttStamps(this.activeRttLayer, activeStamps);
      }
      return;
    }

    const nested = parentCtx !== null && parentSpace !== undefined;
    const geom = this.computeGeometry(activeSpace, nested);

    if (this.headerText) {
      const virtualInfo = parseVirtualSpaceId(activeSpace.spaceId);
      const virtualTag =
        virtualInfo?.kind === 'inf'
          ? `∞ SHELL L${virtualInfo.level}`
          : virtualInfo?.kind === 'eps'
            ? `ε CHAMBER L${virtualInfo.level}`
            : null;
      const flipBadge = parentCtx ? this.formatFlipBadge(parentCtx.parentContainer) : '';
      const stackLabel = virtualTag
        ? `${virtualTag} · DEPTH ${depth}${flipBadge}`
        : parentCtx
          ? `DEPTH ${depth} · VIA ${parentCtx.parentContainer.instanceId ?? ''}${flipBadge}`
          : 'ROOT SPACE';
      this.headerText.setText(
        `SPACE ${activeSpace.spaceId} (${activeSpace.width}×${activeSpace.height}) · ${stackLabel}`,
      );
    }

    // Nested Viewport: Render real surrounding parent space at 1:1 scale around the active box!
    if (nested && parentCtx && parentSpace) {
      this.drawParentNestedViewport(
        pg,
        vg,
        state,
        geom,
        parentSpace,
        parentCtx,
        parentStamps,
      );
    }

    this.drawOuterFrame(
      g,
      geom,
      state,
      activeSpace,
      parentCtx?.parentContainer,
      nested,
    );
    this.drawSpaceContents(
      g,
      state,
      activeSpace,
      geom.originX,
      geom.originY,
      geom.cellSize,
      0,
      true,
      false,
      false,
      activeStamps,
      null,
    );

    if (useRtt) {
      if (parentStamps) {
        this.flushRttStamps(this.parentRttLayer, parentStamps);
      }
      if (activeStamps) {
        this.flushRttStamps(this.activeRttLayer, activeStamps);
      }
    }
  }

  private formatFlipBadge(container: EntityState): string {
    if (container.flipH && container.flipV) return ' · ↔↕ FLIP';
    if (container.flipH) return ' · ↔ FLIP-H';
    if (container.flipV) return ' · ↕ FLIP-V';
    return '';
  }

  private drawParentNestedViewport(
    pg: Phaser.GameObjects.Graphics,
    vg: Phaser.GameObjects.Graphics,
    state: EngineState,
    activeGeom: BoardGeometry,
    parentSpace: CompiledSpace,
    parentCtx: ActiveParentContext,
    parentStamps: RttStampRequest[] | null,
  ): void {
    const parentCellSize = activeGeom.frameSize;
    const flipH = parentCtx.parentContainer.flipH;
    const flipV = parentCtx.parentContainer.flipV;

    const pcCol = flipH
      ? parentSpace.width - 1 - parentCtx.parentContainer.position.x
      : parentCtx.parentContainer.position.x;
    const pcRow = flipV
      ? parentSpace.height - 1 - parentCtx.parentContainer.position.y
      : parentCtx.parentContainer.position.y;

    const parentOriginX = activeGeom.frameX - pcCol * parentCellSize;
    const parentOriginY = activeGeom.frameY - pcRow * parentCellSize;

    // Draw parent space tiles, walls, special tiles, goals, and sibling entities (skipping active container itself)
    this.drawSpaceContents(
      pg,
      state,
      parentSpace,
      parentOriginX,
      parentOriginY,
      parentCellSize,
      0,
      false,
      flipH,
      flipV,
      parentStamps,
      parentCtx.parentContainer.entityId,
    );

    // Draw outer border of the parent space so boundaries are unmistakable
    const parentTheme = this.resolveTheme(state, parentSpace.spaceId);
    pg.lineStyle(3, parentTheme.phaser, 0.7);
    pg.strokeRect(
      parentOriginX,
      parentOriginY,
      parentSpace.width * parentCellSize,
      parentSpace.height * parentCellSize,
    );

    // Subtle dark veil surrounding the active box (4 strips leaving active box window 100% clear)
    const span = Math.max(this.scale.width, this.scale.height, parentSpace.width * parentCellSize) * 3;
    const left = activeGeom.frameX;
    const top = activeGeom.frameY;
    const right = activeGeom.frameX + activeGeom.frameSize;
    const bottom = activeGeom.frameY + activeGeom.frameSize;

    vg.fillStyle(BOARD_COLORS.parentVeil, 0.44);
    vg.fillRect(left - span, top - span, span * 2 + activeGeom.frameSize, span); // Top band
    vg.fillRect(left - span, bottom, span * 2 + activeGeom.frameSize, span); // Bottom band
    vg.fillRect(left - span, top, span, activeGeom.frameSize); // Left band
    vg.fillRect(right, top, span, activeGeom.frameSize); // Right band
  }

  private drawOuterFrame(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    state: EngineState,
    activeSpace: CompiledSpace,
    parentEntity: EntityState | undefined,
    showPerimeterOpenings: boolean,
  ): void {
    const pad = showPerimeterOpenings ? 8 : 10;
    const frameX = geom.originX - pad;
    const frameY = geom.originY - pad;
    const frameW = geom.boardWidth + pad * 2;
    const frameH = geom.boardHeight + pad * 2;

    const spaceTheme = this.resolveTheme(state, activeSpace.spaceId);
    const parsedVirtual = parseVirtualSpaceId(activeSpace.spaceId);

    let borderColor: number = spaceTheme.phaser;
    if (parsedVirtual?.kind === 'inf') {
      borderColor = BOARD_COLORS.infinityGold;
    } else if (parsedVirtual?.kind === 'eps') {
      borderColor = BOARD_COLORS.epsilonGlow;
    } else if (parentEntity !== undefined) {
      if (parentEntity.kind === 'infinity_box') {
        borderColor = BOARD_COLORS.infinityGold;
      } else if (parentEntity.kind === 'epsilon_box') {
        borderColor = BOARD_COLORS.epsilonGlow;
      } else if (parentEntity.color !== null) {
        borderColor = resolveColorSwatch(parentEntity.color).phaser;
      } else if (parentEntity.kind === 'recursive_box') {
        borderColor = BOARD_COLORS.recursiveBorder;
      }
    }

    g.fillStyle(BOARD_COLORS.frameBg, 1);
    g.fillRoundedRect(frameX, frameY, frameW, frameH, 8);
    g.lineStyle(parentEntity || parsedVirtual ? 3 : 2, borderColor, 0.95);
    g.strokeRoundedRect(frameX, frameY, frameW, frameH, 8);

    // Subtle mirror axis accent on the active frame when inside a flipped container
    if (parentEntity && (parentEntity.flipH || parentEntity.flipV)) {
      if (parentEntity.flipH) {
        g.lineStyle(2, BOARD_COLORS.flipAxisH, 0.75);
        g.lineBetween(frameX + frameW * 0.3, frameY - 2, frameX + frameW * 0.7, frameY - 2);
      }
      if (parentEntity.flipV) {
        g.lineStyle(2, BOARD_COLORS.flipAxisV, 0.75);
        g.lineBetween(frameX - 2, frameY + frameH * 0.3, frameX - 2, frameY + frameH * 0.7);
      }
    }

    if (showPerimeterOpenings) {
      this.drawPerimeterExitOpenings(g, geom, state, activeSpace);
    }
  }

  private drawPerimeterExitOpenings(
    g: Phaser.GameObjects.Graphics,
    geom: BoardGeometry,
    state: EngineState,
    space: CompiledSpace,
  ): void {
    const openings = getSpaceOpenings(space);

    for (const dir of DIRECTIONS) {
      const info = openings[dir];
      if (!info.canExit) {
        continue;
      }

      for (const cell of info.openCells) {
        // Respect dynamic perimeter gates (v3.0.0 ADR-0008 §2.4.2)
        const gateStatus = isGateOpenAt(state, space.spaceId, cell);
        if (gateStatus === false) {
          continue;
        }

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
          g.fillRoundedRect(cx + offset, geom.originY - 10, barSpan, barThickness, 2);
          if (!isCentralEntry) {
            const mx = cx + geom.cellSize / 2;
            g.fillTriangle(mx - 4, geom.originY - 11, mx + 4, geom.originY - 11, mx, geom.originY - 16);
          }
        } else if (dir === 'DOWN') {
          const by = geom.originY + geom.boardHeight + 4;
          g.fillRoundedRect(cx + offset, by, barSpan, barThickness, 2);
          if (!isCentralEntry) {
            const mx = cx + geom.cellSize / 2;
            g.fillTriangle(mx - 4, by + 6, mx + 4, by + 6, mx, by + 11);
          }
        } else if (dir === 'LEFT') {
          g.fillRoundedRect(geom.originX - 10, cy + offset, barThickness, barSpan, 2);
          if (!isCentralEntry) {
            const my = cy + geom.cellSize / 2;
            g.fillTriangle(geom.originX - 11, my - 4, geom.originX - 11, my + 4, geom.originX - 16, my);
          }
        } else {
          const bx = geom.originX + geom.boardWidth + 4;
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
    flipH: boolean,
    flipV: boolean,
    rttStamps: RttStampRequest[] | null,
    skipEntityId: string | null,
  ): void {
    const isMini = previewDepth > 0;
    const satisfiedGoals = new Set(state.goalProgress.satisfiedGoalIds);
    const channelStates = getChannelStates(state);
    const spaceTheme = this.resolveTheme(state, space.spaceId);

    const mapCol = (x: number): number => (flipH ? space.width - 1 - x : x);
    const mapRow = (y: number): number => (flipV ? space.height - 1 - y : y);

    // 1. Floor tiles & walls
    for (let y = 0; y < space.height; y += 1) {
      for (let x = 0; x < space.width; x += 1) {
        const px = originX + mapCol(x) * cellSize;
        const py = originY + mapRow(y) * cellSize;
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
            g.lineStyle(1, BOARD_COLORS.gridLine, 0.52);
            g.strokeRect(px, py, cellSize, cellSize);
          }
        }
      }
    }

    // 2. Active Special Tiles (v3.0.0 ADR-0008 §2.4: pressure_plate, gate, one_way, ice)
    for (const tile of space.specialTiles) {
      const px = originX + mapCol(tile.position.x) * cellSize;
      const py = originY + mapRow(tile.position.y) * cellSize;
      this.drawSpecialTile(g, state, space, tile, px, py, cellSize, channelStates, isMini, flipH, flipV);
    }

    // 3. Goals (GR-07)
    for (const goal of space.goals) {
      const satisfied = satisfiedGoals.has(goal.goalId);
      const px = originX + mapCol(goal.position.x) * cellSize;
      const py = originY + mapRow(goal.position.y) * cellSize;
      this.drawGoal(g, goal, px, py, cellSize, satisfied, isMini);
    }

    // 4. Entities (real + virtual anchor)
    const entitiesInSpace = this.getEntitiesInSpace(state, space.spaceId);
    for (const entity of entitiesInSpace) {
      if (skipEntityId !== null && entity.entityId === skipEntityId) {
        continue;
      }
      if (allowInterpolation && this.hiddenCrossingIds.has(entity.entityId)) {
        continue;
      }
      const sampled = this.sampleEntityPosition(entity, allowInterpolation);
      const drawX = flipH ? space.width - 1 - sampled.x : sampled.x;
      const drawY = flipV ? space.height - 1 - sampled.y : sampled.y;
      const px = originX + drawX * cellSize;
      const py = originY + drawY * cellSize;
      this.drawEntity(g, state, entity, px, py, cellSize, previewDepth, rttStamps, flipH, flipV);
    }
  }

  private drawSpecialTile(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    space: CompiledSpace,
    tile: SpecialTileDefinition,
    px: number,
    py: number,
    cellSize: number,
    channelStates: ReadonlyMap<string, boolean>,
    isMini: boolean,
    flipH: boolean,
    flipV: boolean,
  ): void {
    const cx = px + cellSize / 2;
    const cy = py + cellSize / 2;

    if (tile.tileType === 'ice') {
      const pad = isMini ? 0.5 : 2;
      g.fillStyle(BOARD_COLORS.iceFill, 0.24);
      g.fillRoundedRect(px + pad, py + pad, cellSize - pad * 2, cellSize - pad * 2, isMini ? 1 : 4);
      if (!isMini && cellSize >= 18) {
        g.lineStyle(1.5, BOARD_COLORS.iceBorder, 0.65);
        g.strokeRoundedRect(px + pad, py + pad, cellSize - pad * 2, cellSize - pad * 2, 4);
        // Specular diagonal crystal streaks
        g.lineStyle(1.4, BOARD_COLORS.iceShine, 0.6);
        g.lineBetween(px + cellSize * 0.22, py + cellSize * 0.38, px + cellSize * 0.42, py + cellSize * 0.18);
        g.lineBetween(px + cellSize * 0.45, py + cellSize * 0.78, px + cellSize * 0.78, py + cellSize * 0.45);
      }
      return;
    }

    if (tile.tileType === 'one_way') {
      const rawDir = readDirectionConfig(tile);
      const dir = transformDirection(rawDir, flipH, flipV);
      g.fillStyle(BOARD_COLORS.oneWayFill, 0.16);
      g.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
      const arm = Math.max(2, cellSize * 0.22);
      const shift = Math.max(1.5, cellSize * 0.12);
      g.lineStyle(isMini ? 1 : 2.5, BOARD_COLORS.oneWayArrow, 0.92);

      const drawChevron = (ox: number, oy: number) => {
        if (dir === 'RIGHT') {
          g.strokePoints([
            new Phaser.Geom.Point(cx + ox - arm * 0.6, cy + oy - arm),
            new Phaser.Geom.Point(cx + ox + arm * 0.6, cy + oy),
            new Phaser.Geom.Point(cx + ox - arm * 0.6, cy + oy + arm),
          ]);
        } else if (dir === 'LEFT') {
          g.strokePoints([
            new Phaser.Geom.Point(cx + ox + arm * 0.6, cy + oy - arm),
            new Phaser.Geom.Point(cx + ox - arm * 0.6, cy + oy),
            new Phaser.Geom.Point(cx + ox + arm * 0.6, cy + oy + arm),
          ]);
        } else if (dir === 'UP') {
          g.strokePoints([
            new Phaser.Geom.Point(cx + ox - arm, cy + oy + arm * 0.6),
            new Phaser.Geom.Point(cx + ox, cy + oy - arm * 0.6),
            new Phaser.Geom.Point(cx + ox + arm, cy + oy + arm * 0.6),
          ]);
        } else {
          g.strokePoints([
            new Phaser.Geom.Point(cx + ox - arm, cy + oy - arm * 0.6),
            new Phaser.Geom.Point(cx + ox, cy + oy + arm * 0.6),
            new Phaser.Geom.Point(cx + ox + arm, cy + oy - arm * 0.6),
          ]);
        }
      };

      if (dir === 'LEFT' || dir === 'RIGHT') {
        drawChevron(-shift, 0);
        if (!isMini) drawChevron(shift, 0);
      } else {
        drawChevron(0, -shift);
        if (!isMini) drawChevron(0, shift);
      }
      return;
    }

    if (tile.tileType === 'pressure_plate') {
      const channel = readStringConfig(tile, 'channel') ?? 'alpha';
      const active = channelStates.get(channel) === true;
      const swatch = resolveChannelSwatch(channel);
      const pad = Math.max(1.5, cellSize * 0.16);
      const size = Math.max(2, cellSize - pad * 2);

      g.fillStyle(swatch.phaser, active ? 0.55 : 0.2);
      g.fillRoundedRect(px + pad, py + pad, size, size, isMini ? 1 : 6);
      g.lineStyle(isMini ? 1 : active ? 3 : 2, active ? swatch.phaserLight : swatch.phaser, 0.95);
      g.strokeRoundedRect(px + pad, py + pad, size, size, isMini ? 1 : 6);

      if (!isMini && cellSize >= 18) {
        const innerR = Math.max(3, size * (active ? 0.28 : 0.2));
        g.fillStyle(active ? swatch.phaserLight : swatch.phaser, active ? 0.95 : 0.6);
        g.fillCircle(cx, cy, innerR);
      }
      return;
    }

    if (tile.tileType === 'gate') {
      const channel = readStringConfig(tile, 'channel') ?? 'alpha';
      const swatch = resolveChannelSwatch(channel);
      const open = isGateOpenAt(state, space.spaceId, tile.position) === true;
      const pad = Math.max(1, cellSize * 0.08);
      const size = Math.max(2, cellSize - pad * 2);

      if (open) {
        // Recessed open frame with glowing corner tracks
        g.fillStyle(swatch.phaser, 0.12);
        g.fillRect(px + pad, py + pad, size, size);
        g.lineStyle(isMini ? 1 : 2, swatch.phaserLight, 0.72);
        const corner = Math.max(3, size * 0.22);
        // 4 corner sockets
        g.strokePoints([
          new Phaser.Geom.Point(px + pad, py + pad + corner),
          new Phaser.Geom.Point(px + pad, py + pad),
          new Phaser.Geom.Point(px + pad + corner, py + pad),
        ]);
        g.strokePoints([
          new Phaser.Geom.Point(px + pad + size - corner, py + pad),
          new Phaser.Geom.Point(px + pad + size, py + pad),
          new Phaser.Geom.Point(px + pad + size, py + pad + corner),
        ]);
        g.strokePoints([
          new Phaser.Geom.Point(px + pad, py + pad + size - corner),
          new Phaser.Geom.Point(px + pad, py + pad + size),
          new Phaser.Geom.Point(px + pad + corner, py + pad + size),
        ]);
        g.strokePoints([
          new Phaser.Geom.Point(px + pad + size - corner, py + pad + size),
          new Phaser.Geom.Point(px + pad + size, py + pad + size),
          new Phaser.Geom.Point(px + pad + size, py + pad + size - corner),
        ]);
      } else {
        // Closed metallic channel-colored bars
        g.fillStyle(BOARD_COLORS.gateMetal, 0.85);
        g.fillRoundedRect(px + pad, py + pad, size, size, isMini ? 1 : 4);
        g.lineStyle(isMini ? 1 : 2.5, swatch.phaser, 0.95);
        g.strokeRoundedRect(px + pad, py + pad, size, size, isMini ? 1 : 4);
        const bars = isMini ? 2 : 3;
        g.lineStyle(isMini ? 1 : 2.4, swatch.phaserLight, 0.9);
        for (let i = 1; i <= bars; i += 1) {
          const bx = px + pad + (size * i) / (bars + 1);
          g.lineBetween(bx, py + pad + 2, bx, py + pad + size - 2);
        }
        if (!isMini) {
          g.lineStyle(2, swatch.phaser, 0.85);
          g.lineBetween(px + pad + 2, cy, px + pad + size - 2, cy);
        }
      }
      return;
    }

    // Fallback extension marker
    if (!isMini) {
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
    }
  }

  private drawGoal(
    g: Phaser.GameObjects.Graphics,
    goal: GoalDefinition,
    px: number,
    py: number,
    cellSize: number,
    satisfied: boolean,
    isMini: boolean,
  ): void {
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
    rttStamps: RttStampRequest[] | null,
    parentFlipH = false,
    parentFlipV = false,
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

    if (entity.kind === 'swap_box') {
      this.drawSwapBox(g, entity, x, y, size, isMini);
      return;
    }

    // container_box | recursive_box | infinity_box | epsilon_box
    this.drawContainerEntity(
      g,
      state,
      entity,
      x,
      y,
      size,
      previewDepth,
      rttStamps,
      parentFlipH,
      parentFlipV,
    );
  }

  private drawSwapBox(
    g: Phaser.GameObjects.Graphics,
    entity: EntityState,
    x: number,
    y: number,
    size: number,
    isMini: boolean,
  ): void {
    const swatch = entity.color ? resolveColorSwatch(entity.color) : null;
    const fill = swatch ? swatch.phaser : BOARD_COLORS.swapBoxFill;
    const rim = swatch ? swatch.phaserLight : BOARD_COLORS.swapBoxBorder;
    const dark = swatch ? swatch.phaserDark : 0x7c2d12;

    g.fillStyle(fill, 1);
    g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
    g.lineStyle(isMini ? 0.8 : 2.2, rim, 0.95);
    g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);

    if (size >= 10) {
      const cx = x + size / 2;
      const cy = y + size / 2;
      const span = size * 0.28;
      const dy = size * 0.13;
      const head = Math.max(2, size * 0.11);

      if (!isMini && size >= 20) {
        g.fillStyle(dark, 0.55);
        g.fillCircle(cx, cy, size * 0.34);
      }

      // Bidirectional ⇄ double arrow glyph
      g.lineStyle(isMini ? 1 : 2.2, BOARD_COLORS.swapArrow, 0.96);
      // Top arrow -> RIGHT
      g.lineBetween(cx - span, cy - dy, cx + span, cy - dy);
      g.strokePoints([
        new Phaser.Geom.Point(cx + span - head, cy - dy - head * 0.7),
        new Phaser.Geom.Point(cx + span, cy - dy),
        new Phaser.Geom.Point(cx + span - head, cy - dy + head * 0.7),
      ]);
      // Bottom arrow <- LEFT
      g.lineBetween(cx + span, cy + dy, cx - span, cy + dy);
      g.strokePoints([
        new Phaser.Geom.Point(cx - span + head, cy + dy - head * 0.7),
        new Phaser.Geom.Point(cx - span, cy + dy),
        new Phaser.Geom.Point(cx - span + head, cy + dy + head * 0.7),
      ]);
    }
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
    rttStamps: RttStampRequest[] | null,
    parentFlipH = false,
    parentFlipV = false,
  ): void {
    const effectiveFlipH = entity.flipH !== parentFlipH;
    const effectiveFlipV = entity.flipV !== parentFlipV;
    const isMini = previewDepth > 0;
    const isRecursive = entity.kind === 'recursive_box';
    const isInfinity = entity.kind === 'infinity_box';
    const isEpsilon = entity.kind === 'epsilon_box';

    const targetSpace =
      entity.targetSpaceId !== null
        ? getEffectiveSpace(state.compiled, entity.targetSpaceId)
        : undefined;

    const targetTheme =
      entity.targetSpaceId !== null
        ? this.resolveTheme(state, entity.targetSpaceId)
        : resolveColorSwatch(entity.color);

    const explicitSwatch = entity.color !== null ? resolveColorSwatch(entity.color) : null;
    const fillColor = isInfinity
      ? BOARD_COLORS.infinityFloorA
      : isEpsilon
        ? BOARD_COLORS.epsilonFloorA
        : explicitSwatch
          ? explicitSwatch.phaserDark
          : targetTheme.phaserDark;

    const borderColor = isInfinity
      ? BOARD_COLORS.infinityOuter
      : isEpsilon
        ? BOARD_COLORS.epsilonOuter
        : explicitSwatch
          ? explicitSwatch.phaser
          : isRecursive
            ? BOARD_COLORS.recursiveBorder
            : targetTheme.phaser;

    g.fillStyle(fillColor, 1);
    g.fillRoundedRect(x, y, size, size, isMini ? 1 : 6);
    g.lineStyle(isMini ? Math.max(0.8, 1.4 - previewDepth * 0.2) : 3, borderColor, 1);
    g.strokeRoundedRect(x, y, size, size, isMini ? 1 : 6);

    // Signature luminous inner rings for ∞, ε, and recursive boxes
    if (isInfinity && !isMini && size >= 20) {
      g.lineStyle(1.8, BOARD_COLORS.infinityGold, 0.92);
      g.strokeRoundedRect(x + 3, y + 3, size - 6, size - 6, 4);
    } else if (isEpsilon && !isMini && size >= 20) {
      g.lineStyle(1.8, BOARD_COLORS.epsilonGlow, 0.92);
      g.strokeRoundedRect(x + 3, y + 3, size - 6, size - 6, 4);
    } else if (isRecursive && !isMini && size >= 24) {
      g.lineStyle(1.5, BOARD_COLORS.recursiveBorder, 0.72);
      g.strokeRoundedRect(x + 3, y + 3, size - 6, size - 6, 4);
    }

    if (entity.immovable && size >= 12) {
      this.drawImmovableRivets(g, x, y, size, isMini);
    }

    const refCount =
      entity.targetSpaceId !== null
        ? (state.compiled.refsByTargetSpaceId.get(entity.targetSpaceId)?.length ?? 0)
        : 0;
    if (refCount >= 2 && !isMini && size >= 24) {
      this.drawCloneCornerBadge(g, x, y, size);
    }

    // Real perimeter openings mapped through effective flipH / flipV (ADR-0008 §2.2)
    if (targetSpace) {
      this.drawRealPerimeterOpeningsOnBox(
        g,
        state,
        x,
        y,
        size,
        targetSpace,
        effectiveFlipH,
        effectiveFlipV,
        isMini,
      );
    }

    // Flip/Mirror axis emblem on container rim
    if ((entity.flipH || entity.flipV) && !isMini && size >= 22) {
      this.drawFlipEmblem(g, x, y, size, entity.flipH, entity.flipV);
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

    // If WebGL RTT ping-pong is active for top-level draw, enqueue fast GPU texture stamp!
    if (rttStamps !== null && previewDepth === 0 && entity.targetSpaceId !== null) {
      rttStamps.push({
        targetSpaceId: entity.targetSpaceId,
        x: innerX,
        y: innerY,
        width: innerSize,
        height: innerSize,
        flipH: effectiveFlipH,
        flipV: effectiveFlipV,
      });
    } else {
      const miniCell = Math.min(innerSize / targetSpace.width, innerSize / targetSpace.height);
      // Live Droste reflection: cut off ONLY by MAX_VISUAL_DEPTH or subpixel threshold
      if (previewDepth >= MAX_VISUAL_DEPTH || miniCell < MIN_SUBCELL_PX) {
        this.drawLeafCore(g, innerX, innerY, innerSize, borderColor, isRecursive || isInfinity, isEpsilon);
      } else {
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
          effectiveFlipH,
          effectiveFlipV,
          null,
          null,
        );
      }
    }

    // Corner glyph badge for ∞ and ε (kept crisp on top of container rim)
    if (!isMini && size >= 24) {
      if (isInfinity) {
        this.drawInfinityBadge(g, x, y);
      } else if (isEpsilon) {
        this.drawEpsilonBadge(g, x, y);
      }
    }
  }

  private drawRealPerimeterOpeningsOnBox(
    g: Phaser.GameObjects.Graphics,
    state: EngineState,
    x: number,
    y: number,
    size: number,
    targetSpace: CompiledSpace,
    flipH: boolean,
    flipV: boolean,
    isMini: boolean,
  ): void {
    const openings = getSpaceOpenings(targetSpace);
    const notch = isMini ? Math.max(1.2, size * 0.12) : 5;
    const barThick = isMini ? 1.2 : 2.5;

    for (const innerSide of DIRECTIONS) {
      const info = openings[innerSide];
      if (!info.canExit) {
        continue;
      }
      const extSide = transformDirection(innerSide, flipH, flipV);
      const sideLen = innerSide === 'UP' || innerSide === 'DOWN' ? targetSpace.width : targetSpace.height;
      const slotSpan = size / sideLen;
      const gapSpan = Math.max(isMini ? 1.5 : 4, slotSpan * 0.72);

      for (const cell of info.openCells) {
        if (isGateOpenAt(state, targetSpace.spaceId, cell) === false) {
          continue;
        }
        const rawSlot = innerSide === 'UP' || innerSide === 'DOWN' ? cell.x : cell.y;
        const mirroredSlot =
          innerSide === 'UP' || innerSide === 'DOWN'
            ? flipH
              ? sideLen - 1 - rawSlot
              : rawSlot
            : flipV
              ? sideLen - 1 - rawSlot
              : rawSlot;

        const slotStart = mirroredSlot * slotSpan + (slotSpan - gapSpan) / 2;
        const isCentralEntry =
          info.canEnter &&
          info.centralCell !== null &&
          cell.x === info.centralCell.x &&
          cell.y === info.centralCell.y;
        const accentColor = isCentralEntry
          ? BOARD_COLORS.openingEntryExit
          : BOARD_COLORS.openingExitOnly;

        g.fillStyle(BOARD_COLORS.background, 1);
        if (extSide === 'UP') {
          g.fillRect(x + slotStart, y - 1.5, gapSpan, notch + 1.5);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x + slotStart, y - 1, gapSpan, barThick);
          if (!isMini && !isCentralEntry) {
            const mx = x + slotStart + gapSpan / 2;
            g.fillTriangle(mx - 2.5, y - 1.5, mx + 2.5, y - 1.5, mx, y - 5);
          }
        } else if (extSide === 'DOWN') {
          g.fillRect(x + slotStart, y + size - notch, gapSpan, notch + 1.5);
          g.fillStyle(accentColor, 0.95);
          g.fillRect(x + slotStart, y + size - barThick + 0.5, gapSpan, barThick);
          if (!isMini && !isCentralEntry) {
            const mx = x + slotStart + gapSpan / 2;
            g.fillTriangle(mx - 2.5, y + size + 1.5, mx + 2.5, y + size + 1.5, mx, y + size + 5);
          }
        } else if (extSide === 'LEFT') {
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

  private drawFlipEmblem(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    flipH: boolean,
    flipV: boolean,
  ): void {
    const bx = x + size - 10;
    const by = y + size - 10;
    g.fillStyle(BOARD_COLORS.background, 0.9);
    g.fillRoundedRect(bx - 7, by - 6, 14, 12, 3);
    if (flipH) {
      g.lineStyle(1.5, BOARD_COLORS.flipAxisH, 0.95);
      g.lineBetween(bx - 4, by, bx + 4, by);
      g.lineBetween(bx - 4, by, bx - 2, by - 2);
      g.lineBetween(bx - 4, by, bx - 2, by + 2);
      g.lineBetween(bx + 4, by, bx + 2, by - 2);
      g.lineBetween(bx + 4, by, bx + 2, by + 2);
    }
    if (flipV) {
      g.lineStyle(1.5, BOARD_COLORS.flipAxisV, 0.95);
      g.lineBetween(bx, by - 4, bx, by + 4);
      g.lineBetween(bx, by - 4, bx - 2, by - 2);
      g.lineBetween(bx, by - 4, bx + 2, by - 2);
      g.lineBetween(bx, by + 4, bx - 2, by + 2);
      g.lineBetween(bx, by + 4, bx + 2, by + 2);
    }
  }

  private drawInfinityBadge(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const bx = x + 11;
    const by = y + 10;
    g.fillStyle(BOARD_COLORS.background, 0.92);
    g.fillRoundedRect(bx - 8, by - 6, 16, 12, 3);
    g.lineStyle(1.6, BOARD_COLORS.infinityGold, 0.98);
    g.strokeCircle(bx - 2.6, by, 2.7);
    g.strokeCircle(bx + 2.6, by, 2.7);
  }

  private drawEpsilonBadge(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const bx = x + 10;
    const by = y + 10;
    g.fillStyle(BOARD_COLORS.background, 0.92);
    g.fillRoundedRect(bx - 7, by - 6, 14, 12, 3);
    g.lineStyle(1.6, BOARD_COLORS.epsilonGlow, 0.98);
    // Clean geometric ε glyph
    g.strokePoints([
      new Phaser.Geom.Point(bx + 3, by - 3.5),
      new Phaser.Geom.Point(bx - 2, by - 3.5),
      new Phaser.Geom.Point(bx - 3, by - 1),
      new Phaser.Geom.Point(bx - 1.5, by),
      new Phaser.Geom.Point(bx - 3, by + 1),
      new Phaser.Geom.Point(bx - 2, by + 3.5),
      new Phaser.Geom.Point(bx + 3, by + 3.5),
    ]);
    g.lineBetween(bx - 1.5, by, bx + 2, by);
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
    drawInfinity: boolean,
    drawEpsilon: boolean,
  ): void {
    g.lineStyle(1, accentColor, 0.65);
    g.strokeRect(x + size * 0.12, y + size * 0.12, size * 0.76, size * 0.76);
    if (drawInfinity && size >= 6) {
      const cx = x + size / 2;
      const cy = y + size / 2;
      const r = Math.max(1.2, size * 0.14);
      g.lineStyle(1, BOARD_COLORS.infinityGold, 0.9);
      g.strokeCircle(cx - r * 0.9, cy, r);
      g.strokeCircle(cx + r * 0.9, cy, r);
    } else if (drawEpsilon && size >= 6) {
      const cx = x + size / 2;
      const cy = y + size / 2;
      const r = Math.max(1.2, size * 0.16);
      g.lineStyle(1, BOARD_COLORS.epsilonGlow, 0.9);
      g.strokeCircle(cx, cy, r);
    }
  }

  private animateSecondaryEffects(
    events: ReadonlyArray<EngineEvent>,
    state: EngineState,
    activeSpace: CompiledSpace,
    nested: boolean,
  ): void {
    if (events.length === 0 || prefersReducedMotion() || !this.cameras?.main) {
      return;
    }

    const fx = this.effectGraphics;
    const cam = this.cameras.main;
    const geom = this.computeGeometry(activeSpace, nested);

    const swallowed = events.find((e) => e.type === 'entered_box' && e.cause === 'swallowed');
    const swapped = events.find((e) => e.type === 'entity_moved' && e.cause === 'swapped');
    const rejected = events.find((e) => e.type === 'action_rejected');
    const solved = events.find((e) => e.type === 'level_solved');

    if (swallowed && swallowed.type === 'entered_box' && fx) {
      const container = state.entities.get(swallowed.containerEntityId);
      const targetPos =
        container && container.spaceId === activeSpace.spaceId
          ? container.position
          : swallowed.fromPos;
      const cx = geom.originX + (targetPos.x + 0.5) * geom.cellSize;
      const cy = geom.originY + (targetPos.y + 0.5) * geom.cellSize;
      const driver = { r: geom.cellSize * 0.78, alpha: 0.95 };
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

    if (swapped && swapped.type === 'entity_moved' && swapped.spaceId === activeSpace.spaceId && fx) {
      const mx = geom.originX + ((swapped.fromPos.x + swapped.toPos.x) * 0.5 + 0.5) * geom.cellSize;
      const my = geom.originY + ((swapped.fromPos.y + swapped.toPos.y) * 0.5 + 0.5) * geom.cellSize;
      const driver = { r: geom.cellSize * 0.25, alpha: 0.95 };
      const swapTween = this.tweens.add({
        targets: driver,
        r: geom.cellSize * 0.65,
        alpha: 0,
        duration: 180,
        ease: 'Quad.easeOut',
        onUpdate: () => {
          if (this.isShutDown || !this.effectGraphics) return;
          this.effectGraphics.clear();
          this.effectGraphics.lineStyle(2.5, BOARD_COLORS.swapGlow, driver.alpha);
          this.effectGraphics.strokeCircle(mx, my, driver.r);
        },
        onComplete: () => {
          this.effectGraphics?.clear();
        },
      });
      this.activeTweens.push(swapTween);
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
            : rejected.reason === 'BLOCKED_BY_GATE'
              ? BOARD_COLORS.openingExitOnly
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
