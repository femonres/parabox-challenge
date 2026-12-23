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

> Basado en las reglas confirmadas `GR-01..GR-12` y los 5 detalles de frontera cerrados en [GAME_RULES.md](./GAME_RULES.md). El Hito `M1-B` formalizará las estructuras inmutables exactas y la máquina de transiciones en este documento.

- `model/`: Representación inmutable de espacios (`spaceId`), instancias físicas de cajas (`instanceId` -> `spaceId` con referencias múltiples), stack de contención por entidad para salidas en espacios compartidos, entidades espaciales uniformes (`Player`, `Solid Box`, `Container Box`, `Recursive Box` — con soporte ortogonal de color en contenedores/recursivas — y `Colored Box`), muros, objetivos configurables obligatorios/opcionales (`Goal`, `Player Goal`, `Colored Goal`), punto de extensión `Special Tile` (sin tipos concretos obligatorios en MVP), aperturas centradas exclusivamente en lados de longitud impar (1 a 4 lados) y metadatos de nivel (`defaultTimeLimitMs` para tiempo límite dinámico `MP-04`).
- `rules/`: Validación de acciones 4-direcciones (`UP`, `DOWN`, `LEFT`, `RIGHT`), resolución atómica de cadenas de empujes sin *pulling*, prioridad **empujar-antes-de-entrar** (solo entra si la caja contenedora está bloqueada, permitiendo empujar una caja que ocupe la celda de entrada), salida recursiva según orden del stack de contención, detección de ciclos infinitos mediante identificadores de estado (permitiendo paradojas estructurales válidas) y comprobación simultánea de objetivos obligatorios (`GR-02`, `GR-03`, `GR-04`, `GR-06`, `GR-07`).
- `engine.ts`: Funciones puras `createInitialState(level, config)` y `step(state, action)` que resuelven primero la lógica de cambio de espacio y emiten `EngineEvent[]` (y proyecciones compactas reutilizables para mini-tableros multijugador `MP-02`) sin acoplarse a Phaser (`GR-02`, `GR-03`, `GR-04`).
- `history/`: Pila de `undo` / `reset` consciente del modo:
  - `normal`: `undo` ilimitado sin descontar; `reset` reinicia el tablero y el contador mostrado.
  - `competitive`: `maxUndoCount` configurable (por defecto `10`, idéntico en asíncrono y tiempo real) sin descontar; `reset` reinicia el tablero sin eliminar el costo acumulado de la tentativa; movimientos inválidos no cuentan (`GR-08`, `GR-11`).
- `replay/`: Formato versionado (`replayFormatVersion`, `engineRulesVersion`) con `levelId`, `initialStateHash`, `inputs[]`, `stepHashes[]` tras cada movimiento válido, `checkpoints[]` cada 25 movimientos válidos, `finalResult`, `moveCount`, `executionTimeMs` y `verifyReplay(level, replay)` autoritativo validando el hash final (`GR-12`).
- `validation/`: Validador estructural y topológico configurable (límites v1 por defecto: cuadrícula `32×32`, `64` espacios, profundidad `16`, `256` entidades/espacio, referencias sin límite funcional fijo) que ejecuta las 7 comprobaciones obligatorias de publicación, incluyendo lados de longitud impar para cualquier apertura (`GR-09`, `GR-03`).

---

## 4. Contrato de Integración con Renderizado (Phaser 3 y UI)

- El motor nunca conoce sprites, tweens, zoom ni píxeles; ningún dato visual entra en el hash canónico de estado lógico (`GR-12`).
- `apps/web` invoca `step(state, action)`, recibe `nextState` y una lista ordenada de `EngineEvent` (p. ej. `entity_moved`, `entered_box`, `exited_box`, `level_solved`, `action_rejected`).
- El cambio lógico de espacio se resuelve primero en el motor; Phaser traduce `entered_box` en reducción progresiva + zoom hacia el espacio interior (manteniendo el entorno como contexto si aplica, `GR-03`) y `exited_box` en expansión progresiva hacia la casilla exterior adyacente (`GR-04`).
- El motor expondrá una función pura de proyección ligera (p. ej. `extractMiniBoardView(state)`) para que `apps/multiplayer` y `apps/web` rendericen mini-tableros en vivo de hasta 8 jugadores (`MP-01`, `MP-02`) con mínimo consumo de red.

---

## 5. Estrategia de Pruebas (Vitest)

- **Pruebas unitarias:** Reglas de movimiento, colisión, entrada/salida y victoria.
- **Golden fixtures:** Niveles JSON de referencia con secuencias esperadas y hashes de estado.
- **Round-trip de replays:** Verificar que `verifyReplay` reproduce exactamente el mismo estado y conteo de movimientos.
- **Pruebas de seguridad/fuzzing:** Niveles malformados o con potencial recursión infinita deben terminar de forma acotada sin lanzar excepciones no controladas.

---

## 6. Cuestiones Técnicas (`GE-01` a `GE-06`)

- **[GE-01] (Entregable de `M1-B`)** Elección del algoritmo de hash canónico de estado (SHA-256 síncrono/portable en TS puro vs. hash rápido determinista de 64/128 bits). `GR-12` exige que sea 100% determinista, síncrono sobre el estado lógico puro (sin datos visuales) y eficiente para ejecutarse tras cada movimiento válido (`stepHashes`) y validar el hash final.
- **[GE-02] (Resuelto en política funcional por `GR-08`; compactación interna entregable de `M1-B`)** Política confirmada: `undo` ilimitado en modo normal (`reset` reinicia el contador mostrado) y tope configurable en modo competitivo (`maxUndoCount = 10` por defecto, idéntico en tiempo real), sin descontar movimientos en ningún modo. `M1-B` definirá la representación en memoria (deltas/checkpoints cada 25 movimientos) para sesiones largas en modo normal.
- **[GE-03] (Entregable de `M1-B`)** Esquema exacto de `EngineEvent[]` para transiciones recursivas anidadas (`entityId`, `fromSpaceId`, `toSpaceId`, `containerInstanceId`, lado de apertura, dirección y proyección ligera `MiniBoardView` para `MP-02`) sin acoplar estado visual al motor.
- **[GE-04] (Entregable de `M1-B`)** Límite exacto configurable `maxResolutionStepsPerMove` como salvaguarda adicional a la detección de ciclos por identificadores de estado (`GR-06`) y la profundidad configurable de contención (`16` por defecto en `GR-09`).
- **[GE-05] (Resuelto — coordinado con `API-05`)** Política de versionado tripartita definida en [API_CONTRACTS.md](./API_CONTRACTS.md): `levelSchemaVersion` entero incremental con *upcasters* encadenados sobre `level_versions` inmutables, `engineRulesVersion` en SemVer (`MAJOR.MINOR.PATCH`) y `replayFormatVersion` entero incremental.
- **[GE-06] (Fuera de MVP)** Soporte opcional de *hints* o detección automática de estado bloqueado (*deadlock*) — diferido fuera de MVP salvo confirmación futura.
