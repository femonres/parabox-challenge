# Plan Formal de Pruebas Unitarias, Determinismo, Seguridad y *Golden Fixtures* — `packages/game-engine`

> **Estado del documento (`M1-C` — Hito M1):** Plan documental completo y trazable de pruebas unitarias para el motor de puzzles recursivos, previo a la implementación de Fase 2.
>
> **Restricción absoluta de M1:** Este documento no contiene ni habilita archivos ejecutables `.ts`/`.test.ts`/`.json` ni instalación de dependencias; define la especificación exacta que `qa-engineer` y `game-engine-developer` implementarán en Vitest durante la Fase 2.

---

## 1. Referencias Normativas y Contratos Bajo Prueba

Este plan se deriva directamente de las reglas confirmadas, contratos y especificaciones técnicas vigentes:

- Reglas del juego confirmadas (`GR-01..GR-12` y 7 detalles de frontera): [GAME_RULES.md](../../docs/GAME_RULES.md)
- Especificación técnica formal del motor (`EC-01..EC-36`, `GE-01..GE-05`, §11): [GAME_ENGINE_DESIGN.md](../../docs/GAME_ENGINE_DESIGN.md)
- Contratos de API, `ReplayPayload` y versionado (`API-04`, `API-05`): [API_CONTRACTS.md](../../docs/API_CONTRACTS.md)
- Diseño multijugador y mini-tableros (`MP-01`, `MP-02`): [MULTIPLAYER_DESIGN.md](../../docs/MULTIPLAYER_DESIGN.md)
- Arquitectura unidireccional de módulos: [ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- Alcance del Hito M1: [M1-recursive-engine-research.md](../../docs/milestones/M1-recursive-engine-research.md)
- Gobernanza y requisitos de calidad: [AGENTS.md](../../AGENTS.md), [testing-requirements.md](../../.agents/rules/testing-requirements.md), [agent-file-ownership.md](../../.agents/rules/agent-file-ownership.md) y [SKILL.md](../../.agents/skills/quality-assurance/SKILL.md)

### 1.1 API Pública y Tipos Conceptuales Cubiertos

| Categoría | Símbolos cubiertos |
| :--- | :--- |
| **Funciones puras del motor** | `createInitialState`, `step`, `validateLevel`, `verifyReplay`, `computeStateHash`, `computeBoardHash`, `extractMiniBoardView`, `diffMiniBoardView` |
| **Tipos de entrada/estado** | `LevelDefinition`, `EngineModeConfig`, `EngineLimits`, `EngineState`, `EngineAction`, `StepResult`, `CreateInitialStateResult` |
| **Eventos y proyección** | `EngineEvent[]`, `RejectionReason`, `MiniBoardView`, `MiniBoardPatch`, `MiniBoardOptions` |
| **Replays y validación** | `ReplayPayload`, `ReplayCheckpoint`, `VerifyReplayOptions`, `ReplayVerificationResult`, `ReplayFailureReason`, `ValidationIssue`, `LevelValidationResult` |

---

## 2. Estructura Planificada de Suites Vitest (`tests/unit/game-engine/`)

La suite unitaria del motor se organizará en `tests/unit/game-engine/` por dominio funcional y de seguridad, ejecutándose con Vitest en modo estricto (sin DOM, sin red y sin `skip` injustificados):

```text
tests/unit/
  README.md                                   # Este documento (único artefacto en M1)
  game-engine/                                # Suites ejecutables a crear en Fase 2
    helpers/
      deterministic-prng.ts                   # PRNG con semilla fija (exclusivo del arnés de pruebas)
      deep-freeze.ts                          # Congelación recursiva de EngineState para validar inmutabilidad
      level-builders.ts                       # Fábricas mínimas deterministas de LevelDefinition
    fixtures/
      GF-01-basic-movement.fixture.json
      GF-02-recursive-entry.fixture.json
      GF-03-orthogonal-color-goals.fixture.json
      GF-04-recursive-exit-nested.fixture.json
      GF-05-shared-spaces-lifo.fixture.json
      GF-06-paradoxes-cycles-limits.fixture.json
      GF-07-modes-undo-reset.fixture.json
      GF-08-long-competitive-55moves.fixture.json
      GF-09-long-normal-reset-52moves.fixture.json
      GF-10-miniboard-projection.fixture.json
    movement.spec.ts                          # GR-01, GR-02: movimiento discreto, cadenas, sin pulling, SpecialTile MVP
    recursive-entry-exit.spec.ts              # GR-03, GR-04, §11a: entrada/salida, prioridad empuje, salidas encadenadas
    shared-spaces.spec.ts                     # GR-05, §11b: instancias múltiples, LIFO, movimiento externo, AMBIGUOUS_EXIT_STACK
    paradoxes-cycles.spec.ts                  # GR-06, GE-04: auto-contención válida, CYCLE_DETECTED, MAX_DEPTH/STEPS
    goals-progress.spec.ts                    # GR-07, GR-11: objetivos obligatorios/opcionales, color, progressBps
    history-undo-reset.spec.ts                # GR-08, GE-02: undo/reset normal vs competitivo, compactación y memoria
    hash-sha256.spec.ts                       # GE-01, GR-12: vectores NIST FIPS 180-4, staticDigest, stateHash, EC-32
    replays-anticheat.spec.ts                 # GR-12: round-trip + 16 códigos negativos ReplayFailureReason
    level-validator.spec.ts                   # GR-09: 7 reglas obligatorias, errores bloqueantes, 3 warnings y EC-34
    miniboard-view.spec.ts                    # MP-02: reconstrucción por patches, presupuesto de bytes y privacidad
    purity-fuzzing.spec.ts                    # Auditoría estática de pureza + fuzzing determinista con deepFreeze
    golden-fixtures.spec.ts                   # Ejecución y verificación integral de GF-01..GF-10
```

---

## 3. Matriz Completa de Trazabilidad 1:1 (`EC-01` a `EC-36`)

Cada escenario del catálogo `EC-01..EC-36` ([GAME_ENGINE_DESIGN.md §10](../../docs/GAME_ENGINE_DESIGN.md)) tiene una correspondencia trazable con suite Vitest, caso/fixture y aserciones verificables:

| ID | Categoría | Suite Vitest | Fixture / Caso | Precondición y Acción | Aserciones Deterministas Esperadas | Reglas |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `EC-01` | Movimiento | `movement.spec.ts` | `GF-01` / caso 1 | `Player` en `(1,1)`, `(2,1)` vacía; `move RIGHT` | `accepted: true`, `countsAsValidMove: true`, `Player` en `(2,1)`, `moveCount + 1`, `validMoveSeq + 1`; evento `entity_moved` (`stepDepth: 0`, `cause: "direct"`); `stateHash` actualizado | `GR-02`, `GR-08` |
| `EC-02` | Movimiento | `movement.spec.ts` | `GF-01` / caso 2 | `Player` frente a `Wall`; `move RIGHT` | `accepted: false`, `countsAsValidMove: false`, `nextState === state`, `moveCount` sin cambio, `stateHash === state.stateHash`; 1 × `action_rejected` (`BLOCKED_BY_WALL`) | `GR-02`, `GR-08` |
| `EC-03` | Movimiento | `movement.spec.ts` | `GF-01` / caso 3 | `Player` + 3 cajas en fila + celda vacía al final; `move RIGHT` | Las 4 entidades avanzan `+1`; **`moveCount + 1`** (no `+4`); 4 × `entity_moved` con `stepDepth` secuencial `0, 1, 2, 3` (`direct`, `pushed` × 3) | `GR-02`, `GR-08` |
| `EC-04` | Movimiento | `movement.spec.ts` | `GF-01` / caso 4 | Caja adyacente detrás de `Player`; `move RIGHT` alejándose | Solo `Player` avanza; la caja conserva su posición exacta (sin *pulling*); 1 × `entity_moved` | `GR-02` |
| `EC-05` | Movimiento | `movement.spec.ts` | `GF-01` / caso 5 | `Player` en borde `(0, y)` de `rootSpace`; `move LEFT` | `accepted: false`, `nextState === state`, no sale del universo; 1 × `action_rejected` (`BLOCKED_BY_BOUNDARY`) | `GR-04` |
| `EC-06` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 1 | Contenedor `B` con `openings.LEFT = true` y celda vacía detrás de `B`; `move RIGHT` hacia `B` | **Prioridad empuje:** `B` se desplaza `+1`; `Player` ocupa celda previa de `B` y **NO** entra (`containmentStack` sin cambios); 2 × `entity_moved` | `GR-03` |
| `EC-07` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 2 | Contenedor `B` bloqueado por `Wall`, `openings.LEFT = true`, celda central interior vacía `(0, (h-1)/2)`; `move RIGHT` | `Player` entra en `(0, (h-1)/2)` de `targetSpaceId`; `containmentStack` termina en `[I_B]`; `entered_box` (`entrySide: "LEFT"`, `newContainmentDepth: 1`, `cause: "direct"`) | `GR-03`, `GE-03` |
| `EC-08` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 3 | Contenedor `B` bloqueado por `Wall`, caja `C` en celda central interior `(0, cy)` con `(1, cy)` libre; `move RIGHT` | `C` se desplaza atómicamente a `(1, cy)` y `Player` entra a `(0, cy)`; eventos en orden causal: `entity_moved` (`C`, `pushed`) + `entered_box` (`Player`, `direct`) | `GR-03`, `GR-02` |
| `EC-09` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 4 | Contenedor `B` bloqueado, caja `C` en celda central interior contra `Wall` en `(1, cy)`; `move RIGHT` | Cancelación atómica: `accepted: false`, `nextState === state`, `Player`, `B` y `C` intactos, `moveCount` intacto; `action_rejected` (`BLOCKED_BY_WALL`) | `GR-03`, `GR-02` |
| `EC-10` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 5 | Contenedor `B` bloqueado, `openings.LEFT = false`; `move RIGHT` | Cancelación atómica: `accepted: false`, `nextState === state`; `action_rejected` (`OPENING_MISSING`) | `GR-03` |
| `EC-11` | Entrada | `recursive-entry-exit.spec.ts` | `GF-02` / caso 6 | Contenedor `B` (4 aperturas) bloqueado, caja `S` empujada contra `B`; `move RIGHT` | `S` entra en `B` (`S.containmentStack = [I_B]`); `Player` ocupa la celda previa de `S`; `entered_box` (`S`, `pushed`) + `entity_moved` (`Player`, `direct`) | `GR-03`, `GR-01` |
| `EC-12` | Color ortogonal | `goals-progress.spec.ts` | `GF-03` / caso 1 | `Container Box` roja y `Recursive Box` azul frente a `Colored Goal` rojo/azul | `Container Box` roja sobre `Colored Goal` rojo satisface (`goal_state_changed`, `satisfied: true`); `Recursive Box` azul sobre `Colored Goal` rojo **no** satisface | `GR-01`, `GR-07` |
| `EC-13` | Salida | `recursive-entry-exit.spec.ts` | `GF-04` / caso 1 | `Player` en borde central derecho `(w-1, cy)` de `B` (`openings.RIGHT = true`), `(B.x + 1, B.y)` libre; `move RIGHT` | `Player` sale a `(B.x + 1, B.y)` en espacio padre; *pop* de `I_B` en `containmentStack`; `exited_box` (`exitSide: "RIGHT"`, `newContainmentDepth: 0`) | `GR-04`, `GE-03` |
| `EC-14` | Salida | `recursive-entry-exit.spec.ts` | `GF-04` / caso 2 | `Player` en borde lateral no central `(w-1, 0)` de espacio `5×5`; `move RIGHT` | Cancelación atómica: solo `(4, 2)` permite salida; `action_rejected` (`OPENING_NOT_CENTERED_OR_EVEN_SIDE`) | `GR-03`, `GR-04` |
| `EC-15` | Salida | `recursive-entry-exit.spec.ts` | `GF-04` / caso 3 | `Player` en borde central derecho de `B`, `B.openings.RIGHT = false`; `move RIGHT` | Cancelación atómica; `action_rejected` (`OPENING_MISSING`) | `GR-04` |
| `EC-16` | Salida | `recursive-entry-exit.spec.ts` | `GF-04` / caso 4 | `Player` en borde central derecho de `B`, `Wall` en `(B.x + 1, B.y)`; `move RIGHT` | Cancelación atómica; `action_rejected` (`BLOCKED_BY_WALL`) | `GR-04` |
| `EC-17` | Salida / Empuje exterior | `recursive-entry-exit.spec.ts` | `GF-04` / casos 5 y 6 | `Player` sale de `B` hacia `(B.x + 1, B.y)` ocupada por caja `C` (subcaso A: `(B.x + 2, B.y)` libre; subcaso B: `Wall` en `(B.x + 2, B.y)`); `move RIGHT` | **Subcaso A (§11a):** `C` se empuja atómicamente a `(B.x + 2, B.y)` y `Player` sale a `(B.x + 1, B.y)` con *pop* de `I_B`; eventos `entity_moved` (`C`, `pushed`) + `exited_box` (`Player`). **Subcaso B:** cancelación atómica (`nextState === state`, `action_rejected` `BLOCKED_BY_WALL`) | `GR-04`, §11(a) |
| `EC-18` | Espacio compartido | `shared-spaces.spec.ts` | `GF-05` / caso 1 | `I_1` e `I_2` referencian `S_shared`; `Player` entra por `I_1`, empuja caja `C`, y sale | Cambio de posición de `C` dentro de `S_shared` es único y visible en ambas referencias (`I_1`, `I_2`); al salir, `Player` emerge junto a **`I_1`** (LIFO del stack); `exited_box` (`containerInstanceId: I_1`) | `GR-04`, `GR-05` |
| `EC-19` | Espacio compartido | `shared-spaces.spec.ts` | `GF-05` / caso 2 | `I_1` e `I_2` referencian `S_shared`; `I_1` es desplazada de `(2,2)` a `(4,2)` mientras `Player` (`stack: [I_1]`) está dentro; `Player` sale | `Player` sale a la celda adyacente a la **nueva** posición `(4,2)` de `I_1` (no a `(2,2)`); `exited_box` (`containerInstanceId: I_1`) | `GR-04`, `GR-05` |
| `EC-20` | Espacio compartido | `shared-spaces.spec.ts` | `GF-05` / caso 3 | `Player` (`stack: [I_1]`) empuja caja `C` (con `initialContainmentStack: [I_2]`) hacia la salida `RIGHT` de `S_shared` | `C` sale por **`I_2`** (consumiendo su propio stack `[I_2]` -> `[]`), mientras `Player` permanece en `S_shared` conservando `[I_1]`; eventos `exited_box` (`C`, `I_2`) + `entity_moved` (`Player`) | `GR-04`, `GR-05` |
| `EC-21` | Espacio compartido / Stack vacío | `shared-spaces.spec.ts` + `level-validator.spec.ts` | `GF-05` / caso 4 | Entidad nace dentro de `S_shared` (`>= 2` refs) **sin** `initialContainmentStack` e intenta salir (`move RIGHT`) | **§11b:** `validateLevel` retorna `valid: true` con *warning* **`SHARED_SPACE_SPAWN_WITHOUT_STACK`**; en runtime, `step` rechaza atómicamente con `action_rejected` (`AMBIGUOUS_EXIT_STACK`), `nextState === state` (nunca elige clon arbitrario) | `GR-04`, `GR-05`, §11(b) |
| `EC-22` | Salida anidada | `recursive-entry-exit.spec.ts` | `GF-04` / caso 7 | `B` está en el borde `RIGHT` de `A` alineado con apertura `RIGHT` de `A`; `Player` en borde central derecho de `B` con stack `[I_A, I_B]`; `move RIGHT` | Salida encadenada `B -> A -> root`: *pop* LIFO de `I_B` y luego `I_A` (`containmentStack: []`), `Player` aterriza junto a `A` en `root`; **2 × `exited_box` secuenciales** (`I_B -> A` con `newContainmentDepth: 1`, luego `I_A -> root` con `newContainmentDepth: 0`) | `GR-04`, `GE-03` |
| `EC-23` | Paradoja válida | `paradoxes-cycles.spec.ts` | `GF-06` / caso 1 | `Recursive Box R` en `S_R` apunta a `S_R`, bloqueada contra `Wall`; `Player` `move RIGHT` hacia `R` | `Player` entra en `(0, cy)` de `S_R` con stack `[I_R]` en 1 paso sin bucle; `entered_box` (`fromSpaceId === toSpaceId === S_R`) | `GR-06` |
| `EC-24` | Paradoja / Ciclo | `paradoxes-cycles.spec.ts` | `GF-06` / caso 2 | Cadena circular de empuje (`A` bloqueado -> empuje entra en `B` -> empuja `A` en la misma `(spaceId, x, y, dir)`) | Cancelación atómica: `accepted: false`, `nextState === state`, `moveCount` intacto; `action_rejected` (`CYCLE_DETECTED`) | `GR-06`, `GR-02` |
| `EC-25` | Acotación profundidad | `paradoxes-cycles.spec.ts` | `GF-06` / caso 3 | `Player` entra 16 veces seguidas en `Recursive Box` (`stack.length === 16`); intento de entrada #17 | Entradas #1..16 aceptadas; entrada #17 rechazada atómicamente con `action_rejected` (`MAX_DEPTH_EXCEEDED`); stack permanece en longitud `16` | `GR-09`, `GR-06` |
| `EC-26` | Acotación pasos | `paradoxes-cycles.spec.ts` | `GF-06` / caso 4 | Cadena compleja acíclica con `limits.maxResolutionStepsPerMove = 8` que requiere `> 8` resoluciones; `move RIGHT` | Cancelación atómica sin lanzar excepción ni colgarse; `action_rejected` (`MAX_RESOLUTION_STEPS_EXCEEDED`), `nextState === state` | `GE-04`, `GR-06` |
| `EC-27` | Victoria y progreso | `goals-progress.spec.ts` | `GF-03` / caso 2 | 2 objetivos obligatorios (`Box Goal` externo + `Colored Goal` anidado) + 1 objetivo opcional | Al cubrir 1 obligatorio: `progressBps = 5000`, `status = "playing"`. Al cubrir el 2.º obligatorio (opcional libre): `progressBps = 10000`, `status = "solved"`, `goal_state_changed` + `level_solved` | `GR-07`, `GR-11` |
| `EC-28` | Historial `normal` | `history-undo-reset.spec.ts` | `GF-07` / caso 1 | Modo `"normal"`: 15 `move` válidos -> 15 `undo` -> `undo` #16 -> `reset` | Los 15 `undo` restauran tableros previos manteniendo `moveCount = 15` (`undo_applied`); `undo` #16 rechazado (`NOTHING_TO_UNDO`); `reset` restaura estado inicial y deja `moveCount = 0`, `undoCount = 0` (`reset_applied`) | `GR-08` |
| `EC-29` | Historial `competitive` | `history-undo-reset.spec.ts` | `GF-07` / caso 2 + `GF-08` | Modo `"competitive"` (`maxUndoCount = 10` y variante `3`): 12 `move` -> `maxUndoCount` `undo` -> `undo` extra -> `reset` | `undo` dentro del límite aceptado (`moveCount` se mantiene en `12`); `undo` adicional rechazado (`UNDO_LIMIT_REACHED`); `reset` restaura tablero pero **conserva `moveCount` y `undoCount` acumulados** (`reset_applied`) | `GR-08`, `GR-11` |
| `EC-30` | Replay round-trip | `replays-anticheat.spec.ts` + `golden-fixtures.spec.ts` | `GF-08` / caso 1 | Nivel resuelto con `>= 30` movimientos válidos (y caso largo `>= 50` con 2 checkpoints y 2 `undo` en competitivo) | `verifyReplay(level, replay, { expectedModeConfig })` retorna `valid: true`, `solved: true`, todos los `stepHashes` validados y checkpoints en `moveSeq = 25, 50` validados | `GR-12`, `GE-01` |
| `EC-31` | Replay manipulado | `replays-anticheat.spec.ts` | `GF-08` / negativos | Alterar `stepHashes[11]`, `checkpoints[0].stateHash`, `initialStateHash` o `finalStateHash` | `verifyReplay` retorna `valid: false` con código exacto (`STEP_HASH_MISMATCH`, `CHECKPOINT_MISMATCH`, `INITIAL_HASH_MISMATCH`, `FINAL_HASH_MISMATCH`) | `GR-12` |
| `EC-32` | Determinismo visual | `hash-sha256.spec.ts` | `GF-07` / hash puro | Ejecutar misma secuencia inyectando distintos `executionTimeMs`, `title`, `category`, `defaultTimeLimitMs`, `maxUndoCount` | `stateHash` SHA-256 bit a bit idéntico en toda la secuencia (en `createInitialState` y cada `step`) | `GR-12`, `GE-01` |
| `EC-33` | Validación `GR-09` | `level-validator.spec.ts` | Reglas 1..6 | Niveles inválidos: 0/2 jugadores, `spaceId` colgante, ID duplicado, apertura en lado par (`4×5` con `UP`), 0 obligatorios, profundidad acíclica `17`, `33×10`, `257` entidades en espacio | `validateLevel` retorna `valid: false`, `errors.length >= 1` con `rule` exacto (`1..6`) y código específico (`PLAYER_COUNT_INVALID`, `INVALID_SPACE_REFERENCE`, `DUPLICATE_ID`, `EVEN_SIDE_WITH_OPENING`, `NO_REQUIRED_GOALS`, etc.) | `GR-09`, `GR-03` |
| `EC-34` | Validación ciclo válido | `level-validator.spec.ts` | `GF-06` / validación | Nivel con ciclo estructural `A <-> B` y profundidad acíclica `<= 16` | `validateLevel` retorna `valid: true`, `errors: []`, y `metrics.cyclicSpaceIds` contiene `A` y `B` (no bloquea publicación) | `GR-06`, `GR-09` |
| `EC-35` | Mini-tablero `MP-02` | `miniboard-view.spec.ts` | `GF-10` | Sala de 8 jugadores; jugador dentro de `S_1`, movimientos dentro y cambio de profundidad/espacio | `extractMiniBoardView` emite `activeSpaceIndex` de `S_1` y tuplas `[entityIndex, x, y]`; `diffMiniBoardView` emite `MiniBoardPatch` compacto sin entidades inalteradas, `MiniBoardView` completo si cambia espacio/profundidad/`parentContainerIndex`, y `null` si no hubo cambio | `MP-01`, `MP-02` |
| `EC-36` | `Special Tile` MVP | `movement.spec.ts` | `GF-01` / caso 6 | Nivel incluye `specialTiles` con `tileType` placeholder y `config` arbitraria | `createInitialState` carga sin error; `Player` y cajas pisan/cruzan la celda con comportamiento no-op determinista y `staticDigest` incluye canónicamente `specialTiles` | `GR-01` |

---

## 4. Catálogo de *Golden Fixtures* (`GF-01` a `GF-10`)

### 4.1 Formato Estándar de Fixture JSON Versionado

Todos los archivos bajo `tests/unit/game-engine/fixtures/*.fixture.json` comparten este contrato conceptual versionado para garantizar portabilidad, revisión visual y compatibilidad entre `tests/unit/` y futuras herramientas de generación en Fase 2:

```json
{
  "fixtureFormatVersion": 1,
  "fixtureId": "GF-08",
  "title": "Competitivo largo >= 55 movimientos con 2 checkpoints, undo y reset",
  "coveredScenarios": ["EC-29", "EC-30", "EC-31"],
  "level": {
    "levelId": "lvl-gf-08",
    "levelSchemaVersion": 1,
    "title": "Fixture GF-08",
    "category": "competitive",
    "solvabilityStatus": "verified",
    "defaultTimeLimitMs": 180000,
    "rootSpaceId": "root",
    "spaces": ["..."],
    "entities": ["..."]
  },
  "modeConfig": {
    "mode": "competitive",
    "maxUndoCount": 10
  },
  "expectedWarnings": [],
  "initialStateHash": "<64-char sha256 hex>",
  "inputs": [
    { "type": "move", "direction": "RIGHT" },
    { "type": "undo" },
    { "type": "reset" }
  ],
  "expectedStepEvents": [
    { "inputIndex": 0, "accepted": true, "countsAsValidMove": true, "eventTypes": ["entity_moved"] }
  ],
  "stepHashes": ["<64-char sha256 hex por cada move válido>"],
  "checkpoints": [
    {
      "moveSeq": 25,
      "moveCount": 25,
      "undoCount": 2,
      "stateHash": "<64-char sha256 hex>",
      "entitiesSnapshot": [
        { "entityId": "box-1", "spaceId": "root", "x": 4, "y": 2, "containmentStack": [] }
      ]
    },
    {
      "moveSeq": 50,
      "moveCount": 50,
      "undoCount": 3,
      "stateHash": "<64-char sha256 hex>",
      "entitiesSnapshot": ["..."]
    }
  ],
  "finalResult": {
    "solved": true,
    "status": "solved",
    "finalStateHash": "<64-char sha256 hex>"
  },
  "moveCount": 55,
  "undoCount": 3,
  "progressBps": 10000,
  "replayPayload": {
    "replayFormatVersion": 1,
    "levelId": "lvl-gf-08",
    "levelSchemaVersion": 1,
    "engineRulesVersion": "1.0.0",
    "modeConfig": { "mode": "competitive", "maxUndoCount": 10 },
    "initialStateHash": "<64-char sha256 hex>",
    "inputs": ["<solo acciones aceptadas>"],
    "stepHashes": ["<55 hashes>"],
    "checkpoints": ["<2 checkpoints: moveSeq 25 y 50>"],
    "finalResult": { "solved": true, "status": "solved", "finalStateHash": "<64-char sha256 hex>" },
    "moveCount": 55,
    "undoCount": 3,
    "executionTimeMs": 12450
  }
}
```

> **Invariantes del arnés sobre cada fixture `GF-*`:**
> 1. `validateLevel(fixture.level)` debe coincidir con `valid: true` y `expectedWarnings`.
> 2. La ejecución paso a paso con `createInitialState` + `step` debe reproducir exactamente `initialStateHash`, los eventos esperados, cada `stepHashes[k]`, los `checkpoints` en cada múltiplo de `25` movimientos válidos, `moveCount`, `undoCount`, `progressBps` y `finalResult.finalStateHash`.
> 3. `verifyReplay(fixture.level, fixture.replayPayload, { expectedModeConfig: fixture.modeConfig })` debe retornar `valid: true`.
> 4. Cuando la tabla indica acciones rechazadas dentro de un subcaso unitario (p. ej. `EC-02`, `EC-09`, `EC-26`), el `replayPayload` canónico del fixture contiene únicamente las acciones **aceptadas** (`ReplayPayload.inputs`), mientras la suite unitaria verifica los rechazos sin mutar el estado ni contaminar `stepHashes`.

### 4.2 Listado Detallado de *Golden Fixtures* (`GF-01` a `GF-10`)

| Fixture | Título y Propósito | Escenarios Cubiertos | Modo y Métricas Clave | Checkpoints (`c/25`) |
| :--- | :--- | :--- | :--- | :--- |
| **`GF-01`** | Movimiento base, empuje en cadena (3 cajas), anti-*pulling* y `SpecialTile` no-op | `EC-01..EC-05`, `EC-36` | `normal`, `moveCount: 8`, `undoCount: 0`, `progressBps: 10000` | `0` (`< 25` movs) |
| **`GF-02`** | Entrada recursiva, prioridad empuje-antes-de-entrar y empuje de caja interior en apertura | `EC-06..EC-11` | `normal`, `moveCount: 11`, `undoCount: 0`, `progressBps: 10000` | `0` |
| **`GF-03`** | Composición ortogonal de color en contenedores/recursivas y progreso parcial/total con objetivo opcional | `EC-12`, `EC-27` | `competitive`, `moveCount: 9`, `undoCount: 0`, `progressBps: 10000` | `0` |
| **`GF-04`** | Salida recursiva, simetría de empuje atómico exterior (§11a) y doble salida encadenada (`B -> A -> root`) | `EC-13..EC-17`, `EC-22` | `normal`, `moveCount: 14`, `undoCount: 0`, `progressBps: 10000` | `0` |
| **`GF-05`** | Espacios compartidos (`I_1`, `I_2`), desplazamiento externo de contenedor, stack propio de caja y spawn sin stack (§11b) | `EC-18..EC-21` | `normal`, `expectedWarnings: ["SHARED_SPACE_SPAWN_WITHOUT_STACK"]`, `moveCount: 12`, `progressBps: 10000` | `0` |
| **`GF-06`** | Paradojas válidas (auto-contención y ciclo mutuo `A <-> B`), detección de ciclos y límites de seguridad | `EC-23..EC-26`, `EC-34` | `normal`, `moveCount: 10`, `undoCount: 0`, `progressBps: 10000` | `0` |
| **`GF-07`** | Reglas de `undo`/`reset` en `normal` vs. `competitive` e invarianza de hash ante metadatos visuales | `EC-28`, `EC-29`, `EC-32` | Dos variantes sobre el mismo nivel (`normal`: 15 movs + 15 undo + reset -> `0/0`; `competitive`: 12 movs + 10 undo + reset -> `12/10`) | `0` |
| **`GF-08`** | **Fixture largo competitivo (`>= 50` movimientos válidos):** 55 `move` válidos combinando 3 `undo` y 1 `reset` intermedio en modo `"competitive"` (`maxUndoCount: 10`) | `EC-29`, `EC-30`, `EC-31` | `competitive`, `inputs.length: 59` (55 `move` + 3 `undo` + 1 `reset`), **`moveCount: 55`**, `undoCount: 3`, `stepHashes.length: 55`, `progressBps: 10000` | **`2` checkpoints** (`moveSeq: 25` con `moveCount: 25`, y `moveSeq: 50` tras `reset` manteniendo `moveCount: 50`) |
| **`GF-09`** | **Fixture largo normal con `reset` (`>= 50` movimientos válidos):** 14 `move` -> `reset` -> 38 `move` resolutivos en modo `"normal"` | `GR-08`, `GR-12` (invariante `validMoveSeq` vs `moveCount` en §7.3) | `normal`, `inputs.length: 53` (52 `move` + 1 `reset`), **`validMoveSeq: 52`**, **`moveCount: 38`** (reiniciado tras `reset`), `undoCount: 0`, `stepHashes.length: 52`, `progressBps: 10000` | **`2` checkpoints** (`moveSeq: 25` con `moveCount: 11`, y `moveSeq: 50` con `moveCount: 36`) |
| **`GF-10`** | Proyección compacta `MiniBoardView` / `diffMiniBoardView` con transiciones entre espacios y auto-contención | `EC-35`, `MP-02` | `competitive`, `moveCount: 10`, `undoCount: 0`, `progressBps: 10000` | `0` |

---

## 5. Plan de Verificación de Hash Canónico, Determinismo y Replays (`GR-12`, `GE-01`)

### 5.1 Vectores Oficiales NIST FIPS 180-4 para SHA-256 Síncrono Puro (`hash-sha256.spec.ts`)

La implementación pura en TypeScript (sin `node:crypto` ni Web Crypto) debe igualar exactamente los siguientes 8 vectores verificados (incluyendo fronteras de relleno de bloque de 512 bits en `55`, `56` y `64` bytes y UTF-8 multibyte):

| Vector | Entrada | Bytes UTF-8 | Digest SHA-256 esperado (hex minúsculas, 64 chars) |
| :--- | :--- | :---: | :--- |
| Vacío | `""` | `0` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| Corto NIST | `"abc"` | `3` | `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad` |
| Borde 1 bloque | `"a".repeat(55)` | `55` | `9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318` |
| Borde 2 bloques NIST | `"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"` | `56` | `248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1` |
| Bloque exacto | `"a".repeat(64)` | `64` | `ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb` |
| Multi-bloque NIST | `"abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu"` | `112` | `cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1` |
| Stress NIST 1M | `"a".repeat(1_000_000)` | `1000000` | `cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0` |
| UTF-8 multibyte | `"parabox-π-📦-ñ"` | `18` | `25dcbcc9676428de8dff0717057cc75b7dad3d9f13b5e19f0ba52235e1a6e05c` |

### 5.2 Invariantes de Hash Lógico y Paridad Multiplataforma

1. **Invariante universal tras toda acción (`step`):** tanto tras `createInitialState` como tras **cualquier** `step(state, action)` (`move` aceptado, `move` rechazado, `undo`, `reset`), se verifica `res.nextState.stateHash === computeStateHash(res.nextState)` y `res.stateHash === res.nextState.stateHash`, con formato `/^[0-9a-f]{64}$/`.
2. **Recomputación obligatoria en `undo` y `reset`:** comprobar que `undo` conserva `moveCount`, incrementa `undoCount`, produce un `stateHash` distinto al del estado previo al movimiento original (porque cambió `undoCount`), y simultáneamente `computeBoardHash(stateAfterUndo) === computeBoardHash(stateBeforeMove)`. Análogamente, tras `reset`, `computeBoardHash(stateAfterReset) === computeBoardHash(initialState)`.
3. **Determinismo visual y de metadatos (`EC-32`):** mutar `title`, `category`, `solvabilityStatus`, `defaultTimeLimitMs`, `executionTimeMs` o inyectar propiedades externas en objetos de entrada (p. ej. metadatos de cámara/zoom) no altera `stateHash` ni `stepHashes`.
4. **Ordenamiento binario e inyectividad:** probar niveles con IDs Unicode/mayúsculas/guiones (`"Z"`, `"a"`, `"_1"`, `"space|1"`, `"space\"1"`) verificando que no se usa `localeCompare` y que tuplas JSON previenen colisiones de delimitadores (`"a|b"` + `"c"` vs `"a"` + `"b|c"`).
5. **Paridad Windows / macOS / Linux:** la matriz CI ejecuta `hash-sha256.spec.ts` y `golden-fixtures.spec.ts` en los 3 sistemas operativos contra los mismos digests fijados en los JSON de `fixtures/`.

### 5.3 Matriz Negativa de `verifyReplay(level, replay, options?)` — Los 16 Códigos de `ReplayFailureReason`

En `replays-anticheat.spec.ts`, partiendo de `GF-08` (y un nivel inválido para `INVALID_LEVEL`), cada mutación aislada debe producir `valid: false` y el código exacto de `ReplayFailureReason`:

| # | `ReplayFailureReason` | Paso (§7.4) | Manipulación / Caso Negativo | Campos Diagnósticos Verificados |
| :-: | :--- | :---: | :--- | :--- |
| 1 | `UNSUPPORTED_REPLAY_FORMAT` | 1 | `replayFormatVersion: 99` (o `0`) | `reason: "UNSUPPORTED_REPLAY_FORMAT"` |
| 2 | `INCOMPATIBLE_ENGINE_VERSION` | 2 | `engineRulesVersion: "2.0.0"` (cambio de `MAJOR`) o formato SemVer inválido | `reason: "INCOMPATIBLE_ENGINE_VERSION"` |
| 3 | `LEVEL_MISMATCH` | 3 | `replay.levelId` distinto a `level.levelId` o `replay.levelSchemaVersion !== level.levelSchemaVersion` | `reason: "LEVEL_MISMATCH"` |
| 4 | `INPUT_LIMIT_EXCEEDED` | 4 | `replay.inputs.length > options.maxInputs` (ej. `maxInputs: 50` contra 59 inputs) | `reason: "INPUT_LIMIT_EXCEEDED"` |
| 5 | `INVALID_CHECKPOINT_SCHEDULE` | 5 | `checkpoints[0].moveSeq` alterado de `25` a `24` (o duplicado / desordenado) | `reason: "INVALID_CHECKPOINT_SCHEDULE"` |
| 6 | **`MODE_CONFIG_MISMATCH`** | 6 | **Anti-cheat:** `options.expectedModeConfig = { mode: "competitive", maxUndoCount: 10 }` y el cliente envía `replay.modeConfig = { mode: "normal" }` o `{ mode: "competitive", maxUndoCount: 99 }` | `reason: "MODE_CONFIG_MISMATCH"` (rechazado antes de simular) |
| 7 | `INVALID_LEVEL` | 7 | `level` pasado a `verifyReplay` viola reglas `GR-09` (ej. 0 jugadores) | `reason: "INVALID_LEVEL"` |
| 8 | `INITIAL_HASH_MISMATCH` | 8 | Alterar 1 carácter hex de `replay.initialStateHash` | `reason: "INITIAL_HASH_MISMATCH"`, `expectedHash`, `actualHash` |
| 9 | `INVALID_INPUT_IN_REPLAY` | 9 | Insertar un `move` contra `Wall` o un `undo` #11 en competitivo en `inputs[i]` | `reason: "INVALID_INPUT_IN_REPLAY"`, `failedInputIndex: i`, `rejectedReason` |
| 10 | `STEP_HASH_MISMATCH` | 9 | Alterar `replay.stepHashes[11]` | `reason: "STEP_HASH_MISMATCH"`, `failedMoveSeq: 12`, `expectedHash`, `actualHash` |
| 11 | `CHECKPOINT_MISMATCH` | 9 | Alterar `checkpoints[0].stateHash`, `checkpoints[0].moveCount` o una coordenada en `checkpoints[0].entitiesSnapshot` | `reason: "CHECKPOINT_MISMATCH"`, `failedMoveSeq: 25` |
| 12 | `STEP_HASH_COUNT_MISMATCH` | 10 | Truncar o añadir un hash extra al final de `replay.stepHashes` | `reason: "STEP_HASH_COUNT_MISMATCH"` |
| 13 | `CHECKPOINT_COUNT_MISMATCH` | 10 | Omitir `checkpoints[1]` (`moveSeq: 50`) cuando `validMoveSeq = 55` | `reason: "CHECKPOINT_COUNT_MISMATCH"` |
| 14 | `COUNTER_MISMATCH` | 10 | Falsificar `replay.moveCount` (ej. reportar `10` en lugar de `55`) o `replay.undoCount` | `reason: "COUNTER_MISMATCH"` |
| 15 | `FINAL_STATUS_MISMATCH` | 10 | Falsificar `replay.finalResult.solved = true` / `status = "solved"` cuando la secuencia no resuelve el nivel | `reason: "FINAL_STATUS_MISMATCH"` |
| 16 | `FINAL_HASH_MISMATCH` | 10 | Alterar `replay.finalResult.finalStateHash` manteniendo válido todo lo demás | `reason: "FINAL_HASH_MISMATCH"`, `expectedHash`, `actualHash` |

---

## 6. Plan de Pruebas del Validador Estructural y Topológico (`GR-09`)

En `level-validator.spec.ts` se cubren las **7 reglas obligatorias**, sus errores bloqueantes, límites configurables, ciclos válidos (`EC-34`) y los **3 *warnings* explícitos**:

| Regla | Qué se valida en `validateLevel(level, limits?)` | Códigos de `error` bloqueante (`severity: "error"`) | *Warnings* (`severity: "warning"`) y casos aceptados |
| :---: | :--- | :--- | :--- |
| **1** | Existencia de exactamente 1 `player`, dentro de límites y fuera de `Wall` | `PLAYER_COUNT_INVALID` (`0` o `2` jugadores), jugador fuera de rango o sobre muro | — |
| **2** | Referencias válidas: `rootSpaceId`, `entity.spaceId`, `targetSpaceId` y `instanceId` en `initialContainmentStack` | `INVALID_SPACE_REFERENCE` (p. ej. `spaceId` colgante o `instanceId` inexistente en stack inicial) | — |
| **3** | Unicidad de `spaceId`, `entityId`, `instanceId`, `goalId`, `tileId`; cero muros fuera de límites/duplicados; cero entidades solapadas o sobre muro | `DUPLICATE_ID` y códigos de colisión/fuera de límites de entidades o muros | — |
| **4** | `1..4` aperturas activas; lados con apertura deben tener longitud impar (`width % 2 === 1` para `UP`/`DOWN`, `height % 2 === 1` para `LEFT`/`RIGHT`) | `OPENING_COUNT_INVALID` (`0` aperturas), `EVEN_SIDE_WITH_OPENING` (ej. `4×5` con apertura `UP` o `5×4` con apertura `LEFT`) | **`OPENING_BLOCKED_BY_WALL`** (celda central interior de la apertura contiene `Wall`; `valid: true`) |
| **5** | Al menos 1 objetivo `required: true`; coordenadas válidas sin muro; coherencia `kind`/`requiredColor`; al menos una entidad compatible; cero objetivos obligatorios excluyentes en la misma celda | `NO_REQUIRED_GOALS`, `MISSING_GOAL_COLOR` (`colored` sin color), color no-null en `box`/`player`, sin entidad compatible, colisión de objetivos obligatorios excluyentes | Objetivos `required: false` aceptados sin error cuando existe `>= 1` obligatorio |
| **6** | Límites `EngineLimits` (`maxGridWidth=32`, `maxGridHeight=32`, `maxSpaces=64`, `maxContainmentDepth=16`, `maxEntitiesPerSpace=256`, `maxReferencesPerSpace=null`, `maxResolutionStepsPerMove=1024`), sobrescribibles por `limits`; DFS acíclico por camino simple; coherencia de cadena `initialContainmentStack` (`stack[k].targetSpaceId === stack[k+1].spaceId`) | Exceso en `33×10`, `65` espacios, `257` entidades en un espacio, profundidad acíclica `17`, `initialContainmentStack` > profundidad o cadena rota (`stack[k]` no apunta al espacio de `stack[k+1]`) | **`SHARED_SPACE_SPAWN_WITHOUT_STACK`** (entidad nace en `S_shared` con `>= 2` refs sin `initialContainmentStack`); **`EC-34`:** ciclo `A <-> B` con profundidad acíclica `<= 16` retorna `valid: true` y lista `A`, `B` en `metrics.cyclicSpaceIds` |
| **7** | Compilación inicial, cálculo de `staticDigest`/`stateHash` y *dry-run* de `step` en las 4 direcciones sobre copias aisladas sin excepciones | `DRY_RUN_FAILED` (si una invariante interna fallase durante el *dry-run*) | **`ALREADY_SOLVED_AT_START`** (nivel ya resuelto en estado inicial; `valid: true`) |

---

## 7. Plan de Pruebas de `MiniBoardView` (`MP-02`), Rendimiento y Compactación (`GE-02`)

### 7.1 `MiniBoardView` y `diffMiniBoardView` (`miniboard-view.spec.ts`, `EC-35`)

1. **Proyección focal (`player_space` y `root_space`):** `extractMiniBoardView(state)` proyecta únicamente las entidades ubicadas en `activeSpaceIndex`, ordenadas determinísticamente con tuplas `[entityIndex, x, y]`, junto con `playerDepth`, `parentContainerIndex`, `progressBps`, `moveCount`, `undoCount` y `status`.
2. **Reconstrucción fiel mediante *patches*:** dada una secuencia larga de movimientos (`GF-10`), reconstruir la vista del oponente partiendo de `view_0 = extractMiniBoardView(s_0)` y aplicando secuencialmente `patch_k = diffMiniBoardView(view_{k-1}, view_k)` debe producir en todo paso `k` un estado idéntico a `extractMiniBoardView(s_k)`.
3. **Disparadores de snapshot completo vs. `MiniBoardPatch` vs. `null`:**
   - Movimiento dentro del mismo espacio y profundidad -> retorna `MiniBoardPatch` conteniendo solo `updated` y `removedEntityIndices`.
   - Cambio de `activeSpaceIndex` (entrada/salida de caja), cambio de `playerDepth` (incluyendo **auto-contención** donde `activeSpaceIndex` permanece igual en `S_R` pero `playerDepth` pasa de `0` a `1` o de `1` a `2`) o cambio de `parentContainerIndex` -> `diffMiniBoardView` retorna **`MiniBoardView` completo** (nunca `MiniBoardPatch`).
   - Acción rechazada o estado idéntico -> `diffMiniBoardView` retorna **`null`**.
4. **Presupuesto de tamaño de red (`MP-02`):** sobre un nivel representativo con `12` entidades en el espacio activo, `JSON.stringify(miniBoardView).length` se valida dentro del rango esperado (`~45–95 bytes` objetivo, verificando cota dura `<= 150 bytes`) y `JSON.stringify(miniBoardPatch).length` para 1–2 entidades movidas dentro de `~20–35 bytes` (cota dura `<= 80 bytes`), confirmando escalabilidad para salas de 8 jugadores (7 oponentes).
5. **Privacidad competitiva:** verificar que ni `MiniBoardView` ni `MiniBoardPatch` exponen `undoHead`, `inputs`, ni posiciones de entidades fuera del espacio focal.

### 7.2 Compactación en Memoria y Complejidad (`history-undo-reset.spec.ts`, `GE-02`)

1. **Zero-copy de `CompiledStaticLevel`:** tras 1.000 movimientos, `undo` y `reset`, verificar `nextState.compiled === initialState.compiled` (identidad referencial estricta).
2. **Pila enlazada persistente `O(1)` en sesión larga (`normal`):** ejecutar `10.000` movimientos válidos en modo `"normal"` seguidos de `1.000` `undo`, midiendo:
   - Ausencia de crecimiento cuadrático en memoria (`heapUsed` delta acotado y lineal, en orden de pocos MB, muy por debajo del umbral de clonado completo).
   - Tiempo promedio por `step` y `undo` constante (`O(1)` sin degradación al crecer `validMoveSeq`).
3. **Retención acotada en modo `"competitive"`:** con `maxUndoCount = 10` y `500` movimientos válidos, la longitud máxima alcanzable de la lista enlazada `undoHead` desde la cabeza nunca supera `remainingUndos` (`<= 10`), y tras gastar los 10 `undo` (`remainingUndos = 0`) no retiene nodos innecesarios.

---

## 8. Plan de *Fuzzing* Determinista y Auditoría de Pureza / Inmutabilidad (`purity-fuzzing.spec.ts`)

### 8.1 *Fuzzing* Determinista con Semilla Fija

El arnés de pruebas implementa un PRNG puro con semilla fija (p. ej. Mulberry32 con semilla constante documentada por suite e impresa si falla un caso para reproducción exacta; **nunca** dentro de `packages/game-engine`):

1. **Generación de niveles y secuencias:** generar lotes reproducibles (p. ej. 100 semillas × 200 acciones aleatorias `{ move, undo, reset }`) cubriendo tableros pequeños con cajas sólidas, contenedores con 1–4 aperturas, espacios compartidos, auto-contención y ciclos mutuos.
2. **Inmutabilidad profunda (`deepFreeze`):** aplicar `deepFreeze(state)` antes de cada invocación a `step(state, action)` en modo estricto JS; cualquier intento accidental de mutar `state`, `entities`, `occupancyIndex`, `containmentStack` o `compiled` lanzará `TypeError` inmediato.
3. **Invariantes comprobadas en cada paso del *fuzzer*:**
   - Terminación garantizada y acotada por `maxResolutionStepsPerMove` (`1024`) y `maxContainmentDepth` (`16`), con cero excepciones no controladas.
   - Si `res.accepted === false`: `res.nextState === state`, `res.countsAsValidMove === false`, `res.stateHash === state.stateHash` y `res.events` contiene exactamente un `action_rejected`.
   - Coherencia estructural: `occupancyIndex` es biyectivo con `(e.spaceId, e.position.x, e.position.y)` de `entities`, todas las entidades están dentro de límites de su `spaceId` y fuera de `walls`.
   - `res.nextState.stateHash === computeStateHash(res.nextState)`.
   - Determinismo de replay: registrar todas las acciones aceptadas generadas por el *fuzzer*, construir un `ReplayPayload` válido y comprobar `verifyReplay(level, replay).valid === true`.

### 8.2 Auditoría Estática de Pureza (`packages/game-engine/src/**`)

Prueba automatizada de análisis léxico/AST ligero sobre los archivos fuente de `packages/game-engine/src/**` (ejecutada desde `tests/unit/game-engine/purity-fuzzing.spec.ts` leyendo el árbol fuente del paquete) que falla si detecta:

- Importaciones prohibidas: `react`, `phaser`, `@colyseus/*`, `node:fs`, `fs`, `node:net`, `net`, `node:http`, `http`, `https`, `node:crypto`, `crypto`, o referencias a `apps/*` / `packages/level-editor`.
- Globales de entorno o IO: `window`, `document`, `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `process.env`.
- Fuentes de no-determinismo: `Date.now`, `performance.now`, `Math.random`, `Intl.Collator`, `.localeCompare(`.

---

## 9. Criterios de Salida QA para Fase 2

Conforme a [testing-requirements.md](../../.agents/rules/testing-requirements.md), la entrega de `packages/game-engine` en Fase 2 solo recibirá aprobación de QA cuando se cumplan **todos** los puntos siguientes sin excepciones:

1. **Trazabilidad del 100%:** Los 36 escenarios `EC-01..EC-36`, las 7 reglas de `GR-09` (incluidos los 3 *warnings*), los 8 vectores SHA-256 NIST/UTF-8, los 16 códigos de `ReplayFailureReason` y los 10 *Golden Fixtures* (`GF-01..GF-10`) tienen pruebas automatizadas pasando.
2. **Integridad total:** Cero `test.skip`, `it.skip`, `describe.skip`, `it.todo` ni aserciones debilitadas o comentadas.
3. **Pureza e inmutabilidad verificadas:** Auditoría estática sin infracciones y suite de *fuzzing* determinista con `deepFreeze` pasando en verde.
4. **Presupuesto de red y memoria validado:** Pruebas de `MiniBoardView`/`diffMiniBoardView` (`MP-02`) y de sesión de `10.000` movimientos (`GE-02`) dentro de los límites documentados.
5. **Paridad multiplataforma en CI:** Ejecución verde completa de `pnpm --filter @parabox/game-engine test` (o comando raíz equivalente de Vitest) en **Windows, macOS y Linux** con reporte de salidas reales tras la última edición.
