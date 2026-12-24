# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** **Fase 4 — Completada y Verificada** (`@parabox/api` Hono 5 + Hub Asíncrono/Social en `@parabox/web` + integración dual `InMemory`/`PostgreSQL 16` + `55/55` E2E Playwright); **Fase 5 (`apps/multiplayer` Colyseus) lista sin bloqueos abiertos** (en espera de pruebas locales del usuario y autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v12 — Decisiones Fase 5 cerradas) | `tech-lead` | `ADR-0001`..`ADR-0006` aceptados; `GR-01..GR-12` (+7 fronteras), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `AR-05`, `DB-01..DB-06` y `MP-01..MP-07` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`, `playwright.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia `dist/` de `@parabox/{shared,game-engine,level-editor,api}` y configuración Playwright de 5 proyectos |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado** | `tech-lead` | Contratos de motor, replay, multijugador y DTOs HTTP completos de Fase 4; 5 suites / 22 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro) | **Completado e integrado en `develop`** | `game-engine-developer` | 17 módulos puros (`types: []`), 0 deps prohibidas, `typecheck` + `build` + 3 suites internas / 55 pruebas en verde |
| `packages/level-editor` (`@parabox/level-editor`, editor puro `AR-05`) | **Completado e integrado en `develop`** | `game-engine-developer` | 8 módulos puros (`types: []`), 15 comandos inmutables con `undo`/`redo`, serialización canónica + *upcasters* `migrateLevel`, validador `GR-09` en 3 categorías; 4 suites / 22 pruebas en verde |
| `apps/api` (`@parabox/api`, Hono 5 + Node.js 22) | **Completado y verificado en Memoria y PG16** | `backend-developer` | Catálogo `/api/v1` completo (perfiles, niveles CRUD + soft-delete `DB-03` + publish `GR-09`, tentativas/soluciones con `verifyReplay`, `gzip`/`zstd` acotado contra *zip bombs* `AR-03`/`DB-01`, `upsert_best_solution` `DB-02`, `mv_global_leaderboard` `DB-04`, retos diarios `DB-05`, amigos, retos privados, salas HTTP, JWT `jose`, rate limiting `API-03`, cursores `API-02`); 4 suites internas / 18 pruebas en verde |
| `apps/web` (`@parabox/web`, React 19 + Vite 7 + Phaser 3.90.0) | **Completado e integrado en `develop`** | `frontend-developer` | Separación estricta React vs. Phaser 3 (cero reglas/red en `src/phaser/**`), Play View (local + Ranked con `POST /attempts`/`POST /solutions`), Editor View (+ Publish a API), Replay View y Hub Asíncrono/Social (`nav-hub`) con `ParaboxApiClient` validado con Zod; 7 suites / 25 pruebas en verde |
| `tests/unit/game-engine/` (QA independiente + *Golden Fixtures*) | **Completado y verificado** | `qa-engineer` | 12 suites / 61 pruebas + 10 *Golden Fixtures* (`GF-01..GF-10`), 100% `EC-01..EC-36`, 8 vectores NIST/UTF-8, 16 `ReplayFailureReason`, 10k movs (`GE-02`), `100 × 200` `deepFreeze` fuzzing y auditoría de pureza |
| `tests/integration/api/` (QA contrato, anti-cheat y dual PG16) | **Completado y verificado en Memoria y PG16** | `qa-engineer` | 3 suites (`async-flow-anticheat`, `social-daily-leaderboards`, `security-ratelimit-compression`): `11/11` por defecto (`InMemory`) y **`18/18` (1.18s)** en ejecución dual contra contenedor real Docker `postgres:16-alpine` con migraciones y `seed.sql` |
| `tests/e2e/` (QA Playwright multi-navegador responsive) | **Completado y verificado** | `qa-engineer` | 4 suites (`play`, `editor`, `replay`, `hub`) en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`: **`55/55` en verde (56.5s)**, 0 errores de consola/pageerror y 0 overflow horizontal |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds) | **Completado y verificado en PG16 local** | `database-engineer` | 2 migraciones *forward-only* (11 tablas, 28 políticas RLS, `mv_global_leaderboard` bloqueado a API `0016`, funciones `DB-01..DB-06`), `seed.sql` idempotente y `rls_verification.sql` 100% en verde |
| `apps/multiplayer` (Colyseus) | **Preparado para Fase 5 (sin bloqueos)** | `multiplayer-engineer` | `MP-01..MP-07` confirmados (`graceSeconds = 30`, sin espectador en MVP, revancha en misma sala, nivel elegido por host / aleatorio verificado, partida nula en `competitive_moves` si nadie resuelve, y migración `is_private` en Fase 5.0) |

---

## 2. Fase Recién Completada: Fase 4 — API HTTP Asíncrona, Verificación Autoritativa e Integración Social

- **Fase 4.0 (`6c12d79`):** Contratos HTTP aditivos congelados en `@parabox/shared` y aceptado [ADR-0006](./docs/ADR/0006-phase4-async-api-and-verification.md).
- **Fase 4A (`ebebcbe`) y Fase 4B (`23ff386`, `cbeec28`):** Desarrollo paralelo en worktrees aislados (`.worktrees/api-server` y `.worktrees/web-api-integration`) con cero archivos compartidos, revisados por `/code-review` e integrados secuencialmente en `develop`.
- **Fase 4C (Integración dual + E2E):**
  - **Vitest monorepo (por defecto):** **38 archivos / 214 pruebas en verde** (`31` raíz / `189` pruebas + `7` `@parabox/web` / `25` pruebas).
  - **Integración real PostgreSQL 16 (`TEST_DATABASE_URL` sobre contenedor efímero `postgres:16-alpine`):** **`18/18` en verde (1.18s)** validando `PostgresApiRepository` contra migraciones reales, `seed.sql`, `upsert_best_solution`, `refresh_global_leaderboard`, `select_daily_challenge_from_pool`, `BYTEA` `gzip`/`zstd` y soft-delete `DB-03`.
  - **Playwright E2E multi-navegador:** **`55/55` en verde (56.5s)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari`, incluyendo `hub.spec.ts` (navegador real conectado a `createApiApp` real de Hono con JWT, Watch Replay `BYTEA` gzip, amigos, reto privado y envío autoritativo de solución ranked).

---

## 3. Decisiones Pendientes por Fase

1. **Antes de Fase 5 (`apps/multiplayer` — Colyseus):** **Todas cerradas** (`MP-04 = 30s`, `MP-05 = Post-MVP`, `MP-06 = revancha en misma sala`, `MP-07 = elegido por host o aleatorio del pool verificado`, `GR-11 competitive_moves = partida nula si nadie resuelve`, migración `multiplayer_matches.is_private` aprobada para Fase 5.0).
2. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. Validación local interactiva por el usuario de la aplicación actual (`apps/web` + `apps/api` en memoria o con PostgreSQL 16 local).
2. Al recibir autorización, iniciar **Fase 5** (Fase 5.0 migración `is_private` + ajuste `allowProgressTiebreak: false` en contratos + `ADR-0007`, Fase 5A `apps/multiplayer` Colyseus, Fase 5B salas y mini-tableros en vivo `MP-02` en `apps/web`, Fase 5C QA multi-cliente y E2E).
