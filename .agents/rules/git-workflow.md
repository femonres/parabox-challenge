---
trigger: model_decision
description: "Aplicar al crear ramas, worktrees de Git, commits, integraciones o revisiones de código en el repositorio."
---

# Flujo de Trabajo Git y Worktrees

1. **Ramas principales:**
   - `main`: rama estable de release (prohibidos commits directos).
   - `develop`: rama de integración continua.
2. **Ramas de trabajo:** Crear desde `develop` usando prefijos `feat/<scope>-<slug>`, `fix/<scope>-<slug>`, `docs/<slug>` o `chore/<slug>`.
3. **Aislamiento paralelo con `git worktree`:**
   - Toda tarea paralela entre agentes debe ejecutarse en su propio worktree bajo `.worktrees/<agente>-<tarea>`.
   - Dos agentes concurrentes nunca pueden modificar los mismos archivos.
4. **Commits:** Usar Conventional Commits claros (`feat(engine): ...`, `fix(api): ...`, `docs: ...`, `chore: ...`). No incluir archivos generados ni `.env`.
5. **Integración:** El `tech-lead` revisa diffs, propiedad de archivos y evidencia de pruebas antes de integrar en `develop` y limpiar los worktrees fusionados (`git worktree remove` y `git worktree prune`).
6. **Seguridad Git:** Prohibido `git push --force` y prohibido `git push` sin autorización explícita del usuario.
