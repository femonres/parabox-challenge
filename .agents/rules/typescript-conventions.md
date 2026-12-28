---
trigger: glob
globs: "*.ts, *.tsx, tsconfig*.json"
description: "Convenciones estrictas de TypeScript y validación Zod."
---

# Convenciones de TypeScript

1. **Estricto:** mantener `strict`, `noUncheckedIndexedAccess` y `exactOptionalPropertyTypes` de `tsconfig.base.json`.
2. **Cero `any`:** usar `unknown` + narrowing o Zod en fronteras.
3. **Exportaciones tipadas:** parámetros y retornos explícitos en paquetes (`packages/*`).
4. **Inmutabilidad:** `packages/game-engine` nunca muta el estado de entrada.
5. **Zod y ESM:** validar toda entrada externa con Zod; imports ESM limpios y errores con códigos tipados.
