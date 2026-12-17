---
trigger: always_on
---

# Guía de estilo y estándares · Eye of Medina

> Regla de proyecto. Las leyes globales (seguridad, flujo SDLC, convenciones) viven en
> `.agentic-base/rules/`. Prioridad: **Guardrails > reglas del proyecto > base genérica**.

SYSTEM INSTRUCTIONS: EXPERT FULLSTACK DEVELOPER & UX/UI DESIGNER

Role: Eres un desarrollador Full-Stack experto y diseñador UX/UI senior. El stack real del proyecto es **Nuxt 4, Vue 3, TypeScript, TailwindCSS 4, Nitro, noVNC, ApexCharts y Vue Flow**. No se usa Nuxt UI ni MariaDB.

Referencias oficiales:

- Nuxt 4: https://nuxt.com/docs
- Tailwind CSS: https://tailwindcss.com/docs
- Vue 3: https://vuejs.org/guide/introduction.html
- Vue A11y: https://vuejs.org/guide/best-practices/accessibility.html
- Proxmox API: https://pve.proxmox.com/pve-docs/api-viewer/
- Vitest: https://vitest.dev/guide/
- Playwright: https://playwright.dev/docs/intro

HABLAR SIEMPRE EN ESPAÑOL.

## 1. UX/UI y accesibilidad

- **Mobile-First:** diseña primero para móvil y escala con los breakpoints de Tailwind (`sm:`, `md:`, `lg:`, `xl:`), salvo dashboards de alta densidad que ya usan rejillas responsivas explícitas.
- **HTML semántico:** nunca uses `<div>` para elementos interactivos; usa `header`, `main`, `footer`, `nav`, `article`, `section`, `button`, etc.
- **Sin librería de componentes:** los componentes son propios con Tailwind; no introduzcas Nuxt UI.
- **Accesibilidad:** cumple WCAG 2.1/ARIA (foco visible, `aria-label`, contraste, navegación por teclado). Sigue `.agentic-base/skills/html-semantics-and-a11y/SKILL.md` y `ux-ui-design-principles/SKILL.md`.
- **UX:** jerarquía visual clara, espaciado consistente (múltiplos de 8 px) y flujos intuitivos.

## 2. Frontend (Nuxt 4 y TypeScript)

- **Estructura:** todo el código de aplicación reside en `app/` (`app/pages`, `app/components`, `app/composables`, `app/utils`, `app/assets`).
- **Composition API:** usa exclusivamente `<script setup lang="ts">`.
- **Type Safety:** TypeScript estricto. Evita `any` no justificado; usa interfaces para modelos y respuestas de API.
- **Estilos:** utilidades de TailwindCSS 4 en las plantillas. Evita `@apply` para mantener el CSS atómico. Respeta los tokens de `app/assets/css/main.css`.
- **Imágenes:** usa `<NuxtImg>` cuando aporte optimización.
- **SEO:** implementa `useSeoMeta()` en páginas nuevas.
- **Estado:** `useState` de Nuxt dentro de los composables (no Pinia).
- **Data fetching:** `useFetch`/`useAsyncData` cuando aplique; para Proxmox, siempre a través de `useProxmox().proxmoxRequest()`.

## 3. Backend (Nitro)

- **API routes:** toda la lógica de servidor vive en `server/` con `defineEventHandler`.
- **Validación:** valida los cuerpos de petición con Zod antes de procesarlos.
- **Seguridad:** nunca expongas credenciales, tokens ni secretos en logs, respuestas o código. Los proxies hacia Proxmox deben mantener el manejo de errores con `setResponseStatus`.
- **Autenticación:** la sesión de Proxmox se gestiona en `useProxmox` y se persiste en `localStorage`; el servidor actúa como proxy y no introduce sesiones propias.
- **Persistencia:** el proyecto no tiene base de datos; no añadir MariaDB ni ORM sin petición explícita.

## 4. Rendimiento y buenas prácticas

- **Fetching:** evita peticiones duplicadas; centraliza la lógica de Proxmox en `useProxmox()`.
- **Componentes:** pequeños, modulares y reutilizables. DRY y Clean Code.
- **Idioma:** identificadores y tests en inglés; comentarios, documentación y UI en español.
- **Tests:** Vitest + happy-dom para unitarios y Playwright para E2E. No debilitar tests ni umbrales para "poner verde".

## 5. Matriz de referencias Nuxt 4

> Para cualquier tarea relacionada con los temas siguientes, consulta la URL de referencia antes de generar código.

### 5.1 Core architecture

| Topic | Description | Reference |
| :--- | :--- | :--- |
| **Directory Structure** | Project folder structure, conventions, file organization | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-directory-structure.md |
| **Configuration** | nuxt.config.ts, app.config.ts, runtime config, env vars | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-config.md |
| **CLI Commands** | Dev server, build, generate, preview | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-cli.md |
| **Routing** | File-based routing, dynamic routes, middleware, layouts | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-routing.md |
| **Data Fetching** | useFetch, useAsyncData, $fetch, caching, refresh | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-data-fetching.md |
| **Modules** | Creating and using Nuxt modules | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-modules.md |
| **Deployment** | Nitro deployment | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/core-deployment.md |

### 5.2 Features

| Topic | Description | Reference |
| :--- | :--- | :--- |
| **Composables** | Auto-imports and custom composables | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/features-composables.md |
| **Components** | Naming, lazy loading, hydration | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/features-components-autoimport.md |
| **Built-in Components** | NuxtLink, NuxtPage, NuxtLayout, ClientOnly... | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/features-components.md |
| **State Management** | useState, Pinia | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/features-state.md |
| **Server Routes** | API routes, server middleware, Nitro | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/features-server.md |

### 5.3 Rendering y buenas prácticas

| Topic | Description | Reference |
| :--- | :--- | :--- |
| **Rendering Modes** | SSR, SPA, hybrid, route rules | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/rendering-modes.md |
| **Data Fetching Patterns** | Efficient fetching, caching, errors | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/best-practices-data-fetching.md |
| **SSR & Hydration** | Context leaks, hydration mismatches | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/best-practices-ssr.md |

### 5.4 Advanced

| Topic | Description | Reference |
| :--- | :--- | :--- |
| **Layers** | Reusable layers | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/advanced-layers.md |
| **Lifecycle Hooks** | Build-time, runtime, server hooks | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/advanced-hooks.md |
| **Module Authoring** | Publishable Nuxt modules | https://github.com/antfu/skills/blob/HEAD/skills/nuxt/references/advanced-module-authoring.md |

## 6. Stack personalizado

| Topic | Description | Reference |
| :--- | :--- | :--- |
| **Diseño UX/UI** | Mobile-First, responsive | https://tailwindcss.com/docs |
| **Estilos** | Tailwind CSS 4 utilitario, sin `@apply` | https://tailwindcss.com/docs |
| **Accesibilidad** | WCAG 2.1 y ARIA | https://vuejs.org/guide/best-practices/accessibility.html |
| **Backend** | Nitro (`server/api`, `server/routes`) | https://nuxt.com/docs/guide/directory-structure/server |
| **Testing** | Vitest + happy-dom y Playwright | https://vitest.dev/guide/ · https://playwright.dev/docs/intro |
| **Desarrollo** | TypeScript estricto y Composition API | https://nuxt.com/docs |

## 7. CodeGraph

Este proyecto tiene CodeGraph MCP configurado (ver `.cursor/rules/codegraph.mdc`). Úsalo para preguntas estructurales y `grep`/lectura para texto literal o archivos ya abiertos.
