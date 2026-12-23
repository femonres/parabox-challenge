# ADR-0004: Decisiones de Persistencia, Vista Materializada de Rankings y Seguridad RLS (`supabase/`)

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Autor:** `tech-lead`
- **Ámbito:** `supabase/**`, `docs/DATABASE_DESIGN.md`, consumidores `apps/api` y `apps/multiplayer`
- **Relacionado:** [ADR-0001](./0001-initial-architecture.md), [ADR-0002](./0002-game-rules-and-competitive-contracts.md), [ADR-0003](./0003-phase1-monorepo-and-shared-contracts.md)

---

## 1. Contexto

Tras completar y verificar el motor determinista (`@parabox/game-engine` + 137 pruebas Vitest), el cierre de las decisiones `DB-01` a `DB-06` y los hallazgos derivados de la implementación del motor (`level_attempts.max_undo_count`, columnas planas de auditoría en `solutions`, `level_versions.validation_warnings`) permiten congelar el diseño relacional PostgreSQL/Supabase antes de escribir las migraciones *forward-only* de Fase 2.

---

## 2. Decisiones Tomadas

1. **Mejor marca única por `(user_id, level_version_id)` en `solutions` (`DB-02`):**
   - `solutions` aplica `UNIQUE (user_id, level_version_id)`. Cuando un jugador mejora su marca `(move_count ASC, duration_ms ASC)`, `apps/api` actualiza atómicamente la fila existente (preservando `solutions.id` para estabilidad de FKs como `private_challenge_participants.solution_id`).
   - La trazabilidad completa de intentos y timestamps autoritativos vive en `level_attempts` (incluyendo `max_undo_count` para alimentar `VerifyReplayOptions.expectedModeConfig` y prevenir `MODE_CONFIG_MISMATCH`).
2. **Almacenamiento comprimido `BYTEA` con columnas planas de auditoría (`DB-01` / `AR-03`):**
   - `solutions.replay_payload` se guarda como `BYTEA` comprimido con `gzip` o `zstd` (`CHECK` `replay_compressed_bytes <= 524288` y `replay_uncompressed_bytes <= 2097152`), acompañado de `undo_count`, `replay_format_version`, `engine_rules_version` y `final_state_hash` para auditoría sin descompresión.
3. **Archivado / soft-delete en lugar de borrado en cascada (`DB-03`):**
   - `levels` incluye `archived_at TIMESTAMPTZ NULL`, y las referencias desde `level_versions` y `solutions` usan `ON DELETE RESTRICT` para impedir pérdida de rankings o replays históricos.
4. **Vista materializada indexada para rankings globales (`DB-04`):**
   - `mv_global_leaderboard` proyecta `RANK() OVER (PARTITION BY level_version_id ORDER BY move_count ASC, duration_ms ASC)` (empates compartidos `GR-10`, nunca `created_at`), filtrada a niveles públicos, competitivos y no archivados.
   - Define `UNIQUE INDEX (solution_id)` para soportar `REFRESH MATERIALIZED VIEW CONCURRENTLY` sin bloquear lecturas e índice compuesto `(level_version_id, move_count ASC, duration_ms ASC, solution_id ASC)` para paginación por cursor (`API-02`).
   - Por seguridad Supabase (`0016_materialized_view_in_api`), se revoca acceso directo de `PUBLIC`, `anon` y `authenticated`, exponiéndose exclusivamente vía `apps/api` (`service_role`).
5. **Retos diarios híbridos verificados (`DB-05`):**
   - `daily_challenges` soporta asignación curada manual (`curated`) y fallback determinista automático (`auto_pool`) restringido mediante trigger/función a niveles no archivados con `solvability_status = 'verified'` y `competitive_enabled = true` (`GR-09`).
6. **Purga a 30 días de salas multijugador abortadas (`DB-06`):**
   - `multiplayer_matches` registra `retain_until` a 30 días cuando `status = 'aborted'`, indexado parcialmente (`WHERE status = 'aborted'`) y depurable mediante la función de servicio `purge_expired_aborted_matches()`.
7. **Endurecimiento RLS:**
   - Todas las tablas habilitan RLS con `(SELECT auth.uid())` (optimización `initPlan`) y roles explícitos `TO authenticated` / `TO anon`. Las tablas autoritativas (`level_attempts`, `solutions`, `daily_challenges`, `multiplayer_matches*`) prohíben cualquier escritura directa desde clientes.

---

## 3. Consecuencias

- **Positivas:** Lecturas de ranking global en `O(log N)` sin re-calcular `RANK()` en caliente; cero riesgo de borrado accidental de historial competitivo; cumplimiento estricto de advisors de seguridad Supabase; `100%` alineado con `verifyReplay` y `API-02`.
- **Implicaciones operativas:** `apps/api` deberá disparar `refresh_global_leaderboard()` de forma controlada (p. ej. tras mejorar top/periódicamente) y programar la ejecución periódica de `purge_expired_aborted_matches()` (vía `pg_cron` o job de backend).
