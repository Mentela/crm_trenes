---
id: T1-328
titulo: Sucesos: editar la fecha o la línea de un suceso con bienes afectados no deja los bienes con una ubicación vieja
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
  - **(b) Reubicar en la misma transacción.** Pide levantar en parte la inalterabilidad de `bienes_afectados_del_dano` (`valor_inalterable`, `db/migraciones/0013-danos-y-arrollamientos.sql:180-184`), que se conserva como prueba (técnico 8.3). Eso es una decisión de arquitectura con efecto legal y no se toma en esta tarea: si se prefiere (b), se escribe un ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`. Sin ese ADR aprobado, la tarea hace (a).
- **Tests `REQ-SUC-027`** en `src/http/danos.test.ts` (o junto a los de la edición): con un bien cargado, cambiar la línea del suceso; con un bien cargado, cambiar la fecha civil; los dos con 409 sin cambios en el suceso ni en el bien. Y que cambiar la hora dentro del mismo día civil, o el ramal o el km, con bienes cargados, sigue editando.
- **Sin cambiar los tests existentes** de `danos.test.ts` y de la edición del suceso. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué.
- `SPEC.md` del módulo (la edición del suceso y el OpenAPI del 409 o del 422 en `PATCH /sucesos/:id`) dice qué pasa con los bienes cargados (el 409).
- `pnpm verificar` en verde.

## Fuentes

- PR #339 (T1-137), Notas de [T1-137](T1-137-sucesos-danos-y-arrollamientos-acotados.md) (ajuste de la revisión independiente del 2026-12-15).
- Contrato 9.3.3 a 9.3.5 (daños por terceros); ADR 0009 §2 (ubicación con el puerto de red a la fecha del hecho); REQ-RED-001.
- Código leído en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/aplicacion/danos.ts`, `aplicacion/sucesos.ts`, `db/migraciones/0013-danos-y-arrollamientos.sql` y `0021-ubicacion-del-bien-afectado.sql`, `src/http/danos.test.ts`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md), con el id que ya citan las Notas de T1-137.
- **Automática:** un caso de uso y tests del propio módulo, sin cambiar tests existentes. La opción (a) es reversible y no toca la base; la (b) solo con un ADR aprobado (ajuste de la revisión de la PR #345: aflojar la inalterabilidad de una prueba conservada no se decide sola).
- El OpenAPI de `PATCH /sucesos/:id` está en `src/http/index.ts:212-230` (la descripción ya nombra el 409 `arrollamiento-registrado`); el 409 nuevo se suma ahí.
- [T1-324](T1-324-sucesos-el-indice-de-los-relojes-de-24-horas-deja-afuera-los-vencidos-ya-alertados.md) también mira lo que hace la edición del suceso (los relojes que recalcula): si se toman en la misma época, revisar el conflicto en `aplicacion/sucesos.ts`.
- **Hecha el 2026-12-16 con la opción (a), el 409** (no hay ADR que levante la inalterabilidad de los bienes). Plan seguido: tests de los criterios en `src/http/danos.test.ts` (describe «edición del suceso con bienes afectados») → `exigirSinBienesAfectados` → OpenAPI y SPEC.
  - `src/aplicacion/danos.ts`: `exigirSinBienesAfectados(trx, sucesoId)` responde 409 `suceso-con-bienes-afectados` si el suceso tiene algún bien en `bienes_afectados_del_dano`; el `detalle` dice que la línea y la fecha se corrigen antes de cargar los bienes.
  - `src/aplicacion/sucesos.ts` (`editarSuceso`): la llama, ya autorizado y bloqueado el suceso y después de `exigirArrollamientoVigente`, solo si cambia la línea o la fecha civil (`fechaCivilAR`) de `horaSuceso`. La hora dentro del mismo día civil, el ramal y el km siguen editando.
  - Ajuste de la revisión: `registrarBienAfectado` no bloqueaba el suceso, así que un bien cargado a la vez que la edición leía la línea y la fecha viejas y quedaba mal ubicado igual (el test de concurrencia lo reproducía: un bien en C14 aceptado en un suceso ya pasado a San Martín). Ahora comparte el suceso (`FOR KEY SHARE`, el bloqueo `compartir` de `sucesoAutorizado`) antes de leerlas: la edición en curso termina antes y el bien se ubica con lo nuevo, o la edición llega después, ve el bien y responde 409. Orden de bloqueos: daño y después suceso; la edición del suceso no toma el daño, así que no se cruzan.
  - OpenAPI de `PATCH /sucesos/:id` (`src/http/index.ts`) y `SPEC.md` (alta y edición; rutas) nombran el 409.
  - Tests `REQ-SUC-027`: cambiar la línea y cambiar la fecha civil (5 de julio a las 22 en la Argentina, mismo día UTC que el suceso) con un bien cargado → 409 sin cambios en el suceso, el daño, el bien, eventos ni auditoría; la hora en el mismo día civil y el ramal y el km siguen editando sin tocar el bien; y la carga concurrente de un bien. No cambió ningún test existente. REQ-SUC-027 ya estaba `hecho`.
  - Revisión: el plugin no está registrado y la sesión no tiene herramienta de subagentes, así que la revisión con el rol de `revisor-codigo` la hizo la misma sesión sobre el diff; el hallazgo de concurrencia quedó corregido con su test.

- **Ajustes de la revisión de la PR #357 (2026-12-16):**
  - `exigirSinBienesAfectados` buscaba en `bienes_afectados_del_dano` por `suceso_id`, que no tiene índice (0013 solo crea `bienes_afectados_por_dano (dano_id)`): cada PATCH que cambiaba la línea o la fecha recorría todos los bienes con el suceso bloqueado. Ahora usa `primerBienDelSuceso` (`src/aplicacion/danos.ts`), que va por `danos_de_terceros` (`un_dano_por_suceso`) y une los bienes por `dano_id`, sin migración. Test `REQ-SUC-027: buscar si el suceso tiene bienes afectados usa índices…` (EXPLAIN con `enable_seqscan = off`): fallaba con `Seq Scan on bienes_afectados_del_dano`.
  - Orden inverso de la carrera: test `REQ-SUC-027: una edición de la línea o la fecha que llega mientras se carga un bien espera la carga y ve el bien…` ([POST bien, PATCH] con `enCola`, para la línea y para la fecha: 201 y después 409). El código ya era correcto; con la mutante que adelanta `exigirSinBienesAfectados` antes del `FOR UPDATE` de `editarSuceso` el test falla (el PATCH responde 200 y pasa el suceso a San Martín).
  - OpenAPI: la respuesta 409 compartida de las escrituras del suceso (`erroresDeEscrituraDeSucesos`, `src/http/esquemasDeSucesos.ts`) ahora nombra `arrollamiento-registrado` y `suceso-con-bienes-afectados` de la edición. Test `REQ-SUC-027: el OpenAPI documenta en la respuesta 409…`, que fallaba antes.
  - Queda para otra tarea (anterior a esta PR y de otro alcance): `danoParaEscribir` toma el daño con `FOR UPDATE` antes de autorizar el suceso, al revés de la regla de T1-223 (`delSuceso.ts`); un usuario de otra empresa espera los bloqueos antes del 404.
