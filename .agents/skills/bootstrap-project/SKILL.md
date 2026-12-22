---
name: bootstrap-project
description: >-
  Skill operacional de inicialización y auditoría del workspace de Parabox Challenge.
  Invocable como /bootstrap-project. Verifica documentación, agentes, 7 reglas,
  10 skills, hooks y estado Git sin iniciar programación ni instalar dependencias.
---

# Operational Skill: Bootstrap Project (`/bootstrap-project`)

Audita la integridad del entorno multiagente y documental de **Parabox Challenge** sin programar funcionalidades del juego ni instalar dependencias.

## Entradas
- Ruta del workspace (`/Users/femonres/Projects/portfolio/parabox-challenge`).
- Estado actual del repositorio Git y archivos en `.agents/` y `docs/`.

## Pasos
1. **Inspeccionar el workspace y Git:**
   - Verificar rama actual (`develop`), ausencia de worktrees huérfanos, ausencia de `.env` reales/secretos y presencia de `.env.example` y `.gitignore`.
2. **Auditar gobernanza y documentación:**
   - Comprobar `AGENTS.md`, `README.md`, `PROJECT_STATUS.md` y todos los archivos en `docs/` (incluyendo `docs/ADR/` y `docs/milestones/`).
   - Confirmar que los enlaces relativos internos resuelven sin rutas rotas y que `docs/GAME_RULES.md` separa hechos confirmados de reglas pendientes (`GR-01..GR-12`).
3. **Auditar configuración nativa de Antigravity:**
   - Comprobar los 7 agentes en `.agents/agents/*.md` (frontmatter YAML, modelos `inherit`/`pro`/`flash`, `commandExecutionPolicy: sandbox` y secciones obligatorias).
   - Comprobar las 7 reglas en `.agents/rules/*.md` (incluyendo `agent-file-ownership.md`) y las 10 skills en `.agents/skills/*/SKILL.md`.
   - Comprobar `.agents/hooks.json` y probar `.agents/hooks/guard-workspace.mjs` con payloads de prueba.
4. **Verificar descubrimiento en Antigravity:**
   - Ejecutar `agy agents` para confirmar el parseo limpio del agente primario (`tech-lead`) y verificar que los 7 subagentes y 10 skills son descubiertos en la sesión.
5. **Respetar bloqueo de implementación:**
   - No crear `package.json`, no ejecutar `pnpm install` y no escribir código del juego hasta autorización explícita del usuario.

## Resultados esperados
- Reporte de auditoría con problemas detectados, correcciones aplicadas (si procede), estado de descubrimiento de agentes/skills y estado de Git.

## Criterios de finalización
- Cero errores de sintaxis en frontmatter YAML, JSON de hooks y enlaces Markdown.
- Hook `guard-workspace.mjs` verificado (`allow`, `deny`, `ask`).
- `PROJECT_STATUS.md` actualizado y árbol de trabajo limpio.

## Referencias
- [AGENTS.md](../../../AGENTS.md)
- [PROJECT_STATUS.md](../../../PROJECT_STATUS.md)
- [docs/DEVELOPMENT_ROADMAP.md](../../../docs/DEVELOPMENT_ROADMAP.md)
