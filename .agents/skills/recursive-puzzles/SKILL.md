---
name: recursive-puzzles
description: >-
  Skill especializada para modelar espacios recursivos, transiciones de
  entrada/salida entre contenedores, detección de ciclos o paradojas y validación
  topológica de niveles del editor en Parabox Challenge.
---

# `recursive-puzzles`

Guía de modelado topológico recursivo (`GR-01..GR-07`, `GR-09`):
1. **Semántica confirmada:** nunca inventar reglas pendientes; leer solo las secciones relevantes de `docs/GAME_RULES.md` y `docs/GAME_ENGINE_DESIGN.md` con `StartLine`/`EndLine`.
2. **Multigrafo de espacios:** separar identidad de entidad (`entityId`), instancia contenedora (`instanceId`) y espacio destino (`spaceId`), incluyendo nodos virtuales `∞`/`ε`.
3. **Detección de ciclos:** rastrear estados visitados y acotar profundidad/pasos (`GE-04`) para terminación determinista.
4. **Validación del editor:** comprobar las 7 reglas estructurales y resolubilidad en `packages/level-editor`.
