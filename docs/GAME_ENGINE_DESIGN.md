# Diseño del Motor de Juego — `packages/game-engine`

> **Estado del documento (`v3.0.0` — Fase 4.6):** Especificación técnica formal vigente derivada de [GAME_RULES.md](./GAME_RULES.md), [ADR-0007](./ADR/0007-phase4-5-patricks-parabox-v2.md) y [ADR-0008](./ADR/0008-phase4-6-patricks-parabox-v3-rtt-difficulty-mobile.md). Las enmiendas normativas vigentes se detallan en la **Sección 14 (`v2.0.0`)** y la **Sección 15 (`v3.0.0` — Fase 4.6)** al final de este documento.

---

## 1. Objetivo y Alcance

Proveer un motor de puzzles recursivos **puro, determinista y portable** en TypeScript estricto que produzca exactamente los mismos estados, eventos y hashes en:

- Navegador (`apps/web`, para juego interactivo, editor y reproducción de replays).
- API HTTP (`apps/api`, Hono sobre Node.js, para validación autoritativa de soluciones asíncronas).
- Servidor multijugador (`apps/multiplayer`, Colyseus, para simulación autoritativa simultánea de 2 a 8 jugadores).

El motor es el único responsable de la lógica de dominio; `packages/game-engine` solo depende de `packages/shared` (ver [ARCHITECTURE.md](./ARCHITECTURE.md)).

---

## 2. Invariantes Obligatorios

1. **Cero efectos secundarios y cero IO:** Prohibido importar o invocar React, Phaser, DOM (`window`, `document`), módulos Node.js (`fs`, `net`, `http`, `node:crypto`), red (`fetch`), reloj del sistema (`Date.now()`, `performance.now()`) o aleatoriedad (`Math.random()`).
2. **Transición pura e inmutable:** `step(state, action)` retorna un nuevo `StepResult` sin mutar `state` ni ninguna de sus estructuras internas (las estructuras estáticas del nivel se comparten por referencia y solo se crean nuevos objetos en la rama modificada).
3. **Determinismo bit a bit entre plataformas:** Mismo `LevelDefinition` + mismo `EngineModeConfig` + misma secuencia de `EngineAction` = idéntico `EngineState`, idénticos `EngineEvent[]` e idéntico hash SHA-256 canónico en Windows, macOS y Linux (sin usar `localeCompare`, sin depender de orden de inserción no controlado ni de aritmética flotante no determinista).
4. **Atomicidad estricta (`GR-02`, `GR-06`):** Cada acción se planifica en un *overlay* transaccional aislado; si cualquier sub-operación falla por bloqueo, ciclo infinito, profundidad máxima o límite de resolución, se descarta el *overlay* completo y `nextState` conserva el mismo estado lógico y contador de movimientos que `state`.
5. **Acotación garantizada de ejecución (`GR-06`, `GR-09`, `GE-04`):** Toda resolución de empuje/entrada/salida y toda validación estructural están acotadas mediante detección de ciclos, límite configurable de profundidad de contención (`maxContainmentDepth`, defecto `16`) y límite configurable de iteraciones por movimiento (`maxResolutionStepsPerMove`, defecto `1024`).

---

## 3. Estructura Conceptual de Módulos

```text
packages/game-engine/
  src/
    model/        # Tipos inmutables, constantes, geometría de bordes/aperturas y EngineLimits
    hash/         # Serialización canónica inyectiva y SHA-256 síncrono puro en TS (GE-01)
    rules/        # Resolución atómica de empuje/entrada/salida, ciclos y evaluación de objetivos
    history/      # Pila persistente de UndoDelta, reset consciente de modo y compactación (GE-02)
    events/       # Emisión de EngineEvent[] y proyecciones compactas MiniBoardView (GE-03, MP-02)
    replay/       # Formato versionado ReplayPayload, grabador de checkpoints (c/25) y verifyReplay
    validation/   # Validador estructural y topológico configurable (7 reglas de GR-09)
    engine.ts     # API pública pura: createInitialState, step, extractMiniBoardView, etc.
```

---

## 4. Modelo de Dominio Inmutable y Tipos Conceptuales

### 4.1 Sistema de Coordenadas y Direcciones

- Cada espacio (`spaceId`) define una cuadrícula rectangular de `width` × `height` celdas indexadas desde `(0, 0)` en la esquina **superior izquierda**.
  - `x ∈ [0, width - 1]` crece hacia `RIGHT`.
  - `y ∈ [0, height - 1]` crece hacia `DOWN`.
- Vectores unitarios discretos (`GR-02`):

| `Direction` | `(dx, dy)` | Lado opuesto (`opposite`) | Dimensión que debe ser impar para apertura (`GR-03`) | Celda central de entrada al ingresar moviéndose en `dir` | Celda central de salida al moverse en `dir` |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `"UP"` | `(0, -1)` | `"DOWN"` | `targetSpace.width` | `((w - 1) / 2, h - 1)` *(borde `DOWN`)* | `((w - 1) / 2, 0)` *(borde `UP`)* |
| `"DOWN"` | `(0, +1)` | `"UP"` | `targetSpace.width` | `((w - 1) / 2, 0)` *(borde `UP`)* | `((w - 1) / 2, h - 1)` *(borde `DOWN`)* |
| `"LEFT"` | `(-1, 0)` | `"RIGHT"` | `targetSpace.height` | `(w - 1, (h - 1) / 2)` *(borde `RIGHT`)* | `(0, (h - 1) / 2)` *(borde `LEFT`)* |
| `"RIGHT"` | `(+1, 0)` | `"LEFT"` | `targetSpace.height` | `(0, (h - 1) / 2)` *(borde `LEFT`)* | `(w - 1, (h - 1) / 2)` *(borde `RIGHT`)* |

> **Regla de lado de entrada (`GR-03`):** Una entidad que se desplaza en dirección `dir` hacia una caja contenedora intenta entrar por el lado **`opposite(dir)`** de dicha caja. Por ejemplo, mover `RIGHT` hacia una caja exige `openings.LEFT === true` y deposita la entidad en el centro del borde `LEFT` interior (`(0, (h - 1) / 2)`). Al salir (`GR-04`), la entidad se desplaza hacia el borde `dir` interior, exige `openings[dir] === true` en la instancia padre y conserva la dirección `dir`.

### 4.2 Mapeo Exacto con las 10 Entidades/Casillas de `GR-01`

| Entidad (`GR-01`) | Representación en el modelo | Capa | Notas clave |
| :--- | :--- | :--- | :--- |
| `Player` | `kind: "player"` | Entidad móvil | Entidad espacial uniforme; puede entrar/salir de cajas y empujar. |
| `Solid Box` | `kind: "solid_box"`, `color: null` | Entidad móvil | Empujable; no contiene espacio. |
| `Colored Box` | `kind: "colored_box"`, `color: ColorId` | Entidad móvil | Empujable con color; no contiene espacio. |
| `Container Box` | `kind: "container_box"`, `instanceId`, `targetSpaceId`, `openings`, `color: ColorId \| null` | Entidad móvil | Referencia un `spaceId`; admite color ortogonal (`GR-01` §4.4). |
| `Recursive Box` | `kind: "recursive_box"`, `instanceId`, `targetSpaceId`, `openings`, `color: ColorId \| null` | Entidad móvil | Igual que `Container Box`, marcada semánticamente para auto-referencias/ciclos; admite color ortogonal (`GR-01`, `GR-06`). |
| `Wall` | `walls` (coordenadas estáticas del espacio) | Capa de espacio | Bloquea movimiento y desplazamientos; inamovible. |
| `Goal` (`Box Goal`) | `GoalDefinition` con `kind: "box"`, `requiredColor: null` | Capa de espacio | Se cumple con cualquier caja (`solid_box`, `colored_box`, `container_box`, `recursive_box`). |
| `Colored Goal` | `GoalDefinition` con `kind: "colored"`, `requiredColor: ColorId` | Capa de espacio | Se cumple con cualquier caja (`colored_box`, `container_box` o `recursive_box`) cuyo `color === requiredColor`. |
| `Player Goal` | `GoalDefinition` con `kind: "player"`, `requiredColor: null` | Capa de espacio | Se cumple cuando `Player` ocupa la celda. |
| `Special Tile` | `SpecialTileDefinition` | Capa de espacio | **Solo punto de extensión en MVP** (sin comportamientos concretos obligatorios; ver `GR-01`). |

> **Uniformidad de ciclos (`GR-06`):** En tiempo de ejecución, el motor resuelve el grafo de referencias `instanceId -> targetSpaceId` de manera uniforme tanto para `container_box` como para `recursive_box`. La distinción entre ambos `kind` preserva la intención del diseño de nivel y facilita el renderizado diferenciado en Phaser 3 y las advertencias editoriales.

### 4.3 Definiciones Conceptuales TypeScript

```ts
// Identificadores nominales (strings ASCII recomendados para compatibilidad UUID/slug)
export type SpaceId = string;
export type EntityId = string;
export type InstanceId = string;
export type GoalId = string;
export type TileId = string;
export type ColorId = string; // p. ej. "red" | "blue" | "green" | "yellow" (o paleta acotada en shared)

export type Direction = "UP" | "DOWN" | "LEFT" | "RIGHT";
export type LevelCategory = "official" | "community" | "competitive";
export type SolvabilityStatus = "unverified" | "author_tested" | "verified";
export type EngineMode = "normal" | "competitive";
export type EngineStatus = "playing" | "solved";

export interface GridPos {
  readonly x: number; // entero 0 <= x < width
  readonly y: number; // entero 0 <= y < height
}

export interface Openings {
  readonly UP: boolean;
  readonly DOWN: boolean;
  readonly LEFT: boolean;
  readonly RIGHT: boolean;
}

export interface EngineLimits {
  readonly maxGridWidth: number;              // defecto: 32 (GR-09)
  readonly maxGridHeight: number;             // defecto: 32 (GR-09)
  readonly maxSpaces: number;                 // defecto: 64 (GR-09)
  readonly maxContainmentDepth: number;       // defecto: 16 (GR-09)
  readonly maxEntitiesPerSpace: number;       // defecto: 256 (GR-09)
  readonly maxReferencesPerSpace: number | null; // defecto: null (sin límite fijo, GR-09)
  readonly maxResolutionStepsPerMove: number; // defecto: 1024 (GE-04)
}

export interface GoalDefinition {
  readonly goalId: GoalId;
  readonly position: GridPos;
  readonly kind: "box" | "colored" | "player";
  readonly requiredColor: ColorId | null; // obligatorio si kind === "colored", null en el resto
  readonly required: boolean;             // true = obligatorio para victoria (GR-07); false = opcional
}

// Punto de extensión MVP sin comportamientos concretos (GR-01)
export interface SpecialTileDefinition {
  readonly tileId: TileId;
  readonly position: GridPos;
  readonly tileType: string; // reservado para futuras extensiones post-MVP
  readonly config: Readonly<Record<string, unknown>>;
}

export interface SpaceDefinition {
  readonly spaceId: SpaceId;
  readonly width: number;
  readonly height: number;
  readonly walls: ReadonlyArray<GridPos>;
  readonly goals: ReadonlyArray<GoalDefinition>;
  readonly specialTiles: ReadonlyArray<SpecialTileDefinition>;
}

export type BoxContainerProps = {
  readonly instanceId: InstanceId;       // identidad física única de la referencia (GR-05)
  readonly targetSpaceId: SpaceId;       // espacio lógico compartido o único al que apunta
  readonly openings: Openings;           // 1 a 4 lados activos (GR-03)
  readonly color: ColorId | null;        // atributo ortogonal de color (GR-01)
};

export type EntityDefinition =
  | {
      readonly entityId: EntityId;
      readonly kind: "player";
      readonly spaceId: SpaceId;
      readonly position: GridPos;
      readonly initialContainmentStack?: ReadonlyArray<InstanceId>; // ver §11 (Nota menor b)
    }
  | {
      readonly entityId: EntityId;
      readonly kind: "solid_box";
      readonly spaceId: SpaceId;
      readonly position: GridPos;
      readonly initialContainmentStack?: ReadonlyArray<InstanceId>;
    }
  | {
      readonly entityId: EntityId;
      readonly kind: "colored_box";
      readonly spaceId: SpaceId;
      readonly position: GridPos;
      readonly color: ColorId;
      readonly initialContainmentStack?: ReadonlyArray<InstanceId>;
    }
  | ({
      readonly entityId: EntityId;
      readonly kind: "container_box" | "recursive_box";
      readonly spaceId: SpaceId;
      readonly position: GridPos;
      readonly initialContainmentStack?: ReadonlyArray<InstanceId>;
    } & BoxContainerProps);

export interface LevelDefinition {
  readonly levelId: string;
  readonly levelSchemaVersion: number;     // entero incremental (GE-05 / API-05); inicial = 1
  readonly title: string;
  readonly category: LevelCategory;        // GR-09
  readonly solvabilityStatus: SolvabilityStatus; // GR-09 / DATABASE_DESIGN.md
  readonly defaultTimeLimitMs: number;     // MP-04 (timeout dinámico por nivel en Colyseus)
  readonly rootSpaceId: SpaceId;
  readonly limits?: Partial<EngineLimits>; // si se omite, aplica DEFAULT_ENGINE_LIMITS
  readonly spaces: ReadonlyArray<SpaceDefinition>;
  readonly entities: ReadonlyArray<EntityDefinition>;
}
```

### 4.4 Configuración de Modo y Estado Inmutable del Motor

```ts
export interface EngineModeConfig {
  readonly mode: EngineMode;
  readonly maxUndoCount?: number;          // defecto: 10 en "competitive" (GR-08); ignorado (ilimitado) en "normal"
  readonly limits?: Partial<EngineLimits>; // override opcional (p. ej. políticas de sala o tests)
}

export interface EntityState {
  readonly entityId: EntityId;
  readonly kind: EntityDefinition["kind"];
  readonly spaceId: SpaceId;
  readonly position: GridPos;
  readonly containmentStack: ReadonlyArray<InstanceId>; // pila LIFO de instancias atravesadas (GR-04)
  readonly color: ColorId | null;
  readonly instanceId: InstanceId | null;               // no-null solo en container_box / recursive_box
  readonly targetSpaceId: SpaceId | null;               // no-null solo en container_box / recursive_box
  readonly openings: Openings | null;                   // no-null solo en container_box / recursive_box
}

export interface GoalProgress {
  readonly totalRequired: number;
  readonly satisfiedRequired: number;
  readonly totalOptional: number;
  readonly satisfiedOptional: number;
  // Entero determinista [0..10000] (basis points) para evitar flotantes en comparaciones (GR-11):
  // totalRequired > 0 ? Math.floor((satisfiedRequired * 10000) / totalRequired) : 0
  readonly progressBps: number;
  readonly satisfiedGoalIds: ReadonlyArray<GoalId>;
}

// Datos estáticos precomputados e inmutables (compartidos por referencia entre todos los pasos)
export interface CompiledStaticLevel {
  readonly levelId: string;
  readonly levelSchemaVersion: number;
  readonly engineRulesVersion: string;     // SemVer MAJOR.MINOR.PATCH (GE-05)
  readonly rootSpaceId: SpaceId;
  readonly defaultTimeLimitMs: number;
  readonly limits: EngineLimits;
  readonly spacesById: ReadonlyMap<SpaceId, CompiledSpace>;
  readonly orderedSpaceIds: ReadonlyArray<SpaceId>;       // orden lexicográfico binario (code units)
  readonly orderedEntityIds: ReadonlyArray<EntityId>;     // orden lexicográfico binario
  readonly instanceToEntityId: ReadonlyMap<InstanceId, EntityId>;
  readonly refsByTargetSpaceId: ReadonlyMap<SpaceId, ReadonlyArray<InstanceId>>;
  readonly playerEntityId: EntityId;
  readonly staticDigest: string;           // SHA-256 precomputado de topología/muros/objetivos
  readonly initialBoardState: ReadonlyMap<EntityId, EntityState>;
}

export interface CompiledSpace {
  readonly spaceId: SpaceId;
  readonly spaceIndex: number;             // índice 0..N-1 en orderedSpaceIds (para MiniBoardView)
  readonly width: number;
  readonly height: number;
  readonly wallMask: ReadonlyArray<boolean>; // tamaño width * height (índice = y * width + x)
  readonly goals: ReadonlyArray<GoalDefinition>;
  readonly specialTiles: ReadonlyArray<SpecialTileDefinition>;
}

// Nodo inmutable de pila enlazada para undo O(1) persistente (ver §6.2 — GE-02)
export interface EntityDelta {
  readonly entityId: EntityId;
  readonly prevSpaceId: SpaceId;
  readonly prevPosition: GridPos;
  readonly prevStack: ReadonlyArray<InstanceId>;
}

export interface UndoDelta {
  readonly moveSeq: number;                // secuencia 1-based del movimiento válido revertido
  readonly entityChanges: ReadonlyArray<EntityDelta>;
  readonly prevStatus: EngineStatus;
  readonly prevGoalProgress: GoalProgress;
  // Sin prevStateHash: undo conserva moveCount e incrementa undoCount (GR-08),
  // por lo que el stateHash posterior siempre se recomputa con computeStateHash(nextState).
}

export interface UndoNode {
  readonly delta: UndoDelta;
  readonly prev: UndoNode | null;
  readonly length: number;
}

export interface EngineState {
  readonly compiled: CompiledStaticLevel;  // referencia inmutable compartida (zero-copy)
  readonly mode: EngineMode;
  readonly maxUndoCount: number | null;    // null en "normal" (ilimitado); entero >= 0 en "competitive"
  readonly entities: ReadonlyMap<EntityId, EntityState>;
  readonly occupancyIndex: ReadonlyMap<string, EntityId>; // clave `${spaceId}:${x}:${y}` -> EntityId
  readonly status: EngineStatus;
  readonly goalProgress: GoalProgress;
  readonly moveCount: number;              // contador visible/competitivo según GR-08
  readonly undoCount: number;              // contador de undos aplicados
  readonly validMoveSeq: number;           // secuencia monótona de movimientos válidos (para GR-12)
  readonly undoHead: UndoNode | null;      // pila persistente O(1)
  readonly stateHash: string;              // SHA-256 canónico del estado lógico actual (GE-01)
}
```

> **Invariantes de `spaceId`, `instanceId` y `entityId` (`GR-05`):**
> - Cada espacio lógico tiene un único `spaceId`. Puede ser referenciado por `0` (raíz), `1` (contenedor único) o `N ≥ 2` (espacio compartido) instancias físicas distintas.
> - Cada caja contenedora/recursiva posee un `instanceId` único y un `entityId` único. En `containmentStack` se almacenan `InstanceId` (no coordenadas fijas), de modo que si una caja contenedora se desplaza mientras otras entidades están dentro de ella, la salida siempre resuelve la **posición y el espacio actuales** de dicha instancia.
> - Como `containmentStack` es una **pila** (no un conjunto), en auto-contención (`A` contiene referencia a su propio espacio `S_A`) un mismo `instanceId` puede aparecer varias veces seguidas (p. ej. `[I_A, I_A]`), siempre acotado por `limits.maxContainmentDepth`.
> - La eliminación o desplazamiento de una instancia en tiempo futuro nunca destruye su `targetSpaceId` si existen otras referencias activas (`GR-05`).

---

## 5. Algoritmo Determinista y Atómico de Transiciones

### 5.1 Interfaz Pública Conceptual

```ts
export type EngineAction =
  | { readonly type: "move"; readonly direction: Direction }
  | { readonly type: "undo" }
  | { readonly type: "reset" };

export type RejectionReason =
  | "ALREADY_SOLVED"
  | "BLOCKED_BY_WALL"
  | "BLOCKED_BY_BOUNDARY"
  | "BLOCKED_BY_ENTITY"
  | "OPENING_MISSING"
  | "OPENING_NOT_CENTERED_OR_EVEN_SIDE"
  | "AMBIGUOUS_EXIT_STACK"
  | "CYCLE_DETECTED"
  | "MAX_DEPTH_EXCEEDED"
  | "MAX_RESOLUTION_STEPS_EXCEEDED"
  | "NOTHING_TO_UNDO"
  | "UNDO_LIMIT_REACHED";

export type CreateInitialStateResult =
  | { readonly ok: true; readonly state: EngineState; readonly warnings: ReadonlyArray<ValidationIssue> }
  | { readonly ok: false; readonly errors: ReadonlyArray<ValidationIssue> };

export interface StepResult {
  readonly nextState: EngineState;
  readonly accepted: boolean;
  readonly countsAsValidMove: boolean;     // true únicamente para "move" aceptado (GR-08, GR-12)
  readonly events: ReadonlyArray<EngineEvent>;
  readonly rejectedReason?: RejectionReason;
  readonly stateHash: string;
}

// Firmas puras:
// createInitialState(level: LevelDefinition, config: EngineModeConfig): CreateInitialStateResult
// step(state: EngineState, action: EngineAction): StepResult
```

### 5.2 `createInitialState(level, config)`

1. Fusionar `limits = { ...DEFAULT_ENGINE_LIMITS, ...level.limits, ...config.limits }`.
2. Ejecutar las 7 validaciones estructurales obligatorias (`validateLevel(level, limits)`, ver §9.2). Si existe cualquier error bloqueante (`severity === "error"`), retornar `{ ok: false, errors }` sin lanzar excepciones.
3. Normalizar `maxUndoCount`:
   - Si `config.mode === "normal"` -> `maxUndoCount = null` (ilimitado).
   - Si `config.mode === "competitive"` -> `maxUndoCount = config.maxUndoCount ?? 10` (entero `>= 0`; si es negativo o no entero, retornar error de configuración).
4. Compilar `CompiledStaticLevel`:
   - Ordenar `orderedSpaceIds` y `orderedEntityIds` con comparación lexicográfica binaria (`a < b ? -1 : a > b ? 1 : 0`).
   - Construir `wallMask`, `refsByTargetSpaceId`, `instanceToEntityId` y `occupancyIndex`.
   - Calcular `staticDigest` (SHA-256 canónico de metadatos estáticos, espacios, muros, objetivos y `specialTiles`).
5. Inicializar `entities` con `containmentStack = entity.initialContainmentStack ?? []`.
6. Evaluar `goalProgress` sobre el estado inicial. (Si todos los obligatorios ya están cumplidos, `status = "solved"` y se registra *warning* `ALREADY_SOLVED_AT_START` según §9.2.)
7. Calcular `stateHash` inicial (`moveCount = 0`, `undoCount = 0`, `undoHead = null`, `validMoveSeq = 0`).
8. Retornar `{ ok: true, state, warnings }`.

### 5.3 Despacho de `step(state, action)`

- Si `action.type === "move"`:
  - Si `state.status === "solved"`, rechazar atómicamente con `ALREADY_SOLVED` (sin incrementar contadores).
  - Ejecutar el planificador atómico de movimiento (§5.4).
- Si `action.type === "undo"`:
  - Si `state.mode === "competitive" && state.status === "solved"`, rechazar con `ALREADY_SOLVED` (la tentativa competitiva ya finalizó).
  - Aplicar reglas de `undo` (§6.1).
- Si `action.type === "reset"`:
  - Si `state.mode === "competitive" && state.status === "solved"`, rechazar con `ALREADY_SOLVED`.
  - Aplicar reglas de `reset` (§6.1).

> En **todo** rechazo (`accepted === false`): `nextState === state` (misma referencia, cero mutación), `countsAsValidMove === false`, `stateHash === state.stateHash` y se emite exactamente un evento `action_rejected`.

### 5.4 Algoritmo Atómico de `move(direction)` (Planificación con Savepoints)

El algoritmo opera sobre un contexto mutable **local y efímero** (`MoveContext`) creado dentro de `step()`; nunca toca `state`:

```text
MoveContext:
  baseState: EngineState
  limits: EngineLimits
  workingEntities: Map<EntityId, MutableEntityDraft>  // copy-on-write por entidad
  workingOccupancy: Map<string, EntityId>             // clave `${spaceId}:${x}:${y}`
  changedOriginal: Map<EntityId, EntityDelta>         // snapshot previo (1 sola vez por entidad)
  events: EngineEvent[]                               // en orden causal
  activePushKeys: Set<string>                         // ciclo directo de cadena en la pila de llamadas
  activeEntryKeys: Set<string>                        // ciclo directo de re-entrada a (entity, container, side)
  visitedSubStates: Set<string>                       // detección de bucles indirectos sobre workingOverlay
  resolutionSteps: number                             // contador acotado por maxResolutionStepsPerMove (GE-04)
```

> **Nota de savepoint:** Antes de probar la rama de empuje en una caja contenedora (prioridad *empujar-antes-de-entrar*, `GR-03`), se toma un savepoint ligero (`undoJournal.length`, `events.length`, `changedOriginal` keys). Si el empuje falla con `BLOCKED_*` / `OPENING_*` / `AMBIGUOUS_EXIT_STACK`, se revierten exactamente los cambios de `workingEntities`, `workingOccupancy`, `changedOriginal` y `events` de esa rama fallida antes de intentar la entrada recursiva. `resolutionSteps` **NO** se revierte al hacer *rollback* de una rama (evita explosión exponencial en árboles de retroceso).

#### Procedimiento `resolvePush(entityId, dir, stepDepth, cause, ctx)`

1. **Cota de iteraciones (`GE-04`):**
   - `ctx.resolutionSteps += 1`.
   - Si `ctx.resolutionSteps > ctx.limits.maxResolutionStepsPerMove`, retornar `FAIL("MAX_RESOLUTION_STEPS_EXCEEDED")`.
2. **Detección de ciclo directo (`GR-06`):**
   - Leer `(spaceId, pos, stack)` actuales de `entityId` en `ctx.workingEntities`.
   - `pushKey = "${entityId}|${spaceId}|${pos.x}|${pos.y}|${dir}"`.
   - *(Deliberadamente excluye `containmentStack` para detectar también bucles donde el stack crecería infinitamente antes de alcanzar `maxContainmentDepth`.)*
   - Si `ctx.activePushKeys.has(pushKey)`, retornar `FAIL("CYCLE_DETECTED")`.
   - Añadir `pushKey` a `ctx.activePushKeys` (remover en `finally` al retornar).
3. **Detección de ciclo indirecto por estado visitado (`GR-06`):**
   - Construir firma compacta de transición `subStateKey = "${pushKey}|${stackDepth}|${hashDeltaOverlay(ctx)}"`.
   - Si `ctx.visitedSubStates.has(subStateKey)`, retornar `FAIL("CYCLE_DETECTED")`.
   - Añadir `subStateKey` a `ctx.visitedSubStates`.
4. **Calcular celda objetivo inmediata:**
   - `nextPos = { x: pos.x + dx(dir), y: pos.y + dy(dir) }`.
   - Si `nextPos` está **dentro** de los límites `[0..width-1] × [0..height-1]` de `spaceId`: ejecutar **Rama A (Desplazamiento / Empuje / Entrada)**.
   - Si `nextPos` está **fuera** de los límites de `spaceId`: ejecutar **Rama B (Salida recursiva)**.

#### Rama A — Destino dentro del espacio actual `(spaceId, nextPos)`

1. Si `space.isWall(nextPos)` -> retornar `FAIL("BLOCKED_BY_WALL")`.
2. Consultar `occupantId = ctx.workingOccupancy.get(key(spaceId, nextPos))`.
3. **Celda vacía (`occupantId === undefined`):**
   - Registrar cambio atómico en `ctx`: mover `entityId` de `(spaceId, pos)` a `(spaceId, nextPos)` conservando su `containmentStack`.
   - Emitir `entity_moved` (`stepDepth`, `cause`).
   - Retornar `OK`.
4. **Celda ocupada (`occupantId`):**
   - **Intento 1 — Empuje normal (prioridad `GR-03`: siempre empujar antes de entrar):**
     - Tomar `savepoint = ctx.savepoint()`.
     - `pushResult = resolvePush(occupantId, dir, stepDepth + 1, "pushed", ctx)`.
     - Si `pushResult.ok`:
       - Mover `entityId` a `(spaceId, nextPos)`.
       - Emitir `entity_moved` (`stepDepth`, `cause`).
       - Retornar `OK`.
     - Si `pushResult.reason` es `"CYCLE_DETECTED"`, `"MAX_DEPTH_EXCEEDED"` o `"MAX_RESOLUTION_STEPS_EXCEEDED"`:
       - Restaurar `savepoint` y **propagar el error inmediatamente** (nunca enmascarar un ciclo o límite de seguridad intentando entrar en la caja; `GR-06`).
     - En cualquier otro fallo (`BLOCKED_*`, `OPENING_*`, `AMBIGUOUS_EXIT_STACK`):
       - Restaurar `savepoint` (descartando efectos parciales del intento de empuje) y continuar al Intento 2.
   - **Intento 2 — Entrada recursiva (`GR-03`):**
     - Verificar que `occupant` sea contenedor (`container_box` o `recursive_box`); si no -> retornar `FAIL(pushResult.reason)` *(p. ej. `BLOCKED_BY_WALL` o `BLOCKED_BY_ENTITY`)*.
     - `entrySide = opposite(dir)`.
     - Si `!occupant.openings[entrySide]` -> retornar `FAIL("OPENING_MISSING")`.
     - `destSpace = spacesById.get(occupant.targetSpaceId)`.
     - Verificar que la dimensión perpendicular al lado sea impar (`width % 2 === 1` para `UP`/`DOWN`; `height % 2 === 1` para `LEFT`/`RIGHT`). Si no -> retornar `FAIL("OPENING_NOT_CENTERED_OR_EVEN_SIDE")`.
     - `entryKey = "${entityId}|${occupant.instanceId}|${entrySide}"`.
     - Si `ctx.activeEntryKeys.has(entryKey)` -> retornar `FAIL("CYCLE_DETECTED")`.
     - Verificar `entity.containmentStack.length + 1 <= ctx.limits.maxContainmentDepth`. Si la supera -> retornar `FAIL("MAX_DEPTH_EXCEEDED")`.
     - Calcular `entryPos = getCentralEntryCell(destSpace, entrySide)` (§4.1).
     - Si `destSpace.isWall(entryPos)` -> retornar `FAIL("BLOCKED_BY_WALL")`.
     - Añadir `entryKey` a `ctx.activeEntryKeys` (remover en `finally`).
     - Consultar `innerOccupantId = ctx.workingOccupancy.get(key(destSpace.spaceId, entryPos))`.
     - Si `innerOccupantId !== undefined`:
       - Intentar liberar la celda central interior empujando `innerOccupantId` en la **misma dirección `dir`** (`GR-03` §4.2):
       - `innerResult = resolvePush(innerOccupantId, dir, stepDepth + 1, "pushed", ctx)`.
       - Si `!innerResult.ok`, retornar `innerResult`.
     - *(Verificación defensiva de `occupancy`: confirmar que `entryPos` quedó libre en `ctx.workingOccupancy` — por si `entityId` misma ocupaba `entryPos` en una auto-referencia degenerada -> `FAIL("CYCLE_DETECTED")`.)*
     - Mover `entityId` de `(spaceId, pos)` a `(destSpace.spaceId, entryPos)` y apilar `occupant.instanceId` en el tope de `entityId.containmentStack`.
     - Emitir `entered_box` (`fromSpaceId`, `fromPos`, `toSpaceId`, `toPos`, `containerEntityId`, `containerInstanceId`, `entrySide`, `direction: dir`, `newContainmentDepth`, `stepDepth`, `cause`).
     - Retornar `OK`.

#### Rama B — Destino fuera de límites (Salida recursiva, `GR-04`)

1. Verificar que `pos` es exactamente la **celda central** del borde `dir` y que la longitud de dicho lado es impar (§4.1). Si no -> retornar `FAIL("OPENING_NOT_CENTERED_OR_EVEN_SIDE")` (o `"BLOCKED_BY_BOUNDARY"` si está en el espacio raíz).
2. Consultar las instancias físicas que referencian `spaceId`: `refs = refsByTargetSpaceId.get(spaceId) ?? []`.
   - Si `refs.length === 0` (espacio raíz) -> retornar `FAIL("BLOCKED_BY_BOUNDARY")`.
3. **Resolver instancia padre según orden estricto del stack de contención (`GR-04`, `GR-05`):**
   - `topInstanceId = entity.containmentStack.at(-1)`.
   - Si `topInstanceId !== undefined` y `refs.includes(topInstanceId)`:
     - `parentInstanceId = topInstanceId`, `shouldPopStack = true`.
   - En caso contrario (`stack` vacío o desalineado tras movimiento externo):
     - Si `refs.length === 1`: `parentInstanceId = refs[0]`, `shouldPopStack = false` (padre único inequívoco).
     - Si `refs.length >= 2`: retornar `FAIL("AMBIGUOUS_EXIT_STACK")` *(ver §11, Nota menor b)*.
4. Obtener `parentEntity` vía `instanceToEntityId.get(parentInstanceId)`.
5. Comprobar `parentEntity.openings[dir] === true` (`GR-04`). Si no -> retornar `FAIL("OPENING_MISSING")`.
6. Obtener `(parentSpaceId, parentPos)` **actuales** de `parentEntity` en `ctx.workingEntities` (soporta contenedores que fueron desplazados mientras el jugador estaba dentro).
7. Calcular celda inmediatamente exterior en `parentSpaceId`: `outPos = { x: parentPos.x + dx(dir), y: parentPos.y + dy(dir) }`.
8. Validar y ocupar destino `(parentSpaceId, outPos)`:
   - Si `outPos` está **fuera** de los límites de `parentSpaceId`: ejecutar salida encadenada recursivamente hacia el contenedor abuelo (reutilizando la misma comprobación de centro/apertura y consumiendo el siguiente frame del stack si aplica, acotado por `ctx.resolutionSteps` y `ctx.activePushKeys`). **Orden de eventos en salida encadenada:** tras completar la cadena, se realiza el `pop` LIFO de cada instancia atravesada y se emite un evento `exited_box` **por cada contenedor abandonado** en orden secuencial causal desde el contenedor más interno hacia el más externo (p. ej. en `B -> A -> root`: primero `exited_box` de `I_B` hacia `A`, luego `exited_box` de `I_A` hacia `root`), preservando `newContainmentDepth` decreciente en cada evento.
   - Si `parentSpace.isWall(outPos)` -> retornar `FAIL("BLOCKED_BY_WALL")`.
   - Si `outPos` está **ocupada** por `outerOccupantId`:
     - **Punto gobernado por Nota menor (a) (§11):** la recomendación técnica (`M1-B`) es aplicar `resolvePush(outerOccupantId, dir, stepDepth + 1, "pushed", ctx)` (simétrico a `GR-03` §4.2, permitiendo incluso encadenar entrada si `outerOccupantId` es un contenedor bloqueado con apertura); la alternativa conservadora es retornar `FAIL("BLOCKED_BY_ENTITY")` si la celda exterior no está vacía. **Requiere confirmación explícita antes de Fase 2.**
   - Si `outPos` está libre (o fue liberada):
     - Mover `entityId` de `(spaceId, pos)` a `(parentSpaceId, outPos)`.
     - Si `shouldPopStack === true`, retirar el elemento superior de `entityId.containmentStack`.
     - Emitir `exited_box` (`fromSpaceId`, `fromPos`, `toSpaceId`, `toPos`, `containerEntityId`, `containerInstanceId`, `exitSide: dir`, `direction: dir`, `newContainmentDepth`, `stepDepth`, `cause`).
     - Retornar `OK`.

#### Commit atómico y evaluación de victoria (`GR-07`, `GR-11`)

- Si `resolvePush(playerEntityId, dir, 0, "direct", ctx)` retorna `FAIL(reason)`:
  - Descartar `ctx` completo.
  - Retornar `{ nextState: state, accepted: false, countsAsValidMove: false, rejectedReason: reason, events: [action_rejected], stateHash: state.stateHash }`.
- Si retorna `OK`:
  - Construir un nuevo `entities` `Map` y `occupancyIndex` `Map` únicamente con las entradas modificadas (compartiendo el resto de `EntityState` por referencia; `compiled` compartido intacto).
  - Evaluar simultáneamente todos los objetivos de todos los espacios (`goalProgress`).
  - Emitir `goal_state_changed` por cada objetivo cuyo estado `satisfied` haya cambiado respecto a `state.goalProgress`.
  - Si `goalProgress.totalRequired > 0 && goalProgress.satisfiedRequired === goalProgress.totalRequired`:
    - `nextStatus = "solved"`, emitir `level_solved`.
  - Incrementar `moveCount += 1`, `validMoveSeq += 1`.
  - Empujar `UndoDelta` en la pila persistente `undoHead` (aplicando la política de compactación/retención de §6.2).
  - Calcular `nextStateHash = computeStateHash(...)` (§7.2).
  - Retornar `{ nextState, accepted: true, countsAsValidMove: true, events, stateHash: nextStateHash }`.

### 5.5 Distinción entre Paradoja Válida y Ciclo Infinito (`GR-06`)

| Situación | Clasificación | Comportamiento del motor |
| :--- | :--- | :--- |
| Caja `A` contiene referencia a su propio espacio `S_A` y se mueve a celda libre | **Paradoja estructural válida** | Se ejecuta en 1 paso y se actualiza `occupancyIndex`. |
| Jugador entra en `A` (que apunta a `S_A`) estando `A` bloqueada y con celda central libre | **Paradoja estructural válida** | Jugador pasa a la celda central de `S_A`, apila `I_A` en su stack; termina en 1 paso. |
| Ciclo mutuo `A -> B -> A` permitiendo navegar o empujar sin bucle de resolución | **Paradoja estructural válida** | Permitido por el validador y resuelto normalmente. |
| Empuje en cadena que vuelve a alcanzar `(entityId, spaceId, x, y, dir)` ya activo en `activePushKeys` | **Ciclo infinito de resolución** | Cancelado atómicamente con `CYCLE_DETECTED`; estado y contador intactos. |
| Re-entrada infinita del mismo `(entityId, instanceId, side)` dentro de un único `step()` | **Ciclo infinito de resolución** | Cancelado atómicamente con `CYCLE_DETECTED` (y respaldado por `MAX_DEPTH_EXCEEDED`). |
| Empuje indirecto en bucle (p. ej. ciclo largo multi-entidad no trivial) | **Límite de seguridad** | Detectado por `visitedSubStates` (`CYCLE_DETECTED`) o por `resolutionSteps > 1024` (`MAX_RESOLUTION_STEPS_EXCEEDED`). |

> **Nota sobre anillos simultáneos:** En la v1 del motor, si una cadena cíclica `E1 -> E2 -> E1` intenta moverse como rueda cerrada sin desplazamiento libre previo, se trata conservadoramente como `CYCLE_DETECTED` (se cancela atómicamente). La estructura de `MoveContext` permite incorporar reglas avanzadas de desplazamiento simultáneo/infinito en versiones futuras (`engineRulesVersion` mayor) sin reescribir el dominio (`GR-06`).

### 5.6 Cálculo Determinista de Métrica `progress` para Modalidad B (`GR-11`)

- Se calcula exclusivamente con enteros y a partir de los objetivos obligatorios (`required: true`) del nivel en todos sus espacios (`GR-07`):
  - `satisfiedRequired`: cantidad de objetivos obligatorios satisfechos actualmente.
  - `totalRequired`: cantidad total de objetivos obligatorios (`>= 1` en niveles publicados según `GR-09`).
  - `progressBps = Math.floor((satisfiedRequired * 10000) / totalRequired)` (rango `0..10000`, evita errores de redondeo de punto flotante en desempates).
- Los objetivos opcionales (`required: false`) se contabilizan por separado en `satisfiedOptional / totalOptional` y **no** alteran `progressBps` ni la condición de victoria.
- En caso de empate al expirar el tiempo sin ganador (`competitive_moves` con `allowProgressTiebreak: true`), Colyseus compara `progressBps DESC` (o de forma equivalente la fracción exacta `satisfiedRequired / totalRequired`), y si persiste la igualdad aplica empate compartido (`GR-11`).
- *(Nota informativa para Fase 5: `progressBps` refleja el progreso del estado lógico **actual** del jugador — función pura de `EngineState` sin estado oculto de "pico histórico"; si en Fase 5 se desea considerar progreso máximo alcanzado alguna vez, deberá confirmarse explícitamente.)*

---

## 6. Historial (`undo`/`reset`) y Compactación en Memoria (`GR-08`, `GE-02`)

### 6.1 Comportamiento Exacto por Modo (`GR-08`, `GR-11`)

| Acción | Modo `normal` | Modo `competitive` (asíncrono y tiempo real) |
| :--- | :--- | :--- |
| `move` válido | `moveCount += 1`; apila `UndoDelta`; `validMoveSeq += 1`. | `moveCount += 1`; apila `UndoDelta`; `validMoveSeq += 1`. |
| `move` inválido | Rechazado; no cuenta; no apila delta. | Rechazado; no cuenta; no apila delta; no consume `undo`. |
| `undo` válido | Restaura tablero previo; **`moveCount` NO se descuenta**; `undoCount += 1`; sin límite. | Permitido solo si `undoCount < maxUndoCount` (defecto **`10`**, configurable por sala); restaura tablero previo; **`moveCount` NO se descuenta**; `undoCount += 1`. |
| `undo` sin historial | Rechazado (`NOTHING_TO_UNDO`); no cuenta. | Rechazado (`NOTHING_TO_UNDO`); no consume `undo`. |
| `undo` al alcanzar tope | N/A (ilimitado). | Rechazado (`UNDO_LIMIT_REACHED`); no modifica estado. |
| `reset` | Restaura tablero a `initialBoardState`; limpia `undoHead = null`; **`moveCount = 0`** y **`undoCount = 0`** (`GR-08` §4.5). | Restaura tablero a `initialBoardState`; limpia `undoHead = null`; **conserva `moveCount` y `undoCount` acumulados** (no devuelve `undo`s gastados). |
| Post-victoria (`solved`) | `move` rechazado (`ALREADY_SOLVED`); `undo`/`reset` permitidos localmente para explorar/rejugar. | `move`, `undo` y `reset` rechazados (`ALREADY_SOLVED`); la tentativa competitiva cerró. |

> **Invariante de `stateHash` en `undo` y `reset`:** Dado que `stateHash` incluye `moveCount` y `undoCount` (§7.2) y que por `GR-08` un `undo` conserva `moveCount` e incrementa `undoCount += 1` (y un `reset` competitivo preserva ambos contadores), **tanto `undo` como `reset` recomputan obligatoriamente `stateHash = computeStateHash(nextState)`** tras actualizar el tablero y los contadores. Nunca se reutiliza un hash previo guardado en `UndoDelta`.

### 6.2 Propuesta Concreta de Compactación en Memoria — `[GE-02]`

> **Estado:** Propuesto en `M1-B` (pendiente de aprobación final del `tech-lead`). La política funcional de `GR-08` ya está confirmada.

El objetivo es soportar sesiones de `undo` ilimitado en modo `normal` (miles de movimientos) y 8 sesiones simultáneas en `apps/multiplayer` con costo **`O(1)` en tiempo por `step()`** y consumo mínimo de memoria:

1. **Zero-copy de datos estáticos:** `CompiledStaticLevel` (cuadrículas, muros, objetivos, `specialTiles`, mapas de referencia) se crea una sola vez en `createInitialState` y se comparte por referencia inmutable entre todos los estados.
2. **Pila enlazada persistente de `UndoDelta` (no copias de arrays ni snapshots completos):**
   - Cada movimiento válido genera **un único `UndoNode`** con solo las entidades efectivamente desplazadas (`EntityDelta[]`, típicamente 1–4 entradas por movimiento).
   - `push`: `nextHead = { delta, prev: state.undoHead, length: (state.undoHead?.length ?? 0) + 1 }` -> **`O(1)` en tiempo y espacio** (en contraste con `[...stack, delta]`, que costaría `O(N²)` en sesiones largas).
   - `pop` (`undo`): `nextHead = state.undoHead.prev` -> **`O(1)`**, restaurando únicamente las entidades en `delta.entityChanges` y conservando el resto del mapa intacto.
3. **Retención acotada en modo `competitive`:**
   - Dado que un jugador solo puede realizar como máximo `remainingUndos = maxUndoCount - undoCount` operaciones `undo` adicionales, la pila `undoHead` solo necesita retener una ventana de profundidad máxima `remainingUndos` (recortando el puntero antiguo cuando `length > remainingUndos`, p. ej. `<= 10` nodos por defecto).
   - Impacto en Colyseus: para 8 jugadores con `maxUndoCount = 10`, el historial total en memoria de la sala no supera unos pocos kilobytes (`< 16 KB` en el peor caso típico).
4. **Estimación cuantitativa en modo `normal`:**
   - Un movimiento medio modifica `~2` entidades (`~60–120 bytes` por `UndoNode` al omitir `prevStateHash` —pues el hash se recomputa tras cada `undo`— y considerar el overhead de V8).
   - Una sesión extrema de **`10.000` movimientos** consume **`~0.6–1.5 MB`** (frente a `> 50–150 MB` clonando snapshots completos del tablero `32×32×64`).
   - Adicionalmente, los checkpoints completos de tablero (`entitiesSnapshot`) se generan únicamente en el grabador de replays cada **25 movimientos válidos** (`GR-12`), sin duplicarse dentro de `EngineState`.
5. **Reconstrucción de `occupancyIndex` y hash en `undo`:** Solo se borran las claves nuevas y se reinsertan las claves previas de `delta.entityChanges` (`O(k)` donde `k` = entidades movidas en ese paso, típicamente `1..4`), y finalmente se recomputa `nextStateHash = computeStateHash(nextState)` para preservar la invariante `state.stateHash === computeStateHash(state)`.

---

## 7. Hash Canónico Lógico y Replays (`GR-12`, `GE-01`)

### 7.1 Propuesta de Algoritmo de Hash Canónico — `[GE-01]`

> **Estado:** Propuesto en `M1-B` (pendiente de aprobación final del `tech-lead`).

**Decisión propuesta:** **SHA-256 síncrono en TypeScript puro (estándar FIPS 180-4)** con codificación UTF-8 propia (~15 líneas, sin depender siquiera de `TextEncoder` global si se desea pureza total), operando sobre `Uint8Array` / `Uint32Array` y operaciones bit a bit de 32 bits (`>>> 0`), con salida hexadecimal en minúsculas de 64 caracteres (`^[0-9a-f]{64}$`).

| Alternativa evaluada | Síncrono | Portable navegador + Node | Resistente a colisiones (anti-cheat) | Rendimiento típico (`~1–3 KB`/paso) | Veredicto |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **SHA-256 TS puro (FIPS 180-4)** | Sí | Sí (0 deps) | **Sí (256 bits, criptográfico)** | `~0.01–0.05 ms`/paso (`<50 ms` para 1.000 movs) | **Seleccionado** |
| Web Crypto (`crypto.subtle`) | No (async) | Sí | Sí | Rápido pero asíncrono | Descartado (rompe `step()` síncrono) |
| Node `node:crypto` | Sí | No (solo Node) | Sí | Muy rápido | Descartado (rompe `apps/web`) |
| FNV-1a / Murmur / xxHash (64/128) | Sí | Sí | No (no criptográfico) | `~0.002 ms`/paso | Descartado (riesgo de forja/colisiones en rankings) |
| BLAKE3 TS puro | Sí | Sí | Sí | Similar o algo menor | Descartado (mayor complejidad sin vectores NIST universales) |

> **Verificabilidad:** La implementación de Fase 2 deberá pasar los vectores de prueba oficiales **NIST FIPS 180-4** (cadena vacía, `"abc"`, bloques multi-64 bytes) además de los *golden fixtures* del motor. Cualquier cambio futuro del algoritmo estará gobernado por `engineRulesVersion` (`MAJOR`) y `replayFormatVersion` (`GE-05`).

### 7.2 Serialización Canónica Determinista (Cero Datos Visuales)

- **Estrictamente excluido del hash (`GR-12`):** sprites, interpolaciones, zoom, cámara, animaciones, colores CSS/hex, timestamps, `executionTimeMs`, `undoHead`, `title`, `category`, `solvabilityStatus`, `defaultTimeLimitMs` y `maxUndoCount` (los límites de ejecución no afectan el estado lógico ya alcanzado).
- **Codificación inyectiva:** Tuplas JSON en orden fijo (`JSON.stringify([...])`) sin espacios en blanco. Al usar arrays posicionales con tipos estrictos y el escape estándar de JSON (en lugar de delimitadores ad-hoc como `|` o `\n`), es imposible provocar colisiones por caracteres especiales en `spaceId`, `entityId` o `instanceId`.
- **Ordenamiento canónico:** Prohibido `localeCompare`. Todos los arrays de IDs se ordenan por comparación binaria de unidades UTF-16 (`a < b ? -1 : a > b ? 1 : 0`).

1. **`staticDigest` (precomputado una sola vez en `createInitialState`):**
   ```ts
   // Tuple JSON canónica:
   [
     "PARABOX_STATIC_V1",
     level.levelId,
     level.levelSchemaVersion,
     ENGINE_RULES_VERSION,
     level.rootSpaceId,
     orderedSpaces.map((s) => [
       s.spaceId,
       s.width,
       s.height,
       sortedWalls.map((w) => [w.x, w.y]), // ordenados por (y ASC, x ASC)
       sortedGoals.map((g) => [g.goalId, g.position.x, g.position.y, g.kind, g.requiredColor, g.required]),
       sortedSpecialTiles.map((t) => [t.tileId, t.position.x, t.position.y, t.tileType, canonicalJsonValue(t.config)]),
     ]),
   ]
   ```
   *(Donde `canonicalJsonValue` ordena las claves de cualquier objeto recursivamente por comparación binaria.)*
   **Beneficio:** Evita re-serializar hasta `32 × 32 × 64` celdas en cada movimiento válido (`O(entities)` por paso en vez de `O(totalCells)`).

2. **`stateHash` (calculado en `createInitialState` y tras cada `step` aceptado):**
   ```ts
   [
     "PARABOX_STATE_V1",
     state.compiled.staticDigest,
     state.mode,
     state.status,
     state.moveCount,
     state.undoCount,
     orderedEntities.map((e) => [
       e.entityId,
       e.kind,
       e.spaceId,
       e.position.x,
       e.position.y,
       e.color,
       e.instanceId,
       e.targetSpaceId,
       e.openings ? encodeOpeningsMask(e.openings) : null, // bitmask: UP=1, DOWN=2, LEFT=4, RIGHT=8
       e.containmentStack,                                  // orden de base (0) a tope (length-1)
     ]),
   ]
   ```

3. **Helper auxiliar `computeBoardHash(state)` (solo pruebas/detección geométrica):** Misma serialización excluyendo `mode`, `moveCount` y `undoCount`, útil para verificar en `tests/unit/` que un `undo` o `reset` restauró exactamente la disposición física inicial del tablero.

### 7.3 Estructura Exacta de `ReplayPayload` (`GR-12`, alineada con `API_CONTRACTS.md`)

```ts
export const CHECKPOINT_INTERVAL = 25; // GR-12: cada 25 movimientos válidos

export type ReplayInput =
  | { readonly type: "move"; readonly direction: Direction }
  | { readonly type: "undo" }
  | { readonly type: "reset" };

export interface CanonicalEntitySnapshot {
  readonly entityId: EntityId;
  readonly spaceId: SpaceId;
  readonly x: number;
  readonly y: number;
  readonly containmentStack: ReadonlyArray<InstanceId>;
}

export interface ReplayCheckpoint {
  readonly moveSeq: number;        // múltiplo exacto de 25 (25, 50, 75, ...)
  readonly moveCount: number;      // igual a moveSeq en competitive; puede ser menor en normal tras reset
  readonly undoCount: number;
  readonly stateHash: string;      // SHA-256 hex (64 chars) en ese movimiento válido
  readonly entitiesSnapshot: ReadonlyArray<CanonicalEntitySnapshot>; // ordenadas por entityId
}

export interface ReplayFinalResult {
  readonly solved: boolean;
  readonly status: EngineStatus;   // "playing" | "solved"
  readonly finalStateHash: string; // SHA-256 hex (64 chars)
}

export interface ReplayPayload {
  readonly replayFormatVersion: number;     // entero incremental (GE-05 / API-05); inicial = 1
  readonly levelId: string;
  readonly levelVersionId?: string;         // obligatorio en persistencia/competitivo (apps/api)
  readonly levelSchemaVersion: number;      // versión del esquema del nivel usado
  readonly engineRulesVersion: string;      // SemVer MAJOR.MINOR.PATCH
  readonly modeConfig: {
    readonly mode: EngineMode;
    readonly maxUndoCount?: number;         // presente en "competitive" (defecto 10)
  };
  readonly initialStateHash: string;        // SHA-256 hex (64 chars)
  readonly inputs: ReadonlyArray<ReplayInput>; // secuencia ordenada (solo acciones aceptadas)
  readonly stepHashes: ReadonlyArray<string>;  // 1 hash por cada "move" válido en inputs
  readonly checkpoints: ReadonlyArray<ReplayCheckpoint>; // en moveSeq = 25, 50, 75, ...
  readonly finalResult: ReplayFinalResult;
  readonly moveCount: number;               // total acumulado final según GR-08
  readonly undoCount: number;               // total de undos aplicados
  readonly executionTimeMs: number;         // informativo (ranking asíncrono usa server timestamps, GR-10)
}
```

**Invariante `validMoveSeq` vs. `moveCount` en `normal` vs. `competitive`:**
- En modo **`competitive`**, `reset` nunca reinicia `moveCount` (`GR-08`), de modo que `stepHashes.length === validMoveSeq === moveCount` en todo instante.
- En modo **`normal`**, `reset` reinicia `moveCount` visual a `0`, mientras que `validMoveSeq` sigue contando los movimientos `move` válidos de toda la secuencia `inputs` (`stepHashes.length === validMoveSeq`) y los checkpoints se toman en `validMoveSeq % 25 === 0`. De este modo se conserva la trazabilidad integral de divergencias antes y después de cualquier `reset`.

**Referencia de tamaño para `AR-03` / `DB-01` (pendiente fuera de `M1-B`):**
- Cada movimiento válido añade `~65 bytes` de `stepHash` + `~25 bytes` de `input` JSON (`~90 bytes/mov` sin comprimir).
- Un replay de `100` movimientos con 4 checkpoints pesa `~10–14 KB` (JSON crudo); `1.000` movimientos con 40 checkpoints pesa `~100–160 KB` dependiendo del número de entidades (altamente comprimible con gzip/brotli si `DB-01` opta por almacenamiento comprimido).

### 7.4 Algoritmo de Verificación `verifyReplay(level, replay, options?)`

```ts
export interface VerifyReplayOptions {
  readonly expectedModeConfig?: {
    readonly mode: EngineMode;
    readonly maxUndoCount?: number; // obligatorio validar en competitive si se especifica
  };
  readonly limits?: Partial<EngineLimits>;
  readonly maxInputs?: number;      // cota anti-DoS en servidor (p. ej. 20_000)
}

export type ReplayFailureReason =
  | "UNSUPPORTED_REPLAY_FORMAT"
  | "INCOMPATIBLE_ENGINE_VERSION"
  | "LEVEL_MISMATCH"
  | "MODE_CONFIG_MISMATCH"
  | "INVALID_LEVEL"
  | "INPUT_LIMIT_EXCEEDED"
  | "INITIAL_HASH_MISMATCH"
  | "INVALID_INPUT_IN_REPLAY"
  | "STEP_HASH_MISMATCH"
  | "STEP_HASH_COUNT_MISMATCH"
  | "INVALID_CHECKPOINT_SCHEDULE"
  | "CHECKPOINT_MISMATCH"
  | "CHECKPOINT_COUNT_MISMATCH"
  | "COUNTER_MISMATCH"
  | "FINAL_STATUS_MISMATCH"
  | "FINAL_HASH_MISMATCH";

export type ReplayVerificationResult =
  | {
      readonly valid: true;
      readonly solved: boolean;
      readonly status: EngineStatus;
      readonly finalStateHash: string;
      readonly moveCount: number;
      readonly undoCount: number;
      readonly validatedMoveSeqs: number;
      readonly validatedCheckpoints: number;
    }
  | {
      readonly valid: false;
      readonly reason: ReplayFailureReason;
      readonly failedInputIndex?: number;
      readonly failedMoveSeq?: number;
      readonly rejectedReason?: RejectionReason;
      readonly expectedHash?: string;
      readonly actualHash?: string;
    };
```

**Pasos exactos:**

1. Comprobar `replay.replayFormatVersion === CURRENT_REPLAY_FORMAT_VERSION` (`1`) — si no, `UNSUPPORTED_REPLAY_FORMAT` *(en `apps/api` o lectura histórica, los *upcasters* corren antes de invocar al verificador competitivo, `GE-05`)*.
2. Comprobar compatibilidad SemVer de `engineRulesVersion`: para validación competitiva, el `MAJOR` (y en su caso la versión exacta de reglas competitivas vigente) debe coincidir con el motor; si no, `INCOMPATIBLE_ENGINE_VERSION`.
3. Comprobar `level.levelId === replay.levelId` y `level.levelSchemaVersion === replay.levelSchemaVersion` -> si no, `LEVEL_MISMATCH`.
4. Comprobar cota defensiva `replay.inputs.length <= options.maxInputs` (defecto configurable en servidor para anti-DoS, p. ej. `20_000`) -> si excede, `INPUT_LIMIT_EXCEEDED`.
5. Validar `replay.checkpoints`: `moveSeq` estrictamente iguales a `25, 50, ..., k * 25` -> si no, `INVALID_CHECKPOINT_SCHEDULE`.
6. **Validación anti-cheat de `modeConfig`:** si `options?.expectedModeConfig` está presente, comprobar coincidencia exacta de `replay.modeConfig.mode === expectedModeConfig.mode` y, en modo `"competitive"`, que `(replay.modeConfig.maxUndoCount ?? 10) === (expectedModeConfig.maxUndoCount ?? 10)` -> si difiere, retornar `MODE_CONFIG_MISMATCH` antes de simular. *(En `apps/api` y `apps/multiplayer` siempre se debe pasar `expectedModeConfig` desde la configuración autoritativa del servidor/sala, nunca confiar en el `modeConfig` enviado por el cliente.)*
7. Invocar `createInitialState(level, { ...(options?.expectedModeConfig ?? replay.modeConfig), limits: options?.limits })` -> si `!ok`, `INVALID_LEVEL`.
8. Verificar `state.stateHash === replay.initialStateHash` -> si difiere, `INITIAL_HASH_MISMATCH`.
9. Inicializar `validMoveSeq = 0`, `checkpointIdx = 0`. Por cada `i` de `0` a `replay.inputs.length - 1`:
   - Ejecutar `res = step(state, replay.inputs[i])`.
   - Si `!res.accepted`, retornar `INVALID_INPUT_IN_REPLAY` con `failedInputIndex: i` y `rejectedReason: res.rejectedReason`.
   - `state = res.nextState`.
   - Si `res.countsAsValidMove`:
     - `validMoveSeq += 1`.
     - Comprobar que `validMoveSeq <= replay.stepHashes.length` y `replay.stepHashes[validMoveSeq - 1] === res.stateHash`; si no, `STEP_HASH_MISMATCH`.
     - Si `validMoveSeq % CHECKPOINT_INTERVAL === 0`:
       - Comprobar que exista `cp = replay.checkpoints[checkpointIdx]`, que `cp.moveSeq === validMoveSeq`, `cp.moveCount === state.moveCount`, `cp.undoCount === state.undoCount`, `cp.stateHash === res.stateHash` y que `cp.entitiesSnapshot` coincida campo por campo (en orden canónico por `entityId`) con `state.entities`. Si algo difiere, `CHECKPOINT_MISMATCH`.
       - `checkpointIdx += 1`.
10. Tras finalizar el bucle:
    - Comprobar `replay.stepHashes.length === validMoveSeq` (`STEP_HASH_COUNT_MISMATCH`).
    - Comprobar `replay.checkpoints.length === Math.floor(validMoveSeq / CHECKPOINT_INTERVAL)` (`CHECKPOINT_COUNT_MISMATCH`).
    - Comprobar `state.moveCount === replay.moveCount` y `state.undoCount === replay.undoCount` (`COUNTER_MISMATCH`).
    - Comprobar `(state.status === "solved") === replay.finalResult.solved` y `state.status === replay.finalResult.status` (`FINAL_STATUS_MISMATCH`).
    - Comprobar `state.stateHash === replay.finalResult.finalStateHash` (`FINAL_HASH_MISMATCH`).
11. Retornar `{ valid: true, solved, status, finalStateHash, moveCount, undoCount, validatedMoveSeqs: validMoveSeq, validatedCheckpoints: checkpointIdx }`.

> **Integración competitiva (`apps/api`, `GR-10`, `GR-12`):** Para aceptar una solución en rankings asíncronos, el backend verifica `result.valid === true && result.solved === true`, guarda el `moveCount` devuelto por el servidor (nunca el reportado por el cliente) y calcula `durationMs` a partir de `level_attempts.started_at` y `completed_at` del servidor.

---

## 8. Contrato de Eventos (`GE-03`) y Mini-Tableros (`MP-02`)

### 8.1 Esquema Exacto de `EngineEvent[]` — `[GE-03]`

> **Estado:** Propuesto en `M1-B` (pendiente de aprobación final del `tech-lead`).

Todos los eventos son objetos planos inmutables y serializables en JSON, sin píxeles, nombres de sprite, duraciones de tween ni estado de cámara. `eventIndex` crece de `0` en orden causal dentro del `step`, y `stepDepth` (`0` = acción iniciada directamente por `Player`, `1..N` = consecuencias encadenadas) permite a Phaser 3 coreografiar cadenas trans-espaciales respetando que la lógica ya se resolvió atómicamente (`GR-03`, `GR-04`).

```ts
export type EngineEvent =
  | {
      readonly type: "entity_moved";
      readonly eventIndex: number;
      readonly stepDepth: number;
      readonly entityId: EntityId;
      readonly entityKind: EntityDefinition["kind"];
      readonly spaceId: SpaceId;
      readonly fromPos: GridPos;
      readonly toPos: GridPos;
      readonly direction: Direction;
      readonly cause: "direct" | "pushed";
    }
  | {
      readonly type: "entered_box";
      readonly eventIndex: number;
      readonly stepDepth: number;
      readonly entityId: EntityId;
      readonly entityKind: EntityDefinition["kind"];
      readonly fromSpaceId: SpaceId;
      readonly fromPos: GridPos;
      readonly toSpaceId: SpaceId;
      readonly toPos: GridPos;
      readonly containerEntityId: EntityId;
      readonly containerInstanceId: InstanceId;
      readonly entrySide: Direction;          // lado del contenedor atravesado (= opposite(direction))
      readonly direction: Direction;
      readonly newContainmentDepth: number;
      readonly cause: "direct" | "pushed";
    }
  | {
      readonly type: "exited_box";
      readonly eventIndex: number;
      readonly stepDepth: number;
      readonly entityId: EntityId;
      readonly entityKind: EntityDefinition["kind"];
      readonly fromSpaceId: SpaceId;
      readonly fromPos: GridPos;
      readonly toSpaceId: SpaceId;
      readonly toPos: GridPos;
      readonly containerEntityId: EntityId;
      readonly containerInstanceId: InstanceId;
      readonly exitSide: Direction;           // lado del contenedor por el que salió (= direction)
      readonly direction: Direction;
      readonly newContainmentDepth: number;
      readonly cause: "direct" | "pushed";
    }
  | {
      readonly type: "goal_state_changed";
      readonly eventIndex: number;
      readonly goalId: GoalId;
      readonly spaceId: SpaceId;
      readonly required: boolean;
      readonly satisfied: boolean;
    }
  | {
      readonly type: "level_solved";
      readonly eventIndex: number;
      readonly moveCount: number;
      readonly undoCount: number;
      readonly stateHash: string;
    }
  | {
      readonly type: "undo_applied";
      readonly eventIndex: number;
      readonly restoredMoveCount: number;     // idéntico al previo (undo nunca descuenta, GR-08)
      readonly undoCount: number;
      readonly remainingUndos: number | null; // null en modo normal
      readonly stateHash: string;
    }
  | {
      readonly type: "reset_applied";
      readonly eventIndex: number;
      readonly moveCount: number;             // 0 en normal; acumulado intacto en competitive
      readonly undoCount: number;             // 0 en normal; acumulado intacto en competitive
      readonly remainingUndos: number | null;
      readonly stateHash: string;
    }
  | {
      readonly type: "action_rejected";
      readonly eventIndex: number;
      readonly actionType: EngineAction["type"];
      readonly reason: RejectionReason;
      readonly spaceId?: SpaceId;
      readonly pos?: GridPos;
      readonly direction?: Direction;
      readonly blockingEntityId?: EntityId;
    };
```

**Guía de consumo en `apps/web` (Phaser 3):**
- `entity_moved`: interpolación discreta de celda dentro de `spaceId`.
- `entered_box`: reducción progresiva de la entidad desde `fromPos` + zoom de cámara hacia `toSpaceId` (manteniendo el entorno de `fromSpaceId` como contexto si aplica, `GR-03`).
- `exited_box`: expansión progresiva desde `containerInstanceId` en `toSpaceId` hacia `toPos` (`GR-04`).
- `action_rejected`: retroalimentación visual/sonora breve de bloqueo (p. ej. micro-bump) sin alterar estado.
- `level_solved`: overlay de victoria y envío de replay (en asíncrono) o espera del cierre de `match_finished` (en Colyseus).

### 8.2 Proyección Compacta `extractMiniBoardView` para Mini-Tableros en Vivo (`MP-02`)

En salas de hasta **8 jugadores** (`MP-01`), reenviar el grafo completo de hasta 64 espacios (`32×32` cada uno) en cada movimiento saturaría Colyseus. Como cada cliente ya dispone del `LevelSnapshot` inmutable (muros, dimensiones, tipos, colores y aperturas) indexado por `levelVersionId`, la función pura `extractMiniBoardView(state, options?)` proyecta únicamente el **estado dinámico mínimo** del espacio focal (por defecto el espacio donde se encuentra el `Player`):

```ts
export interface MiniBoardOptions {
  readonly focus?: "player_space" | "root_space"; // defecto: "player_space"
}

// Tupla compacta por entidad visible en el espacio focal:
// [entityIndex, x, y] donde:
// - entityIndex: índice entero 0..N-1 en state.compiled.orderedEntityIds
// - x, y: enteros 0..31
export type MiniBoardEntityTuple = readonly [entityIndex: number, x: number, y: number];

export interface MiniBoardView {
  readonly v: 1;                                    // versión del formato compacto
  readonly activeSpaceIndex: number;                // índice en state.compiled.orderedSpaceIds
  readonly playerDepth: number;                     // player.containmentStack.length (0..16)
  readonly parentContainerIndex: number | null;     // entityIndex del contenedor tope del stack
  readonly entities: ReadonlyArray<MiniBoardEntityTuple>; // solo entidades en activeSpaceIndex
  readonly satisfiedRequired: number;
  readonly totalRequired: number;
  readonly progressBps: number;                     // 0..10000 (GR-11)
  readonly moveCount: number;
  readonly undoCount: number;
  readonly status: EngineStatus;
}

// Patch delta opcional cuando activeSpaceIndex, playerDepth y parentContainerIndex no cambiaron entre dos envíos:
export interface MiniBoardPatch {
  readonly v: 1;
  readonly activeSpaceIndex: number;
  readonly updated: ReadonlyArray<MiniBoardEntityTuple>; // entidades que entraron o se movieron
  readonly removedEntityIndices: ReadonlyArray<number>;  // entidades que salieron del espacio
  readonly satisfiedRequired: number;
  readonly progressBps: number;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly status: EngineStatus;
}

// Firmas puras:
// extractMiniBoardView(state: EngineState, options?: MiniBoardOptions): MiniBoardView
// diffMiniBoardView(prev: MiniBoardView, next: MiniBoardView): MiniBoardView | MiniBoardPatch | null
// (Retorna MiniBoardView completo si cambió activeSpaceIndex, playerDepth o parentContainerIndex —p. ej. auto-contención—;
//  null si no hubo cambios lógicos relevantes; MiniBoardPatch en el resto de los casos.)
```

**Presupuesto medido de red en Colyseus (8 jugadores, hasta 7 oponentes visibles):**
- Snapshot JSON medido sobre 12 entidades en el espacio activo: **`~286 bytes`** (`~2.044 bytes` en estado completo de entidades -> **~86% de ahorro**; aún menor al codificarse con `@colyseus/schema` binario).
- Delta JSON medido (1 movimiento desplazando 1 entidad dentro del mismo espacio): **`~160 bytes`** (**~92% de ahorro** frente a estado completo).
- Con *throttling* recomendado en `apps/multiplayer` (ej. máx. `5 Hz` por oponente en ráfagas con envío *trailing* del último estado), la carga entrante por cliente en JSON se mantiene en **`~5–10 KB/s`** (y menor en binario Colyseus), escalando cómodamente hasta salas de 8 jugadores sin saturar el servidor ni clientes móviles.
- **Privacidad/determinismo:** `MiniBoardView` nunca expone `undoHead` ni `inputs` de los oponentes, evitando fuga de secuencias exactas de solución durante la partida.

---

## 9. Acotación de Ejecución (`GE-04`) y Validador de Niveles (`GR-09`)

### 9.1 Límites Configurables y Propuesta para `maxResolutionStepsPerMove` — `[GE-04]`

> **Estado:** Propuesto en `M1-B` (pendiente de aprobación final del `tech-lead`).

| Parámetro (`EngineLimits`) | Valor por defecto | Origen / Justificación |
| :--- | :---: | :--- |
| `maxGridWidth` | `32` | `GR-09` (configurable) |
| `maxGridHeight` | `32` | `GR-09` (configurable) |
| `maxSpaces` | `64` | `GR-09` (configurable) |
| `maxContainmentDepth` | `16` | `GR-09` (aplica tanto a profundidad acíclica estática como a `containmentStack.length` en runtime) |
| `maxEntitiesPerSpace` | `256` | `GR-09` (configurable) |
| `maxReferencesPerSpace` | `null` | `GR-09` (sin límite funcional fijo por defecto; puede acotarse en políticas anti-DoS) |
| **`maxResolutionStepsPerMove`** | **`1024`** | **`GE-04`:** Salvaguarda determinista adicional a `activePushKeys`/`visitedSubStates` (`GR-06`) y `maxContainmentDepth`. Una cadena acíclica legítima en tableros `32×32` raramente supera 50–200 resoluciones; `1024` da amplio margen (> 4× `maxEntitiesPerSpace` y 32× un lado máximo) garantizando latencia `< 1 ms/mov` en servidor y cliente y mitigando DoS de CPU. |

### 9.2 Las 7 Validaciones Obligatorias de Publicación (`GR-09`)

```ts
export interface ValidationIssue {
  readonly rule: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly severity: "error" | "warning";
  readonly code: string;
  readonly message: string;
  readonly path?: string; // p. ej. "spaces[2].goals[0]" o "entities[4].openings"
}

export interface LevelValidationResult {
  readonly valid: boolean; // true si no existen issues con severity === "error"
  readonly errors: ReadonlyArray<ValidationIssue>;
  readonly warnings: ReadonlyArray<ValidationIssue>;
  readonly metrics: {
    readonly spaceCount: number;
    readonly entityCount: number;
    readonly maxAcyclicDepth: number;
    readonly cyclicSpaceIds: ReadonlyArray<SpaceId>; // informativo; los ciclos válidos NO son error (GR-06)
  };
}
```

| # | Regla obligatoria (`GR-09`) | Comprobaciones exactas (`severity: "error"` salvo indicación) |
| :---: | :--- | :--- |
| **1** | **Exactamente un jugador inicial** | `count(kind === "player") === 1` (`PLAYER_COUNT_INVALID`). Su posición debe estar dentro de límites de su `spaceId` y no coincidir con un `Wall`. |
| **2** | **Referencias a espacios válidas** | `rootSpaceId` existe; `entity.spaceId` existe para toda entidad; `targetSpaceId` existe para todo `container_box` / `recursive_box` (`INVALID_SPACE_REFERENCE`). Toda entrada en `initialContainmentStack` referencia un `instanceId` existente. |
| **3** | **Sin identificadores duplicados ni colisiones iniciales** | Unicidad estricta dentro de `spaceId`, `entityId`, `instanceId` (y `goalId`, `tileId`) (`DUPLICATE_ID`). Cero muros fuera de límites, cero muros duplicados, cero entidades sobre `Wall` y cero entidades solapadas en la misma `(spaceId, x, y)`. |
| **4** | **Aperturas geométricamente válidas (`GR-03`)** | Toda caja contenedora/recursiva tiene entre `1` y `4` aperturas activas (`OPENING_COUNT_INVALID`). Si `openings.UP` o `openings.DOWN` es `true`, `targetSpace.width` debe ser **impar** (`EVEN_SIDE_WITH_OPENING`). Si `openings.LEFT` o `openings.RIGHT` es `true`, `targetSpace.height` debe ser **impar**. El centro exacto es `(longitud - 1) / 2`. **Warning** (no error duro) si la celda central interior contiene un `Wall` estático (`OPENING_BLOCKED_BY_WALL`), pues en runtime queda bloqueada por `GR-03`/`GR-04`. |
| **5** | **Objetivos correctamente configurados (`GR-07`)** | Al menos `1` objetivo con `required: true` (`NO_REQUIRED_GOALS`). Coordenadas dentro de límites y sin `Wall`. `Colored Goal` exige `requiredColor !== null` (`MISSING_GOAL_COLOR`); `Box Goal` y `Player Goal` exigen `requiredColor === null`. Debe existir al menos una entidad capaz de satisfacer cada objetivo (`player` para `Player Goal`, ≥ 1 caja para `Box Goal`, ≥ 1 caja —incluyendo contenedores/recursivas con color— del color indicado para `Colored Goal`). Prohibido combinar en la misma celda objetivos obligatorios mutuamente excluyentes (p. ej. `Player Goal` + `Box Goal` obligatorios). |
| **6** | **Estructura de contención y límites válidos** | Cumplimiento de `EngineLimits` (`1 <= width <= maxGridWidth`, `1 <= height <= maxGridHeight`, `1 <= spaces.length <= maxSpaces`, `entitiesInSpace <= maxEntitiesPerSpace`, `refs <= maxReferencesPerSpace` si no es `null`, `maxResolutionStepsPerMove >= 1`). Profundidad máxima **por camino simple** en DFS desde `rootSpaceId` (deteniendo la rama al revisitar un `spaceId` ya presente en la pila DFS para no rechazar ciclos válidos de `GR-06`) `<= maxContainmentDepth`. Validación de `initialContainmentStack` (`<= maxContainmentDepth`, coherencia de cadena `stack[k].targetSpaceId === stack[k+1].spaceId` — ver §11 Nota menor b). Los espacios con referencias cíclicas se reportan en `metrics.cyclicSpaceIds` (**no** como error). |
| **7** | **Carga y ejecución sin errores** | Construir el estado inicial compilado, calcular `staticDigest` y `stateHash` iniciales y ejecutar una prueba en seco de `step(initialState, { type: "move", direction })` para las 4 direcciones sobre copias aisladas verificando terminación acotada sin excepciones (`DRY_RUN_FAILED`). **Warning** si `initialState.status === "solved"` (`ALREADY_SOLVED_AT_START`). |

> **Nota sobre resolubilidad en 3 niveles (`GR-09`):** `validateLevel` cubre la validación estructural/en seco obligatoria para todas las categorías. La política adicional por categoría se aplica en `apps/api` / `packages/level-editor`: **oficiales** (prueba por *solver* o validación manual documentada), **comunitarios** (estructural + marca opcional `author_tested`) y **competitivos** (resolución `verified` obligatoria mediante `verifyReplay` antes de habilitar ranking o retos diarios).

---

## 10. Catálogo de Casos Límite y Paradojas (Base para `M1-C` / *Golden Fixtures*)

La siguiente tabla sirve como fuente trazable directa para que `qa-engineer` derive los *golden fixtures* y pruebas deterministas en `tests/unit/README.md` (`M1-C`).

| ID | Categoría | Escenario / Precondición | Acción | Resultado determinista esperado | Evento / `RejectionReason` | Reglas |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `EC-01` | Movimiento | `Player` en celda `(1,1)`, `(2,1)` vacía | `move RIGHT` | `Player` en `(2,1)`; `moveCount + 1` | `entity_moved` (`direct`) | `GR-02`, `GR-08` |
| `EC-02` | Movimiento | `Player` frente a `Wall` | `move RIGHT` | Estado intacto; `moveCount` sin cambio | `action_rejected` (`BLOCKED_BY_WALL`) | `GR-02`, `GR-08` |
| `EC-03` | Movimiento | `Player` + 3 cajas en fila + celda vacía al final | `move RIGHT` | Las 4 entidades avanzan +1; **`moveCount + 1`** (no +4) | 4 × `entity_moved` (`stepDepth` `0..3`) | `GR-02`, `GR-08` |
| `EC-04` | Movimiento | `Player` se aleja de una caja adyacente atrás | `move RIGHT` | Solo avanza `Player`; la caja no se mueve (sin *pulling*) | 1 × `entity_moved` | `GR-02` |
| `EC-05` | Movimiento | `Player` en borde de `rootSpace` | `move LEFT` | Estado intacto; no sale del universo | `action_rejected` (`BLOCKED_BY_BOUNDARY`) | `GR-04` |
| `EC-06` | Entrada | Contenedor `B` con apertura `LEFT` y celda libre detrás de `B` | `move RIGHT` hacia `B` | **Prioridad empuje:** `B` se desplaza; `Player` **NO** entra | 2 × `entity_moved` | `GR-03` |
| `EC-07` | Entrada | Contenedor `B` bloqueado por `Wall`, apertura `LEFT`, celda interior central vacía | `move RIGHT` hacia `B` | `Player` entra a `(0, (h-1)/2)` de `B`; stack `[I_B]` | `entered_box` (`entrySide: "LEFT"`) | `GR-03`, `GE-03` |
| `EC-08` | Entrada | Contenedor `B` bloqueado por `Wall`, caja `C` en celda central interior con espacio detrás | `move RIGHT` hacia `B` | `C` se empuja a `(1, cy)` y `Player` entra a `(0, cy)` atómicamente | `entity_moved` (`C`) + `entered_box` (`Player`) | `GR-03`, `GR-02` |
| `EC-09` | Entrada | Contenedor `B` bloqueado, caja `C` en celda central interior contra `Wall` | `move RIGHT` hacia `B` | Cancelación atómica; `Player`, `B` y `C` intactos | `action_rejected` (`BLOCKED_BY_WALL`) | `GR-03`, `GR-02` |
| `EC-10` | Entrada | Contenedor `B` bloqueado, sin apertura en el lado `LEFT` | `move RIGHT` hacia `B` | Cancelación atómica; no entra | `action_rejected` (`OPENING_MISSING`) | `GR-03` |
| `EC-11` | Entrada | Contenedor `B` (4 aperturas), caja `S` empujada contra `B` bloqueado | `move RIGHT` empujando `S` | `S` entra en `B` (`S.containmentStack = [I_B]`); `Player` ocupa la celda de `S` | `entered_box` (`S`, `pushed`) + `entity_moved` (`Player`) | `GR-03`, `GR-01` |
| `EC-12` | Color ortogonal | `Container Box` roja (o `Recursive Box` azul) sobre `Colored Goal` del mismo color | `move` ubicándola | Objetivo satisfecho; color diferente no lo satisface | `goal_state_changed` | `GR-01`, `GR-07` |
| `EC-13` | Salida | `Player` en borde central derecho de `B` (`openings.RIGHT = true`), exterior libre | `move RIGHT` | `Player` sale a `(B.x + 1, B.y)` en espacio padre; pop de `I_B` | `exited_box` (`exitSide: "RIGHT"`) | `GR-04`, `GE-03` |
| `EC-14` | Salida | `Player` en borde lateral no central `(w-1, 0)` de espacio `5×5` | `move RIGHT` | Cancelación atómica; solo el centro `(4, 2)` permite salida | `action_rejected` (`OPENING_NOT_CENTERED_OR_EVEN_SIDE`) | `GR-03`, `GR-04` |
| `EC-15` | Salida | `Player` en borde central derecho de `B`, `B.openings.RIGHT = false` | `move RIGHT` | Cancelación atómica; apertura de salida ausente | `action_rejected` (`OPENING_MISSING`) | `GR-04` |
| `EC-16` | Salida | `Player` en borde central derecho de `B`, `Wall` en `(B.x + 1, B.y)` | `move RIGHT` | Cancelación atómica; salida bloqueada | `action_rejected` (`BLOCKED_BY_WALL`) | `GR-04` |
| `EC-17` | Salida / Nota (a) | `Player` sale de `B` hacia `(B.x + 1, B.y)` ocupada por caja empujable `C` | `move RIGHT` | **Pendiente de confirmación (§11a):** Rec.: `C` se empuja y `Player` sale. Alt.: `BLOCKED_BY_ENTITY`. | `entity_moved` + `exited_box` *(o `action_rejected`)* | `GR-04`, §11(a) |
| `EC-18` | Espacio compartido | `I_1` e `I_2` referencian `S_shared`; `Player` entra por `I_1`, mueve caja `C` adentro, sale | `move` entrada -> empuje -> salida | Cambio de `C` visible en `I_1` e `I_2`; `Player` sale por **`I_1`** (LIFO del stack) | `exited_box` (`containerInstanceId: I_1`) | `GR-04`, `GR-05` |
| `EC-19` | Espacio compartido | `I_1` e `I_2` referencian `S_shared`; `I_1` se mueve de `(2,2)` a `(4,2)` mientras `Player` (stack `[I_1]`) está dentro | `move` salida tras mover `I_1` | `Player` sale adyacente a la **nueva** posición `(4,2)` de `I_1` | `exited_box` (`containerInstanceId: I_1`) | `GR-04`, `GR-05` |
| `EC-20` | Espacio compartido | `Player` (stack `[I_1]`) empuja caja `C` (con `initialContainmentStack: [I_2]`) hacia la salida de `S_shared` | `move RIGHT` | `C` sale por **`I_2`** (su propio stack), mientras `Player` conserva `[I_1]` | `exited_box` (`C`, `I_2`) + `entity_moved` (`Player`) | `GR-04`, `GR-05` |
| `EC-21` | Espacio compartido / Nota (b) | Entidad nace en `S_shared` sin `initialContainmentStack` e intenta salir | `move RIGHT` | **Pendiente de confirmación (§11b):** Rec.: `AMBIGUOUS_EXIT_STACK` (sin elegir clon arbitrario). | `action_rejected` (`AMBIGUOUS_EXIT_STACK`) | `GR-04`, `GR-05`, §11(b) |
| `EC-22` | Salida anidada | `B` está pegado al borde de `A` alineado con apertura; `Player` sale de `B` | `move RIGHT` | Salida encadenada de `B` a `A` y de `A` a espacio raíz si todo está libre y el stack es `[I_A, I_B]` (con `pop` LIFO de `I_B` y luego `I_A`) | 2 × `exited_box` secuenciales (`I_B` -> `A`, luego `I_A` -> raíz) | `GR-04`, `GE-03` |
| `EC-23` | Paradoja válida | `Recursive Box R` en `S_R` apunta a `S_R`; `R` bloqueada contra muro; `Player` entra en `R` | `move RIGHT` | `Player` aterriza en `(0, cy)` de `S_R` con stack `[I_R]` (1 paso, sin bucle) | `entered_box` (`fromSpaceId === toSpaceId`) | `GR-06` |
| `EC-24` | Paradoja / Ciclo | Cadena circular de empuje (`A` bloqueado -> empuje entra en `B` -> empuja `A` en la misma `(spaceId, x, y, dir)`) | `move RIGHT` | Cancelación atómica; estado y `moveCount` idénticos | `action_rejected` (`CYCLE_DETECTED`) | `GR-06`, `GR-02` |
| `EC-25` | Acotación profundidad | `Player` entra repetidamente en `Recursive Box` (stack `[I_R, ...]` llega a `16`) | Entrada #17 | Cancelación atómica; stack se mantiene en `16` | `action_rejected` (`MAX_DEPTH_EXCEEDED`) | `GR-09`, `GR-06` |
| `EC-26` | Acotación pasos | Cadena compleja artificial diseñada para superar `maxResolutionStepsPerMove` (ej. test con límite `8`) | `move RIGHT` | Cancelación atómica sin lanzar excepción ni colgarse | `action_rejected` (`MAX_RESOLUTION_STEPS_EXCEEDED`) | `GE-04`, `GR-06` |
| `EC-27` | Victoria y progreso | 2 objetivos obligatorios (`Box Goal` externo + `Colored Goal` anidado) + 1 opcional | Cubrir 1 obligatorio -> 2 obligatorios | Paso 1: `progressBps = 5000`, `playing`. Paso 2: `progressBps = 10000`, `solved` aunque opcional siga libre | `goal_state_changed` + `level_solved` | `GR-07`, `GR-11` |
| `EC-28` | Historial `normal` | 15 movimientos -> 15 `undo` -> `reset` | Secuencia `move`/`undo`/`reset` | `undo` nunca descuenta (queda en 15); `undo` #16 -> `NOTHING_TO_UNDO`; `reset` deja `moveCount = 0`, `undoCount = 0` | `undo_applied` / `reset_applied` | `GR-08` |
| `EC-29` | Historial `competitive` | `maxUndoCount = 10` (y variante `3`): 12 movimientos -> 10 `undo` -> `undo` #11 -> `reset` | Secuencia competitiva | `undo` #1..10 aceptados (`moveCount = 12`); `undo` #11 -> `UNDO_LIMIT_REACHED`; `reset` conserva `moveCount = 12`, `undoCount = 10` | `undo_applied` / `action_rejected` / `reset_applied` | `GR-08`, `GR-11` |
| `EC-30` | Replay round-trip | Nivel resuelto en 30 movimientos válidos (con 2 `undo` en competitivo) | `verifyReplay(level, replay)` | `valid: true`, `solved: true`, 30 `stepHashes` validados, checkpoint #1 (`moveSeq = 25`) validado | N/A | `GR-12`, `GE-01` |
| `EC-31` | Replay manipulado | Alterar `stepHashes[11]`, `checkpoints[0].stateHash`, `initialStateHash` o `finalStateHash` | `verifyReplay(level, replay)` | `valid: false` con `STEP_HASH_MISMATCH` / `CHECKPOINT_MISMATCH` / `INITIAL_HASH_MISMATCH` / `FINAL_HASH_MISMATCH` | N/A | `GR-12` |
| `EC-32` | Determinismo visual | Ejecutar misma secuencia inyectando metadatos visuales/tiempo distintos (`executionTimeMs`) | Comparar `stateHash` | Idéntico hash SHA-256 bit a bit | N/A | `GR-12`, `GE-01` |
| `EC-33` | Validación `GR-09` | Niveles inválidos: 0/2 jugadores, `spaceId` colgante, ID duplicado, apertura en lado par (`4×5` con apertura `UP`), 0 obligatorios, profundidad acíclica `17`, `33×10`, `257` entidades en espacio | `validateLevel(level)` | `valid: false` con regla exacta `1..6` y código específico | `ValidationIssue` (`error`) | `GR-09`, `GR-03` |
| `EC-34` | Validación ciclo válido | Nivel con ciclo estructural `A <-> B` y profundidad acíclica `<= 16` | `validateLevel(level)` | `valid: true`; `cyclicSpaceIds` informa `A` y `B` (no bloquea publicación) | Cero errores | `GR-06`, `GR-09` |
| `EC-35` | Mini-tablero `MP-02` | Sala de 8 jugadores; jugador dentro de espacio `S_1` | `extractMiniBoardView` / `diffMiniBoardView` | Solo `activeSpaceIndex` de `S_1` y tuplas `[entityIndex, x, y]`; patch omite entidades sin cambios | N/A | `MP-01`, `MP-02` |
| `EC-36` | `Special Tile` MVP | Nivel incluye `specialTiles` con tipo placeholder | `createInitialState` + `step` | Carga válida y comportamiento no-op (punto de extensión sin efecto en MVP) | Sin error | `GR-01` |

---

## 11. Formalización Explícita de las 2 Notas Menores de `GAME_RULES.md §4`

> [!IMPORTANT]
> **NO ASUMIR SILENCIOSAMENTE:** Conforme a [GAME_RULES.md §4](./GAME_RULES.md) y la regla de no invención, los dos siguientes puntos presentan la **recomendación técnica de `M1-B`** y quedan **marcados explícitamente para confirmación del usuario antes de iniciar la Fase 2** (implementación de `packages/game-engine`).

### (a) Simetría de empuje en salida recursiva (`GR-04`)

- **Escenario:** Una entidad (`Player` o caja) intenta salir por la apertura central de un contenedor padre hacia la casilla inmediatamente exterior `(ox, oy)` del espacio padre, y dicha casilla está ocupada por una caja empujable `outerBox` (no por un `Wall`).
- **Recomendación técnica (`M1-B`):** **Permitir empuje atómico en la salida** reutilizando `resolvePush(outerBox, dir, ...)` — exactamente simétrico con la regla de entrada ya confirmada en `GR-03` §4.2 ("la entrada es válida si la celda central de entrada está vacía o contiene una caja empujable que puede desplazarse atómicamente en la misma dirección").
- **Alternativa conservadora:** Interpretar `GR-04` paso 2 de manera estricta y exigir que la celda exterior `(ox, oy)` esté **vacía**, rechazando con `BLOCKED_BY_ENTITY` cuando haya cualquier caja allí.
- **Impacto acotado:** Una sola bifurcación en Rama B (paso 8 de §5.4) y el fixture `EC-17`.
- **Estado:** `[PENDIENTE DE CONFIRMACIÓN DEL USUARIO ANTES DE FASE 2]`.

### (b) Declaración del stack de contención inicial en espacios compartidos (`GR-05` / `GR-04`)

- **Escenario:** Un nivel define una entidad (`Player` o caja) que **comienza la partida** dentro de un espacio compartido `S_shared` referenciado por `>= 2` instancias físicas (`I_1`, `I_2`). Si dicha entidad intenta salir de `S_shared` sin haber atravesado previamente ninguna de las dos instancias, su `containmentStack` está vacío y no existe una instancia padre única.
- **Recomendación técnica (`M1-B`):**
  1. Incluir el campo opcional `initialContainmentStack?: ReadonlyArray<InstanceId>` en `EntityDefinition` (`packages/shared`).
  2. En `validateLevel` (regla #6), emitir **advertencia** (`SHARED_SPACE_SPAWN_WITHOUT_STACK`) si una entidad nace en un espacio con `>= 2` referencias y omite `initialContainmentStack`, o validar estrictamente la cadena cuando sí se declara.
  3. En runtime (`step`), si una entidad intenta salir de un espacio compartido con stack vacío o desalineado, **rechazar atómicamente** con `AMBIGUOUS_EXIT_STACK` (nunca adivinar una instancia arbitraria, preservando determinismo total).
- **Alternativa estricta:** Convertir `SHARED_SPACE_SPAWN_WITHOUT_STACK` en **error bloqueante** de publicación en la regla #6 de `GR-09` para obligar a todo diseñador a declarar el stack inicial explícitamente.
- **Impacto acotado:** Campo opcional `initialContainmentStack` en `EntityDefinition` (`packages/shared`), regla #6 de `validateLevel` y fixture `EC-21`.
- **Estado:** `[PENDIENTE DE CONFIRMACIÓN DEL USUARIO ANTES DE FASE 2]`.

---

## 12. Estrategia de Pruebas (`Vitest`)

- **Pruebas unitarias:** Cobertura del 100% de `EC-01..EC-36` (movimiento, colisión, prioridad empuje-antes-de-entrar, composición ortogonal de color, salida LIFO, ciclos/paradojas, límites `GR-09`, `undo`/`reset` por modo).
- **Vectores criptográficos:** Validar SHA-256 TS puro (`GE-01`) contra vectores oficiales NIST FIPS 180-4 (incluyendo mensajes vacíos, cortos, exactos de 55/56/64 bytes y largos multi-bloque).
- **Golden fixtures:** Niveles JSON versionados con secuencias esperadas, `stepHashes`, `checkpoints` cada 25 movimientos válidos y `finalStateHash`.
- **Round-trip y manipulación de replays:** Verificar que todo replay legítimo pasa `verifyReplay` y que cualquier alteración de `inputs`, `initialStateHash`, `stepHashes`, `checkpoints`, `moveCount`, `undoCount` o `finalResult` es rechazada con el código exacto.
- **Seguridad y *fuzzing* determinista:** Generación con semilla fija (en el arnés de pruebas, nunca dentro del motor) de niveles malformados, ciclos profundos y secuencias aleatorias de acciones garantizando inmutabilidad de `state`, terminación acotada (`maxResolutionStepsPerMove`) y cero excepciones no controladas.
- **Propiedades de proyección:** Verificar que `extractMiniBoardView` + `diffMiniBoardView` reconstruyan exactamente la vista del espacio activo y respeten el presupuesto de tamaño para salas de 8 jugadores (`MP-02`).

---

## 13. Cuestiones Técnicas (`GE-01` a `GE-06`)

| ID | Estado | Resumen de resolución / propuesta |
| :--- | :--- | :--- |
| **`GE-01`** | **Propuesto en `M1-B`** *(aprobación final pendiente)* | **SHA-256 síncrono en TypeScript puro (FIPS 180-4)** con codificación UTF-8 interna pura y salida hex de 64 chars sobre serialización JSON canónica inyectiva con `staticDigest` precomputado (§7.1–7.2). |
| **`GE-02`** | **Política resuelta (`GR-08`); compactación propuesta en `M1-B`** | Pila enlazada persistente `O(1)` de `UndoDelta` (solo entidades afectadas), *zero-copy* de `CompiledStaticLevel`, ventana acotada a `remainingUndos` en modo competitivo y checkpoints completos únicamente cada 25 movimientos en replays (§6.2). |
| **`GE-03`** | **Propuesto en `M1-B`** *(aprobación final pendiente)* | Unión discriminada `EngineEvent[]` con `eventIndex` y `stepDepth` (`entity_moved`, `entered_box`, `exited_box`, `goal_state_changed`, `level_solved`, `undo_applied`, `reset_applied`, `action_rejected`) + proyecciones compactas `MiniBoardView` / `MiniBoardPatch` para `MP-02` (§8). |
| **`GE-04`** | **Propuesto en `M1-B`** *(aprobación final pendiente)* | `maxResolutionStepsPerMove = 1024` configurable en `EngineLimits`, complementando detección de ciclos (`activePushKeys`, `activeEntryKeys`, `visitedSubStates`) y `maxContainmentDepth = 16` (§9.1). |
| **`GE-05`** | **Resuelto** *(coordinado con `API-05` y `ADR-0007`)* | Versionado tripartito definido en [API_CONTRACTS.md](./API_CONTRACTS.md): `levelSchemaVersion` entero incremental (actual **`2`**, con *upcaster* `v1 -> v2` en `@parabox/level-editor`), `engineRulesVersion` SemVer (actual **`"2.0.0"`**) y `replayFormatVersion` entero incremental (`1`). |
| **`GE-06`** | **Fuera de MVP** | Soporte opcional de *hints* o detección automática de *deadlock* — diferido fuera de MVP salvo confirmación futura. |

---

## 14. Enmienda Autoritativa `v2.0.0` (Fase 4.5 — Patrick's Parabox)

Conforme a [ADR-0007](./ADR/0007-phase4-5-patricks-parabox-v2.md), el motor **`engineRulesVersion = "2.0.0"`** (`CURRENT_LEVEL_SCHEMA_VERSION = 2`) introduce los siguientes cambios normativos sobre la especificación base `v1.0.0`:

1. **Modelo de datos (`@parabox/shared`):**
   - `ContainerBoxEntityDefinition` y `RecursiveBoxEntityDefinition` eliminan `openings` y añaden `immovable?: boolean` (defecto `false`).
   - `SpaceDefinition` añade `themeColor?: ColorId | null` (**puramente visual**, estrictamente excluido de `computeStaticDigest` y `computeStateHash` por `GR-12`).
   - `MoveCause = "direct" | "pushed" | "swallowed"`.
   - `RejectionReason` añade `"BLOCKED_BY_IMMOVABLE"` (13 códigos totales).
   - Hash canónico actualizado con etiquetas de dominio `PARABOX_STATIC_V2`, `PARABOX_STATE_V2` y `PARABOX_BOARD_V2` (reemplazando `openings` por `e.immovable` en la serialización de entidades).
2. **Aperturas perimetrales reales (Opción A):**
   - **Entrada (`canEnterSpaceFromSide(space, entrySide)`):** válida solo si la dimensión perpendicular a `entrySide` es **impar** (`OPENING_NOT_CENTERED_OR_EVEN_SIDE` si es par) y la celda central exacta `(len - 1) / 2` en el borde `entrySide` **no es un muro** (`OPENING_MISSING` si es muro).
   - **Salida (`canExitFromBorderCell(space, pos, dir)`):** válida desde **cualquier celda no-muro** situada en el borde `dir` (`y === 0` para `UP`, `y === h - 1` para `DOWN`, `x === 0` para `LEFT`, `x === w - 1` para `RIGHT`), incluso en lados pares o con múltiples aperturas laterales en bloques `>= 5×5`.
3. **Prioridad de resolución en Rama A (`resolvePush`):**
   - Si `entity.immovable === true`: rechazar inmediatamente con `BLOCKED_BY_IMMOVABLE` (nunca se mueve ni puede ser tragada).
   - Ante celda ocupada por `occupant` en `dest`:
     1. **Push:** intentar `resolvePush(occupant, dir, stepDepth + 1, "pushed", ctx)`.
     2. **Enter:** si Push falla (con error recuperable) y `occupant` es contenedor, intentar introducir `entity` en `occupant` por `entrySide = opposite(dir)` si `canEnterSpaceFromSide(occupant.targetSpace, entrySide)`.
     3. **Eat / Swallow:** si Enter falla (con error recuperable), `entity` es contenedor móvil (`!entity.immovable`), `occupant` no es `immovable` y `canEnterSpaceFromSide(entity.targetSpace, dir)`:
        - Validar `entity.containmentStack.length + 1 <= maxContainmentDepth` y `activeEntryKeys` para `(occupant.entityId, entity.instanceId, dir)`.
        - Calcular celda central interior `swallowPos = getCentralOpeningCell(entity.targetSpace, dir)`. Si está ocupada, empujar su ocupante en dirección **`opposite(dir)`** con `cause: "swallowed"`.
        - Trasladar `occupant` a `(entity.targetSpaceId, swallowPos)` con `containmentStack = [...entity.containmentStack, entity.instanceId]`, emitir `entered_box` (`entrySide: dir`, `direction: opposite(dir)`, `cause: "swallowed"`), y mover `entity` a `dest` emitiendo `entity_moved`.
4. **Transferencia directa Caja→Caja y Exit-Swallow en Rama B (`resolveExitChain`):**
   - Al salir `entity` de `parentContainer` hacia `(parentSpace, outPos)` ocupada por `outerOccupant`:
     1. **Push exterior (`§11a`):** intentar `resolvePush(outerOccupant, dir, stepDepth + 1, "pushed", ctx)`.
     2. **Direct Box→Box Transfer:** si Push falla (recuperable) y `outerOccupant` es contenedor con `canEnterSpaceFromSide(outerOccupant.targetSpace, opposite(dir))`, ejecutar transferencia atómica: `entity` hace `pop` de los contenedores salidos, `push` de `outerOccupant.instanceId` y aterriza en el centro de `opposite(dir)` dentro de `outerOccupant.targetSpace` (empujando ocupantes interiores en `dir` si procede), emitiendo `exited_box` por cada contenedor abandonado seguido de `entered_box` hacia `outerOccupant`.
     3. **Exit-Swallow:** si ni Push ni Transfer tuvieron éxito, `entity` es contenedor móvil, `outerOccupant` no es `immovable` y `canEnterSpaceFromSide(entity.targetSpace, dir)`, `entity` traga a `outerOccupant` (asignando `outerOccupant.containmentStack = [...postExitStackOfEntity, entity.instanceId]`) y luego completa su salida a `(parentSpace, outPos)`.
5. **Validación estructural `GR-09` (`v2.0.0`):**
   - **Regla #4:** rechaza contenedores cuyo `targetSpace` tiene 0 celdas de borde no-muro (`NO_OPEN_BORDER_CELLS`); emite advertencia no bloqueante (`CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY`) si existen salidas de borde pero ninguna entrada central impar.
   - **Regla #5:** exige exactamente 1 `Player Goal` obligatorio (`MISSING_REQUIRED_PLAYER_GOAL` si `0`, `MULTIPLE_REQUIRED_PLAYER_GOALS` si `> 1`).
6. **Nuevos casos límite (`EC-37..EC-43`):**
   - `EC-37`: Bloque `5×5` con aperturas en `(1,0)` y `(3,0)` y muro en `(2,0)` -> entrada externa desde arriba rechazada (`OPENING_MISSING`), salida interna por `(1,0)` y `(3,0)` aceptada.
   - `EC-38`: Bloque de lado par `4×4` con hueco en `(1,0)` -> entrada rechazada (`OPENING_NOT_CENTERED_OR_EVEN_SIDE`), salida interna aceptada.
   - `EC-39`: Eat / Swallow de `Solid Box` bloqueada contra muro por contenedor abierto en `dir` -> `entered_box` (`cause: "swallowed"`, `entrySide: dir`, `direction: opposite(dir)`) + avance atómico del contenedor.
   - `EC-40`: Prioridad `Push -> Enter -> Swallow` entre dos contenedores adyacentes.
   - `EC-41`: Transferencia directa Caja→Caja (`exit A -> enter B` cuando `B` está bloqueado contra muro) -> `exited_box(A)` + `entered_box(B)`.
   - `EC-42`: Contenedor `immovable: true` -> no puede ser empujado ni tragado (`BLOCKED_BY_IMMOVABLE`), pero admite entrada/salida normal.
   - `EC-43`: Validación Regla #5 exige exactamente 1 `Player Goal` obligatorio y `SpaceDefinition.themeColor` no altera `stateHash` (`GR-12`).

---

## 15. Enmienda Autoritativa `v3.0.0` (Fase 4.6 — Opción B: Flip, Swap, Special Tiles, `∞` & `ε`)

Conforme a [ADR-0008](./ADR/0008-phase4-6-patricks-parabox-v3-rtt-difficulty-mobile.md), **`engineRulesVersion = "3.0.0"`** (`CURRENT_LEVEL_SCHEMA_VERSION = 3`) extiende el motor determinista sobre el multigrafo existente:

1. **Contratos `@parabox/shared` y Hash `v3`:**
   - Nuevas entidades: `swap_box` (con `color?`), `infinity_box` (con `instanceId`, `targetSpaceId`, `color`, `immovable?`, `flipH?`, `flipV?`), `epsilon_box` (con `instanceId`, `color`, `immovable?`, `flipH?`, `flipV?`); `container_box` y `recursive_box` añaden `flipH?: boolean`, `flipV?: boolean`.
   - `MoveCause` añade `"swapped"`; `RejectionReason` añade `"BLOCKED_BY_GATE"` y `"BLOCKED_BY_ONE_WAY"` (15 códigos).
   - Etiquetas canónicas: `PARABOX_STATIC_V3`, `PARABOX_STATE_V3`, `PARABOX_BOARD_V3` serializando `e.flipH` y `e.flipV` (manteniendo `themeColor` excluido).
2. **Flip / Mirror (`flipH`, `flipV`):**
   - `transformDirection(dir, flipH, flipV)` invierte `LEFT ↔ RIGHT` si `flipH`, `UP ↔ DOWN` si `flipV`.
   - Entrada externa en `dir`: toca cara externa `opposite(dir)` -> borde interior `innerEntrySide = transformDirection(opposite(dir), flipH, flipV)` -> empuje interior en `transformDirection(dir, flipH, flipV)`.
   - Salida interna por borde `innerDir`: emerge por cara externa `outerDir = transformDirection(innerDir, flipH, flipV)` en `(parentPos + vec(outerDir))` conservando `outerDir`.
   - Swallow en `moveDir`: entra por borde interior `transformDirection(moveDir, flipH, flipV)` empujando hacia adentro en su opuesto.
3. **Swap Box (`swap_box`):**
   - Primero intenta empuje estándar; si falla con bloqueo recuperable (no ciclo/límite) y ni empujador ni objetivo son `immovable`, intercambian atómicamente `(spaceId, position, containmentStack)` emitiendo dos `entity_moved` con `cause: "swapped"`. Nunca intercambia con `Wall` ni con puertas cerradas.
4. **Special Tiles Activas (`pressure_plate`, `gate`, `one_way`, `ice`):**
   - `pressure_plate` (`{ channel }`): activa cuando cualquier entidad móvil ocupa su celda (evaluación global inter-espacial sobre `baseState` al iniciar el `step()`).
   - `gate` (`{ channel, inverted? }`): cerrada rechaza entrada con `BLOCKED_BY_GATE`; abierta es transitable (incluso como apertura de borde perimetral). Entidades ya situadas sobre una puerta que se cierra pueden salir de ella normalmente.
   - `one_way` (`{ direction }`): solo permite ingresar en la casilla moviéndose en `direction` (`BLOCKED_BY_ONE_WAY` en caso contrario).
   - `ice` (`{}`): tras aterrizar (excepto `swapped`), la entidad continúa deslizándose celda a celda en la misma dirección dentro del mismo `step()` atómico (acotado por `maxResolutionStepsPerMove` y ciclos) hasta salir del hielo o detenerse limpiamente ante un obstáculo.
5. **Infinity (`∞`) y Epsilon (`ε`) — Nodos Virtuales Deterministas:**
   - `infinity_box`: al entrar accede a `targetSpaceId`; al salir de `targetSpaceId` con `containmentStack` vacío (tope del ciclo) asciende al espacio envolvente virtual `5×5` sin muros `"__inf:<baseInstanceId>:1"` con ancla inamovible en `(2, 2)` apuntando de vuelta a `targetSpaceId` (y `"__inf:...:k"` → `"__inf:...:(k+1)"` hasta `maxContainmentDepth`).
   - `epsilon_box`: su interior es la cadena virtual de cámaras `3×3` sin muros `"__eps:<baseInstanceId>:k"` (`1 <= k <= maxContainmentDepth`) con núcleo virtual inamovible en `(1, 1)` apuntando a `k + 1`; salir deshace la pila LIFO hasta retornar al espacio padre.
   - `extractMiniBoardView`: proyecta espacios virtuales al índice del espacio estático base para preservar `MiniBoardViewSchema` (`MP-02`).
6. **Nuevos casos límite (`EC-44..EC-51`):**
   - `EC-44`: Contenedor `flipH: true` — entrada `RIGHT` aterriza en borde interior `RIGHT` empujando `LEFT`; salida por borde `RIGHT` emerge a la `LEFT` del contenedor.
   - `EC-45`: `Swap Box` empujada contra muro intercambia atómicamente con `Player` (`cause: "swapped"`); no intercambia con `immovable`.
   - `EC-46`: `pressure_plate` en espacio interior abre `gate` en espacio raíz (y en borde perimetral); puerta cerrada rechaza con `BLOCKED_BY_GATE`.
   - `EC-47`: `one_way` permite paso en `config.direction` y rechaza con `BLOCKED_BY_ONE_WAY` en las otras 3 direcciones.
   - `EC-48`: `ice` desliza entidad/caja hasta topar con muro o cruzar portal en un solo `step()` atómico (`moveCount + 1`).
   - `EC-49`: `infinity_box` — salir de `targetSpaceId` con stack vacío asciende a `"__inf:...:1"`, rodear `(2, 2)` y re-entrar por otro lado (y persistir cajas dejadas en `"__inf:...:1"`).
   - `EC-50`: `epsilon_box` — entrar en `ε`, navegar alrededor de `(1, 1)` o descender a `"__eps:...:2"`, empujar cajas en profundidad y salir preservando `undo`/`reset`/`verifyReplay`.
   - `EC-51`: `MiniBoardView` válido con jugador en espacio virtual `__inf:` / `__eps:` y `upcaster` `v1 → v2 → v3`.
