---
id: T1-126
titulo: Worker: trabajo de exportación completa con el rol de exportación, empaquetado en streaming y auditado
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-124, T1-125]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tercera consecuencia del ADR 0015: el worker atiende el pedido de exportación que encola la API (T1-61).

## Criterio de aceptación

- La tarea pg-boss `api.exportacion-completa` se conecta con `DATABASE_URL_EXPORTACION` y hace cuatro cosas:
  - exporta todos los esquemas con `exportarEsquemaCompleto`;
  - verifica la cadena con `verificarCadena`;
  - empaqueta en streaming, con un manifiesto único de huellas;
  - sube el archivo con T1-125.
- Al terminar escribe el resultado (clave, versión, manifiesto) y lo audita. Si la cadena no verifica, el trabajo falla con un motivo y no sube nada.
- Tests: una exportación chica de punta a punta, la cadena rota que hace fallar el trabajo, y un reintento después de un corte.

## Fuentes

- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md); [ADR 0008](../../docs/adr/0008-escalado.md).

## Notas

- Creada por T1-123 (2026-11-30). La integra una persona porque maneja todos los datos reservados de la concesión.
