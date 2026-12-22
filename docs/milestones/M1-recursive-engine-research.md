# Hito M1 — Research & Specification of Recursive Puzzle Engine

- **Estado:** Preparado — Pendiente de autorización explícita (**NO ejecutar todavía; no implementar el motor**).
- **Participantes:** `tech-lead` (coordinador), `game-engine-developer`, `qa-engineer`.
- **Restricción absoluta:** Este hito produce únicamente especificación formal, estructuras de datos documentadas y estrategia de pruebas. **Cero código ejecutable del motor ni instalación de dependencias.**

---

## 1. Contrato General del Hito (Protocolo de 8 Puntos)

1. **Objetivo:** Formalizar las reglas del motor de puzzles recursivos, catalogar casos límite y paradojas, diseñar las estructuras de datos inmutables y transiciones de estado, y definir la estrategia de pruebas deterministas previa a cualquier implementación.
2. **Agente responsable:** `tech-lead` (coordinador), con delegación paralela/secuencial sin solapamiento a `game-engine-developer` y `qa-engineer`.
3. **Archivos autorizados:**
   - `tech-lead`: `docs/GAME_RULES.md`, `docs/API_CONTRACTS.md`, `PROJECT_STATUS.md`.
   - `game-engine-developer` (bajo delegación explícita): borrador en `docs/GAME_ENGINE_DESIGN.md`.
   - `qa-engineer` (bajo delegación explícita): borrador de estrategia de pruebas en `tests/unit/README.md` (solo documentación).
4. **Dependencias:** Respuestas y validación del usuario sobre `GR-01..GR-12` en [docs/GAME_RULES.md](../GAME_RULES.md) y `GE-01..GE-06` en [docs/GAME_ENGINE_DESIGN.md](../GAME_ENGINE_DESIGN.md).
5. **Interfaces involucradas:** Frontera conceptual `packages/shared` <-> `packages/game-engine` (`createInitialState`, `step`, `EngineEvent[]`, `verifyReplay`) y eventos consumidos por `apps/web`, `apps/api` y `apps/multiplayer`.
6. **Criterios de aceptación:**
   - Todas las decisiones `GR-01..GR-12` pasan a estado confirmado o quedan explícitamente acotadas por el usuario.
   - Catálogo completo de casos límite (auto-contención, ciclos mutuos, cadenas de empuje, entrada/salida por bordes).
   - Estructuras de datos inmutables y máquina de transiciones especificadas sin ambigüedades ni dependencias de IO/DOM.
   - Matriz de pruebas deterministas definida (unitarias, *golden fixtures*, *round-trip* de replays, *fuzzing* de ciclos).
7. **Pruebas requeridas:** Revisión cruzada de consistencia entre `GAME_RULES.md`, `GAME_ENGINE_DESIGN.md` y matriz de casos en `tests/unit/README.md` (sin ejecución de runtime en este hito documental).
8. **Entregables:**
   - `docs/GAME_RULES.md` actualizado con reglas confirmadas.
   - `docs/GAME_ENGINE_DESIGN.md` ampliado con modelo de datos, transiciones y tabla de casos límite.
   - Estrategia de pruebas y catálogo de *golden fixtures* propuesto por `qa-engineer`.
   - Actualización de `PROJECT_STATUS.md` por el `tech-lead`.

---

## 2. Desglose de Subtareas Preparadas

| Subtarea | Agente | Objetivo | Archivos autorizados | Dependencias | Entregable |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `M1-A` | `tech-lead` | Cerrar con el usuario `GR-01..GR-12` y congelar definiciones en `GAME_RULES.md` | `docs/GAME_RULES.md`, `PROJECT_STATUS.md` | Autorización del usuario | Reglas confirmadas y trazables |
| `M1-B` | `game-engine-developer` | Especificar estructuras de datos inmutables, transiciones de estado y catálogo de paradojas/límites | `docs/GAME_ENGINE_DESIGN.md` | `M1-A` | Especificación técnica del motor |
| `M1-C` | `qa-engineer` | Diseñar estrategia de pruebas deterministas, *golden fixtures* y casos límite | `tests/unit/README.md` | `M1-A`, `M1-B` | Plan de pruebas Vitest del motor |
