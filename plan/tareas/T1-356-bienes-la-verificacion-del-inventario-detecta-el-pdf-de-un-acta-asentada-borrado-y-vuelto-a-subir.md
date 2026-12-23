---
id: T1-356
titulo: Bienes: la verificación del inventario detecta el PDF de un acta o una comunicación ya asentada que se borró y se volvió a subir
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-299, T1-354]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #386 (T1-354, 2026-12-18), hallazgo alto. La conciliación de PDF del acta (`modulos/bienes/src/aplicacion/conciliacionDePdfsDelActa.ts`) solo mira las intenciones que no terminaron: una intención ya `asentada` no la vuelve a mirar ninguna corrida. Si después alguien borra el PDF del acta del inventario inicial (o la constancia de una comunicación de su huella) y lo vuelve a subir con los mismos bytes, la verificación del inventario (`pruebaDelInventario` y `leerArchivos`, `modulos/bienes/src/aplicacion/actaDelInventario.ts:626` y `:725`) lee el objeto vigente con `almacen.leer`, que verifica el SHA-256, y lo da por bueno: compara la huella, no la versión. La marca de borrado queda escondida debajo de la versión nueva.

El acta del inventario inicial y la comunicación de su huella tienen efecto legal: el inventario firmado acompaña el Acta de TdP (contrato 5.4.2) y la huella se comunica por medio fehaciente (contrato 34.3; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md)). Una re-subida que no se detecta es una manipulación del acta sin rastro en la verificación: es el riesgo legal real de la re-subida.

## Criterio de aceptación

- **La verificación compara la versión, no solo la huella.** Para el PDF del acta (`archivo_version`) y para cada constancia de comunicación (`constancia_version`), la verificación del inventario compara la versión vigente de la clave con la registrada en la fila (contrato 5.4.2 y 34.3; ADR 0017). Otra versión vigente, aunque la huella coincida, da la comprobación como no coincidente, con el motivo en la respuesta.
- **Mira el historial de la clave.** Con `versionesDe` (`@crm/archivos`), una marca de borrado u otras versiones además de la registrada son una manipulación: la comprobación no coincide y queda una alerta (log `error`, sin datos personales) y la auditoría de la verificación con el historial (versiones, marcas y fechas; sin el contenido).
- **Más de 100 versiones** (el tope vigente de `versionesDe`, T1-315/T1-316): la comprobación no coincide y alerta; no se pagina ni se reintenta. Mientras [T1-357](T1-357-archivos-pasar-el-tope-de-versiones-de-versionesde-lanza-un-error-con-codigo-propio.md) no esté integrada, se reconoce como lo hace hoy la conciliación (T1-354); si ya está, por su código.
- **Un acta sana sigue verificando bien:** una sola versión, sin marcas, la registrada; un almacén caído sigue dando lo que da hoy (no se confunde con una manipulación).
- **Tests `REQ-BIE-006`** que fallan sin el arreglo, contra el MinIO de los tests: acta asentada con su PDF borrado y vuelto a subir con los mismos bytes (la verificación no coincide); lo mismo con la constancia de una comunicación; un acta sana coincide; la alerta y la auditoría del historial.
- Si hace falta esquema, migración nueva (no se editan las existentes). `modulos/bienes/SPEC.md` al día. Ningún test existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #386 (T1-354), 2026-12-18, hallazgo alto; Notas de T1-354 en `origin/tarea/T1-354` («Para otra tarea», punto b).
- Contrato 5.4.2 y 34.3; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); REQ-BIE-006.
- Código en `origin/desarrollo` (`3b84186`): `modulos/bienes/src/aplicacion/actaDelInventario.ts` (`pruebaDelInventario`, `leerArchivos`) y `conciliacionDePdfsDelActa.ts`; `plataforma/archivos/src/almacen.ts` (`versionesDe`, `:348`).

## Notas

- Creada el 2026-12-18 por [T1-355](T1-355-plan-seguimientos-de-las-pr-375-a-389.md). Humana por el efecto legal (ADR 0017), como T1-299 y T1-354.
- **Bloqueada hasta integrar T1-354 (PR #386).** Se desbloquea al integrar la #386: el plan siguiente suma T1-354 a `depende` y la pasa a `lista` (recordatorio en `plan/handoff-cierre.md`, sección e). Está `bloqueada` y no solo con esta nota para que `pnpm tareas` y el orquestador no la ofrezcan antes: T1-299 ya está hecha. Esa PR trae la lectura del historial en la conciliación y el reconocimiento del tope de versiones: conviene reusar ese criterio y no duplicarlo. No está en `depende` porque el archivo de T1-354 todavía no existe en `desarrollo` (lo crea su propia PR) y `herramientas/tareas.mjs` rechaza una dependencia inexistente; por eso depende de T1-299, la tarea de la conciliación ya integrada. Cuando la #386 se integre, sumar T1-354 a `depende`.
- **Hecha el 2026-12-22.** Plan: tests rojos contra MinIO en `src/http/historialDeLosPdfDelActa.test.ts` → `src/aplicacion/historialDeLosPdfDelActa.ts` → verificación, log y auditoría → SPEC.md. Sin migración ni ADR.
  - **Precisión sobre el objetivo:** `almacen.leer` lee la versión registrada (con su `VersionId`), no la vigente. Por eso la re-subida no se veía ni con otros bytes: la versión retenida sigue sana debajo. Lo que la delata es el historial de la clave.
  - `contraElHistorial` (reusa `otrasEntradas` de la conciliación, que ahora se exporta) exige una sola entrada en la clave, la versión registrada. Motivos: `borrada-con-retencion`, `re-subida-despues-de-un-borrado`, `otras-versiones-en-la-clave`, `no-esta-la-version-registrada` y `demasiadas-versiones` (por `esErrorDeVersionesExcedidas`). El resultado va en la comprobación contra `almacen` que ya existía: la respuesta no cambia de forma.
  - Alerta: `request.log.error` apenas se ve cada PDF. Auditoría: `historiales` en el registro `verificar`, solo si hay alguna manipulación, con hasta 600 entradas en total (`TOPE_DE_ENTRADAS_AUDITADAS`): sin ese tope, 31 claves reescritas pasan los 128 KiB de `LIMITES_DE_AUDITORIA` y la verificación fallaría en vez de informar.
  - Un almacén caído al listar sigue siendo un error (500; la falta de permiso ya no, ver la corrección de abajo), y uno sin `versionesDe` da 503 `almacen-sin-historial`: no se verifica a medias. Los dobles de almacén de tres tests existentes suman `versionesDe` (pasa al MinIO real); ningún assert ni título cambió.
  - Tests nuevos `REQ-BIE-006`: 7 contra MinIO (6 fallaban sin el arreglo) y 2 del tope de la auditoría. `pnpm verificar` en verde ( Test Files 487 passed (487); Tests 5450 passed (5450)).
  - Revisión: hecha por el mismo agente con los criterios de los roles de código y de seguridad; en esta corrida no había subagentes, así que **no hubo revisión independiente**.
  - **Para quien despliega:** la credencial S3 de la **API** ahora necesita `s3:ListBucketVersions` y `s3:GetObjectRetention` sobre el bucket de evidencias (antes solo la del worker). Sin `s3:ListBucketVersions`, la verificación responde «no se pudo verificar» y alerta (ver la corrección de abajo). Está en `plan/handoff-cierre.md`, fila «Política IAM».
  - Para otra tarea (no se abrió acá): (a) la verificación del acta de constatación de un reclamo (`constatacionDelReclamo.ts`, `contraElAlmacen`; contrato 9.6.7) tiene el mismo hueco y puede usar `contraElHistorial`; (b) `plataforma/archivos/SPEC.md` dice que la credencial que llama a `versionesDe` es la del worker: sumar la de la API. La regex de la conciliación sigue como estaba (T1-365).
- **Corregida el 2026-12-22 tras una revisión independiente de la PR #406.** Los tests nuevos fallaban sin el arreglo; ningún test existente cambió.
  - Medio: si se veía una manipulación y después fallaba la lectura de otro PDF, quedaba solo en el log. Ahora se audita igual, en su propia transacción, como `verificar-incompleta`, y sale el error original. También si falla el registro `verificar`. Una verificación que termina la audita una sola vez, en `verificar`.
  - Medio: sin `s3:ListBucketVersions` la verificación daba 500. Ahora responde 200 con `integro: false` y la comprobación con `sinVerificar: true` («no se pudo verificar»), con alerta y auditoría. Solo cuenta como falta de permiso un 403 `AccessDenied`, el criterio de `versionesDe` para la retención; una firma o una credencial inválidas, o un almacén caído, siguen siendo un error.
  - Contrato HTTP: `sinVerificar` es un campo opcional nuevo de cada comprobación. Ninguna pantalla de `modulos/bienes/src/web` muestra esta verificación.
  - Bajo: con el tope de 600 entradas se perdía la primera marca de borrado. Ahora queda siempre, en el último lugar.
  - Límite: la verificación corta en el primer PDF que no se puede leer. Los que siguen no se miran en esa corrida, así que una manipulación en ellos no se ve hasta que la lectura funcione.
- **Segunda corrección, 2026-12-22, por un hallazgo de seguridad medio de otra revisión de la PR #406.** Ningún assert existente cambió.
  - Si la verificación fallaba después, solo se auditaba la manipulación del historial. Se perdía el contenido alterado: huella que no coincide, otro archivo, o clave inválida o de otro almacén por una fila reescrita. Ahora se anota y se alerta apenas se ve, antes de pedir el historial, y va en `alterados` de `verificar-incompleta` aunque no haya historiales.
  - Una verificación que termina no lo repite: ya está en las comprobaciones del registro `verificar`. Lo nuevo ahí es la alerta en el log, que antes salía solo por el historial.
  - Límite: `almacen.leer` da el mismo 404 si falta la versión y si falta el bucket. Por eso «no encontrado» se anota recién cuando el historial de ese PDF respondió. Si el historial también falla, no se audita: puede ser el almacén.
  - Tests nuevos `REQ-BIE-006`: 5 contra MinIO, con los errores del almacén simulados, y 1 de los motivos. Los dos casos del hallazgo fallaban sin el arreglo.
- **Versión en blanco (2026-12-22, revisión de seguridad de 87a2422):** una fila reescrita con la versión en blanco daba 400 `version-invalida` y frenaba la verificación sin alerta ni auditoría. Ahora es una alteración más. Los dos hallazgos bajos de esa revisión (dos documentos con la misma clave y versión; una clave tan larga que la auditoría la rechaza) ya existían y quedan en T1-372, que entra con la PR #409.
- **Tercera corrección, 2026-12-22, por otra revisión independiente de la PR #406.**
  - Medio, seguridad: el `detalle` de la respuesta nombraba la clave del almacén y los `VersionId`, y lo lee cualquier rol con lectura, la CNRT incluida. Ahora nombra el documento (`aii_…` o `chi_…`) y el motivo, en todos los casos, también cuando el PDF está sano. La clave y las versiones quedan en el log y en la auditoría: el registro `verificar` suma `archivos` (documento, clave, versión y motivos de cada PDF). El `archivo-sin-huella` (500) también sale sin la clave.
  - La verificación del acta de constatación de un reclamo mostraba lo mismo y se arregló con el mismo cambio (`archivos` en `verificar-constatacion`).
  - Bajo: si solo se vio un historial sin permiso y después falla la verificación, ahora también queda `verificar-incompleta`, con `sinVerificar`.
  - **Asserts existentes que cambiaron**, porque pedían la clave o la versión en la respuesta. En `historialDeLosPdfDelActa.test.ts`: la constancia re-subida, el PDF del acta re-subido, la marca de borrado y la otra versión encima, y el tope de 100 versiones piden ahora el documento y el motivo en la respuesta, y la clave y las versiones en la auditoría; el de la huella sin permiso busca la comprobación por el documento. En `verificacionDelInventario.test.ts` (clave inválida o de otro almacén): el texto exacto en la respuesta y la clave en la auditoría. En `evidencias.test.ts` (`contraElAlmacen`): el texto exacto en vez de «contiene la clave». Además, la función `verificar` de los tests del historial comprueba en cada respuesta que no haya ninguna clave, versión ni bucket.
  - Sin cambio: leer el inventario o el reclamo sigue devolviendo la clave y la versión de cada archivo en `archivo` y `constanciaDeEnvio`, como antes de esta tarea. Sacarlas cambia el contrato de otras rutas: va en otra tarea, si se decide.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la verificación mira si el PDF del acta, o la constancia de una comunicación, se borró y se volvió a subir, o si ya no es el archivo registrado. Si pasó, no da íntegro, alerta y lo deja en la auditoría, aunque la verificación no termine. Si el almacén no deja mirar, dice «no se pudo verificar». La respuesta dice qué documento y qué pasó; la clave y las versiones del almacén quedan solo en la auditoría y en el log. Lo mismo vale para la verificación del acta de constatación de un reclamo. Cambiaron asserts que ya existían en `evidencias.test.ts` y `verificacionDelInventario.test.ts`: antes pedían la clave en la respuesta; ahora piden el texto exacto sin la clave, y la clave en la auditoría.
- **Por qué es sensible:** el acta acompaña la toma de posesión y su huella se comunica por medio fehaciente (contrato 5.4.2 y 34.3; ADR 0017). Un PDF cambiado sin rastro debilita esa prueba.
- **Qué mirar:** si está bien que «no se pudo verificar» cuente como no íntegro. Y si alguien va a recibir esas alertas. Se ve en la respuesta de la verificación del inventario; todavía no hay pantalla.
- **Si está mal:** se cambia cómo se informa en `historialDeLosPdfDelActa.ts`, `evidencias.ts`, `actaDelInventario.ts`, `inventarioInicial.ts` y `constatacionDelReclamo.ts`. Los PDF no se tocan y lo ya auditado queda.
