---
id: T1-372
titulo: Bienes: la verificación de la constatación del reclamo detecta el PDF del acta o de una constancia que se borró y se volvió a subir
etapa: 1
modulo: modulos/bienes
estado: hecha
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
- **Qué se hizo** (2026-12-29):
  - Las dos verificaciones leen los PDF con el mismo código, `lecturaDeLosPdf.ts`, que sale de lo que T1-356 tenía en `actaDelInventario.ts`. El criterio del historial sigue siendo uno solo, `contraElHistorial`.
  - La de la constatación mira el historial del acta y de cada constancia, alerta y lo audita. Si falla después de ver algo, deja `verificar-constatacion-incompleta`, el par de `verificar-incompleta`.
  - **El log del reclamo no lleva la clave ni la versión**: nunca las llevó (Ley 25.326, art. 9; T1-381). Lleva el reclamo, el documento, el motivo y cuántas entradas hay; lo demás está en la auditoría. El del inventario sigue como estaba. El error de un almacén caído lleva la clave en los dos, como antes.
  - Un PDF que el almacén rechaza leer queda sin verificar y se sigue con los demás. Lo lista la respuesta, en su comprobación con `sinVerificar`, y la auditoría.
  - Los dos huecos bajos y los seis menores, hechos. Con más de 600 PDF alterados el tope daba 0 entradas a cada uno: ahora queda al menos la primera marca de borrado.
- **Qué ya no era así, o se entendió distinto:**
  - **`archivo-sin-huella`**: `leer` de `@crm/archivos` nunca da ese código; un archivo sin huella le da `huella-no-coincide`, que ya contaba como alteración, sin decir que se pudo escribir por fuera. Se distingue con `consultar`. Si `leer` lo llega a dar, también cuenta.
  - **Falta de `s3:ListBucketVersions`**: el criterio la pone entre las fallas que cortan y también pide que responda «no se pudo verificar». Se dejó como en T1-356, con su test: responde 200, ningún PDF coincide y nada es íntegro. No corta, así una huella que no coincide se ve igual.
  - **Un 404** sigue contando como «no coincide», no como «sin verificar»: es lo que ya exigían los tests de T1-356, y en COMPLIANCE el archivo no puede faltar.
  - La versión en blanco en el reclamo ya daba «no coincide»; faltaba el test.
- **Tests existentes que cambian:**
  - `http/historialDeLosPdfDelActa.test.ts`, «un error de lectura que nombra la clave (un objeto que no subió el almacén)…»: exigía 500 con `archivo-sin-huella`, lo que esta tarea pide cambiar. Exige lo mismo (500, sin la clave en la respuesta y con la clave en el log) con un código que la verificación no reconoce, y el paréntesis del título ahora dice «uno que la verificación no reconoce». `archivo-sin-huella` pasa a la tabla de motivos: 200, no íntegro, alerta y auditoría.
  - Sin tocar sus asserts: en el mismo archivo, tres casos arman su propia re-subida y se corrigió el comentario de los triggers; `aplicacion/historialDeLosPdfDelActa.test.ts` arma las lecturas por documento; el almacén de prueba de `http/constatacionDelReclamo.test.ts` suma `versionesDe`.
- **Tests en rojo antes:** con el código anterior fallan 24 de los 62 de `http/historialDeLaConstatacion.test.ts` (nuevo) y `http/historialDeLosPdfDelActa.test.ts`.
- **Tests intermitentes, corregidos** (los encontró la revisión): tres tests nuevos de `http/historialDeLosPdfDelActa.test.ts` suponían que la primera constancia se lee antes que la segunda, pero con el reloj quieto las dos tenían la misma hora y desempataba el id, al azar. El armado adelanta el reloj un minuto entre una y otra; ningún assert cambia. Antes fallaban 2 de 6 corridas; después, 12 de 12 en verde.
- **Dos hallazgos bajos de la revisión, corregidos acá** (2026-12-29):
  - **Un PDF que no se llegó a leer** porque en cada una de las cinco vueltas se cargó otro: la respuesta lo decía, pero la auditoría del inventario lo dejaba con `motivos: []`, como sano, y ninguna de las dos lo alertaba. Ahora queda en `sinVerificar` y en `archivos` con el motivo `no-leido`, y alerta.
  - **El registro del reclamo no entraba en la auditoría justo con los PDF manipulados**: con 60 comunicaciones y 30 entradas de más en cada clave, la verificación daba 422 en vez de `integro: false`. Ahora se guardan menos entradas del historial o, si no alcanza, un registro resumido con una entrada por PDF; `recortado` dice cuánto había y cuánto se guardó. Entra con cualquier cantidad que entre sana, también con todas las filas reescritas, y vale para `verificar-constatacion-incompleta`. Lo que no coincide y por qué no se recorta. El código es `registroDeLaVerificacion.ts`; el registro del inventario no cambia.
  - Cuatro tests nuevos por la ruta (diez corridas seguidas en verde), vistos en rojo antes (en las dos verificaciones, el de las vueltas; en el reclamo, 60 y 165 comunicaciones), y los de `registroDeLaVerificacion.test.ts`. Ningún assert existente cambia. La descripción de la PR #612 es anterior a estos cambios y a los tests intermitentes: valen estas notas.
- **Verificación, con Node 24 y dos procesos:** lint, tipos, límites y trazabilidad en verde; `modulos/bienes`, `apps/api` y `apps/worker` completos en verde (132 archivos, 1906 tests). La corrida completa y la cobertura quedan para el CI. No se tocó ninguna pantalla: no corresponden los e2e.
- **Para otra tarea:**
  - La verificación del reclamo no tiene tope por usuario, como sí la del inventario (T1-294), ni hay un máximo de comunicaciones por reclamo. Ahora cada verificación hace al menos dos pedidos más al almacén por PDF. Con más de unas 165 comunicaciones, sin nada alterado, el registro de la auditoría pasa los 128 KiB y la verificación da 422 (medido: 170 entran con 131.045 bytes, 171 no; con nombres o números de registro más largos, algunas menos). Necesita una migración o ampliar la tabla de la 0016.
  - `contraElAlmacen` (`evidencias.ts`) quedó sin uso fuera de sus tests. No se sacó para no borrarlos.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** al verificar la constatación de un reclamo, el sistema ahora mira si el PDF del acta o el de una constancia de envío se borró y se volvió a subir. Si pasó, dice que no es íntegro aunque el archivo sea idéntico, avisa en el log y guarda en la auditoría qué versiones encontró. Antes lo daba por bueno. En esa verificación y en la del inventario inicial, un PDF que el almacén no deja leer ya no frena a los demás: queda «sin verificar» y el resultado nunca es íntegro. Un archivo que no subió el sistema cuenta como alterado. Si hay tantas versiones que no entran en el registro de la auditoría, se guardan menos y el registro dice cuántas había; qué documentos no coinciden y por qué queda siempre. Un test existente cambió: el de un error de lectura que nombra la clave exigía un error 500 con un archivo sin huella, y ahora lo exige con un error que el sistema no reconoce.
- **Por qué es sensible:** el acta de constatación es la prueba que libra al concesionario de una sanción (contrato 9.6.7), y la del inventario inicial fija el estado de los bienes al recibirlos (contrato 5.4.2). Esta verificación es la que dice si esas pruebas se tocaron, y la lee la CNRT.
- **Qué mirar:** que esté bien decir «no íntegro» cuando el acta se borró y se volvió a subir igual, y que «sin verificar» se distinga de «alterado». Que la credencial del almacén en producción tenga permiso para listar versiones: sin él, ninguna constatación con acta da íntegra. Y que falta un tope de verificaciones por usuario en los reclamos, y uno de comunicaciones: con más de unas 165, un reclamo sin nada alterado da error al verificarse.
- **Si está mal:** no se pierde ni se cambia ningún documento. Un falso «no íntegro» pondría en duda un acta buena, y uno que falte dejaría pasar una adulterada; los historiales quedan en la auditoría y se puede volver a verificar. Se corrige en un solo archivo, sin cambiar la base.
