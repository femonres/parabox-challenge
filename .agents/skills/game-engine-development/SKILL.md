---
name: game-engine-development
description: >-
  Skill especializada para diseñar, implementar y verificar el núcleo
  determinista puro de Parabox Challenge en packages/game-engine (transiciones
  inmutables, historial, verificador de replays y suite Vitest).
---

# `game-engine-development`

Procedimiento para `packages/game-engine/**`:
1. **Reglas y tipos:** confirmar mecánicas en `docs/GAME_RULES.md` y leer solo tipos de `@parabox/shared`.
2. **Pureza e inmutabilidad:** cero React/Phaser/DOM/Node IO/`Date.now()`/`Math.random()`; `step(state, action)` puro e inmutable; ciclos/profundidad acotados.
3. **Historial y replays:** `undo`/`reset` según `GR-08` y `verifyReplay` determinista con SHA-256 canónico.
4. **Verificación:** pruebas Vitest de transiciones, *golden fixtures* y *round-trip* + `tsc` tras la última edición.
