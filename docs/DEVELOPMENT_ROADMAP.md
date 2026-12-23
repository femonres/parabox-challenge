# Hoja de Ruta de Desarrollo — Parabox Challenge

> **Estado actual:** Fase 0, Hito M1, Fase 1, Fase 2 y **Fase 3 (`@parabox/level-editor` + `@parabox/web` React 19 / Vite 7 / Phaser 3.90.0 + suite E2E Playwright multi-navegador) completadas y verificadas** (**29 archivos / 174 pruebas Vitest en verde** + **`45/45` pruebas E2E Playwright** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari` + **PostgreSQL 16 local / RLS verificados**). La siguiente etapa preparada sin bloqueos abiertos es la **Fase 4** (`apps/api`: Hono + verificación autoritativa + flujo social/asíncrono).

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
| **Hito M1** | *Research & Specification of Recursive Puzzle Engine* (reglas, casos límite, estructuras, transiciones y estrategia de pruebas, sin código) | `tech-lead`, `game-engine-developer`, `qa-engineer` | **Completado y aprobado** (`M1-A`, `M1-B` y `M1-C` cerradas) |
| **Fase 1** | Scaffolding del monorepo `pnpm`, `tsconfig.base.json`, `vitest` y `packages/shared` (Zod) | `tech-lead` | **Completada** — `pnpm -r`, `tsconfig.base.json`, `vitest.config.ts` y `@parabox/shared` (Zod v4, 21 pruebas en verde) |
| **Fase 2** | Motor determinista `packages/game-engine` + esquema local `supabase/` (migraciones + RLS) | `game-engine-developer`, `qa-engineer`, `database-engineer` | **Completada y verificada** — `packages/game-engine` + 10 *Golden Fixtures* (`137/137` Vitest) y `supabase/` (`11` tablas RLS, `mv_global_leaderboard`, `DB-01..DB-06` verificados en PostgreSQL 16 local) |
| **Fase 3** | Frontend React + Vite + adaptador Phaser 3, juego local, editor de niveles y reproductor de replays | `game-engine-developer` (`AR-05`), `frontend-developer`, `qa-engineer` | **Completada y verificada** — `@parabox/level-editor` (`22/22`), `@parabox/web` (`15/15`, `vite build`) y Playwright E2E **`45/45`** en Chromium, Firefox, WebKit, Mobile Chrome y Mobile Safari |
| **Fase 4** | `apps/api`: perfiles, niveles, verificación autoritativa de soluciones, amigos, retos privados/diarios y rankings | `backend-developer`, `frontend-developer`, `qa-engineer` | **Preparada (sin bloqueos abiertos)** — Integración E2E de flujo asíncrono y verificación anti-cheat |
| **Fase 5** | `apps/multiplayer` (Colyseus): salas en tiempo real, reconexión, persistencia y UI de sala | `multiplayer-engineer`, `frontend-developer`, `qa-engineer` | Pruebas multi-cliente deterministas y E2E de partida simultánea |
| **Fase 6** | Auditoría integral (`/release-check`), regresión multiplataforma (Win/macOS/Linux) y preparación de release | `qa-engineer`, `tech-lead` | Cero fallos críticos y checklist de release aprobado |
