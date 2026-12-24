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
| `GR-03` | Entrada recursiva | 1 a 4 aperturas por caja, siempre en el centro de cada lado; entrada condicionada a apertura libre y capacidad; lógica primero y zoom visual en Phaser. | **Confirmado** |
| `GR-04` | Salida recursiva | Proceso inverso a la entrada hacia la casilla inmediatamente exterior al lado de salida conservando dirección; prohibido salir por apertura bloqueada. | **Confirmado** |
| `GR-05` | Referencias y clones | Espacios compartidos mediante referencias múltiples (`spaceId` único por espacio, `instanceId` único por instancia física); cambios visibles en todas las referencias. | **Confirmado** |
| `GR-06` | Paradojas / Infinitos | Auto-contención, ciclos circulares y espacios compartidos permitidos; ciclos infinitos de resolución detectados por IDs de estado y cancelados atómicamente. | **Confirmado** |
| `GR-07` | Condición de victoria | Objetivos configurables por nivel (cajas, color, jugador, múltiples, anidados, combinados); victoria al cumplirse simultáneamente todos los obligatorios; soporte a opcionales. | **Confirmado** |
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
- **`Special Tile` en MVP:** se implementa únicamente el punto de extensión en el modelo de dominio y esquemas (sin comportamientos concretos de casillas especiales obligatorios en el MVP).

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

**Regla de aperturas y alineación central:**

- Se permiten aperturas en cualquiera de los cuatro lados de una caja (una apertura, dos opuestas, dos adyacentes, tres o cuatro aperturas).
- **Solo se permiten aperturas en lados de longitud impar** (p. ej., una apertura en el lado superior/inferior exige ancho impar; una apertura en el lado izquierdo/derecho exige alto impar).
- Cada apertura debe estar ubicada exclusivamente en el **centro exacto** de su respectivo lado (`índice = (longitud - 1) / 2`, p. ej. índice `2` en un lado de `5` celdas); no se permite ingresar por posiciones laterales.

**Prioridad empuje vs. entrada y ocupación en apertura:**

- Al empujar hacia una caja contenedora con apertura válida, **primero se intenta desplazar la caja contenedora**; la entrada recursiva se intenta **únicamente si el movimiento de la caja está bloqueado**.
- La entrada es válida si la celda central de entrada en el interior está **vacía** o si contiene una caja empujable que puede desplazarse atómicamente en la misma dirección para liberar la casilla.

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

**Regla de posición, simetría de empuje y resolución de espacios compartidos:**

- La entidad aparece en la casilla inmediatamente exterior al lado por el que salió (p. ej., salir por la apertura derecha sitúa a la entidad en la casilla inmediatamente a la derecha de la caja contenedora en el espacio padre).
- La dirección de salida debe conservarse.
- No se permite que una entidad salga por una apertura bloqueada.
- **Simetría de empuje en salida (confirmado):** la salida procede si la casilla exterior de destino está **vacía** o si contiene una caja empujable que puede desplazarse atómicamente en la misma dirección para liberar la casilla (simétrico con la regla de entrada de `GR-03`).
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

- Un nivel se considera completado cuando **todas las condiciones obligatorias de victoria se cumplen simultáneamente**.
- El modelo debe soportar **objetivos opcionales** para futuras modalidades o retos secundarios.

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
4. Las aperturas deben ser válidas geométricamente (solo en lados de longitud impar y ubicadas en el centro exacto de su lado).
5. Los objetivos deben estar correctamente configurados.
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

---

## 5. Regla Operativa para Agentes

- `GR-01`–`GR-12` y los **7 detalles de frontera** están **Confirmados** sin ambigüedades pendientes en las reglas del juego, respaldando la especificación técnica de **`M1-B`** ([docs/GAME_ENGINE_DESIGN.md](./GAME_ENGINE_DESIGN.md)) y la estrategia de pruebas de **`M1-C`** (`tests/unit/README.md`).
- Ningún agente puede inventar comportamientos fuera de lo especificado en las Secciones 3 y 4; cualquier caso límite nuevo descubierto durante implementación deberá documentarse explícitamente para confirmación antes de codificarlo.
- `qa-engineer` derivará los casos de prueba dorados (*golden fixtures*) directamente a partir de las reglas confirmadas en las Secciones 3 y 4 y del catálogo `EC-01..EC-36`.
