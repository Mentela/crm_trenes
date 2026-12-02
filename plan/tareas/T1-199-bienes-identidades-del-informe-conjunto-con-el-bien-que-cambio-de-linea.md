---
id: T1-199
titulo: Bienes: el informe conjunto lee la identidad de los ocupantes de un bien que cambió de línea antes del cierre
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-133]
requisitos: [REQ-BIE-004]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #207 (T1-133), aplicado por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»).

`identidadesDeOcupantes` (`modulos/bienes/src/aplicacion/ocupaciones.ts`; línea 561 en `origin/desarrollo`, 562 en `origin/tarea/T1-133`) filtra `o.linea = linea del informe`. La línea de la ocupación se fija al crearla y no sigue al bien: si el bien cambió de línea **antes** del cierre, entra al informe de su línea nueva, pero sus ocupaciones siguen con la vieja y el filtro las deja afuera. El cierre y el documento del informe salen con `identidad: null` para ese bien aunque el ocupante esté cargado.

La nota «Queda abierto» de T1-133 (en la rama `origin/tarea/T1-133`) lo explica al revés: dice que pasa cuando el bien cambia de línea **después** del cierre. T1-133 no está integrada en `origin/desarrollo` (PR #207 abierta), así que esa nota no se corrige en esta PR de plan: la corrige esta tarea, o la rama de la #207 si se ajusta antes de integrarse.

## Criterio de aceptación

- Contrato 6.1.2 iii: el informe conjunto lee la identidad de los ocupantes de cada bien que lleva, aunque la línea de la ocupación sea otra. La consulta se acota por la empresa del informe y por sus bienes (los de `bienes_de_informe_conjunto` al cierre, T1-133), no por `o.linea`; sigue sin leer ni auditar ocupantes de bienes que el informe no lleva (Ley 25.326, art. 4; T1-133).
- El alcance del usuario se sigue filtrando en SQL sobre la ocupación y sobre su bien (T1-88), y cada ocupación leída deja su registro de auditoría.
- Tests con REQ-BIE-004 en el título: un bien con ocupante que cambió de línea antes del cierre sale con su identidad en el cierre y en el documento del informe; un bien de otra línea que no está en el informe no se lee ni se audita; los tests de T1-133 y T1-88 siguen pasando sin aflojarse.
- La nota «Queda abierto» de T1-133 queda corregida (edición del archivo de plan de T1-133, no de código de otro módulo): la causa es el cambio de línea antes del cierre, y esta tarea la resuelve.
- La Nota de T1-88 (edición del archivo de plan de T1-88, no de código) que dice que `identidadesDeOcupantes` lee por línea (`{ linea, motivo }`) se actualiza: ahora lee los bienes del informe.

## Fuentes

- Revisión de la PR #207 (T1-133), seguimiento del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Contrato 6.1.2 iii; Ley 25.326, art. 4; REQ-BIE-004; T1-88 (lectura auditada de ocupantes) y T1-133.
- Código en `origin/desarrollo` (`bb97b5c`): `modulos/bienes/src/aplicacion/ocupaciones.ts`. Lo de T1-133 (filtro por empresa, línea y bienes, `bienes_de_informe_conjunto` en la migración `0007`, nota «Queda abierto»), en `origin/tarea/T1-133` (`491bd6e`).

## Notas

- Creada por T1-196 (2026-12-01). Humana porque depende de T1-133 (humana, PR #207 abierta) y no se puede hacer sin ella: la tabla `bienes_de_informe_conjunto` existe solo en esa rama (ADR 0012, consecuencias; T0-30 inst. 9).
- Toca la decisión de alcance de T1-88 (hecha): su Nota fija que `identidadesDeOcupantes` lee las ocupaciones de una línea para T1-76. El cambio queda anotado en `plan/decisiones.md`.
