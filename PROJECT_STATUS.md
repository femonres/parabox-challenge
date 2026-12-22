# PROJECT_STATUS.md — Estado del Proyecto Parabox Challenge

**Última actualización:** 2026-12-22
**Fase actual:** Fase 0 — Inicialización del entorno multiagente (**Completada**)
**Rama activa:** `develop`

---

## 1. Resumen por módulo

| Módulo / Área | Estado | Responsable | Notas |
| :--- | :--- | :--- | :--- |
| Gobernanza, agentes, reglas, skills y workflows | Completado | `tech-lead` | Configurado en `.agents/` y raíz |
| Documentación de arquitectura y diseño | Completado (borrador v1) | `tech-lead` | Pendiente cierre de preguntas abiertas |
| `packages/shared` (contratos Zod) | No iniciado | `tech-lead` | Bloqueado hasta autorización de Fase 1 |
| `packages/game-engine` (motor recursivo) | No iniciado | `game-engine-developer` | Bloqueado por `GAME_RULES.md` (`GR-01..GR-12`) |
| `supabase/` (esquema PostgreSQL + RLS) | No iniciado | `database-engineer` | Bloqueado por Fase 1 y `DB-01..DB-06` |
| `apps/api` (API HTTP + verificación) | No iniciado | `backend-developer` | Bloqueado por `packages/shared` y `API-01..API-05` |
| `apps/multiplayer` (Colyseus) | No iniciado | `multiplayer-engineer` | Bloqueado por `packages/game-engine` y `MP-01..MP-07` |
| `apps/web` (React + Vite + Phaser 3) | No iniciado | `frontend-developer` | Bloqueado por `packages/game-engine` y `API_CONTRACTS.md` |
| `tests/` (Vitest + Playwright) | No iniciado | `qa-engineer` | Se activa incrementalmente desde Fase 1 |

---

## 2. Decisiones pendientes que bloquean la implementación

Antes de programar la Fase 1 y el motor del juego, el usuario debe validar o decidir:

1. **Reglas exactas del juego (`GR-01` a `GR-12`):** Ver [docs/GAME_RULES.md](./docs/GAME_RULES.md) (entidades, entrada/salida de cajas recursivas, paradojas/auto-referencia, condiciones de victoria, conteo de movimientos y deshacer en competitivo).
2. **Motor (`GE-01` a `GE-06`):** Ver [docs/GAME_ENGINE_DESIGN.md](./docs/GAME_ENGINE_DESIGN.md).
3. **Multijugador (`MP-01` a `MP-07`):** Ver [docs/MULTIPLAYER_DESIGN.md](./docs/MULTIPLAYER_DESIGN.md).
4. **Base de datos (`DB-01` a `DB-06`):** Ver [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).
5. **Contratos API (`API-01` a `API-05`):** Ver [docs/API_CONTRACTS.md](./docs/API_CONTRACTS.md) (incluyendo framework HTTP para `apps/api`).

---

## 3. Próximos pasos al autorizar la Fase 1

1. Cerrar las decisiones `GR-01..GR-12` y `API-01`.
2. Inicializar el monorepo `pnpm` con `tsconfig.base.json`, `vitest.workspace.ts` y `packages/shared`.
3. Definir los esquemas Zod iniciales en `packages/shared` y habilitar worktrees paralelos para `game-engine-developer` y `database-engineer`.
