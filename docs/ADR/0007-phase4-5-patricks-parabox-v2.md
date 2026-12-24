# ADR-0007: Evolución Patrick's Parabox (`v2.0.0`), Generador Procedural y Mapa de Campaña (Fase 4.5)

- **Estado:** Aceptado
- **Fecha:** 2026-12-24
- **Autor:** `tech-lead`
- **Ámbito:** `docs/GAME_RULES.md`, `docs/GAME_ENGINE_DESIGN.md`, `packages/shared/**`, `packages/game-engine/**`, `packages/level-editor/**`, `supabase/**`, `apps/api/**`, `apps/web/**`, `tests/**`
- **Relacionado:** [ADR-0002](./0002-game-rules-and-competitive-contracts.md), [ADR-0003](./0003-phase1-monorepo-and-shared-contracts.md), [ADR-0004](./0004-database-schema-and-rls-decisions.md), [ADR-0005](./0005-phase3-level-editor-and-web-client.md), [ADR-0006](./0006-phase4-async-api-and-verification.md)

---

## 1. Contexto

Tras probar localmente la Fase 3 y la Fase 4, el usuario aprobó una iteración dedicada (**Fase 4.5**, previa a la Fase 5 de Colyseus) para acercar fielmente las mecánicas, la retroalimentación audiovisual y la rejugabilidad en solitario de **Parabox Challenge** a la experiencia de **Patrick's Parabox**:

1. **Reflejo recursivo Droste en vivo** dentro de cajas recursivas y contenedoras (sin cortar por `visitedSpaces` al primer nivel de autorreferencia).
2. **Aperturas múltiples reales en el perímetro** (Opción A): en bloques `>= 5×5` (o lados pares) pueden existir múltiples huecos en un mismo lado; si la celda central del lado es muro (o el lado tiene longitud par), **no se puede empujar para entrar** desde afuera, pero **sí se puede empujar para salir** por cualquier hueco del borde desde adentro.
3. **Mecánicas extra de Patrick's Parabox:** **Eat / Swallow**, **Transferencia directa Caja→Caja** (`exit A -> enter B`), atributo opcional `immovable` en contenedores, y **meta obligatoria de posición final del jugador** (`Player Goal`) en todos los niveles jugables. *(Infinity/Epsilon y Swap quedan diferidos a Post-MVP).*
4. **Pulido audiovisual y *game feel*** en `apps/web` (contexto exterior atenuado + *Peek Out*, codificación por color sincronizada, interpolación suave, zoom dirigido, celebración de victoria con auto-avance y sintetizador Web Audio procedural).
5. **Generador procedural determinista + Mapa de Campaña Solitario** con niveles certificados por *solver* + `verifyReplay`.

---

## 2. Decisiones Tomadas

### 2.1 Versionado (`GE-05` / `API-05`)

- `CURRENT_LEVEL_SCHEMA_VERSION`: **`1` -> `2`**.
- `ENGINE_RULES_VERSION`: **`"1.0.0"` -> `"2.0.0"`** (salto `MAJOR` por cambios en reglas deterministas y hash canónico `PARABOX_STATIC_V2` / `PARABOX_STATE_V2` / `PARABOX_BOARD_V2`).
- `CURRENT_REPLAY_FORMAT_VERSION`: permanece en **`1`** (el sobre de replay no cambia de estructura).
- `@parabox/level-editor` implementa un *upcaster* determinista real **`LEVEL_UPCASTERS[1]` (`v1 -> v2`)** que envuelve cada espacio objetivo de contenedores `v1` en un anillo perimetral (`+2` en ancho y alto, desplazando coordenadas interiores en `(+1, +1)`) dejando abiertas únicamente las celdas centrales correspondientes a los lados activos del antiguo mapa `openings`, elimina `openings`, garantiza un `Player Goal` obligatorio si faltaba y eleva `levelSchemaVersion` a `2`.

### 2.2 Aperturas por Borde Perimetral Real — Opción A (`GR-03`, `GR-04`, `GR-09`)

- Se elimina el mapa booleano redundante `openings` de `ContainerBoxEntityDefinition` y `RecursiveBoxEntityDefinition` en `levelSchemaVersion: 2` (`OpeningsSchema` se mantiene exportado en `@parabox/shared` solo por compatibilidad del *upcaster* `v1 -> v2`).
- Las aperturas de un contenedor son directamente las **celdas no-muro del perímetro** de su `targetSpace`:
  - **Salida (`GR-04`):** cualquier entidad situada en **cualquier celda no-muro** del borde `dir` (`y = 0` para `UP`, `y = H - 1` para `DOWN`, `x = 0` para `LEFT`, `x = W - 1` para `RIGHT`) puede desplazarse en dirección `dir` hacia el espacio padre (funciona en lados de longitud par o impar y con múltiples aperturas laterales en el mismo lado).
  - **Entrada (`GR-03`):** empujar una entidad desde afuera hacia un contenedor por el lado `entrySide = opposite(dir)` es válido **únicamente** si el lado `entrySide` del `targetSpace` tiene **longitud impar** **Y** su celda central exacta `(len - 1) / 2` **no es un muro**.
    - Si la longitud del lado es par -> rechazo `OPENING_NOT_CENTERED_OR_EVEN_SIDE`.
    - Si la longitud es impar pero la celda central es un muro -> rechazo `OPENING_MISSING`.
  - **Ejemplo canónico (`5×5`):** una cara superior (`y = 0`) con huecos en `(1, 0)` y `(3, 0)` y muro en `(2, 0)` rechaza cualquier entrada desde arriba (`OPENING_MISSING`), pero permite salir hacia arriba tanto desde `(1, 0)` como desde `(3, 0)`.
- **Validación Regla #4 (`GR-09`):** todo contenedor debe apuntar a un espacio con **al menos 1 celda de borde abierta** (`NO_OPEN_BORDER_CELLS` si el perímetro está 100% sellado). Si el espacio tiene aperturas pero ninguna es una entrada central impar, se emite advertencia no bloqueante (`CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY`).

### 2.3 Nuevas Mecánicas del Motor `v2.0.0`

1. **Eat / Swallow (`MoveCause: 'swallowed'`):**
   - Prioridad cuando un contenedor móvil `C` (`!C.immovable`) se empuja en dirección `dir` hacia la celda `dest` ocupada por una entidad `O`:
     1. **Push:** intentar empujar `O` en `dir`.
     2. **Enter:** si `O` no puede moverse y `O` es un contenedor con entrada central abierta en `opposite(dir)`, intentar introducir `C` en `O`.
     3. **Swallow:** si `C` no pudo entrar en `O`, `O` no es `immovable` y `C` tiene entrada central abierta en su cara frontal **`dir`** (`canEnterSpaceFromSide(C.targetSpace, dir)`), `C` **traga** a `O`:
        - Se comprueba `C.containmentStack.length + 1 <= maxContainmentDepth`, `activeEntryKeys` y capacidad interior empujando atómicamente cualquier ocupante de la celda central de `dir` en sentido inverso **`inwardDir = opposite(dir)`** (`cause: 'swallowed'`).
        - `O` entra en `C.targetSpaceId` en la celda central del borde `dir` con `containmentStack = [...C.containmentStack, C.instanceId]`, emitiendo `entered_box` (`entrySide: dir`, `direction: opposite(dir)`, `cause: 'swallowed'`).
        - La celda `dest` queda libre y `C` avanza atómicamente a `dest`.
2. **Transferencia Directa Caja→Caja (`exit A -> enter B`):**
   - Al salir una entidad `E` de `A` en dirección `dir` hacia `(parentSpace, outPos)` ocupada por `B`:
     1. Intentar empujar `B` en `dir` (simetría de empuje `§11a`).
     2. Si `B` está bloqueado y `B` es un contenedor con entrada central abierta en `opposite(dir)`, `E` **transfiere directamente** de `A` a `B` (haciendo `pop` de `A` y `push` de `B.instanceId` en su stack, emitiendo en orden `exited_box(A)` seguido de `entered_box(B)`).
     3. Si `E` es un contenedor móvil y `B` no es `immovable` y no pudo ni empujarse ni recibir a `E`, `E` intenta **Exit-Swallow** de `B` por su cara `dir` (con el stack post-salida de `E`), y luego `E` sale a `outPos`.
3. **Contenedores Inamovibles (`immovable?: boolean`):**
   - `container_box` y `recursive_box` admiten `immovable?: boolean` (defecto `false`).
   - Un contenedor `immovable: true` nunca puede ser desplazado ni tragado (`RejectionReason: 'BLOCKED_BY_IMMOVABLE'`), pero las demás entidades pueden entrar y salir normalmente de su espacio.
   - `immovable` forma parte del estado canónico lógico en `PARABOX_STATE_V2`.
4. **Meta Obligatoria de Posición del Jugador (`GR-07`, `GR-09` Regla #5):**
   - Todo nivel válido en `v2.0.0` debe declarar **exactamente 1 objetivo obligatorio `kind: 'player'`, `required: true`** (`MISSING_REQUIRED_PLAYER_GOAL` / `MULTIPLE_REQUIRED_PLAYER_GOALS`), además de `0..N` metas obligatorias de caja (`box` / `colored`) que deben cumplirse simultáneamente.
5. **Color Temático por Espacio (`SpaceDefinition.themeColor?`):**
   - Campo opcional `themeColor?: ColorId | null` en `SpaceDefinition` para sincronizar el color del interior de cada habitación y sus cajas exteriores en Phaser 3.
   - **Invariante `GR-12`:** `themeColor` es estrictamente visual y queda **excluido** de `staticDigest` y `stateHash`.

### 2.4 Generador Procedural Determinista y Mapa de Campaña Solitario

- **`packages/level-editor/src/generator/`** (100% puro, `"types": []`, sin `Math.random()` ni `Date.now()`):
  - `generateProceduralLevel({ seed, difficulty, title? })`: PRNG determinista con semilla (`xmur3` + `mulberry32`) + plantillas paramétricas mutables por tier (`intro`, `standard`, `advanced`, `paradox`).
  - `solveLevelBfs(level, options?)`: BFS determinista acotado por nodos que encuentra la solución óptima real (`parMoves` y `solutionInputs`) y certifica el nivel con `verifyReplay` antes de entregarlo.
- **`apps/web` — Vista de Campaña (`nav-campaign`):**
  - Mapa interactivo de **5 mundos temáticos** (~15 niveles curados/certificados en `v2.0.0`: Entrada y Salida, Múltiples Aperturas `5×5` y Swallow, Cajas de Color y Transferencia Directa, Espacios Compartidos/Clones, Paradojas Ouroboros) con desbloqueo progresivo, persistencia local de progreso/estrellas frente a `parMoves` y auto-avance tras celebración de victoria.
  - Panel integrado de **Generador Procedural Infinito** por dificultad y semilla compartible.

### 2.5 Pulido Audiovisual (`apps/web`) y Ajuste DB (`is_private`)

- **Phaser 3 (`RecursiveBoardScene`):** reflejo Droste real (`MAX_VISUAL_DEPTH = 4`, `miniCell >= 1.5px`, sin corte por `visitedSpaces`), contexto exterior atenuado del padre + *Peek Out* (`Space`/botón), huecos perimetrales reales en miniatura, distinción visual de clones/inamovibles/`Player Goal`, interpolación suave (`~95ms`), zoom dirigido, celebración de victoria + auto-avance (~2.8s cancelable; desactivado en Ranked/Playtest) y sintetizador Web Audio (`soundSynth.ts`) con botón `Mute` persistente y degradación segura en entornos headless/jsdom.
- **Base de datos (`supabase/`):** migración forward-only `20261224000001_multiplayer_is_private.sql` (añadiendo `is_private BOOLEAN NOT NULL DEFAULT false` a `public.multiplayer_matches`, previamente aprobada por el usuario) + actualización de `supabase/seed.sql` y `apps/api/src/seedFixtures.ts` a `levelSchemaVersion: 2` / `engineRulesVersion: '2.0.0'` manteniendo paridad bit a bit y el empate compartido de Alice y Bob (`rank 1, 1, 3`).

---

## 3. Consecuencias

- **Secuencia de ejecución Fase 4.5:**
  - **4.5.0 (`tech-lead`):** congelar contratos `v2.0.0` en `@parabox/shared` y documentación (`ADR-0007`, `GAME_RULES.md`, `GAME_ENGINE_DESIGN.md`).
  - **4.5A (`game-engine-developer` en `.worktrees/engine-v2`):** motor `v2.0.0`, *upcaster* `v1 -> v2`, editor `v2` y generador procedural + solver BFS certificado.
  - **4.5B (3 worktrees disjuntos en paralelo tras integrar 4.5A):** `database-engineer` (`.worktrees/db-v2`), `backend-developer` (`.worktrees/api-v2`) y `frontend-developer` (`.worktrees/web-v2`), integrados secuencialmente con `/code-review`.
  - **4.5C (`qa-engineer`):** regresión completa Vitest (*golden fixtures* `v2.0.0`), verificación real contra Docker PostgreSQL 16 y suite Playwright E2E multi-navegador (5 dispositivos).
- **Post-MVP diferido explícitamente:** cajas *Infinity/Epsilon* y mecánica *Swap* quedan fuera de `v2.0.0` (requerirán `engineRulesVersion` futura y diseño específico).
