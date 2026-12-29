# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-29
**Fase actual:** **Fase 6 (`/release-check`) — Completada · Dictamen GO (`v1.0.0-mvp` listo en `develop`)** (**`54` archivos / `337` pruebas Vitest** + **`26/26` integración real Docker PG16 + doble `seed.sql` + `rls_verification.sql` Tests 1–6** + **`110/110` E2E Playwright en 5 navegadores/dispositivos** + **`0` vulnerabilidades altas en `pnpm audit --prod`**) — pendiente autorización del usuario para promover `develop` → `main` / etiquetar release o abordar mejoras Post-MVP
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md`, `.env.example` (con soporte LAN) y `README.md` operativo local/LAN |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v15 — Fase 5 cerrada) | `tech-lead` | `ADR-0001`..`ADR-0009` aceptados; `GR-01..GR-12`, `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `AR-05`, `DB-01..DB-06` y `MP-01..MP-07` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`, `playwright.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia `dist/` de `@parabox/{shared,game-engine,level-editor,api,multiplayer}` y configuración Playwright de 5 proyectos |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado (`v3.0.0` + Fase 5)** | `tech-lead` | `CURRENT_LEVEL_SCHEMA_VERSION = 3`, `ENGINE_RULES_VERSION = '3.0.0'`, contratos WS completos (`ready`, `move`, `undo`, `reset`, `rematch`, `select_level`, `room_sync`, `rematch_reset`, `isNullMatch`, `rank: nullable`, `allowProgressTiebreak = false` por defecto, `HealthResponse.storage?`); 5 suites / 24 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro `v3.0.0`) | **Completado e integrado en `develop`** | `game-engine-developer` | Multigrafo dirigido puro (`types: []`), Flip/Mirror, `swap_box`, Special Tiles activas (`pressure_plate`, `gate`, `one_way`, `ice`), nodos virtuales deterministas `∞` (`__inf:` `5×5`) y `ε` (`__eps:` `3×3`), `getActiveParentContext`, `extractMiniBoardView`/`diffMiniBoardView`; 4 suites internas / 76 pruebas en verde |
| `packages/level-editor` (`@parabox/level-editor`, editor puro `v3` + Generador BFS) | **Completado e integrado en `develop`** | `game-engine-developer` | Puro (`types: []`), *upcasters* encadenados `v1 → v2 → v3`, 6 plantillas `v3`, presets de Special Tiles y generador procedural BFS anti-trivialidad; 5 suites internas / 32 pruebas en verde |
| `apps/api` (`@parabox/api`, Hono 5 + Node.js 22) | **Completado y verificado en Memoria y PG16** | `backend-developer` | Catálogo `/api/v1` completo `v3.0.0`, scripts `dev`/`start`/`dev:token` con carga automática `--env-file-if-exists=../../.env`, enlace `API_HOST=0.0.0.0`, `CORS_ALLOW_LAN` RFC1918/`*.local`, y diagnóstico fail-closed de JWT; 5 suites internas / 24 pruebas en verde |
| `apps/multiplayer` (`@parabox/multiplayer`, Colyseus 0.18 + `@colyseus/schema` 5) | **Completado y verificado en Memoria y PG16** | `multiplayer-engineer` | Sala autoritativa `ParaboxRoom` (`parabox_match`), `schema()`/`t.*` sin decoradores legacy, JWT `onAuth` (`jose`), `2..8` jugadores (`MP-01`), sin espectadores (`MP-05`), `first_to_solve` y `competitive_moves` con partida nula (`GR-11`), rate limiter WS (`20/s`, burst `30`), `opponent_miniboard_patch` `<= 5 Hz` (`MP-02`), reconexión `30s` (`MP-04`) + aborto con `retain_until` 30d (`DB-06`), revancha `MP-06` con persistencia inmutable (`roomId`/`roomId#N`), selección nivel/aleatorio `MP-07`, endpoints `/health`, `/levels`, `/rooms` y `PostgresMultiplayerRepository` con `close()` idempotente; 2 suites internas / 23 pruebas en verde |
| `apps/web` (`@parabox/web`, React 19 + Vite 7 + Phaser 3.90 + `@colyseus/sdk` 0.18) | **Completado e integrado en `develop`** | `frontend-developer` | Recursive RTT + Nested Viewports 1:1, Opción B completa, Campaña 15 niveles BFS, Editor `v3`, Replay Viewer, Hub asíncrono, **nueva pestaña `Live` multijugador en tiempo real** (`ParaboxMultiplayerClient` con buffer de eventos tempranos `room_sync`, lobby, `MP-07` host level/random, `Ready` en `waiting`/`countdown`, tablero Phaser 3 autoritativo + mini-tableros SVG en vivo `MP-02` desde `t=0`, reconexión `MP-04`, resultados con partida nula `GR-11`, revancha `MP-06`), auto-detección LAN y script `dev:lan`; 11 suites / 46 pruebas en verde |
| `tests/unit/` (QA independiente + *Golden Fixtures* `v3.0.0`) | **Completado y verificado** | `qa-engineer` | 15 suites (`game-engine` + `level-editor`) / 100 pruebas + 14 *Golden Fixtures* (`GF-01..GF-14`), `EC-01..EC-51`, fuzzing `deepFreeze` y auditoría de pureza |
| `tests/integration/` (QA dual Memoria + PG16: API + Multiplayer) | **Completado y verificado en Memoria y PG16** | `qa-engineer` | 3 suites API + 1 suite `tests/integration/multiplayer/realtime-match-persistence.spec.ts`: `15/15` en modo memoria por defecto y **`26/26` (`5.67s`)** en ejecución dual contra Docker real `postgres:16-alpine` con migraciones + `seed.sql` |
| `tests/e2e/` (QA Playwright multi-navegador responsive) | **Completado y verificado** | `qa-engineer` | 6 suites (`campaign`, `play`, `editor`, `replay`, `hub`, **`multiplayer`** con 2 contextos de navegador en vivo contra servidor Colyseus real) en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`: **`80/80` en verde (`1.8m`)**, 0 errores de consola y 0 overflow horizontal |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds `v3.0.0`) | **Completado y verificado en PG16 local** | `database-engineer` | 3 migraciones *forward-only* (incl. `multiplayer_matches.is_private`), `seed.sql` `v3.0.0` y `rls_verification.sql` (Tests 1–6 PASS) en Docker PG16 |

---

## 2. Fase Recién Completada: Fase 6 — `/release-check` y Preparación de Release (`v1.0.0-mvp`)

- **Informe formal Go / No-Go:** [docs/RELEASE_CHECK_v1.0.0-mvp.md](./docs/RELEASE_CHECK_v1.0.0-mvp.md) (**Dictamen: GO**).
- **Correcciones detectadas durante la auditoría:**
  - `package.json`: `"clean"` corregido a `"pnpm -r --if-present run clean"` (compatibilidad con `pnpm 11`) y validado con reconstrucción limpia desde cero.
  - `tests/e2e/README.md`: actualizado a `7` archivos / `110` tests y 4 viewports táctiles.
- **Evidencia real verificada tras la última edición:**
  - Seguridad: `.env` nunca rastreado ni commiteado, `0` secretos, `0` `any`, `0` `.skip`/`.only`/`waitForTimeout`, `pnpm audit --prod --audit-level=high` (`No known vulnerabilities found`), hook `guard-workspace.mjs` validado, y smoke test *fail-closed* (`ALLOW_QUICK_GUEST_AUTH=false` → `403` en API/MP; `=true` → `200`).
  - **Build & Typecheck limpios:** `pnpm run clean && pnpm run build && pnpm run typecheck && pnpm run typecheck:tests` → `exit 0`.
  - **Vitest completo:** **`54` archivos / `337` pruebas en verde** (`41` raíz / `280` + `13` web / `57`).
  - **Docker PostgreSQL 16 real:** 3 migraciones + doble `seed.sql` idempotente + `rls_verification.sql` (Tests 1–6 PASS) + **`26/26` integración API + Multiplayer (`7.14s`)**.
  - **Playwright E2E:** **`110/110` en verde (`2.1m`)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`.

---

## 2b. Fase Anterior: Fase 5.5 — Optimización de Tokens y UX/UI Multiplataforma (`ADR-0010`)

- **Optimización de gobernanza y tokens (`77667ba`):** `AGENTS.md` + `.agents/**` reducidos de `1,040 líneas / 58.8 KB` a `487 líneas / 27.8 KB` (**-53%** total; **-61.2%** en overhead fijo por turno: `~17 KB → 6.6 KB`), lectura quirúrgica bajo demanda, sesiones frescas por fase, reportes ≤ 20 líneas y salidas compactas (`CI=1 NO_COLOR=1`).
- **Quick Guest Auth opt-in fail-closed (`38e2cb0`, `39ada9e`):** `POST /api/v1/auth/guest` (`apps/api`, `26/26` tests) y `POST /guest-token` + claim `username` en JWT (`apps/multiplayer`, `29/29` tests), desactivados por defecto (`403` si `ALLOW_QUICK_GUEST_AUTH !== 'true'`), *rate-limited* `15 req/min` por IP y anunciados en `HealthResponse.guestAuthEnabled`.
- **Simplificación UX/UI y Focus Mode (`45e29ee`):**
  - Nuevo **Menú de Inicio (`HomeView`)** de 4 tarjetas (*Play & Campaign*, *Multiplayer Online/LAN*, *Daily & Rankings*, *Level Studio & Replays*), identidad editable y modal **⚙️ `ServerSettingsModal`** ocultando URLs/JWT manuales.
  - **Multijugador sin fricción:** auto-detección/auto-conexión, acceso por apodo, enlace directo `/?join=<ROOM_ID>` con auto-unión, `Copy Invite Link` y flujo limpio *Crear Sala / Unirse con Código / Salas Abiertas*.
  - **Modo Focus automático en celular y tablet (vertical y horizontal):** hook `useViewportMode()` (`pointer: coarse` / `width <= 1180` / `height <= 600`), `<header>` global oculto en partida activa, `data-focus-layout="portrait"` y grid horizontal de 3 columnas `data-focus-layout="landscape"` (`100dvh × 100vw`, cero scroll, `MultiplayerLiveStrip` vertical).
- **Verificación QA Fase 5.5 (`3186849`):**
  - **Vitest monorepo:** **`54` archivos / `337` pruebas en verde** (`41` raíz / `280` pruebas + `13` `@parabox/web` / `57` pruebas).
  - **Playwright E2E multi-navegador:** **`110/110` en verde (`2.3m`)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`, validando `HomeView`, Quick Guest Auth + `/?join=`, y Focus Mode con `0px` overflow H/V en `390×844`, `844×390`, `820×1180` y `1024×768`.

---

## 2b. Fase Anterior: Fase 5 — Multijugador en Tiempo Real (Colyseus 0.18) y Ergonomía Local/LAN

- **Fase 5.0 (`6188417`, `d10eeec`):** Aceptado [ADR-0009](./docs/ADR/0009-phase5-colyseus-realtime-multiplayer.md), actualizado `docs/API_CONTRACTS.md` (§3), congelados contratos WS/HTTP en `@parabox/shared` (`rematch`, `select_level`, `room_sync`, `rematch_reset`, `isNullMatch`, `rank: nullable`, `allowProgressTiebreak = false`, `HealthResponse.storage?`), `.env.example` actualizado para LAN y dependencias Colyseus `0.18` instaladas.
- **Fase 5A + 5B (paralelo en 3 worktrees aislados integrados secuencialmente):**
  - `feat/api-dev-ux` (`4e1338f`): scripts `dev`/`start`/`dev:token` con `--env-file-if-exists=../../.env`, `API_HOST=0.0.0.0`, `CORS_ALLOW_LAN` y error fail-closed claro para JWT.
  - `feat/multiplayer-server` (`5ee5692`, `3f1cf52`): servidor Colyseus 0.18 completo (`apps/multiplayer`), doble repositorio Memoria/PostgreSQL 16 con `close()` idempotente y `23/23` pruebas pasando.
  - `feat/web-multiplayer` (`2aa4a7b`): pestaña `Live` con `@colyseus/sdk`, buffer temprano `room_sync`, mini-tableros SVG en vivo (`MP-02`) desde `t=0`, reconexión `MP-04`, revancha `MP-06`, auto-detección LAN y `dev:lan` (`46/46` pruebas web).
- **Fase 5C (`fb55800`, `41b4758`):** Suites QA `tests/integration/multiplayer/realtime-match-persistence.spec.ts` (dual Memoria + PG16) y `tests/e2e/multiplayer.spec.ts` (2 jugadores simultáneos en vivo):
  - **Vitest monorepo:** **`51` archivos / `318` pruebas en verde** (`40` raíz / `272` pruebas + `11` `@parabox/web` / `46` pruebas).
  - **PostgreSQL 16 real (Docker `postgres:16-alpine`):** 3 migraciones + `seed.sql` + `rls_verification.sql` (Tests 1–6 PASS) + **`26/26` pruebas de integración API + Multiplayer (`5.67s`)**.
  - **Playwright E2E multi-navegador:** **`80/80` en verde (`1.8m`)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`.
- **Fase 5D:** `README.md` actualizado con guía completa y verificada de ejecución y pruebas en entorno local y en red local (LAN).

---

## 3. Decisiones Diferidas (Post-MVP)

- `AR-04` (hosting/despliegue en producción), modo espectador (`MP-05`), escalado horizontal Redis (`@colyseus/redis-presence`), Void/Paradox dinámico y Multi-Player/Possess.

---

## 4. Próximos pasos recomendados

1. Con tu autorización explícita: promover `develop` → `main` en local y crear el tag `v1.0.0-mvp` (y solo hacer `git push` si nos lo indicas).
2. Post-MVP (opcional): definir estrategia de hosting/despliegue (`AR-04`), pulido visual/artístico adicional, más packs de niveles de dificultad avanzada, modo espectador (`MP-05`) o escalado Redis.
