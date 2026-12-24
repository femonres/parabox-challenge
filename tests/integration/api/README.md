# Suite de Integración y Anti-Cheat HTTP (`tests/integration/api`)

Suite independiente de QA con **Vitest** para `@parabox/api` (`/api/v1`) verificando contratos HTTP, reglas competitivas (`GR-08`, `GR-09`, `GR-10`, `GR-12`), políticas de persistencia (`DB-01` a `DB-05`), seguridad en frontera (`API-03`) y paridad entre `InMemoryApiRepository` y `PostgresApiRepository` (PostgreSQL 16 real).

## Archivos

| Archivo | Cobertura |
| :--- | :--- |
| `harness.ts` | Fábrica dual (`in-memory` incondicional y `postgres` cuando `TEST_DATABASE_URL` está definida), reloj determinista, emisión de JWT HS256 de prueba y fixtures de puzzles. |
| `async-flow-anticheat.spec.ts` | Ciclo `POST /levels` -> `PATCH` inmutable -> `GR-09` publish -> `attempt` -> `submit` (`JSON`, `gzip`, `zstd`), reloj autoritativo (`GR-10`), rechazo de manipulación/no resuelto/`MODE_CONFIG_MISMATCH`/reuso `409`, upsert `DB-02`, descompresión `BYTEA` + `verifyReplay` y archivado `DB-03`. |
| `social-daily-leaderboards.spec.ts` | Perfiles (`GET/PATCH /profiles/me`, lookup case-insensitive, `409`), rankings (`1, 1, 3`), paginación cursor `limit=1`, `scope=friends`, reto diario curado + fallback `auto_pool`, ciclo completo de amigos, retos privados (`403`, `join`, expirado `409`) y salas multijugador HTTP (`MP-01`, `MP-04`). |
| `security-ratelimit-compression.spec.ts` | Auth JWT en rutas protegidas y opcionales, *rate limiting* multicapa usuario/IP (`429` + `Retry-After` + `RateLimit-*`), *zip bombs* `gzip`/`zstd` (`> 2 MB`), límites `512 KB` / `256 KB` / `16 KB` (`413`) y CORS por lista blanca. |

## Ejecución

- **Solo en memoria (sin Docker):**
  ```bash
  ./node_modules/.bin/vitest run tests/integration/api
  ```
- **Paridad dual (`InMemory` + PostgreSQL 16 real):**
  ```bash
  TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/parabox_test" \
    ./node_modules/.bin/vitest run tests/integration/api
  ```
- **Verificación de tipado estricto:**
  ```bash
  ./node_modules/.bin/tsc -p tsconfig.tests.json --noEmit
  ```
