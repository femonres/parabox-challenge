---
trigger: always_on
description: "Matriz obligatoria de propiedad de archivos y módulos entre agentes para evitar ediciones concurrentes y proteger contratos compartidos."
---

# Propiedad de Archivos entre Agentes

Ningún agente puede modificar archivos fuera de su ámbito autorizado sin delegación explícita del `tech-lead`.

## Matriz de Propiedad por Módulo

| Agente | Rutas autorizadas (escritura) | Prohibido (solo lectura o propuesta al Tech Lead) |
| :--- | :--- | :--- |
| `tech-lead` | `AGENTS.md`, `PROJECT_STATUS.md`, `README.md`, `docs/**` (arquitectura, contratos, roadmaps, ADRs, hitos), `.agents/**`, raíz (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.env.example`), `packages/shared/**` | Implementación interna de `packages/game-engine/**`, `packages/level-editor/**`, `apps/**`, `supabase/**`, `tests/**` |
| `game-engine-developer` | `packages/game-engine/**`, `packages/level-editor/**` (`AR-05`) | `apps/**`, `supabase/**`, `packages/shared/**`, `tests/**` |
| `frontend-developer` | `apps/web/**` | `packages/**`, `apps/api/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `backend-developer` | `apps/api/**` | `packages/**`, `apps/web/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `multiplayer-engineer` | `apps/multiplayer/**` | `packages/**`, `apps/web/**`, `apps/api/**`, `supabase/**`, `tests/**` |
| `database-engineer` | `supabase/**` | `packages/**`, `apps/**`, `tests/**`, mutaciones remotas sin autorización |
| `qa-engineer` | `tests/**` (`tests/unit/**`, `tests/integration/**`, `tests/e2e/**`) | Código de producción en `packages/**`, `apps/**`, `supabase/**` |

## Paquetes Compartidos y Transversales

- **Contratos compartidos (`packages/shared/`, `docs/API_CONTRACTS.md`):** Requieren revisión y aprobación explícita del `tech-lead` antes de iniciar cambios paralelos en consumidores.
- **Editor de niveles (`packages/level-editor/`):** Asignado formalmente a `game-engine-developer` (`AR-05`, Opción A), manteniendo lógica pura sin DOM/Phaser y habilitando paralelismo limpio con `frontend-developer` (`apps/web/**`).
- **Cero ediciones concurrentes:** Nunca se permite que dos agentes modifiquen el mismo archivo simultáneamente sin coordinación explícita del `tech-lead` y aislamiento mediante `git worktree` cuando corresponda.
- **Cambios fuera de alcance:** Si un especialista necesita modificar un archivo fuera de su ámbito, debe detenerse y reportarlo al `tech-lead`.
