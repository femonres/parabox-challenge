---
name: quality-assurance
description: >-
  Skill especializada de QA para diseñar y ejecutar pruebas Vitest (tests/unit,
  tests/integration) y Playwright multi-navegador responsive (tests/e2e),
  reproducir bugs deterministas y emitir reportes con evidencias.
---

# `quality-assurance`

Procedimiento para `tests/**`:
1. **Cobertura por capa:** `tests/unit/` (motor/editor/contratos), `tests/integration/` (API + Colyseus dual Memoria/PG16), `tests/e2e/` (Playwright multi-navegador y responsive: desktop, celular y tablet vertical/horizontal).
2. **Integridad:** cero `.skip`, `.only`, `waitForTimeout` o `any`; nunca modificar código de producción (`packages/**`, `apps/**`, `supabase/**`).
3. **Evidencia:** reportar defectos reproducibles al `tech-lead` y entregar comandos exactos + conteos reales con `CI=1 NO_COLOR=1`.
