# Visión del Producto — Parabox Challenge

## 1. Propósito y Propuesta de Valor

**Parabox Challenge** es un juego web de puzzles inspirado en las mecánicas generales de los juegos de cajas recursivas. Su objetivo es combinar la profundidad lógica de los puzzles espaciales recursivos con una plataforma competitiva, social e **interfaz responsive** accesible directamente desde navegadores modernos en **Windows, macOS y Linux**.

## 2. Público Objetivo

- Jugadores aficionados a los puzzles lógicos y espaciales (Sokoban, cajas recursivas).
- Grupos de amigos que compiten por optimizar soluciones (menor número de movimientos) o en duelos simultáneos.
- Creadores de niveles que desean diseñar, publicar y compartir retos con la comunidad.

## 3. Modos Competitivos Principales

1. **Modo Asíncrono:**
   - Los jugadores resuelven un puzzle de forma independiente buscando el menor número de movimientos.
   - Cada solución enviada se valida de forma autoritativa en servidor mediante reproducción determinista y alimenta rankings globales y entre amigos.
   - Incluye retos diarios y retos privados entre amigos.
2. **Modo en Tiempo Real:**
   - Varios jugadores se conectan simultáneamente a una sala (Colyseus) para resolver exactamente el mismo puzzle en igualdad de condiciones.
   - El servidor ejecuta la simulación autoritativa de cada jugador y coordina inicio, progreso, desempates y resultado final.

## 4. Capacidades del Producto

- **Motor de puzzles recursivos:** Determinista, reproducible y ejecutable tanto en cliente como en servidor.
- **Editor de niveles:** Creación, prueba local y publicación de niveles personalizados.
- **Usuarios y perfiles:** Identidad, estadísticas, historial de soluciones y niveles publicados.
- **Sistema de amigos:** Solicitudes, lista de amigos y comparación directa en rankings.
- **Retos privados:** Invitación directa a amigos sobre un nivel o conjunto de reglas concreto.
- **Retos diarios:** Puzzle diario compartido con ranking del día.
- **Rankings:** Clasificaciones por nivel, reto diario y amigos.
- **Reproducción de soluciones (Replays):** Visualización paso a paso de soluciones verificadas.
- **Salas multijugador:** Creación/unión a salas públicas o privadas en tiempo real.

## 5. Alcance MVP vs. Post-MVP

- **MVP:** Motor determinista validado, modo individual y asíncrono con verificación de replays, autenticación/perfiles, editor básico de niveles, retos privados/diarios básicos, rankings, amigos y salas multijugador 1v1 o sala pequeña.
- **Post-MVP:** Torneos, packs/campañas curadas, modo espectador avanzado, métricas de dificultad comunitaria y personalización estética.

## 6. No Objetivos Iniciales

- Clientes nativos de escritorio o móviles (Android/iOS) fuera del navegador web.
- Monetización, compras integradas o economía virtual en la primera etapa.
- Despliegue en producción durante la Fase 0.

## 7. Cuestiones de Producto (`PV-01` a `PV-03`) — **Todas Resueltas**

- **[PV-01] (Resuelto)** Controles táctiles mínimos en pantallas pequeñas/táctiles para garantizar **movimiento (4 direcciones)**, **`undo`**, **`reset`** y **`ready`** (en salas multijugador).
- **[PV-02] (Resuelto — `GR-09`)** Política de resolubilidad en 3 niveles definida en [GAME_RULES.md](./GAME_RULES.md):
  - **Niveles oficiales:** prueba de resolución mediante *solver* o validación manual documentada.
  - **Niveles comunitarios:** validación estructural obligatoria (7 reglas) y posibilidad de marcar el nivel como probado por su autor (sin exigir demostración matemática automática).
  - **Niveles competitivos:** resolución validada obligatoria antes de habilitar el ranking.
- **[PV-03] (Resuelto — alineado con `MP-01`)** El tamaño máximo de sala en tiempo real es de **8 jugadores** (soportando desde 1v1 hasta 8 jugadores simultáneos).
