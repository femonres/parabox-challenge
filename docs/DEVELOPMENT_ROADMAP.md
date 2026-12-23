# Hoja de Ruta de Desarrollo — Parabox Challenge

> **Estado actual:** Fase 0, Hito M1, Fase 1 y **Fase 2 (`@parabox/game-engine` + suite QA `tests/unit/game-engine/` + capa PostgreSQL/Supabase `supabase/`) completadas y verificadas** (**20 archivos / 137 pruebas Vitest en verde** + **migraciones *forward-only*, doble seed idempotente y suite RLS/`DB-01..DB-06` verificadas en PostgreSQL 16 local**). La siguiente etapa preparada es la **Fase 3** (`apps/web` + `packages/level-editor`), pendiente de cerrar **`AR-05`** y recibir autorización explícita.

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
| **Fase 3** | Frontend React + Vite + adaptador Phaser 3, juego local, editor de niveles y reproductor de replays | `frontend-developer`, `qa-engineer` (+ propietario `packages/level-editor` vía `AR-05`) | **Preparada (pendiente de `AR-05` y autorización)** — niveles jugables y replay visual verificado en Chromium/Firefox/WebKit |
| **Fase 4** | `apps/api`: perfiles, niveles, verificación autoritativa de soluciones, amigos, retos privados/diarios y rankings | `backend-developer`, `frontend-developer`, `qa-engineer` | Integración E2E de flujo asíncrono y verificación anti-cheat |
| **Fase 5** | `apps/multiplayer` (Colyseus): salas en tiempo real, reconexión, persistencia y UI de sala | `multiplayer-engineer`, `frontend-developer`, `qa-engineer` | Pruebas multi-cliente deterministas y E2E de partida simultánea |
| **Fase 6** | Auditoría integral (`/release-check`), regresión multiplataforma (Win/macOS/Linux) y preparación de release | `qa-engineer`, `tech-lead` | Cero fallos críticos y checklist de release aprobado |
