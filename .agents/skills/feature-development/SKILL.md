---
name: feature-development
description: >-
  Skill operacional estándar para desarrollar una funcionalidad individual de
  principio a fin (/feature-development): validación de reglas/contratos, protocolo
  de 8 puntos, rama aislada, implementación, pruebas, revisión e integración.
---

# Operational Skill: Feature Development (`/feature-development`)

Flujo obligatorio para implementar una funcionalidad individual en **Parabox Challenge**.

## Entradas
- Requisito o historia aprobada por el usuario.
- Estado actual de `docs/GAME_RULES.md`, `docs/API_CONTRACTS.md` y `PROJECT_STATUS.md`.

## Pasos
1. **Validar prerequisitos (`tech-lead`):**
   - Confirmar que no existen reglas pendientes en `docs/GAME_RULES.md` ni decisiones abiertas que bloqueen la funcionalidad.
   - Si requiere nuevos DTOs, esquemas Zod o eventos, actualizar primero `docs/API_CONTRACTS.md` y `packages/shared/`.
2. **Emitir contrato de tarea (protocolo de 8 puntos):**
   - Definir explícitamente: **Objetivo**, **Agente responsable**, **Archivos autorizados**, **Dependencias**, **Interfaces involucradas**, **Criterios de aceptación**, **Pruebas requeridas** y **Entregables**.
3. **Preparar aislamiento Git:**
   - Crear rama `feat/<scope>-<slug>` (o worktree aislado bajo `.worktrees/<agente>-<slug>` si conviene) desde `develop`.
4. **Implementar y probar (especialista asignado):**
   - Leer `AGENTS.md`, `.agents/rules/agent-file-ownership.md`, `docs/ARCHITECTURE.md` y contratos de especialidad.
   - Implementar únicamente dentro de los archivos autorizados y añadir las pruebas requeridas (Vitest / Playwright).
5. **Revisión e integración (`tech-lead`):**
   - Ejecutar `/code-review` sobre la rama y verificar evidencias reales de pruebas.
   - Integrar en `develop`, limpiar rama/worktree temporal y actualizar `PROJECT_STATUS.md`.

## Resultados esperados
- Funcionalidad integrada en `develop` con pruebas automatizadas pasando y `PROJECT_STATUS.md` actualizado.

## Criterios de finalización
- 100% de criterios de aceptación cubiertos y verificados tras la última edición.
- Cero archivos modificados fuera de la matriz de propiedad.

## Referencias
- [AGENTS.md](../../../AGENTS.md)
- [.agents/rules/agent-file-ownership.md](../../rules/agent-file-ownership.md)
- [docs/API_CONTRACTS.md](../../../docs/API_CONTRACTS.md)
