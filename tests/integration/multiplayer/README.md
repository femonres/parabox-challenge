# Suite de Integración Multijugador en Tiempo Real (`tests/integration/multiplayer`)

Suite de integración multijugador con **Vitest** para `@parabox/multiplayer` (`ParaboxRoom`, Colyseus 0.18 + `@colyseus/sdk`), validando ciclo de vida completo multi-cliente, persistencia dual (`InMemoryMultiplayerRepository` y `PostgresMultiplayerRepository` sobre PostgreSQL 16), revancha inmutable (`MP-06`), privacidad de salas (`is_private`), partidas nulas (`GR-11`), reconexión (`MP-04`), aborto con retención de 30 días (`DB-06`) y seguridad/anti-cheat (`API-03`, `MP-05`).

## Archivos

| Archivo | Cobertura |
| :--- | :--- |
| `realtime-match-persistence.spec.ts` | Arnés dual (`in-memory` incondicional y `postgres` cuando `PARABOX_TEST_DATABASE_URL` está definida), verificación directa de `public.multiplayer_matches` y `public.multiplayer_match_participants`, revancha `#2` con `buildPersistedRoomKey`, ocultación de salas privadas, partida nula `competitive_moves`, reconexión `room_sync`, expiración de gracia -> `aborted` (`retain_until`) y anti-cheat/rate-limit WS. |

## Ejecución

- **Solo en memoria (sin Docker):**
  ```bash
  ./node_modules/.bin/vitest run tests/integration/multiplayer
  ```
- **Paridad dual (`InMemory` + PostgreSQL 16 real):**
  ```bash
  PARABOX_TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/parabox_test" \
    ./node_modules/.bin/vitest run tests/integration/multiplayer
  ```
- **Verificación de tipado estricto:**
  ```bash
  ./node_modules/.bin/tsc -p tsconfig.tests.json --noEmit
  ```
