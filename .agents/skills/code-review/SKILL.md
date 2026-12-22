---
name: code-review
description: >-
  Workflow de revisión técnica del Tech Lead y QA antes de integrar cambios en
  develop. Verifica propiedad de archivos, arquitectura, TypeScript, seguridad
  y evidencia real de pruebas.
---

# Workflow: Code Review

Checklist obligatorio antes de aprobar cualquier rama o worktree hacia `develop`.

## Pasos

1. **Verificar alcance y propiedad de archivos:**
   - Revisar `git diff --name-only develop...HEAD` y confirmar que todos los archivos modificados pertenecen al ámbito autorizado del agente.
2. **Verificar arquitectura y contratos:**
   - Confirmar dependencias unidireccionales (cero DOM/Phaser/IO en `packages/game-engine`).
   - Confirmar alineación con `docs/API_CONTRACTS.md` y `packages/shared`.
3. **Verificar TypeScript y Zod:**
   - Cero usos de `any`, tipado explícito en exportaciones y validación Zod en fronteras externas.
4. **Verificar seguridad:**
   - Cero secretos o `.env`, RLS habilitado en nuevas tablas, validación autoritativa en servidor (sin confiar en métricas del cliente).
5. **Verificar pruebas y evidencias:**
   - Confirmar que existen pruebas para los criterios de aceptación y que pasaron tras la última edición (sin `skip` ni assertions relajadas).
6. **Decisión:**
   - **Aprobar:** Integrar en `develop`.
   - **Rechazar:** Devolver al especialista con lista concreta de correcciones requeridas.
