import { useEffect, useState } from 'react';

export type ViewportOrientation = 'portrait' | 'landscape';

export interface ViewportMode {
  readonly isTouchFocus: boolean;
  readonly orientation: ViewportOrientation;
  readonly width: number;
  readonly height: number;
}

const TOUCH_FOCUS_MAX_WIDTH = 1180;
const TOUCH_FOCUS_MAX_HEIGHT = 600;
const COARSE_POINTER_QUERY = '(pointer: coarse)';
const DEFAULT_SSR_WIDTH = 1280;
const DEFAULT_SSR_HEIGHT = 800;

export function getViewportMode(): ViewportMode {
  if (typeof window === 'undefined') {
    return {
      isTouchFocus: false,
      orientation: 'landscape',
      width: DEFAULT_SSR_WIDTH,
      height: DEFAULT_SSR_HEIGHT,
    };
  }

  const width =
    typeof window.innerWidth === 'number' && window.innerWidth > 0
      ? window.innerWidth
      : DEFAULT_SSR_WIDTH;
  const height =
    typeof window.innerHeight === 'number' && window.innerHeight > 0
      ? window.innerHeight
      : DEFAULT_SSR_HEIGHT;

  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia(COARSE_POINTER_QUERY).matches;

  const isTouchFocus =
    isCoarsePointer || width <= TOUCH_FOCUS_MAX_WIDTH || height <= TOUCH_FOCUS_MAX_HEIGHT;
  const orientation: ViewportOrientation = width > height ? 'landscape' : 'portrait';

  return {
    isTouchFocus,
    orientation,
    width,
    height,
  };
}

/**
 * Unified responsive viewport mode hook covering phones and tablets in both
 * portrait and landscape while keeping mouse-driven desktop displays (>= 1280x720)
 * in full studio mode.
 */
export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(() => getViewportMode());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const update = () => {
      const next = getViewportMode();
      setMode((prev) =>
        prev.isTouchFocus === next.isTouchFocus &&
        prev.orientation === next.orientation &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);

    const coarseMql =
      typeof window.matchMedia === 'function' ? window.matchMedia(COARSE_POINTER_QUERY) : null;
    if (coarseMql && typeof coarseMql.addEventListener === 'function') {
      coarseMql.addEventListener('change', update);
    }

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      if (coarseMql && typeof coarseMql.removeEventListener === 'function') {
        coarseMql.removeEventListener('change', update);
      }
    };
  }, []);

  return mode;
}
