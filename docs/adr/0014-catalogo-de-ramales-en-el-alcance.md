# 0014. De dónde saca el contexto de alcance de `@crm/ui` los ramales de cada línea

Estado: Aceptada (opción A) · Fecha: 2026-11-28 · Aceptada: 2026-11-28 por el dueño del proyecto, en la sesión del orquestador (T1-97) · Origen: T1-63 (bloqueada) · Decide: una persona (revisable con un ADR nuevo)

## Contexto

T0-33 dejó en el selector de alcance «Todos los ramales» deshabilitado hasta que exista `GET /red/ramales`. T1-15 ya lo expone (ramales agrupados por línea, filtrados en SQL por el alcance del token). T1-63 (`apps/web`) tiene que habilitarlos: «el selector lista los ramales de la línea elegida desde la API, filtrados por el alcance del usuario; sin ramales o con error muestra el motivo, y el alcance elegido es solo un filtro de vista».

Por ADR 0010 el alcance elegido vive en `@crm/ui` (`plataforma/ui/src/alcance/`): `ProveedorAlcance` arma las opciones con `opcionesDeAlcance(useAlcancePermitido())`, es decir **solo con los claims del login**, y `opcionVigente` descarta cualquier elección que no esté entre esas opciones. El contexto es privado: `apps/web` no puede proveer otro ni sumarle opciones. Los claims no dicen de qué línea es cada ramal, y con `ramales: sin-restriccion` (CNRT, concesionario) no hay ninguna lista. Entonces, sin cambiar `@crm/ui`, ningún ramal que venga de la API puede quedar elegido, y las páginas (que leen `useAlcance().actual.ramal`, por ejemplo la tira del ramal de T1-16) nunca lo verían.

Habilitar los ramales obliga a decidir cómo entra un dato de un módulo (el catálogo de ramales de `modulos/red-ferroviaria`) en un contexto de la plataforma, que por ADR 0010 no importa módulos ni apps. Eso cambia el contrato de `@crm/ui` y no se puede hacer desde una tarea de `apps/web` («un solo módulo por tarea»).

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. `ProveedorAlcance` recibe por prop un catálogo de ramales por línea (`{ estado: "cargando" \| "error" \| "listo", lineas: [{ codigo, ramales: [{ id, nombre }] }], motivo? }`); `apps/web` lo pide a `GET /red/ramales` con TanStack Query y se lo pasa | `@crm/ui` sigue sin conocer módulos ni rutas; un solo lugar del alcance; `opcionesDeAlcance` sigue siendo pura y testeable (claims ∩ catálogo, ramales agrupados bajo su línea) | Cambia la firma pública de `ProveedorAlcance` y de `opcionesDeAlcance` (con el catálogo opcional, nada se rompe) | Bajo |
| B. `@crm/ui` pide `GET /red/ramales` por su cuenta con `pedir` | Nada que cablear en `apps/web` | La plataforma conoce una ruta de un módulo; acopla `@crm/ui` a red ferroviaria y a su forma de respuesta | Bajo, pero acoplado |
| C. `apps/web` reemplaza `alcancePermitido().ramales` de la sesión por la lista de la API | Sin tocar `@crm/ui` | Mezcla «lo que el token permite» con «lo que existe»; `opcionesDeAlcance` cruzaría cada ramal con cada línea (C3 bajo Urquiza); rompe el criterio de mínimo privilegio de REQ-PLA-006 | Bajo, pero incorrecto |
| D. Cada pantalla elige su ramal (como la tira de T1-16) y el selector global queda solo en la línea | Sin cambios | No cumple T1-63 ni el diseño del selector (layout-panel §3); cada módulo repite el selector | Bajo |

## Decisión propuesta

**Opción A.**

- `plataforma/ui` (tarea nueva, módulo `plataforma/ui`): `opcionesDeAlcance(permitido, catalogo?)` arma, por cada línea permitida, «Todos los ramales» (o «Todos tus ramales») y los ramales del catálogo de **esa** línea que el claim `ramales` permite; sin catálogo se comporta como hoy. `ProveedorAlcance` acepta `catalogo` y expone en el valor el estado de los ramales (cargando, error con motivo, sin ramales con motivo) en lugar de `ramalesPendientes`. La elección sigue siendo solo un filtro de vista: la API autoriza con el token (`filtroDeAlcance`).
- `apps/web` (T1-63): pide `GET /red/ramales`, se lo pasa a `ProveedorAlcance`, muestra en el selector los ramales de la línea elegida y el motivo cuando no hay o falla, y monta las páginas de red con su e2e.

## Consecuencias

- Positivas: el selector ofrece ramales reales sin que la plataforma conozca módulos; las páginas que ya leen `actual.ramal` (tira de T1-16, ambiente) filtran sin cambios.
- Negativas o riesgos: una tarea más de `plataforma/ui` antes de T1-63. Además `apps/api/src/registro.ts` todavía monta red ferroviaria sin `db` (`crearPluginDeRedFerroviaria()`), así que `GET /red/ramales` no responde en la API real: hace falta una tarea de `apps/api` que le pase `db` y la toma de posesión (lo anotó T1-15).
- Cuándo revisar: si el catálogo de ramales pasa a venir de otra fuente (por ejemplo, embebido en el token).
