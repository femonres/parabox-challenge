# Diseño del Motor de Juego — `packages/game-engine`

## 1. Objetivo

Proveer un motor de puzzles recursivos **puro, determinista y portable** en TypeScript que ejecute exactamente igual en:
- Navegador (`apps/web`, para juego interactivo y replays).
- API HTTP (`apps/api`, para verificación autoritativa de soluciones asíncronas).
- Servidor multijugador (`apps/multiplayer`, para simulación autoritativa en salas Colyseus).

---

## 2. Invariantes Obligatorios

1. **Cero efectos secundarios y cero IO:** Prohibido usar `window`, `document`, Phaser, `fs`, `fetch`, `Date.now()` o `Math.random()`.
2. **Transición pura:** `step(state, action) -> { nextState, events, rejectedReason? }` sin mutar `state`.
3. **Determinismo bit a bit:** Mismo nivel inicial + misma secuencia de acciones = mismo estado final y mismo hash canónico en Windows, macOS y Linux.
4. **Acotación de recursión:** Toda resolución de empuje/entrada/salida debe tener límite máximo de profundidad/iteraciones para prevenir bucles infinitos o desbordamiento de pila ante niveles creados por usuarios.

---

## 3. Estructura Conceptual de Módulos

> Los detalles semánticos marcados con `[TBD: GAME_RULES.md]` se concretarán tras cerrar `GR-01..GR-12`.

- `model/`: Representación inmutable de espacios, entidades, coordenadas y referencias entre contenedores (`[TBD: GR-01, GR-05]`).
- `rules/`: Validación de acciones, resolución de empuje/entrada/salida recursiva, detección de paradojas/ciclos y comprobación de victoria (`[TBD: GR-02..GR-07]`).
- `engine.ts`: Función pura `createInitialState(level)` y `step(state, action)` que emite `EngineEvent[]` para que Phaser anime transiciones sin acoplarse a la lógica.
- `history/`: Pila de `undo` / `reset` y cálculo de métricas competitivas (`[TBD: GR-08]`).
- `replay/`: Codificador/decodificador de replays y `verifyReplay(level, replay)` para validación autoritativa en servidor (`[TBD: GR-12]`).
- `validation/`: Validación estructural y topológica de niveles del editor (dimensiones, límites de seguridad, esquema Zod).

---

## 4. Contrato de Integración con Renderizado (Phaser 3)

- El motor nunca conoce sprites, tweens ni píxeles.
- `apps/web` invoca `step(state, action)`, recibe `nextState` y una lista ordenada de `EngineEvent` (p. ej. `entity_moved`, `entered_box`, `exited_box`, `level_solved`, `action_rejected`) y los traduce a animaciones en Phaser.

---

## 5. Estrategia de Pruebas (Vitest)

- **Pruebas unitarias:** Reglas de movimiento, colisión, entrada/salida y victoria.
- **Golden fixtures:** Niveles JSON de referencia con secuencias esperadas y hashes de estado.
- **Round-trip de replays:** Verificar que `verifyReplay` reproduce exactamente el mismo estado y conteo de movimientos.
- **Pruebas de seguridad/fuzzing:** Niveles malformados o con potencial recursión infinita deben terminar de forma acotada sin lanzar excepciones no controladas.

---

## 6. Cuestiones Técnicas Pendientes (`GE-01` a `GE-06`)

- **[GE-01]** Algoritmo de hash canónico de estado (SHA-256 síncrono/portable vs. hash rápido determinista FNV/xxHash).
- **[GE-02]** Política de `undo` en memoria (ilimitado vs. tope de historial en niveles grandes).
- **[GE-03]** Formato de eventos de animación para transiciones recursivas anidadas (cambio de escala/cámara en Phaser).
- **[GE-04]** Límite exacto de pasos de resolución por turno para abortar ciclos infinitos.
- **[GE-05]** Estrategia de versionado del formato de nivel (`schemaVersion`) para compatibilidad hacia atrás.
- **[GE-06]** Soporte opcional de *hints* o detección automática de estado bloqueado (*deadlock*) — fuera de MVP salvo confirmación.
