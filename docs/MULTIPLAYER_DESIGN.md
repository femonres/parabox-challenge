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

## 3. Simulación Autoritativa y Sincronización

- Al pasar a `playing`, la sala inicializa una instancia independiente de `packages/game-engine` por jugador con el mismo `LevelSnapshot`.
- El cliente envía únicamente intenciones de entrada (`move`, `undo`, `reset`, `ready`).
- El servidor valida esquema Zod, tasa de mensajes (*rate limit*) y ejecuta `step()` en la instancia del jugador.
- El estado sincronizado mediante `@colyseus/schema` expone progreso resumido por jugador (estado de conexión, `moveCount`, `solved`, `finishedAtMs`, etc.) evitando enviar trabajo innecesario.

---

## 4. Autenticación, Reconexión y Persistencia

- **Auth:** `onAuth` verifica el JWT de Supabase antes de admitir al cliente en la sala y vincula `userId` al `client.sessionId`.
- **Reconexión:** Durante `playing`, se habilita `allowReconnection(client, graceSeconds)` para tolerar microcortes de red sin perder la partida.
- **Persistencia:** Al entrar en `finished`, el servidor persiste el resultado oficial de la partida y participantes en PostgreSQL (usando rol de servicio autorizado), nunca confiando en reportes del cliente.

---

## 5. Cuestiones Técnicas Pendientes (`MP-01` a `MP-07`)

- **[MP-01]** Número máximo de jugadores por sala (2 jugadores 1v1 vs. 4–8 jugadores).
- **[MP-02]** Visibilidad entre oponentes durante la partida: solo barra/contador de movimientos vs. mini-tableros en vivo.
- **[MP-03]** Regla de victoria y desempate en tiempo real (depende de `GR-11`: primero en terminar vs. menos movimientos con tiempo límite).
- **[MP-04]** Tiempo máximo de partida (*match timeout*) y período de gracia para reconexión.
- **[MP-05]** Soporte de modo espectador en salas privadas o públicas.
- **[MP-06]** Flujo de revancha (*rematch*) en la misma sala vs. creación de nueva sala.
- **[MP-07]** Selección de nivel en sala: nivel aleatorio curado, elegido por el host o rotación de niveles.
