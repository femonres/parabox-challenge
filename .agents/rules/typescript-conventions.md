---
trigger: glob
globs: "*.ts, *.tsx, tsconfig*.json"
description: "Convenciones estrictas de TypeScript y validación con Zod en Parabox Challenge."
---

# Convenciones de TypeScript

1. **Modo estricto:** Mantener `"strict": true`, `"noUncheckedIndexedAccess": true` y `"exactOptionalPropertyTypes": true` (o equivalente definido en `tsconfig.base.json`).
2. **Cero `any`:** Prohibido usar `any` explícito o implícito. Usa `unknown` combinado con narrowing o esquemas Zod en fronteras externas.
3. **Tipado explícito en fronteras:** Todas las funciones, métodos y constantes exportadas de paquetes (`packages/shared`, `packages/game-engine`) deben declarar tipos de parámetros y retorno explícitos.
4. **Inmutabilidad en el motor:** En `packages/game-engine`, las funciones de transición (`step`) no deben mutar el estado de entrada; devuelve nuevas estructuras o copias inmutables.
5. **Validación con Zod:** Toda entrada HTTP, mensaje WebSocket, payload de nivel/replay y variable de entorno debe validarse con Zod antes de usarse.
6. **ESM y rutas limpias:** Usar imports ESM coherentes, evitar dependencias circulares y modelar errores de dominio con códigos tipados en lugar de strings libres.
