---
trigger: always_on
description: "Límites arquitectónicos del monorepo, motor determinista puro, contratos compartidos y validación autoritativa."
---

# Reglas de Arquitectura

1. **Dependencias unidireccionales:**
   - `packages/shared` no depende de ningún paquete interno del workspace.
   - `packages/game-engine` solo puede depender de `packages/shared` (y nunca de React, Phaser, DOM, Node `fs`/`net`/`http`, `Date.now()` o `Math.random()`).
   - `packages/level-editor` solo puede depender de `packages/shared` y `packages/game-engine` (nunca de `apps/*`, Phaser ni DOM).
   - `apps/web`, `apps/api` y `apps/multiplayer` consumen `packages/shared` y `packages/game-engine` (y `apps/web` puede consumir `packages/level-editor`), nunca importan código interno de otra `app/`.
2. **Separación React vs. Phaser 3:** En `apps/web`, Phaser 3 es exclusivamente un adaptador de renderizado y entrada del tablero. El estado autoritativo vive en `packages/game-engine` o en el servidor Colyseus.
3. **Contratos compartidos (`packages/shared`):** Todo cambio en DTOs, esquemas Zod, formato de replay o eventos WebSocket debe ser aprobado e integrado por el `tech-lead` antes de iniciar implementaciones paralelas.
4. **Validación autoritativa en servidor:** Toda solución asíncrona enviada a `apps/api` debe verificarse re-ejecutando el replay en `packages/game-engine`. Toda partida en tiempo real en `apps/multiplayer` debe simularse en servidor.
5. **Registro de decisiones:** Cualquier cambio estructural relevante requiere actualizar o añadir un ADR en `docs/ADR/`.
