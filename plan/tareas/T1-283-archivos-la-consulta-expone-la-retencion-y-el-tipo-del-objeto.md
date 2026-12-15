---
id: T1-283
titulo: Archivos: la consulta de una clave expone el modo y la fecha de retención del objeto, su fecha de escritura en S3 y su tipo, para que quien concilia no acepte un objeto sin COMPLIANCE
etapa: 1
modulo: plataforma/archivos
estado: hecha
depende: [T1-205]
requisitos: [REQ-PLA-008]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #294 (T1-206, bienes), hallazgo **medio de seguridad**: la conciliación de fotos acepta objetos sin retención COMPLIANCE y sin comparar el `ContentType`.

`subir` (`plataforma/archivos/src/almacen.ts`, líneas 112 a 130 en `origin/desarrollo`, `56a085b`; sin cambios desde `6bbbe04`) escribe cada versión con `ObjectLockMode: "COMPLIANCE"` y `ObjectLockRetainUntilDate` (técnico 17.2.2 y anexo IV 7; ADR 0002: evidencias inalterables). Pero un objeto escrito directo en S3 sobre la clave, salteando `subir` (Notas de T1-205, «Límites conocidos»), puede no tener retención (el bucket no tiene regla por omisión: `asegurarBucketConBloqueo`, `src/s3.ts`, líneas 63 a 81, solo comprueba que el bloqueo esté habilitado), o tenerla en GOVERNANCE o con una fecha corta, y se puede borrar o reemplazar después. `consultar` (líneas 172 a 188) no dice nada de eso: `ArchivoConsultado` (líneas 33 a 41) trae clave, versión, huella del metadato, tipo y tamaño. La conciliación de T1-206 (`modulos/bienes/src/aplicacion/conciliacionDeFotos.ts`, `buscarEnElAlmacen`, líneas 88 a 115 en `origin/desarrollo`, integrada con la #294) recalcula la huella con `leer` y, si coincide, da la foto por guardada: un objeto con el contenido correcto pero sin retención queda registrado como evidencia inalterable sin serlo. Tampoco compara el tipo, aunque `consultar` ya lo devuelve (`tipo: cabecera.ContentType ?? ""`, línea 185).

Esta tarea es solo la parte de `plataforma/archivos`: que el contrato del almacén exponga lo que hace falta para decidir. La consume [T1-285](T1-285-bienes-la-conciliacion-de-fotos-exige-retencion-compliance-y-el-tipo-de-la-intencion.md) en `modulos/bienes`.

## Criterio de aceptación

- **Retención en la consulta.** `ArchivoConsultado` suma `modoBloqueo: "COMPLIANCE" | "GOVERNANCE" | null` y `bloqueadoHasta: Date | null` de la versión devuelta (`null` en los dos cuando el objeto no tiene retención). Se leen de forma que **«sin retención» no se confunda con «sin permiso para leerla»**: `HeadObject` omite `ObjectLockMode` y `ObjectLockRetainUntilDate` cuando la credencial no tiene `s3:GetObjectRetention`, igual que para un objeto sin retención. Por eso se piden con `GetObjectRetention` sobre la versión (`VersionId` de la cabecera): el código con que S3 y MinIO dicen que la versión no tiene retención (`NoSuchObjectLockConfiguration`; confirmarlo contra MinIO en el test) da `null`, y cualquier otra falla (403, red) se propaga como hoy, para que quien concilia la trate como un error del almacén y no como un objeto sin retención. Si la tarea elige leerlos de `HeadObject`, tiene que documentar y probar cómo distingue los dos casos.
- **Fecha de escritura según S3.** `ArchivoConsultado` suma `modificadoEn: Date`, el `LastModified` que devuelve `HeadObject` para esa versión (la hora del servidor S3 al guardarla, con precisión de segundo, truncada). Es la referencia con la que quien concilia mide la retención (T1-285): la pone S3 y no la puede elegir quien escribe directo en la clave, y es el mismo reloj con el que S3 hace cumplir `ObjectLockRetainUntilDate`. No se usa la hora de registro de quien llama (por ejemplo `registrada_en` de bienes): la pone otro reloj, y un desfase entre los dos dejaría una foto legítima `fallida` para siempre. El JSDoc lo dice. Si la cabecera viene sin `LastModified` (no debería con S3 ni con MinIO), `consultar` lanza un error del almacén, no devuelve una fecha inventada.
- **Retención mínima del almacén.** Quien consulta tiene que poder comparar `bloqueadoHasta` con la retención que `subir` habría puesto sin leer la configuración de `@crm/archivos` por su cuenta: `AlmacenS3` expone la retención configurada (por ejemplo `retencionDias`, de `ConfiguracionArchivos.retencionDias`) o una función pura del contrato (por ejemplo `retencionMinimaDesde(fecha)`) que devuelve la fecha mínima con el mismo redondeo al segundo que `subir` (línea 112). La tarea elige y lo documenta en el JSDoc.
- **Tipo tal como lo guarda S3.** `tipo` sigue siendo el `ContentType` de la versión, sin normalizar; el JSDoc de `ArchivoConsultado` dice que es el que trae S3 (no el que `subir` validó) y que quien concilia lo compara con el de su intención.
- Tests contra MinIO (con `REQ-PLA-008` en el título), en el bloque `consultar` de `src/almacen.test.ts` (línea 286):
  - un archivo subido con `subir` da `modoBloqueo: "COMPLIANCE"` y el mismo `bloqueadoHasta` que devolvió `subir`, y un `modificadoEn` entre la hora de antes de la llamada truncada al segundo menos un margen con nombre y la de después más ese margen (por ejemplo `MARGEN_DEL_RELOJ_DE_S3_MS`, unos segundos, con su porqué en el comentario: el `LastModified` lo pone el reloj del servidor S3, no el del proceso del test; con el MinIO que levanta `levantarS3DePrueba` en Docker son la misma máquina, pero con Docker Desktop o WSL2 el reloj de la VM puede correrse unos segundos respecto del anfitrión). Con un S3 externo (`ARCHIVOS_S3_ENDPOINT` en el entorno, `plataforma/archivos/src/pruebas.ts`, líneas 3 y 79 a 87) el desfase no tiene cota: el test lo dice en el comentario, y si el desfase supera el margen el test falla diciendo que el reloj del S3 externo está corrido (no se agranda el margen para que pase);
  - un objeto escrito directo con `PutObjectCommand` sobre una clave, con el metadato `sha256` correcto y **sin** retención, da `modoBloqueo: null` y `bloqueadoHasta: null`;
  - uno escrito directo con `ObjectLockMode: "GOVERNANCE"` da `"GOVERNANCE"` y su fecha;
  - uno escrito directo con otro `ContentType` (por ejemplo `application/octet-stream` sobre una clave `.jpg`) devuelve ese tipo tal cual;
  - una falla al leer la retención que no sea «sin retención» se propaga (por ejemplo, con un cliente sin permiso o un doble del `S3Client` que da 403), no da `null`.
- El `toEqual` de `consultar` (`src/almacen.test.ts`, líneas 293 a 299) suma los tres campos nuevos (`modoBloqueo`, `bloqueadoHasta` y `modificadoEn`, este con el rango y el margen del punto anterior): queda más estricto, no más débil; la PR lo explica. Ningún otro test se afloja.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #294 (T1-206), sesión del 2026-12-14, hallazgo medio de seguridad.
- ADR 0002 (almacén con bloqueo COMPLIANCE); técnico 17.2.2 y anexo IV 7; Notas de T1-205 («Límites conocidos»).
- `origin/desarrollo` (`56a085b`; `plataforma/archivos` sin cambios desde `6bbbe04`): `plataforma/archivos/src/almacen.ts` (líneas 33 a 41, 112 a 130 y 172 a 188), `src/s3.ts` (`cabeceraDelObjeto`, 33 a 57; `asegurarBucketConBloqueo`, 63 a 81) y `src/almacen.test.ts` (líneas 286 a 299; `GetObjectRetentionCommand` ya se usa en las líneas 101 y 158).
- `origin/desarrollo` (`139e0eb`, la #294 integrada; el código de bienes es el de `ce7e262`): `modulos/bienes/src/aplicacion/conciliacionDeFotos.ts` (`buscarEnElAlmacen`, líneas 88 a 115).
- Revisión de la PR #300 (T1-216), sesión del 2026-12-14, detalle: el margen del reloj en el test de `modificadoEn`. `origin/desarrollo` (`56a085b`): `plataforma/archivos/src/pruebas.ts` (`ARCHIVOS_S3_ENDPOINT`, líneas 3 y 79 a 87).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md). T1-205 ya está hecha, por eso es tarea nueva y no un ajuste de su criterio.
- **Humana:** `plataforma/archivos` guarda evidencias inalterables (ADR 0002) y está entre las zonas marcadas de `docs/automatizacion.md` («Decisiones humanas»). Ninguna tarea automática depende de ella (instrucción 9 de T0-30).
- **Lo consume bienes después:** comparar el modo, la fecha de retención contra `modificadoEn` y el tipo con la intención y decidir el estado de la foto es de `modulos/bienes`, en T1-285. Esta tarea no toca `modulos/bienes`.
- Si se lee la retención con `GetObjectRetention`, la credencial de quien concilia (el worker) necesita `s3:GetObjectRetention`. Es configuración del despliegue (IAM), no de esta tarea: ya está en la fila «Política IAM» de la sección c de `plan/handoff-cierre.md`; si la tarea lee la retención de otra forma, la PR corrige esa fila.
- `modificadoEn` se sumó el 2026-12-14 por la revisión de la PR de plan #298 (hallazgo medio): la primera versión de T1-285 medía la retención desde `registrada_en` de bienes, que usa otro reloj que el almacén.
- El margen del reloj en el test de `modificadoEn` se sumó el 2026-12-14 por la revisión de la PR #300 (detalle de la sesión): el rango estricto antes y después de la subida fallaba con un S3 externo o con el reloj de la VM de Docker Desktop o WSL2.
- Un `DeleteObject` sin `VersionId` sigue dejando la marca de borrado y `consultar` sigue dando `null` (sin cambios).
- **Hecho (2026-12-14):** `ArchivoConsultado` suma `modoBloqueo`, `bloqueadoHasta` y `modificadoEn`. La retención se lee con `GetObjectRetention` sobre el `VersionId` de la cabecera (no de HeadObject, que la omite también sin permiso): `NoSuchObjectLockConfiguration` (confirmado contra MinIO por el test del objeto sin retención) da `null`; cualquier otra falla se propaga, y una retención sin modo conocido o sin fecha lanza. `modificadoEn` es el `LastModified` de HeadObject; si falta, lanza. Se eligió `AlmacenS3.retencionMinimaDesde(desde)` (pura, mismo redondeo al segundo hacia arriba que `subir`, que ahora la usa). `crearAlmacen` acepta un tercer parámetro opcional `cliente` (como `crearAlmacenDeAnclas`) para probar el 403 de `GetObjectRetention` y la cabecera sin `LastModified` con un cliente real al que un middleware le cambia solo esa respuesta: el root de MinIO no admite quitarse un permiso. Contrato en `plataforma/archivos/SPEC.md`. La fila «Política IAM» de `plan/handoff-cierre.md` no cambia (se usa `GetObjectRetention`). El consumo en `modulos/bienes` sigue en T1-285.
- **Revisión:** sin herramienta de subagentes en la sesión; los roles revisor-codigo y revisor-seguridad se aplicaron sobre el diff en la misma sesión, sin hallazgos críticos ni altos.
