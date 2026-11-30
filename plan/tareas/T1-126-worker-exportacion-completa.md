---
id: T1-126
titulo: Worker: trabajo de exportación completa con el rol de exportación, empaquetado en streaming y auditado
etapa: 1
modulo: apps/worker
estado: bloqueada
depende: [T1-124, T1-125, T1-127]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tercera consecuencia del ADR 0015: el worker atiende el pedido de exportación que encola la API (T1-61).

## Criterio de aceptación

- Dos conexiones: **lee** con un pool propio de `DATABASE_URL_EXPORTACION` (`crm_exportacion`, solo `SELECT`) y **escribe** el resultado, la auditoría y el evento con el pool de la aplicación del worker (`DATABASE_URL`, `crm_app`), en una transacción, por la capa de aplicación del paquete que elija el ADR 0016. Al rol de exportación no se le agrega ningún privilegio de escritura.
- El payload se valida con el esquema del contrato del ADR 0016 y lleva solo `{ pedidoId }`. Quién lo pidió y quién lo aprobó (usuario y empresa) y los demás datos se leen del pedido guardado, no del payload.
- Cuatro ojos: el trabajo corre solo si el pedido está **aprobado** por una persona distinta de quien lo pidió (regla de T1-61, `plan/decisiones.md`). Un pedido pendiente, rechazado o aprobado por quien lo pidió falla sin exportar nada y queda registrado con su motivo.
- La tarea pg-boss del contrato del ADR 0016 (provisoriamente `exportacion.completa`) hace, en este orden:
  - audita con `crm_app` el inicio del pedido, incluido que pide los reservados, **antes** de abrir la foto (así el archivo ya lo contiene);
  - abre **una sola** transacción `REPEATABLE READ` de solo lectura con `crm_exportacion` y, dentro de ella, exporta todos los esquemas con `exportarEsquemaCompleto` e `incluirReservados: true` y verifica la cadena con `verificarCadena` sobre esa misma transacción (T1-127). Así la cadena verificada es la que va en el archivo;
  - empaqueta en streaming, con un manifiesto único de huellas que incluye la **huella y la secuencia de la cabeza verificada** (y el `snapshot` o el LSN de la foto), para que quien recibe compare la cabeza del manifiesto con el último registro de `auditoria.registro` del archivo;
  - sube el archivo con T1-125, con una clave por intento (o reanudando el multipart), para que un reintento no choque con la escritura única de la clave (412).
- Credenciales fuera siempre: `eventos.suscripciones.secreto` (secreto HMAC de los webhooks) se pasa en la opción `credenciales` de T1-127 y no sale en el archivo aunque se pidan los reservados; el manifiesto la lista en `excluidos.credenciales`.
- Al terminar escribe el resultado (clave, versión, manifiesto) y lo audita. Si la cadena no verifica, el trabajo falla con un motivo, lo deja registrado en el pedido y no sube nada.
- Tests:
  - una exportación chica de punta a punta que incluye una tabla con datos reservados;
  - una suscripción con su secreto: el valor no aparece en ningún archivo del paquete (búsqueda del texto en todo el contenido) y la columna figura en `excluidos.credenciales`;
  - un test guardián sobre el catálogo de la base migrada: toda columna cuyo nombre contenga `secreto`, `token`, `contrasena`, `password` o `clave_privada` está en `credenciales` o en una lista explícita de permitidas con su motivo (una columna nueva así hace fallar el test);
  - la cabeza del manifiesto coincide con el último registro de `auditoria.registro` exportado, aun con escrituras auditadas de otra conexión mientras corre la exportación;
  - la cadena rota que hace fallar el trabajo, un pedido sin aprobar o aprobado por quien lo pidió que no exporta, un reintento después de un corte, un payload inválido que se rechaza, y que con `crm_exportacion` un `insert` falla.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (Propuesta); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0008](../../docs/adr/0008-escalado.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque maneja todos los datos reservados de la concesión.
- Revisión de la PR #143: antes de tomarla falta definir dónde vive la tabla del pedido de exportación (pedido, estado, clave, versión, manifiesto, motivo de falla) y el contrato del trabajo (nombre y payload en un `contratos`). `apps/` no tiene migraciones, así que va en un paquete de `plataforma/*` o `modulos/*`, en otra tarea de la que dependan esta y T1-61; la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` en vez de `lista`, porque cuando se integren T1-124 y T1-125 quedaría tomable sin la tabla del pedido ni el contrato del trabajo. Motivo del bloqueo: falta decidir (una persona, no este plan) en qué paquete de `plataforma/*` o `modulos/*` vive la tabla del pedido de exportación (pedido, dueño y empresa, estado, clave, versión, manifiesto, motivo de falla, con sus grants a `crm_app`) y su contrato `{ pedidoId }`, y falta la tarea que lo hace. Cuando el orquestador la abra, se suma a `depende` de esta tarea y de T1-61 y las dos vuelven a `lista`.
- Revisión de la PR #143 (tercera vuelta): la ubicación del pedido y del contrato queda propuesta en el [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (recomienda un módulo nuevo `modulos/exportacion`). Los dos pendientes de la vuelta anterior pasan a criterio: la foto compartida y la exclusión de credenciales los da T1-127 (`plataforma/db`), que se suma a `depende`; la huella de la cabeza verificada va en el manifiesto; y el trabajo exige el pedido aprobado por otra persona (cuatro ojos, pendiente de revisar en `plan/decisiones.md`).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0016; el orquestador abre la tarea del pedido y del contrato que salga de él y la suma a `depende`. Depende entonces de T1-124, T1-125, T1-127 y esa tarea; vuelve a `lista` cuando la tarea exista. Una exportación larga en `REPEATABLE READ` retiene el vacuum mientras dura: es aceptable para una corrida al final de la concesión, y conviene correrla fuera de horario.
