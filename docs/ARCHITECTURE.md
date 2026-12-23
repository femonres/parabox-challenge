# Arquitectura Técnica — Parabox Challenge

## 1. Estilo Arquitectónico

El proyecto se estructura como un **monorepo `pnpm`** en TypeScript estricto con separación clara entre:
1. **Contratos compartidos (`packages/shared`)**
2. **Motor de juego puro y determinista (`packages/game-engine`)**
3. **Aplicaciones de entrega (`apps/web`, `apps/api`, `apps/multiplayer`)**
4. **Persistencia y Auth (`supabase/`)**
5. **Calidad transversal (`tests/`)**

```mermaid
flowchart TD
    WEB["apps/web (React + Vite + Phaser 3)"] --> ENGINE["packages/game-engine (Motor puro TS)"]
    WEB --> EDITOR["packages/level-editor (Lógica/validación editor)"]
    WEB --> SHARED["packages/shared (Contratos Zod + Tipos)"]
    EDITOR --> ENGINE
    EDITOR --> SHARED
    API["apps/api (Node.js + Hono HTTP API)"] --> ENGINE
    API --> SHARED
    MP["apps/multiplayer (Colyseus Server)"] --> ENGINE
    MP --> SHARED
    ENGINE --> SHARED
    API --> SUPA["supabase (PostgreSQL + Auth + RLS)"]
    MP --> SUPA
    WEB --> SUPA
```

> **Invariante clave:** Las dependencias son estrictamente unidireccionales. `packages/game-engine` **no** puede importar React, Phaser, DOM, APIs de navegador ni IO de Node.js/red/base de datos.

---

## 2. Responsabilidades por Módulo

| Módulo | Responsabilidad | Propietario |
| :--- | :--- | :--- |
| `packages/shared` | Esquemas Zod, DTOs HTTP/WS, tipos de replay y errores estándar | `tech-lead` |
| `packages/game-engine` | Estado inmutable, `step(state, action)`, detección de ciclos/victoria, verificador de replays | `game-engine-developer` |
| `packages/level-editor` | Validación estructural, utilidades de edición y serialización de niveles (sin UI ni DOM) | `tech-lead` (gobernanza hasta asignación) |
| `apps/web` | UI React + Vite responsive (menús, perfiles, amigos, rankings, editor, replays) + viewport Phaser 3 | `frontend-developer` |
| `apps/api` | API REST/JSON Node.js + Hono, validación Zod, rate limiting multicapa, verificación autoritativa de replays, retos y rankings | `backend-developer` |
| `apps/multiplayer` | Servidor Colyseus autoritativo en tiempo real usando instancias aisladas de `game-engine` | `multiplayer-engineer` |
| `supabase` | Migraciones SQL forward-only, políticas RLS, índices y seeds locales | `database-engineer` |
| `tests` | Suites `tests/unit/`, `tests/integration/` (Vitest) y `tests/e2e/` (Playwright) | `qa-engineer` |

---

## 3. Separación Frontend (React vs. Phaser 3)

- **Phaser 3** actúa exclusivamente como **adaptador de presentación y captura de entrada del tablero** (renderizado de cajas recursivas, transiciones, cámara/zoom, teclado).
- **React + Vite** gestiona navegación, autenticación, perfiles, amigos, editor de niveles (controles/metadatos), rankings, salas y controles de replay.
- **Estado autoritativo del puzzle:** Vive en `packages/game-engine` (o en Colyseus durante partidas en tiempo real), nunca dentro de escenas o sprites de Phaser.

---

## 4. Seguridad, Determinismo y Anti-Cheat

- **Validación autoritativa:** El cliente nunca es fuente de verdad sobre si un puzzle fue resuelto ni sobre su número de movimientos. Toda solución asíncrona envía la secuencia de acciones (replay) a `apps/api`, que la re-ejecuta en `packages/game-engine` antes de persistir.
- **Tiempo real:** `apps/multiplayer` ejecuta `packages/game-engine` en el servidor por cada jugador; el cliente envía intenciones de acción (`move`, `undo`, `reset`).
- **Auth & RLS:** Supabase Auth emite JWT verificados tanto en `apps/api` como en `onAuth` de Colyseus. Todas las tablas de usuario en PostgreSQL tienen Row Level Security (RLS) habilitado.

---

## 5. Estrategia de Integración con Git Worktrees

- Rama `main`: línea estable de release (protegida).
- Rama `develop`: rama de integración continua.
- Tareas paralelas: cada agente trabaja en un `git worktree` aislado bajo `.worktrees/<agente>-<tarea>` sobre una rama `feat/<scope>-<slug>`, sin solapamiento de archivos de escritura.
- El `tech-lead` revisa diffs, contratos y evidencia de pruebas antes de integrar secuencialmente en `develop`.

---

## 6. Cuestiones Técnicas (`AR-01` a `AR-05`)

- **[AR-01] (Resuelto — equivalente a `API-01`)** Framework HTTP en `apps/api`: **Hono** sobre Node.js (`@hono/node-server`).
- **[AR-02] (Resuelto)** Orquestador de tareas del monorepo: **`pnpm` nativo (`pnpm -r`)** sin herramientas adicionales.
- **[AR-03] (Resuelto — alineado con `DB-01` y `GR-12`)** Empaquetado/compresión de replays: almacenamiento en PostgreSQL como **`BYTEA` comprimido con `gzip` o `zstd`** (metadato explícito de códec `'gzip' | 'zstd'`), tope comprimido de **`512 KB`**, tope de JSON lógico descomprimido de **`2 MB`** (`maxInputs = 20_000` por defecto), y soporte HTTP estándar de `Content-Encoding: gzip` / `zstd` validando siempre el objeto `ReplayPayload` descomprimido con Zod.
- **[AR-04] (Pendiente — diferida)** Estrategia de hosting y despliegue (fuera de Fase 0/1).
- **[AR-05] (Parcialmente acotado por `GR-09` — Pendiente — antes de Fase 3)** Asignación formal de propiedad de `packages/level-editor` antes de iniciar la Fase 3 (`frontend-developer` vs. `game-engine-developer`), contemplando las 7 validaciones de publicación y límites configurables confirmados en `GR-09`.
