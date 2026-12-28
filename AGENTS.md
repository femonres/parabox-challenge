# AGENTS.md — Constitución Multiagente (Parabox Challenge)

Juego web de puzzles de cajas recursivas (*Patrick's Parabox*) con modos **asíncrono** y **tiempo real** (Colyseus).

## 1. Modelos y Roles (`.agents/agents/`)
- **Orquestador:** Planner Neon (`High`), Executor Hydrogen/Helium (`Medium`). Subagentes usan solo `inherit | pro | flash` y `commandExecutionPolicy: sandbox`.
- **Agentes (7):** `tech-lead` (`inherit`, main), `game-engine-developer` (`pro`), `frontend-developer` (`inherit`), `backend-developer` (`pro`), `multiplayer-engineer` (`pro`), `database-engineer` (`inherit`), `qa-engineer` (`flash`).
- **Propiedad de archivos:** Fuente única en `.agents/rules/agent-file-ownership.md`. `packages/shared/**` y `docs/API_CONTRACTS.md` son propiedad exclusiva de `tech-lead`.

## 2. Protocolo de Delegación (8 Puntos — Formato Compacto)
Toda tarea delegada por `tech-lead` incluye (1–2 líneas por punto):
1. **Objetivo** · 2. **Agente** · 3. **Archivos autorizados** · 4. **Dependencias** · 5. **Interfaces** · 6. **Criterios de aceptación** · 7. **Pruebas requeridas** · 8. **Entregables**.

## 3. Paralelismo y Worktrees
- No lanzar agentes en paralelo sin congelar primero `packages/shared/**` y `docs/API_CONTRACTS.md`.
- Particionar escritura 100% disjunta en `.worktrees/<agente>-<tarea>` desde `develop`; integrar secuencialmente tras `/code-review` y limpiar worktrees.

## 4. Higiene de Tokens y Calidad
- **Cero lecturas redundantes:** NO releer `AGENTS.md` ni reglas ya inyectadas. En archivos `> 200` líneas (ej. `docs/GAME_ENGINE_DESIGN.md`) usar `grep` + `StartLine`/`EndLine`. Leer solo los archivos citados en la delegación.
- **Sesiones frescas:** Reutilizar un subagente solo dentro de la misma fase/fix; abrir instancia nueva por fase y cerrar inactivos (`manage_subagents`).
- **Reportes y logs compactos:** Entregas de especialista **≤ 20 líneas** (resumen, archivos, discrepancias, comandos y conteo real). Ejecutar pruebas con `CI=1 NO_COLOR=1` cuando aplique.
- **Guardrails:** Hook `PreToolUse` (`.agents/hooks/guard-workspace.mjs`) activo; nunca inventar reglas pendientes de `docs/GAME_RULES.md`; ninguna tarea cierra sin comandos y resultados reales tras la última edición.
- **Skills (`.agents/skills/`):** Operacionales (`/bootstrap-project`, `/feature-development`, `/parallel-development`, `/code-review`, `/release-check`) y especializadas (`game-engine-development`, `recursive-puzzles`, `multiplayer-development`, `database-management`, `quality-assurance`).
