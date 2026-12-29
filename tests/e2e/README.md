# Suite E2E Multi-Navegador Responsive (`tests/e2e`)

Suite de pruebas extremo a extremo con **Playwright** para `@parabox/web` (`apps/web`), cubriendo **110 tests en 7 archivos** (22 casos por proyecto) en los 5 proyectos definidos en [playwright.config.ts](../../playwright.config.ts):

- `chromium` (Desktop Chrome)
- `firefox` (Desktop Firefox)
- `webkit` (Desktop Safari)
- `mobile-chrome` (Pixel 5)
- `mobile-safari` (iPhone 13)

Adicionalmente, `home-and-focus.spec.ts` y `multiplayer.spec.ts` verifican explícitamente los 4 viewports táctiles (`390×844` celular vertical, `844×390` celular horizontal, `820×1180` tablet vertical y `1024×768` tablet horizontal) sin overflow horizontal ni vertical.

## Archivos de la Suite

| Archivo | Cobertura |
| :--- | :--- |
| `helpers.ts` | Fixture automático `runtimeErrorGuard` (cero `console.error` y cero `pageerror`), navegación desde Home (`gotoHome`, `gotoPlayFromHome`, `gotoCampaignFromHome`, `gotoMultiplayerFromHome`, `gotoHubFromHome`, `gotoEditorFromHome`, `gotoReplayFromHome`, `exitPlayToCampaign`), `configureMultiplayerViaSettingsModal`, `mockDefaultMultiplayerOffline`, `expectRealPhaserBoard` (`webgl`/`canvas` + `<canvas>` real `>= 150×150`), `expectNoHorizontalOverflow` (`scrollWidth <= innerWidth + 2`), `expectNoVerticalOverflow` (`scrollHeight <= innerHeight + 2`), helpers de Mobile Game Mode (`isMobilePlayMode`, `openMobileDrawerIfNeeded`, `closeMobileDrawerIfOpen`, `selectPlayLevel`, `selectPlayMode`, `openRecordedReplayFromPlay`) y `swipeOnBoard`. |
| `home-and-focus.spec.ts` | Menú Home de 4 tarjetas (`home-card-play`, `home-card-multiplayer`, `home-card-hub`, `home-card-studio`), modal `server-settings-modal` (guardar/limpiar sesión y apodo `@QA_Navigator`), navegación ida y vuelta con `nav-home`, y activación automática de Touch Focus Mode con Phaser 3 real y cero overflow en los 4 viewports táctiles (`390×844`, `844×390`, `820×1180`, `1024×768`). |
| `play.spec.ts` | Renderizado Phaser 3 RTT/Nested Viewports + responsive (`100dvh` móvil y Focus Mode escritorio), *swipe* directo en `game-board-stage`, drawer móvil (`mobile-game-bar` / `mobile-details-drawer`), controles táctiles `PV-01`, silencio WebAudio (`audio-mute-btn`), vista previa exterior (`peek-out-btn`), overlay de victoria (`victory-overlay`/`victory-stay-btn`), resolución de *Recursive Threshold*, reglas `GR-08`, *Ouroboros Paradox* e `infinity-mirror-lab` (`v3.0.0` `∞`/`ε`). |
| `campaign.spec.ts` | Mapa de campaña de 5 mundos (`campaign-map`), verificación responsive sin overflow horizontal, bloqueo progresivo inicial (`w1-1` desbloqueado / `w1-2` bloqueado), resolución `v3.0.0` de `1-1` (13 movs) y `1-2` (10 movs) con `victory-overlay` + `victory-countdown`, auto-avance, `victory-stay-btn`, `campaign-unlock-all-btn` lanzando `w5-2-infinity-horizon` (`∞`) y Generador Procedural BFS (`standard Par >= 12`) sobre `<canvas>` Phaser 3 real. |
| `editor.spec.ts` | Pintura de muros (`wall`), historial `undo`/`redo`, exportación/importación JSON canónico `v3` (`"levelSchemaVersion": 3`), herramientas `v3` (`swap_box`, `infinity_box`, `epsilon_box`, `editor-tile-preset-select`), inspector perimetral derivado + `immovable`/`flipH`/`themeColor`, generador de base procedural (`editor-generate-procedural-btn`), validaciones estructurales `v3` (`NO_OPEN_BORDER_CELLS`, `MISSING_REQUIRED_PLAYER_GOAL`) y flujo Playtest → verificación competitiva. |
| `replay.spec.ts` | Tablero `readOnly` en Replay View, verificación determinista `VERIFIED`, navegación paso a paso, reproducción automática, `replay-scrubber`, `replay-step-back`, `replay-restart`, checkpoint `@25` (`sample-checkpoint-25`) y detección de manipulación (`STEP_HASH_MISMATCH` y `FINAL_HASH_MISMATCH`). |
| `hub.spec.ts` | Estado offline seguro de `nav-hub` sin errores/overflow y flujo E2E completo navegador ↔ API Hono real (`InMemoryApiRepository` + JWT firmado): conexión, reto diario, catálogo, leaderboard con empates `#1/#1/#3`, Watch Replay (`BYTEA` gzip -> `ReplayView`), amigos, reto privado `PBOX-SEED01` y resolución/envío autoritativo `POST /solutions`. |
| `multiplayer.spec.ts` | Pestaña `nav-multiplayer` en modo offline seguro (cero peticiones automáticas, cero overflow), carrera en vivo simultánea de 2 contextos de navegador contra servidor Colyseus real (`createMultiplayerServer`): `/health`, creación/unión de sala pública, cambio de nivel `MP-07`, `Ready` + cuenta atrás, movimientos reales en Phaser 3, mini-tablero SVG `MP-02`, tabla de resultados y revancha `MP-06` (`Match #2`), además de Quick Guest Auth (`mp-guest-card`), auto-unión por enlace directo `?join=<ROOM_ID>` (`mp-invite-banner`) y Touch Focus Mode horizontal (`844×390`). |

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
