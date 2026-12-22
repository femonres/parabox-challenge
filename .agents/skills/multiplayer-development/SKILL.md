---
name: multiplayer-development
description: >-
  Procedimiento para desarrollar y probar salas autoritativas en tiempo real con
  Colyseus en apps/multiplayer. Usar al implementar salas, sincronización de
  estado, autenticación JWT, reconexión o pruebas multi-cliente.
---

# Multiplayer Development

Procedimiento obligatorio para cualquier trabajo en `apps/multiplayer/`.

## Pasos

1. **Consultar contratos y diseño:**
   - Leer `docs/MULTIPLAYER_DESIGN.md`, `docs/API_CONTRACTS.md` (sección WebSocket) y revisar los esquemas en `packages/shared`.
2. **Implementar autenticación y entrada segura:**
   - Validar el JWT de Supabase en `onAuth` antes de aceptar conexiones en la sala.
   - Rechazar entradas duplicadas o salas en estado `finished`/`aborted`.
3. **Simulación autoritativa por jugador:**
   - Instanciar un estado independiente de `packages/game-engine` por jugador al iniciar `playing`.
   - Validar cada mensaje (`move`, `undo`, `reset`, `ready`) con Zod y aplicar *rate limiting*.
4. **Sincronización con `@colyseus/schema`:**
   - Exponer únicamente el estado resumido necesario para oponentes y progreso, evitando fugas de datos privados.
5. **Reconexión y cierre limpio:**
   - Configurar `allowReconnection` durante `playing` y manejar timeouts/desconexiones determinando ganador/abandono según `GR-11`.
   - Persistir el resultado oficial en PostgreSQL solo desde el servidor al entrar en `finished`.
6. **Pruebas:**
   - Ejecutar pruebas Vitest multi-cliente simulando latencia, acciones inválidas, reconexión y finalización simultánea.
