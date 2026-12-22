---
name: bootstrap-project
description: >-
  Workflow de inicialización y auditoría del workspace de Parabox Challenge.
  Verifica documentación, agentes, reglas, skills, hooks y estado Git sin
  iniciar programación prematura del juego.
---

# Workflow: Bootstrap Project

Ejecutar en Fase 0 o al auditar la integridad del entorno multiagente.

## Precondiciones
- Autorización explícita del usuario para comenzar a generar código/configuración de paquetes e instalar dependencias con `pnpm`.
- Rama `develop` limpia en Git.

## Pasos

1. **Inspeccionar el workspace:**
   - Verificar rama Git actual, estado limpio y ausencia de credenciales o archivos `.env` reales.
2. **Auditar gobernanza y documentación:**
   - Comprobar existencia de `AGENTS.md`, `README.md`, `PROJECT_STATUS.md` y todos los documentos en `docs/`.
   - Verificar que `docs/GAME_RULES.md` mantenga separadas las reglas confirmadas de las pendientes (`GR-01..GR-12`).
3. **Auditar configuración nativa de Antigravity:**
   - Comprobar los 7 agentes en `.agents/agents/*.md` (frontmatter YAML, niveles de modelo `inherit`/`pro`/`flash`, `commandExecutionPolicy: sandbox`).
   - Comprobar las 6 reglas en `.agents/rules/*.md` y las 10 skills/workflows en `.agents/skills/*/SKILL.md`.
   - Comprobar `.agents/hooks.json` y probar `.agents/hooks/guard-workspace.mjs`.
4. **Verificar descubrimiento de agentes:**
   - Ejecutar `agy agents` y confirmar que los 7 agentes aparecen sin errores de parseo.
5. **Confirmar autorización:**
   - No iniciar código del juego ni instalar dependencias hasta recibir autorización explícita del usuario.
