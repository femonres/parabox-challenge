# ADR-0006: Arquitectura de la API HTTP Asíncrona (`apps/api`) y Verificación Autoritativa (Fase 4)

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Autor:** `tech-lead`
- **Ámbito:** `packages/shared/src/api.ts`, `apps/api/**`, `apps/web/**`, `tests/integration/api/**`, `.env.example`
- **Relacionado:** [ADR-0002](./0002-game-rules-and-competitive-contracts.md), [ADR-0003](./0003-phase1-monorepo-and-shared-contracts.md), [ADR-0004](./0004-database-schema-and-rls-decisions.md), [ADR-0005](./0005-phase3-level-editor-and-web-client.md)

---

## 1. Contexto

Al iniciar la **Fase 4**, debemos construir la API HTTP `/api/v1` en `apps/api` (Hono sobre Node.js 22), conectarla con el motor puro `@parabox/game-engine`, el validador `@parabox/level-editor` y el esquema PostgreSQL 16 de `supabase/`, exponer los flujos sociales/asíncronos en `apps/web` y verificar el sistema completo mediante pruebas de contrato, seguridad anti-cheat e integración real en `tests/integration/api/`.

---

## 2. Decisiones Tomadas

1. **Framework HTTP y Seguridad en Frontera (`API-01`, `API-03`, `API-05`):**
   - `apps/api` (`@parabox/api`) usa **Hono** (`hono` + `@hono/node-server`) con middlewares tipados (`requestId`, CORS restringido por lista blanca, verificación JWT con `jose` sobre `SUPABASE_JWT_SECRET` HS256 / JWKS opcional, límite de payload por ruta y *rate limiting* multicapa por `userId` e IP con `429` + `Retry-After` + `RateLimit-*`).
   - Todas las respuestas de error siguen estrictamente `ApiErrorResponseSchema` con `requestId` trazable.
2. **Transporte y Almacenamiento Comprimido de Replays (`AR-03` / `DB-01`):**
   - Aprovechando Node.js 22 (`node:zlib` con `gzip` y `zstd` nativos, cero binarios nativos externos), `apps/api` acepta `Content-Encoding: gzip` o `zstd` (y JSON plano) en envíos de soluciones/publicaciones, aplicando descompresión acotada contra *zip bombs* (`<= 512 KB` comprimido, `<= 2 MB` descomprimido) antes de parsear JSON o ejecutar Zod.
   - Al persistir en `public.solutions`, el replay canónico se almacena comprimido en `BYTEA` (`gzip` por defecto o `zstd` configurable) validando ambos límites.
3. **Verificación Autoritativa de Soluciones y Niveles (`GR-08`, `GR-09`, `GR-10`, `GR-12`):**
   - `POST /api/v1/levels/:id/attempts` registra `started_at` con reloj de servidor y fija `mode` + `max_undo_count`.
   - `POST /api/v1/levels/:id/solutions` **ignora** `moveCount`, `undoCount`, `durationMs` y `solved` reportados por cliente: calcula `durationMs` únicamente con marcas de tiempo del servidor (`completed_at - started_at`), re-ejecuta el replay con `verifyReplay(levelDef, replayPayload, { expectedModeConfig })`, marca la tentativa como `completed`, persiste vía `public.upsert_best_solution` (`DB-02`), refresca `mv_global_leaderboard` cuando corresponde (`DB-04`) y vincula automáticamente la solución en retos privados activos del usuario para esa `level_version_id`.
   - `POST /api/v1/levels/:id/publish` delega validación estructural y política de 3 categorías (`community`, `official`, `competitive`) a `validateForPublish` de `@parabox/level-editor` sin confiar en `solvabilityStatus` del cliente.
4. **Adaptador de Persistencia Dual (`ApiRepository`):**
   - **`PostgresApiRepository` (`pg` Pool):** ejecuta consultas parametrizadas y funciones `service_role` sobre el esquema real de `supabase/migrations/` (`upsert_best_solution`, `refresh_global_leaderboard`, `select_daily_challenge_from_pool`, `mv_global_leaderboard`).
   - **`InMemoryApiRepository`:** implementación determinista en memoria inicializada con los mismos fixtures canónicos de `supabase/seed.sql` (Alice, Bob, Carol, niveles, amistades, retos diario y privado) para desarrollo local rápido sin Docker y pruebas unitarias/E2E deterministas, garantizando paridad funcional con PostgreSQL.
5. **Integración Progresiva en `apps/web` (sin regresión offline):**
   - `apps/web` añade un cliente HTTP tipado (`paraboxApiClient.ts`) validado con Zod de `@parabox/shared` y una vista **Hub Asíncrono / Social** (`nav-hub`) conectable a `VITE_API_URL` (niveles publicados, reto diario, rankings `global`/`friends` con botón "Watch Replay", amigos, retos privados por código, envío de tentativas/soluciones autoritativas y publicación desde el editor), manteniendo el flujo local/offline intacto (`45/45` E2E previos sin regresión).

---

## 3. Consecuencias

- **Positivas:** Cero duplicación de reglas entre cliente, motor y API; paridad verificable contra PostgreSQL 16 real (Docker efímero) y en memoria; protección nativa contra *zip bombs*, manipulación de replays y *rate abuse*.
- **Secuencia de ejecución Fase 4:**
  - **Fase 4.0 (`tech-lead`):** congelar adiciones de contratos en `@parabox/shared`, actualizar `.env.example` y `ADR-0006`.
  - **Fase 4A (`backend-developer` en `.worktrees/api-server`):** implementar y probar `@parabox/api`, revisión `/code-review` e integración en `develop`.
  - **Fase 4B (`frontend-developer` en `.worktrees/web-api-integration`):** integrar cliente API + Hub Asíncrono/Social en `apps/web`, revisión `/code-review` e integración en `develop`.
  - **Fase 4C (`qa-engineer`):** suite de integración/contrato/anti-cheat en `tests/integration/api/` (verificada contra memoria **y** contra contenedor real Docker `postgres:16-alpine` con migraciones + seeds) y actualización E2E en `tests/e2e/`.
