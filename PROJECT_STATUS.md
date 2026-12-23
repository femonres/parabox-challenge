# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** Hito M1 — Research & Specification (`M1-A` completado; `M1-B` desbloqueado y listo para autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Actualizado (v3 — sin bloqueos para `M1-B`) | `tech-lead` | Cerrados `GR-01..GR-12` + 5 fronteras, `PV-01..PV-03`, `API-01..API-05`, `AR-01`, `GE-02` (política), `GE-05`, `MP-01..MP-03` y timeout dinámico de `MP-04` |
| `packages/shared` (contratos Zod) | No iniciado | `tech-lead` | Bloqueado hasta completar `M1-B`/`M1-C`, cerrar `AR-02` y `AR-03`/`DB-01`, y autorizar Fase 1 |
| `packages/game-engine` (motor recursivo) | No iniciado | `game-engine-developer` | **Desbloqueado para `M1-B`** (especificación técnica en `docs/GAME_ENGINE_DESIGN.md` sin código ejecutable) |
| `packages/level-editor` (lógica/esquemas editor) | No iniciado | `tech-lead` (gobernanza) | Límites y 7 validaciones definidos (`GR-09` + lados impares `GR-03`); asignación formal pendiente (`AR-05`) antes de Fase 3 |
| `supabase/` (esquema PostgreSQL + RLS) | No iniciado | `database-engineer` | Borrador actualizado (`level_attempts`, `default_time_limit_ms`, índice cursor `GR-10`/`API-02`, salas 8 jugadores); bloqueado por Fase 1 y `DB-01..DB-06` |
| `apps/api` (API HTTP Hono + verificación) | No iniciado | `backend-developer` | `API-01..API-05` cerrados (Hono, cursor, rate limiting, `ReplayPayload`, versionado); bloqueado por Fase 1 y `packages/shared` |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | `MP-01..MP-03` cerrados (8 jugadores, mini-tableros en vivo, Modalidades A/B) y timeout dinámico (`MP-04`); bloqueado por `packages/game-engine` y `MP-04` (`graceSeconds`), `MP-05..MP-07` |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | `PV-01` (controles táctiles mínimos) y `MP-02` (mini-tableros en vivo) cerrados; bloqueado por `packages/game-engine` y `packages/shared` |
| `tests/` (`unit/`, `integration/`, `e2e/`) | Estructura lista | `qa-engineer` | Listo para `M1-C` (`tests/unit/README.md`) inmediatamente tras `M1-B` |

---

## 2. Hito activo: M1 — Research & Specification of Recursive Puzzle Engine

- **Documento del hito:** [docs/milestones/M1-recursive-engine-research.md](./docs/milestones/M1-recursive-engine-research.md)
- **Participantes:** `tech-lead`, `game-engine-developer`, `qa-engineer`.
- **Progreso:**
  - `M1-A` (`tech-lead`): **Completado** (`GR-01..GR-12`, 5 detalles de frontera y decisiones transversales propagadas a toda la documentación y `ADR-0002`).
  - `M1-B` (`game-engine-developer`): **Listo — sin bloqueos pendientes (esperando autorización)** — especificar modelo inmutable, transiciones, paradojas, proyección `MiniBoardView` y propuestas técnicas `GE-01..GE-04` en `docs/GAME_ENGINE_DESIGN.md`.
  - `M1-C` (`qa-engineer`): **Pendiente de `M1-B` y autorización** — diseñar estrategia de pruebas Vitest y *golden fixtures* en `tests/unit/README.md`.

---

## 3. Estado de Decisiones (Resueltas vs. Pendientes por Fase)

### Resueltas
- **Reglas del juego (`GR-01` a `GR-12` + 5 detalles de frontera):** [docs/GAME_RULES.md](./docs/GAME_RULES.md).
- **Producto (`PV-01`, `PV-02`, `PV-03` — 100%):** [docs/PRODUCT_VISION.md](./docs/PRODUCT_VISION.md).
- **Contratos API (`API-01` a `API-05` — 100%) y `AR-01` (`Hono`):** [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md) y [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
- **Motor (`GE-02` política funcional, `GE-05` versionado, `GE-06` fuera de MVP):** [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
- **Multijugador (`MP-01`, `MP-02`, `MP-03` y timeout dinámico de `MP-04`):** [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).

### Entregables propios de `M1-B` (NO bloquean iniciar `M1-B`)
- `GE-01` (algoritmo de hash lógico síncrono/portable), `GE-02` (compactación en memoria para modo normal), `GE-03` (esquema `EngineEvent[]` + `MiniBoardView`), `GE-04` (`maxResolutionStepsPerMove`) y las 2 notas de formalización menor de [docs/GAME_RULES.md](./docs/GAME_RULES.md#4-detalles-de-frontera-confirmados-cierre-previo-a-m1-b).

### Pendientes para fases posteriores (NO bloquean `M1-B`)
1. **Antes de Fase 1 (Monorepo + `packages/shared`):** `AR-02` (`pnpm -r` vs. Turborepo) y `AR-03` / `DB-01` (límite de tamaño y almacenamiento `JSONB` vs. `BYTEA` comprimido de `replay_payload`).
2. **Antes de Fase 2 (`supabase/`):** `DB-02`, `DB-03`, `DB-04`, `DB-05`, `DB-06` en [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
3. **Antes de Fase 3 (`packages/level-editor`):** `AR-05` (asignación de propiedad) en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
4. **Antes de Fase 5 (`apps/multiplayer`):** `MP-04` (período de gracia de reconexión `graceSeconds`), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).
5. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. **Autorizar la ejecución inmediata de `M1-B` (`game-engine-developer`)** y, al completarse, **`M1-C` (`qa-engineer`)** (sin escribir código ejecutable todavía).
2. En paralelo o al revisar `M1-B`/`M1-C`, cerrar `AR-02` y `AR-03`/`DB-01` para dejar despejada la **Fase 1** (scaffolding del monorepo `pnpm` y contratos Zod en `packages/shared`).
