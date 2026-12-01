---
id: T1-126
titulo: Worker: trabajo de exportación completa con el rol de exportación, empaquetado en streaming y auditado
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-124, T1-125, T1-127, T1-149]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tercera consecuencia del ADR 0015: el worker atiende el pedido de exportación aprobado. Por el ADR 0016 (aceptado, opción A) el pedido vive en `modulos/exportacion` (T1-147 a T1-149) y su aprobación publica `exportacion.pedido-aprobado` por outbox; el worker lo recibe, encola el trabajo y lo corre.

## Criterio de aceptación

- Suscriptor y trabajo: `apps/worker` registra un suscriptor de `exportacion.pedido-aprobado` (contrato de `@crm/exportacion/contratos`, T1-147) que valida el payload con el esquema del contrato y encola el trabajo pg-boss `exportacion.completa` con payload `{ pedidoId }`, `singletonKey` igual al `pedidoId` y un vencimiento mayor a los 900 s por omisión de pg-boss: `expireInSeconds: 21600` (6 h; o el campo equivalente de la versión de pg-boss del repo), con el valor en una constante con su motivo. El suscriptor es idempotente por `evento.id` (ADR 0003): el mismo evento entregado dos veces encola un solo trabajo (test). La tarea se registra con `apps/worker/src/registro.ts`, junto con lo que exporta `@crm/exportacion/worker`.
- Vencimiento: un test comprueba que el trabajo encolado lleva el vencimiento de la constante (no el de omisión) y que, si vence, el pedido queda `fallido` con motivo «venció el trabajo» por la capa de aplicación del módulo y la carpeta temporal se borra.
- Dos conexiones: **lee** con un pool propio de `DATABASE_URL_EXPORTACION` (`crm_exportacion`, solo `SELECT`) y **escribe** el resultado, la auditoría y el evento con el pool de la aplicación del worker (`DATABASE_URL`, `crm_app`), en una transacción, por la capa de aplicación de `modulos/exportacion` (T1-149: `marcarEnCurso`, `marcarListo`, `marcarFallido`); nunca escribe la tabla del pedido directo. Al rol de exportación no se le agrega ningún privilegio de escritura.
- `DATABASE_URL_EXPORTACION` es obligatoria en producción: con la tarea `exportacion.completa` registrada, el worker no arranca sin ella (test, como las demás variables obligatorias de `apps/worker`); fuera de producción, sin ella, la tarea no se registra y lo avisa en el log. Crearla en `infra/`, `docker-compose.yml` y CI es de una persona (pendiente en `plan/decisiones.md`).
- El payload se valida con el esquema del contrato de `@crm/exportacion/contratos` y lleva solo `{ pedidoId }`. Quién lo pidió y quién lo aprobó (usuario y empresa) y los demás datos se leen del pedido guardado, no del payload.
- Cuatro ojos: el trabajo corre solo si el pedido está **aprobado** por una persona distinta de quien lo pidió (lo carga `cargarPedidoParaExportar` de T1-149; regla de `plan/decisiones.md`). Un pedido pendiente, rechazado o aprobado por quien lo pidió falla sin exportar nada y queda registrado con su motivo.
- La tarea pg-boss `exportacion.completa` hace, en este orden:
  - audita con `crm_app` el inicio del pedido, incluido que pide los reservados, **antes** de abrir la foto (así el archivo ya lo contiene);
  - abre **una sola** transacción `REPEATABLE READ` de solo lectura con `crm_exportacion` y, dentro de ella, exporta todos los esquemas con `exportarEsquemaCompleto` e `incluirReservados: true` y verifica la cadena con `verificarCadena` sobre esa misma transacción (T1-127). Así la cadena verificada es la que va en el archivo;
  - empaqueta en streaming, con un manifiesto único de huellas que incluye la **huella y la secuencia de la cabeza verificada** (y el `snapshot` o el LSN de la foto), para que quien recibe compare la cabeza del manifiesto con el último registro de `auditoria.registro` del archivo;
  - sube el archivo con T1-125, con una clave por intento (o reanudando el multipart), para que un reintento no choque con la escritura única de la clave (412).
- Credenciales fuera siempre: la columna `eventos.suscripciones.secreto` (secreto HMAC de los webhooks) se pasa en la opción `credenciales` de T1-127 con su formato, `tabla.columna` del esquema que se exporta: al exportar el esquema `eventos`, `credenciales: ["suscripciones.secreto"]`. Las credenciales de todos los esquemas viven en una constante por esquema (`{ eventos: ["suscripciones.secreto"] }`). No sale en el archivo aunque se pidan los reservados; el manifiesto del esquema `eventos` la lista en `excluidos.credenciales` como `suscripciones.secreto`.
- Carpeta temporal: los CSV y el paquete en claro van a una carpeta temporal propia del intento (`mkdtemp`) creada con permisos `0700`, que se borra en un `finally` tanto si el trabajo termina bien como si falla (cadena rota, error del almacén, vencimiento o abort). Tests: los permisos de la carpeta son `0700` mientras corre; después de un trabajo que falla a mitad (error inyectado al subir) la carpeta ya no existe.
- Al terminar escribe el resultado (clave, versión, manifiesto) y lo audita. Si la cadena no verifica, el trabajo falla con un motivo, lo deja registrado en el pedido y no sube nada.
- Tests:
  - una exportación chica de punta a punta que incluye una tabla con datos reservados;
  - una suscripción con su secreto: el valor no aparece en ningún archivo del paquete (búsqueda del texto en todo el contenido) y la columna figura en `excluidos.credenciales`;
  - un test guardián sobre el catálogo de la base migrada: toda columna cuyo nombre contenga `secreto`, `token`, `contrasena`, `password` o `clave_privada` está en `credenciales` o en una lista explícita de permitidas con su motivo (una columna nueva así hace fallar el test);
  - la cabeza del manifiesto coincide con el último registro de `auditoria.registro` exportado, aun con escrituras auditadas de otra conexión mientras corre la exportación;
  - el suscriptor que encola `exportacion.completa` con `{ pedidoId }` y el vencimiento de la constante, y que no encola dos veces el mismo evento;
  - la carpeta temporal con `0700` y borrada también cuando el trabajo falla;
  - la cadena rota que hace fallar el trabajo, un pedido sin aprobar o aprobado por quien lo pidió que no exporta, un reintento después de un corte, un payload inválido que se rechaza, y que con `crm_exportacion` un `insert` falla.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (aceptado, opción A); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0008](../../docs/adr/0008-escalado.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque maneja todos los datos reservados de la concesión.
- Revisión de la PR #143: antes de tomarla falta definir dónde vive la tabla del pedido de exportación (pedido, estado, clave, versión, manifiesto, motivo de falla) y el contrato del trabajo (nombre y payload en un `contratos`). `apps/` no tiene migraciones, así que va en un paquete de `plataforma/*` o `modulos/*`, en otra tarea de la que dependan esta y T1-61; la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` en vez de `lista`, porque cuando se integren T1-124 y T1-125 quedaría tomable sin la tabla del pedido ni el contrato del trabajo. Motivo del bloqueo: falta decidir (una persona, no este plan) en qué paquete de `plataforma/*` o `modulos/*` vive la tabla del pedido de exportación (pedido, dueño y empresa, estado, clave, versión, manifiesto, motivo de falla, con sus grants a `crm_app`) y su contrato `{ pedidoId }`, y falta la tarea que lo hace. Cuando el orquestador la abra, se suma a `depende` de esta tarea y de T1-61 y las dos vuelven a `lista`.
- Revisión de la PR #143 (tercera vuelta): la ubicación del pedido y del contrato queda propuesta en el [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md) (recomienda un módulo nuevo `modulos/exportacion`). Los dos pendientes de la vuelta anterior pasan a criterio: la foto compartida y la exclusión de credenciales los da T1-127 (`plataforma/db`), que se suma a `depende`; la huella de la cabeza verificada va en el manifiesto; y el trabajo exige el pedido aprobado por otra persona (cuatro ojos, pendiente de revisar en `plan/decisiones.md`).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0016; el orquestador abre la tarea del pedido y del contrato que salga de él y la suma a `depende`. Depende entonces de T1-124, T1-125, T1-127 y esa tarea; vuelve a `lista` cuando la tarea exista. Una exportación larga en `REPEATABLE READ` retiene el vacuum mientras dura: es aceptable para una corrida al final de la concesión, y conviene correrla fuera de horario.
- T1-146 (2026-11-30): ADR 0016 aceptado (opción A, `modulos/exportacion`). Se suma T1-149 a `depende` y vuelve a `lista`. Suma el suscriptor de `exportacion.pedido-aprobado`, el vencimiento del trabajo (6 h, pendiente de revisar en `plan/decisiones.md`) y la carpeta temporal en `0700` borrada en `finally`. El formato de `credenciales` quedó igual al de T1-127 (`tabla.columna` del esquema exportado).
