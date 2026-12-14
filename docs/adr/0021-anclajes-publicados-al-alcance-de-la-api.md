# 0021. Dónde se publican los anclajes de la auditoría y cómo los lee la API para la verificación para terceros

Estado: Aceptada por delegación: A con enmiendas (revisar al cierre) · Fecha: 2026-12-14 · Aceptada: 2026-12-14, por la sesión de revisión de la PR #301, por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»; revisable con un ADR nuevo) · Origen: [T1-257](../../plan/tareas/T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md), bloqueada por su criterio «Anclajes publicados» · Aplican: [T1-287](../../plan/tareas/T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md), [T1-288](../../plan/tareas/T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md), [T1-289](../../plan/tareas/T1-289-infra-bucket-de-anclas-con-compliance-y-politica-iam-propia.md), [T1-290](../../plan/tareas/T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) y T1-257 · Decide: una persona (`requiere-humano`: la verificación de la cadena se expone a la CNRT, técnico 10.2, y acredita la integridad de un registro con efecto legal, técnico 9.1.4 y 9.2.5); aceptada por delegación

## Contexto

T1-257 monta en `apps/api` la ruta que llama `verificarParaTerceros(db, request.usuario, cuerpo, { anclajes, plazo, lote })` (`plataforma/auditoria/src/terceros.ts`). Su criterio «Anclajes publicados» exige que los anclajes vengan de la composición, «los publicados con `anclarCabeza()`», nunca del pedido, y dice: «Si hoy no hay dónde leer los anclajes publicados desde `apps/api`, es una decisión de arquitectura: ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`».

Verificado contra `origin/desarrollo` (`56a085b`, 2026-12-14):

- `anclarCabeza(db, publicar, opciones)` (`plataforma/auditoria/src/verificar.ts`, línea 135) verifica la cadena y llama a `publicar({ secuencia, huella })`. Solo la llaman los tests (`ancla.test.ts`, `auditoria.test.ts`): no está compuesta en `apps/api` ni en `apps/worker`, y no hay ningún destino de `publicar` definido. Lo mismo registra el ADR 0020 en Propuesta (rama `tarea/T1-277`, «Contexto»: «no hay anclas publicadas en producción, solo en tests») y deja la periodicidad y los destinos de `publicar` para «cuando se monte `anclarCabeza()` (otra tarea, en `apps/worker`)». *Al aceptar este ADR (2026-12-14):* el ADR 0020 ya no está en Propuesta: se aceptó por delegación con la opción C (PR #299), y la periodicidad y el destino de `publicar` los fija esta decisión (T1-290).
- Ningún paquete expone una lectura de anclajes publicados: `@crm/archivos` (`plataforma/archivos/src/almacen.ts`) sube y lee objetos por clave y versión, sin listar por prefijo; no hay tabla, variable de entorno ni archivo de configuración con anclajes.
- El sentido del ancla es estar **fuera de la base**: el dueño de las tablas puede apagar triggers y rehacer la cadena con huellas coherentes (ADR 0011, «Contexto»; test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza»). Sin anclajes, `verificarParaTerceros` solo comprueba la consistencia interna de la cadena: una reescritura completa por el dueño da `integra`.

Montar la ruta con `anclajes: []` respondería a la CNRT «íntegra» sobre una cadena que no se contrastó con nada externo. Elegir dónde se publican los anclajes, quién los escribe, cómo los lee la API y qué pasa si no se pueden leer es una decisión de arquitectura (CLAUDE.md), que T1-257 no toma.

## Requisitos de la decisión

- **R1, fuera del alcance del dueño de la base**: quien puede reescribir `auditoria.registro` no puede reescribir ni borrar un anclaje publicado (técnico 9.1.4; ADR 0011).
  - *Corrección al aceptar (2026-12-14):* el bloqueo COMPLIANCE protege **versiones**, no claves. Quien tiene `PutObject` sobre el bucket puede escribir una segunda versión de `auditoria/anclas/<secuencia>.json`, y quien tiene `DeleteObject` puede dejar una marca de borrado que esconde la versión bloqueada a una lectura por clave (`GetObject` sin `VersionId`), aunque la versión siga existiendo. R1 se cumple solo si la lectura recorre las versiones (ListObjectVersions y GetObjectVersion por `VersionId`) y trata una marca de borrado, una segunda versión o una clave cuya secuencia no coincide con el contenido como manipulación (Decisión, punto 1), y si la escritura es condicional y sin borrado (punto 2).
- **R2, la API solo lee**: `apps/api` no publica anclajes ni elige cuáles valen; los recibe de la composición (T1-212, T1-257) y nunca del pedido.
- **R3, completos y al día**: la API ve todos los anclajes publicados hasta un momento acotado; uno que falta deja de delatar una reescritura posterior a él (un recorte se delata solo con un anclaje posterior al final, `recorrer`, «cadena-recortada»).
- **R4, durables**: los anclajes se conservan toda la concesión + 10 años (contrato 24.3.3).
- **R5, sin estado entre pedidos en la API** salvo una caché que se puede perder (ADR 0008).
- **R6, compatible con el ADR 0020**: qué registro se ancla no cambia dónde se publica. *Al aceptar:* el ADR 0020 se aceptó con la opción C (registro con sal de 32 bytes antes de cada ancla, que es el registro anclado); lo publicado sigue siendo `{ secuencia, huella }`.

## Opciones consideradas

| Opción | Qué hace | A favor | En contra |
| --- | --- | --- | --- |
| A. **Almacén COMPLIANCE**: `apps/worker` corre `anclarCabeza()` con un período fijo y publica cada anclaje como objeto inmutable (`auditoria/anclas/<secuencia>.json`, bloqueo COMPLIANCE, como las actas del ADR 0017); `apps/api` lista y lee el prefijo con una credencial de solo lectura y lo pasa a `verificarParaTerceros` en cada pedido (con caché corta en memoria) | Cumple R1 (el bloqueo COMPLIANCE no lo levanta ni el dueño del bucket), R2, R4 y R5; reusa el almacén que ya existe (`pnpm infra --profile archivos`) | `@crm/archivos` suma listar por prefijo y un tipo `application/json` (tarea en `plataforma/archivos`); una tarea en `apps/worker` para el período; si el almacén no responde, la ruta tiene que fallar (503) y no verificar sin anclajes |
| B. **Anclajes en la configuración**: el despliegue pasa a la API la lista de anclajes (variable de entorno o archivo montado), cargada por operaciones desde lo que se entregó a la CNRT | Sin código nuevo fuera de `apps/api`; R2 | Manual: se desactualiza entre despliegues (no cumple R3); quien despliega puede cambiar la lista (R1 depende del proceso de despliegue); es un archivo de control |
| C. **Tabla en la base** con los anclajes | Simple, transaccional | No cumple R1: el dueño de la base reescribe la cadena y los anclajes juntos; el ancla pierde su razón |
| D. **Montar la ruta sin anclajes** (`anclajes: []`) hasta que se publiquen, y sumarlos después | Desbloquea T1-257 ya | La CNRT recibe «íntegra» sin contraste externo; una reescritura completa por el dueño no se delata. Si se elige, la respuesta o el OpenAPI tendrían que decir que no se contrastó con anclajes, y eso cambia `ResultadoParaTerceros` (`plataforma/auditoria`) |

## Recomendación al proponerlo (historia)

Al proponerlo (2026-12-14, agente de T1-257) la decisión quedó pendiente y se recomendó **A**: es la única que cumple R1 a R5 sin depender de un paso manual, y el almacén con bloqueo COMPLIANCE ya es el lugar donde el sistema guarda lo que no se tiene que poder reescribir (ADR 0017). Con A:

Lo que sigue es el texto de la propuesta; la Decisión de abajo lo enmienda y, donde difieren, vale la Decisión.

1. **Publica** `apps/worker`, con `anclarCabeza()` en un trabajo pg-boss periódico (período fijo, que no depende del contenido; ADR 0020). `publicar` sube `{ secuencia, huella }` a `auditoria/anclas/<secuencia>.json` con bloqueo COMPLIANCE; la CNRT recibe además la misma huella por la vía que se acuerde (fuera de este ADR).
2. **Lee** `apps/api`: la composición arma un `leerAnclajes()` que lista el prefijo y lee cada objeto (con una caché en memoria de a lo sumo el período de publicación), y la ruta lo llama en cada pedido antes de `verificarParaTerceros`. Nunca del pedido.
3. **Si no se pueden leer**, la ruta responde 503 `application/problem+json` sin llamar a `verificarParaTerceros` (sin anclajes no se verifica para terceros). Cómo se audita ese 503 y si cuenta para el tope lo decide la persona que acepte este ADR (hoy el tope lo lleva `@crm/auditoria`).

## Decisión

**Aceptada por delegación: A con enmiendas (revisar al cierre).** La tomó la sesión de revisión de la PR #301 (2026-12-14), por delegación de Lorenzo (regla del 2026-12-01, `plan/decisiones.md`, «Aceptadas por delegación»). Los anclajes se publican en un almacén con bloqueo COMPLIANCE desde `apps/worker` y `apps/api` los lee de ahí, con nueve enmiendas a la propuesta:

1. **Lectura por versiones, todas las huellas.** `leerAnclajes()` lista el prefijo `auditoria/anclas/` con ListObjectVersions y lee cada versión con GetObjectVersion por su `VersionId`, nunca por clave sola. Pasa a `verificarParaTerceros` **todas** las huellas que encuentra (`indexarAnclajes` admite varias por secuencia y `contraAnclajes` exige que coincidan todas). Cuentan como manipulación:
   - una **marca de borrado** en el prefijo;
   - una **segunda versión** de una clave;
   - una clave cuya secuencia (`auditoria/anclas/<secuencia>.json`) **no coincide** con la `secuencia` del contenido.

   Una manipulación nunca da «íntegra»: o la ruta responde 503 sin verificar (la marca de borrado y la secuencia que no coincide, que dejan la lista sin confiabilidad) o la verificación da no íntegra (la segunda versión, con sus dos huellas pasadas a `verificarParaTerceros`, da `anclaje-distinto`). R1 se corrige: el bloqueo protege versiones, no claves (ver «Requisitos de la decisión»).
2. **Bucket dedicado con COMPLIANCE, permisos mínimos.** Los anclajes van en un bucket propio, separado del de evidencias y del de exportaciones, con bloqueo de objetos y COMPLIANCE. Solo `crm_worker` escribe, con PutObject **condicional** (`If-None-Match: *`: no reemplaza una clave que ya existe) y **sin** `s3:DeleteObject` ni `s3:DeleteObjectVersion`. La credencial de la API tiene solo `s3:ListBucketVersions` y `s3:GetObjectVersion` sobre ese bucket. En el almacén común, `validarClaveComun` reserva el prefijo `auditoria/anclas/` (como hoy `exportaciones/`): ningún módulo puede escribir ahí por el almacén de evidencias.
3. **Cuándo la ruta no verifica.** La ruta responde 503 `application/problem+json` **sin llamar al recorrido** cuando:
   - la lista de anclajes viene vacía;
   - el último anclaje tiene más de **dos períodos** de publicación, según el `LastModified` que da el servidor S3 (no una fecha del contenido, que escribe quien publica);
   - un objeto no cumple el esquema estricto (exactamente `{ secuencia, huella }`, entero ≥ 0 y SHA-256 en hex; otra propiedad, otro tipo o un JSON inválido lo rechazan);
   - hay una manipulación del punto 1 que no se resuelve pasando huellas, o el almacén no responde.

   El 503 no dice cuál de las causas fue (va al log). El worker alerta (log `error` y el aviso que tenga el despliegue) si publicar un anclaje falla.
4. **`leerAnclajes()` es uno solo, compartido.** Lo usan la API, para la verificación para terceros, y el worker, **antes** de `anclarCabeza()`: `anclarCabeza()` verifica la cadena contra los anclajes anteriores (ADR 0020, opción C, punto 1.1), y esos anclajes son los que lee `leerAnclajes()`. Si el worker no puede leerlos (o detecta una manipulación), **no ancla**: anclar una cadena sin contrastarla con lo publicado legitimaría una reescritura.
5. **El 503 por anclajes no se audita ni cuenta para el tope.** No es una consulta de la cadena (no se leyó ningún registro, técnico 10.2) y es una falla de la infraestructura, no del pedido: va al log con la causa. La lectura del almacén tiene **plazo propio** para S3 (una constante de la composición, aparte del plazo del recorrido de T1-269): si vence, 503.
6. **Proveedor perezoso en `verificarParaTerceros`.** Las opciones de `verificarParaTerceros` reciben `anclajes: () => Promise<Anclaje[]>` (además de la lista, o en su lugar; lo fija la tarea de `plataforma/auditoria`), y la función lo llama **después** de decidir el 403 (auditado) y el 422, y **antes** de registrar el intento de T1-269. Así se conserva el orden 403/422 de T1-212 y T1-256 sin leer el almacén para un pedido que se rechaza, y el 503 del punto 5 sale sin registro ni cuenta. El proveedor tiene una **caché negativa breve**: una falla de lectura se recuerda unos segundos para que una ráfaga de pedidos no golpee S3 (la caché positiva sigue acotada por el período de publicación, R5).
7. **Retención mínima fija en código.** La retención de cada anclaje es la de la concesión más 10 años (contrato 24.3.3), una constante del código de `plataforma/archivos` con su cita, **no** `ARCHIVOS_RETENCION_DIAS`: esa variable la cambia quien despliega y un valor corto dejaría vencer un anclaje antes de tiempo (R4).
8. **El bucket de anclas lo administra otra persona.** Quien administra el bucket de anclas (cuenta, IAM y política) es distinto de quien opera la base: si es la misma, puede reescribir la cadena y, con otra credencial del bucket, escribir anclajes a medida antes del primero legítimo o apuntar la API a otro bucket. Es un **límite explícito** de esta decisión (ver «Límites») y va a la sección d de `plan/handoff-cierre.md`.
9. **ADR 0020 aceptado con la opción C.** El ADR 0020 (PR #299, rama `tarea/T1-277`) se aceptó por delegación con la opción C: antes de cada ancla, `anclarCabeza()` agrega a la cadena un registro con una sal aleatoria de 32 bytes y ancla ese registro, con período fijo que no depende del contenido (su punto 4). Lo que se publica en el bucket es el `{ secuencia, huella }` de ese registro de ancla; las referencias de este ADR al ADR 0020 «en Propuesta» se leen así.

Tareas que se abren (una por módulo): [T1-287](../../plan/tareas/T1-287-archivos-almacen-de-anclas-con-versiones-escritura-condicional-y-retencion-fija.md) (`plataforma/archivos`), [T1-288](../../plan/tareas/T1-288-auditoria-leeranclajes-compartido-y-proveedor-perezoso-de-anclajes-en-verificarparaterceros.md) (`plataforma/auditoria`), [T1-289](../../plan/tareas/T1-289-infra-bucket-de-anclas-con-compliance-y-politica-iam-propia.md) (`infra/`, de una persona) y [T1-290](../../plan/tareas/T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md) (`apps/worker`). T1-257 queda `bloqueada` hasta que se integren.

## Riesgos

- **R1 mal leído (corregido):** «el bloqueo COMPLIANCE no lo levanta ni el dueño del bucket» es cierto para cada versión, pero no impide escribir una versión nueva sobre la misma clave ni dejar una marca de borrado encima. Leer por clave daría la última versión o un 404, y una reescritura de la cadena con anclajes recalculados pasaría como «íntegra». Lo cierran los puntos 1 y 2: lectura por versiones con detección de manipulación, PutObject condicional y ningún permiso de borrado.
- **Almacén caído:** la verificación para terceros responde 503 mientras no se puedan leer los anclajes (puntos 3 y 5). Es preferible a responder «íntegra» sin contraste externo.
- **Worker caído:** con el último anclaje a más de dos períodos la ruta responde 503 (punto 3); el worker alerta si publicar falla y, si no puede leer, no ancla (punto 4).
- **Primer anclaje:** antes del primero la lista está vacía y la ruta responde 503; el worker sí ancla con la lista vacía solo si la cadena no tiene todavía ningún registro de ancla (ADR 0020, opción C), para que un bucket nuevo o vacío por error no le haga anclar una cadena reescrita.

## Límites

- **Separación de administración (punto 8):** la garantía de R1 depende de que quien opera la base no administre el bucket de anclas. Si es la misma persona o la misma cuenta, puede preparar anclajes a medida para una cadena reescrita. Lo controla el despliegue, no el código; queda en la sección d de `plan/handoff-cierre.md`.
- **Anclajes de antes del bucket:** si alguna vez se publicaron anclajes en otro lugar, no se migran; la verificación usa los del bucket.
- **Lo que recibe la CNRT por otra vía** (el parte con la huella) no lo contrasta la API: es el control externo de la CNRT, fuera de este ADR.

## Consecuencias

- **T1-287 (`plataforma/archivos`, humana):** almacén de anclas en un bucket dedicado: listar el prefijo `auditoria/anclas/` con ListObjectVersions (versiones y marcas de borrado, con `LastModified` del servidor), leer con GetObjectVersion por `VersionId`, subir `application/json` con PutObject condicional (`If-None-Match: *`) y bloqueo COMPLIANCE con la retención fija del punto 7; plazo por pedido (`AbortSignal`); `validarClaveComun` reserva `auditoria/anclas/`.
- **T1-288 (`plataforma/auditoria`, humana):** `leerAnclajes()` sobre un puerto de lectura de versiones (sin importar `@crm/archivos`), con el esquema estricto y la detección de manipulación del punto 1; la comprobación de lista vacía y antigüedad del punto 3; el proveedor perezoso `anclajes` en `verificarParaTerceros` con el orden 403/422 y sin registro ni cuenta para el 503 (puntos 5 y 6), con caché negativa breve; el período de anclaje como constante compartida.
- **T1-289 (`infra/`, humana):** bucket dedicado con COMPLIANCE en MinIO de desarrollo y en producción, con las políticas del punto 2 y la administración separada del punto 8.
- **T1-290 (`apps/worker`, humana):** trabajo pg-boss con período fijo que lee con `leerAnclajes()`, no ancla si no puede leer, llama a `anclarCabeza()` (ADR 0020, opción C) y publica con PutObject condicional; alerta si publicar falla.
- **T1-257 (`apps/api`):** vuelve a `lista` cuando se integren T1-287 a T1-290 (y T1-277): compone el almacén de anclas con la credencial de solo lectura y el plazo propio de S3, pasa el proveedor perezoso a `verificarParaTerceros` y mapea el 503 de anclajes a `application/problem+json`, sin auditarlo. El resto de sus criterios no cambia.
- B, C y D quedan descartadas: B no cumple R3 y deja R1 en manos de quien despliega, C no cumple R1 y D respondería «íntegra» sin contraste externo.

## Consecuencias previstas al proponerlo (historia)

Reemplazadas por «Consecuencias» de arriba; quedan como estaban en la propuesta.

- Si se acepta A: tareas nuevas en `plataforma/archivos` (listar por prefijo, `application/json` en el almacén COMPLIANCE, credencial de solo lectura para la API), `apps/worker` (trabajo periódico de `anclarCabeza()`) y `infra/` (bucket o prefijo y permisos; archivo de control, lo aprueba una persona). T1-257 pasa a depender de ellas y vuelve a `lista` con el criterio «Anclajes publicados» leído de `leerAnclajes()`.
- Si se acepta B: T1-257 lee la lista de la configuración de `apps/api` (`configuracion.ts`) y la tarea de `infra/` define cómo se carga.
- Si se acepta D: hace falta primero una tarea en `plataforma/auditoria` que diga en el resultado que no hubo contraste con anclajes, y la revisión de lo que la CNRT puede afirmar con eso.
- C queda descartada por R1.
- Lo demás de T1-257 (pool propio con `statement_timeout`, plazo del recorrido, 401/403/422/429/503) no depende de esta decisión y no cambia.
