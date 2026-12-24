# Diseño de Multijugador en Tiempo Real — Colyseus (`apps/multiplayer`)

## 1. Objetivo

Permitir que varios jugadores resuelvan simultáneamente el mismo puzzle en salas en tiempo real bajo un modelo **100% autoritativo en servidor**, reutilizando `packages/game-engine`.

---

## 2. Ciclo de Vida de la Sala (`PuzzleMatchRoom`)

```mermaid
stateDiagram-v2
    [*] --> waiting: Sala creada
    waiting --> countdown: Todos listos / cupo completo
    countdown --> playing: Fin de cuenta atrás
    playing --> finished: Condición de victoria/fin cumplida
    waiting --> aborted: Host abandona o timeout
    playing --> aborted: Todos desconectados / error crítico
    finished --> [*]
    aborted --> [*]
```

---

## 3. Simulación Autoritativa, Modalidades y Sincronización

- **Capacidad de sala (`MP-01` / `PV-03`):** entre `2` y **`8` jugadores** simultáneos por sala (`maxPlayers <= 8`).
- Al pasar a `playing`, la sala inicializa una instancia independiente de `packages/game-engine` en modo **competitivo** (`GR-08`) por jugador con el mismo `LevelSnapshot` y un **tiempo límite dinámico por nivel** (`timeLimitMs`, derivado de los metadatos del nivel `defaultTimeLimitMs`, `MP-04`).
- **Modalidades de victoria confirmadas (`GR-11`):**
  - **Modalidad A — `first_to_solve`:** gana el primer jugador en completar el nivel según el orden autoritativo de aceptación del servidor (con *match timeout* dinámico por nivel); si dos finalizaciones coinciden exactamente en el mismo instante lógico de aceptación, se declara empate.
  - **Modalidad B — `competitive_moves`:** partida con tiempo límite dinámico por nivel (`timeLimitMs`); gana quien resuelva con menor número de movimientos. Si nadie resuelve al concluir el tiempo, **la partida se declara nula** (sin ganador; `progressBps` se mantiene únicamente como indicador de telemetría en vivo). En igualdad de movimientos desempata el menor tiempo de resolución y, si persiste, empate compartido.
- **Reglas competitivas de entrada (`GR-08`):** el cliente envía únicamente intenciones (`move`, `undo`, `reset`, `ready`). El servidor valida esquema Zod, aplica *rate limiting* (`20 msg/s`, ráfaga `30`, `API-03`) y ejecuta `step()`. El límite de `undo` es **configurable por sala** (por defecto **`10`**) y aplica de forma idéntica en tiempo real sin reducir el contador acumulado; `reset` reinicia el tablero sin eliminar el costo acumulado de la tentativa; movimientos inválidos no cuentan.
- **Sincronización y mini-tableros en vivo (`MP-02`):** el estado sincronizado mediante `@colyseus/schema` expone configuración de sala (`mode`, `maxPlayers`, `maxUndoCount`, `timeLimitMs`, `allowProgressTiebreak`), métricas por jugador (`connected`, `ready`, `moveCount`, `undoCount`, `progress`, `solved`, `finishedAtMs`, `durationMs`) y una **proyección compacta de mini-tablero en vivo** (`extractMiniBoardView` / deltas *throttled*) para renderizar barra/contador y mini-tableros de hasta 7 oponentes en la UI sin saturar el ancho de banda.

---

## 4. Autenticación, Reconexión y Persistencia

- **Auth:** `onAuth` verifica el JWT de Supabase antes de admitir al cliente en la sala y vincula `userId` al `client.sessionId`.
- **Reconexión:** Durante `playing`, se habilita `allowReconnection(client, 30)` (`graceSeconds = 30`, `MP-04`) para tolerar microcortes de red sin perder la partida.
- **Revancha (*Rematch*, `MP-06`):** Tras `finished`, los jugadores pueden iniciar revancha en la misma sala reiniciando el estado a `waiting` (`ready: false`) con posibilidad de que el host mantenga o cambie el nivel (`MP-07`), generando un nuevo registro inmutable en `multiplayer_matches` por cada partida jugada.
- **Persistencia:** Al entrar en `finished` o `aborted` (o partida nula), el servidor persiste el resultado oficial de la partida y participantes en PostgreSQL (usando rol de servicio autorizado, incluyendo columna `is_private` añadida mediante migración *forward-only* al inicio de Fase 5), nunca confiando en reportes del cliente.

---

## 5. Cuestiones Técnicas (`MP-01` a `MP-07`) — **Todas Resueltas**

- **[MP-01] (Resuelto — alineado con `PV-03`)** Número máximo de jugadores por sala: **8 jugadores** (`2..8` configurable por sala).
- **[MP-02] (Resuelto)** La UI muestra **barra/contador de progreso junto con mini-tableros en vivo** de los oponentes, alimentados mediante proyecciones compactas/deltas desde el servidor autoritativo.
- **[MP-03] (Resuelto — `GR-11`)** Regla de victoria y desempate en tiempo real definida con dos modalidades independientes: **Modalidad A (`first_to_solve`)** y **Modalidad B (`competitive_moves`)** con tiempo límite, desempate por menor tiempo y empate compartido; **si nadie resuelve al agotarse el tiempo, la partida se declara nula** (sin ganador; `progressBps` solo telemetría).
- **[MP-04] (Resuelto)** Tiempo máximo de partida **dinámico por nivel** (derivado de `defaultTimeLimitMs`) y período de gracia de reconexión fijado en **`30` segundos** (`graceSeconds = 30`).
- **[MP-05] (Resuelto)** Modo espectador **diferido a Post-MVP** (MVP enfocado en 2–8 jugadores activos).
- **[MP-06] (Resuelto)** **Revancha en la misma sala** reiniciando estado a `waiting` (`ready: false`) con opción de que el host mantenga o cambie de nivel; cada partida finalizada conserva su registro independiente en `multiplayer_matches`.
- **[MP-07] (Resuelto — alineado con `GR-09`)** **Nivel elegido por el host entre niveles `verified`**, con botón de **selección aleatoria del pool verificado**.
- **[Esquema BD — Fase 5.0] (Confirmado)** Añadir migración *forward-only* en `supabase/migrations/` con `is_private BOOLEAN NOT NULL DEFAULT false` en `public.multiplayer_matches` y sincronizarla con `PostgresApiRepository` y `apps/multiplayer`.
