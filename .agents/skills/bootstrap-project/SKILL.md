---
name: bootstrap-project
description: >-
  Skill operacional de inicialización y auditoría del workspace de Parabox Challenge.
  Invocable como /bootstrap-project. Verifica documentación, agentes, 7 reglas,
  10 skills, hooks y estado Git sin iniciar programación ni instalar dependencias.
---

# `/bootstrap-project`

Checklist de auditoría de gobernanza y workspace (sin instalar deps ni escribir código de juego):
1. **Git e higiene:** verificar rama `develop`, cero worktrees huérfanos, cero secretos/`.env` rastreados, presencia de `.env.example` y `.gitignore`.
2. **Docs:** validar enlaces internos de `AGENTS.md`, `README.md`, `PROJECT_STATUS.md` y `docs/**`.
3. **Antigravity:** verificar frontmatter YAML de 7 agentes (`.agents/agents/*.md`), 7 reglas (`.agents/rules/*.md`), 10 skills (`.agents/skills/*/SKILL.md`) y `.agents/hooks/guard-workspace.mjs`.
4. **Descubrimiento:** ejecutar `agy agents` si está disponible y emitir reporte de hallazgos.
