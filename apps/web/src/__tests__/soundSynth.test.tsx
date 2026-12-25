import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { EngineEvent } from '@parabox/shared';
import {
  isAudioMuted,
  playSoundForEvents,
  resetAudioSynthForTests,
  setAudioMuted,
  toggleAudioMuted,
} from '../audio/soundSynth';
import { App } from '../App';

afterEach(() => {
  resetAudioSynthForTests();
  window.localStorage.removeItem('parabox.audio.muted.v1');
  vi.restoreAllMocks();
});

describe('soundSynth — procedural Web Audio synthesizer & persistent Mute button', () => {
  it('persists mute preference in localStorage and toggles cleanly via header button', () => {
    expect(isAudioMuted()).toBe(false);
    expect(toggleAudioMuted()).toBe(true);
    expect(window.localStorage.getItem('parabox.audio.muted.v1')).toBe('true');

    resetAudioSynthForTests();
    expect(isAudioMuted()).toBe(true);

    setAudioMuted(false);
    render(<App />);

    const muteBtn = screen.getByTestId('audio-mute-btn');
    expect(muteBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(muteBtn);
    expect(muteBtn.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('parabox.audio.muted.v1')).toBe('true');
  });

  it('degrades silently with zero console errors across all v3 EngineEvent kinds in jsdom', () => {
    const errorSpy = vi.spyOn(console, 'error');
    const dummyHash = '0'.repeat(64);

    const sampleEvents: ReadonlyArray<ReadonlyArray<EngineEvent>> = [
      [
        {
          type: 'entity_moved',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          spaceId: 'root',
          fromPos: { x: 0, y: 0 },
          toPos: { x: 1, y: 0 },
          direction: 'RIGHT',
          cause: 'direct',
        },
      ],
      [
        // v3 Swap Box event
        {
          type: 'entity_moved',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          spaceId: 'root',
          fromPos: { x: 0, y: 2 },
          toPos: { x: 1, y: 2 },
          direction: 'RIGHT',
          cause: 'swapped',
        },
      ],
      [
        // v3 Multi-cell Ice slide
        {
          type: 'entity_moved',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          spaceId: 'root',
          fromPos: { x: 1, y: 2 },
          toPos: { x: 2, y: 2 },
          direction: 'RIGHT',
          cause: 'direct',
        },
        {
          type: 'entity_moved',
          eventIndex: 1,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          spaceId: 'root',
          fromPos: { x: 2, y: 2 },
          toPos: { x: 3, y: 2 },
          direction: 'RIGHT',
          cause: 'direct',
        },
      ],
      [
        // v3 Virtual Infinity space crossing
        {
          type: 'exited_box',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          fromSpaceId: 'arena',
          fromPos: { x: 0, y: 2 },
          toSpaceId: '__inf:inst-inf:1',
          toPos: { x: 1, y: 2 },
          containerEntityId: '__inf_shell:inst-inf:1',
          containerInstanceId: '__inf_shell:inst-inf:1',
          exitSide: 'LEFT',
          direction: 'LEFT',
          newContainmentDepth: 0,
          cause: 'direct',
        },
      ],
      [
        // v3 Virtual Epsilon space crossing
        {
          type: 'entered_box',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'p1',
          entityKind: 'player',
          fromSpaceId: 'lab',
          fromPos: { x: 1, y: 2 },
          toSpaceId: '__eps:inst-eps:1',
          toPos: { x: 0, y: 1 },
          containerEntityId: 'eps-1',
          containerInstanceId: 'inst-eps',
          entrySide: 'LEFT',
          direction: 'RIGHT',
          newContainmentDepth: 1,
          cause: 'direct',
        },
      ],
      [
        {
          type: 'entered_box',
          eventIndex: 0,
          stepDepth: 0,
          entityId: 'b1',
          entityKind: 'solid_box',
          fromSpaceId: 'root',
          fromPos: { x: 2, y: 2 },
          toSpaceId: 'inner',
          toPos: { x: 4, y: 2 },
          containerEntityId: 'c1',
          containerInstanceId: 'inst-1',
          entrySide: 'RIGHT',
          direction: 'LEFT',
          newContainmentDepth: 1,
          cause: 'swallowed',
        },
      ],
      [
        {
          type: 'action_rejected',
          eventIndex: 0,
          actionType: 'move',
          reason: 'BLOCKED_BY_GATE',
          direction: 'RIGHT',
        },
      ],
      [
        {
          type: 'level_solved',
          eventIndex: 0,
          moveCount: 5,
          undoCount: 0,
          stateHash: dummyHash,
        },
      ],
    ];

    for (const batch of sampleEvents) {
      expect(() => playSoundForEvents(batch, { gateOpened: true })).not.toThrow();
    }
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
