---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-56, T1-60, T1-86, T1-103, T1-126, T1-149, T1-164, T1-227]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Exponer la entrega de datos del final de la concesión: todos los esquemas exportados con `@crm/db` (T1-56) más la cadena de auditoría y su verificación.

## Criterio de aceptación

- Por el ADR 0016 (aceptado, opción A) el pedido, sus reglas y sus rutas viven en `modulos/exportacion` (T1-147 a T1-149) y la exportación la hace el worker (T1-126). Esta tarea **solo monta** el plugin del módulo y le pasa sus dependencias; no repite ninguna regla del pedido (rol, cuatro ojos, dueño, estados, evento) ni escribe la tabla del pedido. Un test revisa que `apps/api` no importe nada de `@crm/exportacion` fuera de su entrada `http` y que no haya rutas `/exportacion/*` definidas en `apps/api`.
- Montaje: una entrada en `apps/api/src/registro.ts` con `crearPluginDeExportacion` bajo su prefijo y, en `apps/api/src/composicion.ts`, sus puertos: la base tipada del módulo sobre el pool de la API, el reloj y el almacén de exportaciones de T1-125 como `AlmacenDeExportaciones` (T1-149), con su configuración en `configuracionDeLosModulos.ts`, obligatoria en producción (la API no arranca sin el almacén de exportaciones). El almacén común nunca firma una clave `exportaciones/*`.
- Con el verificador real de la API (T1-103, `empresaConcesionaria`), tests de integración de las rutas montadas: un administrador pide; otro de la misma empresa lee el pedido completo y lo aprueba; quien pidió recibe 403 al aprobar o rechazar el propio (también con otro token); un operador, un subcontratista, la CNRT y otra empresa reciben 403 o 404 en cada ruta.
- Un test de punta a punta (la API en el proceso del test y el worker levantado como proceso aparte, sin importar `apps/worker`, contra la misma base y el MinIO de prueba): pedido, aprobación por otra persona, evento por outbox, trabajo, estado listo, descarga por la URL firmada solo para quien pidió, el manifiesto con la huella de la cabeza verificada y sin `eventos.suscripciones.secreto`, y la cadena alterada que deja el pedido fallido. Cierra REQ-PLA-011.
- Pasa REQ-PLA-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-56), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (aceptado, opción A)
- Técnico 9.2.6
- `plataforma/auditoria/src/verificar.ts`

## Notas

- Desbloqueada el 2026-12-09: T1-227 integrada (PR #249); tests pasados a crm_app. `exportacion.test.ts` y `exportacionDePuntaAPunta.test.ts` montan la API con `base.dbApp` y `base.poolApp`; sin la migración `0002-app-publica-en-outbox.sql` la aprobación falla (comprobado). El administrador (`base.pool`) queda para inspeccionar y preparar datos (la suscripción con secreto, la cadena alterada); el worker sigue con la URL dueña porque pg-boss crea su esquema y el despachador todavía no tiene permisos como crm_app (Notas de T1-227). No apareció ningún 42501 en otros esquemas.

- Bloqueada por delegación de Lorenzo (revisión de la PR #236, 2026-12-09): se confirmó como crítico que `crm_app` no tiene USAGE ni privilegios en el esquema `eventos` (`0001-eventos.sql` no otorga nada), así que en producción falla toda escritura que publica al outbox. Depende de T1-227. Cuando T1-227 esté integrada, `exportacion.test.ts` y `exportacionDePuntaAPunta.test.ts` pasan a usar la credencial de la aplicación (`dbApp`, `poolApp`, `urlApp`) y la tarea vuelve a `hecha`.

- Hecha (2026-12-03, agente autónomo). Plan: 1) tests de los criterios; 2) configuración del almacén de exportaciones; 3) adaptador del puerto y montaje; 4) prueba de punta a punta; 5) verificación y revisión. Qué se hizo:
  - `apps/api/src/configuracionDeLosModulos.ts`: suma `exportaciones` (`configuracionDeExportacionesDesdeEntorno` de `@crm/archivos`: `ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS`, `ARCHIVOS_S3_KMS_KEY_ID`) sobre el mismo bucket; en producción sin `ARCHIVOS_S3_BUCKET` o con un vencimiento inválido la API no arranca.
  - `apps/api/src/composicion.ts`: `adaptarAlmacenDeExportaciones` da al módulo su `AlmacenDeExportaciones` (T1-149) con el almacén de T1-125 y `existe` de T1-164; los puertos suman `almacenDeExportaciones` y `reloj`.
  - `apps/api/src/registro.ts`: la entrada `exportacion` con prefijo `/exportacion` y `crearPluginDeExportacion({ db, reloj, almacen })`. `@crm/exportacion` en `apps/api/package.json` (solo se importa su entrada `http`).
  - Tests: `exportacion.test.ts` (rutas montadas con el verificador real y `empresaConcesionaria`: pedir, leer y aprobar o rechazar por otro; 403 a quien pidió, también con otro token; operador, subcontratista, CNRT y otra empresa, con y sin `administracion`, reciben 403 o 404 en las seis rutas sin cambiar nada; ningún import de `@crm/exportacion` fuera de `/http`, ninguna ruta `/exportacion/*` en la API y las montadas son exactamente las del plugin; el almacén común no firma `exportaciones/*` y el adaptador solo firma esas), `exportacionDePuntaAPunta.test.ts` (API en el proceso, worker con `node --import tsx apps/worker/src/principal.ts`, misma base y MinIO de prueba: pedido, aprobación, outbox, trabajo, `listo`, descarga solo para quien pidió con la huella del paquete, manifiesto con la cabeza de la cadena y sin `suscripciones.secreto`; con la cadena alterada el pedido queda `fallido` y la descarga da 409), `configuracionDeLosModulos.test.ts` y `composicion.test.ts` (el séptimo módulo).
  - REQ-PLA-011 pasa a `Estado: hecho`. `docs/arquitectura.md`: ejemplo del puerto de un módulo implementado con un adaptador en la composición y de la prueba de punta a punta API + worker.
- Pendiente fuera de esta tarea (para el orquestador): `plataforma/eventos` no otorga nada a `crm_app` (ni USAGE en el esquema): aprobar un pedido como `crm_app` falla con «permission denied for schema eventos» al publicar en el outbox, igual que cualquier módulo que publique desde la API. Por eso estos tests usan la credencial dueña de la base de prueba, como los demás tests de rutas (ver T1-02, T1-33, T1-42 y T0-41). Hace falta una tarea en `plataforma/eventos` con los grants de `crm_app` (INSERT en `eventos.outbox` como mínimo). El worker de la prueba de punta a punta corre con la credencial dueña por lo mismo y porque pg-boss crea su esquema al arrancar (T0-41).

- Revisión de la PR #236 (2026-12-09): se confirmó que `plataforma/eventos/db/migraciones/0001-eventos.sql` no otorga nada a `crm_app` (ni USAGE en `eventos` ni INSERT en `eventos.outbox`), así que en producción aprobar un pedido como `crm_app` falla con «permission denied for schema eventos» y el trabajo nunca se encola. No se corrige acá: es otro módulo (`plataforma/eventos`) y un test como `crm_app` quedaría en rojo sin esa migración. Queda para el orquestador: abrir la tarea de grants en `plataforma/eventos` (migración 0002 con `plataforma.otorgar_a_app`: USAGE, INSERT/SELECT en `outbox`, y lo que use el despachador en `recepciones` y `entregas`, sin exponer `suscripciones.secreto`, con un test que publique con `base.dbApp`), sumarla a `depende` de esta tarea y decidir si REQ-PLA-011 vuelve a `en-curso` hasta que exista; cuando esté, `exportacion.test.ts` y `exportacionDePuntaAPunta.test.ts` deben montar la API con `base.dbApp`/`base.poolApp`.

- Revisión de la PR #236, segunda vuelta (2026-12-09): dos refutadores confirmaron los cinco hallazgos graves y no se corrige ninguno en esta tarea. (1) Falta que `plataforma/eventos` le otorgue grants a `crm_app`: es otro módulo y un test como `crm_app` quedaría en rojo. (2) y (3) El estado `hecha`, `depende` y REQ-PLA-011 en `hecho` dependen de una tarea de grants que todavía no existe; la abre el orquestador y decide el estado. (4) y (5) Pasar `exportacion.test.ts` y `exportacionDePuntaAPunta.test.ts` a `base.dbApp`/`base.poolApp`/`base.urlApp` solo es posible después de esa migración. El detalle queda en la viñeta anterior.

- T1-146 (2026-11-30): ADR 0016 aceptado (opción A). Se suma T1-149 a `depende` y vuelve a `lista`. Los criterios de pedido, cuatro ojos, consulta y descarga pasaron a T1-148 y T1-149 (`modulos/exportacion`); acá queda montar el plugin, pasarle el almacén de exportaciones y la prueba de punta a punta.

- Revisión de la PR #143: los criterios se reescribieron para la opción A (exportar y verificar es de T1-126). Falta la tarea de la tabla del pedido y del contrato del trabajo (ver Notas de T1-126); la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` hasta que exista la tarea de la tabla del pedido y del contrato del trabajo, y se sume a `depende` (motivo en las Notas de T1-126). La ruta de estado suma su criterio de autorización (rol y dueño del pedido).
- Revisión de la PR #143 (tercera vuelta): suma el control de cuatro ojos (pedido aprobado por otra persona con rol `administracion` antes de correr; nadie aprueba el propio). El pliego no lo pide (técnico 9.2.6 y REQ-PLA-011 no dicen quién pide ni quién aprueba la entrega), así que es la opción conservadora y reversible por `plan/decisiones.md`, anotada como pendiente de revisar. La ubicación del pedido y del contrato queda propuesta en el ADR 0016 (recomienda `modulos/exportacion`; si se acepta, las rutas viven en el módulo y esta tarea las monta y prueba de punta a punta).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0016 y el orquestador abre la tarea del pedido y del contrato que salga de él y la suma a `depende`. Las dependencias quedan entonces: T1-56 (exportación de un esquema, hecha), T1-60 (composición de la API, hecha), T1-86 (rol `administracion`, hecha), T1-103 (empresa concesionaria en el verificador, pendiente), T1-126 (el trabajo del worker, que a su vez espera T1-124, T1-125 y T1-127) y la tarea del ADR 0016. Con esa tarea en `depende`, vuelve a `lista`.
- T1-123 (2026-11-30): ADR 0015 aceptado (opción A). La exportación la corre `apps/worker` con el rol `crm_exportacion` (T1-124, T1-126) y el archivo va al almacén de exportaciones cifrado y sin bloqueo (T1-125). Acá queda la ruta de pedido con el rol `administracion`, el estado del pedido, la descarga por `urlFirmada` solo para quien la pidió y la auditoría de cada descarga.

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: depende del rol de administración de T1-86 (`plataforma/identidad`, que aprueba una persona). Pasa a `requiere_humano: true` porque las tareas `requiere_humano` son hojas (T0-30, regla 9: ninguna tarea automática depende de ellas) y porque entrega los datos personales reservados de toda la concesión. T1-84, que depende de ella, ya es `requiere_humano`.
- Ajustada por T1-158 (2026-12-01, revisión de la PR #175): el puerto `AlmacenDeExportaciones` del módulo suma `existe(clave, version)` (T1-149); el almacén de T1-125 lo ofrece con T1-164, que se suma a `depende`.
