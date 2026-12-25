import type { EngineEvent } from '@parabox/shared';
import { parseVirtualSpaceId } from '@parabox/game-engine';

const MUTE_STORAGE_KEY = 'parabox.audio.muted.v1';

interface AudioWindow extends Window {
  readonly webkitAudioContext?: typeof AudioContext;
}

let cachedMuted: boolean | null = null;
let sharedAudioContext: AudioContext | null = null;

function readStoredMute(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredMute(muted: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function isAudioMuted(): boolean {
  if (cachedMuted === null) {
    cachedMuted = readStoredMute();
  }
  return cachedMuted;
}

export function setAudioMuted(muted: boolean): void {
  cachedMuted = muted;
  writeStoredMute(muted);
}

export function toggleAudioMuted(): boolean {
  const next = !isAudioMuted();
  setAudioMuted(next);
  return next;
}

/**
 * Resets cached in-memory state (useful for deterministic unit tests).
 */
export function resetAudioSynthForTests(): void {
  cachedMuted = null;
  if (sharedAudioContext) {
    try {
      void sharedAudioContext.close();
    } catch {
      // Ignore close errors
    }
    sharedAudioContext = null;
  }
}

function getAudioContext(): AudioContext | null {
  if (isAudioMuted() || typeof window === 'undefined') {
    return null;
  }
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return null;
  }

  const audioWin = window as AudioWindow;
  const Ctor = window.AudioContext ?? audioWin.webkitAudioContext;
  if (typeof Ctor !== 'function') {
    return null;
  }

  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new Ctor();
    }
    if (sharedAudioContext.state === 'suspended') {
      void sharedAudioContext.resume().catch(() => {
        // Autoplay restriction before user gesture; degrade silently
      });
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

interface ToneSpec {
  readonly freqStart: number;
  readonly freqEnd?: number;
  readonly durationSec: number;
  readonly delaySec?: number;
  readonly type: OscillatorType;
  readonly gain: number;
}

function scheduleTone(ctx: AudioContext, spec: ToneSpec): void {
  try {
    const startAt = ctx.currentTime + (spec.delaySec ?? 0);
    const endAt = startAt + spec.durationSec;

    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = spec.type;
    osc.frequency.setValueAtTime(spec.freqStart, startAt);
    if (spec.freqEnd !== undefined && spec.freqEnd !== spec.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.freqEnd), endAt);
    }

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.linearRampToValueAtTime(spec.gain, startAt + Math.min(0.015, spec.durationSec * 0.25));
    gainNode.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(startAt);
    osc.stop(endAt + 0.01);
  } catch {
    // Never throw from optional audio feedback
  }
}

export function playStepSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 270, freqEnd: 245, durationSec: 0.045, type: 'triangle', gain: 0.05 });
}

export function playPushSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 185, freqEnd: 225, durationSec: 0.065, type: 'triangle', gain: 0.07 });
}

export function playEnterSound(depth: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const clamped = Math.max(1, Math.min(depth, 10));
  const base = 330 * Math.pow(1.08, clamped - 1);
  scheduleTone(ctx, { freqStart: base, freqEnd: base * 1.38, durationSec: 0.12, type: 'sine', gain: 0.08 });
}

export function playExitSound(depth: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const clamped = Math.max(0, Math.min(depth, 10));
  const base = 420 * Math.pow(1.06, clamped);
  scheduleTone(ctx, { freqStart: base, freqEnd: base * 0.72, durationSec: 0.12, type: 'sine', gain: 0.075 });
}

export function playSwallowSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 210, freqEnd: 460, durationSec: 0.075, type: 'sine', gain: 0.08 });
  scheduleTone(ctx, {
    freqStart: 460,
    freqEnd: 280,
    durationSec: 0.075,
    delaySec: 0.065,
    type: 'triangle',
    gain: 0.07,
  });
}

export function playGoalSatisfiedSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 660, durationSec: 0.13, type: 'sine', gain: 0.065 });
  scheduleTone(ctx, { freqStart: 990, durationSec: 0.14, delaySec: 0.04, type: 'sine', gain: 0.05 });
}

export function playRejectSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 120, freqEnd: 78, durationSec: 0.095, type: 'sawtooth', gain: 0.05 });
}

export function playUndoSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 360, freqEnd: 240, durationSec: 0.07, type: 'triangle', gain: 0.055 });
}

export function playResetSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 300, freqEnd: 180, durationSec: 0.09, type: 'triangle', gain: 0.06 });
}

export function playVictorySound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    scheduleTone(ctx, {
      freqStart: freq,
      durationSec: 0.22,
      delaySec: idx * 0.075,
      type: 'sine',
      gain: 0.085,
    });
  });
}

export function playSwapSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 310, freqEnd: 520, durationSec: 0.08, type: 'triangle', gain: 0.07 });
  scheduleTone(ctx, {
    freqStart: 520,
    freqEnd: 310,
    durationSec: 0.08,
    delaySec: 0.03,
    type: 'sine',
    gain: 0.065,
  });
}

export function playIceSlideSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 740, freqEnd: 1240, durationSec: 0.14, type: 'sine', gain: 0.045 });
  scheduleTone(ctx, {
    freqStart: 980,
    freqEnd: 1480,
    durationSec: 0.12,
    delaySec: 0.03,
    type: 'triangle',
    gain: 0.03,
  });
}

export function playGateOpenSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, { freqStart: 240, freqEnd: 360, durationSec: 0.09, type: 'triangle', gain: 0.065 });
  scheduleTone(ctx, {
    freqStart: 480,
    freqEnd: 640,
    durationSec: 0.12,
    delaySec: 0.045,
    type: 'sine',
    gain: 0.055,
  });
}

export function playVirtualPortalSound(kind: 'inf' | 'eps'): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const chord = kind === 'inf' ? [330, 495, 660] : [587.33, 880, 1174.66];
  chord.forEach((freq, idx) => {
    scheduleTone(ctx, {
      freqStart: freq,
      freqEnd: kind === 'inf' ? freq * 1.04 : freq * 0.96,
      durationSec: 0.18,
      delaySec: idx * 0.03,
      type: 'sine',
      gain: 0.055,
    });
  });
}

export interface SoundEventContext {
  readonly gateOpened?: boolean;
  readonly slidOnIce?: boolean;
}

/**
 * Triggers procedural Web Audio feedback matching authoritative `EngineEvent[]` (v3.0.0).
 */
export function playSoundForEvents(
  events: ReadonlyArray<EngineEvent>,
  context?: SoundEventContext,
): void {
  if (events.length === 0 || isAudioMuted()) {
    return;
  }

  const solved = events.find((e) => e.type === 'level_solved');
  if (solved) {
    playVictorySound();
    return;
  }

  const rejected = events.find((e) => e.type === 'action_rejected');
  if (rejected) {
    playRejectSound();
    return;
  }

  const undo = events.find((e) => e.type === 'undo_applied');
  if (undo) {
    playUndoSound();
    return;
  }

  const reset = events.find((e) => e.type === 'reset_applied');
  if (reset) {
    playResetSound();
    return;
  }

  const swallowed = events.find((e) => e.type === 'entered_box' && e.cause === 'swallowed');
  const swapped = events.find((e) => e.type === 'entity_moved' && e.cause === 'swapped');
  const entered = events.find((e) => e.type === 'entered_box');
  const exited = events.find((e) => e.type === 'exited_box');
  const pushed = events.find((e) => e.type === 'entity_moved' && e.cause === 'pushed');
  const moved = events.find((e) => e.type === 'entity_moved');
  const goalHit = events.find((e) => e.type === 'goal_state_changed' && e.satisfied);

  // Detect multi-cell slide (ice) if any single entity emitted >= 2 move events in this step
  const moveCountsByEntity = new Map<string, number>();
  let multiCellSlide = context?.slidOnIce === true;
  for (const ev of events) {
    if (ev.type === 'entity_moved' && ev.cause !== 'swapped') {
      const nextCount = (moveCountsByEntity.get(ev.entityId) ?? 0) + 1;
      moveCountsByEntity.set(ev.entityId, nextCount);
      if (nextCount >= 2) {
        multiCellSlide = true;
      }
    }
  }

  // Detect crossing into or out of virtual ∞ / ε spaces
  let virtualKind: 'inf' | 'eps' | null = null;
  for (const ev of events) {
    if (ev.type === 'entered_box' || ev.type === 'exited_box') {
      const parsed = parseVirtualSpaceId(ev.toSpaceId) ?? parseVirtualSpaceId(ev.fromSpaceId);
      if (parsed) {
        virtualKind = parsed.kind;
        break;
      }
    }
  }

  if (virtualKind !== null) {
    playVirtualPortalSound(virtualKind);
  } else if (swallowed) {
    playSwallowSound();
  } else if (swapped) {
    playSwapSound();
  } else if (entered && entered.type === 'entered_box') {
    playEnterSound(entered.newContainmentDepth);
  } else if (exited && exited.type === 'exited_box') {
    playExitSound(exited.newContainmentDepth);
  } else if (multiCellSlide) {
    playIceSlideSound();
  } else if (pushed) {
    playPushSound();
  } else if (moved) {
    playStepSound();
  }

  if (multiCellSlide && (entered || exited || swallowed)) {
    playIceSlideSound();
  }
  if (context?.gateOpened) {
    playGateOpenSound();
  }
  if (goalHit) {
    playGoalSatisfiedSound();
  }
}
