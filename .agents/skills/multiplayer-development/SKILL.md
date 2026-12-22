---
name: multiplayer-development
description: >-
  Skill especializada para desarrollar y probar salas autoritativas en tiempo
  real con Colyseus en apps/multiplayer (ciclo de vida, @colyseus/schema,
  autenticación JWT, reconexión y pruebas multi-cliente).
---

# Specialized Skill: Multiplayer Development

Procedimiento técnico para implementar y verificar salas Colyseus en `apps/multiplayer/`.

## Entradas
- Contrato de tarea de 8 puntos del `tech-lead`.
- Especificación en `docs/MULTIPLAYER_DESIGN.md` (`MP-01..MP-07`), `docs/API_CONTRACTS.md` y esquemas en `packages/shared/`.

## Pasos
1. **Validar acceso en frontera (`onAuth`):**
   - Verificar el JWT de Supabase antes de admitir al jugador y asociar `userId` a `client.sessionId`.
   - Rechazar entradas duplicadas o salas en estado `finished`/`aborted`.
2. **Ejecutar simulación autoritativa:**
   - Instanciar un estado independiente de `packages/game-engine` por jugador al iniciar `playing`.
   - Validar todo mensaje (`move`, `undo`, `reset`, `ready`) con Zod y aplicar *rate limiting*.
3. **Sincronizar estado con `@colyseus/schema`:**
   - Exponer únicamente el estado resumido requerido por el contrato evitando fugas de datos privados.
4. **Gestionar reconexión y persistencia:**
   - Configurar `allowReconnection` durante `playing` y resolver abandonos/desempates según `GR-11` y `MP-03`.
   - Persistir resultados oficiales en PostgreSQL solo desde servidor al entrar en `finished`.
5. **Ejecutar pruebas multi-cliente:**
   - Simular en Vitest latencia, acciones inválidas, reconexión y resolución simultánea.

## Resultados esperados
- Salas Colyseus autoritativas en `apps/multiplayer/` con pruebas multi-cliente pasando.

## Criterios de finalización
- Cero confianza en estado reportado por el cliente, reconexión verificada y suites Vitest en verde.

## Referencias
- [docs/MULTIPLAYER_DESIGN.md](../../../docs/MULTIPLAYER_DESIGN.md)
- [docs/API_CONTRACTS.md](../../../docs/API_CONTRACTS.md)
- [docs/GAME_RULES.md](../../../docs/GAME_RULES.md)
