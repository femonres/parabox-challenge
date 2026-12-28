---
name: feature-development
description: >-
  Skill operacional estándar para desarrollar una funcionalidad individual de
  principio a fin (/feature-development): validación de reglas/contratos, protocolo
  de 8 puntos, rama aislada, implementación, pruebas, revisión e integración.
---

# `/feature-development`

Flujo estándar para una funcionalidad individual:
1. **Contratos (`tech-lead`):** confirmar reglas en `docs/GAME_RULES.md`; si hay nuevos DTOs/eventos, congelar primero `packages/shared/**` y `docs/API_CONTRACTS.md`.
2. **Delegación (8 puntos compactos):** emitir Objetivo, Agente, Archivos autorizados, Dependencias, Interfaces, Criterios, Pruebas y Entregables.
3. **Aislamiento Git:** crear rama/worktree desde `develop`.
4. **Implementación y pruebas (especialista):** editar solo archivos autorizados; correr `tsc` + pruebas con `CI=1 NO_COLOR=1`.
5. **Revisión e integración (`tech-lead`):** ejecutar `/code-review`, integrar en `develop`, limpiar worktree y actualizar `PROJECT_STATUS.md`.
