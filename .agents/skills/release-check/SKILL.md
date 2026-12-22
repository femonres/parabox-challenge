---
name: release-check
description: >-
  Workflow de verificación previa a release coordinado por QA Engineer y Tech
  Lead. Ejecuta suites completas, valida estado Git, migraciones y ausencia de
  secretos. Nunca publica ni despliega automáticamente.
---

# Workflow: Release Check

Ejecutar antes de promover cambios de `develop` a `main` o preparar una entrega.

## Pasos

1. **Verificar estado Git y documentación:**
   - Confirmar working tree limpio, sin worktrees huérfanos y `PROJECT_STATUS.md` actualizado.
2. **Auditar seguridad e higiene:**
   - Comprobar que no hay credenciales, `.env` reales ni archivos temporales rastreados.
   - Comprobar que todas las migraciones SQL en `supabase/migrations/` son *forward-only* y tienen RLS.
3. **Ejecutar batería completa de verificación:**
   - Typecheck y lint en todo el monorepo.
   - Suites Vitest (motor, contratos, API, multijugador).
   - Suites Playwright E2E en Chromium, Firefox y WebKit.
4. **Emitir veredicto Go / No-Go:**
   - Documentar exactamente qué comandos corrieron, conteos reales y cualquier fallo o limitación.
5. **Restricción estricta:**
   - **No publicar paquetes, no hacer `git push` ni desplegar a producción** sin autorización explícita del usuario.
