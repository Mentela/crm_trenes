---
id: T0-39
titulo: Web: usar @crm/ui y preparar el montaje de las pantallas de los módulos
etapa: 0
modulo: apps/web
estado: hecha
depende: [T0-38]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `apps/web` use `@crm/ui` en lugar de sus copias y quede listo para montar las páginas que exportan los módulos ([ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)).

## Criterio de aceptación

- `apps/web` importa estilo, componentes, lógica de presentación, cliente HTTP, contexto de sesión de lectura, guarda de escritura y alcance desde `@crm/ui`, y se borran las copias locales (con sus tests, que ya viven en `@crm/ui`).
- El cliente OIDC (`sesion.ts`, `retorno.ts`) sigue en `apps/web` y alimenta el contexto de sesión de `@crm/ui`.
- `apps/web/src/modulos.ts` monta los `DescriptorDePagina` de una lista de módulos (vacía por ahora): registra la ruta, el tramo del breadcrumb, el ancho y la guarda de permiso. Test con un descriptor de prueba.
- Ningún cambio visual: los e2e existentes a 375 y 1280 px con axe siguen en verde sin tocarlos.
- `apps/web/DESIGN.md` dice dónde vive ahora el design system.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de la planificación de la etapa 1 (PR #32).
- 2026-11-26, agente autónomo. Plan: (1) `apps/web` depende de `@crm/ui` (`workspace:*`); se borran `componentes/`, `avisos/`, `alcance/`, `estilo/tokens.css` y `base.css`, `logica/hora|plazo|texto` y `sesion/contexto.tsx` con sus tests, y los imports pasan a `@crm/ui`; `main.tsx` conecta la sesión con `@crm/ui/sesion` y carga el design system importando `@crm/ui` antes que el shell. (2) Quedan en la web solo las partes que conocen Keycloak o el router: `usuarioDesdeToken` y `alcanceDesdeToken` (con sus tests, que estaban en `alcance.test.ts` y pasan a `usuario.test.ts`), `exigirSesion` y `accesoPorVencimiento`, y `obtenerSalud` sobre `pedir`. (3) TDD de `src/modulos.ts`: test de componente con un router en memoria y un descriptor de prueba (ruta registrada bajo `/modulos/<slug>`, parámetros al componente, tramo de migas, ancho y guarda de escritura con «solo lectura»), después el montaje y su conexión en `rutas.tsx`. (4) La shell toma el módulo en pantalla del camino (`/modulos/<slug>`) y no del parámetro `$slug`, porque un módulo montado tiene ruta estática; las migas no repiten un tramo cuando el índice del módulo comparte camino con el módulo. (5) `DESIGN.md` y `docs/arquitectura.md` al día; e2e existentes sin tocar.
- Hecho (2026-11-26, agente autónomo):
  - Se borraron las copias de `apps/web` (componentes, avisos, alcance, `estilo/tokens.css` y `base.css`, `logica/hora|plazo|texto`, `sesion/contexto.tsx`, el cliente HTTP de `api.ts`) con sus tests, que ya estaban en `@crm/ui` (T0-38; los de `plataforma/ui` son iguales o los amplían). Todo import pasa a `@crm/ui`; `main.tsx` conecta la sesión OIDC con `conectarSesion` de `@crm/ui/sesion` y monta `<ProveedorSesion>` de `@crm/ui` con la `Sesion` de la web. Hay un solo `pedir` y un solo almacén de avisos.
  - Quedan en la web: `sesion/sesion.ts` y `retorno.ts` (cliente OIDC), `sesion/usuario.ts` (solo `usuarioDesdeToken` y `alcanceDesdeToken`; los tests de `alcanceDesdeToken` que vivían en `alcance.test.ts` pasaron a `usuario.test.ts`, más uno que compara con el alcance de cada usuario de prueba de `@crm/identidad`), `sesion/guardas.ts` (`exigirSesion`, `accesoPorVencimiento`) y `api.ts` (`obtenerSalud` sobre `pedir`, con un test nuevo de respuesta inesperada).
  - `src/modulos.ts`: `MODULOS_CON_PANTALLAS` (vacía) y `rutasDeModulos(padre, modulos, { portada })`, que por cada módulo crea la ruta estática `/modulos/<slug>` (tramo: el nombre del catálogo) y una ruta por descriptor con `staticData` (miga y ancho), `beforeLoad` con `exigirEscritura` y `errorComponent` con «solo lectura» si el permiso es «escribir», y `lazyRouteComponent` que le pasa `params` al componente. Sin página `/`, monta la ficha del módulo (`FichaDeModulo`, extraída de `PaginaModulo`). Rechaza un slug fuera del catálogo o repetido. En `rutas.tsx` entran como `never[]` para no borrar los tipos del árbol. Test: `src/modulos.test.tsx` (router en memoria, descriptor de prueba con portada, página con parámetro y página de escritura; 8 casos, dos con REQ-PLA-006). Prueba de mutación: sin la guarda, el caso de la CNRT falla.
  - Para que un módulo montado (ruta estática, sin `$slug`) siga marcando el módulo en pantalla, la shell usa `moduloDeCamino` (nuevo en `logica/catalogo.ts`, con test; también lo usa `retorno.ts`). `migasDeRuta` reemplaza el tramo anterior cuando dos coincidencias comparten camino (la portada de un módulo montado), con test en `migas.test.ts`. «Solo lectura» con la vuelta al módulo es `SoloLecturaDeModulo` (lo usan el montaje y `/modulos/$slug/nuevo`).
  - Ningún cambio visual: el design system entra con `import "@crm/ui"` antes que las hojas del shell; revisé que ninguna hoja del shell compite en especificidad con las de los componentes cuyo orden cambió (`tabla.css` ahora va antes que `shell.css`, `paginas.css` y `acceso.css`, y ninguna toca `.tabla`). Los 102 e2e (375 y 1280 px con axe) pasan sin tocarlos; `vite build` compila.
  - `DESIGN.md` dice dónde vive el design system (`plataforma/ui`) y qué queda en `apps/web`; `docs/arquitectura.md` suma el montaje como ejemplo y la nota de que las rutas `apps/web/src/componentes/…` de los párrafos anteriores ahora están bajo `plataforma/ui/src/`.
  - El pre-commit (`tests-que-no-se-aflojan`) rechaza borrar asserts; el primer commit lleva `PERMITIR_TESTS` con el motivo (los tests borrados son las copias que ya viven en `@crm/ui`, como pide el criterio de aceptación). No se borró ningún test que no tenga su igual en `plataforma/ui`, salvo los dos de `tokens.css` (área táctil y tema oscuro), que siguen en `plataforma/ui/src/estilo/tokens.test.ts` porque el archivo ya no está en la web.
  - Verificación: `pnpm verificar` en verde (lint, tipos, límites, trazabilidad, 91 archivos y 803 tests, cobertura); `pnpm --filter @crm/web e2e` 102 de 102. Sin revisores en contexto limpio disponibles en esta corrida (no hay herramienta de subagentes): la revisión del diff la hice yo contra la spec, sin hallazgos graves.
  - Pendiente fuera de `apps/web`: `@crm/ui` no exporta `estilo/reglas.ts`, así que `apps/web/src/estilo/reglas.ts` queda como copia para que `tokens.test.ts` siga controlando las hojas del shell (contra el `tokens.css` del paquete). Conviene una tarea de `plataforma/ui` que la exponga (por ejemplo `@crm/ui/estilo`) y, después, borrar la copia; también la usarían los módulos con `src/web`. Tampoco exporta `claveDeAlcance`: `selector.test.tsx` escribe la clave `crm.alcance.<id>` a mano, que es un dato guardado en los navegadores.
  - Para la primera tarea que monte un módulo: el comando «Nuevo registro» del marco y el enlace de la ficha llevan a `/modulos/<slug>/nuevo`; si el módulo declara otra ruta de alta, conviene que el montaje registre sus comandos (`registrarComandos`) y que la ficha deje de ofrecer ese enlace. Una página que lance `notFound()` sube al `notFoundComponent` de `_app`: si hace falta, la ruta del módulo puede sumar `notFoundComponent: NoEncontrada` como `/modulos/$slug`.
