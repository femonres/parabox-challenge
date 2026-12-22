# Hoja de Ruta de Desarrollo — Parabox Challenge

> **Estado actual:** Fase 0 completada. La Fase 1 **no comenzará** hasta recibir autorización explícita del usuario y resolver las decisiones bloqueantes de [GAME_RULES.md](./docs/GAME_RULES.md).

```mermaid
flowchart LR
    F0["Fase 0: Entorno Multiagente"] --> F1["Fase 1: Monorepo y Contratos"]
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
| **Fase 0** | Inicialización de workspace, docs, agentes, reglas, skills, workflows y guardrails | `tech-lead` | **Completada** (verificada con `agy agents` y commit base en `develop`) |
| **Fase 1** | Scaffolding del monorepo `pnpm`, `tsconfig.base.json`, `vitest` y `packages/shared` (Zod) | `tech-lead` | Reglas `GR-01..GR-12` y `API-01` cerradas; build y typecheck verde |
| **Fase 2** | Motor determinista `packages/game-engine` + esquema local `supabase/` (migraciones + RLS) | `game-engine-developer`, `database-engineer` (worktrees paralelos) | Golden tests deterministas y tests locales de RLS pasando al 100% |
| **Fase 3** | Frontend React + Vite + adaptador Phaser 3, juego local, editor de niveles y reproductor de replays | `frontend-developer`, `qa-engineer` | Niveles jugables y replay visual verificado en Chromium/Firefox/WebKit |
| **Fase 4** | `apps/api`: perfiles, niveles, verificación autoritativa de soluciones, amigos, retos privados/diarios y rankings | `backend-developer`, `frontend-developer`, `qa-engineer` | Integración E2E de flujo asíncrono y verificación anti-cheat |
| **Fase 5** | `apps/multiplayer` (Colyseus): salas en tiempo real, reconexión, persistencia y UI de sala | `multiplayer-engineer`, `frontend-developer`, `qa-engineer` | Pruebas multi-cliente deterministas y E2E de partida simultánea |
| **Fase 6** | Auditoría integral (`/release-check`), regresión multiplataforma (Win/macOS/Linux) y preparación de release | `qa-engineer`, `tech-lead` | Cero fallos críticos y checklist de release aprobado |
