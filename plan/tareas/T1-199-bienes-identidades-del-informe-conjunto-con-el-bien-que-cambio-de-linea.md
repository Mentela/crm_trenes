---
id: T1-199
titulo: Bienes: el informe conjunto lee la identidad de los ocupantes de un bien que cambió de línea antes del cierre
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-133]
requisitos: [REQ-BIE-004]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #207 (T1-133), aplicado por delegación de Lorenzo (sesión de revisión, 2026-12-01; `plan/decisiones.md`, «Aceptadas por delegación»).

`identidadesDeOcupantes` (`modulos/bienes/src/aplicacion/ocupaciones.ts`, línea 539 en `origin/desarrollo`, `7b73e71`) filtra el alcance del usuario sobre la ocupación y sobre su bien (`alcance.enAlias("o")` y `alcance.enAlias("b")`, líneas 559 y 560) y además `o.linea = linea del informe` (línea 562). La línea y el ramal de la ocupación se fijan al crearla y no siguen al bien: si el bien cambió de línea **antes** del cierre, entra al informe de su línea nueva, pero sus ocupaciones siguen con la línea y el ramal viejos. El filtro `o.linea` las deja afuera, y aunque se quite, `alcance.enAlias("o")` las sigue dejando afuera para un usuario con alcance solo en la línea nueva (revisión de la PR #210, 2026-12-02). El cierre y el documento del informe salen con `identidad: null` para ese bien aunque el ocupante esté cargado.

La nota «Queda abierto» de T1-133 (integrada en `16e13b0`) lo explica al revés: dice que pasa cuando el bien cambia de línea **después** del cierre. La corrige esta tarea.

## Criterio de aceptación

- Contrato 6.1.2 iii: el informe conjunto lee la identidad de los ocupantes de cada bien que lleva, aunque la línea o el ramal de la ocupación sean otros. Se autoriza por el bien del informe, no por la ocupación: la consulta se acota por la empresa del informe y por sus bienes (al cierre, los que entran al informe por su línea actual; en el documento de un informe cerrado, los de `bienes_de_informe_conjunto` de ese informe, T1-133), sin filtrar por `o.linea` ni por el alcance sobre la ocupación (`o.linea`, `o.ramal`). Sigue sin leer ni auditar ocupantes de bienes que el informe no lleva (Ley 25.326, art. 4; T1-133).
- El alcance del usuario se controla sobre el informe (su empresa y su línea, como `exigir(usuario, ..., recursoDelInforme(...))` en `informesConjuntos.ts`, líneas 174, 242 y 259): sin alcance sobre la empresa o la línea del informe, `identidadesDeOcupantes` no lee ni audita nada y devuelve `[]`, como hoy (test de T1-88 «con el rol pero sin alcance sobre el bien»). Se mantienen el rol `datos_reservados` (403), el motivo (422) y un registro de auditoría por ocupación leída.
- Tests con REQ-BIE-004 en el título: (1) un bien con ocupante que cambió de línea antes del cierre sale con su identidad en el cierre y en el documento del informe, leído por un usuario con alcance **solo en la línea nueva del bien** (la de la ocupación queda fuera de su alcance), y deja su registro de auditoría; (2) un bien de otra línea que no está en el informe no se lee ni se audita; (3) los tests de T1-133 y T1-88 siguen pasando sin aflojarse.
- La nota «Queda abierto» de T1-133 queda corregida (edición del archivo de plan de T1-133, no de código de otro módulo): la causa es el cambio de línea antes del cierre (el filtro por la línea y el alcance de la ocupación), y esta tarea la resuelve.
- La Nota de T1-88 (edición del archivo de plan de T1-88, no de código) que dice que `identidadesDeOcupantes` lee por línea (`{ linea, motivo }`) se actualiza: ahora lee los bienes del informe y el alcance se controla sobre el informe, no sobre la ocupación.

## Fuentes

- Revisión de la PR #207 (T1-133), seguimiento del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Revisión de la PR #210 (T1-196), 2026-12-02, punto 2 (medio): el criterio seguía filtrando por `o.linea` y el alcance sobre la ocupación; se autoriza por el bien del informe (`plan/decisiones.md`, fila «Autorización de la identidad de los ocupantes en el informe conjunto»).
- Contrato 6.1.2 iii; Ley 25.326, art. 4; REQ-BIE-004; T1-88 (lectura auditada de ocupantes) y T1-133.
- Código en `origin/desarrollo` (`7b73e71`): `modulos/bienes/src/aplicacion/ocupaciones.ts` (`identidadesDeOcupantes`), `informesConjuntos.ts` (`delInforme`, línea 114; cierre y documento, líneas 183 y 260) y la migración `db/migraciones/0007-bienes-de-informe-conjunto.sql` (`bienes_de_informe_conjunto`, con la línea del bien al cierre); tests en `src/http/ocupantes.test.ts`.

## Notas

- Creada por T1-196 (2026-12-01). Humana porque dependía de T1-133 (humana), ya integrada en `16e13b0`; sigue humana porque cambia quién lee datos personales (Ley 25.326) y la decisión de alcance de T1-88.
- Toca la decisión de alcance de T1-88 (hecha): su Nota fija que `identidadesDeOcupantes` lee las ocupaciones de una línea para T1-76. El cambio queda anotado en `plan/decisiones.md`.
- Ajustada por T1-202 (2026-12-02): se autoriza por el bien del informe (empresa y bienes del informe) y no por la línea ni el alcance de la ocupación; suma el test con un usuario con alcance solo en la línea nueva del bien.
- Plan (T1-199, 2026-12-10): (1) tests de REQ-BIE-004 en `modulos/bienes/src/http/informesConjuntos.test.ts` con una base propia: un inmueble ocupado en Belgrano (ramal C-3) que pasa a Urquiza antes del cierre, cerrado y leído en el documento por `reservadoUrquiza` (alcance solo en Urquiza), y otro inmueble ocupado que sigue en Belgrano; (2) `identidadesDeOcupantes` autoriza por el informe y lee los bienes del informe; (3) SPEC del módulo y Notas de T1-133 y T1-88.
- Hecho: `identidadesDeOcupantes` (`modulos/bienes/src/aplicacion/ocupaciones.ts`) ya no filtra por `o.linea` ni por el alcance sobre la ocupación o su bien. Controla el alcance de lectura sobre el informe (`puede(usuario, "leer", { tipo: "InformeConjunto", empresa, linea })`; sin él devuelve `[]` sin leer ni auditar) y acota en SQL por la empresa del informe y sus bienes: sin `informeId` (el cierre), los bienes pedidos que hoy están en la línea del informe (`b.linea`); con `informeId` (campo opcional nuevo de `PedidoDeIdentidades`, que pasa `documentoDelInformeConjunto` por `delInforme`), solo los de `bienes_de_informe_conjunto` de ese informe, aunque después cambien de línea. Se mantienen el rol (403), el motivo (422) y la auditoría por ocupación leída.
- Tests nuevos (REQ-BIE-004): el cierre y el documento salen con la identidad del bien que cambió de línea, leídos por un usuario con alcance solo en la línea nueva, con su registro de auditoría; un bien de otra línea que no está en el informe no se lee ni se audita (tampoco pidiéndolo explícitamente, al cierre o con `informeId`). Los tests de T1-88 (`ocupantes.test.ts`) y de T1-133 (`informesConjuntos.test.ts`) pasan sin cambios.
- Plan: corregida la nota «Queda abierto» de T1-133 y actualizada la Nota de T1-88, como piden los criterios de aceptación. Son archivos de `plan/tareas/` fuera del alcance automático del orquestador (`modulos/bienes`); la PR igual va a una persona porque la tarea es `requiere_humano`.
- No se tocó `plan/decisiones.md` (fuera del alcance de la tarea). REQ-BIE-004 ya estaba en `Estado: hecho`.
- Revisión: esta sesión no tuvo herramienta para lanzar subagentes; la revisión con los roles `revisor-codigo` y `revisor-seguridad` se hizo sobre el diff en el mismo contexto. Sin hallazgos críticos ni altos.
