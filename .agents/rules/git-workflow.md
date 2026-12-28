---
trigger: model_decision
description: "Flujo Git: ramas, worktrees, Conventional Commits e integración."
---

# Flujo Git y Worktrees

1. **Ramas:** `main` (estable, sin commits directos), `develop` (integración), ramas de trabajo `feat|fix|docs|chore/<scope>-<slug>` desde `develop`.
2. **Worktrees paralelos:** `.worktrees/<agente>-<tarea>` con propiedad disjunta; limpiar con `git worktree remove` y `prune` tras integrar.
3. **Commits:** Conventional Commits claros; nunca incluir `.env` ni artefactos generados.
4. **Seguridad:** prohibido `git push --force` y cualquier `git push` sin autorización explícita del usuario.
