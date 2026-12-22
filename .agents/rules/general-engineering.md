---
trigger: always_on
description: "Reglas generales de ingeniería, lectura obligatoria, límites de alcance y evidencias de verificación para Parabox Challenge."
---

# Reglas Generales de Ingeniería

1. **Lectura obligatoria previa:** Antes de modificar archivos, consulta `AGENTS.md`, `docs/ARCHITECTURE.md` y los documentos de contrato de tu especialidad.
2. **Respeto de límites de archivo:** Solo edita rutas autorizadas para tu agente en `.agents/rules/agent-file-ownership.md`, `AGENTS.md` o en la delegación de la tarea. Si necesitas cambios en otro módulo, repórtalo al `tech-lead`.
3. **Prohibido inventar reglas del juego:** Nunca asumas ni codifiques mecánicas marcadas como pendientes en `docs/GAME_RULES.md`. Si falta una regla, detente y solicita confirmación.
4. **Protocolo de tarea (8 puntos):** Toda tarea delegada debe especificar Objetivo, Agente responsable, Archivos autorizados, Dependencias, Interfaces involucradas, Criterios de aceptación, Pruebas requeridas y Entregables antes de escribir código.
5. **Sin alcance no autorizado:** No instales dependencias innecesarias, no crees servicios externos ni bases de datos remotas, y no publiques ni despliegues nada sin autorización explícita.
6. **Evidencia obligatoria:** Nunca declares una tarea terminada sin ejecutar las comprobaciones aplicables después de la última edición e incluir los comandos y resultados reales observados.
