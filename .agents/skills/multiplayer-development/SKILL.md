---
name: multiplayer-development
description: >-
  Skill especializada para desarrollar y probar salas autoritativas en tiempo
  real con Colyseus en apps/multiplayer (ciclo de vida, @colyseus/schema,
  autenticación JWT, reconexión y pruebas multi-cliente).
---

# `multiplayer-development`

Procedimiento para `apps/multiplayer/**` (Colyseus `0.18` + `@colyseus/schema` `5.x`):
1. **Frontera y auth (`onAuth`):** verificar JWT con `jose`, rechazar duplicados, sala llena (`2..8`, `MP-01`) o fase `!== 'waiting'` (sin espectadores, `MP-05`).
2. **Simulación autoritativa:** instancia aislada de `@parabox/game-engine` por jugador en modo `competitive`; validar mensajes con `WsClientMessageSchema` y aplicar *rate limiting* WS (`20/s`, burst `30`).
3. **Sincronización:** usar `schema()`/`t.*` sin decoradores legacy y `opponent_miniboard_patch` *throttled* `<= 5 Hz` (`MP-02`) sin filtrar inputs a oponentes.
4. **Reconexión, revancha y persistencia:** `allowReconnection(client, graceSeconds)` (`MP-04`), `rematch` con clave inmutable `roomId#N` (`MP-06`), partida nula (`GR-11`) y persistencia dual Memoria/PG16 (`DB-06`).
5. **Verificación:** `tsc` + pruebas unitarias y multi-cliente reales con `@colyseus/sdk`.
