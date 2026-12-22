---
name: parallel-development
description: >-
  Workflow de desarrollo paralelo multiagente mediante git worktrees aislados.
  Congela contratos compartidos primero, asigna directorios disjuntos e integra
  secuencialmente bajo supervisión del Tech Lead.
---

# Workflow: Parallel Development

Usar únicamente cuando existan tareas independientes entre módulos distintos. **Nunca invocar todos los agentes simultáneamente sin contratos previos.**

## Pasos

1. **Congelar contratos (`tech-lead`):**
   - Aprobar e integrar cualquier cambio necesario en `docs/API_CONTRACTS.md` y `packages/shared/**` en `develop` antes de lanzar trabajadores paralelos.
2. **Particionar propiedad disjunta:**
   - Verificar que ninguna pareja de agentes concurrentes comparte archivos de escritura (p. ej., `packages/game-engine/**` para `game-engine-developer` vs. `supabase/**` para `database-engineer`).
3. **Crear worktrees aislados:**
   - Ejecutar `git worktree add .worktrees/<agente>-<tarea> -b feat/<scope>-<tarea> develop` para cada tarea independiente.
4. **Delegar con contrato de 5 puntos:**
   - Invocar únicamente los subagentes necesarios indicando su worktree, archivos autorizados y criterios de aceptación.
5. **Integración secuencial (`tech-lead`):**
   - Revisar cada entrega una por una con `/code-review`.
   - Fusionar en `develop`, ejecutar pruebas de integración tras cada merge y actualizar `PROJECT_STATUS.md`.
6. **Limpieza:**
   - Ejecutar `git worktree remove` y `git worktree prune` para los worktrees integrados.
