# Parabox Challenge

**Parabox Challenge** es un juego web de puzzles espaciales recursivos inspirado en las mecánicas generales de cajas recursivas (*Patrick's Parabox*), con interfaz responsive multiplataforma para navegadores modernos (**Windows, macOS, Linux y móviles**), motor determinista puro `v3.0.0` y dos modos competitivos autoritativos:

- **Asíncrono (`apps/api`):** retos privados entre amigos, reto diario global, rankings verificados por menor número de movimientos y tiempo autoritativo de servidor, y reproductor de soluciones (*Replay Viewer*) con verificación SHA-256.
- **Tiempo real (`apps/multiplayer` — Colyseus 0.18):** salas autoritativas para **2 a 8 jugadores** con resolución simultánea (`first_to_solve` y `competitive_moves`), mini-tableros SVG en vivo de oponentes (`MP-02`), reconexión automática con ventana de gracia de `30 s` (`MP-04`), selección de nivel / aleatorio verificado por el host (`MP-07`) y revancha en la misma sala (`MP-06`).

---

## Características implementadas (`v3.0.0` + Fase 5)

- **Motor determinista puro (`packages/game-engine`):** multigrafo dirigido recursivo con detección de ciclos Tarjan SCC, aperturas perimetrales reales, *Eat/Swallow*, transferencia directa Caja→Caja, *Flip/Mirror*, *Swap Box*, casillas especiales activas (`pressure_plate`, `gate`, `one_way`, `ice`) y nodos virtuales deterministas **Infinity (`∞`)** y **Epsilon (`ε`)**.
- **Cliente web React 19 + Phaser 3 (`apps/web`):**
  - **Menú de Inicio multiplataforma (`HomeView`)** con 4 tarjetas grandes (*Play & Campaign*, *Multiplayer Online/LAN*, *Daily & Rankings*, *Level Studio & Replays*), perfil editable del jugador y ajustes avanzados de servidor en el modal **⚙️**.
  - Renderizado recursivo *Render-to-Texture* (RTT) con *Nested Viewports 1:1* y transición de zoom logarítmico.
  - **Campaña solitaria** de 5 mundos / 15 niveles auditados por BFS + **Generador Procedural BFS** anti-trivialidad.
  - **Editor visual `v3`** con *upcasters* `v1 → v2 → v3`, validación estructural de 7 reglas, *playtest* y publicación competitiva.
  - **Replay Viewer** determinista con *scrubber*, checkpoints periódicos cada 25 movimientos y detección de manipulación.
  - **Modo Focus automático en celular y tablet (vertical y horizontal):** `100dvh × 100vw` sin scroll ni barra global durante la partida — layout vertical ergonómico y **layout horizontal de 3 columnas** (D-pad izquierdo · tablero Phaser 3 maximizado al centro · HUD/acciones y mini-tableros `MP-02` a la derecha).
  - **Multijugador sin fricción (`Live`):** auto-conexión al servidor, acceso rápido por **apodo** en local/LAN (`ALLOW_QUICK_GUEST_AUTH=true`), código grande, **enlaces directos de invitación (`/?join=<ROOM_ID>`)**, mini-tableros SVG en vivo (`MP-02`), reconexión (`MP-04`), partida nula (`GR-11`) y revancha (`MP-06`).
- **Backend HTTP (`apps/api`):** Hono 5 + Node.js 22, paginación keyset por cursor, *rate limiting* multicapa, compresión `gzip`/`zstd` de replays, verificación autoritativa de soluciones y soporte dual Memoria / PostgreSQL 16.
- **Base de datos (`supabase/`):** 11 tablas PostgreSQL 16 con Row Level Security (RLS) estricto, vista materializada de rankings globales, 3 migraciones *forward-only* y seeds deterministas `v3.0.0`.

---

## Stack tecnológico y estructura del monorepo

| Capa | Tecnología | Módulo |
| :--- | :--- | :--- |
| Contratos y validación | TypeScript 5.8, Zod v4 | `packages/shared` (`@parabox/shared`) |
| Motor determinista puro | TypeScript puro (sin DOM/IO) | `packages/game-engine` (`@parabox/game-engine`) |
| Editor lógico y generador BFS | TypeScript puro | `packages/level-editor` (`@parabox/level-editor`) |
| Frontend y tablero | React 19, Vite 7, Phaser 3.90, `@colyseus/sdk` 0.18 | `apps/web` (`@parabox/web`) |
| Backend HTTP asíncrono | Node.js 22, Hono 5, `jose`, `pg` | `apps/api` (`@parabox/api`) |
| Multijugador en tiempo real | Colyseus 0.18 (`@colyseus/core`, `@colyseus/schema` 5, `@colyseus/ws-transport`) | `apps/multiplayer` (`@parabox/multiplayer`) |
| Persistencia y seguridad | PostgreSQL 16, Supabase SQL + RLS | `supabase/` |
| Pruebas y QA | Vitest 3, Playwright (Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari) | `tests/` |

---

## Requisitos previos

- **Node.js `>= 22.0.0`** (necesario para `--env-file-if-exists` y `--watch` nativos).
- **pnpm `>= 10.26.0`** (`corepack enable` o instalación global).
- *(Opcional)* **Docker** o **Supabase CLI** si deseas persistencia real en PostgreSQL 16 (por defecto tanto `apps/api` como `apps/multiplayer` arrancan en modo `memory` con datos *seed* listos para probar al instante).

---

## Instalación y configuración inicial

```bash
# 1. Instalar dependencias del monorepo
pnpm install

# 2. Compilar todos los paquetes y aplicaciones
pnpm run build

# 3. Crear archivo de entorno local a partir de la plantilla (nunca subas .env a Git)
cp .env.example .env
```

Edita `.env` en la raíz del repositorio y define un secreto JWT local (mínimo 32 caracteres recomendados):

```dotenv
# Secreto HS256 compartido por @parabox/api, @parabox/multiplayer y el CLI dev:token
SUPABASE_JWT_SECRET=parabox-local-dev-jwt-secret-change-me-0123456789

# (Recomendado en local/LAN) Permite entrar al multijugador escribiendo solo un apodo
# sin copiar ni pegar JWTs en cada teléfono/tablet (fail-closed = false en producción).
ALLOW_QUICK_GUEST_AUTH=true

# IMPORTANTE para pruebas locales con dev:token o acceso rápido por apodo (HS256):
# Mantén SUPABASE_JWKS_URL comentada. Si defines SUPABASE_JWKS_URL,
# ambos servidores exigirán tokens asimétricos (RS256/ES256/EdDSA) emitidos por Supabase Auth.
# SUPABASE_JWKS_URL=http://localhost:54321/auth/v1/.well-known/jwks.json
```

> **Carga automática de `.env`:** Los scripts `dev`, `start` y `dev:token` de `@parabox/api` y `@parabox/multiplayer` invocan Node 22 con `--env-file-if-exists=../../.env`, por lo que cargan automáticamente el `.env` raíz del monorepo sin exportar variables manualmente. Si falta `SUPABASE_JWT_SECRET` (y `SUPABASE_JWKS_URL`), ambos servidores rechazan arrancar (*fail-closed*) con un mensaje de diagnóstico.

---

## Cómo ejecutar y probar localmente (en tu equipo)

Abre **3 terminales** en la raíz del proyecto (después de ejecutar `pnpm run build` al menos una vez):

```bash
# Terminal 1 — API HTTP asíncrona (puerto 3001, modo memory con datos seed)
pnpm --filter @parabox/api dev

# Terminal 2 — Servidor multijugador Colyseus (puerto 2567, modo memory con niveles verificados)
pnpm --filter @parabox/multiplayer dev

# Terminal 3 — Cliente web React + Vite + Phaser 3 (http://127.0.0.1:5173)
pnpm --filter @parabox/web dev
```

*(También puedes usar `start` en lugar de `dev` si ya compilaste con `pnpm run build`: `pnpm --filter @parabox/api start` y `pnpm --filter @parabox/multiplayer start`.)*

### Comprobar que los servicios están activos

```bash
curl http://127.0.0.1:3001/api/v1/health
curl http://127.0.0.1:2567/health
curl http://127.0.0.1:2567/levels
```

### Generar JWTs locales de prueba (`alice`, `bob`, `carol` o UUID)

Para autenticarte en las pestañas **Hub** (asíncrono) y **Live** (multijugador en tiempo real) usando los usuarios *seed* (`Alice_Parabox`, `Bob_Recursive`, `Carol_Solver`):

```bash
# Imprime un JWT HS256 limpio firmado con SUPABASE_JWT_SECRET de tu .env (validez 24h por defecto)
pnpm --silent --filter @parabox/api dev:token alice
pnpm --silent --filter @parabox/api dev:token bob
pnpm --silent --filter @parabox/api dev:token carol

# Duración personalizada o UUID propio:
pnpm --silent --filter @parabox/api dev:token alice --expires 7d
```

1. Abre **http://127.0.0.1:5173** en tu navegador.
2. En **Play / Campaign / Editor / Replays** puedes jugar y editar sin iniciar sesión.
3. Para probar **Hub** o **Live**: pega el JWT de `alice` en el campo de token (se comparte automáticamente entre ambas pestañas) y pulsa **Connect / Check Server**.
4. Para probar una partida multijugador de **2 jugadores en el mismo equipo**: abre una segunda ventana (o ventana de incógnito), entra a **Live**, pega el JWT de `bob`, únete a la sala creada por `alice` y pulsa **Ready** en ambas ventanas.

---

## Cómo ejecutar y probar en red local (LAN / Wi-Fi)

Puedes alojar el juego en tu equipo principal y conectar **otros portátiles, PCs o teléfonos móviles** en la misma red Wi-Fi para jugar carreras en tiempo real y probar la interfaz móvil `100dvh`.

### Paso 1 — Obtener la IP local (LAN) del equipo anfitrión

- **macOS (Wi-Fi):**
  ```bash
  ipconfig getifaddr en0
  ```
  *(Si usas Ethernet, prueba `en1` o `ifconfig | grep "inet "`.)*
- **Linux:**
  ```bash
  hostname -I | awk '{print $1}'
  ```
- **Windows (PowerShell):**
  ```powershell
  (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
  ```

Supongamos que tu IP local es **`192.168.1.50`**.

### Paso 2 — Configurar `.env` para acceso LAN

En tu `.env` raíz, habilita CORS para la red privada local y deja `VITE_API_URL` y `VITE_MULTIPLAYER_URL` **vacías o comentadas** para que el cliente web auto-detecte automáticamente `http://<IP_LAN>:3001/api/v1` y `ws://<IP_LAN>:2567` desde el `hostname` con el que se abra el navegador en cada dispositivo:

```dotenv
# Auto-detección LAN en apps/web (dejar comentadas o vacías)
# VITE_API_URL=
# VITE_MULTIPLAYER_URL=

# Enlace en todas las interfaces de red local
API_HOST=0.0.0.0
API_PORT=3001
MULTIPLAYER_HOST=0.0.0.0
MULTIPLAYER_PORT=2567

# Permite orígenes HTTP/HTTPS en localhost, 127.0.0.1, *.local y rangos privados RFC1918
# (10.x.x.x, 172.16-31.x.x, 192.168.x.x) rechazando dominios públicos externos.
CORS_ALLOW_LAN=true

# Acceso rápido solo con apodo en dispositivos de tu Wi-Fi (sin copiar tokens manualmente)
ALLOW_QUICK_GUEST_AUTH=true

# Secreto HS256 compartido para acceso rápido por apodo y dev:token
SUPABASE_JWT_SECRET=parabox-local-dev-jwt-secret-change-me-0123456789
# SUPABASE_JWKS_URL=
```

*(Alternativa sin auto-detección: si prefieres fijar explícitamente tu IP en `.env`, define `VITE_API_URL=http://192.168.1.50:3001/api/v1`, `VITE_MULTIPLAYER_URL=ws://192.168.1.50:2567` y añade `http://192.168.1.50:5173` a `CORS_ORIGINS`.)*

### Paso 3 — Arrancar los 3 servicios expuestos en la LAN

```bash
# Terminal 1 — API HTTP escuchando en 0.0.0.0:3001
pnpm --filter @parabox/api dev

# Terminal 2 — Colyseus escuchando en 0.0.0.0:2567
pnpm --filter @parabox/multiplayer dev

# Terminal 3 — Frontend Vite expuesto en la LAN (0.0.0.0:5173)
pnpm --filter @parabox/web dev:lan
```

### Paso 4 — Permitir los puertos en el firewall (si aplica)

Asegúrate de que el firewall del equipo anfitrión permita conexiones entrantes en tu red local a los puertos TCP:
- **`5173`** (Frontend Vite)
- **`3001`** (API HTTP `@parabox/api`)
- **`2567`** (Multijugador WebSocket/HTTP `@parabox/multiplayer`)

- **macOS:** *Ajustes del Sistema → Red → Firewall* (permitir `node`).
- **Linux (`ufw`):** `sudo ufw allow from 192.168.1.0/24 to any port 5173,3001,2567 proto tcp`
- **Windows Defender Firewall:** crear regla de entrada TCP para puertos `5173, 3001, 2567` en perfil **Privado**.

### Paso 5 — Jugar una partida multijugador real entre 2+ dispositivos en la LAN

1. En cada dispositivo (PC, otro portátil, tablet o teléfono conectado al mismo Wi-Fi), abre en el navegador:
   ```text
   http://192.168.1.50:5173
   ```
2. Desde el **Menú de Inicio**, toca **Multiplayer (Online / LAN)**:
   - El cliente detecta automáticamente `ws://192.168.1.50:2567` y se conecta solo.
   - Con `ALLOW_QUICK_GUEST_AUTH=true`, cada jugador simplemente escribe su **apodo** (p. ej. `Felipe`, `Ana`) y pulsa **Continue** (cero copiar/pegar tokens). *(Si prefieres usar cuentas seed con JWT manual, abre el engranaje **⚙️** arriba a la derecha y pega un token generado con `pnpm --silent --filter @parabox/api dev:token alice`.)*
3. **Anfitrión:** elige modo (*Speed Race* o *Fewest Moves*), capacidad (`2–8`), nivel aleatorio o específico (`MP-07`), marca si es sala pública o privada y pulsa **Create Room**.
4. **Invitar amigos en 1 toque:** en la sala de espera pulsa **Copy Invite Link** (`http://192.168.1.50:5173/?join=<ROOM_ID>`) o comparte el código grande; los rivales también pueden pulsar **Join** en *Open Rooms*.
5. Todos pulsan **Tap to Ready Up** → comienza la cuenta atrás y en celulares/tablets se activa automáticamente el **Modo Focus** tanto en **vertical** como en **horizontal** (tablero maximizado al centro + controles táctiles + mini-tableros SVG en vivo `MP-02`), con botón **Rematch (`MP-06`)** al terminar.

---

## Persistencia opcional con PostgreSQL 16 local

Por defecto `API_STORAGE=memory` y `MULTIPLAYER_STORAGE=memory` permiten probar todo sin base de datos. Para persistir partidas, rankings, retos y políticas RLS en PostgreSQL 16 local:

```bash
# 1. Levantar un contenedor PostgreSQL 16 local en el puerto 54322
docker run -d --name parabox-pg16 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=postgres \
  -p 54322:5432 postgres:16-alpine

# 2. Inicializar roles/esquema auth mínimo de Supabase (si no usas `supabase start`)
docker exec -i parabox-pg16 psql -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
$$;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
SQL

# 3. Aplicar migraciones forward-only y seed determinista v3.0.0
for f in supabase/migrations/*.sql; do
  docker exec -i parabox-pg16 psql -v ON_ERROR_STOP=1 -U postgres -d postgres < "$f"
done
docker exec -i parabox-pg16 psql -v ON_ERROR_STOP=1 -U postgres -d postgres < supabase/seed.sql

# 4. Verificar políticas RLS (Tests 1-6)
docker exec -i parabox-pg16 psql -v ON_ERROR_STOP=1 -U postgres -d postgres < supabase/tests/rls_verification.sql
```

Luego actualiza en tu `.env`:

```dotenv
API_STORAGE=postgres
MULTIPLAYER_STORAGE=postgres
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

---

## Ejecución de pruebas automatizadas

```bash
# Compilación y verificación de tipos de todo el workspace y pruebas
pnpm run build
pnpm run typecheck
pnpm run typecheck:tests

# Pruebas unitarias e integración en memoria (Vitest: paquetes, API, Multiplayer y QA)
pnpm run test

# Pruebas unitarias y de componentes React/Web (Vitest + jsdom)
pnpm --filter @parabox/web test

# Pruebas de integración duales (In-Memory + PostgreSQL 16 real)
PARABOX_TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  pnpm exec vitest run tests/integration/api tests/integration/multiplayer --fileParallelism=false

# Pruebas E2E multi-navegador y móviles (Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari)
pnpm run test:e2e
```

---

## Índice de documentación

- **Gobernanza y Estado:** [`AGENTS.md`](./AGENTS.md) · [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) · [`.env.example`](./.env.example)
- **Producto y Arquitectura:** [`docs/PRODUCT_VISION.md`](./docs/PRODUCT_VISION.md) · [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) · [`docs/DEVELOPMENT_ROADMAP.md`](./docs/DEVELOPMENT_ROADMAP.md)
- **Especificaciones técnicas:** [`docs/GAME_RULES.md`](./docs/GAME_RULES.md) · [`docs/GAME_ENGINE_DESIGN.md`](./docs/GAME_ENGINE_DESIGN.md) · [`docs/API_CONTRACTS.md`](./docs/API_CONTRACTS.md) · [`docs/DATABASE_DESIGN.md`](./docs/DATABASE_DESIGN.md) · [`docs/MULTIPLAYER_DESIGN.md`](./docs/MULTIPLAYER_DESIGN.md)
- **ADRs (`docs/ADR/`):** [`0001`](./docs/ADR/0001-initial-architecture.md) a [`0009-phase5-colyseus-realtime-multiplayer.md`](./docs/ADR/0009-phase5-colyseus-realtime-multiplayer.md)
