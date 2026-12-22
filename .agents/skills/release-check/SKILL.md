---
name: release-check
description: >-
  Skill operacional de verificación previa a release (/release-check) coordinada
  por QA Engineer y Tech Lead. Valida estado Git, seguridad, migraciones y suites
  completas sin publicar ni desplegar automáticamente.
---

# Operational Skill: Release Check (`/release-check`)

Verificación integral previa a promover `develop` hacia `main` o preparar una entrega.

## Entradas
- Rama `develop` candidata a release.
- `PROJECT_STATUS.md` y suites en `tests/` (`unit`, `integration`, `e2e`).

## Pasos
1. **Verificar estado Git y documentación:**
   - Confirmar `working tree clean`, cero worktrees huérfanos y `PROJECT_STATUS.md` actualizado.
2. **Auditar seguridad e higiene:**
   - Confirmar ausencia de secretos o `.env` reales y vigencia de `.env.example`.
   - Confirmar que toda migración SQL en `supabase/migrations/` es *forward-only* y aplica RLS.
3. **Ejecutar batería completa de pruebas:**
   - Typecheck y lint en todo el monorepo.
   - Suites Vitest (`tests/unit`, `tests/integration` y paquetes).
   - Suites Playwright E2E (`tests/e2e`) en Chromium, Firefox y WebKit validando diseño responsive.
4. **Emitir veredicto Go / No-Go:**
   - Documentar comandos ejecutados, conteos reales de pruebas y riesgos residuales.
5. **Restricción estricta:**
   - **Nunca** ejecutar `git push`, `npm/pnpm publish` ni despliegues remotos sin autorización explícita del usuario.

## Resultados esperados
- Informe Go / No-Go con evidencias reales de ejecución.

## Criterios de finalización
- Todas las suites requeridas ejecutadas tras la última edición sin fallos críticos ni secretos expuestos.

## Referencias
- [PROJECT_STATUS.md](../../../PROJECT_STATUS.md)
- [.agents/rules/testing-requirements.md](../../rules/testing-requirements.md)
- [.agents/rules/security-requirements.md](../../rules/security-requirements.md)
