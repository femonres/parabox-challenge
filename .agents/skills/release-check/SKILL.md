---
name: release-check
description: >-
  Skill operacional de verificación previa a release (/release-check) coordinada
  por QA Engineer y Tech Lead. Valida estado Git, seguridad, migraciones y suites
  completas sin publicar ni desplegar automáticamente.
---

# `/release-check`

Checklist Go / No-Go previo a promover `develop` → `main`:
1. **Git y docs:** árbol limpio (respetando archivos locales no versionados), cero worktrees huérfanos, `PROJECT_STATUS.md` y `README.md` al día.
2. **Seguridad y BD:** cero secretos/`.env` rastreados; migraciones SQL *forward-only* + `rls_verification.sql` pasando en PG16 local.
3. **Batería completa (`CI=1 NO_COLOR=1`):** `pnpm run build`, `typecheck`, `typecheck:tests`, `test`, `@parabox/web test`, integración dual PG16 y Playwright E2E multi-navegador/responsive.
4. **Restricción:** nunca ejecutar `git push`, `publish` ni despliegues sin autorización explícita del usuario.
