---
name: database-management
description: >-
  Procedimiento para gestionar el esquema PostgreSQL y Supabase en supabase/:
  migraciones SQL forward-only, políticas Row Level Security (RLS), índices y
  seeds locales. Usar al modificar tablas, políticas o datos de prueba.
---

# Database Management

Procedimiento obligatorio para cualquier cambio en `supabase/`.

## Pasos

1. **Alinear con el diseño:**
   - Consultar `docs/DATABASE_DESIGN.md` y verificar que las decisiones `DB-01..DB-06` relevantes estén resueltas.
2. **Escribir migración forward-only:**
   - Crear un nuevo archivo SQL con marca de tiempo en `supabase/migrations/`.
   - Prohibido editar migraciones ya integradas en `develop` o `main`.
3. **Aplicar RLS obligatorio:**
   - Toda tabla nueva debe incluir `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` y políticas explícitas de lectura/escritura.
   - Asegurar que tablas autoritativas (`solutions`, `daily_challenges`, `multiplayer_matches`) bloqueen inserciones directas desde rol `authenticated`/`anon`.
4. **Indexar consultas críticas:**
   - Añadir índices para rankings (`level_version_id, move_count, duration_ms`), búsquedas de amigos y retos diarios.
5. **Actualizar seeds locales:**
   - Mantener `supabase/seed.sql` idempotente y libre de secretos o datos reales de usuarios.
6. **Verificación local únicamente:**
   - Validar sintaxis, migración limpia y pruebas de RLS en entorno local. **Nunca** ejecutar `supabase db push` ni mutar bases remotas sin autorización explícita del usuario.
