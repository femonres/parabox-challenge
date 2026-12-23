# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** **Fase 3 — Completada y Verificada** (`@parabox/level-editor` + `@parabox/web` React 19 / Vite 7 / Phaser 3.90.0 + suite E2E Playwright `45/45` multi-navegador); **Fase 4 (`apps/api`) preparada**
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v10 — Fase 3 cerrada) | `tech-lead` | `ADR-0001`..`ADR-0005` aceptados; `GR-01..GR-12` (+7 fronteras), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `AR-05`, `DB-01..DB-06`, `MP-01..03` y timeout `MP-04` cerrados |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `tsconfig.tests.json`, `vitest.config.ts`, `playwright.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), alias hacia `dist/` de `@parabox/{shared,game-engine,level-editor}` y configuración Playwright de 5 proyectos |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado** | `tech-lead` | 135 símbolos exportados, 0 deps internas, 5 suites / 21 pruebas en verde |
| `packages/game-engine` (`@parabox/game-engine`, motor puro) | **Completado e integrado en `develop`** | `game-engine-developer` | 17 módulos puros (`types: []`), 0 deps prohibidas, `typecheck` + `build` + 3 suites internas / 55 pruebas en verde |
| `packages/level-editor` (`@parabox/level-editor`, editor puro `AR-05`) | **Completado e integrado en `develop`** | `game-engine-developer` | 8 módulos puros (`types: []`), 15 comandos inmutables con `undo`/`redo`, serialización canónica + *upcasters* `migrateLevel` (`<= 256 KB`), 3 plantillas verificadas, validador `GR-09` en 3 categorías con anti-cheat; 4 suites / 22 pruebas en verde |
| `apps/web` (`@parabox/web`, React 19 + Vite 7 + Phaser 3.90.0) | **Completado e integrado en `develop`** | `frontend-developer` | Separación estricta React vs. Phaser 3 (cero estado autoritativo/reglas en `src/phaser/**`, fallback seguro WebGL → Canvas → jsdom), Play View (5 puzzles recursivos + `PV-01` + `GR-08`), Editor View interactivo con Playtest → verificación competitiva y Replay View paso a paso con `verifyReplay`; 5 suites / 15 pruebas en verde |
| `tests/unit/game-engine/` (QA independiente + *Golden Fixtures*) | **Completado y verificado** | `qa-engineer` | 12 suites / 61 pruebas + 10 *Golden Fixtures* (`GF-01..GF-10`), 100% `EC-01..EC-36`, 8 vectores NIST/UTF-8, 16 `ReplayFailureReason`, 10k movs (`GE-02`), `100 × 200` `deepFreeze` fuzzing y auditoría estática de pureza |
| `tests/e2e/` (QA Playwright multi-navegador responsive) | **Completado y verificado** | `qa-engineer` | 3 suites (`play.spec.ts`, `editor.spec.ts`, `replay.spec.ts`) + `helpers.ts` con guarda automática de `console.error`/`pageerror`, `<canvas>` Phaser 3 real y cero overflow horizontal: **`45/45` en verde** (`chromium`, `firefox`, `webkit`, `mobile-chrome`, `mobile-safari`) |
| `supabase/` (esquema PostgreSQL 16 + RLS + Vista Materializada + Seeds) | **Completado y verificado en PG16 local** | `database-engineer` | 2 migraciones *forward-only* (11 tablas, 28 políticas RLS, `mv_global_leaderboard` bloqueado a API `0016`, funciones `DB-01..DB-06`), `seed.sql` idempotente y `rls_verification.sql` 100% en verde sobre `postgres:16-alpine` |
| `apps/api` (API HTTP Hono + verificación autoritativa) | **Preparado para Fase 4** | `backend-developer` | Contratos (`API-01..05`), `@parabox/shared`, `@parabox/game-engine`, `@parabox/level-editor` y esquema `supabase/` listos para iniciar Fase 4 |
| `apps/multiplayer` (Colyseus) | Preparado para Fase 5 | `multiplayer-engineer` | Pendiente cerrar `MP-04` (`graceSeconds`), `MP-05..MP-07` antes de Fase 5 |

---

## 2. Fase Recién Completada: Fase 3 — Editor de Niveles, Cliente Web y E2E Multi-Navegador

- **Fase 3A (`@parabox/level-editor`):** Implementación pura inmutable (`AR-05`, Opción A), integrada en `develop` (`c55d404`, `840ed6c`), **4 archivos / 22 pruebas Vitest en verde** (elevando la suite raíz Vitest a **24 archivos / 159 pruebas en verde**).
- **Fase 3B (`@parabox/web`):** Cliente React 19 + Vite 7 + adaptador Phaser `3.90.0` integrado en `develop` (`f39522a`), `tsc --noEmit`, `vite build` y **5 archivos / 15 pruebas Vitest jsdom en verde** (**29 archivos / 174 pruebas Vitest totales** en el monorepo).
- **Fase 3C (`tests/e2e/`):** Suite Playwright multi-navegador responsive verificada sobre `vite preview` real (`http://127.0.0.1:4173`): **`45/45` pruebas en verde (40.7s)** en `chromium`, `firefox`, `webkit`, `mobile-chrome` (Pixel 5) y `mobile-safari` (iPhone 13), con 0 fallos, 0 skips, 0 errores de consola y 0 overflow horizontal.

---

## 3. Decisiones Pendientes por Fase

1. **Antes de Fase 4 (`apps/api`):** Ningún bloqueo técnico abierto (`API-01..05` y `DB-01..06` cerrados); listo para arrancar al recibir autorización.
2. **Antes de Fase 5 (`apps/multiplayer`):** Cerrar `MP-04` (`graceSeconds` de reconexión), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md) y confirmar si `progressBps` mide progreso actual o pico histórico.
3. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. Autorizar el inicio de la **Fase 4 (`apps/api` — API HTTP con Hono + integración Supabase + verificación autoritativa de replays/soluciones, perfiles, niveles, amigos, retos diarios/privados y rankings)** y su conexión progresiva en `apps/web`.
2. Cuando se avance hacia la **Fase 5**, cerrar las 4 definiciones restantes de `docs/MULTIPLAYER_DESIGN.md` (`MP-04 graceSeconds`, `MP-05..MP-07`, `progressBps`).
