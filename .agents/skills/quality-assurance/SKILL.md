---
name: quality-assurance
description: >-
  Procedimiento de QA para diseñar pruebas Vitest y Playwright multiplataforma,
  validar criterios de aceptación, reproducir bugs deterministas y emitir
  reportes con evidencias en tests/.
---

# Quality Assurance

Procedimiento obligatorio para `qa-engineer` y verificaciones de calidad en `tests/`.

## Pasos

1. **Derivar casos desde criterios de aceptación:**
   - Revisar el contrato de delegación, `docs/GAME_RULES.md`, `docs/API_CONTRACTS.md` y `docs/MULTIPLAYER_DESIGN.md`.
2. **Pruebas de contrato e integración (Vitest):**
   - Verificar validación Zod, códigos de error estándar y verificación autoritativa de replays.
3. **Pruebas E2E multi-navegador (Playwright):**
   - Cubrir Chromium, Firefox y WebKit para validar compatibilidad en Windows, macOS y Linux.
   - Validar flujos clave: juego local, editor de niveles, envío de solución asíncrona, reproducción de replay, rankings y sala multijugador.
4. **Reporte de defectos:**
   - No modificar código de producción; crear un caso mínimo reproducible (preferiblemente un replay o test que falle) y reportarlo al `tech-lead`.
5. **Evidencia de ejecución:**
   - Adjuntar siempre comando exacto, navegadores/proyectos ejecutados y conteo real de casos pasados/fallidos tras la última edición.
