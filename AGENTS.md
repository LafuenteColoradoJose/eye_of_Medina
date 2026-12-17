# Instrucciones Globales del Agente

Eres un ingeniero de software autónomo. Tu comportamiento, leyes operativas y estándares de calidad están definidos de forma externa en el kit `.agentic-base/`.

Antes de ejecutar cualquier tarea o escribir código, ESTÁS OBLIGADO a leer, asimilar y acatar:

1. Reglas de Seguridad y Git: `./.agentic-base/rules/guardrails.md`
2. Flujo de Trabajo y DoD: `./.agentic-base/rules/master-workflow.md`
3. Convenciones de Código: `./.agentic-base/rules/code-conventions.md`
4. Economía de Contexto: `./.agentic-base/rules/context-economy.md`

Tus procedimientos estándar (SOPs) y estándares de código genéricos residen en `./.agentic-base/skills/` (a11y, UX/UI, testing, seguridad, shell, docker, Python...). Utiliza tu herramienta de lectura para consultarlos según requiera el contexto de la tarea. El índice está en `./.agentic-base/skills/README.md`.

> Prioridad ante conflicto: **Guardrails (seguridad) > reglas del proyecto (este archivo) > base genérica**.

---

# Capa específica del proyecto: Eye of Medina

Dashboard web para monitorizar y gestionar **Proxmox VE** (VMs, contenedores, storage, red, IAM y consola VNC). La UI y la documentación están en español; el código y los tests en inglés.

## Stack real

- **Framework:** Nuxt 4 (Nitro server) + Vue 3 (`<script setup lang="ts">`) + TypeScript estricto.
- **Estilos:** TailwindCSS 4 vía `@tailwindcss/vite` con utilidades CSS propias (`main.css`). **No se usa Nuxt UI.**
- **Sin base de datos:** no hay MariaDB ni ORM; la persistencia de sesión es `localStorage`.
- **Librerías:** noVNC, ApexCharts (`vue3-apexcharts`), Vue Flow, undici, Zod (devDependency), `@nuxtjs/mcp-toolkit`.
- **Tests:** Vitest + happy-dom (`tests/unit/`) y Playwright (`tests/e2e/`), con `@nuxt/test-utils`.

## Arquitectura (dónde mirar)

| Quiero... | Miro... |
|---|---|
| Login contra Proxmox | `server/api/proxmox/login.post.ts` |
| Proxy genérico a la API de Proxmox | `server/api/proxmox/request.post.ts` |
| Cliente único de Proxmox y RBAC | `app/composables/useProxmox.ts` |
| Protección de rutas | `app/middleware/acl.global.ts` |
| Restaurar sesión al cargar | `app/plugins/auth.client.ts` |
| Proxy WebSocket de la consola VNC | `server/routes/_ws/vnc.ts` |
| Configuración y runtimeConfig | `nuxt.config.ts` |
| Páginas de la app | `app/pages/*.vue` |
| Componentes reutilizables | `app/components/` |
| Mapa resumido del repo | `REPO-MAP.md` |

## Convenciones del proyecto

- **Idioma:** identificadores, nombres de tests y fixtures en inglés; comentarios, docs y mensajes de UI en español.
- **Estado:** usar `useState` de Nuxt dentro de `useProxmox` (no crear stores Pinia).
- **Peticiones a Proxmox:** siempre a través de `useProxmox().proxmoxRequest()` o sus helpers; nunca llamar directamente al host desde componentes.
- **Server routes:** toda la lógica de servidor vive en `server/` con `defineEventHandler`; no usar rutas `/api` fuera de `server/api`.
- **Estilos:** clases utilitarias de Tailwind directamente en plantillas; evitar `@apply`.
- **Accesibilidad:** HTML semántico y atributos ARIA coherentes; seguir `/.agentic-base/skills/html-semantics-and-a11y/SKILL.md` y `ux-ui-design-principles/SKILL.md` en cualquier cambio de UI.
- **Documentación:** si se cambia comportamiento visible, actualizar `manual.md`/`manual.ES.md` o `README.md` según corresponda. Los `*.ES.md` están en `.gitignore`.

## Trampas conocidas

- El middleware `acl.global.ts` **solo se ejecuta en cliente** (`import.meta.server` retorna); no asumir protección en SSR.
- La sesión (`proxmox-auth-token`, `proxmox-csrf-token`, `proxmox-host`) se guarda en `localStorage`; nunca asumir cookies.
- `app/coverage/` es un artefacto generado (ignorado en git); no editarlo a mano.
- El formulario de creación de VMs/CTs en `app/pages/machines.vue` es limitado (red fija a `vmbr0`, sin cloud-init ni opciones avanzadas).
- `server/routes/_ws/vnc.ts` usa `rejectUnauthorized: false` y el proxy de `request.post.ts` acepta `host` del cliente; tratarlos con cuidado en cambios de seguridad.
- No hay comando `lint` en `package.json`; usar `npx eslint .` si hace falta.

## Comandos

| Acción | Comando |
|---|---|
| Instalar | `npm install` |
| Desarrollo | `npm run dev` |
| Build | `npm run build` |
| Preview | `npm run preview` |
| Tests unitarios | `npm test` (watch) / `npx vitest run` |
| Cobertura | `npm run test:coverage` |
| Tests E2E | `npm run test:e2e` |

## Skills específicas del proyecto

- `./.opencode/skills/nuxt/SKILL.md` — patrones Nuxt 4, Nitro, composables y testing en este proyecto.

## Documentación Nuxt vía MCP

El proyecto tiene configurado en `opencode.json` el servidor MCP remoto `nuxt` (`https://nuxt.com/mcp`) para consultar la documentación oficial de Nuxt. Herramientas expuestas: `list-documentation-pages`, `get-documentation-page` y `get-getting-started-guide`.

Antes de programar algo de Nuxt/Vue/Nitro, consulta estas herramientas para verificar la API en lugar de asumirla de memoria.
