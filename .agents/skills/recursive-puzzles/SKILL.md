---
name: recursive-puzzles
description: >-
  Skill especializada para modelar espacios recursivos, transiciones de
  entrada/salida entre contenedores, detección de ciclos o paradojas y validación
  topológica de niveles del editor en Parabox Challenge.
---

# Specialized Skill: Recursive Puzzles

Guía técnica para modelar la topología recursiva y los casos límite espaciales sin inventar reglas ni duplicar el flujo de build de `game-engine-development`.

## Entradas
- Semántica confirmada en `docs/GAME_RULES.md` (`GR-01..GR-07`, `GR-09`).
- Esquemas de nivel en `packages/shared/` y `docs/GAME_ENGINE_DESIGN.md`.

## Pasos
1. **Verificar semántica confirmada:**
   - Comprobar el estado exacto de `GR-01..GR-07` antes de modelar entradas, salidas, referencias múltiples o paradojas.
2. **Modelar el grafo de espacios:**
   - Representar cada espacio contenedor con identificador único, dimensiones y mapa explícito de qué cajas apuntan a qué espacio contenido.
   - Separar estrictamente la identidad de una entidad de la referencia al espacio que contiene.
3. **Detectar ciclos y paradojas:**
   - Rastrear `(spaceId, entityId, direction, depth)` visitados durante la resolución de empuje/entrada/salida.
   - Aplicar la resolución definida en `GR-06` ante auto-contención o ciclos infinitos, garantizando acotación de pasos (`GE-04`).
4. **Validar niveles del editor:**
   - Comprobar límites de dimensiones, número de espacios, referencias válidas y requisitos de resolubilidad (`GR-09`).

## Resultados esperados
- Modelo topológico consistente, catálogo de casos límite y validadores estructurales de nivel sin bucles no acotados.

## Criterios de finalización
- Todos los casos límite documentados (auto-contención, ciclos mutuos, cadenas de empuje, bordes) tienen comportamiento determinista y acotado.

## Referencias
- [docs/GAME_RULES.md](../../../docs/GAME_RULES.md)
- [docs/GAME_ENGINE_DESIGN.md](../../../docs/GAME_ENGINE_DESIGN.md)
- [docs/milestones/M1-recursive-engine-research.md](../../../docs/milestones/M1-recursive-engine-research.md)
