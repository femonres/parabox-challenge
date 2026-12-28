---
name: code-review
description: >-
  Skill operacional de revisión técnica (/code-review) ejecutada por Tech Lead y
  QA antes de integrar cambios en develop. Valida propiedad de archivos,
  arquitectura, TypeScript, seguridad, contratos y evidencia real de pruebas.
---

# `/code-review`

Checklist obligatorio antes de fusionar en `develop`:
1. **Propiedad de archivos:** `git status -s` / `git diff --name-only develop...HEAD` 100% dentro de la ruta autorizada.
2. **Arquitectura y contratos:** dependencias unidireccionales (cero UI/IO en `packages/*`, cero red en `apps/web/src/phaser/**`) y alineación exacta con `@parabox/shared` y `docs/API_CONTRACTS.md`.
3. **TypeScript y Zod:** cero `any` explícitos, fronteras externas validadas con Zod.
4. **Seguridad:** cero secretos/`.env`, RLS en tablas nuevas, validación autoritativa en servidor y flags dev *fail-closed*.
5. **Pruebas reales:** suites requeridas ejecutadas y pasando tras la última edición (sin `.skip` ni assertions relajadas).
6. **Dictamen:** `Aprobado` (integrar) o `Cambios requeridos` (lista puntual al especialista).
