# Hoja de Ruta de Desarrollo — Parabox Challenge

> **Estado actual:** **MVP Completo — Fases 0 a 6 (`/release-check`) Completadas y Verificadas · Dictamen GO (`v1.0.0-mvp`)** ([docs/RELEASE_CHECK_v1.0.0-mvp.md](./RELEASE_CHECK_v1.0.0-mvp.md)): **`54` archivos / `337` pruebas Vitest** + **`26/26` integración real Docker PostgreSQL 16 (doble `seed.sql` + `rls_verification.sql` Tests 1–6)** + **`110/110` E2E Playwright** en `chromium`, `firefox`, `webkit`, `mobile-chrome` y `mobile-safari` + `0` vulnerabilidades altas en `pnpm audit --prod`. Listo para promover `develop` → `main` cuando el usuario lo autorice.

```mermaid
flowchart LR
    F0["Fase 0: Entorno Multiagente"] --> M1["Hito M1: Spec Motor Recursivo"]
    M1 --> F1["Fase 1: Monorepo y Contratos"]
    F1 --> F2["Fase 2: Motor y BD Base"]
    F2 --> F3["Fase 3: Cliente Web y Editor"]
    F3 --> F4["Fase 4: API Asincrona y Social"]
    F4 --> F45["Fase 4.5: Patrick's Parabox v2.0.0"]
    F45 --> F46["Fase 4.6: v3.0.0 RTT, Opcion B y Movil"]
    F46 --> F5["Fase 5: Multijugador Colyseus"]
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
| **Fase 4** | `apps/api`: perfiles, niveles, verificación autoritativa de soluciones, amigos, retos privados/diarios y rankings | `backend-developer`, `frontend-developer`, `qa-engineer` | **Completada y verificada** — `@parabox/api` (`18/18`), `@parabox/web` Hub (`25/25`), `tests/integration/api/` (`18/18` dual Memoria+PG16) y Playwright E2E **`55/55`** |
| **Fase 4.5** | Evolución **Patrick's Parabox `v2.0.0`**: aperturas perimetrales reales, Eat/Swallow, Transferencia directa Caja→Caja, `immovable`, `Player Goal` obligatorio, reflejo Droste, Web Audio, celebración, Generador Procedural BFS y Mapa de Campaña 5 mundos/15 niveles | `tech-lead`, `game-engine-developer`, `database-engineer`, `backend-developer`, `frontend-developer`, `qa-engineer` | **Completada y verificada (`ADR-0007`)** — **`44` archivos / `252` pruebas Vitest**, **`18/18` PG16 real** (`3` migraciones + `rls_verification.sql` Tests 1–6) y Playwright E2E **`70/70`** en 5 navegadores/dispositivos |
| **Fase 4.6** | Evolución **`v3.0.0` (Opción B Full Signature)**: Recursive RTT + Nested Viewports 1:1 + zoom logarítmico, Flip/Mirror, Swap Box, Special Tiles activas (`pressure_plate`/`gate`/`one_way`/`ice`), Infinity (`∞`) & Epsilon (`ε`), Campaña 15 niveles desafiantes BFS, Generador BFS anti-trivialidad e Interfaz Móvil `100dvh` | `tech-lead`, `game-engine-developer`, `database-engineer`, `backend-developer`, `frontend-developer`, `qa-engineer` | **Completada y verificada (`ADR-0008`)** — **`45` archivos / `275` pruebas Vitest**, **`18/18` PG16 real** (`rls_verification.sql` Tests 1–6) y Playwright E2E **`70/70`** en 5 navegadores/dispositivos |
| **Fase 5** | `apps/multiplayer` (Colyseus): salas en tiempo real, reconexión, persistencia, UI de sala y ergonomía local/LAN | `tech-lead`, `multiplayer-engineer`, `backend-developer`, `frontend-developer`, `qa-engineer` | **Completada y verificada (`ADR-0009`)** — `@parabox/multiplayer`, `@parabox/api` LAN/dev, `@parabox/web` `Live`, **`26/26` Docker PG16 real** y guía local/LAN en `README.md` |
| **Fase 5.5** | Optimización de tokens en agentes (`-61%`), Menú de Inicio intuitivo, Multijugador sin fricción (`ALLOW_QUICK_GUEST_AUTH` + `?join=`) y Focus Mode automático en celular/tablet vertical y horizontal | `tech-lead`, `backend-developer`, `multiplayer-engineer`, `frontend-developer`, `qa-engineer` | **Completada y verificada (`ADR-0010`)** — **`54` archivos / `337` Vitest**, **`110/110` Playwright E2E** (desktop + celular vertical/horizontal + tablet vertical/horizontal) |
| **Fase 6** | Auditoría integral (`/release-check`), regresión multiplataforma (Win/macOS/Linux + móviles/tablets) y preparación de release | `qa-engineer`, `tech-lead` | **Completada — Dictamen GO (`v1.0.0-mvp`)** ([RELEASE_CHECK_v1.0.0-mvp.md](./RELEASE_CHECK_v1.0.0-mvp.md)) — `clean→build→typecheck`, `337/337` Vitest, `26/26` PG16 real + RLS, `110/110` Playwright E2E y `0` vulns prod |
