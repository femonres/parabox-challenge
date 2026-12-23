# Capa de Base de Datos Local — Parabox Challenge (`supabase/`)

Esquema relacional PostgreSQL 16, políticas Row Level Security (RLS), vista materializada de rankings, funciones administrativas `service_role` y seeds deterministas locales para **Parabox Challenge**.

> **Política estricta de seguridad:** Este directorio es exclusivamente para desarrollo y verificación **local**. Está **prohibido** ejecutar comandos que muten proyectos Supabase remotos (`supabase db push`, `supabase link`, `psql` contra instancias remotas) o incluir credenciales/secretos reales sin autorización explícita del usuario.

---

## Estructura de Archivos

| Archivo | Propósito |
| :--- | :--- |
| `config.toml` | Configuración local de Supabase CLI (PostgreSQL 16, `project_id = "parabox-challenge"`, puertos `54321`/`54322`/`54323`, sin secretos). |
| `migrations/20261223000001_initial_schema.sql` | Migración *forward-only* con las 11 tablas de dominio, `CHECK` estrictos, claves foráneas `ON DELETE RESTRICT` (`DB-03`), triggers de integridad y todos los índices de consulta/cursor. |
| `migrations/20261223000002_rls_views_and_functions.sql` | Migración *forward-only* con `mv_global_leaderboard` (`DB-04`), funciones administrativas `service_role` (`DB-02`, `DB-04`, `DB-05`, `DB-06`), privilegios mínimos y políticas RLS en las 11 tablas. |
| `seed.sql` | Seeds locales deterministas e idempotentes con UUIDs fijos ficticios, niveles válidos para `@parabox/game-engine` y replays gzip verificados (cero credenciales reales). |
| `tests/local_pg_bootstrap.sql` | Stub mínimo de `auth.users`, `auth.uid()` y roles (`anon`, `authenticated`, `service_role`) para validar en un contenedor `postgres:16-alpine` sin Supabase CLI. **Solo pruebas locales.** |
| `tests/rls_verification.sql` | Suite SQL autocontenida (`BEGIN ... ROLLBACK`) que verifica RLS en las 11 tablas, bloqueo de `mv_global_leaderboard`, aislamiento de usuarios, bloqueos de escritura autoritativa y reglas `DB-01..DB-06`. |

---

## Validación Local

### Opción A — Supabase CLI (stack local completo)

```bash
# 1. Arrancar stack local (puertos 54321 API, 54322 Postgres, 54323 Studio)
supabase start

# 2. Aplicar migraciones desde cero y ejecutar supabase/seed.sql
supabase db reset

# 3. Ejecutar suite de verificación RLS y decisiones DB-01..DB-06
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  -v ON_ERROR_STOP=1 \
  -f supabase/tests/rls_verification.sql
```

### Opción B — Contenedor Docker `postgres:16-alpine` efímero (sin Supabase CLI)

```bash
# 1. Lanzar contenedor efímero local
docker run -d --rm --name parabox-pg16-test \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=postgres \
  -v "$(pwd)/supabase:/supabase:ro" \
  postgres:16-alpine

# Esperar a que PostgreSQL acepte conexiones
until docker exec parabox-pg16-test pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done

# 2. Bootstrap mínimo de auth/roles + migraciones forward-only
docker exec parabox-pg16-test psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -f /supabase/tests/local_pg_bootstrap.sql \
  -f /supabase/migrations/20261223000001_initial_schema.sql \
  -f /supabase/migrations/20261223000002_rls_views_and_functions.sql

# 3. Ejecutar seed.sql DOS veces para verificar idempotencia 100%
docker exec parabox-pg16-test psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -f /supabase/seed.sql \
  -f /supabase/seed.sql

# 4. Ejecutar suite de verificación RLS + DB-01..DB-06
docker exec parabox-pg16-test psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -f /supabase/tests/rls_verification.sql

# 5. Limpiar contenedor efímero
docker stop parabox-pg16-test
```

---

## Reglas de Evolución y Contrato con Consumidores (`apps/api`, `apps/multiplayer`)

- **Migraciones *forward-only*:** Nunca editar una migración ya integrada en `develop` o `main`; crear siempre un nuevo archivo SQL con marca de tiempo en `supabase/migrations/`.
- **Tablas autoritativas (solo escritura vía `service_role`):** `level_attempts`, `solutions`, `daily_challenges`, `multiplayer_matches` y `multiplayer_match_participants`.
- **Vista materializada (`mv_global_leaderboard`):** Acceso revocado a `PUBLIC`, `anon` y `authenticated` (Supabase Advisor `0016_materialized_view_in_api`). Consultar únicamente desde `apps/api` con `service_role` usando cursor `(move_count ASC, duration_ms ASC, solution_id ASC)`.
- **Funciones administrativas (`service_role`):**
  - `public.upsert_best_solution(...)` — Upsert atómico de mejor marca por `(user_id, level_version_id)` conservando `solutions.id` (`DB-02`).
  - `public.refresh_global_leaderboard()` — Ejecuta `REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_global_leaderboard` (`DB-04`).
  - `public.select_daily_challenge_from_pool(p_challenge_date DATE)` — Fallback determinista de reto diario desde niveles `public` + `verified` + `competitive_enabled` no archivados (`DB-05`).
  - `public.purge_expired_aborted_matches(p_now TIMESTAMPTZ DEFAULT now())` — Purga partidas `aborted` con `retain_until <= p_now` (política 30 días, `DB-06`).
