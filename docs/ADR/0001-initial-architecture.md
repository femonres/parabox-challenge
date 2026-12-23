# ADR-0001: Arquitectura Inicial y Entorno Multiagente de Parabox Challenge

- **Estado:** Aceptado (Línea base Fase 0)
- **Fecha:** 2026-12-22
- **Autor:** `tech-lead`
- **Ámbito**: Monorepo completo (`packages/*`, `apps/*`, `supabase/`, `tests/`)

---

## 1. Contexto

Parabox Challenge requiere soportar puzzles espaciales recursivos en navegadores multiplataforma (Windows, macOS, Linux) con dos modos competitivos: asíncrono (optimización de movimientos + replay verificable) y tiempo real (salas simultáneas), además de editor de niveles, perfiles, amigos, retos privados/diarios y rankings.

Adicionalmente, el desarrollo se ejecutará mediante coordinación multiagente en Antigravity, por lo que la arquitectura debe permitir paralelismo seguro sin conflictos de escritura ni divergencia entre cliente y servidor.

---

## 2. Decisiones Tomadas

1. **Monorepo `pnpm` en TypeScript estricto** con contratos compartidos en `packages/shared` validados con **Zod**.
2. **Motor de juego puro e isomórfico (`packages/game-engine`)** sin dependencias de DOM, Phaser ni IO de Node.js, compartido por `apps/web`, `apps/api` y `apps/multiplayer`.
3. **Separación React + Vite vs. Phaser 3 en `apps/web`:** React gestiona UI de producto y navegación; Phaser 3 actúa únicamente como adaptador de renderizado y entrada del tablero.
4. **Simulación y verificación autoritativa en servidor:** `apps/api` re-ejecuta replays con `packages/game-engine`; `apps/multiplayer` ejecuta instancias aisladas de `packages/game-engine` dentro de salas **Colyseus**.
5. **Persistencia y Auth con Supabase / PostgreSQL:** Row Level Security (RLS) obligatorio en todas las tablas y migraciones SQL *forward-only* en `supabase/migrations/`.
6. **Estrategia de calidad:** **Vitest** para lógica, determinismo y contratos; **Playwright** para pruebas E2E multi-navegador.
7. **Gobernanza multiagente en Antigravity:**
   - 7 agentes con límites estrictos de propiedad de archivos (`.agents/rules/agent-file-ownership.md`), `commandExecutionPolicy: sandbox` y hook `PreToolUse` (`.agents/hooks/guard-workspace.mjs`).
   - 10 Skills nativas en `.agents/skills/` (5 operacionales con slash commands y 5 especializadas), manteniendo `.agents/workflows/` reservada exclusivamente para workflows nativos complementarios sin duplicación.
   - Integración paralela mediante `git worktree` aislados revisados por el `tech-lead`.
   - Inclusión de `packages/level-editor` en el monorepo para aislar validación/serialización del editor respecto a la UI de `apps/web`.

---

## 3. Alternativas Consideradas

- **Acoplar la lógica del juego dentro de escenas Phaser 3:** Descartado porque impediría verificar replays en Node.js (`apps/api`) y ejecutar simulación autoritativa en Colyseus sin duplicar reglas.
- **Confiar en validaciones del cliente para modo asíncrono:** Descartado por vulnerabilidad trivial a manipulación de conteo de movimientos.
- **Permitir edición concurrente de múltiples agentes sobre un mismo directorio:** Descartado por riesgo de conflictos y regresiones; se impone propiedad disjunta + worktrees.

---

## 4. Consecuencias

- **Positivas:** Determinismo único cliente/servidor, límites claros para desarrollo paralelo, alta testabilidad unitaria del motor sin navegador.
- **Negativas / Mitigaciones:** Requiere disciplina *contract-first* en `packages/shared` antes de paralelizar; se mitiga exigiendo aprobación del `tech-lead` para cambios de contrato.

---

## 5. Decisiones Diferidas

- ~~Reglas exactas de mecánicas recursivas y puntuación competitiva (`GR-01..GR-12` en [GAME_RULES.md](../GAME_RULES.md)).~~ -> **Resuelto** en [GAME_RULES.md](../GAME_RULES.md) y registrado en [ADR-0002](./0002-game-rules-and-competitive-contracts.md).
- ~~Framework HTTP específico de `apps/api` (`API-01` / `AR-01`).~~ -> **Resuelto (`Hono`)** en [API_CONTRACTS.md](../API_CONTRACTS.md) y [ADR-0002](./0002-game-rules-and-competitive-contracts.md).
- Infraestructura de despliegue y hosting en la nube (fuera de Fase 0).
