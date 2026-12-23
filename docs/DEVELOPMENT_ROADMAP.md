# Hoja de Ruta de Desarrollo — Parabox Challenge

> **Estado actual:** Fase 0 completada y auditada. **Hito M1 — Research & Specification of Recursive Puzzle Engine** ([M1-recursive-engine-research.md](./milestones/M1-recursive-engine-research.md)) tiene completadas las subtareas **`M1-A`** (`GR-01..GR-12`, 5 fronteras y decisiones derivadas) y **`M1-B`** (especificación formal completa en [GAME_ENGINE_DESIGN.md](./GAME_ENGINE_DESIGN.md), incluyendo `EC-01..EC-36` y propuestas `GE-01..GE-04`). La subtarea **`M1-C`** (`qa-engineer`) está lista para ejecutarse al recibir autorización explícita; la implementación de código en Fase 1 **no comenzará** hasta completar M1 y recibir autorización.

```mermaid
flowchart LR
    F0["Fase 0: Entorno Multiagente"] --> M1["Hito M1: Spec Motor Recursivo"]
    M1 --> F1["Fase 1: Monorepo y Contratos"]
    F1 --> F2["Fase 2: Motor y BD Base"]
    F2 --> F3["Fase 3: Cliente Web y Editor"]
    F3 --> F4["Fase 4: API Asincrona y Social"]
    F4 --> F5["Fase 5: Multijugador Colyseus"]
    F5 --> F6["Fase 6: QA E2E y Pulido"]
```

---

## Fases Planificadas

| Fase | Objetivo | Responsables principales | Dependencias / Criterio de salida |
| :--- | :--- | :--- | :--- |
| **Fase 0** | Inicialización y hardening de workspace, docs, agentes, 7 reglas, 10 skills y guardrails | `tech-lead` | **Completada** (verificada con `agy agents` y auditoría integral) |
| **Hito M1** | *Research & Specification of Recursive Puzzle Engine* (reglas, casos límite, estructuras, transiciones y estrategia de pruebas, sin código) | `tech-lead`, `game-engine-developer`, `qa-engineer` | **En progreso (`M1-A` y `M1-B` completados)** — `M1-C` (`qa-engineer`) desbloqueado y listo (pendiente de autorización) |
| **Fase 1** | Scaffolding del monorepo `pnpm`, `tsconfig.base.json`, `vitest` y `packages/shared` (Zod) | `tech-lead` | Hito M1 completado (`API-01` cerrado: **Hono**); falta `AR-02` y `AR-03`/`DB-01`; build y typecheck verde |
| **Fase 2** | Motor determinista `packages/game-engine` + esquema local `supabase/` (migraciones + RLS) | `game-engine-developer`, `database-engineer` (worktrees paralelos) | Golden tests deterministas y tests locales de RLS pasando al 100% |
| **Fase 3** | Frontend React + Vite + adaptador Phaser 3, juego local, editor de niveles y reproductor de replays | `frontend-developer`, `qa-engineer` | Niveles jugables y replay visual verificado en Chromium/Firefox/WebKit |
| **Fase 4** | `apps/api`: perfiles, niveles, verificación autoritativa de soluciones, amigos, retos privados/diarios y rankings | `backend-developer`, `frontend-developer`, `qa-engineer` | Integración E2E de flujo asíncrono y verificación anti-cheat |
| **Fase 5** | `apps/multiplayer` (Colyseus): salas en tiempo real, reconexión, persistencia y UI de sala | `multiplayer-engineer`, `frontend-developer`, `qa-engineer` | Pruebas multi-cliente deterministas y E2E de partida simultánea |
| **Fase 6** | Auditoría integral (`/release-check`), regresión multiplataforma (Win/macOS/Linux) y preparación de release | `qa-engineer`, `tech-lead` | Cero fallos críticos y checklist de release aprobado |
