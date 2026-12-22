---
trigger: always_on
description: "Requisitos de seguridad, gestión de secretos, RLS, anti-cheat autoritativo y permisos de ejecución."
---

# Requisitos de Seguridad

1. **Cero secretos en el repositorio:** Prohibido incluir claves API, tokens JWT, contraseñas o archivos `.env` reales. Solo se permite `.env.example` con valores ficticios.
2. **Row Level Security (RLS):** Toda tabla de usuario o juego en PostgreSQL (`supabase/`) debe tener RLS habilitado y políticas explícitas de mínimo privilegio.
3. **Anti-cheat autoritativo:** Nunca confiar en contadores de movimientos, estados resueltos o tiempos reportados por el cliente; verificar siempre en `apps/api` o `apps/multiplayer` mediante `packages/game-engine`.
4. **Validación y límites de entrada:** Todo payload externo (niveles del editor, replays, mensajes Colyseus) debe validarse con Zod y acotarse en tamaño y profundidad recursiva para evitar DoS.
5. **Auth en frontera:** Verificar JWT de Supabase en endpoints protegidos de `apps/api` y en `onAuth` de las salas Colyseus.
6. **Ejecución segura:** Mantener `commandExecutionPolicy: sandbox` y respetar el hook `PreToolUse` (`.agents/hooks/guard-workspace.mjs`). No ejecutar comandos destructivos ni mutaciones remotas sin autorización.
