# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** Hito M1 — **Completado y Aprobado** (`M1-A`, `M1-B` y `M1-C`); **Fase 1 preparada** (pendiente de autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Completado (v5 — Hito M1 cerrado) | `tech-lead` | Cerrados `GR-01..GR-12` + 7 detalles de frontera (incluidas notas `§11a`-`§11b`), `PV-01..03`, `API-01..05`, `AR-01`, `MP-01..03`, timeout dinámico `MP-04` y `ADR-0002` |
| `packages/shared` (contratos Zod) | Preparado para Fase 1 | `tech-lead` | Listado de tipos propuesto en `M1-B`; pendiente de autorización de Fase 1 y visto bueno de `GE-01..GE-04`, `AR-02`, `AR-03`/`DB-01` |
| `packages/game-engine` (motor recursivo) | Especificado (`M1-B` completado; sin código aún) | `game-engine-developer` | Especificación formal cerrada en [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md) (`EC-01..EC-36`, notas `§11a`-`§11b` confirmadas); implementación en Fase 2 |
| `packages/level-editor` (lógica/esquemas editor) | No iniciado | `tech-lead` (gobernanza) | Límites y 7 validaciones definidos (`GR-09` + lados impares `GR-03`); asignación formal pendiente (`AR-05`) antes de Fase 3 |
| `supabase/` (esquema PostgreSQL + RLS) | No iniciado | `database-engineer` | Borrador actualizado (`level_attempts`, `default_time_limit_ms`, índice cursor `GR-10`/`API-02`, salas 8 jugadores); bloqueado por Fase 1 y `DB-01..DB-06` |
| `apps/api` (API HTTP Hono + verificación) | No iniciado | `backend-developer` | `API-01..API-05` cerrados (Hono, cursor, rate limiting, `ReplayPayload`, versionado); bloqueado por Fase 1 y `packages/shared` |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | `MP-01..MP-03` cerrados (8 jugadores, mini-tableros en vivo, Modalidades A/B) y timeout dinámico (`MP-04`); bloqueado por `packages/game-engine` y `MP-04` (`graceSeconds`), `MP-05..MP-07` |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | `PV-01` (controles táctiles mínimos) y `MP-02` (mini-tableros en vivo) cerrados; bloqueado por `packages/game-engine` y `packages/shared` |
| `tests/` (`unit/`, `integration/`, `e2e/`) | Estrategia M1-C completada | `qa-engineer` | Plan formal Vitest y catálogo `GF-01..GF-10` completado y aprobado en [tests/unit/README.md](./tests/unit/README.md) (100% `EC-01..EC-36`, 8 vectores SHA-256 NIST, 16 `ReplayFailureReason`) |

---

## 2. Hito Recién Cerrado: M1 — Research & Specification of Recursive Puzzle Engine (**Completado**)

- **Documento del hito:** [docs/milestones/M1-recursive-engine-research.md](./docs/milestones/M1-recursive-engine-research.md)
- **Participantes:** `tech-lead`, `game-engine-developer`, `qa-engineer`.
- **Resultados verificados (cero código ejecutable ni instalación de dependencias):**
  - `M1-A` (`tech-lead`): **Completado** — `GR-01..GR-12`, los 7 detalles de frontera (incluyendo simetría de empuje en salida `§11a` y `initialContainmentStack?` + `AMBIGUOUS_EXIT_STACK` `§11b`) y decisiones transversales en `docs/**` y `ADR-0002`.
  - `M1-B` (`game-engine-developer`): **Completado y aprobado** — especificación formal completa en [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md) (`EC-01..EC-36`, `MiniBoardView`, `verifyReplay` con `expectedModeConfig` y propuestas `GE-01..GE-04`).
  - `M1-C` (`qa-engineer`): **Completado y aprobado** — estrategia formal Vitest, 12 suites planificadas, catálogo `GF-01..GF-10` (incluyendo `GF-08`/`GF-09` de `>= 50` movimientos con 2 checkpoints), 8 vectores SHA-256 NIST/UTF-8, 16 códigos negativos de `verifyReplay`, *fuzzing* determinista y auditoría de pureza en [tests/unit/README.md](./tests/unit/README.md).

---

## 3. Estado de Decisiones (Resueltas vs. Pendientes por Fase)

### Resueltas
- **Reglas del juego (`GR-01` a `GR-12` + los 7 detalles de frontera, incluidas notas `§11a` y `§11b`):** [docs/GAME_RULES.md](./docs/GAME_RULES.md) y [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
- **Producto (`PV-01`, `PV-02`, `PV-03` — 100%):** [docs/PRODUCT_VISION.md](./docs/PRODUCT_VISION.md).
- **Contratos API (`API-01` a `API-05` — 100%) y `AR-01` (`Hono`):** [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md) y [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
- **Motor (`GE-02` política funcional, `GE-05` versionado, `GE-06` fuera de MVP):** [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
- **Multijugador (`MP-01`, `MP-02`, `MP-03` y timeout dinámico de `MP-04`):** [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).

### Decisiones recomendadas para cerrar antes de autorizar Fase 1 (Monorepo + `packages/shared`)
1. **Aprobación final de propuestas de `M1-B` (`GE-01..GE-04`):**
   - `GE-01`: SHA-256 síncrono en TS puro (FIPS 180-4) con `staticDigest` precomputado.
   - `GE-02` (compactación): pila enlazada persistente `O(1)` de `UndoDelta` (recomputando hash en `undo`/`reset`), *zero-copy* estático y ventana acotada en competitivo.
   - `GE-03`: unión discriminada `EngineEvent[]` + `MiniBoardView` / `MiniBoardPatch`.
   - `GE-04`: `maxResolutionStepsPerMove = 1024` configurable.
2. **`AR-02`:** Orquestador de tareas del monorepo (`pnpm -r` nativo vs. Turborepo).
3. **`AR-03` / `DB-01`:** Límite de tamaño y formato de almacenamiento/transporte de `replay_payload` (`JSONB` directo vs. `BYTEA` comprimido, tomando la referencia cuantitativa de [docs/GAME_ENGINE_DESIGN.md §7.3](./docs/GAME_ENGINE_DESIGN.md#73-estructura-exacta-de-replaypayload-gr-12-alineada-con-api_contractsmd)).

### Pendientes para fases posteriores (NO bloquean Fase 1)
- **Antes de Fase 2 (`supabase/`):** `DB-02`, `DB-03`, `DB-04`, `DB-05`, `DB-06` en [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
- **Antes de Fase 3 (`packages/level-editor`):** `AR-05` (asignación de propiedad) en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
- **Antes de Fase 5 (`apps/multiplayer`):** `MP-04` (período de gracia de reconexión `graceSeconds`), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md) y confirmar si `progressBps` mide progreso actual o pico histórico.
- **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. Confirmar las propuestas **`GE-01..GE-04`**, **`AR-02`** y **`AR-03`/`DB-01`**.
2. Autorizar el inicio de la **Fase 1** (`tech-lead`: scaffolding del monorepo `pnpm`, `tsconfig.base.json`, configuración de `vitest` y congelación de contratos Zod en `packages/shared`).
