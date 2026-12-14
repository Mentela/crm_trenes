---
id: T1-285
titulo: Bienes: la conciliación de fotos no da por guardado un objeto sin retención COMPLIANCE suficiente ni con otro tipo que el de la intención
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-206, T1-283]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #294 (T1-206), hallazgo **medio de seguridad**, parte de `modulos/bienes`. La parte de `plataforma/archivos` es [T1-283](T1-283-archivos-la-consulta-expone-la-retencion-y-el-tipo-del-objeto.md).

En `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`), `buscarEnElAlmacen` (`modulos/bienes/src/aplicacion/conciliacionDeFotos.ts`, líneas 88 a 115) da el hallazgo `esta` cuando la huella del metadato y la recalculada por `leer` son las de la intención, y la foto pasa a `guardada` (líneas 267 a 277). No mira si la versión tiene retención COMPLIANCE ni compara el tipo: un objeto escrito directo en S3 sobre la clave de la intención, con el contenido correcto pero sin retención (o en GOVERNANCE, o con una fecha corta), queda asentado como evidencia inalterable (ADR 0002) y se puede borrar después; y uno con otro `ContentType` se sirve con un tipo que la carga nunca validó (la intención guarda el tipo validado, columna `tipo` de `0008-archivo-de-las-fotos.sql`, línea 23).

## Criterio de aceptación

- `buscarEnElAlmacen` usa lo que expone T1-283 (`modoBloqueo`, `bloqueadoHasta`, `tipo` y la retención mínima del almacén) y, antes de devolver `esta`, exige:
  - `modoBloqueo === "COMPLIANCE"` y `bloqueadoHasta` no anterior a la retención mínima contada desde el registro de la intención (`registrada_en`, que es anterior a la subida: `subir` cuenta desde su propio `ahora`, que es posterior);
  - `tipo` igual al de la intención (`fotos_de_observacion.tipo`).
- Si no se cumple, la foto pasa a `fallida` (no `pendiente`: ese objeto no se va a arreglar solo) y la auditoría guarda la versión encontrada y el motivo: `sin-retencion-compliance` (con el modo y la fecha encontrados) u `otro-tipo` (con el tipo de la intención y el encontrado). Cada motivo es un código fijo, no texto libre. El archivo queda en el almacén como esté.
- Un error al leer la retención (el que T1-283 propaga, por ejemplo un 403) es un error del almacén: la foto sigue `pendiente` y se registra en el log, como los demás (líneas 240 a 252).
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-005` en el título, en `conciliacionDeFotos.test.ts`: un objeto escrito directo sobre la clave de la intención con el contenido y el metadato `sha256` correctos y **sin retención** queda `fallida`, no `guardada`; lo mismo con retención GOVERNANCE y con COMPLIANCE más corta que la mínima; uno con el contenido correcto y otro `ContentType` queda `fallida` con `otro-tipo`; una foto subida por la carga normal sigue quedando `guardada` (el test de la línea 195 no cambia). Ningún test existente se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #294 (T1-206), sesión del 2026-12-14, hallazgo medio de seguridad.
- REQ-BIE-005; contrato 6.3.5; ADR 0002; técnico 17.2.2.
- `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (líneas 88 a 115, 240 a 252 y 267 a 277), `conciliacionDeFotos.test.ts` (línea 195) y `db/migraciones/0008-archivo-de-las-fotos.sql` (línea 23).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md).
- **Humana:** depende de T1-283, humana (instrucción 9 de T0-30: una tarea automática no puede depender de ella), y toca un medio de seguridad de evidencias inalterables (ADR 0002). Ninguna tarea automática depende de esta. T1-206 ya está hecha en `desarrollo` (#294, `139e0eb`); la tarea se puede tomar cuando T1-283 esté hecha.
- La #294 se integró sin arreglo para esto: las líneas citadas son las de `desarrollo`.
- Toca el mismo archivo de test que [T1-284](T1-284-bienes-test-del-informe-inicial-cerrado-en-la-conciliacion-de-fotos.md): no dependen entre sí, pero conviene tomarlas en serie.
