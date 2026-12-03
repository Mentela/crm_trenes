---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-56, T1-60, T1-86, T1-103, T1-126, T1-149, T1-164]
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

- T1-146 (2026-11-30): ADR 0016 aceptado (opción A). Se suma T1-149 a `depende` y vuelve a `lista`. Los criterios de pedido, cuatro ojos, consulta y descarga pasaron a T1-148 y T1-149 (`modulos/exportacion`); acá queda montar el plugin, pasarle el almacén de exportaciones y la prueba de punta a punta.

- Revisión de la PR #143: los criterios se reescribieron para la opción A (exportar y verificar es de T1-126). Falta la tarea de la tabla del pedido y del contrato del trabajo (ver Notas de T1-126); la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` hasta que exista la tarea de la tabla del pedido y del contrato del trabajo, y se sume a `depende` (motivo en las Notas de T1-126). La ruta de estado suma su criterio de autorización (rol y dueño del pedido).
- Revisión de la PR #143 (tercera vuelta): suma el control de cuatro ojos (pedido aprobado por otra persona con rol `administracion` antes de correr; nadie aprueba el propio). El pliego no lo pide (técnico 9.2.6 y REQ-PLA-011 no dicen quién pide ni quién aprueba la entrega), así que es la opción conservadora y reversible por `plan/decisiones.md`, anotada como pendiente de revisar. La ubicación del pedido y del contrato queda propuesta en el ADR 0016 (recomienda `modulos/exportacion`; si se acepta, las rutas viven en el módulo y esta tarea las monta y prueba de punta a punta).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0016 y el orquestador abre la tarea del pedido y del contrato que salga de él y la suma a `depende`. Las dependencias quedan entonces: T1-56 (exportación de un esquema, hecha), T1-60 (composición de la API, hecha), T1-86 (rol `administracion`, hecha), T1-103 (empresa concesionaria en el verificador, pendiente), T1-126 (el trabajo del worker, que a su vez espera T1-124, T1-125 y T1-127) y la tarea del ADR 0016. Con esa tarea en `depende`, vuelve a `lista`.
- T1-123 (2026-11-30): ADR 0015 aceptado (opción A). La exportación la corre `apps/worker` con el rol `crm_exportacion` (T1-124, T1-126) y el archivo va al almacén de exportaciones cifrado y sin bloqueo (T1-125). Acá queda la ruta de pedido con el rol `administracion`, el estado del pedido, la descarga por `urlFirmada` solo para quien la pidió y la auditoría de cada descarga.

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: depende del rol de administración de T1-86 (`plataforma/identidad`, que aprueba una persona). Pasa a `requiere_humano: true` porque las tareas `requiere_humano` son hojas (T0-30, regla 9: ninguna tarea automática depende de ellas) y porque entrega los datos personales reservados de toda la concesión. T1-84, que depende de ella, ya es `requiere_humano`.
- Ajustada por T1-158 (2026-12-01, revisión de la PR #175): el puerto `AlmacenDeExportaciones` del módulo suma `existe(clave, version)` (T1-149); el almacén de T1-125 lo ofrece con T1-164, que se suma a `depende`.
