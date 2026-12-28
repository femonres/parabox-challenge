---
trigger: always_on
description: "Matriz única y obligatoria de propiedad de archivos entre agentes para evitar ediciones concurrentes y proteger contratos."
---

# Propiedad de Archivos entre Agentes

Ningún agente modifica rutas fuera de su columna sin delegación explícita del `tech-lead`.

| Agente | Escritura autorizada | Prohibido |
| :--- | :--- | :--- |
| `tech-lead` | `AGENTS.md`, `README.md`, `PROJECT_STATUS.md`, `.env.example`, `docs/**`, `.agents/**`, raíz (`package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `vitest.config.ts`), `packages/shared/**` | Implementación interna de `packages/game-engine/**`, `packages/level-editor/**`, `apps/**`, `supabase/**`, `tests/**` |
| `game-engine-developer` | `packages/game-engine/**`, `packages/level-editor/**` (`AR-05`) | `apps/**`, `supabase/**`, `packages/shared/**`, `tests/**` |
| `frontend-developer` | `apps/web/**` | `packages/**`, `apps/api/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `backend-developer` | `apps/api/**` | `packages/**`, `apps/web/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `multiplayer-engineer` | `apps/multiplayer/**` | `packages/**`, `apps/web/**`, `apps/api/**`, `supabase/**`, `tests/**` |
| `database-engineer` | `supabase/**` | `packages/**`, `apps/**`, `tests/**`, mutaciones remotas |
| `qa-engineer` | `tests/**` | Código de producción en `packages/**`, `apps/**`, `supabase/**` |

- Contratos (`packages/shared/**`, `docs/API_CONTRACTS.md`): solo `tech-lead` antes de paralelizar.
- Cero ediciones concurrentes sin `git worktree` aislado. Si falta un cambio fuera de alcance, detenerse y escalar al `tech-lead`.
