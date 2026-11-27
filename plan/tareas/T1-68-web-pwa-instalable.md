---
id: T1-68
titulo: Web: PWA instalable con manifest y service worker
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-57]
requisitos: []
requiere_humano: false
---

## Objetivo

Hacer instalable la web (ADR 0005) con manifest, íconos y service worker de Vite, usando la cola de escritura sin conexión de `@crm/ui` (T1-57).

## Criterio de aceptación

- La app se instala y abre sin conexión en su cáscara; los pedidos a la API nunca se sirven desde la caché del service worker.
- Una versión nueva se activa sin dejar al usuario con una mezcla de versiones (aviso de actualización).
- e2e que simula sin conexión y vuelve.

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-68): manifiesto e íconos en `apps/web/public/`; service worker propio construido por Vite (plugin `crm:service-worker` en `apps/web/vite.config.ts`, sin dependencias nuevas: `vite-plugin-pwa`/Workbox sumaban un árbol grande al lockfile para lo que hacen ~70 líneas); lógica pura en `apps/web/src/pwa/` con tests (estrategia, precache, registro, aviso, cierre); e2e sobre el build a 375 y 1280 px.
- Hecho:
  - `public/manifest.webmanifest` (standalone, `es-AR`, `start_url` y `scope` en `/`) con íconos PNG de 192 y 512 px, uno enmascarable y el SVG, sacados del isologo de previ sobre la baldosa azul noche de la barra lateral; `apple-touch-icon` en `index.html`.
  - `src/pwa/sw.ts`: guarda la cáscara entera de su versión (todo el build más `public/`, `index.html` como `/`) en una caché por versión; una navegación abre el `index.html` de esa versión y un archivo del sitio sale de su caché (`ignoreVary`, porque los servidores mandan `Vary: Accept-Encoding`). La API, lo que no es GET y otros orígenes (Keycloak) van siempre a la red (`estrategia.ts`): ningún dato del CRM sale de la caché del worker.
  - Versión nueva sin mezcla: la versión es la huella del contenido del build (`precache.ts`), así cada publicación cambia `sw.js`. La primera instalación toma el control sola; una versión nueva espera: `registro.ts` avisa (`<AvisoDeVersion>` en la raíz de las rutas, también en el acceso), «Actualizar ahora» le manda `activar` al worker que espera y toda pestaña que tenía la versión anterior recarga una sola vez al cambiar de controlador; al activar se borran las cachés de versiones anteriores. Busca versiones nuevas al navegar, al volver la conexión y cada hora.
  - Cola sin conexión de T1-57: una sola cola por pestaña (`src/pwa/cola.ts`); `main.tsx` monta `escucharReconexion`; la shell muestra la franja «Sin conexión» con los envíos pendientes (`<EstadoDeConexion>`); «Cerrar sesión» pregunta antes de descartar pendientes (`src/pwa/cierre.ts`, con `prepararCierreDeSesion`).
  - El worker solo se registra en el build (`import.meta.env.PROD`). `playwright.config.ts` suma un segundo servidor (`vite build --outDir dist/e2e` + `vite preview` en el puerto siguiente) y los proyectos `pwa-movil-375` y `pwa-escritorio-1280`, que corren solo `e2e/pwa.spec.ts`: instalable, sin conexión y vuelve (con axe y sin scroll horizontal), la API nunca desde el worker, y versión nueva con aviso y recarga completa.
- Verificación: `pnpm verificar` en verde (125 archivos, 1161 tests); `pnpm --filter @crm/web e2e` 110 pasan (8 de la PWA).
- Para otra tarea: las pantallas de los módulos no pueden importar la cola de `apps/web`; si un módulo usa `enviarOEncolar` con su propia `crearColaSinConexion()`, la franja no se entera de sus cambios hasta la próxima lectura (las suscripciones son por instancia). Conviene que `@crm/ui` exponga una cola única o un contexto (`plataforma/ui`, otra tarea).
- La confirmación de cierre con pendientes usa `window.confirm` (accesible y sin dependencias); si se quiere el diálogo del design system, es una mejora de `plataforma/ui`.
