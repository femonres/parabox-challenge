# Diseño de Base de Datos — Supabase / PostgreSQL (`supabase/`)

## 1. Principios de Modelado

- **Motor:** PostgreSQL administrado por Supabase (Auth integrado con `auth.users`).
- **Seguridad:** Row Level Security (RLS) obligatorio en todas las tablas de dominio.
- **Migraciones:** SQL estrictamente *forward-only* en `supabase/migrations/` con marcas de tiempo ordenadas y seeds deterministas locales.
- **Integridad competitiva:** Los registros verificados (`solutions`, `daily_challenges`, `multiplayer_matches`) solo pueden ser insertados o actualizados por el backend/servidor multijugador mediante rol de servicio tras validación autoritativa.

---

## 2. Modelo Entidad-Relación (Borrador)

```mermaid
erDiagram
    PROFILES ||--o{ FRIENDSHIPS : "solicita/acepta"
    PROFILES ||--o{ LEVELS : "crea"
    LEVELS ||--o{ LEVEL_VERSIONS : "tiene"
    LEVEL_VERSIONS ||--o{ LEVEL_ATTEMPTS : "inicia_en"
    PROFILES ||--o{ LEVEL_ATTEMPTS : "ejecuta"
    LEVEL_ATTEMPTS ||--o| SOLUTIONS : "verifica_en"
    LEVEL_VERSIONS ||--o{ SOLUTIONS : "resuelto_en"
    PROFILES ||--o{ SOLUTIONS : "envia"
    LEVEL_VERSIONS ||--o{ DAILY_CHALLENGES : "asigna"
    LEVEL_VERSIONS ||--o{ PRIVATE_CHALLENGES : "reta_en"
    PROFILES ||--o{ PRIVATE_CHALLENGES : "crea"
    PRIVATE_CHALLENGES ||--o{ PRIVATE_CHALLENGE_PARTICIPANTS : "incluye"
    LEVEL_VERSIONS ||--o{ MULTIPLAYER_MATCHES : "juega"
    MULTIPLAYER_MATCHES ||--o{ MULTIPLAYER_MATCH_PARTICIPANTS : "registra"
```

---

## 3. Tablas Principales

| Tabla | Propósito | Notas clave |
| :--- | :--- | :--- |
| `profiles` | Perfil público del jugador (`id` = `auth.users.id`, `username`, `avatar_url`, métricas) | `username` único normalizado |
| `friendships` | Relación entre usuarios (`requester_id`, `addressee_id`, `status`) | Constraint para evitar auto-amistad y duplicados simétricos |
| `levels` | Metadatos del nivel (`author_id`, `title`, `visibility`, `category`, `solvability_status`, `competitive_enabled`, `published_version_id`) | Visibilidad: `private`, `friends`, `public`; categoría y resolubilidad según `GR-09` (`official`, `community`, `competitive`; `unverified`, `author_tested`, `verified`) |
| `level_versions` | Snapshot inmutable del JSON del nivel, `schema_version` y `default_time_limit_ms` | Garantiza que los rankings apunten a una geometría exacta (`API-05`) y provee el tiempo límite dinámico por nivel (`MP-04`) |
| `level_attempts` | Registro de tentativa autoritativa (`user_id`, `level_version_id`, `mode`, `started_at`, `completed_at`, `status`) | Timestamps generados exclusivamente por servidor para calcular `duration_ms` (`GR-10`) y acotar el costo acumulado de la tentativa (`GR-08`) |
| `solutions` | Soluciones verificadas (`attempt_id`, `user_id`, `level_version_id`, `move_count`, `duration_ms`, `engine_rules_version`, `replay_format_version`, `final_state_hash`, `replay_payload BYTEA`, `replay_compression`, `replay_uncompressed_bytes`) | Validación de hash final y replay en servidor (`GR-12`); `replay_payload` almacenado como `BYTEA` comprimido `gzip`/`zstd` (`DB-01`); `duration_ms` derivado de `level_attempts` (`GR-10`) |
| `daily_challenges` | Reto diario (`challenge_date` único, `level_version_id`) | Solo niveles con resolución validada (`GR-09`) |
| `private_challenges` | Reto entre amigos (`creator_id`, `level_version_id`, `expires_at`, `invite_code`) | Acceso restringido a participantes |
| `private_challenge_participants` | Participación y mejor `solution_id` en un reto privado | FK a `solutions` |
| `multiplayer_matches` | Registro de partidas Colyseus (`room_id`, `level_version_id`, `mode`, `max_players`, `max_undo_count`, `time_limit_ms`, `allow_progress_tiebreak`, `status`, timestamps) | Escrito por `apps/multiplayer`; `mode` en `first_to_solve` \| `competitive_moves` (`GR-11`), `max_players <= 8` (`MP-01`), `max_undo_count` configurable (`GR-08`), `time_limit_ms` dinámico (`MP-04`) |
| `multiplayer_match_participants` | Resultado por jugador (`user_id`, `rank`, `move_count`, `duration_ms`, `progress_score`, `outcome`) | `outcome` en `win` \| `loss` \| `tie` \| `aborted`; soporta empate compartido y progreso en Modalidad B (`GR-11`) |

---

## 4. Estrategia de Índices y RLS

- **Índices de ranking:** `(level_version_id, move_count ASC, duration_ms ASC, id ASC)` en `solutions` (alineado con `GR-10` y paginación por cursor `API-02`: sin usar `created_at` como criterio de desempate; `id` solo estabiliza el cursor y las posiciones con empate compartido se proyectan con `RANK()`).
- **Índices de tentativas:** `(user_id, level_version_id, status)` en `level_attempts`.
- **Índices de retos diarios:** `UNIQUE (challenge_date)` en `daily_challenges`.
- **Matriz RLS resumida:**
  - `profiles`: lectura pública de campos públicos; actualización solo del propietario (`auth.uid() = id`).
  - `friendships`: lectura/escritura solo para `requester_id` o `addressee_id`.
  - `levels` / `level_versions`: lectura según `visibility` (o autoría); escritura solo del autor para borradores.
  - `level_attempts`: lectura restringida al propietario (`auth.uid() = user_id`); inserción y cierre exclusivos vía `apps/api` para proteger timestamps del servidor (`GR-10`).
  - `solutions`: lectura pública para niveles públicos (o entre participantes); inserción **bloqueada a clientes directos** (solo vía `apps/api` tras `verifyReplay` y validación de hash final, `GR-12`).
  - `multiplayer_matches*`: lectura para participantes / historial público según visibilidad; escritura exclusiva del servidor multijugador.

---

## 5. Cuestiones Técnicas (`DB-01` a `DB-06`)

- **[DB-01] (Resuelto — alineado con `AR-03` y `GR-12`)** Almacenamiento de `replay_payload` como **`BYTEA` comprimido con `gzip` o `zstd`** (columna `replay_compression` en `'gzip' | 'zstd'` + `replay_uncompressed_bytes`), con límite máximo de **`512 KB` comprimido** y **`2 MB` descomprimido** (protegiendo BD y memoria ante replays largos con `stepHashes` y checkpoints cada 25 movimientos).
- **[DB-02] (Parcialmente acotado por `GR-08`/`GR-10` — Pendiente)** Con la introducción de `level_attempts` para trazabilidad de tentativas y timestamps de servidor, queda pendiente definir si `solutions` conserva una sola mejor marca por `(user_id, level_version_id)` o el historial completo de soluciones verificadas.
- **[DB-03] (Pendiente)** Política de borrado de niveles publicados con soluciones asociadas (soft-delete vs. archivado).
- **[DB-04] (Parcialmente acotado por `GR-10` — Pendiente)** Estrategia de rankings globales (consulta indexada directa con `RANK()` vs. vista materializada) sobre el orden `(move_count ASC, duration_ms ASC)` con empate compartido.
- **[DB-05] (Parcialmente acotado por `GR-09` — Pendiente)** Política de generación/rotación de `daily_challenges` (curación manual vs. pool automático), restringida en ambos casos a niveles con resolución validada (`GR-09`).
- **[DB-06] (Pendiente)** Retención de registros de salas multijugador abortadas.
