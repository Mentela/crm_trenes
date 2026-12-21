---
id: T1-357
titulo: Archivos: pasar el tope de versiones de versionesDe lanza un error con código propio, distinguible de una falla del almacén
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-315, T1-354]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #386 (T1-354, 2026-12-18). `versionesDe` (`plataforma/archivos/src/almacen.ts:348`) corta al pasar `MAXIMO_DE_VERSIONES_POR_CLAVE` (100 entradas, marcas de borrado incluidas; `:171`) con un `Error` genérico (`:372-375`). Quien llama no lo puede distinguir de una caída del almacén sin leer el texto: bienes lo reconoce hoy con la expresión `DEMASIADAS_VERSIONES` sobre el mensaje (`modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts`, en `tarea/T1-354`), así que un cambio de redacción en plataforma apaga en silencio una alerta con efecto legal (ADR 0017; contrato 5.4.2 y 34.3). Mismo problema y mismo arreglo que [T1-325](T1-325-archivos-pasar-el-tope-de-paginas-de-las-anclas-lanza-un-error-con-codigo-propio.md) para el listado de anclas.

## Criterio de aceptación

- **Error distinguible y exportado.** Al pasar el tope, `versionesDe` lanza un `Error` común (no un `ErrorDeDominio`: los errores del bucket no salen al cliente, `plataforma/nucleo/src/errores.ts:1-3`) con una marca estable propia, la propiedad `codigo` (por ejemplo `"versiones-excedidas"`), exportada como constante desde `@crm/archivos` (`src/index.ts`) junto con una función que lo reconozca por esa marca. Es lo que usan los otros módulos: sale por la API pública del paquete, no por el texto.
- **El tope no cambia.** Sigue en 100 entradas por clave contando las marcas de borrado (decisión vigente, [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», 2026-12-15, T1-315/T1-316). Sigue cortando sin pedir la página siguiente y sin devolver una lista truncada. El mensaje sigue nombrando la clave, el bucket y el tope.
- **Si T1-325 ya está integrada,** se sigue el mismo patrón (nombre del campo, forma de la función que reconoce) y se dice en Notas; si `paginasDeVersiones` (`src/s3.ts`) ganó un error tipado, no se mezclan los dos códigos.
- **Test `REQ-BIE-006`** en `src/almacen.test.ts`, con el S3 falso de `describe("tope de versiones por clave (T1-315)")`: el error al pasar el tope trae el código exportado y la función lo reconoce; un error cualquiera de S3 (por ejemplo un 503) y el de un bucket inexistente no lo traen.
- **Sin cambiar asserts de los tests existentes** del tope.
- `plataforma/archivos/SPEC.md` («Tope de versiones») dice qué lanza y con qué código.
- `pnpm verificar` en verde.
- **Segundo paso, fuera de esta tarea:** bienes deja de comparar el texto (`DEMASIADAS_VERSIONES` en `conciliacionDePdfsDelActa.ts`) y usa la función exportada. Es otro módulo: se ajusta en otra tarea de `modulos/bienes` (o en [T1-356](T1-356-bienes-la-verificacion-del-inventario-detecta-el-pdf-de-un-acta-asentada-borrado-y-vuelto-a-subir.md), si se toma después de esta), no acá.

## Fuentes

- Revisión de la PR #386 (T1-354), 2026-12-18; Notas de T1-354 en `origin/tarea/T1-354` («Para otra tarea», punto a).
- [`plan/decisiones.md`](../decisiones.md), «Aceptadas por delegación», 2026-12-15: tope de versiones de `versionesDe`.
- Código en `origin/desarrollo` (`3b84186`): `plataforma/archivos/src/almacen.ts` (`MAXIMO_DE_VERSIONES_POR_CLAVE`, `:171`; `versionesDe`, `:348-398`).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana, como T1-325: afecta una alerta con efecto legal (ADR 0017).
- **Bloqueada hasta integrar T1-354 (PR #386).** Se desbloquea al integrar la #386: el plan siguiente suma T1-354 a `depende` y la pasa a `lista` (recordatorio en `plan/handoff-cierre.md`, sección e). Al tomarla, verificar en `desarrollo` el nombre `DEMASIADAS_VERSIONES` y dónde lo compara bienes: las citas de `conciliacionDePdfsDelActa.ts` son de la rama `tarea/T1-354` y pueden cambiar antes de integrarse.
- Depende de [T1-315](T1-315-archivos-versionesde-mide-la-lectura-de-retenciones-y-la-acota.md), que puso el tope. El cambio de plataforma no necesita T1-354 (PR #386, abierta, la que empieza a reconocer el error desde bienes por el texto), pero conviene tomarla después de su integración para que el segundo paso en bienes tenga sobre qué ajustarse. T1-354 no está en `depende` porque su archivo todavía no existe en `desarrollo` y `herramientas/tareas.mjs` rechaza una dependencia inexistente.
- **Hecha el 2026-12-21.** Plan: test rojo en `src/almacen.test.ts` → error marcado en `src/almacen.ts` → SPEC.md.
  - `versionesDe` lanza al pasar el tope un `Error` común con `codigo: CODIGO_DE_VERSIONES_EXCEDIDAS` (`"versiones-excedidas"`), y `esErrorDeVersionesExcedidas` lo reconoce (rechaza un `ErrorDeDominio` con el mismo código). Ambos salen por `@crm/archivos` (`src/index.ts` reexporta `almacen.ts`). Tipo `ErrorDeVersionesExcedidas`.
  - **Patrón de T1-325** (integrada): mismo campo `codigo`, misma forma de la función (`esErrorDe…`, `Error` y no `ErrorDeDominio`), constante `CODIGO_DE_…_EXCEDIDAS`. No se mezcla con `TopeDePaginasExcedido`/`anclas-excedidas`: `versionesDe` no pasa `maximoDePaginas` a `paginasDeVersiones`, y un test fija que un error con `anclas-excedidas` no se reconoce como de versiones.
  - El tope, el corte sin pedir la página siguiente y el texto del mensaje (clave, bucket y tope) no cambian; ningún assert existente se tocó. Tests nuevos `REQ-BIE-006 … (T1-357)`: código y reconocimiento al pasar el tope; un 503 de S3 y un bucket inexistente salen sin el código; la función reconoce la marca y nada más.
  - Verificación: `pnpm verificar` en verde (479 archivos, 5306 tests; límites y trazabilidad ok). REQ-BIE-006 ya estaba en `Estado: hecho`. No se agrega ejemplo a `docs/arquitectura.md`: el patrón ya lo introdujo T1-325.
  - **Para otra tarea de `modulos/bienes`** (no tocado acá): en `desarrollo`, `modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts` define `DEMASIADAS_VERSIONES = /tiene más de \d+ versiones y marcas de borrado/` (`:178`) y lo compara con `error.message` (`:295`). Sigue funcionando porque el texto no cambió, pero debe pasar a `esErrorDeVersionesExcedidas` de `@crm/archivos` (y actualizar el comentario de `:174`, que dice «un `Error` sin código»). Puede ir en T1-356 si se toma después.
