---
id: T1-323
titulo: Sucesos: la estadística por convenio exige el alcance actual del suceso, además del de la foto al corte
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-141]
requisitos: [REQ-SUC-028]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión independiente de la PR #332 (T1-141, ya integrada en `desarrollo`, `9866959`), 2026-12-15 (seguridad: alcance por línea y ramal).

`estadisticaDeConvenios` (`modulos/sucesos/src/aplicacion/convenios.ts:759`) toma de cada vínculo la última foto de `datos_del_vinculo` registrada hasta el corte (`alCorte`, `:784-803`) y aplica el alcance del usuario **solo sobre esa foto**: `.where(condicionDe(usuario, "leer", "f", { ramal: true }))` (`:839`). No mira dónde está hoy el suceso. Un usuario restringido a un ramal que pide la estadística con un corte anterior a una corrección de ramal sigue viendo, como agregado, un suceso que hoy está fuera de su alcance. Es inconsistente con la exportación del módulo, que filtra todas las tablas que cuelgan del suceso, `datos_del_vinculo` incluida, por el alcance **actual** del suceso (`HIJAS_DEL_SUCESO`, `aplicacion/exportacion.ts:57`, con la condición `raiz` sobre `sucesos.sucesos` en `filtrosDeSucesos`, `:113-136`). T1-141 lo dejó como decisión en sus Notas («el alcance de la estadística se aplica sobre la foto al corte»); la sesión de revisión, por delegación, adopta lo conservador (fila en «Aceptadas por delegación» de [`plan/decisiones.md`](../decisiones.md)).

## Criterio de aceptación

- **Alcance actual además del de la foto.** La consulta de `estadisticaDeConvenios` suma un join con `sucesos.sucesos as s` (por `v.suceso_id`) y exige `condicionDe(usuario, "leer", "s", { ramal: true })` **además** de la condición sobre la foto `f`, que se queda. Un vínculo cuenta solo si el usuario alcanza el suceso hoy y su foto al corte. El período y los filtros `linea` y `ramal` del pedido siguen sobre la foto (`:844-845`): son lo que hace reproducible la cifra.
- **Test `REQ-SUC-028` (nuevo):** un usuario restringido a Belgrano `c3` (por ejemplo `subcontratistaDe(empresa, ["c3"])` de `src/entorno.test-utils.ts`, si su rol puede leer la estadística; si no, uno con un rol que pueda y ese mismo alcance) ve el suceso en la estadística a un corte; después el suceso pasa a `c14` y, con el **mismo corte**, anterior al movimiento, ese usuario ya no lo cuenta (`total.sucesos` baja y la huella cambia).
- **Test `REQ-SUC-028` (nuevo):** en el mismo escenario, un usuario con alcance de toda la línea (o sin restricción, como `concesionarioDe`) sigue viendo la cifra reproducible: con el mismo período y corte da lo mismo y la misma huella antes y después del movimiento.
- **Sin cambiar los tests existentes:** los de la estadística (`src/http/convenios.test.ts:371` y `:456`, `src/dominio/convenios.test.ts:161`, `src/db/convenios.test.ts:157`) pasan sin tocar sus asserts. El de `:456` usa `concesionarioDe` (sin restricción de línea ni ramal) y los filtros del pedido, que siguen sobre la foto. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué.
- **`SPEC.md`:** la ruta de la estadística (`modulos/sucesos/SPEC.md:439`) y el comentario de `estadisticaDeConvenios` (`convenios.ts:753-757`) dicen que la estadística es reproducible al corte **para un alcance fijo**: un usuario cuyo alcance ya no incluye el suceso (porque cambió el suceso o su alcance) deja de verlo, aunque el corte sea anterior. Se corrige la nota de T1-141 en sus Notas solo con una línea «Ajustada por T1-323».
- `pnpm verificar` en verde.

## Fuentes

- Revisión independiente de la PR #332 (T1-141, `9866959`), 2026-12-15; decisión de la sesión de revisión por delegación de Lorenzo ([T1-322](T1-322-plan-seguimientos-de-las-pr-326-a-335.md)).
- Contrato 7.2.10.2 (alcance por empresa, línea y ramal; `docs/arquitectura.md`, «Multiempresa»); Ley 25.326, art. 4 y 5.
- Código leído en `origin/desarrollo` (`8eb284f`): `modulos/sucesos/src/aplicacion/convenios.ts`, `aplicacion/exportacion.ts`, `src/http/convenios.test.ts`, `src/entorno.test-utils.ts` y `SPEC.md`; [T1-141](T1-141-sucesos-convenios-y-estado-de-situacion-reproducibles-al-corte.md), Notas.

## Notas

- Creada el 2026-12-15 por [T1-322](T1-322-plan-seguimientos-de-las-pr-326-a-335.md).
- **Automática:** cambia una consulta del propio módulo y suma tests sin cambiar los existentes. La decisión de fondo (el alcance actual prima) ya está tomada y anotada en `plan/decisiones.md`; es reversible.
- **Requisito:** REQ-SUC-028 (accidentes con trenes de pasajeros: estadísticas e informe, `plan/requisitos/SUC.md:250`) es el de la estadística por convenio; ya está `hecho`.
- El estado de situación al corte de T1-141 no se toca acá: si la revisión de esta tarea encuentra el mismo patrón ahí, se anota como seguimiento.
- **Plan (T1-323, 2026-12-15):** (1) dos tests nuevos `REQ-SUC-028` en `src/http/convenios.test.ts` (rojo con el código de T1-141: el restringido a C3 seguía contando el suceso movido); (2) en `estadisticaDeConvenios`, `innerJoin` con `sucesos.sucesos as s` por `v.suceso_id` y `condicionDe(usuario, "leer", "s", { ramal: true })` además de la de la foto `f`; período y filtros `linea`/`ramal` siguen sobre la foto; (3) comentario de la función y ruta de la estadística en `SPEC.md`.
- **Hecho:** tests nuevos: un subcontratista de C3 cuenta el suceso al corte; tras moverlo a C14, con el mismo corte deja de contarlo (total 0, huella distinta), ni con `linea=belgrano&ramal=c3`, y su respuesta es idéntica (huella incluida) a la de un usuario sin sucesos, así que no se filtra la existencia; un subcontratista de C14 tampoco lo cuenta (al corte era de C3: hace falta alcanzar las dos). Con alcance pleno (`concesionarioDe`), el mismo corte da lo mismo y la misma huella antes y después del movimiento. Los tests existentes de la estadística pasan sin cambios.
- **Fuera de alcance, sin hacer:** el criterio pide anotar «Ajustada por T1-323» en las Notas de [T1-141](T1-141-sucesos-convenios-y-estado-de-situacion-reproducibles-al-corte.md); esa tarea es otro archivo de `plan/tareas/` fuera del alcance de esta PR, así que queda para el orquestador o un seguimiento.
- **Revisión:** hecha en la sesión con los criterios de revisor-codigo y revisor-seguridad (no había herramienta de subagentes). Sin hallazgos críticos ni altos: el join es por la clave del suceso, la condición es la misma que usa el listado de vínculos (`condicionDe` sobre `s`). Seguimiento posible, no revisado a fondo acá por correr en paralelo con T1-144: verificar si el estado de situación al corte (`tablero.ts`) tiene el mismo patrón de alcance solo sobre datos al corte.
