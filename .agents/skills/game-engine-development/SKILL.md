---
name: game-engine-development
description: >-
  Skill especializada para diseñar, implementar y verificar el núcleo
  determinista puro de Parabox Challenge en packages/game-engine (transiciones
  inmutables, historial, verificador de replays y suite Vitest).
---

# Specialized Skill: Game Engine Development

Procedimiento técnico para cambios en `packages/game-engine/` (para modelado topológico recursivo y paradojas, consultar la skill `recursive-puzzles`).

## Entradas
- Contrato de tarea de 8 puntos del `tech-lead`.
- Reglas confirmadas en `docs/GAME_RULES.md` (`GR-01..GR-12`) y especificaciones en `docs/GAME_ENGINE_DESIGN.md`.

## Pasos
1. **Validar reglas y contratos:**
   - Confirmar que la mecánica no figura como `Pendiente` en `docs/GAME_RULES.md`. Si falta una definición, detenerse y escalar al `tech-lead`.
   - Revisar tipos y esquemas Zod en `packages/shared/` (solo lectura).
2. **Garantizar pureza e inmutabilidad:**
   - Prohibido importar React, Phaser, DOM, `node:fs`, `node:http`, `Date.now()` o `Math.random()`.
   - Implementar `createInitialState(level)` y `step(state, action)` sin mutar `state`, devolviendo `{ nextState, events, rejectedReason? }`.
3. **Gestionar historial y replays:**
   - Implementar pila de `undo`/`reset` según `GR-08` y `verifyReplay(level, replay)` determinista para uso autoritativo en `apps/api` y `apps/multiplayer`.
4. **Escribir pruebas Vitest:**
   - Pruebas unitarias de transiciones, *golden fixtures* con hash canónico determinista y *round-trip* de `verifyReplay`.
5. **Verificar antes de entregar:**
   - Ejecutar typecheck y suite Vitest de `packages/game-engine` tras la última edición.

## Resultados esperados
- Módulos puros en `packages/game-engine/`, pruebas deterministas en verde y reporte de entrega al `tech-lead`.

## Criterios de finalización
- Cero dependencias prohibidas, 100% de pruebas pasando y cero reglas inventadas.

## Referencias
- [docs/GAME_RULES.md](../../../docs/GAME_RULES.md)
- [docs/GAME_ENGINE_DESIGN.md](../../../docs/GAME_ENGINE_DESIGN.md)
- [docs/milestones/M1-recursive-engine-research.md](../../../docs/milestones/M1-recursive-engine-research.md)
