---
name: database-management
description: >-
  Skill especializada para gestionar el esquema PostgreSQL y Supabase en
  supabase/: migraciones SQL forward-only, políticas Row Level Security (RLS),
  índices y seeds locales deterministas.
---

# `database-management`

Procedimiento para `supabase/**`:
1. **Migraciones *forward-only*:** crear archivo con timestamp en `supabase/migrations/`; nunca editar migraciones ya integradas en `develop`/`main`.
2. **RLS estricto:** `ENABLE ROW LEVEL SECURITY` en toda tabla nueva con políticas de mínimo privilegio; bloquear escrituras directas de cliente en tablas autoritativas.
3. **Índices y seeds:** mantener índices de rankings/retos y `supabase/seed.sql` idempotente sin secretos.
4. **Solo local:** probar migración limpia y `rls_verification.sql` en PG16 local; prohibido `supabase db push` o mutar bases remotas sin autorización.
