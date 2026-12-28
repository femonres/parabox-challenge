---
trigger: always_on
description: "Requisitos obligatorios de seguridad: cero secretos, RLS, anti-cheat autoritativo, Zod y sandbox."
---

# Requisitos de Seguridad

1. **Cero secretos:** prohibido leer/escribir/commitear `.env`, claves API o JWT reales (solo `.env.example` ficticio).
2. **RLS obligatorio:** toda tabla en `supabase/` lleva RLS activo y políticas de mínimo privilegio.
3. **Anti-cheat autoritativo:** validar siempre replays (`apps/api`) y estados en vivo (`apps/multiplayer`) con `packages/game-engine`.
4. **Validación Zod y límites:** validar toda entrada externa (HTTP, WS, niveles, replays) acotando tamaño, tasa y profundidad.
5. **Auth en frontera:** verificar JWT en rutas protegidas de `apps/api` y en `onAuth` de Colyseus; cualquier flag de desarrollo (p. ej. guest token) es *fail-closed* por defecto.
6. **Sandbox y hook:** respetar `commandExecutionPolicy: sandbox` y `.agents/hooks/guard-workspace.mjs`.
