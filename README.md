# Parabox Challenge

**Parabox Challenge** es un juego web de puzzles inspirado en las mecánicas generales de los juegos de cajas recursivas, con interfaz responsive para navegadores modernos en **Windows, macOS y Linux**, y dos modos competitivos:

- **Asíncrono:** competición por resolver puzzles con el menor número de movimientos y reproducción verificable de soluciones.
- **Tiempo real:** varios jugadores resuelven simultáneamente el mismo puzzle en salas multijugador autoritativas.

### Ecosistema del Producto
  - Motor determinista de puzzles recursivos.
  - Editor visual de niveles con validación de solubilidad.
  - Usuarios, perfiles y sistema de amigos.
  - Retos privados entre amigos y retos diarios globales.
  - Rankings verificados y reproductor interactivo de soluciones (*Replay Viewer*).
  - Salas multijugador públicas y privadas.

## Estado actual del proyecto

> **Fase 0 — Inicialización del entorno multiagente (Completada).**
> Este repositorio contiene exclusivamente la arquitectura documental, reglas de ingeniería, agentes especializados, skills, workflows y guardrails técnicos. **No se ha iniciado todavía la programación del juego ni la instalación de dependencias.**

Consulta [PROJECT_STATUS.md](./PROJECT_STATUS.md) para ver el estado por módulo y las decisiones pendientes antes de iniciar la Fase 1.

## Stack tecnológico planificado

| Capa | Tecnología |
| :--- | :--- |
| Lenguaje y contratos | TypeScript, Zod |
| Frontend y renderizado | React, Vite, Phaser 3 |
| Backend HTTP | Node.js |
| Multijugador tiempo real | Colyseus (`@colyseus/schema`) |
| Base de datos y Auth | Supabase, PostgreSQL (RLS) |
| Monorepo y tooling | pnpm |
| Pruebas y QA | Vitest, Playwright (Chromium, Firefox, WebKit) |

## Estructura del workspace

### Estructura actual (Fase 0)

- [AGENTS.md](./AGENTS.md) — Constitución de coordinación, propiedad de archivos y protocolo de colaboración.
- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — Estado de madurez, hitos preparados y bloqueos/decisiones abiertas.
- [.env.example](./.env.example) — Plantilla de variables de entorno locales (sin secretos reales).
- `docs/` — Visión de producto, arquitectura, reglas del juego, diseños técnicos, contratos API, hoja de ruta, hitos (`docs/milestones/`) y ADRs.
- `.agents/` — Agentes (`.agents/agents/`), 7 reglas (`.agents/rules/`, incluyendo `agent-file-ownership.md`), 10 skills (`.agents/skills/`) y guardrails `PreToolUse` (`.agents/hooks.json`, `.agents/hooks/`).

### Estructura planificada del monorepo (a crear desde Fase 1)

```text
parabox-challenge/
├── apps/
│   ├── web/            # React + Vite + Phaser 3 (frontend-developer)
│   ├── api/            # Node.js HTTP API + verificación de replays (backend-developer)
│   └── multiplayer/    # Colyseus real-time server (multiplayer-engineer)
├── packages/
│   ├── shared/         # Contratos Zod, tipos y constantes (tech-lead)
│   ├── game-engine/    # Motor determinista puro (game-engine-developer)
│   └── level-editor/   # Esquemas y lógica compartida del editor (gobernado por tech-lead)
├── supabase/           # Migraciones SQL, RLS y seeds locales (database-engineer)
├── tests/              # Suites unit/, integration/ y e2e/ Playwright (qa-engineer)
├── docs/               # Visión, arquitectura, reglas, diseños, contratos y ADRs
├── AGENTS.md           # Gobernanza multiagente y matriz de propiedad de archivos
├── PROJECT_STATUS.md   # Estado vivo del proyecto, fases y cuestiones abiertas
└── README.md           # Entrada general al repositorio
```

## Índice de Documentación

- **Gobernanza y Estado**:
  - [`AGENTS.md`](./AGENTS.md) — Catálogo de agentes, fronteras de propiedad de archivos y protocolo de coordinación.
  - [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) — Estado actual, bloqueos/cuestiones pendientes e hitos.
- **Producto y Arquitectura (`docs/`)**:
  - [`docs/PRODUCT_VISION.md`](./docs/PRODUCT_VISION.md) — Visión del producto, modos de juego, pilares de UX y alcance.
  - [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Arquitectura monorepo, grafo de dependencias y flujos de datos.
  - [`docs/GAME_RULES.md`](./docs/GAME_RULES.md) — Mecánicas base verificadas vs. decisiones de reglas pendientes.
  - [`docs/GAME_ENGINE_DESIGN.md`](./docs/GAME_ENGINE_DESIGN.md) — Diseño interno del motor determinista, estado, eventos y anti-ciclos.
  - [`docs/MULTIPLAYER_DESIGN.md`](./docs/MULTIPLAYER_DESIGN.md) — Diseño de salas Colyseus, autoridad, reconexión y anti-cheat.
  - [`docs/DATABASE_DESIGN.md`](./docs/DATABASE_DESIGN.md) — Modelo relacional PostgreSQL, políticas RLS e índices de rankings.
  - [`docs/API_CONTRACTS.md`](./docs/API_CONTRACTS.md) — Contratos Zod entre módulos, eventos del motor, REST/RPC y WebSockets.
  - [`docs/DEVELOPMENT_ROADMAP.md`](./docs/DEVELOPMENT_ROADMAP.md) — Hoja de ruta por fases con entregables y criterios de salida.
  - [`docs/milestones/M1-recursive-engine-research.md`](./docs/milestones/M1-recursive-engine-research.md) — Hito M1 preparado (Research & Specification of Recursive Puzzle Engine).
  - [`docs/ADR/0001-initial-architecture.md`](./docs/ADR/0001-initial-architecture.md) — ADR fundacional de arquitectura y stack.

## Entorno multiagente en Antigravity

- **Coordinador (Antigravity Orchestrator):**
  - Planner: Gemini 4 Neon (`High`).
  - Executor: Gemini 4 Hydrogen / Helium (`Medium`).
- **Agentes configurados (7):** `tech-lead` (`inherit`), `game-engine-developer` (`pro`), `frontend-developer` (`inherit`), `backend-developer` (`pro`), `multiplayer-engineer` (`pro`), `database-engineer` (`inherit`), `qa-engineer` (`flash`).
- **Reglas activas (7):** `general-engineering`, `architecture`, `typescript-conventions`, `testing-requirements`, `git-workflow`, `security-requirements`, `agent-file-ownership`.
- **Specialized Skills (5):** `game-engine-development`, `recursive-puzzles`, `multiplayer-development`, `database-management`, `quality-assurance`.
- **Operational Skills invocables como slash commands (5):** `/bootstrap-project`, `/feature-development`, `/parallel-development`, `/code-review`, `/release-check`.

## Cómo comenzar el siguiente hito (M1)

1. Revisar el hito preparado en [`docs/milestones/M1-recursive-engine-research.md`](./docs/milestones/M1-recursive-engine-research.md).
2. Revisar y resolver las preguntas abiertas de reglas del juego en [docs/GAME_RULES.md](./docs/GAME_RULES.md).
3. Autorizar explícitamente al `tech-lead` para ejecutar **M1 (Research & Specification of Recursive Puzzle Engine)** antes de iniciar cualquier implementación de código en Fase 1.
