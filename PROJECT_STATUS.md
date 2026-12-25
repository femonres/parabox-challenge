# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-25
**Fase actual:** **Fase 4.6 — Completada y Verificada** (**Evolución Patrick's Parabox `v3.0.0` Opción B** + Recursive RTT & Nested Viewports + Zoom Logarítmico + Flip/Swap/Special Tiles/`∞`/`ε` + Campaña 15 Niveles Desafiantes BFS + Generador BFS Anti-Trivialidad + UI Móvil `100dvh` lista para Fase 5 + **`45` archivos / `275` pruebas Vitest** + **`18/18` integración real PG16** + **`70/70` E2E Playwright**); **Fase 5 (`apps/multiplayer` Colyseus) lista sin bloqueos abiertos**
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v14 — Fase 4.6 `v3.0.0` Opción B cerrada) | `tech-lead` | `ADR-0001`..`ADR-0008` aceptados; `GR-01..GR-12` (+12 fronteras incl. Fase 4.6 `v3.0.0`), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `AR-05`, `DB-01..DB-06` y `MP-01..MP-07` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`, `playwright.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia `dist/` de `@parabox/{shared,game-engine,level-editor,api}` y configuración Playwright de 5 proyectos |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado (`v3.0.0`)** | `tech-lead` | `CURRENT_LEVEL_SCHEMA_VERSION = 3`, `ENGINE_RULES_VERSION = '3.0.0'`, `swap_box`, `infinity_box`, `epsilon_box`, `flipH`/`flipV`, `MoveCause` con `'swapped'`, `RejectionReason` con `'BLOCKED_BY_GATE'` y `'BLOCKED_BY_ONE_WAY'` (15 códigos); 5 suites / 23 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro `v3.0.0`) | **Completado e integrado en `develop`** | `game-engine-developer` | Multigrafo dirigido puro (`types: []`), Flip/Mirror (`transformDirection`), `swap_box`, Special Tiles activas (`pressure_plate`, `gate`, `one_way`, `ice`), nodos virtuales deterministas `∞` (`__inf:` `5×5`) y `ε` (`__eps:` `3×3`), `getActiveParentContext` para Nested Viewports, `MiniBoardView` seguro en espacios virtuales y `PARABOX_*_V3`; 4 suites internas / 76 pruebas en verde |
| `packages/level-editor` (`@parabox/level-editor`, editor puro `v3` + Generador BFS Anti-Trivialidad) | **Completado e integrado en `develop`** | `game-engine-developer` | Puro (`types: []`), *upcasters* encadenados `v1 → v2 → v3`, 6 plantillas `v3`, presets de Special Tiles (`pressure_plate`/`gate`/`one_way`/`ice`) y **generador procedural por exploración de espacio de estados BFS** con filtro anti-trivialidad (`intro 10..14`, `standard 12..13` Swallow, `advanced 15` Ice, `paradox 14..17`, ~86 ms/semilla); 5 suites internas / 32 pruebas en verde |
| `apps/api` (`@parabox/api`, Hono 5 + Node.js 22) | **Completado y verificado en Memoria y PG16 (`v3.0.0`)** | `backend-developer` | Catálogo `/api/v1` completo en `v3.0.0` con paridad bit a bit frente a `supabase/seed.sql`, `is_private` conectado y filtrado, y verificación autoritativa de soluciones con `swap_box`/`pressure_plate`/`gate`; 4 suites internas / 20 pruebas en verde |
| `apps/web` (`@parabox/web`, React 19 + Vite 7 + Phaser 3.90.0) | **Completado e integrado en `develop` (`v3.0.0`)** | `frontend-developer` | **Recursive Render-to-Texture (RTT) ping-pong + Nested Viewports 1:1** (espacio padre real visible alrededor de la caja con zoom logarítmico `250 ms` y cruce físico del umbral), renderizado completo de Opción B (`Flip`, `Swap`, `Plates/Gates/One-Way/Ice`, `∞`, `ε`), **Campaña 5 mundos / 15 niveles desafiantes auditados por BFS (`10–23` movs, `2–8` portales)**, Editor `v3`, Web Audio `v3` e **Interfaz Móvil Simplificada `100dvh`** (`mobile-game-bar`, drawer `⋮`, *swipe* directo, `focus-mode-btn`, `MultiplayerLiveStrip` listo para Fase 5); 9 suites / 35 pruebas en verde |
| `tests/unit/` (QA independiente + *Golden Fixtures* `v3.0.0`) | **Completado y verificado** | `qa-engineer` | 15 suites (`game-engine` + `level-editor`) / 100 pruebas + **14 *Golden Fixtures* (`GF-01..GF-14`)**, 100% `EC-01..EC-51`, upcaster `v1→v2→v3`, generador BFS anti-trivialidad, 8 vectores NIST/UTF-8, 16 `ReplayFailureReason`, 10k movs (`GE-02`), fuzzing `deepFreeze` y auditoría de pureza |
| `tests/integration/api/` (QA contrato, anti-cheat y dual PG16) | **Completado y verificado en Memoria y PG16 (`v3.0.0`)** | `qa-engineer` | 3 suites cubriendo `v3.0.0` y privacidad `isPrivate: true`: `11/11` por defecto (`InMemory`) y **`18/18` (`1.25s`)** contra contenedor real Docker `postgres:16-alpine` con las 3 migraciones y `seed.sql` |
| `tests/e2e/` (QA Playwright multi-navegador responsive) | **Completado y verificado (`v3.0.0`)** | `qa-engineer` | 5 suites (`campaign`, `play`, `editor`, `replay`, `hub`) en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`: **`70/70` en verde (`1.5m`)**, cubriendo UI móvil `100dvh` + drawer `⋮` + *swipe*, *Focus Mode*, `infinity-mirror-lab` (`RTT/∞/ε`), campaña desafiante (`1-1` 13 movs, `1-2` 10 movs, `w5-2 ∞`) y Editor `v3`; 0 errores de consola y 0 overflow horizontal |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds `v3.0.0`) | **Completado y verificado en PG16 local** | `database-engineer` | 3 migraciones *forward-only*, `seed.sql` `v3.0.0` 100% idempotente (paridad bit a bit) y `rls_verification.sql` (Tests 1–6) en verde sobre Docker PG16 |
| `apps/multiplayer` (Colyseus) | **Preparado para Fase 5 (sin bloqueos)** | `multiplayer-engineer` | `MP-01..MP-07` confirmados (`graceSeconds = 30`, sin espectador en MVP, revancha en misma sala, nivel elegido por host / aleatorio verificado, partida nula en `competitive_moves` si nadie resuelve); `is_private` migrado en PG16 y `MultiplayerLiveStrip` + pantalla móvil `100dvh` listos en `apps/web` |

---

## 2. Fase Recién Completada: Fase 4.6 — Evolución `v3.0.0` (Opción B Full Signature, RTT/Nested Viewports, Dificultad BFS y UI Móvil)

- **Fase 4.6.0 (`f65cd09`):** Aceptado [ADR-0008](./docs/ADR/0008-phase4-6-patricks-parabox-v3-rtt-difficulty-mobile.md), actualizados `GAME_RULES.md` y `GAME_ENGINE_DESIGN.md` (§15), y congelados contratos `v3.0.0` en `@parabox/shared`.
- **Fase 4.6A (`0d9d983`, `419fedc`):** `@parabox/game-engine` `v3.0.0` (Flip/Mirror, Swap Box, Special Tiles activas, Infinity `∞` y Epsilon `ε` virtuales sobre el multigrafo) + `@parabox/level-editor` `v3` (*upcaster* `v1→v2→v3` y generador procedural BFS anti-trivialidad).
- **Fase 4.6B (`aada8db`, `5ebccf7`, `277a72f`):** Desarrollo paralelo en 3 worktrees aislados y disjuntos (`api-v3`, `db-v3`, `web-v3`) integrados secuencialmente en `develop` con `/code-review`.
- **Fase 4.6C (`65e432f`):** Regresión completa QA:
  - **Vitest monorepo (paralelo):** **`45` archivos / `275` pruebas en verde** (`36` raíz / `240` pruebas + `9` `@parabox/web` / `35` pruebas).
  - **PostgreSQL 16 real (Docker efímero `postgres:16-alpine`):** 3 migraciones + doble `seed.sql` idempotente + `rls_verification.sql` (Tests 1–6 PASS) + **`18/18` pruebas de integración API (`1.25s`)** en verde.
  - **Playwright E2E multi-navegador:** **`70/70` en verde (`1.5m`)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`.

---

## 3. Decisiones Pendientes por Fase

1. **Antes de Fase 5 (`apps/multiplayer` — Colyseus):** **Todas cerradas** (`MP-04 = 30s`, `MP-05 = Post-MVP`, `MP-06 = revancha en misma sala`, `MP-07 = elegido por host o aleatorio del pool verificado`, `GR-11 competitive_moves = partida nula si nadie resuelve`).
2. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting/despliegue), Void/Paradox dinámico, Multi-Player/Possess y modo espectador (`MP-05`).

---

## 4. Próximos pasos recomendados

1. Validación local interactiva por el usuario de la versión **`v3.0.0`** (transición logarítmica RTT/Nested Viewports, Campaña desafiante con *Swallow*, *Swap*, *Flip*, *Plates/Gates/Ice*, **Infinity `∞`** y **Epsilon `ε`**, generador procedural BFS y pantalla móvil `100dvh`).
2. Al recibir autorización, iniciar **Fase 5 (`apps/multiplayer` Colyseus)**: Fase 5.0 (`ADR-0009` + contratos `rematch`/`select_level` y `allowProgressTiebreak: false` por defecto), Fase 5A salas autoritativas Colyseus (`apps/multiplayer`), Fase 5B lobby y conexión de `MultiplayerLiveStrip` con mini-tableros en vivo `MP-02` en `apps/web`, Fase 5C QA multi-cliente y E2E.
