---
name: feature-development
description: >-
  Workflow estándar para desarrollar una funcionalidad individual de principio
  a fin: validación de reglas/contratos, delegación de 5 puntos, rama aislada,
  implementación, pruebas, revisión del Tech Lead e integración en develop.
---

# Workflow: Feature Development

Flujo obligatorio para implementar una funcionalidad nueva en **Parabox Challenge**.

## Pasos

1. **Validar prerequisitos (`tech-lead`):**
   - Confirmar que no existen reglas pendientes en `docs/GAME_RULES.md` que bloqueen la funcionalidad.
   - Si requiere nuevos DTOs o eventos, actualizar primero `docs/API_CONTRACTS.md` y `packages/shared`.
2. **Emitir contrato de delegación (5 puntos):**
   - Definir: Objetivo, Archivos autorizados, Dependencias, Entregables y Criterios de aceptación.
3. **Preparar rama/worktree:**
   - Crear rama `feat/<scope>-<slug>` (o worktree en `.worktrees/<agente>-<slug>`) desde `develop`.
4. **Implementar y probar (especialista asignado):**
   - Leer `AGENTS.md`, `docs/ARCHITECTURE.md` y contratos de especialidad.
   - Implementar únicamente dentro de los archivos autorizados y añadir pruebas Vitest/Playwright según corresponda.
5. **Revisión e integración (`tech-lead`):**
   - Ejecutar `/code-review` sobre los cambios y verificar evidencia de pruebas.
   - Integrar en `develop`, limpiar el worktree y actualizar `PROJECT_STATUS.md`.
