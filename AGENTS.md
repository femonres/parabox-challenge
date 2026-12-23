# AGENTS.md — Constitución Multiagente de Parabox Challenge

Este documento define el protocolo obligatorio de coordinación, propiedad de archivos, política de modelos y calidad para todos los agentes que operan en **Parabox Challenge**.

Parabox Challenge es un juego web de puzzles inspirado en mecánicas generales de cajas recursivas, con interfaz responsive multiplataforma en navegadores modernos (Windows, macOS, Linux) y dos modos competitivos: **asíncrono** (menor número de movimientos) y **tiempo real** (resolución simultánea).

---

## 1. Política de Modelos y Coordinación (Antigravity Orchestrator)

El workspace utiliza **Antigravity Orchestrator** como mecanismo principal de coordinación:

- **Planner:** Gemini 4 Neon (o la variante `Gemini Neon` disponible en el selector), nivel de razonamiento **High**.
- **Executor:** Gemini 4 Hydrogen (o `Gemini Helium` si es el modelo disponible en el selector), nivel de razonamiento **Medium**.
- **Principio clave:** No todos los agentes ejecutan el mismo modelo. Cada subagente utiliza las categorías nativas soportadas por Antigravity (`inherit`, `pro`, `flash`) en su frontmatter YAML. Nunca se deben asignar identificadores no soportados por la configuración nativa de subagentes.

---

## 2. Plantilla de Agentes (`.agents/agents/`)

| Agente | Archivo | `model` | `mainAgent` | `subagent` | Responsabilidad principal |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `tech-lead` | `.agents/agents/tech-lead.md` | `inherit` | `true` | `true` | Coordinador principal, arquitectura, contratos, ADRs, revisión e integración |
| `game-engine-developer` | `.agents/agents/game-engine-developer.md` | `pro` | `false` | `true` | Motor determinista puro de puzzles recursivos, verificador de replays y `packages/level-editor` (`AR-05`) |
| `frontend-developer` | `.agents/agents/frontend-developer.md` | `inherit` | `false` | `true` | Interfaz React + Vite y adaptador de renderizado/animación Phaser 3 |
| `backend-developer` | `.agents/agents/backend-developer.md` | `pro` | `false` | `true` | API HTTP Node.js, retos asíncronos/diarios, rankings, amigos y verificación |
| `multiplayer-engineer` | `.agents/agents/multiplayer-engineer.md` | `pro` | `false` | `true` | Salas autoritativas en tiempo real con Colyseus y `@colyseus/schema` |
| `database-engineer` | `.agents/agents/database-engineer.md` | `inherit` | `false` | `true` | Esquema PostgreSQL/Supabase, migraciones forward-only, RLS e índices |
| `qa-engineer` | `.agents/agents/qa-engineer.md` | `flash` | `false` | `true` | Pruebas Vitest (contrato/regresión) y Playwright E2E multiplataforma |

---

## 3. Matriz Estricta de Propiedad de Archivos

Ningún agente puede modificar archivos fuera de su ámbito autorizado sin delegación explícita del `tech-lead`.

| Agente | Directorios / Archivos autorizados (escritura) | Prohibido (solo lectura o propuesta al Tech Lead) |
| :--- | :--- | :--- |
| `tech-lead` | `AGENTS.md`, `README.md`, `PROJECT_STATUS.md`, `.env.example`, `docs/**`, `.agents/**`, configuración raíz (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`), `packages/shared/**` | Implementación interna de `apps/**`, `packages/game-engine/**`, `packages/level-editor/**`, `supabase/**`, `tests/**` (salvo revisión/integración) |
| `game-engine-developer` | `packages/game-engine/**`, `packages/level-editor/**` (`AR-05`) (y borradores en `docs/GAME_ENGINE_DESIGN.md` solo si se delega) | `apps/**`, `supabase/**`, `packages/shared/**`, `tests/**` |
| `frontend-developer` | `apps/web/**` | `packages/**`, `apps/api/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `backend-developer` | `apps/api/**` | `packages/**`, `apps/web/**`, `apps/multiplayer/**`, `supabase/**`, `tests/**` |
| `multiplayer-engineer` | `apps/multiplayer/**` | `packages/**`, `apps/web/**`, `apps/api/**`, `supabase/**`, `tests/**` |
| `database-engineer` | `supabase/**` | `packages/**`, `apps/**`, `tests/**`, mutaciones remotas sin autorización |
| `qa-engineer` | `tests/**` (`tests/unit/**`, `tests/integration/**`, `tests/e2e/**`) | Código de producción en `packages/**`, `apps/**`, `supabase/**` |

Ver también [.agents/rules/agent-file-ownership.md](./.agents/rules/agent-file-ownership.md). **Autoridad sobre contratos compartidos:** `packages/shared/**` y `docs/API_CONTRACTS.md` son propiedad exclusiva del `tech-lead`. Si un especialista necesita cambiar un DTO, esquema Zod o evento WebSocket, debe solicitarlo al `tech-lead` antes de implementarlo.

---

## 4. Protocolo Obligatorio de Colaboración (8 Puntos)

Toda tarea delegada por el `tech-lead` a un especialista debe incluir explícitamente:

1. **Objetivo:** Qué problema o requisito concreto resuelve la tarea.
2. **Agente responsable:** Especialista asignado a la ejecución.
3. **Archivos autorizados:** Lista exacta de rutas o globs donde el agente puede escribir.
4. **Dependencias:** Contratos, documentos, hitos o entregables previos requeridos.
5. **Interfaces involucradas:** Módulos, DTOs, eventos o tablas afectadas.
6. **Criterios de aceptación:** Condiciones verificables para aprobar la entrega.
7. **Pruebas requeridas:** Comandos y suites concretas que deben pasar.
8. **Entregables:** Archivos, pruebas y reporte estructurado esperado al finalizar.

---

## 5. Política de Delegación, Paralelismo y Git Worktrees

- **No invocar todos los agentes simultáneamente por defecto.**
- **Secuencia obligatoria antes de paralelizar:**
  1. Congelar contratos en `docs/API_CONTRACTS.md` y `packages/shared/**`.
  2. Particionar tareas con propiedad de archivos estrictamente disjunta (cero archivos compartidos de escritura).
  3. Crear un `git worktree` aislado por tarea paralela bajo `.worktrees/<agente>-<tarea>` desde `develop`.
  4. El `tech-lead` revisa cada entregable (archivos tocados, pruebas, seguridad) e integra secuencialmente en `develop`.
  5. Eliminar worktrees y ramas temporales tras la integración.

---

## 6. Agent Skills y Workflows en Antigravity

Las **Skills** (`.agents/skills/<nombre>/SKILL.md`) son el mecanismo principal de automatización del proyecto:

- **Operational Skills (5, invocables mediante slash commands):** `/bootstrap-project`, `/feature-development`, `/parallel-development`, `/code-review`, `/release-check`.
- **Specialized Skills (5, descubrimiento semántico):** `game-engine-development`, `recursive-puzzles`, `multiplayer-development`, `database-management`, `quality-assurance`.
- **Carpeta `.agents/workflows/`:** Reservada exclusivamente para workflows nativos que aporten una funcionalidad realmente diferente y complementaria; no se duplican Skills como workflows.

---

## 7. Guardrails Técnicos y Política de Calidad

- **Aislamiento de comandos:** Todos los agentes operan con `commandExecutionPolicy: sandbox` y lista mínima de herramientas.
- **Hook determinista (`PreToolUse`):** `.agents/hooks.json` ejecuta `.agents/hooks/guard-workspace.mjs` antes de `write_file`, `edit_file` y `run_command` para bloquear escritura de secretos (`.env`, `*.pem`, `*.key`), rutas fuera del workspace y comandos destructivos o de publicación remota.
- **Lectura obligatoria previa al trabajo:** Todo agente debe consultar `AGENTS.md`, `docs/ARCHITECTURE.md` y los documentos de contrato de su especialidad (`docs/GAME_RULES.md`, `docs/GAME_ENGINE_DESIGN.md`, `docs/MULTIPLAYER_DESIGN.md`, `docs/DATABASE_DESIGN.md`, `docs/API_CONTRACTS.md`).
- **Regla de no invención:** Ningún agente puede asumir ni codificar reglas del juego marcadas como pendientes en `docs/GAME_RULES.md`.
- **Evidencia de verificación:** Ninguna tarea puede declararse completada sin mostrar comandos ejecutados y salidas reales tras la última edición.
