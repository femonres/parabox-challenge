import Phaser from 'phaser';
import { RecursiveBoardScene } from './RecursiveBoardScene';

export interface MountedPhaserInstance {
  readonly game: Phaser.Game;
  readonly scene: RecursiveBoardScene;
  readonly rendererType: 'webgl' | 'canvas';
}

export function createPhaserGameInstance(
  parent: HTMLElement,
  preferredRenderer: 'webgl' | 'canvas',
): MountedPhaserInstance {
  const width = Math.max(240, Math.floor(parent.clientWidth) || 480);
  const height = Math.max(240, Math.floor(parent.clientHeight) || 420);

  const buildConfig = (type: number, scene: RecursiveBoardScene): Phaser.Types.Core.GameConfig => ({
    type,
    parent,
    width,
    height,
    backgroundColor: '#090e1c',
    banner: false,
    audio: {
      noAudio: true,
    },
    render: {
      antialias: true,
      pixelArt: false,
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      width,
      height,
    },
    scene: [scene],
  });

  if (preferredRenderer === 'webgl') {
    try {
      const scene = new RecursiveBoardScene();
      const game = new Phaser.Game(buildConfig(Phaser.WEBGL, scene));
      return { game, scene, rendererType: 'webgl' };
    } catch {
      // Safe fallback to Phaser.CANVAS if WebGL fails in headless/restricted environments
    }
  }

  const fallbackScene = new RecursiveBoardScene();
  const fallbackGame = new Phaser.Game(buildConfig(Phaser.CANVAS, fallbackScene));
  return { game: fallbackGame, scene: fallbackScene, rendererType: 'canvas' };
}
