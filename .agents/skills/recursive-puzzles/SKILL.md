---
name: recursive-puzzles
description: >-
  Guía técnica para modelar espacios recursivos, transiciones de entrada/salida,
  detección de ciclos o paradojas y validación estructural de niveles. Usar al
  diseñar o probar puzzles recursivos y el esquema del editor de niveles.
---

# Recursive Puzzles

Procedimiento para modelar y validar puzzles de cajas recursivas sin introducir ambigüedades ni regresiones.

## Pasos

1. **Confirmar semántica en `docs/GAME_RULES.md`:**
   - Revisar el estado de `GR-01` a `GR-07` antes de modelar entradas, salidas, clones/referencias o paradojas.
   - Nunca asumir reglas no confirmadas por el usuario.
2. **Modelar el grafo de espacios:**
   - Representar cada espacio contenedor con identificador único, dimensiones de grilla y mapa explícito de qué cajas apuntan a qué espacio.
   - Mantener separación estricta entre identidad de entidad y referencia al espacio contenido.
3. **Detección de ciclos y paradojas:**
   - Rastrear el conjunto de `(spaceId, entityId, direction, depth)` visitados durante una resolución de empuje/entrada/salida.
   - Aplicar la regla confirmada en `GR-06` cuando se detecte auto-referencia o ciclo infinito, garantizando terminación acotada.
4. **Validación de niveles del editor:**
   - Validar esquema Zod (dimensiones permitidas, entidades válidas, referencias a espacios existentes, límites máximos de `GR-09`).
5. **Verificación de resolubilidad y replays:**
   - Comprobar cada nivel de prueba con `verifyReplay` y verificar que las métricas (`moveCount`) coinciden con `GR-08`.
