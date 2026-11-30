---
id: T1-126
titulo: Worker: trabajo de exportación completa con el rol de exportación, empaquetado en streaming y auditado
etapa: 1
modulo: apps/worker
estado: bloqueada
depende: [T1-124, T1-125]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tercera consecuencia del ADR 0015: el worker atiende el pedido de exportación que encola la API (T1-61).

## Criterio de aceptación

- Dos conexiones: **lee** con un pool propio de `DATABASE_URL_EXPORTACION` (`crm_exportacion`, solo `SELECT`) y **escribe** el resultado, la auditoría y el evento con el pool de la aplicación del worker (`DATABASE_URL`, `crm_app`), en una transacción, por la capa de aplicación. Al rol de exportación no se le agrega ningún privilegio de escritura.
- El payload de la cola se valida con esquema y lleva solo `{ pedidoId }`. Quién lo pidió (empresa y usuario del token) y los demás datos se leen del pedido guardado, no del payload.
- La tarea pg-boss `api.exportacion-completa` hace cuatro cosas:
  - exporta todos los esquemas con `exportarEsquemaCompleto` e `incluirReservados: true`, y audita que pidió los reservados;
  - verifica la cadena con `verificarCadena`;
  - empaqueta en streaming, con un manifiesto único de huellas;
  - sube el archivo con T1-125, con una clave por intento (o reanudando el multipart), para que un reintento no choque con la escritura única de la clave (412).
- Al terminar escribe el resultado (clave, versión, manifiesto) y lo audita. Si la cadena no verifica, el trabajo falla con un motivo, lo deja registrado en el pedido y no sube nada.
- Tests: una exportación chica de punta a punta que incluye una tabla con datos reservados, la cadena rota que hace fallar el trabajo, un reintento después de un corte, un payload inválido que se rechaza, y que con `crm_exportacion` un `insert` falla.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0008](../../docs/adr/0008-escalado.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque maneja todos los datos reservados de la concesión.
- Revisión de la PR #143: antes de tomarla falta definir dónde vive la tabla del pedido de exportación (pedido, estado, clave, versión, manifiesto, motivo de falla) y el contrato del trabajo (nombre y payload en un `contratos`). `apps/` no tiene migraciones, así que va en un paquete de `plataforma/*` o `modulos/*`, en otra tarea de la que dependan esta y T1-61; la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` en vez de `lista`, porque cuando se integren T1-124 y T1-125 quedaría tomable sin la tabla del pedido ni el contrato del trabajo. Motivo del bloqueo: falta decidir (una persona, no este plan) en qué paquete de `plataforma/*` o `modulos/*` vive la tabla del pedido de exportación (pedido, dueño y empresa, estado, clave, versión, manifiesto, motivo de falla, con sus grants a `crm_app`) y su contrato `{ pedidoId }`, y falta la tarea que lo hace. Cuando el orquestador la abra, se suma a `depende` de esta tarea y de T1-61 y las dos vuelven a `lista`.
- Pendiente para la misma decisión (no se puede cerrar dentro de `apps/worker`): que la cadena verificada sea la del archivo entregado (hoy `exportarEsquemaCompleto` abre una transacción por esquema y `verificarCadena` otra, sin foto compartida; hace falta que `@crm/db` acepte una transacción o un snapshot, o verificar sobre los archivos exportados de `auditoria`), y que las credenciales como `eventos.suscripciones.secreto` queden fuera siempre, aun con `incluirReservados` (hace falta una opción o marca en `@crm/db`). Las dos son tareas de `plataforma/db` o `plataforma/auditoria`; la auditoría del pedido se escribe antes de exportar `auditoria`.
