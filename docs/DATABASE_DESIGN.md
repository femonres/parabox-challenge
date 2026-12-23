# Diseño de Base de Datos — Supabase / PostgreSQL (`supabase/`)

## 1. Principios de Modelado

- **Motor:** PostgreSQL 16+ administrado por Supabase (Auth integrado con `auth.users`).
- **Seguridad (RLS):** Row Level Security obligatorio (`ENABLE ROW LEVEL SECURITY`) en todas las tablas de dominio, usando optimización `(SELECT auth.uid())` y cláusulas explícitas `TO authenticated` / `TO anon` conforme a los advisors de Supabase.
- **Migraciones:** SQL estrictamente *forward-only* en `supabase/migrations/` con marcas de tiempo ordenadas y seeds deterministas locales (`supabase/seed.sql`).
- **Integridad competitiva:** Los registros autoritativos (`level_attempts`, `solutions`, `daily_challenges`, `multiplayer_matches`, `multiplayer_match_participants`) solo pueden ser escritos por `apps/api` o `apps/multiplayer` mediante `service_role` tras validación determinista con `@parabox/game-engine`.
- **Protección de vistas materializadas:** `mv_global_leaderboard` revoca `SELECT` de `PUBLIC`, `anon` y `authenticated` (`0016_materialized_view_in_api`) y se consume exclusivamente a través de `apps/api` (`service_role`).

---

## 2. Modelo Entidad-Relación

```mermaid
erDiagram
    PROFILES ||--o{ FRIENDSHIPS : "solicita/acepta"
    PROFILES ||--o{ LEVELS : "crea"
    LEVELS ||--o{ LEVEL_VERSIONS : "tiene"
    LEVEL_VERSIONS ||--o{ LEVEL_ATTEMPTS : "inicia_en"
    PROFILES ||--o{ LEVEL_ATTEMPTS : "ejecuta"
    LEVEL_ATTEMPTS ||--o| SOLUTIONS : "verifica_en"
    LEVEL_VERSIONS ||--o{ SOLUTIONS : "mejor_marca_en"
    PROFILES ||--o{ SOLUTIONS : "posee"
    LEVEL_VERSIONS ||--o{ DAILY_CHALLENGES : "asigna"
    LEVEL_VERSIONS ||--o{ PRIVATE_CHALLENGES : "reta_en"
    PROFILES ||--o{ PRIVATE_CHALLENGES : "crea"
    PRIVATE_CHALLENGES ||--o{ PRIVATE_CHALLENGE_PARTICIPANTS : "incluye"
    LEVEL_VERSIONS ||--o{ MULTIPLAYER_MATCHES : "juega"
    MULTIPLAYER_MATCHES ||--o{ MULTIPLAYER_MATCH_PARTICIPANTS : "registra"
```

---

## 3. Tablas Principales y Vistas Materializadas

| Objeto | Propósito | Notas clave y decisiones aplicadas |
| :--- | :--- | :--- |
| `profiles` | Perfil público del jugador (`id` = `auth.users.id`, `username`, `username_normalized`, `avatar_url`, `created_at`, `updated_at`) | `username_normalized` único en minúsculas (`^[a-z0-9_-]{3,32}$`) |
| `friendships` | Relación entre usuarios (`requester_id`, `addressee_id`, `status`, timestamps) | `CHECK (requester_id <> addressee_id)` + índice único simétrico sobre `(LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id))` |
| `levels` | Metadatos del nivel (`author_id`, `title`, `visibility`, `category`, `solvability_status`, `competitive_enabled`, `published_version_id`, `archived_at`, timestamps) | `visibility` en `private` \| `friends` \| `public`; `category` y `solvability_status` según `GR-09`; **`DB-03`:** soft-delete/archivado mediante `archived_at TIMESTAMPTZ NULL` (nunca `DELETE CASCADE` sobre niveles publicados con soluciones) |
| `level_versions` | Snapshot inmutable del JSON del nivel (`level_id`, `version_number`, `schema_version`, `definition JSONB`, `default_time_limit_ms`, `validation_warnings JSONB`, `created_at`) | `ON DELETE RESTRICT` hacia `levels`; garantiza geometría inmutable (`API-05`), timeout dinámico por nivel (`MP-04`) y registro de advertencias de `validateLevel` (`GR-09`) |
| `level_attempts` | Registro autoritativo de tentativa (`user_id`, `level_version_id`, `mode`, `max_undo_count`, `started_at`, `completed_at`, `status`) | Timestamps generados exclusivamente por servidor (`GR-10`); `CHECK` en `max_undo_count` (`NULL` en `normal`, `>= 0` defecto `10` en `competitive`) para alimentar `options.expectedModeConfig` en `verifyReplay` (`MODE_CONFIG_MISMATCH`) |
| `solutions` | Mejor solución verificada por jugador y versión (`attempt_id`, `user_id`, `level_version_id`, `move_count`, `undo_count`, `duration_ms`, `engine_rules_version`, `replay_format_version`, `final_state_hash`, `replay_payload BYTEA`, `replay_compression`, `replay_uncompressed_bytes`, `replay_compressed_bytes`, timestamps) | **`DB-02`:** `UNIQUE (user_id, level_version_id)` conservando únicamente la mejor marca (upsert atómico en servidor preservando `id`); **`DB-01`:** `replay_payload BYTEA` comprimido `gzip`/`zstd` (`<= 512 KB` comprimido, `<= 2 MB` descomprimido) + columnas planas para auditoría SemVer/integridad sin descomprimir |
| `mv_global_leaderboard` | Vista materializada de rankings globales por `level_version_id` (`solution_id`, `level_version_id`, `user_id`, `username`, `avatar_url`, `move_count`, `duration_ms`, `rank`, `achieved_at`) | **`DB-04`:** calcula `RANK() OVER (PARTITION BY s.level_version_id ORDER BY s.move_count ASC, s.duration_ms ASC)` (empates compartidos `GR-10`, sin `created_at`); filtrada a niveles públicos, competitivos y no archivados; soporta `REFRESH MATERIALIZED VIEW CONCURRENTLY` vía índice único en `solution_id`; acceso revocado a `PUBLIC`/`anon`/`authenticated` |
| `daily_challenges` | Reto diario (`challenge_date` único, `level_version_id`, `selection_source`, `selected_by`, `created_at`) | **`DB-05`:** híbrido (`selection_source` en `'curated' | 'auto_pool'`); trigger valida que el nivel referenciado esté no archivado, `solvability_status = 'verified'` y `competitive_enabled = true` (`GR-09`) |
| `private_challenges` | Reto entre amigos (`creator_id`, `level_version_id`, `invite_code` único, `expires_at`, `created_at`) | Acceso restringido a creador y participantes |
| `private_challenge_participants` | Participación y mejor `solution_id` en un reto privado (`challenge_id`, `user_id`, `solution_id`, `joined_at`) | `UNIQUE (challenge_id, user_id)`; FK a `solutions(id)` estable gracias a upsert de `DB-02` |
| `multiplayer_matches` | Registro de partidas Colyseus (`room_id`, `level_version_id`, `mode`, `max_players`, `max_undo_count`, `time_limit_ms`, `allow_progress_tiebreak`, `status`, `started_at`, `ended_at`, `retain_until`, `created_at`) | `mode` en `first_to_solve` \| `competitive_moves` (`GR-11`), `max_players BETWEEN 2 AND 8` (`MP-01`), `time_limit_ms` dinámico (`MP-04`); **`DB-06`:** partidas con `status = 'aborted'` fijan `retain_until = COALESCE(ended_at, created_at) + INTERVAL '30 days'` y se depuran con `purge_expired_aborted_matches()` |
| `multiplayer_match_participants` | Resultado por jugador (`match_id`, `user_id`, `rank`, `move_count`, `undo_count`, `duration_ms`, `progress_bps`, `solved`, `outcome`) | `UNIQUE (match_id, user_id)`; `progress_bps BETWEEN 0 AND 10000`; `outcome` en `win` \| `loss` \| `tie` \| `aborted` (`GR-11`) |

---

## 4. Estrategia de Índices, Funciones de Servicio y RLS

- **Índices clave:**
  - `solutions`: `UNIQUE (user_id, level_version_id)` (`DB-02`) + índice compuesto `(level_version_id, move_count ASC, duration_ms ASC, id ASC)` para rankings entre amigos y cursor keyset (`GR-10`, `API-02`).
  - `mv_global_leaderboard` (`DB-04`): `UNIQUE INDEX (solution_id)` (habilita `REFRESH MATERIALIZED VIEW CONCURRENTLY`) + índice de cursor `(level_version_id, move_count ASC, duration_ms ASC, solution_id ASC)`.
  - `levels`: índice parcial `(visibility, category, created_at DESC, id DESC) WHERE archived_at IS NULL` (`DB-03`, `API-02`).
  - `level_attempts`: `(user_id, level_version_id, status, started_at DESC)`.
  - `daily_challenges`: `UNIQUE (challenge_date)` + pool auxiliar en `levels` para selección automática (`WHERE archived_at IS NULL AND visibility = 'public' AND solvability_status = 'verified' AND competitive_enabled = true`).
  - `friendships`: único simétrico `(LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id))` + índices por `requester_id` y `addressee_id`.
  - `multiplayer_matches`: índice parcial `(retain_until) WHERE status = 'aborted'` para purga eficiente a 30 días (`DB-06`).
- **Funciones administrativas (ejecución restringida a `service_role`):**
  - `refresh_global_leaderboard()`: ejecuta `REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_global_leaderboard`.
  - `select_daily_challenge_from_pool(p_challenge_date DATE)`: fallback automático determinista desde niveles `verified` + `competitive_enabled` no archivados (`DB-05`), evitando repetir niveles recientes.
  - `purge_expired_aborted_matches(p_now TIMESTAMPTZ DEFAULT now()) RETURNS INTEGER`: elimina partidas `status = 'aborted'` con `retain_until <= p_now` (política 30 días, `DB-06`).
- **Matriz RLS resumida (todas las tablas con `ENABLE ROW LEVEL SECURITY` y `(SELECT auth.uid())`):**
  - `profiles`: `SELECT` público (`TO anon, authenticated`); `INSERT`/`UPDATE` solo propietario (`(SELECT auth.uid()) = id`); sin `DELETE` directo.
  - `friendships`: `SELECT`/`INSERT`/`UPDATE`/`DELETE` solo si `(SELECT auth.uid()) IN (requester_id, addressee_id)` con transiciones restringidas (solo `requester_id` crea solicitud `pending`; solo `addressee_id` acepta/rechaza).
  - `levels` / `level_versions`: `SELECT` para niveles públicos no archivados (`TO anon, authenticated`), propios del autor o compartidos con amigos aceptados (`visibility = 'friends'`); `INSERT`/`UPDATE` solo del autor (`levels` archivado mediante `archived_at`, sin `DELETE` directo si existen versiones publicadas).
  - `level_attempts`: `SELECT` restringido al propietario (`TO authenticated`, `(SELECT auth.uid()) = user_id`); **cero escritura directa del cliente** (solo `service_role` vía `apps/api`).
  - `solutions`: `SELECT` sobre niveles públicos no archivados, propios o de retos privados donde el usuario participa; **cero escritura directa del cliente** (solo `service_role` vía `apps/api` tras `verifyReplay`).
  - `daily_challenges`: `SELECT` público (`TO anon, authenticated`); escritura exclusiva `service_role`.
  - `private_challenges` / `private_challenge_participants`: `SELECT` restringido al creador y participantes; gestión de escritura vía `apps/api` o políticas estrictas de participante/creador.
  - `multiplayer_matches` / `multiplayer_match_participants`: `SELECT` para participantes de la partida; escritura exclusiva `service_role` (`apps/multiplayer`).
  - `mv_global_leaderboard`: `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT SELECT TO service_role;` (consultado por `apps/api` con paginación por cursor `API-02`).

---

## 5. Cuestiones Técnicas (`DB-01` a `DB-06`) — **Todas Resueltas**

- **[DB-01] (Resuelto — alineado con `AR-03` y `GR-12`)** Almacenamiento de `replay_payload` como **`BYTEA` comprimido con `gzip` o `zstd`** (`replay_compression` en `'gzip' | 'zstd'`, `replay_uncompressed_bytes <= 2 MB`, `replay_compressed_bytes <= 512 KB`) más columnas planas de auditoría (`undo_count`, `replay_format_version`, `engine_rules_version`, `final_state_hash`).
- **[DB-02] (Resuelto)** En `solutions` se conserva **únicamente la mejor marca verificada por `(user_id, level_version_id)`** (`UNIQUE (user_id, level_version_id)` con upsert atómico en servidor cuando mejora `(move_count, duration_ms)`), manteniendo el registro histórico de tentativas en `level_attempts`.
- **[DB-03] (Resuelto)** Borrado de niveles publicados con soluciones asociadas mediante **soft-delete / archivado (`archived_at TIMESTAMPTZ`)** y `ON DELETE RESTRICT` en `level_versions`/`solutions` (nunca `DELETE CASCADE`), preservando rankings y replays históricos.
- **[DB-04] (Resuelto)** Rankings globales servidos mediante **vista materializada `mv_global_leaderboard`** con `RANK()` por `(move_count ASC, duration_ms ASC)` (empates compartidos `GR-10`), `UNIQUE INDEX (solution_id)` para `REFRESH MATERIALIZED VIEW CONCURRENTLY` e índice de cursor `(level_version_id, move_count ASC, duration_ms ASC, solution_id ASC)`.
- **[DB-05] (Resuelto)** Rotación de `daily_challenges` con modelo **híbrido**: asignación curada manual (`curated`) + fallback automático desde el pool de niveles `verified` y `competitive_enabled` no archivados (`auto_pool`).
- **[DB-06] (Resuelto)** Retención de `multiplayer_matches` con `status = 'aborted'`: conservar metadatos resumidos con **política de purga a 30 días** (`retain_until` + índice parcial + función `purge_expired_aborted_matches()`).
