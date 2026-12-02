---
id: T1-111
titulo: Acceso: «a ajustar» por fechas, corrección de fecha sin borrar un silencio con convenios y convenio con modelo vigente
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-96]
requisitos: []
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión posterior de la PR #125 (T1-96). Tocan el silencio positivo, que tiene efecto legal (pliego técnico 5.4.2.3), así que la integra una persona.

## Criterio de aceptación

- Un convenio queda «a ajustar» según las **fechas**: el que se firmó con un modelo cuenta solo si después de esa firma se aprobó o quedó utilizable un modelo posterior. Ya no se compara el `numero` de versión, como hoy en `aplicacion/convenios.ts` (`va.numero < mv.numero`) y en `dominio/versiones.ts` (`necesitaAjuste`). Test REQ-ACC-005 con dos casos:
  - A: se aprueba v3 y después v2 queda utilizable por silencio. Un convenio firmado con v2 **no** queda a ajustar contra v3.
  - B: v3 queda utilizable, se firma un convenio con v3 y después se aprueba v2. El convenio **sí** queda a ajustar.
- `presentarVersion` o `reemplazar` con `correccion` no deja reemplazada hacia atrás una versión cuyo silencio venció y que ya tiene convenios firmados. Responde 409, y lee los convenios dentro de la transacción. La versión correctora solo puede corregir la fecha: mismo título, misma referencia y mismos cambios. Test REQ-ACC-003.
- `registrarConvenio` exige que la versión del modelo haya estado vigente a la fecha de firma (aprobada o utilizable por silencio). Rechaza un borrador, una versión observada o una rechazada.

## Fuentes

- Revisión posterior de la PR #125 (sesión de revisión, 2026-11-30).
- Pliego técnico 5.4.2.3; [plan/requisitos/ACC.md](../requisitos/ACC.md).

## Notas

- REQ-ACC-003 y REQ-ACC-005 ya están `hecho` (T1-96): esta tarea agrega tests que los nombran en el título, pero no cambia su estado.

- Creada por T1-104 (2026-11-30).

- Plan (T1-111, 2026-11-30): (1) tests de integración nuevos en `modulos/acceso/src/http/ajuste-por-fechas.test.ts` con los casos A y B, el convenio con modelo no vigente y la corrección con convenios; tests de dominio de `necesitaAjuste`, `vigenteALaFecha` y `erroresDeCorreccion`; (2) reglas puras en `dominio/versiones.ts`; (3) casos de uso en `aplicacion/convenios.ts` y `aplicacion/versiones.ts`; (4) SPEC y descripción de las rutas.
- Hecho:
  - «A ajustar» por fechas: `necesitaAjuste` y su versión SQL (`aAjustar`) ya no comparan `numero`. Firmado con una versión utilizable por silencio a la fecha de la firma, el convenio se ajusta solo a una aprobada **después** de la firma. Si la versión firmada no era utilizable al firmar (convenios cargados antes de esta tarea, por ejemplo con un borrador), se sigue ajustando a cualquier aprobada, como antes. La respuesta mantiene `ajuste.firmadoCon` y `ajuste.aprobado` con id y número.
  - `registrarConvenio` exige que la versión del modelo rija a la fecha de la firma (`vigenteALaFecha`): aprobada desde su aprobación o utilizable por silencio desde el día siguiente a los 15 DH, hasta el día en que otra la reemplaza o, la utilizable, hasta una respuesta tardía de la AR. Un borrador, una presentada en curso, una observada o rechazada, o una ya reemplazada, dan 422 en `modeloVersionId`. La versión se lee FOR SHARE con los hechos que hacen falta.
  - `presentarVersion` con `correccion`: la correctora tiene que tener el mismo título, referencia y cambios que la pendiente (422 en `correccion`), y si la pendiente ya tiene convenios responde 409. La pendiente se lee FOR UPDATE y los convenios dentro de la misma transacción, así que un convenio que se registra a la vez espera o es visto. Se rechaza cualquier pendiente con convenios: con la regla anterior solo pudieron firmarse mientras era utilizable por silencio, así que es lo mismo que el criterio, y también cubre convenios viejos.
- Tests existentes que se adaptaron a la regla nueva, sin aflojar asserts: `http/acceso.test.ts` registraba convenios con un modelo en borrador, que ahora se rechaza: el `beforeAll` presenta y aprueba esa versión antes de las firmas. `http/respuesta-de-la-ar.test.ts` corregía una fecha con una versión de otro título: la correctora ahora tiene el mismo título y referencia. `dominio/versiones.test.ts` («no se ajusta a una aprobada anterior; sí a una posterior») comparaba números: se reescribió con fechas y conserva los tres casos.
- Revisión: el subagente de revisión no está disponible en esta sesión (no hay herramienta para lanzar subagentes); se hizo la revisión con el rol de `revisor-codigo` sobre el diff, sin hallazgos críticos ni altos.

