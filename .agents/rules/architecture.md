---
trigger: model_decision
description: "Límites arquitectónicos del monorepo, motor determinista puro, separación React/Phaser y validación autoritativa."
---

# Reglas de Arquitectura

1. **Dependencias unidireccionales:**
   - `packages/shared`: sin deps internas.
   - `packages/game-engine`: solo `packages/shared` (cero React, Phaser, DOM, Node IO, `Date.now()`, `Math.random()`).
   - `packages/level-editor`: solo `packages/shared` y `packages/game-engine` (cero UI/Phaser/DOM).
   - `apps/{web,api,multiplayer}`: consumen `packages/*`; nunca importan internos de otra `app/`.
2. **React vs. Phaser 3:** en `apps/web`, `src/phaser/**` es adaptador puro de render/input (cero estado autoritativo, cero HTTP/Colyseus).
3. **Autoridad en servidor:** `apps/api` verifica replays con `packages/game-engine`; `apps/multiplayer` simula cada partida en servidor.
4. **ADRs:** registrar cambios estructurales en `docs/ADR/`.
