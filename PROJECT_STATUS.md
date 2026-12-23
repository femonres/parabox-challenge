# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** **Fase 1 — Completada y Verificada** (`pnpm` monorepo + `@parabox/shared` Zod v4); **Fase 2 preparada** (pendiente de autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v6 — Fase 1 cerrada) | `tech-lead` | `ADR-0001`, `ADR-0002` y `ADR-0003` aceptados; cerrados `GR-01..GR-12` (+7 fronteras), `GE-01..GE-06`, `PV-01..03`, `API-01..05`, `AR-01..03`, `DB-01`, `MP-01..03` y timeout dinámico `MP-04` |
| Raíz del monorepo (`pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `vitest.config.ts`) | **Completado y verificado** | `tech-lead` | `pnpm -r` nativo (`AR-02`), `allowBuilds: { esbuild: true }`, TypeScript estricto ESM y Vitest 3.2.7 |
| `packages/shared` (`@parabox/shared`, contratos Zod v4) | **Completado y congelado** | `tech-lead` | 135 símbolos exportados, 0 dependencias internas, `typecheck`, `build` (`dist/`) y 5 suites / 21 pruebas de contrato pasando |
| `packages/game-engine` (motor recursivo) | **Listo para Fase 2** | `game-engine-developer` | Especificación formal cerrada (`GE-01..GE-05`, `EC-01..EC-36`, notas `§11a`-`§11b`); **100% desbloqueado** (pendiente autorización de Fase 2) |
| `packages/level-editor` (lógica/esquemas editor) | No iniciado | `tech-lead` (gobernanza) | Límites y 7 validaciones definidos (`GR-09` + lados impares `GR-03`); asignación formal pendiente (`AR-05`) antes de Fase 3 |
| `supabase/` (esquema PostgreSQL + RLS) | Preparado para Fase 2 (requiere `DB-02..DB-06`) | `database-engineer` | `DB-01` cerrado (`BYTEA` comprimido `gzip`/`zstd`, 512 KB / 2 MB); pendiente cerrar `DB-02..DB-06` antes de generar migraciones |
| `apps/api` (API HTTP Hono + verificación) | No iniciado | `backend-developer` | Contratos congelados en `@parabox/shared` (`API-01..05`); bloqueado hasta completar `packages/game-engine` y `supabase/` (Fase 4) |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | Contratos WS y `MiniBoardView` congelados en `@parabox/shared`; bloqueado por `packages/game-engine` y `MP-04` (`graceSeconds`), `MP-05..MP-07` (Fase 5) |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | Contratos congelados en `@parabox/shared`; bloqueado por `packages/game-engine` (Fase 3) |
| `tests/` (`unit/`, `integration/`, `e2e/`) | Estrategia M1-C completada | `qa-engineer` | Plan formal Vitest y catálogo `GF-01..GF-10` aprobado en [tests/unit/README.md](./tests/unit/README.md); listo para acompañar Fase 2 |

---

## 2. Fase Recién Completada: Fase 1 — Monorepo y Contratos Compartidos

- **Entregables verificados:**
  - Configuración raíz del monorepo: [pnpm-workspace.yaml](./pnpm-workspace.yaml), [package.json](./package.json), [tsconfig.base.json](./tsconfig.base.json), [vitest.config.ts](./vitest.config.ts), `pnpm-lock.yaml`.
  - Contratos congelados en `@parabox/shared` (`packages/shared/src/`): `constants.ts`, `primitives.ts`, `level.ts`, `engine.ts`, `replay.ts`, `multiplayer.ts`, `api.ts`, `index.ts` + 5 suites de contrato (`21/21` pruebas en verde).
  - Decisión arquitectónica registrada en [docs/ADR/0003-phase1-monorepo-and-shared-contracts.md](./docs/ADR/0003-phase1-monorepo-and-shared-contracts.md).

---

## 3. Estado de Decisiones (Resueltas vs. Pendientes por Fase)

### Resueltas
- **Reglas del juego (`GR-01` a `GR-12` + 7 detalles de frontera):** [docs/GAME_RULES.md](./docs/GAME_RULES.md).
- **Motor (`GE-01` a `GE-06` — 100% cerradas para MVP):** [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
- **Producto (`PV-01`, `PV-02`, `PV-03` — 100%):** [docs/PRODUCT_VISION.md](./docs/PRODUCT_VISION.md).
- **Contratos API (`API-01` a `API-05` — 100%):** [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md).
- **Arquitectura base (`AR-01` Hono, `AR-02` `pnpm -r`, `AR-03` / `DB-01` `BYTEA` `gzip`/`zstd`):** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) y [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
- **Multijugador (`MP-01`, `MP-02`, `MP-03` y timeout dinámico de `MP-04`):** [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).

### Pendientes para fases posteriores
1. **Para el tramo `supabase/` de Fase 2 (NO bloquea implementar `packages/game-engine`):** `DB-02`, `DB-03`, `DB-04`, `DB-05`, `DB-06` en [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
2. **Antes de Fase 3 (`packages/level-editor`):** `AR-05` (asignación de propiedad) en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
3. **Antes de Fase 5 (`apps/multiplayer`):** `MP-04` (período de gracia de reconexión `graceSeconds`), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md) y confirmar si `progressBps` mide progreso actual o pico histórico.
4. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados (Fase 2)

1. **Opción A (arranque inmediato de motor):** Autorizar el inicio del tramo de **`packages/game-engine`** (en worktree aislado con `game-engine-developer` + `qa-engineer` implementando `EC-01..EC-36` y `GF-01..GF-10` — **cero bloqueos pendientes**).
2. **Opción B (paralelismo completo en Fase 2):** Cerrar `DB-02..DB-06` y lanzar en worktrees paralelos sin solapamiento **`game-engine-developer`** (`packages/game-engine/**`) y **`database-engineer`** (`supabase/**`).
