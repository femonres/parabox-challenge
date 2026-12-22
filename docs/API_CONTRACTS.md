# Contratos de API y Protocolo WebSocket — Parabox Challenge

> **Regla Contract-First:** `packages/shared` (esquemas Zod) será la fuente única de verdad para todos los DTOs HTTP y mensajes WebSocket. Ningún cambio de contrato entra en implementación paralela sin aprobación previa del `tech-lead`.

---

## 1. Convenciones HTTP (`/api/v1`)

- **Formato:** `application/json; charset=utf-8`.
- **Autenticación:** `Authorization: Bearer <supabase_jwt>` en endpoints protegidos.
- **Validación:** Todo `params`, `query` y `body` se valida con esquemas Zod de `packages/shared`.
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
| Niveles | `GET /api/v1/levels`, `POST /api/v1/levels`, `GET /api/v1/levels/:id`, `PATCH /api/v1/levels/:id`, `POST /api/v1/levels/:id/publish` | Mixto | CRUD del editor y publicación |
| Soluciones y Replays | `POST /api/v1/levels/:id/solutions`, `GET /api/v1/solutions/:id/replay` | Sí / Público | Envío de replay para verificación autoritativa y reproducción |
| Amigos | `GET /api/v1/friends`, `POST /api/v1/friends/requests`, `PATCH /api/v1/friends/requests/:id`, `DELETE /api/v1/friends/:id` | Sí | Solicitudes, aceptación y lista de amigos |
| Retos Privados | `POST /api/v1/challenges/private`, `GET /api/v1/challenges/private/:code`, `POST /api/v1/challenges/private/:code/join` | Sí | Creación y unión a retos privados entre amigos |
| Retos Diarios | `GET /api/v1/challenges/daily/today`, `GET /api/v1/challenges/daily/:date/leaderboard` | Mixto | Puzzle diario y su ranking |
| Rankings | `GET /api/v1/levels/:id/leaderboard?scope=global|friends` | Mixto | Clasificación por movimientos y desempate |
| Salas Multijugador | `GET /api/v1/multiplayer/rooms`, `POST /api/v1/multiplayer/rooms` | Sí | Descubrimiento o preparación de salas |

---

## 3. Protocolo WebSocket en Tiempo Real (Colyseus)

### Mensajes Cliente -> Servidor

| Tipo | Payload (validado con Zod) | Descripción |
| :--- | :--- | :--- |
| `ready` | `{ ready: boolean }` | Marca al jugador listo en estado `waiting` |
| `move` | `{ seq: number, direction: "up" \| "down" \| "left" \| "right" }` | Intención de movimiento |
| `undo` | `{ seq: number }` | Solicitud de deshacer (si `GR-08` lo permite en tiempo real) |
| `reset` | `{ seq: number }` | Reinicio del nivel en la partida |

### Eventos Servidor -> Cliente y Estado `@colyseus/schema`

- **Estado sincronizado:** `phase` (`waiting` | `countdown` | `playing` | `finished` | `aborted`), `levelVersionId`, `startedAtMs`, `players` (mapa con `userId`, `username`, `connected`, `ready`, `moveCount`, `solved`, `finishedAtMs`).
- **Eventos puntuales:** `match_start`, `action_applied` (o snapshot incremental local), `action_rejected` (`seq`, `reason`), `player_finished`, `match_finished` (clasificación final).

---

## 4. Proceso de Cambio de Contratos

1. Abrir propuesta de cambio de esquema en `docs/API_CONTRACTS.md` / `packages/shared`.
2. Revisión y aprobación del `tech-lead`.
3. Actualización de `packages/shared` y pruebas de contrato antes de delegar cambios a `frontend-developer`, `backend-developer` o `multiplayer-engineer`.

---

## 5. Cuestiones Técnicas Pendientes (`API-01` a `API-05`)

- **[API-01]** Framework HTTP para `apps/api` (Fastify vs. Hono vs. Express).
- **[API-02]** Estrategia de paginación en listados y rankings (cursor vs. offset).
- **[API-03]** Límites de *rate limiting* por usuario/IP en envío de soluciones y creación de niveles.
- **[API-04]** Formato exacto de `replay_payload` (dependiente de `GR-12`).
- **[API-05]** Política de versionado cuando cambie el esquema de niveles.
