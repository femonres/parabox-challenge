---
trigger: model_decision
description: "Requisitos de pruebas Vitest (unidad/integración) y Playwright (E2E multiplataforma)."
---

# Requisitos de Pruebas y Calidad

1. **Cobertura trazable:** cada criterio de aceptación lleva pruebas automatizadas antes de integrar en `develop`.
2. **Pirámide:** Vitest unidad/determinismo (`packages/*`, `tests/unit/`), Vitest integración (`apps/{api,multiplayer}`, `tests/integration/`), Playwright E2E multi-navegador y responsive (`tests/e2e/`).
3. **Regresión e integridad:** cada fix incluye test que reproduzca el fallo; prohibido `skip` injustificado o relajar assertions; ejecutar con `CI=1 NO_COLOR=1` para salidas compactas.
