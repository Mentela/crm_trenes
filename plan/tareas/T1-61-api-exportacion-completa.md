---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: bloqueada
depende: [T1-56, T1-60, T1-86, T1-103, T1-126]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Exponer la entrega de datos del final de la concesión: todos los esquemas exportados con `@crm/db` (T1-56) más la cadena de auditoría y su verificación.

## Criterio de aceptación

- La exportación, la verificación de la cadena y los datos reservados (`incluirReservados`) los hace el worker (T1-126); acá se prueban de punta a punta.
- La ruta exige el rol de administración de T1-86 con su chequeo explícito (no alcanza con `config.permiso` de leer, que pasa cualquier rol que lea); un subcontratista, un operador o la CNRT recibe 403 (test de integración con cada uno).
- El pedido no exporta en el request: registra el pedido (auditado: quién, cuándo, empresa) y encola el trabajo de T1-126 con `{ pedidoId }`.
- Una ruta de estado devuelve el pedido: pendiente, en curso, listo (con el manifiesto) o fallido con su motivo. Exige el rol de administración de T1-86 y que el pedido sea de quien consulta (usuario y empresa del token, nunca del cuerpo ni de la ruta); otro administrador, otra empresa, un operador, un subcontratista o la CNRT reciben 403 o 404 (test de integración con cada uno).
- La descarga es por `urlFirmada` de vida corta (5 min por omisión) del almacén de exportaciones de T1-125, solo para quien la pidió y con el rol vigente (otro administrador o quien perdió el rol recibe 403), y cada descarga queda auditada.
- Un test de punta a punta (pedido, trabajo, estado listo, descarga, y la cadena alterada que deja el pedido fallido) cierra REQ-PLA-011.
- Pasa REQ-PLA-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-56), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- Técnico 9.2.6
- `plataforma/auditoria/src/verificar.ts`

## Notas

- Revisión de la PR #143: los criterios se reescribieron para la opción A (exportar y verificar es de T1-126). Falta la tarea de la tabla del pedido y del contrato del trabajo (ver Notas de T1-126); la abre el orquestador.
- Revisión de la PR #143 (segunda vuelta): pasa a `bloqueada` hasta que exista la tarea de la tabla del pedido y del contrato del trabajo, y se sume a `depende` (motivo en las Notas de T1-126). La ruta de estado suma su criterio de autorización (rol y dueño del pedido).
- T1-123 (2026-11-30): ADR 0015 aceptado (opción A). La exportación la corre `apps/worker` con el rol `crm_exportacion` (T1-124, T1-126) y el archivo va al almacén de exportaciones cifrado y sin bloqueo (T1-125). Acá queda la ruta de pedido con el rol `administracion`, el estado del pedido, la descarga por `urlFirmada` solo para quien la pidió y la auditoría de cada descarga.

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: depende del rol de administración de T1-86 (`plataforma/identidad`, que aprueba una persona). Pasa a `requiere_humano: true` porque las tareas `requiere_humano` son hojas (T0-30, regla 9: ninguna tarea automática depende de ellas) y porque entrega los datos personales reservados de toda la concesión. T1-84, que depende de ella, ya es `requiere_humano`.
