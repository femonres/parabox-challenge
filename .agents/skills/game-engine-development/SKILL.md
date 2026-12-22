---
name: game-engine-development
description: >-
  Procedimiento paso a paso para diseñar, implementar y verificar el motor
  determinista puro de Parabox Challenge en packages/game-engine. Usar al
  trabajar en lógica del juego, transiciones, eventos o verificador de replays.
---

# Game Engine Development

Procedimiento obligatorio para cualquier cambio en `packages/game-engine/`.

## Pasos

1. **Verificar reglas confirmadas:**
   - Leer `docs/GAME_RULES.md` y `docs/GAME_ENGINE_DESIGN.md`.
   - Confirmar que la mecánica a implementar no figura como `Pendiente` en `GR-01..GR-12`. Si está pendiente, detenerse y escalar al `tech-lead`.
2. **Verificar contratos compartidos:**
   - Revisar tipos y esquemas Zod en `packages/shared` (solo lectura). Si falta un tipo, solicitarlo al `tech-lead`.
3. **Asegurar pureza e inmutabilidad:**
   - Prohibido importar React, Phaser, DOM, `node:fs`, `node:http`, `Date.now()` o `Math.random()`.
   - Implementar transiciones puras `step(state, action)` que devuelvan `{ nextState, events, rejectedReason? }` sin mutar `state`.
4. **Acotar recursión:**
   - Garantizar límites explícitos de profundidad/iteraciones para que ningún nivel malformado cause bucles infinitos o stack overflow.
5. **Escribir pruebas en Vitest:**
   - Pruebas unitarias por regla.
   - Golden fixtures con hash canónico determinista.
   - Pruebas *round-trip* de `verifyReplay(level, replay)`.
6. **Validar antes de entregar:**
   - Ejecutar typecheck y suite Vitest de `packages/game-engine`, adjuntando la salida real en el reporte al `tech-lead`.
