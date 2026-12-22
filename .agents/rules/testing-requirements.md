---
trigger: model_decision
description: "Aplicar al diseñar, escribir o revisar pruebas unitarias, de contrato, determinismo (Vitest) o E2E multiplataforma (Playwright)."
---

# Requisitos de Pruebas y Calidad

1. **Cobertura por funcionalidad:** Toda funcionalidad nueva debe incluir criterios de aceptación y pruebas automatizadas asociadas antes de integrarse en `develop`.
2. **Pirámide de pruebas:**
   - **Vitest (unidad y determinismo):** Obligatorio en `packages/game-engine` (reglas, replays round-trip, golden fixtures, límites contra ciclos infinitos) y `packages/shared` (esquemas Zod).
   - **Vitest (integración/contrato):** Validación de endpoints HTTP (`apps/api`) y simulación de salas Colyseus (`apps/multiplayer`).
   - **Playwright (E2E multiplataforma):** Flujos críticos de usuario ejecutables en Chromium, Firefox y WebKit para garantizar compatibilidad en Windows, macOS y Linux.
3. **Pruebas de regresión:** Cada bug corregido debe ir acompañado de una prueba que falle antes del fix y pase después.
4. **Integridad:** Prohibido desactivar assertions o saltar tests (`skip`) para dar por válida una entrega. Reporta exactamente el alcance ejecutado y cualquier fallo.
