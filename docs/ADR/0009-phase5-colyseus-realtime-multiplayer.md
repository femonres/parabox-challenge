# ADR-0009: Fase 5 — Multijugador Autoritativo en Tiempo Real (Colyseus 0.18) y Desarrollo Local/LAN

- **Estado:** Aceptado
- **Fecha:** 2026-12-26
- **Autor:** `tech-lead`
- **Relacionado con:** `docs/MULTIPLAYER_DESIGN.md` (`MP-01..MP-07`), `docs/GAME_RULES.md` (`GR-08`, `GR-11`), `docs/API_CONTRACTS.md` (§3), `ADR-0002`, `ADR-0004`, `ADR-0008`

---

## 1. Contexto

Con el núcleo determinista `v3.0.0` (`@parabox/game-engine`), editor `v3` (`@parabox/level-editor`), esquema PostgreSQL 16 + RLS (`supabase/`, incluyendo `multiplayer_matches.is_private`), API HTTP asíncrona (`apps/api`) y cliente web React + Phaser 3 RTT + mobile `100dvh` (`apps/web`) verificados en `develop`, corresponde implementar **Fase 5**:

1. **Servidor multijugador autoritativo en tiempo real** (`apps/multiplayer`) con Colyseus.
2. **Integración completa de salas en vivo** en `apps/web` (lobby, creación/unión, selección de nivel y aleatorio, cuenta atrás, tablero Phaser 3 autoritativo con mini-tableros de oponentes en vivo, reconexión y revancha).
3. **Ergonomía de ejecución local y en red local (LAN)** para `apps/api`, `apps/multiplayer` y `apps/web` (scripts `dev`, carga automática de `.env` con `--env-file-if-exists`, enlace en `0.0.0.0`, CORS LAN y guía operativa en `README.md`).

---

## 2. Decisiones Arquitectónicas

### 2.1 Stack Colyseus 0.18 + `@colyseus/schema` 5.x + `@colyseus/sdk` 0.18

- **Servidor (`apps/multiplayer`):** `@colyseus/core@^0.18.30`, `@colyseus/ws-transport@^0.18.5` y `@colyseus/schema@^5.0.53`, evitando dependencias innecesarias de Express/Redis en MVP.
- **Definición de estado sin decoradores legacy:** Uso del builder declarativo `schema({ ... })` + `t.*` de `@colyseus/schema` 5.x, 100% compatible con TypeScript 5.8 ESM estricto sin `experimentalDecorators`.
- **Cliente (`apps/web` y pruebas):** `@colyseus/sdk@^0.18.10` (`Client`, `Room`, `CloseCode`) encapsulado fuera de `apps/web/src/phaser/**` para mantener Phaser 3 como adaptador puro de renderizado.

### 2.2 Autoridad, Seguridad y Anti-Cheat (`GR-08`, `API-03`)

- **Auth en frontera (`onAuth`):** Validación JWT de Supabase mediante `jose` (HS256 por `SUPABASE_JWT_SECRET` o asimétrico por `SUPABASE_JWKS_URL`), vinculando `userId` y `username` al `client.sessionId`. Se rechazan conexiones sin token válido, usuarios duplicados en la misma sala, salas llenas (`maxPlayers` en `2..8`, `MP-01`) o salas fuera de `waiting` (sin modo espectador en MVP, `MP-05`).
- **Simulación 100% autoritativa:** Al iniciar `playing`, el servidor crea un `EngineState` independiente de `@parabox/game-engine` por jugador en modo `competitive` (`maxUndoCount` configurable, por defecto `10`). Toda intención (`ready`, `move`, `undo`, `reset`, `rematch`, `select_level`) se valida con `WsClientMessageSchema` de `@parabox/shared`.
- **Rate limiting WS (`API-03`):** Token bucket por sesión (`20 msg/s`, ráfaga `30`) con `action_rejected` (`RATE_LIMITED`) y desconexión ante flood sostenido.
- **Secuencia monotónica y privacidad:** Validación de `seq` estrictamente creciente para acciones de juego; el historial de inputs del jugador nunca se emite a oponentes.

### 2.3 Mini-Tableros en Vivo (`MP-02`) y Reconexión (`MP-04`)

- **Proyecciones `MP-02`:** El servidor extrae `MiniBoardView` / `MiniBoardPatch` vía `extractMiniBoardView` y `diffMiniBoardView` (`@parabox/game-engine`, compatible con espacios virtuales `∞`/`ε`) y emite `opponent_miniboard_patch` con *throttling* `<= 5 Hz` (`200 ms`) y *trailing flush* al detenerse o resolver.
- **Reconexión (`MP-04`):** `onDrop` ejecuta `allowReconnection(client, graceSeconds)` (por defecto `30s`, configurable en pruebas). Al reconectar (`onReconnect`), el servidor envía un evento unicast `room_sync` con el `LevelDefinition`, `appliedInputs` del propio jugador y `stateHash` autoritativo para reconstruir determinísticamente su tablero y todos los mini-tableros vigentes. Si expira el periodo de gracia y quedan `< 2` jugadores activos, la partida se aborta limpiamente (`status = 'aborted'`, retención 30 días `DB-06`).

### 2.4 Modalidades de Victoria (`GR-11`), Revancha (`MP-06`) y Selección de Nivel (`MP-07`)

- **Modalidad A (`first_to_solve`):** Gana el primer jugador cuya resolución es aceptada por el servidor; empate compartido si dos resoluciones coinciden exactamente en el mismo instante lógico.
- **Modalidad B (`competitive_moves`):** Temporizador dinámico por nivel (`timeLimitMs`, derivado de `level.defaultTimeLimitMs`). Ganan quienes resuelven con menor `moveCount`, desempate por menor `durationMs`, y empate compartido si persiste igualdad. Si **nadie resuelve** al agotarse el tiempo (`allowProgressTiebreak = false` por defecto), la partida se declara **nula** (`isNullMatch: true`, `reason: 'null_match'`, participantes con `rank: null`, `outcome: 'aborted'`, `status: 'finished'`). `progressBps` actúa solo como telemetría en vivo.
- **Revancha en la misma sala (`MP-06`):** En estado `finished`, el host puede enviar `{ type: 'rematch' }`. La sala incrementa `matchNumber`, vuelve a `waiting` con `ready: false` y emite `rematch_reset`. Para preservar el registro inmutable de cada partida en `public.multiplayer_matches` sin colisionar con `UNIQUE (room_id)`, la partida `#1` persiste `room_id = <roomId>` y las revanchas `#N >= 2` persisten `room_id = <roomId>#<N>` (acotado a 64 caracteres).
- **Selección de nivel (`MP-07`):** Solo el host en estado `waiting` puede enviar `{ type: 'select_level', levelVersionId }` o `{ type: 'select_level', random: true }` sobre el pool de niveles `verified`.

### 2.5 Doble Repositorio y Ergonomía Local/LAN

- **`apps/multiplayer`** ofrece adaptador `InMemoryMultiplayerRepository` (con catálogo verificado v3.0.0 determinista alineado con `supabase/seed.sql`) y `PostgresMultiplayerRepository` (`MULTIPLAYER_STORAGE=postgres`, persiste `multiplayer_matches` con `is_private` y `multiplayer_match_participants`).
- **Carga `.env` y acceso LAN:** Tanto `apps/api` como `apps/multiplayer` proveen scripts `dev` y `start` utilizando el flag nativo de Node 22 `--env-file-if-exists=../../.env`, aceptan `API_HOST` / `MULTIPLAYER_HOST` (por defecto `0.0.0.0` para LAN), exponen diagnóstico accionable si faltan `SUPABASE_JWT_SECRET` / `SUPABASE_JWKS_URL` (manteniendo fail-closed sin secretos débiles), y un generador CLI local `dev:token` para emitir JWTs de prueba con el secreto del `.env` local. En `apps/web`, los endpoints por defecto derivan el `window.location.hostname` cuando no se fijan `VITE_API_URL` / `VITE_MULTIPLAYER_URL`, permitiendo probar desde móviles y otros equipos de la misma Wi-Fi sin fricción.

---

## 3. Consecuencias

- **Positivas:** Cero nuevas migraciones SQL destructivas (reutiliza `multiplayer_matches.is_private` de Fase 4.5 y `rank INTEGER NULL` de Fase 2); arquitectura 100% autoritativa, determinista y testeable en memoria o contra PostgreSQL 16 real.
- **Trade-offs:** Modo espectador (`MP-05`) y escalado horizontal Redis (`@colyseus/redis-presence`) quedan diferidos a Post-MVP según lo aprobado.
