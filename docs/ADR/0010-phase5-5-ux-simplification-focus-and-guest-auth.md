# ADR-0010: Fase 5.5 — Optimización de Gobernanza Multiagente, Menú Intuitivo, Focus Mode Móvil/Tablet (Vertical y Horizontal) y Acceso Rápido LAN

- **Estado:** Aceptado
- **Fecha:** 2026-12-28
- **Autor:** `tech-lead`
- **Relacionado con:** `ADR-0008`, `ADR-0009`, `docs/API_CONTRACTS.md`, `AGENTS.md`

## 1. Decisiones

1. **Optimización de prompts y consumo de tokens (`AGENTS.md` + `.agents/**`):**
   - Eliminación de tablas/reglas duplicadas (`~61%` menos overhead fijo por turno).
   - Lectura quirúrgica bajo demanda (prohibido releer archivos ya inyectados o leer completos archivos `> 200` líneas), subagentes frescos por fase, reportes `≤ 20` líneas y `CI=1 NO_COLOR=1` en pruebas.
2. **Menú de Inicio Multiplataforma y Multijugador Sin Fricción (`apps/web`):**
   - Pantalla inicial **Home** con 4 tarjetas grandes (*Jugar/Campaña*, *Multijugador*, *Reto Diario y Rankings*, *Taller y Replays*), identidad editable del jugador y opciones técnicas (`URL`, `JWT` manual) ocultas en modal **⚙️ Ajustes**.
   - Multijugador con auto-detección y auto-conexión al entrar, flujo directo *Crear Sala* / *Unirse con Código* / *Salas Abiertas* y enlaces de invitación `?join=<ROOM_ID>`.
3. **Acceso Rápido por Apodo para Local/LAN (Opción A — *fail-closed* por defecto):**
   - Nuevos endpoints `POST /guest-token` (`@parabox/multiplayer`) y `POST /api/v1/auth/guest` (`@parabox/api`) validados con `GuestTokenRequestSchema` (`username`, `clientId?`), *rate-limited* por IP (`15 req/min`), emitiendo un JWT HS256 estándar con `sub = userId` y claim `username` firmado con `SUPABASE_JWT_SECRET`.
   - Desactivados por defecto (`ALLOW_QUICK_GUEST_AUTH=false` → HTTP `403`); solo se habilitan cuando `ALLOW_QUICK_GUEST_AUTH=true` en `.env` local/LAN. `GET /health` y `GET /api/v1/health` exponen `guestAuthEnabled?: boolean`.
4. **Modo Focus Automático en Celular y Tablet (Vertical y Horizontal):**
   - Hook unificado `useViewportMode()` activando Focus Mode automáticamente en celular y tablet (`pointer: coarse`, `max-width: 1180px`, o `max-height: 600px`) tanto en `portrait` como en `landscape`.
   - En `landscape` (celular `844×390`, tablet `1024×768` / `1180×820`): grid de 3 columnas `100dvh × 100vw` sin scroll (D-pad izquierdo · Tablero Phaser 3 maximizado al centro · HUD/acciones/mini-tableros `MP-02` a la derecha).
