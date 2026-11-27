---
id: T1-67
titulo: Web: montar las páginas de bienes y e2e del relevamiento
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-45, T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar las páginas de bienes con el e2e del relevamiento de un bien.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: buscar un bien en el inventario, registrar su relevamiento y verlo en la capa geográfica.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Hecha por T1-67 (agente autónomo). Plan seguido (spec = este archivo):
  1. Test primero: en `apps/web/src/modulos.test.tsx`, el test «la lista de montaje está vacía» pasa a exigir que bienes esté montado con sus tres páginas (inventario de portada, relevamiento y capa, todas de lectura). Ese test documentaba el estado inicial («vacía hasta que un módulo tenga su `src/web`», decía `modulos.ts`); se reemplaza por una aserción más fuerte, no se afloja.
  2. Montaje: `{ slug: "bienes", paginas }` en `MODULOS_CON_PANTALLAS` (`apps/web/src/modulos.ts`), con `@crm/bienes` como dependencia `workspace:*` de `apps/web` (y su línea en `pnpm-lock.yaml`).
  3. e2e `apps/web/e2e/bienes.spec.ts` a 375 y 1280 px con axe y sin scroll horizontal: buscar el puente en el inventario (clase y tipo, con los filtros que llegan a la API), verlo «sin relevar» en el relevamiento, registrar su relevamiento (201; el segundo alta, 409), verlo verificado con sus estados, cargas, fecha y responsable, filtrar por existencia y verlo en la capa: su tramo en operación en la tira del ramal C3 (nombre accesible) y en la tabla. Más: la CNRT ve las tres páginas (son de lectura) y el inventario dice que la API no respondió y deja reintentar.
  4. API de prueba con estado `apps/web/e2e/api-bienes-falsa.ts` (`page.route`, como el Keycloak de prueba): exige el token de la sesión (401 sin él), filtra el inventario, arma el informe del relevamiento, da de alta un relevamiento por bien y responde la capa por tramo. Datos sintéticos.
  5. `docs/arquitectura.md`: párrafo del primer módulo montado y del e2e con API de prueba.
- Decisiones (ninguna de arquitectura):
  - «Registrar su relevamiento» se hace en el e2e con el mismo pedido que hará el formulario de alta (`POST /api/bienes/relevamientos` con el token de la sesión, desde la página): el módulo no tiene todavía ese formulario (T1-45 dejó las pantallas de lectura y las altas para tareas de formularios) y esta tarea solo toca `apps/web`. Cuando exista el formulario, el journey debería pasar a usarlo.
  - El e2e no corre contra la API real: los tokens del Keycloak de prueba no tienen firma válida y la API los rechaza. Las rutas de bienes ya se prueban contra la base en `modulos/bienes/src/http/`.
- Para otras tareas (fuera del alcance de esta):
  - Formulario de alta y edición del relevamiento en `modulos/bienes/src/web` (descriptor con `permiso: "escribir"`), y después usarlo en este e2e.
  - El inventario no tiene búsqueda por texto (descripción o id): «buscar» es filtrar por clase, tipo y fecha. Una búsqueda por texto necesita la API y la pantalla de bienes.
  - Las pestañas de bienes son `<a href>` y recargan la página (ya anotado en T1-45). Y en desarrollo el router avisa por consola que el enlace de la barra lateral a `/modulos/$slug` cae en la ruta estática `/modulos/bienes` (es lo buscado: un módulo montado le gana a la ficha); conviene que `Navegacion.tsx` enlace al camino del módulo para no generar el aviso.
  - En Chromium la fecha de los filtros se ve `mm/dd/yyyy` aun con `locale: es-AR`: el control nativo sigue el idioma del navegador; vale mirarlo en la QA de los formularios.
- Revisión: no había herramienta de subagentes en la sesión; la revisión de `/delta4c-dev:revision` (código y UI, contra los roles de `agents/`) se hizo en esta sesión. Sin hallazgos críticos ni altos; el único de requisitos (el alta sin formulario) queda explicado arriba. Se aplicó la sugerencia de tomar el token de la sesión en vez de leerlo de los pedidos.
- Verificación: `pnpm verificar` en verde y `pnpm --filter @crm/web e2e` en verde (detalle en la PR).
