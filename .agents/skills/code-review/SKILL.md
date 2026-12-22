---
name: code-review
description: >-
  Skill operacional de revisión técnica (/code-review) ejecutada por Tech Lead y
  QA antes de integrar cambios en develop. Valida propiedad de archivos,
  arquitectura, TypeScript, seguridad, contratos y evidencia real de pruebas.
---

# Operational Skill: Code Review (`/code-review`)

Checklist obligatorio antes de aprobar cualquier rama o worktree hacia `develop`.

## Entradas
- Rama o worktree candidato a integración.
- Contrato de tarea de 8 puntos y reporte de entrega del especialista.

## Pasos
1. **Verificar alcance y propiedad de archivos:**
   - Ejecutar `git diff --name-only develop...HEAD` y confirmar que cada archivo modificado corresponde al ámbito autorizado en `.agents/rules/agent-file-ownership.md`.
2. **Verificar arquitectura y contratos:**
   - Confirmar dependencias unidireccionales (cero DOM/Phaser/IO en `packages/game-engine`, cero UI en `packages/level-editor`).
   - Confirmar alineación exacta con `docs/API_CONTRACTS.md` y `packages/shared`.
3. **Verificar TypeScript y Zod:**
   - Cero `any`, tipado explícito en exportaciones y validación Zod en todas las fronteras externas.
4. **Verificar seguridad:**
   - Cero secretos o `.env`, RLS habilitado en nuevas tablas y validación autoritativa en servidor.
5. **Verificar pruebas y evidencias:**
   - Confirmar que todas las pruebas requeridas en la delegación existen y pasaron tras la última edición (sin `skip` ni assertions relajadas).
6. **Emitir veredicto:**
   - **Aprobado:** Autorizar merge en `develop`.
   - **Cambios requeridos:** Devolver al especialista con lista exacta de correcciones.

## Resultados esperados
- Dictamen explícito (`Aprobado` o `Cambios requeridos`) con hallazgos accionables.

## Criterios de finalización
- Todos los puntos de la lista verificados sobre el diff real y salidas de prueba confirmadas.

## Referencias
- [.agents/rules/agent-file-ownership.md](../../rules/agent-file-ownership.md)
- [.agents/rules/architecture.md](../../rules/architecture.md)
- [.agents/rules/security-requirements.md](../../rules/security-requirements.md)
