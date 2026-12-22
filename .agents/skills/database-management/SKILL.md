---
name: database-management
description: >-
  Skill especializada para gestionar el esquema PostgreSQL y Supabase en
  supabase/: migraciones SQL forward-only, políticas Row Level Security (RLS),
  índices y seeds locales deterministas.
---

# Specialized Skill: Database Management

Procedimiento técnico para evolucionar el esquema y seguridad de base de datos en `supabase/`.

## Entradas
- Contrato de tarea de 8 puntos del `tech-lead`.
- Modelo y decisiones en `docs/DATABASE_DESIGN.md` (`DB-01..DB-06`) y `docs/API_CONTRACTS.md`.

## Pasos
1. **Alinear con el modelo de datos:**
   - Confirmar que las decisiones `DB-01..DB-06` afectadas están resueltas antes de crear tablas o índices.
2. **Crear migración *forward-only*:**
   - Añadir un nuevo archivo SQL con marca de tiempo en `supabase/migrations/`.
   - Nunca modificar migraciones ya integradas en `develop` o `main`.
3. **Aplicar Row Level Security (RLS):**
   - Habilitar `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` en toda tabla nueva con políticas explícitas de mínimo privilegio.
   - Bloquear inserciones directas desde clientes (`authenticated`/`anon`) en tablas autoritativas (`solutions`, `daily_challenges`, `multiplayer_matches`).
4. **Optimizar índices y mantener seeds locales:**
   - Indexar rankings (`level_version_id, move_count, duration_ms`), retos diarios y amistades.
   - Mantener `supabase/seed.sql` idempotente, sin secretos ni datos reales.
5. **Validar únicamente en local:**
   - Probar migración limpia desde cero y políticas RLS en local. **Prohibido** ejecutar `supabase db push` o mutar bases remotas sin autorización explícita.

## Resultados esperados
- Migraciones SQL *forward-only*, políticas RLS verificadas y seeds locales reproducibles.

## Criterios de finalización
- Aplicación limpia en local sin errores y verificación positiva/negativa de políticas RLS.

## Referencias
- [docs/DATABASE_DESIGN.md](../../../docs/DATABASE_DESIGN.md)
- [.agents/rules/security-requirements.md](../../rules/security-requirements.md)
