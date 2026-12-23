# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** **Fase 2 — Completada y Verificada** (`@parabox/game-engine` + `tests/unit/game-engine/` + `supabase/`); **Fase 3 preparada** (pendiente de `AR-05` y autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v9 — Fase 2 cerrada) | `tech-lead` | `ADR-0001`..`ADR-0004` aceptados; `GR-01..GR-12` (+7 fronteras), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `DB-01..DB-06`, `MP-01..03` y timeout `MP-04` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia builds `dist/` de `@parabox/shared` y `@parabox/game-engine` |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado** | `tech-lead` | 135 símbolos exportados, 0 deps internas, 5 suites / 21 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro) | **Completado e integrado en `develop`** | `game-engine-developer` | 17 módulos puros (`types: []`), 0 deps prohibidas, `typecheck` + `build` + 3 suites internas / 55 pruebas en verde |
| `tests/unit/game-engine/` (QA independiente + *Golden Fixtures*) | **Completado y verificado** | `qa-engineer` | 12 suites / 61 pruebas + 10 *Golden Fixtures* (`GF-01..GF-10`), 100% `EC-01..EC-36`, 8 vectores NIST/UTF-8, 16 `ReplayFailureReason`, 10k movs (`GE-02`), `100 × 200` `deepFreeze` fuzzing y auditoría estática de pureza |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds) | **Completado y verificado en PG16 local** | `database-engineer` | 2 migraciones *forward-only* (11 tablas, 28 políticas RLS con `(SELECT auth.uid())`, `mv_global_leaderboard` con `REFRESH CONCURRENTLY` y bloqueo API `0016`, `upsert_best_solution`, `select_daily_challenge_from_pool`, `purge_expired_aborted_matches` 30d), `seed.sql` idempotente (niveles/replays verificados con el motor) y `rls_verification.sql` 100% en verde sobre `postgres:16-alpine` |
| `packages/level-editor` (lógica/esquemas editor) | **Preparado para Fase 3** | `tech-lead` (gobernanza hasta `AR-05`) | Pendiente asignar propiedad formal (`AR-05`: `frontend-developer` vs. `game-engine-developer`) antes de iniciar Fase 3 |
| `apps/web` (React + Vite + Phaser 3) | **Preparado para Fase 3** | `frontend-developer` | `@parabox/shared` y `@parabox/game-engine` listos; arranca al autorizar Fase 3 |
| `apps/api` (API HTTP Hono + verificación) | Preparado para Fase 4 | `backend-developer` | Contratos (`API-01..05`), `@parabox/game-engine` y esquema `supabase/` listos para Fase 4 |
| `apps/multiplayer` (Colyseus) | Preparado para Fase 5 | `multiplayer-engineer` | Pendiente cerrar `MP-04` (`graceSeconds`), `MP-05..MP-07` antes de Fase 5 |

---

## 2. Fase Recién Completada: Fase 2 — Motor Determinista y Capa de Base de Datos

- **Motor y QA:** `20` archivos de prueba Vitest, **`137/137` pruebas pasando** (`packages/shared` + `packages/game-engine` + `tests/unit/game-engine/`), 0 fallos, 0 skips.
- **PostgreSQL 16 / Supabase (`supabase/`):**
  - Verificación real sobre contenedor Docker `postgres:16-alpine` efímero (sin mutaciones remotas): migraciones `20261223000001` y `20261223000002` aplicadas desde cero, `seed.sql` ejecutado 2 veces confirmando idempotencia (`INSERT 0 0` / `UPDATE 0`), y los 5 bloques de `supabase/tests/rls_verification.sql` pasando al 100% (RLS en 11 tablas, `mv_global_leaderboard` bloqueado a `anon`/`authenticated`, aislamiento `Alice`/`Bob`/`Carol`, bloqueos de escritura autoritativa y pruebas funcionales `DB-01..DB-06`).

---

## 3. Decisiones Pendientes por Fase

1. **Antes de Fase 3 (`packages/level-editor` + `apps/web`):** **`AR-05`** — asignar formalmente propiedad de `packages/level-editor` (`frontend-developer` vs. `game-engine-developer`, ver [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)).
2. **Antes de Fase 5 (`apps/multiplayer`):** `MP-04` (`graceSeconds` de reconexión), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md) y confirmar si `progressBps` mide progreso actual o pico histórico.
3. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. Revisar y confirmar **`AR-05`** (asignación formal de `packages/level-editor`).
2. Autorizar el inicio de la **Fase 3** (cliente web `apps/web` con React + Vite + adaptador Phaser 3, editor de niveles `packages/level-editor`, reproductor de replays y suite E2E Playwright multi-navegador responsive).
