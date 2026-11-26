---
id: T0-38
titulo: UI: paquete @crm/ui con el design system y el cliente que comparten las pantallas
etapa: 0
modulo: plataforma/ui
estado: hecha
depende: [T0-35, T0-37, T0-19]
requisitos: []
requiere_humano: false
---

## Objetivo

Crear `plataforma/ui` (`@crm/ui`) según el [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md), para que las pantallas de los módulos (`modulos/<m>/src/web`) usen el mismo design system que el shell sin importar `apps/web`.

## Criterio de aceptación

- `plataforma/ui` con `package.json` (`@crm/ui`, script `typecheck`, sin esquema de base), `SPEC.md` y dos entradas: `.` → `src/index.ts` (lo que usan las pantallas) y `./sesion` → `src/sesion.ts` (conectar la sesión del cliente, crear el cliente HTTP y el tipo con `token()`, que solo importa `apps/web`).
- `react`, `react-dom` y `@tanstack/react-query` como `peerDependencies`, con la misma versión que `apps/web`.
- `tsconfig.json` del paquete con DOM, `jsx` y la declaración de los imports `*.css`.
- Copia (sin borrar todavía de `apps/web`) de: `estilo/` (tokens, base y reglas con sus tests), los componentes genéricos de `apps/web/src/componentes` y los genéricos que sumaron T0-32 a T0-35 (esqueletos, toasts), la lógica pura de presentación (`logica/hora`, `logica/plazo`), el cliente HTTP con el token solo al mismo origen (T0-37), y el contexto de sesión de lectura (tipo `UsuarioWeb`, `puedeEscribir`, el contexto y la guarda de escritura). `usuarioDesdeToken` (interpreta claims de Keycloak) **queda en `apps/web`**. El índice público no exporta el token.
- El contexto de alcance (línea › ramal, T0-33) como contexto de lectura exportado.
- Un descriptor de página tipado (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) que exportan los módulos y monta `apps/web`.
- Los tests viajan con lo copiado (con `// @vitest-environment jsdom` donde haga falta) y la cobertura por archivo se cumple en el paquete nuevo.
- `@crm/ui` no importa `apps/*` ni `modulos/*` (`pnpm limites` en verde), y un test del paquete falla si algún archivo de `src/` importa `oidc-client-ts` (limites solo mira `@crm/*`).
- La cobertura por archivo del repo (80/80/80/75) se cumple en todo `plataforma/ui/src`.
- Aunque la compuerta local todavía no lo pide para `plataforma/ui`, corré el e2e de `apps/web` (`pnpm --filter @crm/web e2e`) y dejá la evidencia en la PR.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md); `apps/web/DESIGN.md` y `apps/web/PRODUCT.md`.

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de la planificación de la etapa 1 (PR #32).
- Solo crea el paquete: pasar `apps/web` a usarlo y borrar las copias es T0-39.
- Plan (agente, 2026-11-26): 1) paquete `plataforma/ui` con manifiesto, `tsconfig` (DOM, `jsx`, `src/css.d.ts`) y las dos entradas; 2) copiar estilo, componentes, avisos, `logica/hora`, `logica/plazo` (y `logica/texto`, que usa el alcance), cliente HTTP, sesión de lectura y alcance, con sus tests; 3) sacar de las copias lo que es de `apps/web` (`obtenerSalud`, `usuarioDesdeToken`/`alcanceDesdeToken`, guardas con redirecciones del router); 4) tests nuevos para el descriptor de página, los contextos, los límites del paquete y lo que faltaba para la cobertura por archivo; 5) `SPEC.md` y ejemplo en `docs/arquitectura.md`; 6) `pnpm verificar` y e2e de `apps/web`.
- Hecho (agente, 2026-11-26):
  - `@crm/ui` con entradas `.` (`src/index.ts`) y `./sesion` (`src/sesion.ts`: `conectarSesion`, `crearClienteHttp`, `esRutaDeLaApi`, tipo `SesionDelCliente`). El índice importa `tokens.css` y `base.css` y no exporta nada del token (`src/paquete.test.ts` lo verifica, junto con las peerDependencies iguales a `apps/web` y que ningún archivo de `src/` importe `oidc-client-ts`).
  - `react`, `react-dom` y `@tanstack/react-query` como peerDependencies (y devDependencies para los tests); `lucide-react` como dependencia porque lo usan los componentes. `pnpm-lock.yaml` suma solo el importer `plataforma/ui`, sin paquetes nuevos.
  - Copias sin cambios: `estilo/` (tokens, base, reglas), los componentes de `apps/web/src/componentes` (incluido `Esqueleto`), `avisos/` (toasts), `logica/hora`, `logica/plazo`, `logica/texto`, `alcance/alcance.ts`, `alcance/guardado.ts`, `alcance/contexto.tsx` y `sesion/contexto.tsx`. Con cambios: `http.ts` (el `api.ts` sin `obtenerSalud`, que es de la web), `sesion/usuario.ts` (sin la lectura de claims; `esRolWeb` exportado para que `apps/web` filtre los roles del token) y `sesion/guardas.ts` (solo `exigirEscritura` y `AccesoDeSoloLectura`; `exigirSesion` y `accesoPorVencimiento` usan el router y quedan en `apps/web`). `BarraDeProgreso` (usa el router) y `tema.ts` (es del shell) no se copiaron.
  - `src/pagina.ts`: `DescriptorDePagina` (ruta relativa al módulo, miga, ancho, permiso y `componente` diferido que recibe `params`, así la página no importa el router), `definirPaginas` (rechaza rutas mal formadas, repetidas o sin miga), `migaDePagina` y `puedeVerPagina`.
  - Tests: los copiados (adaptados donde dependían de lo que queda en la web: `alcance.test.ts` toma el alcance de los usuarios de prueba de `@crm/identidad` en vez del token) y nuevos para `pagina`, `sesion/contexto`, `alcance/contexto` y `guardado`, `Panel`, `RelojDePlazo` cumplido/compacto, `useAhora`, el relleno de `hora` y `pedir` con la sesión conectada. Cobertura de `plataforma/ui/src`: 99,5 % sentencias, 94,2 % ramas, 98,6 % funciones, 100 % líneas; todo archivo sobre 80/80/80/75.
  - Verificación: `pnpm verificar` en verde (96 archivos, 856 tests; límites ok con 14 paquetes; trazabilidad ok). `pnpm --filter @crm/web e2e`: 102 pasaron (una primera corrida tuvo un `ERR_CONNECTION_REFUSED` del servidor de Vite en un test de `cuenta.spec.ts`, sin cambios en `apps/web`; la segunda pasó entera).
  - Para T0-39: mientras convivan las copias, `apps/web` y `@crm/ui` tienen cada uno su `pedir` y su almacén de avisos; al pasar la web al paquete hay que conectar la sesión con `@crm/ui/sesion` y montar un solo `<Avisos />`. Las reglas de tokens (`estilo/reglas.ts`) todavía no se exportan: si los módulos con `src/web` necesitan el mismo control, conviene exponerlas (o un test compartido) en otra tarea. Los requisitos de la tarea son `[]`: no se cambió ningún `Estado:`.
