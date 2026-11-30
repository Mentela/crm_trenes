---
id: T1-63
titulo: Web: montar las páginas de red, habilitar los ramales en el selector de alcance y e2e de la ficha de ubicación
etapa: 1
modulo: apps/web
estado: hecha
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

### Plan (2026-11-30, corrida autónoma)

1. Lógica pura en `apps/web/src/logica/ramales.ts` (tests primero): el catálogo desde la consulta de TanStack Query, las opciones a la vista según la línea elegida y el aviso de los ramales (cargando, error con motivo, sin ramales, elegir línea).
2. `obtenerRamales` en `apps/web/src/api.ts` sobre `pedir`, con la misma clave de caché que la tira del ramal.
3. `AlcanceConLaRed` en la shell: pide el listado y se lo pasa a `ProveedorAlcance` (ADR 0014, opción A); el selector usa `ramales` (ya no `ramalesPendientes`) y ofrece «Reintentar».
4. Montar `{ slug: "red", paginas }` en `apps/web/src/modulos.ts` con `@crm/red-ferroviaria` en `apps/web/package.json`.
5. e2e a 375 y 1280 px con axe, con una API de red de prueba que filtra por los claims del token como la real.

### Hecho (2026-11-30)

- Páginas de red montadas bajo `/modulos/red`: tira del ramal (portada), ficha de una ubicación, mapa e informe de carga (test en `modulos.test.tsx`).
- Selector de alcance con los ramales de `GET /red/ramales`: la shell los pide una vez (`AlcanceConLaRed`, `shell/ramales.tsx`) y `@crm/ui` los cruza con el token; sin buscar se ven los ramales de la línea elegida (con «Todas las líneas», solo las líneas y una invitación a elegir una, si hay ramales ocultos); buscando, cualquier ramal. Mientras carga, con error (motivo ligado al buscador por `aria-describedby` y «Reintentar») o sin ramales, lo dice. El listado se pide sin línea ni ramal: la elección es solo un filtro de vista y la API autoriza con el token (REQ-PLA-006). Tests: `logica/ramales.test.ts`, `shell/ramales.test.tsx`, `api.test.ts`; los de `shell/selector.test.tsx` (sin catálogo) siguen igual.
- e2e: `e2e/red.spec.ts` (journey: elegir línea y ramal, la tira sigue al alcance, ficha en panel y en su página; el operador sin San Martín; red caída con motivo y «Reintentar») con `e2e/api-red-falsa.ts`. `e2e/alcance.spec.ts` ahora prueba el selector con la red explícitamente caída (antes dependía de que el proxy de Vite no encontrara la API); el caso de la CNRT cambia «Todos los ramales» deshabilitado (lo que T0-33 dejó hasta que existiera el listado) por el motivo y «Reintentar». `e2e/comandos.spec.ts` espera a que llegue la tira antes de navegar a otra pantalla (la página ahora se carga diferida y la visita no llegaba a contar); los asserts no cambiaron.
- Línea nueva en `docs/arquitectura.md` (la shell pide un dato de un módulo y se lo pasa a la plataforma).
- Revisión: sin herramienta para lanzar subagentes en esta sesión, la revisión de `revision/SKILL.md` se hizo en una pasada propia con los roles de `revisor-codigo`, `revisor-ui` y `revisor-seguridad`. Corregido: la invitación a elegir línea aparecía aunque no hubiera ramales ocultos, y Esc desde «Reintentar» cerraba el panel del teléfono en lugar del selector. Sin hallazgos de seguridad: el listado va con `pedir` (token solo a la API del mismo origen) y ningún permiso sale del catálogo.
- Pendiente fuera del alcance (otros módulos):
  - El realm de desarrollo (`plataforma/identidad/keycloak/realm-crm.json`) y `USUARIOS_DE_EJEMPLO` le dan al subcontratista `ramales: ["C3"]`, pero `red.ramales.id` exige minúsculas (`c3`) y `condicionDeAlcance` compara tal cual: con la API real, ese usuario no recibe ningún ramal (el selector dice «Ninguno de los ramales que tenés asignados está cargado en la red.»). Hace falta una tarea de `plataforma/identidad` que use los ids de la red. Por eso el e2e de REQ-PLA-006 con ramales usa al operador.
  - `ramalesPendientes` de `@crm/ui` (marcado `@deprecated` por T1-98) ya no lo usa nadie en `apps/web`; borrarlo es una tarea de `plataforma/ui`.
  - El menú de comandos (Ctrl+K) ofrece en «Alcance» todas las opciones de `useAlcance`, que ahora incluyen cada ramal de la red: con decenas de ramales conviene mostrarlos solo al buscar (como el selector). Es de `apps/web`; queda como mejora para otra tarea para no ampliar esta.
