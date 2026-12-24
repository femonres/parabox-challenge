# Suite E2E Multi-Navegador Responsive (`tests/e2e`)

Suite de pruebas extremo a extremo con **Playwright** para `@parabox/web` (`apps/web`), cubriendo desktop y dispositivos móviles en los 5 proyectos definidos en [playwright.config.ts](../../playwright.config.ts):

- `chromium` (Desktop Chrome)
- `firefox` (Desktop Firefox)
- `webkit` (Desktop Safari)
- `mobile-chrome` (Pixel 5)
- `mobile-safari` (iPhone 13)

## Archivos de la Suite

| Archivo | Cobertura |
| :--- | :--- |
| `helpers.ts` | Fixture automático `runtimeErrorGuard` (cero `console.error` y cero `pageerror`), `gotoApp`, `expectRealPhaserBoard` (`webgl`/`canvas` + `<canvas>` real `>= 150×150`) y `expectNoHorizontalOverflow` (`scrollWidth <= innerWidth + 2`). |
| `play.spec.ts` | Renderizado Phaser 3 + responsive en Play View, controles táctiles `PV-01` (4 direcciones, `undo`, `reset`, `ready`), silencio WebAudio (`audio-mute-btn`), vista previa exterior (`peek-out-btn`), overlay de victoria (`victory-overlay`/`victory-stay-btn`), resolución de *Recursive Threshold* (7 movimientos, entrada/salida recursiva y paso a Replay View), reglas `GR-08` (`normal` vs `competitive`) y paradoja `GR-06` (*Ouroboros Paradox*) mediante teclado global. |
| `campaign.spec.ts` | Mapa de campaña de 5 mundos (`campaign-map`), verificación responsive sin overflow horizontal, bloqueo progresivo inicial (`w1-1` desbloqueado / `w1-2` bloqueado), resolución con `victory-overlay` + `victory-countdown`, auto-avance a `1-2`, cancelación con `victory-stay-btn`, y Generador Procedural Infinito (`procedural-panel`) lanzando tablero Phaser 3 real. |
| `editor.spec.ts` | Pintura de muros (`wall`), historial `undo`/`redo`, exportación/importación JSON canónico `v2`, inspector perimetral derivado (`editor-perimeter-inspector`), flags `themeColor` e `immovable`, generador de base procedural (`editor-generate-procedural-btn`), validaciones estructurales `v2` (`NO_OPEN_BORDER_CELLS`, `MISSING_REQUIRED_PLAYER_GOAL`) con bloqueo de Playtest, y flujo Playtest → verificación competitiva (`PUBLISHABLE`, `verified`, `Eligible`). |
| `replay.spec.ts` | Tablero `readOnly` en Replay View, verificación determinista `VERIFIED`, navegación paso a paso, reproducción automática, `replay-scrubber`, `replay-step-back`, `replay-restart`, checkpoint `@25` (`sample-checkpoint-25`) y detección de manipulación (`STEP_HASH_MISMATCH` y `FINAL_HASH_MISMATCH`). |
| `hub.spec.ts` | Estado offline seguro de `nav-hub` sin errores/overflow y flujo E2E completo navegador ↔ API Hono real (`InMemoryApiRepository` + JWT firmado): conexión, reto diario, catálogo, leaderboard con empates `#1/#1/#3`, Watch Replay (`BYTEA` gzip -> `ReplayView`), amigos, reto privado `PBOX-SEED01` y resolución/envío autoritativo `POST /solutions`. |

## Ejecución

1. Compilar `@parabox/web` (el servidor `preview` sirve `apps/web/dist` en `http://127.0.0.1:4173`):
   ```bash
   pnpm build
   ```
2. Verificar tipado estricto de pruebas:
   ```bash
   ./node_modules/.bin/tsc -p tsconfig.tests.json --noEmit
   ```
3. Ejecutar toda la suite E2E en los 5 proyectos Playwright:
   ```bash
   pnpm test:e2e
   ```
4. Ejecutar una especificación o proyecto concreto (ej. `webkit` o `mobile-safari`):
   ```bash
   pnpm exec playwright test tests/e2e/play.spec.ts --project=webkit
   ```
