# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-22
**Fase actual:** Fase 0 — Auditoría y Hardening Multiagente (**Completada**)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, 7 agentes, 7 reglas, 10 skills y guardrails | Completado y auditado | `tech-lead` | Incluye `.agents/rules/agent-file-ownership.md` y `.env.example` |
| Documentación de arquitectura, diseño e hitos | Completado (v1 auditada) | `tech-lead` | Enlaces validados; pendiente cierre de decisiones abiertas |
| `packages/shared` (contratos Zod) | No iniciado | `tech-lead` | Bloqueado hasta completar M1 y autorizar Fase 1 |
| `packages/game-engine` (motor recursivo) | No iniciado | `game-engine-developer` | Bloqueado por M1 y `GAME_RULES.md` (`GR-01..GR-12`) |
| `packages/level-editor` (lógica/esquemas editor) | No iniciado | `tech-lead` (gobernanza) | Asignación formal pendiente (`AR-05`) antes de Fase 3 |
| `supabase/` (esquema PostgreSQL + RLS) | No iniciado | `database-engineer` | Bloqueado por Fase 1 y `DB-01..DB-06` |
| `apps/api` (API HTTP + verificación) | No iniciado | `backend-developer` | Bloqueado por `packages/shared` y `API-01..API-05` |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | Bloqueado por `packages/game-engine` y `MP-01..MP-07` |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | Bloqueado por `packages/game-engine` y `API_CONTRACTS.md` |
| `tests/` (`unit/`, `integration/`, `e2e/`) | Estructura lista | `qa-engineer` | Estrategia inicial se define en Hito M1 |

---

## 2. Siguiente hito preparado (No iniciado)

- **Hito M1 — Research & Specification of Recursive Puzzle Engine:** [docs/milestones/M1-recursive-engine-research.md](./docs/milestones/M1-recursive-engine-research.md)
- **Participantes:** `tech-lead`, `game-engine-developer`, `qa-engineer`.
- **Alcance:** Formalizar reglas, identificar casos límite, diseñar estructuras de datos y transiciones de estado, y preparar la estrategia de pruebas (sin implementar el motor).

---

## 3. Decisiones pendientes que bloquean la implementación

1. **Reglas exactas del juego (`GR-01` a `GR-12`):** [docs/GAME_RULES.md](./docs/GAME_RULES.md).
2. **Motor (`GE-01` a `GE-06`):** [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
3. **Multijugador (`MP-01` a `MP-07`):** [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).
4. **Base de datos (`DB-01` a `DB-06`):** [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
5. **Contratos API (`API-01` a `API-05`):** [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md) (incluyendo framework HTTP para `apps/api`).
6. **Arquitectura y producto (`AR-01..AR-05`, `PV-01..PV-03`):** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) y [docs/PRODUCT_VISION.md](./docs/PRODUCT_VISION.md).

---

## 4. Próximos pasos al recibir autorización

1. Ejecutar el hito **M1 (Research & Specification of Recursive Puzzle Engine)** para cerrar `GR-01..GR-12` y `GE-01..GE-06`.
2. Aprobar la especificación resultante y autorizar la **Fase 1** (scaffolding del monorepo `pnpm` y contratos Zod en `packages/shared`).
