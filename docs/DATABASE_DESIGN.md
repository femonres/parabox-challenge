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
| `levels` | Metadatos del nivel (`author_id`, `title`, `visibility`, `published_version_id`) | Visibilidad: `private`, `friends`, `public` |
| `level_versions` | Snapshot inmutable del JSON del nivel y `schema_version` | Garantiza que los rankings apunten a una geometría exacta |
| `solutions` | Soluciones verificadas (`user_id`, `level_version_id`, `move_count`, `duration_ms`, `replay_payload`) | Índice único o mejor marca según política de ranking |
| `daily_challenges` | Reto diario (`challenge_date` único, `level_version_id`) | Programación curada o automática |
| `private_challenges` | Reto entre amigos (`creator_id`, `level_version_id`, `expires_at`, `invite_code`) | Acceso restringido a participantes |
| `private_challenge_participants` | Participación y mejor `solution_id` en un reto privado | FK a `solutions` |
| `multiplayer_matches` | Registro de partidas Colyseus (`room_id`, `level_version_id`, `status`, timestamps) | Escrito por `apps/multiplayer` |
| `multiplayer_match_participants` | Resultado por jugador (`user_id`, `rank`, `move_count`, `duration_ms`, `outcome`) | Alimenta historial y estadísticas |

---

## 4. Estrategia de Índices y RLS

- **Índices de ranking:** `(level_version_id, move_count ASC, duration_ms ASC, created_at ASC)` en `solutions`.
- **Índices de retos diarios:** `UNIQUE (challenge_date)` en `daily_challenges`.
- **Matriz RLS resumida:**
  - `profiles`: lectura pública de campos públicos; actualización solo del propietario (`auth.uid() = id`).
  - `friendships`: lectura/escritura solo para `requester_id` o `addressee_id`.
  - `levels` / `level_versions`: lectura según `visibility` (o autoría); escritura solo del autor para borradores.
  - `solutions`: lectura pública para niveles públicos (o entre participantes); inserción **bloqueada a clientes directos** (solo vía `apps/api` tras `verifyReplay`).
  - `multiplayer_matches*`: lectura para participantes / historial público según visibilidad; escritura exclusiva del servidor multijugador.

---

## 5. Cuestiones Técnicas Pendientes (`DB-01` a `DB-06`)

- **[DB-01]** Límite de tamaño y formato de almacenamiento de `replay_payload` (JSONB directo vs. `BYTEA` comprimido).
- **[DB-02]** ¿Se conserva una sola mejor solución por `(user_id, level_version_id)` o historial completo de intentos?
- **[DB-03]** Política de borrado de niveles publicados con soluciones asociadas (soft-delete vs. archivado).
- **[DB-04]** Estrategia de rankings globales (consulta indexada directa vs. vista materializada).
- **[DB-05]** Política de generación/rotación de `daily_challenges` (curación manual vs. pool automático).
- **[DB-06]** Retención de registros de salas multijugador abortadas.
