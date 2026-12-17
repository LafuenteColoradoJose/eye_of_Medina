---
name: nuxt
description: Patrones de Nuxt 4, Vue 3, Nitro, Tailwind 4 y testing aplicados a Eye of Medina (por ejemplo al añadir páginas, componentes, composables, endpoints de servidor o tests).
---

# 🎯 Propósito

Desarrollar y mantener Eye of Medina respetando la arquitectura real del proyecto:
Nuxt 4 (Nitro) + Vue 3 con `<script setup lang="ts">` + TypeScript estricto +
TailwindCSS 4, con toda la comunicación con Proxmox centralizada en
`app/composables/useProxmox.ts`. **No se usa Nuxt UI ni MariaDB.**

# 🚦 Cuándo usarla (Triggers)

Activa esta skill cuando:

- Se pida crear o modificar una página, layout, componente o composable en `app/`.
- Se añada o cambie un endpoint en `server/` (API de Proxmox o cualquier ruta Nitro).
- Se pregunte por convenciones de Nuxt/Vue/TypeScript/Tailwind en este repositorio.
- Se vayan a escribir o actualizar tests con Vitest o Playwright.

# 📋 Prerrequisitos (Pre-flight checks)

Antes de escribir código:

1. Lee `AGENTS.md` y `REPO-MAP.md` en la raíz.
2. Comprueba si ya existe un composable, helper o endpoint reutilizable en
   `app/composables/`, `app/utils/` o `server/api/`.
3. Si la tarea toca Proxmox, revisa la firma de `useProxmox()` antes de añadir helpers.
4. Si la tarea es de UI, consulta las skills genéricas
   `.agentic-base/skills/html-semantics-and-a11y/SKILL.md` y
   `.agentic-base/skills/ux-ui-design-principles/SKILL.md`.

# 🛠️ Flujo de Trabajo (SOP)

## Paso 1: Investigación (Discovery)

- Usa CodeGraph (`codegraph_explore` / `codegraph_context`) para preguntas estructurales.
- Usa `grep`/lectura solo para texto literal o cuando ya tengas el archivo abierto.
- Para dudas de API oficial de Nuxt 4, consulta primero el MCP `nuxt`
  (`list-documentation-pages` / `get-documentation-page` / `get-getting-started-guide`)
  antes que fiarte de memoria; la matriz de referencias está en `.agent/rules/code-style-guide.md`.

## Paso 2: Implementación

### Páginas y componentes

- Todos los archivos de app viven bajo `app/`: `app/pages/`, `app/components/`,
  `app/composables/`, `app/layouts/`, `app/utils/`.
- Usa `<script setup lang="ts">`; no uses Options API ni `export default` en `.vue` salvo `definePageMeta`/`defineOptions`.
- Tailwind 4 en plantillas; evita `@apply`; respeta los tokens de `app/assets/css/main.css`.
- Los mensajes de UI van en español.
- No uses Nuxt UI; los componentes base son propios y Tailwind.
- Para imágenes, usa `<NuxtImg>` cuando aporte optimización.
- Añade `useSeoMeta()` en páginas nuevas.

### Estado y composables

- El estado de autenticación/permissions vive en `useProxmox()` vía `useState`.
- El estado de UI (tema, etc.) está en `app/composables/useUI.ts`.
- No introduzcas Pinia salvo petición explícita del usuario.
- Recuerda que `useProxmox()` reutiliza claves `useState` globales; respeta las existentes.

### Comunicación con Proxmox

- Cliente único: `useProxmox().proxmoxRequest(endpoint, method, host, body)`.
- En navegador todo pasa por `/api/proxmox/request`; en servidor por `$fetch` directo.
- Añade helpers nuevos en `useProxmox()` (por ejemplo `listX`, `createX`) en vez de llamar a `$fetch` en componentes.
- Tipos específicos de respuesta con interfaces; evita `any` gratuito en código nuevo.
- Para operaciones de escritura, envía objetos planos: el proxy los convierte a `application/x-www-form-urlencoded`.

### Endpoints de servidor

- Usa `defineEventHandler` y `readBody` de `h3`.
- Valida cuerpos con Zod si añades datos nuevos de usuario.
- No expongas credenciales ni logs sensibles.
- Mantén el patrón de manejo de errores con `setResponseStatus` y respuesta `{ success: false, message }`.

### Middleware y auth

- La protección de rutas está en `app/middleware/acl.global.ts` y solo corre en cliente.
- Si añades una ruta protegida, actualiza también ese middleware siguiendo los permisos PVE existentes.

## Paso 3: Validación

- Unitarios: `npx vitest run` (configuración en `vitest.config.ts`, entorno `happy-dom`).
- E2E: `npm run test:e2e` (Playwright, levanta Nuxt vía `@nuxt/test-utils`).
- Comprueba TypeScript con `npx nuxt typecheck` si está disponible o `npm run build` antes de cerrar cambios importantes.
- No modifiques umbrales de cobertura ni borres tests para "poner verde".

# 🛑 Reglas y Restricciones (Anti-patrones)

- **NUNCA** instales o uses Nuxt UI, MariaDB, `nuxt-auth-utils` ni Pinia en este proyecto.
- **NUNCA** llames directamente al host de Proxmox desde páginas/componentes.
- **NUNCA** escribas credenciales o tokens en el repo.
- **SIEMPRE** mantén los comentarios y la documentación en español, e identificadores/tests en inglés.
- **SIEMPRE** respeta la estructura Nuxt 4 (`app/` para la app, `server/` para Nitro).

# 💡 Ejemplo

```ts
// Añadir un helper en useProxmox() y usarlo desde una página
listTemplates: async (node: string) =>
  proxmoxRequest(`/nodes/${encodeURIComponent(node)}/storage/local/content?content=vztmpl`, 'GET')
```
