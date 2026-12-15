---
id: T1-328
titulo: Sucesos: editar la fecha o la línea de un suceso con bienes afectados no deja los bienes con una ubicación vieja
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-137]
requisitos: [REQ-SUC-027]
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #339 (T1-137, integrada en `desarrollo`, `06e2ea6`), que lo deja anotado en sus Notas («La reubicación de los bienes afectados ya cargados al editar la fecha o la línea del suceso queda para T1-328»).

`registrarBienAfectado` (`modulos/sucesos/src/aplicacion/danos.ts:404`) ubica cada bien con `ubicarBien` (`:330-357`) a la fecha civil del suceso (`horaDelSuceso`, `:315`) y contra su línea: guarda `fuera_de_la_concesion` y `tramo_id` (migración `0021-ubicacion-del-bien-afectado.sql`) y rechaza con 422 `ramal-de-otra-linea` un ramal concesionado de otra línea (`:340-347`). Pero `editarSuceso` (`src/aplicacion/sucesos.ts:810`) reubica solo el suceso (`reubicar`, `:866-872`) cuando cambia la fecha civil, el ramal o el km, y no mira los bienes: después de cambiar la fecha civil, el `tramo_id` y la marca del bien pueden ser los de otra fecha; después de cambiar la línea (`:850-858`), un bien en un ramal de la línea anterior queda aceptado, que es justo lo que el 422 de T1-137 impide al cargarlo.

## Criterio de aceptación

- **Una de dos, elegida por la tarea y anotada en Notas:**
  - **(a) Rechazo conservador.** Si el suceso tiene bienes afectados (`bienes_afectados_del_dano` de su `danos_de_terceros`) y la edición cambia la línea o la fecha civil (`fechaCivilAR`) de `horaSuceso`, `editarSuceso` responde 409 con un código propio (por ejemplo `suceso-con-bienes-afectados`), sin escribir nada, después de autorizar y bloquear el suceso, como `exigirArrollamientoVigente` (`:864`). El `detalle` dice qué hacer (corregir el suceso antes de cargar los bienes). Cambiar el ramal o el km del suceso no se rechaza por esto: el bien tiene su propio ramal y km.
  - **(b) Reubicar en la misma transacción.** En esos mismos casos, `editarSuceso` vuelve a ubicar cada bien con el criterio de `ubicarBien` a la fecha nueva y contra la línea nueva; un bien en un ramal concesionado de otra línea hace fallar la edición con el 422 `ramal-de-otra-linea` (sin escribir nada) y el cambio de ubicación de cada bien queda auditado. Ojo: los bienes son inalterables en la base (`valor_inalterable`, `db/migraciones/0013-danos-y-arrollamientos.sql:180-184`, salvo `conservar_hasta`); (b) pide una migración nueva que deje cambiar solo `fuera_de_la_concesion` y `tramo_id` (con el número libre al tomar la tarea) y explicar en ella por qué deja de ser inalterable esa parte. Si eso choca con la conservación de la prueba (técnico 8.3), se elige (a).
- **Tests `REQ-SUC-027`** en `src/http/danos.test.ts` (o junto a los de la edición): con un bien cargado, cambiar la línea del suceso; con un bien cargado, cambiar la fecha civil; los dos con lo que diga la opción elegida (409 sin cambios en el suceso ni en el bien, o el bien reubicado y el 422 con un bien de la línea anterior). Y que cambiar la hora dentro del mismo día civil, o el ramal o el km, con bienes cargados, sigue editando.
- **Sin cambiar los tests existentes** de `danos.test.ts` y de la edición del suceso. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué.
- `SPEC.md` del módulo (la edición del suceso y el OpenAPI del 409 o del 422 en `PATCH /sucesos/:id`) dice qué pasa con los bienes cargados.
- `pnpm verificar` en verde.

## Fuentes

- PR #339 (T1-137), Notas de [T1-137](T1-137-sucesos-danos-y-arrollamientos-acotados.md) (ajuste de la revisión independiente del 2026-12-15).
- Contrato 9.3.3 a 9.3.5 (daños por terceros); ADR 0009 §2 (ubicación con el puerto de red a la fecha del hecho); REQ-RED-001.
- Código leído en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/aplicacion/danos.ts`, `aplicacion/sucesos.ts`, `db/migraciones/0013-danos-y-arrollamientos.sql` y `0021-ubicacion-del-bien-afectado.sql`, `src/http/danos.test.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md), con el id que ya citan las Notas de T1-137.
- **Automática:** un caso de uso y tests del propio módulo, sin cambiar tests existentes. La opción (a) es reversible y no toca la base; la (b) suma una migración.
- El OpenAPI de `PATCH /sucesos/:id` está en `src/http/index.ts:212-230` (la descripción ya nombra el 409 `arrollamiento-registrado`).
- [T1-324](T1-324-sucesos-el-indice-de-los-relojes-de-24-horas-deja-afuera-los-vencidos-ya-alertados.md) también mira lo que hace la edición del suceso (los relojes que recalcula): si se toman en la misma época, revisar el conflicto en `aplicacion/sucesos.ts`.
