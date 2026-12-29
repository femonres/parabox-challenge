import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getViewportMode, useViewportMode } from '../hooks/useViewportMode';

const originalMatchMedia = window.matchMedia;

function setViewport(width: number, height: number, coarsePointer = false): void {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    writable: true,
    configurable: true,
    value: height,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('pointer: coarse') ? coarsePointer : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function ViewportProbe() {
  const mode = useViewportMode();
  return (
    <div
      data-testid="viewport-probe"
      data-touch-focus={String(mode.isTouchFocus)}
      data-orientation={mode.orientation}
      data-width={String(mode.width)}
      data-height={String(mode.height)}
    />
  );
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
});

describe('useViewportMode — unified touch focus & orientation detection', () => {
  it('detects phone portrait, phone landscape, tablet portrait, tablet landscape, and desktop', () => {
    // Phone portrait (390x844)
    setViewport(390, 844, true);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'portrait',
      width: 390,
      height: 844,
    });

    // Phone landscape (844x390)
    setViewport(844, 390, true);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'landscape',
      width: 844,
      height: 390,
    });

    // Tablet portrait (820x1180)
    setViewport(820, 1180, false);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'portrait',
      width: 820,
      height: 1180,
    });

    // Tablet landscape (1180x820)
    setViewport(1180, 820, false);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'landscape',
      width: 1180,
      height: 820,
    });

    // Large touch tablet (1366x1024) with coarse pointer still activates Touch Focus
    setViewport(1366, 1024, true);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'landscape',
      width: 1366,
      height: 1024,
    });

    // Short desktop/mobile window (1280x580) activates Touch Focus via height <= 600
    setViewport(1280, 580, false);
    expect(getViewportMode()).toEqual({
      isTouchFocus: true,
      orientation: 'landscape',
      width: 1280,
      height: 580,
    });

    // Standard desktop monitor (1280x720, mouse/fine pointer) stays in Desktop Studio mode
    setViewport(1280, 720, false);
    expect(getViewportMode()).toEqual({
      isTouchFocus: false,
      orientation: 'landscape',
      width: 1280,
      height: 720,
    });
  });

  it('reacts cleanly to resize and orientationchange events', () => {
    setViewport(390, 844, true);
    render(<ViewportProbe />);

    const probe = screen.getByTestId('viewport-probe');
    expect(probe.getAttribute('data-touch-focus')).toBe('true');
    expect(probe.getAttribute('data-orientation')).toBe('portrait');

    act(() => {
      setViewport(844, 390, true);
      window.dispatchEvent(new Event('orientationchange'));
    });
    expect(probe.getAttribute('data-touch-focus')).toBe('true');
    expect(probe.getAttribute('data-orientation')).toBe('landscape');

    act(() => {
      setViewport(1440, 900, false);
      window.dispatchEvent(new Event('resize'));
    });
    expect(probe.getAttribute('data-touch-focus')).toBe('false');
    expect(probe.getAttribute('data-orientation')).toBe('landscape');
  });
});
