# Reglas del Juego — Parabox Challenge

> **POLÍTICA ESTRICTA:** Este documento separa explícitamente las reglas **confirmadas por el usuario** de cualquier detalle de frontera todavía no especificado. **Ningún agente está autorizado a inventar o asumir mecánicas no confirmadas** durante la especificación o implementación.

---

## 1. Hechos Confirmados del Proyecto

1. Parabox Challenge es un juego web de puzzles inspirado en las mecánicas generales de los juegos de cajas recursivas.
2. Funcionará en navegadores modernos multiplataforma (Windows, macOS y Linux) con interfaz responsive.
3. Incluirá un motor de puzzles recursivos, un editor de niveles y reproducción paso a paso de soluciones (replays).
4. Tendrá dos modos competitivos:
   - **Asíncrono:** competir por resolver puzzles con el menor número de movimientos.
   - **Tiempo real:** varios jugadores resuelven simultáneamente el mismo puzzle.

---

## 2. Resumen de Reglas Confirmadas (`GR-01` a `GR-12`)

| ID | Área | Resumen de la regla confirmada | Estado |
| :--- | :--- | :--- | :--- |
| `GR-01` | Entidades | 10 tipos de entidades/casillas; `Player` tratado como entidad espacial uniforme; cajas contenedoras anidadas con metas interiores; muros y metas pertenecen a un espacio. | **Confirmado** |
| `GR-02` | Movimiento | Cuadrícula discreta 4 direcciones (`UP`, `DOWN`, `LEFT`, `RIGHT`); empuje de cadenas de cajas; sin *pulling*; resolución estrictamente atómica. | **Confirmado** |
| `GR-03` | Entrada recursiva | Aperturas definidas directamente por celdas no-muro del perímetro del espacio interior (`v2.0.0`, Opción A); la entrada desde afuera exige lado de longitud impar y celda central libre (no-muro); prioridad Push -> Enter -> Eat/Swallow; lógica primero y zoom visual en Phaser. | **Confirmado (`v2.0.0`)** |
| `GR-04` | Salida recursiva | Salida posible desde cualquier celda no-muro del borde (incluidos múltiples huecos laterales o lados pares) conservando dirección; simetría de empuje en salida, transferencia directa Caja→Caja (`exit A -> enter B`) y Exit-Swallow; prohibido salir hacia muro bloqueado. | **Confirmado (`v2.0.0`)** |
| `GR-05` | Referencias y clones | Espacios compartidos mediante referencias múltiples (`spaceId` único por espacio, `instanceId` único por instancia física); cambios visibles en todas las referencias. | **Confirmado** |
| `GR-06` | Paradojas / Infinitos | Auto-contención, ciclos circulares y espacios compartidos permitidos; ciclos infinitos de resolución detectados por IDs de estado y cancelados atómicamente. | **Confirmado** |
| `GR-07` | Condición de victoria | Objetivos configurables por nivel (cajas, color, jugador, múltiples, anidados, combinados); todo nivel jugable (`v2.0.0`) exige exactamente 1 `Player Goal` obligatorio junto con las metas de caja definidas; victoria al cumplirse simultáneamente todos los obligatorios; soporte a opcionales. | **Confirmado (`v2.0.0`)** |
| `GR-08` | Conteo de movimientos | Diferencia Modo Normal (`undo` ilimitado, `reset` permitido) y Modo Competitivo (máx. 10 `undo`, `reset` mantiene costo acumulado); `undo` nunca descuenta; inválidos no cuentan; validación en servidor. | **Confirmado** |
| `GR-09` | Editor de niveles | Límites iniciales configurables (`32×32`, 64 espacios, profundidad 16, 256 entidades/espacio, refs sin límite fijo); 7 validaciones de publicación; resolubilidad en 3 niveles (oficial, comunitario, competitivo). | **Confirmado** |
| `GR-10` | Desempate asíncrono | 1.º menor número de movimientos, 2.º menor tiempo de resolución (timestamps del servidor de inicio a fin de tentativa), 3.º empate compartido (no usar fecha de envío). | **Confirmado** |
| `GR-11` | Victoria tiempo real | Dos modalidades independientes: **Modalidad A (First to Solve)** y **Modalidad B (Competitive Moves)** con tiempo límite, progreso opcional si nadie resuelve y desempate por tiempo/empate compartido. | **Confirmado** |
| `GR-12` | Fidelidad de replay | Almacena nivel, versión de reglas, hash inicial, inputs ordenados, hashes por movimiento válido, checkpoints cada 25 movimientos válidos, resultado final, movimientos y tiempo; hash lógico puro y formato versionado. | **Confirmado** |

---

## 3. Especificación Confirmada de Reglas (`GR-01` a `GR-12`)

### `GR-01` — Entidades del juego

El motor debe soportar las siguientes entidades:

| Entidad | Comportamiento |
| :--- | :--- |
| `Player` | Personaje controlable. Puede entrar y salir de cajas. |
| `Solid Box` | Caja convencional que puede empujarse. No contiene espacio. |
| `Container Box` | Caja que contiene una cuadrícula independiente. |
| `Recursive Box` | Contenedor que puede contener una referencia a su propio espacio. |
| `Wall` | Bloquea movimiento y desplazamientos. |
| `Goal` | Posición objetivo que debe ocuparse para cumplir una condición. |
| `Player Goal` | Objetivo específico para el jugador. |
| `Colored Box` | Caja identificada por un color. |
| `Colored Goal` | Objetivo que acepta únicamente entidades de determinado color. |
| `Special Tile` | Casilla con comportamiento especial, configurable por nivel. |

**Decisiones adicionales:**

- El jugador debe tratarse como una entidad espacial, no como una excepción dentro del motor.
- Las cajas contenedoras pueden tener otras cajas contenedoras en su interior.
- Una `Container Box` o `Recursive Box` puede llevar también atributo de color (composición ortogonal de capacidades con `Colored Box`).
- Una caja puede tener objetivos en su espacio interior.
- Los objetivos pueden tener restricciones de tipo y color.
- Los muros y objetivos pertenecen a un espacio determinado.
- **`Special Tile` activas (`v3.0.0` — Fase 4.6):** sobre el punto de extensión `SpecialTileDefinition` se activan 4 comportamientos deterministas (`pressure_plate`, `gate` inter-espacial, `one_way` e `ice`); cualquier otro `tileType` desconocido permanece como no-op seguro.
- **Nuevas entidades `v3.0.0` (Opción B confirmada en Fase 4.6, [ADR-0008](./ADR/0008-phase4-6-patricks-parabox-v3-rtt-difficulty-mobile.md)):** `Swap Box` (`swap_box`, intercambio atómico `cause: 'swapped'` cuando su empuje queda bloqueado), contenedores `Flip / Mirror` (`flipH`, `flipV`), `Infinity Box` (`infinity_box`, `∞` con envoltorios virtuales deterministas `5×5`) y `Epsilon Box` (`epsilon_box`, `ε` con cámaras internas virtuales deterministas `3×3`).

---

### `GR-02` — Movimiento

El movimiento es discreto, en cuadrícula, con cuatro direcciones: `UP`, `DOWN`, `LEFT`, `RIGHT`.

**Reglas:**

1. El jugador no puede atravesar muros.
2. El jugador puede empujar cajas.
3. Se permite empujar cadenas de múltiples cajas.
4. No se permite tirar de cajas (*pulling*).
5. Si una caja no puede desplazarse y no existe una transición espacial válida, el movimiento se cancela.
6. Un movimiento puede involucrar varias entidades y espacios simultáneamente.
7. Todas las operaciones de movimiento deben resolverse de forma **atómica**: o se ejecuta completamente el movimiento o no se modifica el estado.

---

### `GR-03` — Entrada recursiva

Una entidad puede entrar en una caja contenedora cuando se cumplen todas las condiciones siguientes:

1. La entidad se encuentra en una posición desde la cual puede empujarse hacia el contenedor.
2. El contenedor tiene una apertura válida en el lado por el que se intenta ingresar.
3. La apertura central de ese lado está libre.
4. El espacio interior tiene capacidad para recibir la entidad.
5. No existe una condición de bloqueo que impida completar el desplazamiento.

**Regla de aperturas y alineación central (`v2.0.0` — Opción A, fiel a Patrick's Parabox):**

- Las aperturas de un espacio contenedor son directamente las **celdas no-muro de su perímetro** (se elimina el mapa booleano `openings` en `levelSchemaVersion: 2`, migrable desde `v1` mediante *upcaster*).
- Un mismo lado de un espacio (p. ej., `5×5` o lados de longitud par) puede tener **una o múltiples celdas de borde sin muro**.
- **Regla asimétrica de entrada:** para empujar una entidad desde el exterior hacia el interior de una caja por un lado `entrySide = opposite(dir)`, dicho lado debe tener **longitud impar** y su **celda central exacta** (`índice = (longitud - 1) / 2`, p. ej. `(2, 0)` en la cara superior de un `5×5`) debe estar **libre de muro**. Si el lado es par o la celda central es un muro (aunque existan huecos laterales como `(1, 0)` y `(3, 0)`), **no se puede entrar** desde afuera, pero sí se puede salir desde adentro por dichos huecos (`GR-04`).

**Prioridad empuje vs. entrada vs. Eat/Swallow y ocupación en apertura:**

- Al empujar hacia una caja contenedora, el orden estricto de resolución es:
  1. **Push:** intentar desplazar primero la caja ocupante (salvo que tenga `immovable: true`).
  2. **Enter:** si el movimiento está bloqueado y la caja ocupante tiene entrada central impar abierta en `opposite(dir)`, intentar entrar en ella (la entrada procede si la celda central interior está vacía o si su ocupante puede empujarse atómicamente en `dir`).
  3. **Eat / Swallow:** si la entidad que se mueve es un contenedor móvil (`!immovable`) cuya cara frontal `dir` tiene entrada central impar abierta y la entidad bloqueante no es `immovable`, el contenedor **traga** a la entidad bloqueante por su cara `dir` (empujando el interior en `opposite(dir)` si aplica) y avanza atómicamente a la celda liberada.

**Comportamiento visual (capa de presentación en `apps/web` / Phaser 3):**

- La entidad que ingresa se reduce progresivamente.
- La cámara realiza zoom hacia el espacio interior.
- El resto del entorno puede permanecer visible como contexto.
- El jugador debe percibir que ingresa físicamente en otro espacio.
- El zoom es estrictamente una transición visual; el cambio de espacio se resuelve primero en el motor lógico.

---

### `GR-04` — Salida recursiva

La salida es el proceso inverso a la entrada. Cuando el jugador o una caja se desplaza hacia una apertura desde el interior:

1. Se comprueba que existe una apertura en el lado correspondiente.
2. Se comprueba que la posición de salida está libre en el espacio contenedor (espacio padre).
3. Se traslada la entidad al espacio padre.
4. Se calcula su posición de destino.
5. Se realiza la transición visual de expansión.

**Regla de posición, múltiples aperturas, simetría de empuje, transferencia directa y espacios compartidos (`v2.0.0`):**

- Cualquier entidad situada en **cualquier celda no-muro del borde `dir`** (incluyendo múltiples huecos laterales en bloques `>= 5×5` y bordes de longitud par) puede salir al espacio padre en dirección `dir` apareciendo en la casilla inmediatamente exterior al contenedor (`GR-04`).
- La dirección de salida debe conservarse.
- No se permite que una entidad salga hacia un muro exterior bloqueado o contenedor inamovible sin entrada.
- **Simetría de empuje en salida + Transferencia directa Caja→Caja + Exit-Swallow (confirmado `v2.0.0`):**
  1. Si la casilla exterior `outPos` contiene una entidad empujable `B`, primero se intenta desplazar `B` atómicamente en dirección `dir`.
  2. Si `B` está bloqueada y es un contenedor con entrada central impar abierta en `opposite(dir)`, la entidad saliente **transfiere directamente** desde el contenedor actual hacia el interior de `B` (`exit A -> enter B`, emitiendo `exited_box` y `entered_box` en orden causal).
  3. Si la entidad saliente es un contenedor móvil y `B` no es `immovable` y no pudo ni empujarse ni recibirla, el contenedor saliente intenta **Exit-Swallow** de `B` por su cara `dir` antes de ocupar `outPos`.
- Cuando una entidad sale de un espacio compartido con múltiples instancias físicas (`GR-05`), la instancia padre de salida se resuelve estrictamente según el **orden del stack de contención** (pila LIFO de instancias atravesadas). Para entidades que comienzan el nivel dentro de un espacio compartido (`>= 2` referencias), el modelo incluye `initialContainmentStack?` opcional (emitiendo advertencia en validación si se omite y rechazando atómicamente con `AMBIGUOUS_EXIT_STACK` en runtime si intenta salir sin stack inequívoco).

---

### `GR-05` — Referencias y clones

El motor soporta **espacios compartidos mediante referencias múltiples**, además de espacios únicos. Varias representaciones físicas de caja pueden apuntar al mismo espacio lógico (no son copias independientes).

**Reglas:**

1. Cada espacio tiene un identificador único (`spaceId`).
2. Cada representación física de una caja tiene un identificador de instancia (`instanceId`).
3. Varias instancias pueden referenciar el mismo `spaceId`.
4. Las modificaciones en un espacio compartido se reflejan inmediatamente en todas sus referencias.
5. La eliminación de una instancia no elimina automáticamente el espacio si existen otras referencias activas.

---

### `GR-06` — Paradojas e infinitos

El motor soporta ciclos de contención (por ejemplo, caja A contiene caja B y caja B referencia el espacio de A).

| Situación | Comportamiento |
| :--- | :--- |
| Caja dentro de sí misma | Permitido. |
| Contención circular | Permitida. |
| Espacios compartidos | Permitidos. |
| Movimiento bloqueado | Se cancela la operación. |
| Ciclo de resolución infinito | Se detecta y se cancela la operación. |
| Estado inválido | Se rechaza la transacción completa. |

**Reglas de diseño:**

- Se debe distinguir explícitamente entre una paradoja estructural válida y un ciclo infinito de ejecución.
- El motor utiliza identificadores de estado y detección de ciclos para impedir ejecuciones recursivas indefinidas.
- **Extensibilidad del modelo de dominio:** Aunque no es obligatorio implementar todas las mecánicas avanzadas en el primer prototipo (autocontención avanzada, múltiples autorreferencias, cajas que salen de su propio espacio, espacios infinitos o representaciones de infinito, ciclos anidados complejos), el modelo de dominio debe diseñarse para incorporarlas sin reescribir el motor.

---

### `GR-07` — Condición de victoria

Sistema de objetivos configurables por nivel:

| Tipo de objetivo | Condición |
| :--- | :--- |
| `Box Goal` | Una caja debe ocupar la posición objetivo. |
| `Colored Goal` | Debe ocuparlo una caja del color correspondiente. |
| `Player Goal` | El jugador debe terminar en la posición indicada. |
| `Multiple Goals` | Deben cumplirse todos los objetivos definidos. |
| `Nested Goals` | Deben cumplirse objetivos dentro de espacios interiores. |
| `Combined Goals` | Se combinan condiciones internas y externas. |

**Reglas generales:**

- **Meta obligatoria del jugador (`v2.0.0`):** todo nivel jugable debe incluir **exactamente 1 `Player Goal` obligatorio (`required: true`)**, además de las metas obligatorias de caja (`Box Goal`, `Colored Goal`) definidas por el nivel.
- Un nivel se considera completado cuando **todas las condiciones obligatorias de victoria (cajas + posición final del jugador) se cumplen simultáneamente**.
- El modelo soporta **objetivos opcionales** (`required: false`) para futuras modalidades o retos secundarios.

---

### `GR-08` — Conteo de movimientos

Se diferencian explícitamente dos modos de ejecución:

**Modo normal:**

- Cada movimiento direccional válido cuenta como 1 movimiento (empujar múltiples cajas en cadena sigue contando como 1).
- Un movimiento inválido no cuenta.
- `undo` está permitido de forma ilimitada y **no** elimina movimientos del contador acumulado.
- `reset` está permitido y **reinicia el contador de movimientos mostrado**.

**Modo competitivo (asíncrono y tiempo real):**

- Cada movimiento direccional válido cuenta como 1 movimiento.
- Los movimientos posteriormente deshechos siguen contabilizados.
- `undo` está permitido hasta un tope por defecto de **10 movimientos** (`maxUndoCount = 10`), **configurable según la configuración de la sala/partida**, sin reducir el contador acumulado; aplica de forma idéntica en tiempo real (`GR-11`).
- `reset` reinicia el estado del tablero, pero **no** elimina el costo acumulado de la tentativa.
- Los movimientos inválidos no cuentan.
- El servidor valida el resultado y el registro de movimientos.

---

### `GR-09` — Editor de niveles

Los límites deben ser **configurables** (no restricciones rígidas fijas dentro del motor).

**Límites iniciales para la primera versión:**

| Característica | Límite inicial |
| :--- | :--- |
| Ancho de cuadrícula | `32` celdas |
| Alto de cuadrícula | `32` celdas |
| Espacios por nivel | `64` |
| Profundidad de contención | `16` |
| Entidades por espacio | `256` |
| Referencias a un mismo espacio | Sin límite funcional fijo |

**Validaciones obligatorias al publicar un nivel:**

1. Debe existir exactamente un jugador inicial.
2. Todas las referencias a espacios (`spaceId`) deben ser válidas.
3. No deben existir identificadores duplicados (`spaceId`, `instanceId`, `entityId`).
4. Las aperturas perimetrales deben ser válidas: todo contenedor debe apuntar a un espacio con al menos una celda de borde no-muro (`v2.0.0`, Opción A; la entrada externa exige lado impar con celda central abierta, mientras la salida permite cualquier celda no-muro del borde).
5. Los objetivos deben estar correctamente configurados, incluyendo **exactamente 1 `Player Goal` obligatorio (`required: true`)**.
6. Debe existir una estructura de contención válida.
7. Debe verificarse que el nivel puede cargarse y ejecutarse sin errores.

**Política de resolubilidad por categoría:**

- **Niveles oficiales:** Prueba de resolución mediante *solver* o validación manual documentada.
- **Niveles comunitarios:** Validación estructural obligatoria y posibilidad de marcar el nivel como probado por su autor (sin exigir demostración matemática automática).
- **Niveles competitivos:** Resolución validada obligatoria antes de habilitar el ranking.

---

### `GR-10` — Desempate asíncrono

Orden estricto de clasificación en modo asíncrono:

1. Menor cantidad de movimientos.
2. Menor tiempo de resolución.
3. Si persiste la igualdad, **empate compartido**.

**Reglas de medición:**

- El tiempo se calcula desde el inicio de la tentativa hasta su finalización utilizando **marcas de tiempo del servidor**.
- No se utiliza la fecha de envío como criterio principal de desempate para evitar sesgos de conectividad y latencia.

---

### `GR-11` — Victoria en tiempo real

Se soportan dos modalidades independientes:

**Modalidad A — `First to Solve`:**

- Gana el primer jugador que completa el nivel.
- El servidor determina de forma autoritativa quién finalizó primero.
- Si dos finalizaciones coinciden exactamente en el mismo instante lógico de aceptación del servidor, se declara empate.

**Modalidad B — `Competitive Moves`:**

- Los jugadores reciben exactamente el mismo nivel con un tiempo límite establecido.
- Gana quien resuelva con menos movimientos.
- Si nadie resuelve al expirar el tiempo, **la partida se declara nula** (sin ganador; el progreso `progressBps` se muestra como telemetría en vivo pero no otorga victoria sin resolución).
- En igualdad de movimientos, desempata el menor tiempo de resolución.
- Si persiste la igualdad, se declara empate compartido.

---

### `GR-12` — Fidelidad de replay

El formato de replay debe permitir detectar cualquier divergencia entre el estado esperado y el reconstruido almacenando:

1. Identificador del nivel (y versión inmutable cuando aplique en persistencia).
2. Versión de las reglas del motor (`engineRulesVersion`).
3. Hash determinista del estado inicial (`initialStateHash`).
4. Secuencia ordenada de inputs (`inputs`).
5. Hash del estado resultante después de cada movimiento válido (`stepHashes`).
6. Checkpoints periódicos cada **25 movimientos válidos** (`checkpoints`).
7. Resultado final (`finalResult`).
8. Número total de movimientos (`moveCount`).
9. Tiempo de ejecución (`executionTimeMs`).

**Requisitos técnicos obligatorios:**

- Utilizar un hash determinista exclusivamente del **estado lógico** (prohibido incluir animaciones, zoom, posición de cámara u otros datos visuales).
- Registrar los comandos en orden estricto.
- Guardar checkpoints cada 25 movimientos válidos.
- Validar el hash final antes de aceptar cualquier partida o resultado competitivo.
- Versionar explícitamente el formato de replay (`replayFormatVersion`) para soportar evolución futura del motor.

---

## 4. Detalles de Frontera Confirmados (Cierre previo a `M1-B`)

Los 5 detalles de frontera identificados tras confirmar `GR-01..GR-12` han sido **resueltos por el usuario**:

1. **Dimensiones con aperturas (`GR-03`, `GR-09`):** **Confirmado** — solo se permiten aperturas en lados de longitud impar (centro exacto `(longitud - 1) / 2`).
2. **Prioridad empuje vs. entrada y ocupación en apertura (`GR-03`):** **Confirmado** — al empujar hacia una caja contenedora abierta, primero se intenta desplazar la caja y solo se intenta entrar si su movimiento está bloqueado; la entrada procede si la celda central interior está vacía o si la caja que la ocupa puede empujarse en la misma dirección.
3. **Salida en espacios compartidos (`GR-04`, `GR-05`):** **Confirmado** — se resuelve según el **orden del stack de contención**.
4. **Atributo de color en contenedores y `Special Tile` (`GR-01`):** **Confirmado** — `Container Box` y `Recursive Box` pueden llevar atributo de color; en el MVP `Special Tile` se implementa solo como punto de extensión en el modelo.
5. **Tope de `undo` y `reset` (`GR-08`, `GR-11`):** **Confirmado** — el tope competitivo por defecto de 10 `undo` es configurable por sala y aplica igual en tiempo real; en modo normal, `reset` reinicia el contador mostrado.

6. **Simetría de empuje en salida recursiva (`GR-04`):** **Confirmado** — se permite empuje atómico en la salida cuando la celda exterior de destino está vacía o contiene una caja empujable que puede desplazarse atómicamente en la misma dirección (simétrico a `GR-03`).
7. **Stack inicial en espacios compartidos (`GR-04`, `GR-05`):** **Confirmado (opción recomendada)** — `EntityDefinition` soporta `initialContainmentStack?` opcional; el validador emite advertencia (`SHARED_SPACE_SPAWN_WITHOUT_STACK`) si una entidad nace en un espacio con `>= 2` referencias sin stack declarado, y en runtime cualquier intento de salida sin stack válido se rechaza atómicamente con `AMBIGUOUS_EXIT_STACK`.
8. **Aperturas perimetrales reales — Opción A (`GR-03`, `GR-04`, Fase 4.5 `v2.0.0`):** **Confirmado** — en `levelSchemaVersion: 2` las aperturas se derivan de celdas no-muro del perímetro del espacio; un borde puede tener múltiples aperturas o longitud par (permitiendo salida desde cualquier hueco), pero la entrada externa sigue exigiendo lado de longitud impar y celda central no-muro (ver [ADR-0007](./ADR/0007-phase4-5-patricks-parabox-v2.md)).
9. **Eat/Swallow, Transferencia directa Caja→Caja e `immovable` (Fase 4.5 `v2.0.0`):** **Confirmado** — prioridad `Push -> Enter -> Swallow`, transferencia directa `exit A -> enter B` (y Exit-Swallow), atributo opcional `immovable?: boolean` en contenedores (`BLOCKED_BY_IMMOVABLE`); *Infinity/Epsilon* y *Swap* diferidos a Post-MVP.
10. **Meta obligatoria del jugador (`GR-07`, `GR-09` Regla #5, Fase 4.5 `v2.0.0`):** **Confirmado** — todo nivel válido exige exactamente 1 `Player Goal` obligatorio (`MISSING_REQUIRED_PLAYER_GOAL` / `MULTIPLE_REQUIRED_PLAYER_GOALS`).
11. **Pulido audiovisual, celebración y campaña procedural (Fase 4.5):** **Confirmado** — reflejo Droste real en cajas recursivas, contexto exterior atenuado + *Peek Out*, `SpaceDefinition.themeColor?` excluido del `stateHash` (`GR-12`), celebración con auto-avance en campaña/local, sintetizador Web Audio con `Mute`, generador procedural determinista + solver BFS y mapa de campaña solitario.
12. **Fase 4.6 (`v3.0.0` — Opción B Full Patrick's Parabox Signature, [ADR-0008](./ADR/0008-phase4-6-patricks-parabox-v3-rtt-difficulty-mobile.md)):** **Confirmado** — *Recursive Render-to-Texture (RTT)* + *Nested Viewports* con espacio padre real continuo y zoom logarítmico de entrada/salida, **Flip/Mirror (`flipH`/`flipV`)**, **Swap Box (`swap_box`)**, **Special Tiles activas (`pressure_plate`, `gate`, `one_way`, `ice`)**, **Infinity (`∞`) & Epsilon (`ε`)** como nodos virtuales deterministas acotados sobre el multigrafo, campaña desafiante + generador procedural BFS anti-trivialidad, e interfaz de juego móvil `100dvh` sin scroll lista para Fase 5 Multijugador.

---

## 5. Regla Operativa para Agentes

- `GR-01`–`GR-12` y los **7 detalles de frontera** están **Confirmados** sin ambigüedades pendientes en las reglas del juego, respaldando la especificación técnica de **`M1-B`** ([docs/GAME_ENGINE_DESIGN.md](./GAME_ENGINE_DESIGN.md)) y la estrategia de pruebas de **`M1-C`** (`tests/unit/README.md`).
- Ningún agente puede inventar comportamientos fuera de lo especificado en las Secciones 3 y 4; cualquier caso límite nuevo descubierto durante implementación deberá documentarse explícitamente para confirmación antes de codificarlo.
- `qa-engineer` derivará los casos de prueba dorados (*golden fixtures*) directamente a partir de las reglas confirmadas en las Secciones 3 y 4 y del catálogo `EC-01..EC-36`.
