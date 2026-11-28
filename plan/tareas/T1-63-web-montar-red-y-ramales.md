---
id: T1-63
titulo: Web: montar las páginas de red, habilitar los ramales en el selector de alcance y e2e de la ficha de ubicación
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-16, T1-60, T1-98, T1-99]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar en `apps/web/src/modulos.ts` las páginas de red ferroviaria apenas existe su primera pantalla (ADR 0010), y habilitar en el selector de alcance los ramales de `GET /red/ramales`, que T0-33 dejó deshabilitados.

## Criterio de aceptación

- El selector lista los ramales de la línea elegida desde la API, filtrados por el alcance del usuario; sin ramales o con error muestra el motivo, y el alcance elegido es solo un filtro de vista.
- e2e con Playwright a 375 y 1280 px, con axe: elegir línea y ramal, abrir la tira y la ficha de una ubicación.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- `plan/tareas/T0-33-web-selector-alcance.md`
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Bloqueada (2026-11-28, corrida autónoma): el primer criterio no se puede cumplir solo desde `apps/web`. El alcance elegido vive en `@crm/ui` (`plataforma/ui/src/alcance/`, ADR 0010): `ProveedorAlcance` arma las opciones únicamente con los claims del login (`opcionesDeAlcance(useAlcancePermitido())`), su contexto es privado y `opcionVigente` descarta cualquier elección que no esté entre esas opciones. Un ramal que venga de `GET /red/ramales` no puede quedar elegido ni llegar a las páginas (`useAlcance().actual.ramal`) sin cambiar el contrato de `@crm/ui`, que es otro módulo. Cómo entra el catálogo de ramales de un módulo en un contexto de la plataforma es una decisión de arquitectura: [ADR 0014](../../docs/adr/0014-catalogo-de-ramales-en-el-alcance.md) (Propuesta) recomienda que `apps/web` pida el listado y se lo pase a `ProveedorAlcance` por prop, y descarta reemplazar `alcancePermitido()` de la sesión (cruzaría cada ramal con cada línea y rompería REQ-PLA-006).
- Para desbloquear: aprobar el ADR 0014; una tarea de `plataforma/ui` que sume el catálogo a `opcionesDeAlcance` y a `ProveedorAlcance` (con estados cargando, error y sin ramales); una tarea de `apps/api` que monte red ferroviaria con `db` y la toma de posesión (`apps/api/src/registro.ts` todavía llama `crearPluginDeRedFerroviaria()` sin dependencias, así que `GET /red/ramales` no responde en la API real; ya lo anotó T1-15). Después esta tarea depende de las dos.
- Sugerencia: el montaje de las páginas de red (`{ slug: "red", paginas }` en `apps/web/src/modulos.ts`, `@crm/red-ferroviaria` en `apps/web/package.json`) y el e2e de la tira y la ficha con una API falsa no dependen del selector; si se quiere avanzar antes, conviene partir la tarea en dos. No se dejó código: la PR de una tarea bloqueada lleva solo esta tarea y el ADR.
- Desbloqueada (2026-11-28, T1-97): el dueño aceptó el [ADR 0014](../../docs/adr/0014-catalogo-de-ramales-en-el-alcance.md) (opción A). El catálogo de ramales entra a `ProveedorAlcance` por prop (T1-98) y `GET /red/ramales` responde en la API real con T1-99. Esta tarea pide el listado con TanStack Query, se lo pasa a `ProveedorAlcance`, monta las páginas de red y cubre el e2e.
