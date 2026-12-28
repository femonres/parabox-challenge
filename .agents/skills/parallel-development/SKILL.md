---
name: parallel-development
description: >-
  Skill operacional para desarrollo paralelo multiagente (/parallel-development)
  mediante git worktrees aislados. Congela contratos compartidos, particiona
  módulos sin solapamiento e integra secuencialmente tras validar pruebas.
---

# `/parallel-development`

Coordinación paralela segura en **Parabox Challenge**:
1. **Congelar contratos (`tech-lead`):** commitear cambios en `packages/shared/**` y `docs/API_CONTRACTS.md` en `develop` antes de paralelizar.
2. **Partición disjunta:** confirmar contra `.agents/rules/agent-file-ownership.md` que ningún par de agentes comparte escritura.
3. **Worktrees aislados:** `git worktree add .worktrees/<agente>-<tarea> -b feat/<scope>-<tarea> develop` + pre-compilar paquetes base.
4. **Delegación compacta:** protocolo de 8 puntos a instancias frescas de especialistas con solo los archivos exactos a consultar.
5. **Integración secuencial:** `/code-review` por worktree, merge `--no-ff` en `develop`, pruebas tras merge, `git worktree remove` + `prune`, y actualizar `PROJECT_STATUS.md`.
