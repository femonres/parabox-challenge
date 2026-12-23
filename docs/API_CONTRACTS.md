# Contratos de API y Protocolo WebSocket — Parabox Challenge

> **Regla Contract-First:** `packages/shared` (esquemas Zod) será la fuente única de verdad para todos los DTOs HTTP y mensajes WebSocket. Ningún cambio de contrato entra en implementación paralela sin aprobación previa del `tech-lead`.

---

## 1. Convenciones HTTP (`/api/v1`)

- **Framework HTTP (`API-01` / `AR-01`):** **Hono** sobre Node.js (`@hono/node-server`) con validación integrada de esquemas Zod de `packages/shared`.
- **Formato:** `application/json; charset=utf-8`.
- **Autenticación:** `Authorization: Bearer <supabase_jwt>` en endpoints protegidos.
- **Validación:** Todo `params`, `query` y `body` se valida con esquemas Zod de `packages/shared`.
- **Paginación (`API-02`):** **Keyset / Cursor pagination** obligatoria en todos los listados y rankings:
  - Query params: `cursor?: string` (token opaco Base64URL) y `limit?: number` (por defecto `20`, máximo `100`).
  - Respuesta estándar: `{ "items": [...], "nextCursor": "..." | null, "hasMore": boolean }`.
  - Orden determinista de cursor: `(moveCount ASC, durationMs ASC, solutionId ASC)` en rankings (`GR-10`) y `(createdAt DESC, id DESC)` en listados de niveles/amigos.
- **Rate limiting y límites de carga (`API-03`):** Protección multicapa con respuestas `429 Too Many Requests` + cabeceras estándar `Retry-After` y `RateLimit-*`, aplicando clave por `userId` en rutas autenticadas y respaldo por IP en rutas públicas:
  - Lectura pública / listados / rankings / replays: `120 req/min` por IP (`180 req/min` autenticado).
  - Inicio de tentativas (`POST /levels/:id/attempts`): `30 req/min` por usuario.
  - Envío y verificación de soluciones (`POST /levels/:id/solutions`, carga CPU por `verifyReplay`): `10 req/min` por usuario y `20 req/min` por IP.
  - Creación/edición de niveles (`POST`/`PATCH /levels`): `15 req/min` por usuario; publicación (`POST /levels/:id/publish`): `5 req/min` por usuario.
  - Social, retos y salas (`friends/requests`, `challenges/private`, `multiplayer/rooms`): `20 req/min` por usuario (`join` por código de invitación: `10 req/min` por usuario/IP para mitigar fuerza bruta).
  - Límites de body JSON: `16 KB` por defecto en endpoints estándar, `256 KB` en definición de niveles y tope dedicado para `replayPayload` (a fijar con `DB-01`/`AR-03`).
- **Política de versionado coordinado (`API-05` / `GE-05`):**
  - **API HTTP:** prefijo mayor `/api/v1` (solo sube a `/api/v2` ante cambios *breaking*; adiciones compatibles permanecen en `v1`).
  - **Esquema de niveles (`levelSchemaVersion`):** entero incremental (`1, 2, ...`). Cada registro en `level_versions` es inmutable; cambios aditivos/estructurales compatibles se leen mediante *upcasters* encadenados (`migrateLevel`) en `packages/shared`/`packages/game-engine`, mientras que cambios que alteren geometría o solución generan una nueva `level_version` inmutable con ranking independiente.
  - **Reglas del motor (`engineRulesVersion`):** SemVer `MAJOR.MINOR.PATCH`. `PATCH` preserva hashes; `MINOR` añade capacidades retrocompatibles sin alterar niveles previos; `MAJOR` indica cambio semántico de reglas/hashes y separa trazabilidad de rankings y verificación competitiva (los replays antiguos quedan marcados como históricos).
  - **Formato de replay (`replayFormatVersion`):** entero incremental (`1, 2, ...`) con *upcasters* de lectura para reproducción visual y versión vigente requerida para nuevas entregas competitivas.
- **Formato estándar de error:**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Descripción legible del error",
    "details": {},
    "requestId": "req_..."
  }
}
```

---

## 2. Catálogo Inicial de Endpoints (Borrador v1)

| Dominio | Método y Ruta | Auth | Propósito |
| :--- | :--- | :--- | :--- |
| Salud | `GET /api/v1/health` | No | Estado del servicio y versión |
| Perfiles | `GET /api/v1/profiles/me`, `PATCH /api/v1/profiles/me`, `GET /api/v1/profiles/:username` | Sí / Público | Gestión y consulta de perfiles |
| Niveles | `GET /api/v1/levels`, `POST /api/v1/levels`, `GET /api/v1/levels/:id`, `PATCH /api/v1/levels/:id`, `POST /api/v1/levels/:id/publish` | Mixto | CRUD del editor y publicación (7 validaciones estructurales + política de resolubilidad por categoría `GR-09`) |
| Tentativas y Soluciones | `POST /api/v1/levels/:id/attempts`, `POST /api/v1/levels/:id/solutions`, `GET /api/v1/solutions/:id/replay` | Sí / Público | Inicio de tentativa con timestamp de servidor (`GR-10`), envío de `attemptId` + `replayPayload` para verificación autoritativa (`GR-12`) y reproducción |
| Amigos | `GET /api/v1/friends`, `POST /api/v1/friends/requests`, `PATCH /api/v1/friends/requests/:id`, `DELETE /api/v1/friends/:id` | Sí | Solicitudes, aceptación y lista de amigos |
| Retos Privados | `POST /api/v1/challenges/private`, `GET /api/v1/challenges/private/:code`, `POST /api/v1/challenges/private/:code/join` | Sí | Creación y unión a retos privados entre amigos |
| Retos Diarios | `GET /api/v1/challenges/daily/today`, `GET /api/v1/challenges/daily/:date/leaderboard` | Mixto | Puzzle diario (niveles con resolución validada `GR-09`) y su ranking |
| Rankings | `GET /api/v1/levels/:id/leaderboard?scope=global|friends` | Mixto | Clasificación ordenada por `moveCount ASC`, `durationMs ASC` (timestamps de servidor) y empate compartido (`GR-10`) |
| Salas Multijugador | `GET /api/v1/multiplayer/rooms`, `POST /api/v1/multiplayer/rooms` | Sí | Descubrimiento o preparación de salas |

---

### Contrato Lógico de `ReplayPayload` (`GR-12` — resuelve estructura de `API-04`)

Todo replay enviado para verificación competitiva o consultado para reproducción debe respetar la siguiente estructura versionada (que se materializará en Zod dentro de `packages/shared`):

- `replayFormatVersion`: versión del formato de replay para compatibilidad evolutiva.
- `levelId` (y `levelVersionId` en contexto persistido).
- `engineRulesVersion`: versión de las reglas del motor usadas durante la ejecución.
- `initialStateHash`: hash determinista del estado lógico inicial (sin datos visuales).
- `inputs`: secuencia ordenada de comandos (`move`, `undo`, `reset`).
- `stepHashes`: hash del estado lógico resultante tras cada movimiento válido.
- `checkpoints`: snapshots/checkpoints periódicos cada **25 movimientos válidos**.
- `finalResult`: resultado de la tentativa (resuelto/no resuelto + `finalStateHash`).
- `moveCount`: total acumulado de movimientos válidos (`GR-08`).
- `executionTimeMs`: tiempo de ejecución (en modo competitivo asíncrono el ranking utiliza el tiempo medido por timestamps del servidor en la tentativa, `GR-10`).

---

## 3. Protocolo WebSocket en Tiempo Real (Colyseus)

### Capacidad, Configuración y Rate Limiting WS

- **Capacidad de sala (`MP-01` / `PV-03`):** `2` a `8` jugadores (`maxPlayers <= 8`).
- **Configuración de partida:** `mode` (`first_to_solve` | `competitive_moves`), `timeLimitMs` dinámico derivado de los metadatos del nivel (`MP-04`, sobrescribible dentro de un rango seguro), `maxUndoCount` configurable por sala (por defecto `10`, `GR-08`) y `allowProgressTiebreak` (para `competitive_moves`).
- **Rate limiting WebSocket (`API-03`):** máximo `20 msg/s` sostenido por sesión con ráfaga máxima de `30 msg` para acciones de juego (`move`, `undo`, `reset`), rechazando o desconectando sesiones ante *flood* sostenido.

### Mensajes Cliente -> Servidor

| Tipo | Payload (validado con Zod) | Descripción |
| :--- | :--- | :--- |
| `ready` | `{ ready: boolean }` | Marca al jugador listo en estado `waiting` |
| `move` | `{ seq: number, direction: "UP" \| "DOWN" \| "LEFT" \| "RIGHT" }` | Intención de movimiento discreto (`GR-02`) |
| `undo` | `{ seq: number }` | Solicitud de deshacer (hasta `maxUndoCount` configurable, por defecto `10`, sin descontar del contador acumulado; `GR-08`) |
| `reset` | `{ seq: number }` | Reinicio del tablero sin eliminar el costo acumulado de la tentativa (`GR-08`) |

### Eventos Servidor -> Cliente y Estado `@colyseus/schema`

- **Estado sincronizado:** `phase` (`waiting` | `countdown` | `playing` | `finished` | `aborted`), `mode` (`first_to_solve` | `competitive_moves`, `GR-11`), `maxPlayers` (`2..8`), `maxUndoCount`, `timeLimitMs` (dinámico por nivel, `MP-04`), `allowProgressTiebreak` (boolean), `levelVersionId`, `startedAtMs`, `players` (mapa con `userId`, `username`, `connected`, `ready`, `moveCount`, `undoCount`, `progress`, `solved`, `finishedAtMs`, `durationMs`, y `miniBoardState` compacto/delta para mini-tableros en vivo de oponentes, `MP-02`).
- **Eventos puntuales:** `match_start`, `action_applied` (con `EngineEvent[]` y hash lógico para el jugador emisor), `opponent_miniboard_patch` (actualización compacta/throttled para mini-tableros en vivo cuando proceda fuera del schema), `action_rejected` (`seq`, `reason`), `player_finished`, `match_finished` (clasificación final con soporte de empate compartido según `GR-11`).

---

## 4. Proceso de Cambio de Contratos

1. Abrir propuesta de cambio de esquema en `docs/API_CONTRACTS.md` / `packages/shared`.
2. Revisión y aprobación del `tech-lead`.
3. Actualización de `packages/shared` y pruebas de contrato antes de delegar cambios a `frontend-developer`, `backend-developer` o `multiplayer-engineer`.

---

## 5. Cuestiones Técnicas (`API-01` a `API-05`) — **Todas Resueltas**

- **[API-01] (Resuelto — equivalente a `AR-01`)** Framework HTTP para `apps/api`: **Hono** sobre Node.js con validación Zod de `packages/shared`.
- **[API-02] (Resuelto)** Paginación por **cursor opaco (keyset)** en todos los listados y rankings (Sección 1).
- **[API-03] (Resuelto)** Configuración de **rate limiting multicapa** por `userId`/IP, límites de tamaño de body y control de frecuencia WebSocket en Colyseus (Secciones 1 y 3).
- **[API-04] (Resuelto en estructura lógica — `GR-12`)** Estructura de `ReplayPayload` cerrada en la Sección 2 (`replayFormatVersion`, `levelId`, `engineRulesVersion`, `initialStateHash`, `inputs`, `stepHashes`, `checkpoints` cada 25 movimientos válidos, `finalResult`, `moveCount`, `executionTimeMs`). Solo resta ligar el algoritmo exacto de hash (`GE-01`, en `M1-B`) y el empaquetado/compresión opcional en transporte y BD (`AR-03` / `DB-01`).
- **[API-05] (Resuelto — coordinado con `GE-05`)** Política de versionado coordinado definida en la Sección 1 (`/api/v1`, `levelSchemaVersion` con *upcasters* + `level_versions` inmutables, `engineRulesVersion` SemVer y `replayFormatVersion`).
