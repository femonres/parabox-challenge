---
name: parallel-development
description: >-
  Skill operacional para desarrollo paralelo multiagente (/parallel-development)
  mediante git worktrees aislados. Congela contratos compartidos, particiona
  módulos sin solapamiento e integra secuencialmente tras validar pruebas.
---

# Operational Skill: Parallel Development (`/parallel-development`)

Coordinación paralela segura entre especialistas en **Parabox Challenge**. **Nunca invocar todos los agentes simultáneamente sin contratos congelados.**

## Entradas
- Lista de tareas candidatas y dependencias entre módulos.
- Contratos vigentes en `docs/API_CONTRACTS.md` y `packages/shared/`.

## Pasos
1. **Identificar dependencias y congelar contratos (`tech-lead`):**
   - Aprobar e integrar en `develop` cualquier cambio en `docs/API_CONTRACTS.md` y `packages/shared/**` antes de paralelizar.
2. **Particionar el trabajo por módulos disjuntos:**
   - Verificar contra `.agents/rules/agent-file-ownership.md` que ninguna pareja de agentes concurrentes comparte archivos de escritura.
3. **Crear worktrees aislados:**
   - Crear un worktree por tarea independiente: `git worktree add .worktrees/<agente>-<tarea> -b feat/<scope>-<tarea> develop`.
4. **Delegar con protocolo de 8 puntos:**
   - Emitir a cada especialista su tarea con: Objetivo, Agente responsable, Archivos autorizados, Dependencias, Interfaces involucradas, Criterios de aceptación, Pruebas requeridas y Entregables.
5. **Revisar e integrar secuencialmente (`tech-lead`):**
   - Ejecutar `/code-review` de forma independiente sobre cada entrega.
   - Integrar en `develop` solo después de validar contratos y pruebas; re-ejecutar pruebas de integración tras cada merge y actualizar `PROJECT_STATUS.md`.
6. **Limpiar worktrees:**
   - Ejecutar `git worktree remove` y `git worktree prune` tras completar la integración.

## Resultados esperados
- Entregas paralelas integradas en `develop` sin conflictos de archivo ni regresiones de contrato.

## Criterios de finalización
- Cero conflictos sin resolver, cero worktrees huérfanos y suites de integración en verde.

## Referencias
- [AGENTS.md](../../../AGENTS.md)
- [.agents/rules/git-workflow.md](../../rules/git-workflow.md)
- [.agents/rules/agent-file-ownership.md](../../rules/agent-file-ownership.md)
