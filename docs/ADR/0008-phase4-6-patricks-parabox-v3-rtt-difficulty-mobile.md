# ADR-0008: Evolución `v3.0.0` — Recursive RTT & Nested Viewports, Opción B (`Flip`, `Swap`, `Special Tiles`, `∞`/`ε`), Dificultad BFS y UI Móvil (Fase 4.6)

- **Estado:** Aceptado
- **Fecha:** 2026-12-24
- **Autor:** `tech-lead`
- **Ámbito:** `docs/GAME_RULES.md`, `docs/GAME_ENGINE_DESIGN.md`, `packages/shared/**`, `packages/game-engine/**`, `packages/level-editor/**`, `supabase/**`, `apps/api/**`, `apps/web/**`, `tests/**`
- **Relacionado:** [ADR-0002](./0002-game-rules-and-competitive-contracts.md), [ADR-0007](./0007-phase4-5-patricks-parabox-v2.md)

---

## 1. Contexto

Tras probar localmente la Fase 4.5 (`v2.0.0`), el usuario aprobó la ejecución de la **Fase 4.6** seleccionando la **Opción B (Full Patrick's Parabox Signature)** sobre cinco ejes prioritarios antes de iniciar la Fase 5 (`apps/multiplayer` Colyseus):

1. **Animación fluida de entrada/salida con *Recursive Render-to-Texture (RTT)* y *Nested Viewports*:** el espacio padre real debe permanecer visible alrededor del tablero interior con continuidad geométrica 1:1 y reflejo simultáneo del movimiento; las transiciones `entered_box`/`exited_box` deben ejecutar zoom logarítmico continuo + cruce físico del umbral sin bloquear inputs rápidos.
2. **Mecánicas completas de Opción B (`engineRulesVersion: '3.0.0'`, `levelSchemaVersion: 3`):**
   - Contenedores **Flip / Mirror** (`flipH`, `flipV`).
   - **Swap Box** (`kind: 'swap_box'`, `cause: 'swapped'`).
   - **Special Tiles activas** (`pressure_plate`, `gate`, `one_way`, `ice`) sobre la extensión ya prevista en `GR-01`.
   - **Infinity (`∞`, `kind: 'infinity_box'`)** y **Epsilon (`ε`, `kind: 'epsilon_box'`)** modelados como nodos virtuales deterministas sobre el multigrafo dirigido del motor.
3. **Niveles desafiantes de verdad:** rediseño de los 15 niveles de campaña (retos multi-etapa con `parMoves` reales de `8` a `35`, auditados por BFS) y nuevo generador procedural basado en **exploración de espacio de estados BFS + filtro anti-trivialidad**.
4. **Confirmación de arquitectura de grafos:** el motor ya usa un multigrafo dirigido (`spacesById` + `refsByTargetSpaceId` + Tarjan SCC + `containmentStack` LIFO); `∞` y `ε` se incorporan como nodos virtuales puros sobre ese grafo sin reescribirlo.
5. **Interfaz Móvil Simplificada (`100dvh` sin scroll):** pantalla de juego limpia para móvil (`< 768px`) y modo Focus en escritorio, con barra superior compacta, *bottom-sheet* de telemetría `⋮`, gestos *swipe* directos en canvas, D-Pad de pulgares y franja superior preparada para oponentes/mini-tableros de la Fase 5 Multijugador.

---

## 2. Decisiones Normativas (`v3.0.0`)

### 2.1 Versionado y Hash Canónico (`GE-05`, `GR-12`)

- `CURRENT_LEVEL_SCHEMA_VERSION`: **`2` -> `3`** (con `LEVEL_UPCASTERS[2]` en `@parabox/level-editor` encadenando `v1 → v2 → v3`).
- `ENGINE_RULES_VERSION`: **`"2.0.0"` -> `"3.0.0"`**.
- Etiquetas de hash canónico actualizadas a `PARABOX_STATIC_V3`, `PARABOX_STATE_V3` y `PARABOX_BOARD_V3`, serializando `flipH` y `flipV` por entidad y las coordenadas canónicas (incluyendo espacios virtuales `__inf:*` / `__eps:*`), manteniendo `SpaceDefinition.themeColor` estrictamente excluido (`GR-12`).

### 2.2 Flip / Mirror Containers (`flipH?: boolean`, `flipV?: boolean`)

- Disponibles en `container_box`, `recursive_box`, `infinity_box` y `epsilon_box` (defecto `false`).
- La función involutiva `transformDirection(dir, flipH, flipV)` invierte `LEFT ↔ RIGHT` si `flipH` y `UP ↔ DOWN` si `flipV`.
- **Entrada:** al empujar hacia el contenedor en dirección externa `dir`, la cara externa tocada es `opposite(dir)`, que corresponde al borde interior `innerEntrySide = transformDirection(opposite(dir), flipH, flipV)`; la entidad entra por el centro impar de `innerEntrySide` moviéndose hacia adentro en `innerDir = transformDirection(dir, flipH, flipV)`.
- **Salida:** al salir desde el borde interior `innerDir`, la entidad emerge por la cara externa `outerDir = transformDirection(innerDir, flipH, flipV)` en `(parentPos + vec(outerDir))` conservando `outerDir` para empujes/transferencias exteriores.
- **Swallow:** la cara frontal externa `moveDir` corresponde al borde interior `innerFrontSide = transformDirection(moveDir, flipH, flipV)`, empujando ocupantes interiores en `opposite(innerFrontSide)`.

### 2.3 Swap Box (`kind: 'swap_box'`, `MoveCause: 'swapped'`)

- Entidad móvil empujable (con `color?: ColorId | null` opcional para compatibilidad con metas `box` y `colored`).
- **Prioridad:** primero intenta empuje estándar (`resolvePush`). Si el empuje falla por bloqueo recuperable (no ciclo ni límite de seguridad) y ni el empujador ni el objetivo son `immovable`, ambos **intercambian atómicamente** `(spaceId, position, containmentStack)` emitiendo dos eventos `entity_moved` con `cause: 'swapped'`. Una `swap_box` nunca intercambia con `Wall` ni con puertas cerradas.

### 2.4 Special Tiles Activas (`GR-01`)

Sobre `SpecialTileDefinitionSchema` (`tileType`, `config`):
1. **`pressure_plate` (`{ channel: string }`):** activa cuando cualquier entidad móvil ocupa su celda (evaluación global inter-espacial).
2. **`gate` (`{ channel: string; inverted?: boolean }`):** transitable cuando el canal está activo (o inactivo si `inverted: true`); si está cerrada bloquea entrada con `RejectionReason: 'BLOCKED_BY_GATE'`. Una puerta abierta en el perímetro cuenta como celda de borde abierta para entrada/salida; si una puerta se cierra mientras una entidad está encima, esta no se destruye y puede salir libremente. La transitabilidad de puertas durante un `step()` se evalúa determinísticamente sobre el estado inicial del paso (`baseState`).
3. **`one_way` (`{ direction: Direction }`):** solo permite ingresar en la casilla moviéndose en `config.direction`; cualquier otra dirección rechaza con `RejectionReason: 'BLOCKED_BY_ONE_WAY'`.
4. **`ice` (`{}`):** tras aterrizar una entidad móvil en hielo (por desplazamiento, empuje, entrada o salida; no tras `swapped`), continúa deslizándose atómicamente celda a celda en la misma dirección dentro del mismo `step()` (acotado por `maxResolutionStepsPerMove` y detección de ciclos) hasta salir del hielo o topar con un obstáculo (deteniéndose válidamente sobre el hielo).
- Cualquier otro `tileType` desconocido se mantiene como no-op seguro.

### 2.5 Infinity (`∞`) y Epsilon (`ε`) — Nodos Virtuales Deterministas

1. **`infinity_box` (`kind: 'infinity_box'`, con `instanceId`, `targetSpaceId`, `color`, `immovable?`, `flipH?`, `flipV?`):**
   - Al entrar desde afuera actúa como contenedor hacia `targetSpaceId`.
   - Cuando cualquier entidad dentro de `targetSpaceId` intenta salir por un borde no-muro con `containmentStack` vacío (o agotado en el tope del ciclo) y existe al menos un `infinity_box` apuntando a `targetSpaceId` (usando el de menor `instanceId` canónico si hubiese más de uno), en lugar de `BLOCKED_BY_BOUNDARY`, la entidad asciende a un **espacio envolvente virtual `5×5` sin muros**: `spaceId = "__inf:<baseInstanceId>:1"`.
   - En `"__inf:<baseInstanceId>:k"` (`1 <= k <= maxContainmentDepth`), la celda central `(2, 2)` contiene un contenedor ancla virtual inamovible `"__inf_shell:<baseInstanceId>:k"` cuyo `targetSpaceId` es `targetSpaceId` (para `k = 1`) o `"__inf:<baseInstanceId>:(k - 1)"` (para `k > 1`), heredando `flipH`/`flipV` en `k = 1`.
   - Salir de `"__inf:<baseInstanceId>:k"` asciende a `"__inf:<baseInstanceId>:(k + 1)"` en `(2 + dx, 2 + dy)` (acotado por `limits.maxContainmentDepth` → `MAX_DEPTH_EXCEEDED`). Entrar en `(2, 2)` desciende a `k - 1` (o regresa a `targetSpaceId` con `containmentStack = []` al bajar desde `k = 1`). Las cajas dejadas en `"__inf:...:k"` persisten en `state.entities` de forma 100% determinista y reversible con `undo`/`reset`.
2. **`epsilon_box` (`kind: 'epsilon_box'`, con `instanceId`, `color`, `immovable?`, `flipH?`, `flipV?`):**
   - No requiere `targetSpaceId` estático: su interior es la cadena virtual infinita de cámaras `3×3` sin muros `"__eps:<baseInstanceId>:k"` (`1 <= k <= maxContainmentDepth`), cuya celda central `(1, 1)` alberga el núcleo virtual inamovible `"__eps_core:<baseInstanceId>:k"` apuntando a `"__eps:<baseInstanceId>:(k + 1)"`.
   - Entrar a `epsilon_box` deposita la entidad en el borde de `"__eps:<baseInstanceId>:1"` apilando `baseInstanceId`; entrar al centro `(1, 1)` desciende a `k + 1` apilando `"__eps_core:<baseInstanceId>:k"`. Salir deshace la pila LIFO hasta retornar al espacio padre de `epsilon_box` con simetría de empuje, transferencia directa y *Exit-Swallow*.
3. **Compatibilidad `MiniBoardView` (`MP-02`):** si el jugador está en un espacio virtual, `extractMiniBoardView` proyecta `activeSpaceIndex` al índice estático del espacio base asociado para mantener intacto el contrato compacto de Colyseus.

### 2.6 Dificultad Real (Campaña + Generador Procedural BFS)

- **Campaña (5 mundos / 15 niveles `v3.0.0`):** cada nivel es rediseñado con decisiones reales multi-etapa (reposicionamiento de contenedores, rescate por *Swallow*, trampas `5×5` solo-salida, inversiones *Flip/Mirror*, *Swap*, placas/puertas remotas, hielo, clones, Ouroboros, e **Infinity `∞` / Epsilon `ε`**) y validado por BFS (`parMoves >= 8`, subiendo hasta `16–35` en mundos 3–5).
- **Generador Procedural (`@parabox/level-editor`):** explora el espacio de estados alcanzables mediante BFS acotado, selecciona configuraciones objetivo profundas y no triviales, y aplica filtro anti-trivialidad verificando que el puzzle requiere transiciones espaciales reales (`intro: 8–13`, `standard: 14–22`, `advanced: 18–32`, `paradox: 16–34`), 100% determinista y certificado con `verifyReplay`.

### 2.7 Renderizado RTT + Nested Viewports y Pantalla Móvil `100dvh`

- `apps/web/src/phaser/RecursiveBoardScene.ts`: implementa **Nested Viewports** (espacio padre real a escala 1:1 alrededor del contenedor activo) + **Recursive Render-to-Texture** (`Phaser.GameObjects.RenderTexture` ping-pong en WebGL con *fallback* automático en Canvas/headless) + **transición logarítmica de cámara y cruce físico del umbral (`~260 ms`)** que se acelera limpiamente ante inputs rápidos.
- `apps/web` añade pantalla de juego móvil simplificada (`< 768px`, `100dvh` sin scroll, barra `44px`, *bottom-sheet* `⋮`, gestos *swipe* directos en canvas, D-Pad de pulgares y franja reservada para multijugador Fase 5) y botón *Focus Mode* en escritorio.

---

## 3. Consecuencias

- **Secuencia de ejecución Fase 4.6:**
  - **4.6.0 (`tech-lead`):** congelar contratos `v3.0.0` en `@parabox/shared`, `ADR-0008`, `GAME_RULES.md`, `GAME_ENGINE_DESIGN.md`.
  - **4.6A (`game-engine-developer` en `.worktrees/engine-v3`):** motor `v3.0.0` + editor `v3` + generador procedural BFS anti-trivialidad.
  - **4.6B (3 worktrees disjuntos en paralelo):** `database-engineer` (`.worktrees/db-v3`), `backend-developer` (`.worktrees/api-v3`) y `frontend-developer` (`.worktrees/web-v3`).
  - **4.6C (`qa-engineer` en `.worktrees/qa-v3`):** *Golden Fixtures* `GF-01..GF-14`, Docker PG16 `18/18` y Playwright E2E en 5 navegadores/dispositivos (incluyendo UI móvil `100dvh` y gestos *swipe*).
