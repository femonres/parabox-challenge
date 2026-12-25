import type { ColorId, Direction, EngineAction, EngineEvent, SpaceId } from '@parabox/shared';
import type { EngineState } from '@parabox/game-engine';
import type { MountedPhaserInstance } from './createPhaserGame';
import type { BoardRenderOptions } from './RecursiveBoardScene';

export const SWIPE_THRESHOLD_PX = 24;

export type BoardRendererType = 'webgl' | 'canvas' | 'fallback';

export interface PhaserBoardAdapterOptions {
  readonly readOnly?: boolean;
  readonly onAction?: (action: EngineAction) => void;
  readonly onPeekOutChange?: (peeking: boolean) => void;
  readonly onRendererChange?: (renderer: BoardRendererType) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

export function detectPreferredRenderer(): BoardRendererType {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 'fallback';
  }
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return 'fallback';
  }

  try {
    const canvas = document.createElement('canvas');
    if (typeof canvas.getContext !== 'function') {
      return 'fallback';
    }
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) {
      return 'fallback';
    }

    try {
      const gl =
        canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true }) ??
        canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
      if (gl) {
        const loseContext = gl.getExtension('WEBGL_lose_context');
        loseContext?.loseContext();
        return 'webgl';
      }
    } catch {
      // Fall back cleanly to Phaser.CANVAS when WebGL is unavailable or software-only
    }

    return 'canvas';
  } catch {
    return 'fallback';
  }
}

function mapKeyToAction(event: KeyboardEvent): EngineAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  switch (event.code) {
    case 'ArrowUp':
    case 'KeyW':
      return { type: 'move', direction: 'UP' };
    case 'ArrowDown':
    case 'KeyS':
      return { type: 'move', direction: 'DOWN' };
    case 'ArrowLeft':
    case 'KeyA':
      return { type: 'move', direction: 'LEFT' };
    case 'ArrowRight':
    case 'KeyD':
      return { type: 'move', direction: 'RIGHT' };
    case 'KeyZ':
    case 'Backspace':
      return { type: 'undo' };
    case 'KeyR':
      return { type: 'reset' };
    default:
      return null;
  }
}

/**
 * Pure presentation & input adapter bridging React and Phaser 3.
 * Never holds authoritative puzzle state or executes engine transition rules.
 */
export class PhaserBoardAdapter {
  private readOnly: boolean;
  private onAction: ((action: EngineAction) => void) | undefined;
  private onPeekOutChange: ((peeking: boolean) => void) | undefined;
  private onRendererChange: ((renderer: BoardRendererType) => void) | undefined;
  private rendererType: BoardRendererType = 'fallback';
  private mounted: MountedPhaserInstance | null = null;
  private pendingState: EngineState | null = null;
  private pendingEvents: ReadonlyArray<EngineEvent> = [];
  private pendingOptions: BoardRenderOptions = {};
  private resizeObserver: ResizeObserver | null = null;
  private hostContainer: HTMLElement | null = null;
  private swipeOrigin: {
    readonly x: number;
    readonly y: number;
    readonly pointerId: number | null;
    readonly source: 'pointer' | 'touch';
  } | null = null;
  private lastSwipeAtMs = 0;
  private destroyed = false;
  private keyListenerAttached = false;
  private spaceHeld = false;

  constructor(options?: PhaserBoardAdapterOptions) {
    this.readOnly = options?.readOnly ?? false;
    this.onAction = options?.onAction;
    this.onPeekOutChange = options?.onPeekOutChange;
    this.onRendererChange = options?.onRendererChange;
  }

  public getRendererType(): BoardRendererType {
    return this.rendererType;
  }

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
  }

  public setOnAction(callback: ((action: EngineAction) => void) | undefined): void {
    this.onAction = callback;
  }

  public setOnPeekOutChange(callback: ((peeking: boolean) => void) | undefined): void {
    this.onPeekOutChange = callback;
  }

  public mount(container: HTMLElement, swipeTarget: HTMLElement = container): void {
    this.destroyed = false;
    this.hostContainer = swipeTarget;
    this.attachKeyboardListener();
    this.attachSwipeListeners(swipeTarget);

    const detected = detectPreferredRenderer();
    if (detected === 'fallback') {
      this.setRendererType('fallback');
      return;
    }

    void this.bootPhaser(container, detected);
  }

  public syncState(
    state: EngineState,
    events: ReadonlyArray<EngineEvent>,
    options?: {
      readonly themeColors?: ReadonlyMap<SpaceId, ColorId | null>;
      readonly peekOut?: boolean;
    },
  ): void {
    this.pendingState = state;
    this.pendingEvents = events;
    if (options !== undefined) {
      this.pendingOptions = options;
    }
    if (this.mounted && !this.destroyed) {
      this.mounted.scene.syncState(state, events, this.pendingOptions);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.detachKeyboardListener();
    if (this.hostContainer) {
      this.detachSwipeListeners(this.hostContainer);
      this.hostContainer = null;
    }
    this.swipeOrigin = null;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.mounted) {
      try {
        this.mounted.game.destroy(true);
      } catch {
        // Ignore teardown errors during unmounting
      }
      this.mounted = null;
    }
    this.pendingState = null;
    this.pendingEvents = [];
    this.pendingOptions = {};
  }

  private setRendererType(type: BoardRendererType): void {
    if (this.rendererType === type) {
      return;
    }
    this.rendererType = type;
    this.onRendererChange?.(type);
  }

  private async bootPhaser(
    container: HTMLElement,
    preferred: 'webgl' | 'canvas',
  ): Promise<void> {
    try {
      const { createPhaserGameInstance } = await import('./createPhaserGame');
      if (this.destroyed || !container.isConnected) {
        return;
      }
      const instance = createPhaserGameInstance(container, preferred);
      if (this.destroyed) {
        instance.game.destroy(true);
        return;
      }
      this.mounted = instance;
      this.setRendererType(instance.rendererType);

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          if (this.destroyed || !this.mounted || !container.isConnected) {
            return;
          }
          const nextW = Math.floor(container.clientWidth);
          const nextH = Math.floor(container.clientHeight);
          if (nextW >= 120 && nextH >= 120) {
            try {
              this.mounted.game.scale.resize(nextW, nextH);
            } catch {
              // Ignore resize during Phaser teardown
            }
          }
        });
        this.resizeObserver.observe(container);
      }

      if (this.pendingState !== null) {
        instance.scene.syncState(this.pendingState, this.pendingEvents, this.pendingOptions);
      }
    } catch {
      if (!this.destroyed) {
        this.setRendererType('fallback');
      }
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyed) {
      return;
    }
    if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
      return;
    }

    if (event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (!this.spaceHeld && this.onPeekOutChange) {
        event.preventDefault();
        this.spaceHeld = true;
        this.onPeekOutChange(true);
      }
      return;
    }

    if (this.readOnly || !this.onAction) {
      return;
    }
    const action = mapKeyToAction(event);
    if (action === null) {
      return;
    }
    if (
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight'
    ) {
      event.preventDefault();
    }
    this.onAction(action);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && this.spaceHeld) {
      this.spaceHeld = false;
      this.onPeekOutChange?.(false);
    }
  };

  private readonly handleWindowBlur = (): void => {
    if (this.spaceHeld) {
      this.spaceHeld = false;
      this.onPeekOutChange?.(false);
    }
  };

  private attachKeyboardListener(): void {
    if (this.keyListenerAttached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    this.keyListenerAttached = true;
  }

  private detachKeyboardListener(): void {
    if (!this.keyListenerAttached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.spaceHeld = false;
    this.keyListenerAttached = false;
  }

  private emitSwipeDirection(dx: number, dy: number): void {
    if (this.destroyed || this.readOnly || !this.onAction) {
      return;
    }
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) {
      return;
    }
    const now = Date.now();
    if (now - this.lastSwipeAtMs < 40) {
      return;
    }
    this.lastSwipeAtMs = now;
    const direction: Direction =
      Math.abs(dx) >= Math.abs(dy)
        ? dx > 0
          ? 'RIGHT'
          : 'LEFT'
        : dy > 0
          ? 'DOWN'
          : 'UP';
    this.onAction({ type: 'move', direction });
  }

  private isInteractiveTarget(target: EventTarget | null): boolean {
    if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
      return false;
    }
    return target.closest('button, a, input, select, textarea, .victory-overlay') !== null;
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.destroyed || this.readOnly || this.isInteractiveTarget(event.target)) {
      return;
    }
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    this.swipeOrigin = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      source: 'pointer',
    };
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const origin = this.swipeOrigin;
    if (!origin || origin.source !== 'pointer') {
      return;
    }
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
      this.swipeOrigin = null;
      return;
    }
    if (origin.pointerId !== null && event.pointerId !== origin.pointerId) {
      return;
    }
    this.swipeOrigin = null;
    this.emitSwipeDirection(event.clientX - origin.x, event.clientY - origin.y);
  };

  private readonly handlePointerCancel = (): void => {
    this.swipeOrigin = null;
  };

  private readonly handleTouchStart = (event: TouchEvent): void => {
    if (
      this.destroyed ||
      this.readOnly ||
      this.swipeOrigin?.source === 'pointer' ||
      this.isInteractiveTarget(event.target)
    ) {
      return;
    }
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) {
      return;
    }
    this.swipeOrigin = {
      x: touch.clientX,
      y: touch.clientY,
      pointerId: touch.identifier,
      source: 'touch',
    };
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    const origin = this.swipeOrigin;
    if (!origin || origin.source !== 'touch') {
      return;
    }
    const touch = event.changedTouches[0];
    this.swipeOrigin = null;
    if (!touch) {
      return;
    }
    this.emitSwipeDirection(touch.clientX - origin.x, touch.clientY - origin.y);
  };

  private attachSwipeListeners(container: HTMLElement): void {
    container.addEventListener('pointerdown', this.handlePointerDown);
    container.addEventListener('pointerup', this.handlePointerUp);
    container.addEventListener('pointercancel', this.handlePointerCancel);
    container.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    container.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', this.handlePointerCancel, { passive: true });
  }

  private detachSwipeListeners(container: HTMLElement): void {
    container.removeEventListener('pointerdown', this.handlePointerDown);
    container.removeEventListener('pointerup', this.handlePointerUp);
    container.removeEventListener('pointercancel', this.handlePointerCancel);
    container.removeEventListener('touchstart', this.handleTouchStart);
    container.removeEventListener('touchend', this.handleTouchEnd);
    container.removeEventListener('touchcancel', this.handlePointerCancel);
  }
}
