import {
  test as base,
  expect,
  type ConsoleMessage,
  type Page,
} from '@playwright/test';

export interface RuntimeErrorCollector {
  readonly errors: string[];
  readonly detach: () => void;
}

/**
 * Attaches listeners for browser `console` (`type === 'error'`) and uncaught `pageerror`
 * events so any runtime error in Chromium, Firefox, or WebKit fails the test explicitly.
 */
export function attachRuntimeErrorGuards(page: Page): RuntimeErrorCollector {
  const errors: string[] = [];

  const onConsole = (message: ConsoleMessage): void => {
    if (message.type() === 'error') {
      errors.push(`[console.error] ${message.text()}`);
    }
  };

  const onPageError = (error: Error): void => {
    errors.push(`[pageerror] ${error.message}`);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  return {
    errors,
    detach: (): void => {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    },
  };
}

export const test = base.extend<{ runtimeErrorGuard: void }>({
  runtimeErrorGuard: [
    async ({ page }, use): Promise<void> => {
      const collector = attachRuntimeErrorGuards(page);
      await use();
      collector.detach();
      expect(
        collector.errors,
        `Unexpected browser console/page errors:\n${collector.errors.join('\n')}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Navigates to the web app root and waits for the Play View shell to render.
 */
export async function gotoApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('nav-play')).toBeVisible();
  await expect(page.getByTestId('game-board-stage')).toBeVisible();
}

/**
 * Verifies that Phaser 3 initialized a real WebGL or 2D Canvas renderer (not fallback)
 * and mounted a visible `<canvas>` with real dimensions (>= 150x150).
 */
export async function expectRealPhaserBoard(page: Page): Promise<void> {
  const stage = page.getByTestId('game-board-stage');
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute('data-renderer-type', /^(webgl|canvas)$/);

  const canvas = stage.locator('canvas');
  await expect(canvas).toBeVisible();

  await expect(async () => {
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.width).toBeGreaterThanOrEqual(150);
      expect(box.height).toBeGreaterThanOrEqual(150);
    }
  }).toPass();
}

/**
 * Verifies that the current viewport has no horizontal layout overflow.
 */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate((): { scrollWidth: number; innerWidth: number } => {
    const browserGlobal = globalThis as unknown as {
      readonly innerWidth: number;
      readonly document: {
        readonly documentElement: {
          readonly scrollWidth: number;
        };
      };
    };
    return {
      scrollWidth: browserGlobal.document.documentElement.scrollWidth,
      innerWidth: browserGlobal.innerWidth,
    };
  });

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
}
