---
trigger: model_decision
description: "Reglas generales de ingeniería, no invención de reglas, control de alcance y evidencia verificable."
---

# Reglas Generales de Ingeniería

1. **Lectura quirúrgica:** consultar solo los docs/contratos relevantes a la tarea (`StartLine`/`EndLine` en archivos > 200 líneas); nunca releer archivos ya inyectados.
2. **No inventar reglas:** si falta una mecánica en `docs/GAME_RULES.md`, detenerse y consultar.
3. **Alcance estricto:** no añadir dependencias, servicios remotos ni despliegues sin autorización explícita.
4. **Evidencia real:** ejecutar verificaciones tras la última edición y reportar comandos + conteos reales.
