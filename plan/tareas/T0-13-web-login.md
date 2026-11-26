---
id: T0-13
titulo: Web: login OIDC con Keycloak y guardas por rol
etapa: 0
modulo: apps/web
estado: hecha
depende: [T0-10, T0-06]
requisitos: [REQ-PLA-006]
requiere_humano: false
---

## Objetivo

Login OIDC con PKCE contra el realm `crm`, refresco de token, cierre de sesión, cliente HTTP que adjunta el token y guardas de ruta por rol. Pantalla de acceso con `impeccable`.

## Criterio de aceptación

- E2E: login con el usuario de ejemplo del concesionario y logout
- REQ-PLA-006: el usuario CNRT no ve acciones de escritura
- Sesión vencida → vuelve al login sin perder la ruta

## Fuentes

- docs/adr/0004 y 0005

## Notas

Plan (variante autónoma, la spec es este archivo):

1. `src/sesion/usuario.ts`: usuario de la interfaz desde el access token (sin verificar firma: eso lo hace la API), catálogo de roles espejo de `@crm/identidad` (test que los compara para toda combinación) y `puedeEscribir` (la CNRT quita la escritura aunque se combine con otro rol).
2. `src/sesion/retorno.ts`: la ruta de retorno (`?volver=` y estado OIDC) solo acepta rutas internas (sin redirección abierta) y nunca vuelve a `/acceso`.
3. `src/api.ts`: `crearClienteHttp` adjunta `Authorization: Bearer`, ante un 401 renueva una vez y repite; si no puede, da la sesión por vencida.
4. `src/sesion/sesion.ts`: `Sesion` sobre `UserManager` de `oidc-client-ts` (code + PKCE S256, cliente público `crm-web`, tokens en sessionStorage, renovación automática con el token de refresco, cierre en Keycloak con vuelta a `/acceso?motivo=salida`).
5. `src/sesion/guardas.ts` y `rutas.tsx`: layout `_app` con `exigirSesion` (sin sesión → `/acceso?volver=<ruta>`), `/acceso` y `/acceso/retorno` fuera del layout, ruta de escritura `/modulos/$slug/nuevo` con `exigirEscritura` (la CNRT ve «solo lectura»). Sesión vencida → `/acceso?motivo=vencida&volver=<ruta>`.
6. Pantalla de acceso con `impeccable` + `/delta4c-dev:ui` dentro del mundo «Informe de gestión» (portada con doble filete, una sola acción, aviso del motivo y «Qué ve cada cuenta» con la norma de cada perfil); sesión en la banda (nombre, rol, «Salir») y en el cajón del teléfono.
7. E2E con un Keycloak de prueba dentro de Playwright (CI no tiene Keycloak), a 375 y 1280 px con axe.

Hecho (2026-11-26):

- Dependencias de `apps/web`: `oidc-client-ts@3.5.0` (exacta) y `@crm/identidad` como devDependency solo para el test que contrasta el catálogo de roles (el índice de `@crm/identidad` arrastra Fastify y no se puede importar en el navegador).
- Tests (Vitest): `sesion/usuario.test.ts`, `retorno.test.ts`, `sesion.test.ts`, `guardas.test.ts`, `pantallas.test.tsx` y `api.test.ts`. REQ-PLA-006 en los títulos de los que cubren «la CNRT no ve acciones de escritura» (componente `<Escritura>`, guarda por rol y catálogo contra `rolPermite`).
- E2E: `e2e/acceso.spec.ts` (login y logout del concesionario con PKCE verificado y token adjunto a la API; CNRT sin «Nuevo registro» y con «solo lectura» en la ruta de alta; concesionario con la acción; sesión vencida por reloj y por 401 de la API, volviendo a la misma ruta; error de Keycloak al volver). `e2e/oidc-falso.ts` arma los tokens con los usuarios de `plataforma/identidad/keycloak/realm-crm.json`. `e2e/shell.spec.ts` arranca con `conSesionIniciada()` (la shell ahora exige sesión).
- Humo manual contra el Keycloak real (`docker compose --profile identidad`, web en :5173): login de `cnrt`, token con `aud: crm-api`, `typ: Bearer`, roles `[cnrt]`, sin «Nuevo registro» y logout. No queda en el repo (necesita Keycloak).
- Verificación: `pnpm verificar` en verde y `pnpm --filter @crm/web e2e` 26/26.
- Revisión: no había herramienta para lanzar los revisores en contexto limpio de `/delta4c-dev:revision` en esta corrida; se hizo una pasada propia sobre el diff y se corrigieron: el canje del código queda atado a su URL, el botón «Ingresar» se libera al volver con «atrás» desde Keycloak (bfcache) y la sesión de la banda se corta con puntos suspensivos. Conviene que la PR pase por los revisores.
- REQ-PLA-006 queda `en-curso`: su criterio completo (auditoría de cada consulta de la CNRT conectada en la API) lo cierra T0-11, que es quien lo pasa a `hecho`.

Pendiente fuera de `apps/web` (para otras tareas, no se tocó acá):

- `.env.example` (archivo de control): documentar `VITE_OIDC_EMISOR` y `VITE_OIDC_CLIENTE`. Sin ellas la web usa `http://localhost:8080/realms/crm` y `crm-web`; un despliegue tiene que definirlas.
- `plataforma/identidad/keycloak/realm-crm.json`: `redirectUris` y `webOrigins` de `crm-web` solo admiten `http://localhost:5173`; los entornos desplegados van a necesitar los suyos.
- `@crm/identidad` podría exportar un subpath sin Fastify (por ejemplo `@crm/identidad/permisos`) para que la web use el catálogo de roles directamente en lugar del espejo de `usuario.ts`.
- La ruta `/modulos/$slug/nuevo` es la ruta de escritura de cada módulo; hoy muestra que el alta llega con el módulo. Cuando un módulo se habilite, su formulario reemplaza esa pantalla.
