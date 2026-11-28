---
id: T1-45
titulo: Bienes: pantallas del inventario, del relevamiento y de la capa geográfica de bienes
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-06, T1-43, T1-44]
requisitos: [REQ-BIE-008]
requiere_humano: false
---

## Objetivo

Pantallas del inventario a una fecha, del relevamiento de cada bien y de la capa geográfica que muestra cada tramo con su estado (con la situación del puerto `ConsultasDeRed`, agregada en T1-06).

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- La capa de bienes muestra cada tramo como en operación, sin operación, fuera de la concesión o en traspaso, con alternativa en tabla; la ruta que la alimenta es parte de esta tarea.
- La ruta que alimenta la capa filtra en SQL con `filtroDeAlcance`, con un test donde un usuario de otra empresa no ve bienes ajenos.
- Pasa REQ-BIE-008 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-42), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [plan/requisitos/BIE.md](../requisitos/BIE.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Hecha por T1-45 (agente autónomo). Plan seguido (spec = este archivo):
  1. Dominio puro `src/dominio/capa.ts`: el estado del tramo de la capa a partir de lo que responde `ConsultasDeRed.tramo` (`en_operacion`, `sin_operacion`, `en_traspaso`, `fuera_de_la_concesion` y `sin_situacion` para un tramo sin situación registrada, que no se completa con un valor supuesto), con su test.
  2. Caso de uso `capaDeBienes` (`src/aplicacion/capa.ts`) sobre `listarBienes` con `soloUbicadosPorKm`: el alcance se filtra en SQL con `filtroDeAlcance` igual que el inventario; a hoy (hora argentina) o a una `fecha`; un km se consulta a RED una vez por página. Ruta `GET /bienes/capa` (leer `bienes.bien`) con esquemas y OpenAPI. Test de integración contra la base (`src/http/capa.test.ts`): los cuatro estados más «sin situación», un usuario de otra empresa no ve bienes ajenos, el subcontratista solo su ramal, fecha, paginación, 401/422 y la CNRT.
  3. Pantallas en `src/web/` con `@crm/ui`: inventario a una fecha (`/`), relevamiento de los bienes transferidos (`/relevamiento`) y capa geográfica (`/capa`), exportadas como descriptores con `definirPaginas` (de lectura, ancho completo, carga diferida). La capa se dibuja como una tira por ramal en su lugar por km, con leyenda (el rayado de «fuera de la concesión» no depende del color), nombre accesible que la describe tramo por tramo y la tabla alternativa (un renglón por tramo). Tests de componentes (jsdom) de cada página: cargando, vacío, error con reintento, éxito, filtros, «Cargar más», recorrido con teclado y roles y nombres ARIA.
- Decisiones (ninguna de arquitectura):
  - La capa es esquemática por km y no un mapa por coordenadas: los tramos de RED no tienen geometría todavía y la fuente de verdad de la ubicación es ramal + km. MapLibre no se suma al módulo; el mapa llega con la red georreferenciada (T1-17).
  - Los bienes sin km (vehículos, máquinas viales e inmuebles solo por coordenadas) no entran en la capa: `ConsultasDeRed` todavía no ubica coordenadas en un tramo.
  - Las pantallas son de lectura; las altas y ediciones (relevamiento, ocupación) quedan para tareas de formularios.
  - Las pantallas solo importan tipos de `dominio/` y `aplicacion/`: importar valores arrastra `@crm/nucleo` (`node:crypto`) al navegador. Lo encontró la QA visual y lo fija un test en `src/web/modelo.test.ts`.
  - Se agregaron al `package.json` del módulo, como devDependencies, `@testing-library/react`, `@testing-library/user-event` y `jsdom`, con las versiones que ya tiene el lockfile.
- Para otras tareas (fuera del alcance de esta):
  - `EncabezadoPagina` y el estilo de `encabezado`/`pestanas` viven en `apps/web`; las páginas del módulo repiten su estructura y clases (las estila el shell al montarlas). Convendría moverlos a `@crm/ui`, junto con un enlace de navegación del router: las pestañas del módulo son `<a href>` y recargan la página.
  - Montar `paginas` en `apps/web/src/modulos.ts` y el e2e del journey a 375 y 1280 px con axe son de la tarea de `apps/web` que monta el módulo (ADR 0010). Igual se hizo una QA visual con un arnés local descartable (Chrome a 375 y 1280 px, los cuatro estados de cada página, sin scroll horizontal de la página y axe sin violaciones serias).
  - La regla de tokens (`tokens.test.ts`) solo recorre `plataforma/ui` y `apps/web`; no mira los módulos.
- Revisión: no había herramienta de subagentes en la sesión; la revisión de `/delta4c-dev:revision` (código, seguridad y UI) se hizo en esta sesión contra los roles de `agents/`, sin hallazgos críticos ni altos (detalle en la PR).
- Verificación: `pnpm verificar` en verde (223 archivos, 2125 tests) y `pnpm --filter @crm/web e2e` en verde (110).
