---
id: T1-372
titulo: Bienes: la verificación de la constatación del reclamo detecta el PDF del acta o de una constancia que se borró y se volvió a subir
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-356]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la PR #406 ([T1-356](T1-356-bienes-la-verificacion-del-inventario-detecta-el-pdf-de-un-acta-asentada-borrado-y-vuelto-a-subir.md)), 2026-12-22. T1-356 hace que la verificación del inventario inicial mire el historial de la clave de cada PDF. La verificación de la constatación de un reclamo (`verificarConstatacion`, `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts:670`) tiene el mismo hueco: `contraElAlmacen` lee la versión registrada, que en COMPLIANCE sigue sana, y no ve que alguien borró el PDF y lo volvió a subir encima.

El acta de constatación funda el escudo del concesionario ante un reclamo ambiental o de estado del bien (contrato 9.6.7; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md)): una manipulación que la verificación da por buena tiene efecto legal.

## Criterio de aceptación

- **Mira el historial de la clave** del PDF del acta y de cada constancia de envío (`archivosDe`) con `contraElHistorial` (`historialDeLosPdfDelActa.ts`, de T1-356), sin duplicar su criterio. Otra versión o una marca de borrado además de la registrada, aunque la huella coincida, da la comprobación contra `almacen` como no coincidente y `integro: false`, con el motivo en la respuesta.
- **Alerta y auditoría como en T1-356:** log `error` sin datos personales ni contenido, y el historial en la auditoría de la verificación, con el mismo tope de entradas (`TOPE_DE_ENTRADAS_AUDITADAS`).
- **Más de 100 versiones** (`esErrorDeVersionesExcedidas`): no coincide y alerta; no se pagina ni se reintenta.
- **No confunde una falla con una manipulación:** una constatación sana sigue verificando bien; con el almacén caído o sin `versionesDe`, no da íntegro ni la toma por una manipulación (ver «Un PDF que no se puede leer»).
- **Alteración vista y verificación que falla después:** como en T1-356, lo ya visto (por contenido o por historial) se alerta y se audita aunque falle otra lectura; sin `s3:ListBucketVersions` responde «no se pudo verificar», nunca íntegro.
- **Un PDF que no se puede leer no corta la verificación** (la de la constatación y la del inventario; decidido por la sesión de revisión el 2026-12-22): ante una falla de un solo objeto (404, `NoSuchKey` o `AccessDenied` sobre ese objeto) sigue con los demás. Corta solo ante una falla de todo el almacén: conexión, 5xx, reintentos agotados o falta de `s3:ListBucketVersions`, que afecta a todos los objetos por igual. El resultado lista los que quedaron sin verificar y nunca es íntegro. Un test por cada caso.
- **Dos huecos bajos de la verificación del inventario** (revisión de seguridad de la #406; solo los alcanza quien reescribe la base salteando los triggers), con su test `REQ-BIE-006`: (a) dos documentos con la misma clave y versión comparten la lectura (`leidos.porVersion`, `actaDelInventario.ts`) y el alterado sale como coincidente en el registro `verificar`: se indexa también por documento; (b) una clave de más de 128 KiB hace que `auditar` rechace `verificar` y `verificar-incompleta`, y la alteración queda alertada pero sin auditar: se recorta en lo auditado y en el detalle.
- **Un PDF sin huella en el almacén** (`archivo-sin-huella`; decidido por la sesión de revisión el 2026-12-22): hoy corta con 500 y no se audita. Pasa a contar como alteración, nunca íntegro, y se audita como una posible escritura por fuera del almacén. Con test, en las dos verificaciones.
- **Tests `REQ-BIE-007`** que fallan sin el arreglo, contra el MinIO de los tests: PDF del acta borrado y vuelto a subir con los mismos bytes; lo mismo con una constancia de envío; una constatación sana coincide; la alerta y el historial en la auditoría.
- `modulos/bienes/SPEC.md` y el OpenAPI de la ruta al día si cambian. Ningún test existente cambia de título ni de assert. `pnpm verificar` en verde.

**Menores de la revisión de la #406, sin bloquear** (se hacen acá porque son los mismos archivos):

- `loVistoEnElAlmacen` corre fuera del `try` (`inventarioInicial.ts:480`): si lanza, tapa el error original.
- Con el tope en 0, `elegidas[-1]` pierde la marca de borrado.
- La lectura de S3 se hace con la transacción `repeatable read` abierta (`inventarioInicial.ts:516`): no sostiene candados, pero retiene una conexión.
- `constatacionDelReclamo.ts:683`: con la versión en blanco pasó de 500 a «no coincide» y no tiene test.
- Tres casos de `http/historialDeLosPdfDelActa.test.ts` dependen de que antes corra `borrarYVolverASubir`: que cada uno arme lo suyo.
- El comentario de los tests sobre los triggers apagados no es exacto: el `check` de la migración 0009 acepta `' '`.

## Fuentes

- PR #406 ([T1-356](T1-356-bienes-la-verificacion-del-inventario-detecta-el-pdf-de-un-acta-asentada-borrado-y-vuelto-a-subir.md)), Notas («Para otra tarea», punto a); acordada con la sesión de revisión, por delegación de Lorenzo, 2026-12-22.
- Contrato 9.6.7; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); REQ-BIE-007.
- Código en `desarrollo` (`1c364fd`): `constatacionDelReclamo.ts:658-683` (`archivosDe`, `verificarConstatacion`) y `evidencias.ts:216` (`contraElAlmacen`). `historialDeLosPdfDelActa.ts` llega con la #406: si al integrarse cambió de nombre, vale el que haya.

## Notas

- Creada el 2026-12-22 por [T1-371](T1-371-plan-seguimientos-de-la-391-la-404-y-la-tanda-10.md).
- **Humana** por el efecto legal (contrato 9.6.7, ADR 0017) y porque depende de T1-356, humana.
- [T1-363](T1-363-bienes-la-espera-de-la-cabeza-de-auditoria-da-503-la-huella-del-almacen-en-el-intento-y-tests-con-barrera.md) y [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md) también tocan `constatacionDelReclamo.ts`, en otras funciones: si alguna entra antes, se parte de su versión.
