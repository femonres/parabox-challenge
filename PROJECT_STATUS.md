# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-23
**Fase actual:** Hito M1 — Research & Specification (`M1-A` y `M1-B` completados; `M1-C` desbloqueado y listo para autorización)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, reglas, contratos y ADRs | Actualizado (v4 — `M1-B` aprobado) | `tech-lead` | Especificación formal del motor completada (`EC-01..EC-36`, `GE-01..GE-04` propuestos) junto a `GR-01..GR-12`, `PV-01..03`, `API-01..05`, `AR-01`, `MP-01..03` y timeout dinámico de `MP-04` |
| `packages/shared` (contratos Zod) | No iniciado | `tech-lead` | Bloqueado hasta completar `M1-C`, confirmar `GE-01..GE-04` + `AR-02` + `AR-03`/`DB-01`, y autorizar Fase 1 |
| `packages/game-engine` (motor recursivo) | Especificado (`M1-B` completado; sin código aún) | `game-engine-developer` | Especificación formal completa en [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md); implementación bloqueada hasta Fase 2 y confirmación de notas §11(a)-(b) |
| `packages/level-editor` (lógica/esquemas editor) | No iniciado | `tech-lead` (gobernanza) | Límites y 7 validaciones definidos (`GR-09` + lados impares `GR-03`); asignación formal pendiente (`AR-05`) antes de Fase 3 |
| `supabase/` (esquema PostgreSQL + RLS) | No iniciado | `database-engineer` | Borrador actualizado (`level_attempts`, `default_time_limit_ms`, índice cursor `GR-10`/`API-02`, salas 8 jugadores); bloqueado por Fase 1 y `DB-01..DB-06` |
| `apps/api` (API HTTP Hono + verificación) | No iniciado | `backend-developer` | `API-01..API-05` cerrados (Hono, cursor, rate limiting, `ReplayPayload`, versionado); bloqueado por Fase 1 y `packages/shared` |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | `MP-01..MP-03` cerrados (8 jugadores, mini-tableros en vivo, Modalidades A/B) y timeout dinámico (`MP-04`); bloqueado por `packages/game-engine` y `MP-04` (`graceSeconds`), `MP-05..MP-07` |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | `PV-01` (controles táctiles mínimos) y `MP-02` (mini-tableros en vivo) cerrados; bloqueado por `packages/game-engine` y `packages/shared` |
| `tests/` (`unit/`, `integration/`, `e2e/`) | Estructura lista | `qa-engineer` | **Desbloqueado para `M1-C`** (`tests/unit/README.md` sobre `EC-01..EC-36`, pendiente de autorización) |

---

## 2. Hito activo: M1 — Research & Specification of Recursive Puzzle Engine

- **Documento del hito:** [docs/milestones/M1-recursive-engine-research.md](./docs/milestones/M1-recursive-engine-research.md)
- **Participantes:** `tech-lead`, `game-engine-developer`, `qa-engineer`.
- **Progreso:**
  - `M1-A` (`tech-lead`): **Completado** (`GR-01..GR-12`, 5 detalles de frontera y decisiones transversales propagadas a toda la documentación y `ADR-0002`).
  - `M1-B` (`game-engine-developer`): **Completado y aprobado** — especificación formal en [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md) (modelo inmutable, transiciones atómicas, detección de ciclos, `UndoDelta` persistente `O(1)`, SHA-256 síncrono TS puro, `ReplayPayload` + `verifyReplay` con `expectedModeConfig`, `EngineEvent[]`, `MiniBoardView`, 7 validaciones `GR-09` y catálogo `EC-01..EC-36`).
  - `M1-C` (`qa-engineer`): **Listo — sin bloqueos pendientes (esperando autorización)** — diseñar estrategia de pruebas Vitest y *golden fixtures* en `tests/unit/README.md` a partir de `EC-01..EC-36`.

---

## 3. Estado de Decisiones (Resueltas vs. Pendientes por Fase)

### Resueltas
- **Reglas del juego (`GR-01` a `GR-12` + 5 detalles de frontera):** [docs/GAME_RULES.md](./docs/GAME_RULES.md).
- **Producto (`PV-01`, `PV-02`, `PV-03` — 100%):** [docs/PRODUCT_VISION.md](./docs/PRODUCT_VISION.md).
- **Contratos API (`API-01` a `API-05` — 100%) y `AR-01` (`Hono`):** [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md) y [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
- **Motor (`GE-02` política funcional, `GE-05` versionado, `GE-06` fuera de MVP):** [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
- **Multijugador (`MP-01`, `MP-02`, `MP-03` y timeout dinámico de `MP-04`):** [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).

### Propuestas de `M1-B` pendientes de visto bueno antes de Fase 1 / Fase 2 (NO bloquean `M1-C`)
- **`GE-01`:** SHA-256 síncrono en TypeScript puro (FIPS 180-4) sobre tuplas JSON canónicas con `staticDigest` precomputado.
- **`GE-02` (compactación):** pila enlazada persistente `O(1)` de `UndoDelta` (sin `prevStateHash`, recomputando hash en `undo`/`reset`), *zero-copy* estático y ventana acotada en modo competitivo.
- **`GE-03`:** `EngineEvent[]` con `eventIndex`/`stepDepth` + proyecciones `MiniBoardView` / `MiniBoardPatch`.
- **`GE-04`:** `maxResolutionStepsPerMove = 1024` configurable en `EngineLimits`.
- **2 notas menores de [docs/GAME_ENGINE_DESIGN.md §11](./docs/GAME_ENGINE_DESIGN.md#11-formalización-explícita-de-las-2-notas-menores-de-game_rulesmd-4):** (a) empuje atómico en salida sobre caja exterior (`EC-17`) y (b) `initialContainmentStack?` + *warning* / `AMBIGUOUS_EXIT_STACK` en espacios compartidos (`EC-21`).

### Pendientes para fases posteriores (NO bloquean `M1-C`)
1. **Antes de Fase 1 (Monorepo + `packages/shared`):** `AR-02` (`pnpm -r` vs. Turborepo) y `AR-03` / `DB-01` (límite de tamaño y almacenamiento `JSONB` vs. `BYTEA` comprimido de `replay_payload`, con referencia de tamaño en `GAME_ENGINE_DESIGN.md §7.3`).
2. **Antes de Fase 2 (`supabase/`):** `DB-02`, `DB-03`, `DB-04`, `DB-05`, `DB-06` en [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
3. **Antes de Fase 3 (`packages/level-editor`):** `AR-05` (asignación de propiedad) en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).
4. **Antes de Fase 5 (`apps/multiplayer`):** `MP-04` (período de gracia de reconexión `graceSeconds`), `MP-05`, `MP-06`, `MP-07` en [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md) y confirmar si `progressBps` mide progreso actual o pico histórico.
5. **Diferido (Post-MVP / despliegue):** `AR-04` (hosting y despliegue).

---

## 4. Próximos pasos recomendados

1. **Autorizar la ejecución de `M1-C` (`qa-engineer`)** para generar la estrategia de pruebas Vitest y catálogo de *golden fixtures* en `tests/unit/README.md` sobre `EC-01..EC-36` (cerrando el Hito M1).
2. Confirmar el visto bueno sobre las propuestas `GE-01..GE-04`, las 2 notas de [docs/GAME_ENGINE_DESIGN.md §11](./docs/GAME_ENGINE_DESIGN.md#11-formalización-explícita-de-las-2-notas-menores-de-game_rulesmd-4), `AR-02` y `AR-03`/`DB-01` antes de autorizar la **Fase 1** (`pnpm` monorepo + `packages/shared`).
