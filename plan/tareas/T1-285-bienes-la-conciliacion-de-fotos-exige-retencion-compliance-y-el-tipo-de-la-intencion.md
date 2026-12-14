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
  - `modoBloqueo === "COMPLIANCE"` y `bloqueadoHasta >= retencionMinimaDesde(modificadoEn) - TOLERANCIA_DE_LA_RETENCION_MS`: la retención mínima se cuenta desde el `LastModified` de S3 de esa versión (`modificadoEn`, T1-283), **no** desde `registrada_en` de la intención. `registrada_en` la pone el reloj de bienes (la API) y `bloqueadoHasta` el de `subir`, y S3 hace cumplir la retención con el suyo: compararlas mezcla relojes, y un desfase dejaría una foto legítima `fallida` para siempre (`fallida` es final, `0008-archivo-de-las-fotos.sql`). `modificadoEn` la pone S3, quien escribe directo no la elige, y es el reloj que hace cumplir el bloqueo;
  - `tipo` igual al de la intención (`fotos_de_observacion.tipo`).
- **Tolerancia con nombre:** `TOLERANCIA_DE_LA_RETENCION_MS` (constante exportada, 10 min, con su porqué en el comentario). Hace falta aun con relojes perfectos: `subir` calcula `bloqueadoHasta` con su `ahora` **antes** del `PutObject`, y S3 fija `LastModified` al terminar de recibirlo, así que `LastModified + retención` queda después de `bloqueadoHasta` por lo que tardó la subida (hasta 3 intentos de 5 s de conexión y 30 s de pedido del cliente de `@crm/archivos`, más las esperas entre intentos: menos de 3 min), más el desfase entre el reloj de la máquina que corrió `subir` y el de S3 (sincronizados por NTP: segundos). 10 min cubre eso con margen y es despreciable frente a la retención (`RETENCION_PREDETERMINADA_DIAS`, 60 años y 15 días): un objeto escrito directo con una retención hasta 10 min más corta que la de `subir` sigue bloqueado 60 años. Es lo más conservador que se puede verificar: sin tolerancia fallarían las subidas legítimas que cruzan un segundo (`subir` redondea `bloqueadoHasta` hacia arriba al segundo con `Math.ceil`, `plataforma/archivos/src/almacen.ts`, líneas 112 a 114, y `LastModified` se trunca al segundo: una subida que empieza y termina en el mismo segundo pasa sin tolerancia; una que cruza el borde, no); medido desde `registrada_en`, la tolerancia tendría que cubrir un desfase de relojes sin cota. La comparación es una función pura (en `src/dominio/` o junto al caso de uso), con tests unitarios en el borde: justo en el mínimo menos la tolerancia pasa; un segundo antes, no.
- Si no se cumple, la foto pasa a `fallida` (no `pendiente`: ese objeto no se va a arreglar solo) y la auditoría guarda la versión encontrada y el motivo: `sin-retencion-compliance` (con el modo, la fecha de retención y el `modificadoEn` encontrados y la mínima exigida, para que un falso rechazo por un desfase mayor que la tolerancia se pueda diagnosticar) u `otro-tipo` (con el tipo de la intención y el encontrado). Cada motivo es un código fijo, no texto libre. El archivo queda en el almacén como esté.
- Un error al leer la retención (el que T1-283 propaga, por ejemplo un 403) es un error del almacén: la foto sigue `pendiente` y se registra en el log, como los demás (líneas 240 a 252).
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-005` en el título, en `conciliacionDeFotos.test.ts`: un objeto escrito directo sobre la clave de la intención con el contenido y el metadato `sha256` correctos y **sin retención** queda `fallida`, no `guardada`; lo mismo con retención GOVERNANCE y con COMPLIANCE más corta que la mínima (escrita directo con `ObjectLockRetainUntilDate` = ahora + 1 h; el almacén de prueba retiene 1 día, `ARCHIVOS_RETENCION_DIAS: "1"` en `levantarAlmacenDePrueba`); uno escrito directo con COMPLIANCE hasta ahora + 1 día − 5 min (dentro de la tolerancia) queda `guardada`; uno con el contenido correcto y otro `ContentType` queda `fallida` con `otro-tipo`; una foto subida por la carga normal sigue quedando `guardada` (el test de la línea 195 no cambia). Ningún test existente se afloja.
- **El test «pasa a guardada» (línea 195) sigue igual, sin tocar sus asserts:** la API de ese test corre con `relojFijo` en `INICIO` (2027-03-10), así que `registrada_en` es de 2027, mientras que el almacén real de la prueba (`levantarAlmacenDePrueba`) usa `relojDelSistema` y retiene 1 día: `bloqueadoHasta` queda en la fecha real más un día. Medido desde `registrada_en`, ese test fallaría (por eso la revisión lo marcó); medido desde `modificadoEn`, que pone MinIO con el reloj de la misma máquina que corrió `subir`, la diferencia es la duración de la subida (milisegundos) y pasa sin cambiar nada. Si no pasa sin tocar sus asserts, la tarea se detiene y lo explica (regla «los tests no se aflojan»).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #294 (T1-206), sesión del 2026-12-14, hallazgo medio de seguridad.
- REQ-BIE-005; contrato 6.3.5; ADR 0002; técnico 17.2.2.
- Revisión de la PR de plan #298 (T1-282), 2026-12-14, hallazgo medio: medir la retención desde `registrada_en` mezclaba relojes y rompía el test de la línea 195. `plataforma/archivos/src/almacen.ts` (`subir`, líneas 112 a 130: `bloqueadoHasta` desde `reloj.ahora()` antes del `PutObject`; cliente S3 con `maxAttempts: 3`, `connectionTimeout: 5_000`, `requestTimeout: 30_000`, líneas 75 y 76) y `src/configuracion.ts` (`RETENCION_PREDETERMINADA_DIAS`, línea 9); `modulos/bienes/src/entorno.test-utils.ts` (`levantarAlmacenDePrueba`, línea 247).
- `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (líneas 88 a 115, 240 a 252 y 267 a 277), `conciliacionDeFotos.test.ts` (línea 195) y `db/migraciones/0008-archivo-de-las-fotos.sql` (línea 23).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md). La referencia de la retención (`modificadoEn` en vez de `registrada_en`) y la tolerancia con nombre se corrigieron el mismo día por la revisión de la PR #298.
- **Humana:** depende de T1-283, humana (instrucción 9 de T0-30: una tarea automática no puede depender de ella), y toca un medio de seguridad de evidencias inalterables (ADR 0002). Ninguna tarea automática depende de esta. T1-206 ya está hecha en `desarrollo` (#294, `139e0eb`); la tarea se puede tomar cuando T1-283 esté hecha.
- La justificación de la tolerancia («sin tolerancia fallarían las subidas que cruzan un segundo», no «toda foto legítima») se corrigió el 2026-12-14 por la revisión de la PR #300 (detalle de la sesión).
- La #294 se integró sin arreglo para esto: las líneas citadas son las de `desarrollo`.
- Toca el mismo archivo de test que [T1-284](T1-284-bienes-test-del-informe-inicial-cerrado-en-la-conciliacion-de-fotos.md): no dependen entre sí, pero conviene tomarlas en serie.
