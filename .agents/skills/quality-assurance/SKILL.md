---
name: quality-assurance
description: >-
  Skill especializada de QA para diseñar y ejecutar pruebas Vitest (tests/unit,
  tests/integration) y Playwright multi-navegador responsive (tests/e2e),
  reproducir bugs deterministas y emitir reportes con evidencias.
---

# Specialized Skill: Quality Assurance

Procedimiento técnico para `qa-engineer` y aseguramiento de calidad en `tests/`.

## Entradas
- Contrato de tarea de 8 puntos con criterios de aceptación y pruebas requeridas.
- Reglas confirmadas en `docs/GAME_RULES.md`, `docs/API_CONTRACTS.md` y `docs/MULTIPLAYER_DESIGN.md`.

## Pasos
1. **Planificar cobertura por capa:**
   - `tests/unit/`: reglas del motor, *golden fixtures* y validación Zod.
   - `tests/integration/`: contratos HTTP de `apps/api`, verificación de replays y salas Colyseus de `apps/multiplayer`.
   - `tests/e2e/`: flujos críticos en Chromium, Firefox y WebKit validando diseño responsive para Windows, macOS y Linux.
2. **Implementar pruebas trazables:**
   - Vincular cada caso de prueba con los criterios de aceptación del hito o funcionalidad.
   - Evitar `skip` injustificados o aserciones debilitadas.
3. **Reproducir y reportar defectos:**
   - Nunca editar código de producción (`packages/**`, `apps/**`, `supabase/**`).
   - Construir un caso mínimo reproducible (p. ej. replay o test que falle) y reportarlo al `tech-lead`.
4. **Emitir evidencia de ejecución:**
   - Documentar comando exacto, navegadores/suites ejecutadas y conteo real de casos tras la última edición.

## Resultados esperados
- Suites automatizadas en `tests/` y reporte de calidad con evidencias reales.

## Criterios de finalización
- Criterios de aceptación cubiertos, pruebas deterministas y reporte trazable entregado al `tech-lead`.

## Referencias
- [.agents/rules/testing-requirements.md](../../rules/testing-requirements.md)
- [.agents/rules/agent-file-ownership.md](../../rules/agent-file-ownership.md)
- [docs/GAME_RULES.md](../../../docs/GAME_RULES.md)
