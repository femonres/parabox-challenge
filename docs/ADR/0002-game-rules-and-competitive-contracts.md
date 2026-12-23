# ADR-0002: Reglas Confirmadas del Motor, Sesiones de Tentativa y Contratos Competitivos

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Autor:** `tech-lead`
- **Ámbito:** `docs/GAME_RULES.md`, `packages/shared`, `packages/game-engine`, `packages/level-editor`, `apps/api`, `apps/multiplayer`, `apps/web`, `supabase/`
- **Relacionado:** [ADR-0001](./0001-initial-architecture.md)

---

## 1. Contexto

El cierre de las reglas del juego `GR-01` a `GR-12` en [docs/GAME_RULES.md](../GAME_RULES.md) introduce requisitos estructurales concretos que trascienden la lógica interna de `packages/game-engine` e impactan directamente los contratos compartidos (`API_CONTRACTS.md`), el esquema de base de datos (`DATABASE_DESIGN.md`), el protocolo de salas en tiempo real (`MULTIPLAYER_DESIGN.md`) y la política de publicación del editor (`PRODUCT_VISION.md`).

---

## 2. Decisiones Arquitectónicas Derivadas

1. **Separación de identidad lógica (`spaceId`) e instancia física (`instanceId`) + stack de contención (`GR-01`, `GR-03..GR-06`):**
   - El modelo de dominio del motor separa los espacios (cuadrículas independientes identificadas por `spaceId`) de las instancias físicas de cajas (`instanceId`) que referencian un `spaceId`.
   - El jugador (`Player`) se modela como una entidad espacial más dentro del mismo sistema de coordenadas; las capacidades de contenedor/recursividad y color son ortogonales (`Container Box` / `Recursive Box` pueden llevar color), y `Special Tile` entra en el MVP únicamente como punto de extensión.
   - Las aperturas solo se permiten en lados de longitud impar en el centro exacto `(longitud - 1) / 2`.
   - La física sigue prioridad **empujar-antes-de-entrar** (solo entra si la caja contenedora está bloqueada, permitiendo empujar una caja que ocupe la celda interior de entrada) y **simetría de empuje en salida** (permitiendo empujar atómicamente una caja en la casilla exterior de salida).
   - La salida desde espacios compartidos se resuelve estrictamente mediante el **stack de contención**; para entidades que nacen en un espacio compartido (`>= 2` referencias), `EntityDefinition` soporta `initialContainmentStack?` opcional con advertencia (`SHARED_SPACE_SPAWN_WITHOUT_STACK`) si se omite y rechazo atómico `AMBIGUOUS_EXIT_STACK` en runtime si falta al salir.
   - Esta arquitectura habilita de forma nativa espacios compartidos, autocontención y ciclos circulares sin reescribir el motor en iteraciones futuras.

2. **Transiciones lógicas atómicas desacopladas de efectos visuales (`GR-02`, `GR-03`, `GR-04`, `GR-12`):**
   - `step(state, action)` resuelve atómicamente cualquier cadena de empujes, entradas y salidas recursivas antes de emitir eventos de presentación hacia Phaser 3.
   - El hash canónico de estado incluye únicamente estado lógico (nunca zoom, posición de cámara ni interpolaciones).

3. **Sesiones de tentativa cronometradas por el servidor (`GR-08`, `GR-10`):**
   - Dado que el desempate asíncrono utiliza el tiempo de resolución medido con marcas de tiempo del servidor desde el inicio hasta la finalización de la tentativa (y nunca la fecha de envío como criterio principal), `apps/api` y `supabase/` incorporarán el registro de tentativas (`level_attempts`) con `started_at` y `completed_at` asignados exclusivamente por el servidor.
   - El índice de ranking asíncrono ordena por `(level_version_id, move_count ASC, duration_ms ASC)` aplicando empates compartidos (`RANK()`).

4. **Salas en tiempo real de hasta 8 jugadores, doble modalidad y mini-tableros en vivo (`GR-08`, `GR-11`, `MP-01..MP-04`, `PV-03`):**
   - `PuzzleMatchRoom` en Colyseus soportará de `2` a **`8` jugadores**, con modalidades `first_to_solve` (Modalidad A) y `competitive_moves` (Modalidad B con tiempo límite **dinámico por nivel**, métrica opcional de progreso si nadie resuelve y desempate por tiempo).
   - El protocolo WebSocket y `@colyseus/schema` incorporan `mode`, `maxPlayers`, `maxUndoCount` configurable por sala (por defecto `10`, idéntico en tiempo real sin descontar movimientos), `timeLimitMs` dinámico, `allowProgressTiebreak`, `undoCount`, `progress` y proyecciones compactas/deltas para **mini-tableros en vivo** de oponentes (`MP-02`).

5. **Envoltorio de replay versionado con verificación incremental (`GR-12`, cierra estructura lógica de `API-04`):**
   - El contrato de replay incluye `replayFormatVersion`, `engineRulesVersion`, `levelId`, `initialStateHash`, `inputs[]`, `stepHashes[]` (por cada movimiento válido), `checkpoints[]` cada 25 movimientos válidos, `finalResult`, `moveCount` y `executionTimeMs`.
   - Toda validación competitiva exige comprobar el hash final en servidor antes de aceptar el resultado.

6. **Política de publicación y resolubilidad en tres niveles (`GR-09`, cierra `PV-02`):**
   - El validador del editor aplica límites configurables (inicialmente `32×32`, 64 espacios, profundidad 16, 256 entidades/espacio) y 7 validaciones estructurales obligatorias (incluyendo lados de longitud impar para aperturas).
   - La exigencia de resolubilidad depende de la categoría del nivel: oficiales (prueba por solver o validación manual documentada), comunitarios (validación estructural + marca opcional de probado por autor) y competitivos (resolución validada obligatoria antes de habilitar ranking).

7. **Stack HTTP Hono, paginación por cursor, rate limiting multicapa y versionado coordinado (`API-01..API-03`, `API-05`, `AR-01`, `GE-05`):**
   - `apps/api` utilizará **Hono** sobre Node.js con validación Zod compartida en `packages/shared`.
   - Todos los listados y rankings utilizan **paginación por cursor opaco (keyset)** alineada con el índice `(level_version_id, move_count ASC, duration_ms ASC, id ASC)`.
   - Se impone **rate limiting multicapa** (HTTP por `userId`/IP con cuotas estrictas en verificación de replays y publicación, más tope WebSocket de `20 msg/s` con ráfaga `30` en Colyseus) y límites explícitos de payload.
   - Versionado coordinado en 4 ejes: `/api/v1` (HTTP), `levelSchemaVersion` con *upcasters* + `level_versions` inmutables, `engineRulesVersion` (SemVer `MAJOR.MINOR.PATCH`) y `replayFormatVersion`.

8. **Interfaz responsive táctil mínima (`PV-01`):**
   - `apps/web` expondrá controles táctiles mínimos para **movimiento (4 direcciones)**, **`undo`**, **`reset`** y **`ready`** en dispositivos táctiles/pantallas pequeñas.

---

## 3. Consecuencias

- **Positivas:**
  - Cierra las decisiones `GR-01..GR-12`, los 5 detalles de frontera del motor, `PV-01..PV-03`, `API-01..API-05`, `AR-01`, `GE-02` (política), `GE-05`, `MP-01..MP-03` y el timeout dinámico de `MP-04`.
  - Desbloquea completamente la ejecución de la subtarea **`M1-B`** (`game-engine-developer`) y **`M1-C`** (`qa-engineer`).
  - Evita manipulación de tiempos de resolución en el cliente mediante `level_attempts` autoritativos en servidor y protege el backend ante DoS de CPU en verificación de replays y salas de 8 jugadores.
- **Implicaciones a vigilar:**
  - Almacenar `stepHashes` por movimiento válido y checkpoints cada 25 movimientos incrementa el tamaño de `replay_payload`; la estrategia de compresión/almacenamiento (`AR-03`, `DB-01`) debe decidirse antes de congelar Fase 1/2.
  - Los mini-tableros en vivo para hasta 8 jugadores (`MP-02`) requieren una proyección lógica compacta (`extractMiniBoardView`) definida desde `M1-B` para mantener bajo el consumo de ancho de banda en Colyseus.
