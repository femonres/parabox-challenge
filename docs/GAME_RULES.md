# Reglas del Juego — Parabox Challenge

> **POLÍTICA ESTRICTA:** Este documento separa explícitamente lo confirmado en el brief del proyecto de las reglas que aún **NO han sido definidas ni verificadas**. **Ningún agente está autorizado a inventar o asumir mecánicas no confirmadas** durante la implementación.

---

## 1. Hechos Confirmados del Proyecto

1. Parabox Challenge es un juego web de puzzles inspirado en las mecánicas generales de los juegos de cajas recursivas.
2. Funcionará en navegadores modernos multiplataforma (Windows, macOS y Linux) con interfaz responsive.
3. Incluirá un motor de puzzles recursivos, un editor de niveles y reproducción paso a paso de soluciones (replays).
4. Tendrá dos modos competitivos:
   - **Asíncrono:** competir por resolver puzzles con el menor número de movimientos.
   - **Tiempo real:** varios jugadores resuelven simultáneamente el mismo puzzle.

---

## 2. Reglas del Juego Pendientes de Confirmación (`GR-01` a `GR-12`)

Antes de implementar `packages/game-engine`, el usuario debe definir o validar las siguientes reglas:

| ID | Área | Pregunta / Decisión pendiente | Estado |
| :--- | :--- | :--- | :--- |
| `GR-01` | Entidades | ¿Qué tipos de entidades existen (jugador, cajas normales, cajas recursivas/contenedores, muros, objetivos/metas, otros)? | Pendiente |
| `GR-02` | Movimiento | ¿El movimiento es en cuadrícula discreta 4-direcciones (arriba/abajo/izq/der)? ¿Se permite empujar cadenas de múltiples cajas? | Pendiente |
| `GR-03` | Entrada recursiva | ¿Bajo qué condiciones una entidad entra dentro de una caja recursiva al ser empujada contra una pared/borde o hacia una apertura? | Pendiente |
| `GR-04` | Salida recursiva | ¿Cómo y en qué posición sale una entidad al cruzar el borde interior de una caja recursiva hacia el espacio contenedor? | Pendiente |
| `GR-05` | Referencias y clones | ¿Existen referencias múltiples a un mismo espacio, o cada caja corresponde a un espacio único? | Pendiente |
| `GR-06` | Paradojas / Infinitos | ¿Cómo se resuelve la auto-contención (una caja dentro de sí misma), el empate por bloqueo o un ciclo infinito de empuje/entrada? | Pendiente |
| `GR-07` | Condición de victoria | ¿Basta con cubrir objetivos específicos (cajas en metas y/o jugador en meta) para ganar el nivel? | Pendiente |
| `GR-08` | Conteo de movimientos | En modo competitivo asíncrono, ¿cada paso del jugador cuenta como 1 movimiento? ¿`undo` y `reset` están permitidos y cómo afectan al conteo? | Pendiente |
| `GR-09` | Editor de niveles | ¿Cuáles son los límites de dimensiones de grilla, número máximo de espacios/cajas y si se exige prueba de resolubilidad al publicar? | Pendiente |
| `GR-10` | Desempate asíncrono | En igualdad de movimientos, ¿el desempate es por tiempo de resolución, fecha de envío o empate compartido? | Pendiente |
| `GR-11` | Victoria tiempo real | En tiempo real, ¿gana el primero en resolver o quien resuelva con menos movimientos dentro de un tiempo límite? | Pendiente |
| `GR-12` | Fidelidad de replay | ¿El replay almacena únicamente la secuencia de inputs (`dir`, `undo`, `reset`) o también checkpoints de hash por paso? | Pendiente |

---

## 3. Regla Operativa para Agentes

- `game-engine-developer` debe bloquear cualquier implementación de reglas concretas hasta que `GR-01`–`GR-12` pasen a estado **Confirmado** en este documento.
- `qa-engineer` derivará casos de prueba dorados (*golden fixtures*) directamente a partir de las reglas confirmadas aquí.
