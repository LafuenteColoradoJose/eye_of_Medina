# 🗺️ Mapa del repositorio

> Una página para que cualquier agente (o persona) sepa **dónde mirar sin explorar**.
> Última actualización: `2026-12-18`

## 1. Qué es

Eye of Medina es un dashboard web para monitorizar y gestionar clústeres Proxmox VE (VMs, contenedores LXC, storage, red, IAM y consola VNC). Está en desarrollo activo y su UI/documentación está en español.

Diagrama visual interactivo de login, proxy de Proxmox y consola VNC: [`ARCHITECTURE.html`](ARCHITECTURE.html).

## 2. Entry points

| Tipo | Ruta | Comando / nota |
|---|---|---|
| Arranque frontend | `app/app.vue`, `app/layouts/default.vue` | `npm run dev` (http://localhost:3000) |
| Página raíz / login | `app/pages/index.vue`, `app/components/login.vue` | |
| Proxy de autenticación | `server/api/proxmox/login.post.ts` | `POST /api/proxmox/login` |
| Proxy API genérico | `server/api/proxmox/request.post.ts` | `POST /api/proxmox/request` |
| Proxy consola VNC | `server/routes/_ws/vnc.ts` | WebSocket `/_ws/vnc` |
| Configuración | `nuxt.config.ts` | `NUXT_PUBLIC_PROXMOX_HOST`, `ALLOW_INSECURE_TLS` |

## 3. Estructura

| Carpeta | Contiene | Cuándo mirar |
|---|---|---|
| `app/composables/` | `useProxmox` (cliente + RBAC), `usePermissions`, `useUI` | Cualquier llamada a Proxmox o estado global |
| `app/pages/` | Páginas de dashboard, machines, storage, networks, IAM, console, resources | Añadir/modificar pantallas |
| `app/components/` | Componentes reutilizables (`nav`, `TasksDrawer`, gráficos, topología de red...) | UI compartida |
| `app/middleware/` | `acl.global.ts` (protección de rutas por permisos PVE) | Rutas nuevas o cambios de acceso |
| `app/plugins/` | `auth.client.ts` (restaura sesión desde localStorage) | Autenticación en cliente |
| `app/utils/` | `formatters.ts` | Formateo de bytes, tiempo, etc. |
| `server/api/proxmox/` | Endpoints proxy a Proxmox | Nuevas operaciones de servidor |
| `server/routes/_ws/` | Proxy WebSocket VNC | Consola remota |
| `tests/unit/` | Tests Vitest + happy-dom | Lógica y componentes |
| `tests/e2e/` | Tests Playwright + `@nuxt/test-utils` | Flujos completos |
| `.agentic-base/` | Submódulo del kit agéntico (reglas, skills, plantillas) | Consultar reglas/skills genéricas |
| `docs`/manuales | `README.md`, `manual.md`, `Eye_of_Medina.md` (+ versiones `.ES.md`) | Documentación de producto |

## 4. Cómo ejecutar y testear

| Acción | Comando |
|---|---|
| Instalar | `npm install` |
| Desarrollo | `npm run dev` |
| Tests | `npm test` (watch) · `npx vitest run` |
| Cobertura | `npm run test:coverage` |
| E2E | `npm run test:e2e` |
| Build | `npm run build` |
| Lint | No hay script; `npx eslint .` |
| Validar kit agéntico | `./.agentic-base/scripts/validate.sh` |

## 5. Dónde vive cada cosa

| Quiero... | Miro... |
|---|---|
| Añadir una operación Proxmox | `app/composables/useProxmox.ts` |
| Entender permisos de una ruta | `app/middleware/acl.global.ts` + `hasPermission()` |
| Cambiar el formulario de crear VM/CT | `app/pages/machines.vue` |
| Tocar la consola noVNC | `app/pages/console/[id].vue` + `server/routes/_ws/vnc.ts` |
| Red/topología | `app/pages/networks.vue`, `app/components/networks/` |
| Storage/ISOs | `app/pages/storage.vue` |
| Dashboard y gráficos | `app/pages/dashboard.vue`, `app/components/RealtimeChart.vue` |
| Formateadores | `app/utils/formatters.ts` |
| Configuración de entorno | `nuxt.config.ts`, `.env` (no versionado) |

## 6. Convenciones y trampas

- **Arquitectura:** Nuxt 4 + Nitro; el navegador nunca llama a Proxmox directamente, todo pasa por los proxies de `server/api/proxmox/`.
- **Nombres:** identificadores y tests en inglés; comentarios/docs/UI en español (ver `.agentic-base/rules/code-conventions.md`).
- **Trampas conocidas:**
  - `acl.global.ts` solo se ejecuta en cliente (`import.meta.server` retorna).
  - La sesión se guarda en `localStorage` (`proxmox-auth-token`, `proxmox-csrf-token`, `proxmox-host`).
  - `app/coverage/` es un artefacto generado (ignorado en git).
  - `*.ES.md` están en `.gitignore`.
- **No tocar sin cuidado:** `server/api/proxmox/request.post.ts` (SSRF si se acepta `host` arbitrario), `server/routes/_ws/vnc.ts` (`rejectUnauthorized: false`), lógica de permisos en `useProxmox`.

## 7. Glosario

| Término | Significado |
|---|---|
| PVE | Proxmox VE |
| QEMU / LXC | Tipo de máquina virtual / contenedor en Proxmox |
| Pool | Agrupación lógica de recursos en Proxmox |
| ACL | Regla de control de acceso por path y rol |

## 8. Deuda técnica conocida

- Formulario de creación de VMs/CTs básico (red fija a `vmbr0`, sin cloud-init, CPU type, root password en LXC) → limita paridad con Proxmox.
- Proxy VNC acepta `rejectUnauthorized: false` sin configuración → riesgo de TLS.
- `request.post.ts` acepta `host` desde el cliente → posible SSRF.
- Cobertura de tests muy reducida (1 test unitario y 2 E2E).
