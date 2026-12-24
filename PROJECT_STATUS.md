# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-24
**Fase actual:** **Fase 4.5 — Completada y Verificada** (**Evolución Patrick's Parabox `v2.0.0`** + Reflejo Droste + Generador Procedural BFS + Mapa de Campaña 5 Mundos/15 Niveles + Web Audio + Celebración + `is_private` en PG16 + **`44` archivos / `252` pruebas Vitest** + **`18/18` integración real PG16** + **`70/70` E2E Playwright**); **Fase 5 (`apps/multiplayer` Colyseus) lista sin bloqueos abiertos**
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v13 — Fase 4.5 `v2.0.0` cerrada) | `tech-lead` | `ADR-0001`..`ADR-0007` aceptados; `GR-01..GR-12` (+11 fronteras incl. Fase 4.5 `v2.0.0`), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `AR-05`, `DB-01..DB-06` y `MP-01..MP-07` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`, `playwright.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia `dist/` de `@parabox/{shared,game-engine,level-editor,api}` y configuración Playwright de 5 proyectos |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado (`v2.0.0`)** | `tech-lead` | `CURRENT_LEVEL_SCHEMA_VERSION = 2`, `ENGINE_RULES_VERSION = '2.0.0'`, `ProceduralDifficultySchema`, `SpaceDefinition.themeColor?`, `immovable?` sin `openings`, `MoveCause` con `'swallowed'`, `RejectionReason` con `'BLOCKED_BY_IMMOVABLE'`; 5 suites / 23 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro `v2.0.0`) | **Completado e integrado en `develop`** | `game-engine-developer` | Módulos puros (`types: []`), aperturas perimetrales reales Opción A (`inspectSpaceOpenings`), Eat/Swallow, transferencia directa Caja→Caja y Exit-Swallow, `immovable`, `Player Goal` obligatorio, `PARABOX_*_V2` (excluyendo `themeColor` por `GR-12`); 4 suites internas / 67 pruebas (incl. `purity.test.ts`) en verde |
| `packages/level-editor` (`@parabox/level-editor`, editor puro `v2` + Generador Procedural) | **Completado e integrado en `develop`** | `game-engine-developer` | Puro (`types: []`), *upcaster* real `LEVEL_UPCASTERS[1]` (`v1 -> v2`), comandos `v2` (`immovable`, `themeColor`), `solveLevelBfs` y `generateProceduralLevel` determinista certificado con `verifyReplay` en 4 tiers (`intro`, `standard`, `advanced`, `paradox`); 5 suites internas / 28 pruebas en verde |
| `apps/api` (`@parabox/api`, Hono 5 + Node.js 22) | **Completado y verificado en Memoria y PG16 (`v2.0.0`)** | `backend-developer` | Catálogo `/api/v1` completo en `v2.0.0` con paridad bit a bit frente a `supabase/seed.sql`, `is_private` conectado y filtrado en `PostgresApiRepository` e `InMemoryApiRepository`, validación `MISSING_REQUIRED_PLAYER_GOAL` y `verifyReplay` v2.0.0; 4 suites internas / 19 pruebas en verde |
| `apps/web` (`@parabox/web`, React 19 + Vite 7 + Phaser 3.90.0) | **Completado e integrado en `develop` (`v2.0.0`)** | `frontend-developer` | Reflejo **Droste en vivo** (`depth <= 4`, `miniCell >= 1.5px`), huecos perimetrales reales (*Entry+Exit* vs. *Exit-Only*), contexto exterior + *Peek Out* (`Space`/botón), temas sincronizados, marcas Clones/Immovable/Player Goal, interpolación suave, sintetizador Web Audio + `Mute`, overlay Celebración + auto-avance (2.8s), **Mapa de Campaña Solitario** (5 mundos / 15 niveles verificados `v2.0.0`) + **Generador Procedural Infinito**, Editor `v2` y Hub Asíncrono/Social; 9 suites / 32 pruebas en verde |
| `tests/unit/` (QA independiente + *Golden Fixtures* `v2.0.0`) | **Completado y verificado** | `qa-engineer` | 14 suites (`game-engine` + `level-editor`) / 88 pruebas + **12 *Golden Fixtures* (`GF-01..GF-12`)**, 100% `EC-01..EC-43`, upcaster `v1 -> v2`, determinismo procedural 4 tiers, 8 vectores NIST/UTF-8, 16 `ReplayFailureReason`, 10k movs (`GE-02`), fuzzing `deepFreeze` y auditoría de pureza |
| `tests/integration/api/` (QA contrato, anti-cheat y dual PG16) | **Completado y verificado en Memoria y PG16 (`v2.0.0`)** | `qa-engineer` | 3 suites (`async-flow-anticheat`, `social-daily-leaderboards`, `security-ratelimit-compression`) cubriendo `v2.0.0` y exclusión de salas `isPrivate: true`: `11/11` por defecto (`InMemory`) y **`18/18` (1.20s)** contra contenedor real Docker `postgres:16-alpine` con las 3 migraciones y `seed.sql` |
| `tests/e2e/` (QA Playwright multi-navegador responsive) | **Completado y verificado (`v2.0.0`)** | `qa-engineer` | 5 suites (`campaign`, `play`, `editor`, `replay`, `hub`) en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`: **`70/70` en verde (1.4m)**, 0 errores de consola/pageerror y 0 overflow horizontal |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds `v2.0.0`) | **Completado y verificado en PG16 local** | `database-engineer` | **3 migraciones *forward-only*** (incl. `20261224000001_multiplayer_is_private.sql` con índice parcial y política RLS de salas públicas activas), `seed.sql` `v2.0.0` 100% idempotente y `rls_verification.sql` (Tests 1–6) en verde sobre Docker PG16 |
| `apps/multiplayer` (Colyseus) | **Preparado para Fase 5 (sin bloqueos)** | `multiplayer-engineer` | `MP-01..MP-07` confirmados (`graceSeconds = 30`, sin espectador en MVP, revancha en misma sala, nivel elegido por host / aleatorio verificado, partida nula en `competitive_moves` si nadie resuelve); columna `is_private` ya aplicada en PG16 y conectada en `apps/api` |

---

## 2. Fase Recién Completada: Fase 4.5 — Evolución Patrick's Parabox (`v2.0.0`), Campaña Procedural y Pulido Audiovisual

- **Fase 4.5.0 (`139b545`):** Aceptado [ADR-0007](./docs/ADR/0007-phase4-5-patricks-parabox-v2.md), actualizados `GAME_RULES.md` y `GAME_ENGINE_DESIGN.md` (§14), y congelados contratos `v2.0.0` en `@parabox/shared`.
- **Fase 4.5A (`29eaeff`):** `@parabox/game-engine` `v2.0.0` + `@parabox/level-editor` `v2` (*upcaster* `v1 -> v2`, `solveLevelBfs` y `generateProceduralLevel`) en `.worktrees/engine-v2`.
- **Fase 4.5B (`439e725`, `45826c4`, `ef45647`):** Desarrollo paralelo en 3 worktrees aislados y disjuntos (`.worktrees/api-v2`, `.worktrees/db-v2`, `.worktrees/web-v2`), revisados por `/code-review` e integrados secuencialmente en `develop`.
- **Fase 4.5C (`528267c`):** Regresión completa QA:
  - **Vitest monorepo:** **`44` archivos / `252` pruebas en verde** (`35` raíz / `220` pruebas + `9` `@parabox/web` / `32` pruebas).
  - **PostgreSQL 16 real (Docker efímero `postgres:16-alpine`):** 3 migraciones + doble `seed.sql` idempotente + `rls_verification.sql` (Tests 1–6 PASS) + **`18/18` pruebas de integración API (1.20s)** en verde.
  - **Playwright E2E multi-navegador:** **`70/70` en verde (1.4m)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`, incluyendo `campaign.spec.ts` (mapa 5 mundos/15 niveles, celebración + auto-avance, cancelación `Stay` y generador procedural en `<canvas>` Phaser 3 real).

---

## 3. Decisiones Pendientes por Fase

1. **Antes de Fase 5 (`apps/multiplayer` — Colyseus):** **Todas cerradas** (`MP-04 = 30s`, `MP-05 = Post-MVP`, `MP-06 = revancha en misma sala`, `MP-07 = elegido por host o aleatorio del pool verificado`, `GR-11 competitive_moves = partida nula si nadie resuelve`; `multiplayer_matches.is_private` ya migrada y conectada en Fase 4.5B).
2. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting/despliegue), cajas *Infinity/Epsilon*, mecánica *Swap* y modo espectador (`MP-05`).

---

## 4. Próximos pasos recomendados

1. Validación local interactiva por el usuario de la nueva versión **Patrick's Parabox `v2.0.0`** (Mapa de Campaña 5 Mundos, Generador Procedural, reflejo Droste, aperturas `5×5`, Eat/Swallow, Web Audio y Editor `v2`).
2. Al recibir autorización, iniciar **Fase 5 (`apps/multiplayer` Colyseus)**: Fase 5.0 (`ADR-0008` + contratos `rematch`/`select_level` y `allowProgressTiebreak: false` por defecto), Fase 5A salas autoritativas Colyseus (`apps/multiplayer`), Fase 5B lobby + salas en vivo con mini-tableros `MP-02` en `apps/web`, Fase 5C QA multi-cliente y E2E.
