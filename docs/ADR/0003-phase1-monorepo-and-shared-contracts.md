# ADR-0003: Scaffolding del Monorepo (`pnpm -r`), Aprobación `GE-01..GE-04` y Contratos Compartidos Zod v4 (`packages/shared`)

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Autor:** `tech-lead`
- **Ámbito:** Raíz del monorepo (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`) y `packages/shared/**`
- **Relacionado:** [ADR-0001](./0001-initial-architecture.md), [ADR-0002](./0002-game-rules-and-competitive-contracts.md)

---

## 1. Contexto

Con el cierre aprobado del Hito M1 (`M1-A`, `M1-B` y `M1-C`), la Fase 1 establece la base técnica del monorepo TypeScript y congela los contratos compartidos en `packages/shared` antes de habilitar trabajo paralelo en `packages/game-engine` y `supabase/` (Fase 2).

---

## 2. Decisiones Tomadas

1. **Orquestación nativa con `pnpm -r` (`AR-02`):**
   - El monorepo utiliza `pnpm-workspace.yaml` (`packages/*`, `apps/*`) y scripts raíz basados en `pnpm -r --if-present`, evitando la complejidad operativa de un orquestador externo como Turborepo.
   - Los scripts de limpieza utilizan utilidades portables de Node.js para mantener compatibilidad nativa en Windows, macOS y Linux.
2. **Base TypeScript estricta ESM (`tsconfig.base.json`) y Vitest (`vitest.config.ts`):**
   - Todo el workspace compila en ESM (`"type": "module"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"verbatimModuleSyntax": true`).
   - Vitest se configura desde la raíz para descubrir y ejecutar pruebas de `packages/*` y, en fases siguientes, `tests/unit/` y `tests/integration/`.
3. **Contratos compartidos en `packages/shared` (`@parabox/shared`) con Zod v4:**
   - `@parabox/shared` no depende de ningún otro paquete interno del workspace (solo `zod@^4.0.0`, compatible oficialmente con `@hono/zod-validator`).
   - Congela en esquemas Zod y tipos TypeScript inferidos: constantes de versión y límites (`DEFAULT_ENGINE_LIMITS`, `CHECKPOINT_INTERVAL = 25`, `REPLAY_STORAGE_LIMITS`, `API_RATE_LIMITS`), modelo de niveles y validación (`GR-01..GR-09`), acciones/eventos/proyección `MiniBoardView` (`GE-03`, `MP-02`), `ReplayPayload` + `VerifyReplayOptions` + 16 códigos de fallo (`GR-12`, `GE-01`), DTOs HTTP `/api/v1` con paginación por cursor y errores estándar (`API-01..API-05`), y mensajes/estado WebSocket de Colyseus (`MP-01..MP-04`).
4. **Aprobación formal de `GE-01..GE-04`:**
   - `GE-01`: SHA-256 síncrono en TS puro (FIPS 180-4) con `staticDigest` precomputado.
   - `GE-02`: pila enlazada persistente `O(1)` de `UndoDelta` (recomputando `stateHash` en `undo`/`reset`), *zero-copy* estático y ventana acotada en competitivo.
   - `GE-03`: unión discriminada `EngineEvent[]` y proyecciones `MiniBoardView` / `MiniBoardPatch`.
   - `GE-04`: `maxResolutionStepsPerMove = 1024` configurable.
5. **Empaquetado y almacenamiento comprimido de replays (`AR-03` / `DB-01`):**
   - Los replays se persisten en PostgreSQL como `BYTEA` comprimido con `gzip` o `zstd` (códec explícito `'gzip' | 'zstd'`), con límite máximo de `512 KB` comprimido y `2 MB` descomprimido (`maxInputs = 20_000` por defecto).
   - La validación Zod en `@parabox/shared` opera siempre sobre el `ReplayPayload` lógico descomprimido y expone `StoredReplayEnvelopeSchema` para validar los metadatos de compresión/tamaño en frontera.

---

## 3. Consecuencias

- **Positivas:** Contratos congelados y verificados con pruebas unitarias antes de paralelizar Fase 2 (`game-engine-developer` y `database-engineer` en worktrees aislados); cero dependencias circulares; compatibilidad directa con Hono, Colyseus, React y Vitest.
- **Implicaciones:** Cualquier cambio futuro en DTOs, eventos WS o esquemas Zod requiere aprobación previa del `tech-lead` conforme a `AGENTS.md`.
