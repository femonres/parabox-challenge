# ADR-0005: Asignación de `packages/level-editor` (`AR-05`) y Arquitectura del Cliente Web Fase 3 (`apps/web`)

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Autor:** `tech-lead`
- **Ámbito:** `packages/level-editor/**`, `apps/web/**`, `tests/e2e/**`, `AGENTS.md`, `.agents/rules/agent-file-ownership.md`
- **Relacionado:** [ADR-0001](./0001-initial-architecture.md), [ADR-0002](./0002-game-rules-and-competitive-contracts.md), [ADR-0003](./0003-phase1-monorepo-and-shared-contracts.md)

---

## 1. Contexto

Al iniciar la **Fase 3** (cliente web interactivo React + Vite + adaptador Phaser 3, juego local, editor de niveles, reproductor de replays paso a paso y pruebas E2E multi-navegador), era necesario resolver `AR-05` (propiedad formal de `packages/level-editor`) y definir la estrategia de integración limpia entre la lógica pura del editor y la interfaz web.

---

## 2. Decisiones Tomadas

1. **Propiedad formal de `packages/level-editor` (`AR-05` — Opción A):**
   - `packages/level-editor` (`@parabox/level-editor`) se asigna formalmente a **`game-engine-developer`**.
   - El paquete mantiene **pureza total** (compilado con `"types": []`, cero React, Phaser, DOM o IO de Node), dependiendo exclusivamente de `@parabox/shared` y `@parabox/game-engine`.
   - Implementa: estado inmutable del documento del editor (`EditorDocument`) con historial propio `undo`/`redo`, comandos atómicos de edición de espacios/muros/objetivos/entidades/aperturas, serialización canónica y deserialización con *upcasters* (`migrateLevel` + `LevelDefinitionSchema`, `API-05`/`GE-05`), y validador de publicación en 3 categorías (`official`, `community`, `competitive` con verificación opcional vía `verifyReplay`, `GR-09`).
2. **Desacoplamiento estricto React + Vite vs. Phaser 3 en `apps/web` (`@parabox/web`):**
   - **Phaser 3** actúa exclusivamente como adaptador de presentación y captura de entrada del tablero recursivo (renderizado de cuadrícula, cajas sólidas/coloreadas/contenedoras/recursivas, aperturas centradas en lados impares, vista previa interior de contenedores y animaciones de `EngineEvent[]` incluyendo reducción+zoom en `entered_box` `GR-03`, expansión en `exited_box` `GR-04` y feedback de rechazo `action_rejected`).
   - **React + Vite** gestiona navegación, vistas responsivas (Juego Local, Editor de Niveles con *Playtest* y validación en vivo, Reproductor de Replays paso a paso con `verifyReplay`), HUD de contadores/progreso y **controles táctiles mínimos (`PV-01`: 4 direcciones, `undo`, `reset`, `ready`)**.
   - Ninguna regla de física, conteo de movimientos ni estado autoritativo reside en escenas o sprites de Phaser.
3. **Secuencia de integración en Fase 3:**
   - **Fase 3A (`game-engine-developer` en worktree `.worktrees/level-editor-core`):** implementar y probar `@parabox/level-editor`, revisar e integrar en `develop` para congelar su API real antes de conectar el frontend.
   - **Fase 3B (`frontend-developer` en worktree `.worktrees/web-client`):** implementar `apps/web` consumiendo los builds reales de `@parabox/shared`, `@parabox/game-engine` y `@parabox/level-editor`, exponiendo `data-testid` estables y accesibilidad.
   - **Fase 3C (`qa-engineer`):** suite E2E multi-navegador responsive con Playwright (`tests/e2e/`) verificando juego local, editor y reproductor de replays en desktop y viewport móvil.

---

## 3. Consecuencias

- **Positivas:** Cero duplicación de reglas de `GR-09` entre editor y motor; API real de `@parabox/level-editor` verificada antes de integrarse en `apps/web`; separación limpia entre especialistas sin conflictos de escritura.
- **Implicaciones:** El adaptador Phaser 3 debe tolerar tanto WebGL como Canvas fallback (headless CI en Playwright) para asegurar pruebas E2E deterministas en Chromium, Firefox y WebKit.
