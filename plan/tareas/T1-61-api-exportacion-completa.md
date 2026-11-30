---
id: T1-61
titulo: API: exportación completa en formato abierto con la cadena de auditoría verificable
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-56, T1-60, T1-86, T1-103, T1-126]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Exponer la entrega de datos del final de la concesión: todos los esquemas exportados con `@crm/db` (T1-56) más la cadena de auditoría y su verificación.

## Criterio de aceptación

- La exportación incluye todos los esquemas y la auditoría, con un manifiesto único de huellas.
- La verificación recalcula la cadena de auditoría con `@crm/auditoria` y detecta una alteración.
- La ruta exige el rol de administración de T1-86 con su chequeo explícito (no alcanza con `config.permiso` de leer, que pasa cualquier rol que lea); un subcontratista, un operador o la CNRT recibe 403 (test de integración con cada uno).
- Corre como trabajo (no en el request), pide los datos reservados con `incluirReservados` de T1-56 y queda auditada: quién la pidió, cuándo y el manifiesto.
- El archivo generado se guarda en `@crm/archivos` bajo el prefijo `exportaciones/`, cifrado del lado del servidor; la descarga es por `urlFirmada` de vida corta (5 min por omisión), solo para quien la pidió y con el rol vigente, y cada descarga queda auditada.
- Pasa REQ-PLA-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-56), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PLA.md](../requisitos/PLA.md)
- Técnico 9.2.6
- `plataforma/auditoria/src/verificar.ts`

## Notas

- T1-123 (2026-11-30): ADR 0015 aceptado (opción A). La exportación la corre `apps/worker` con el rol `crm_exportacion` (T1-124, T1-126) y el archivo va al almacén de exportaciones cifrado y sin bloqueo (T1-125). Acá queda la ruta de pedido con el rol `administracion`, el estado del pedido, la descarga por `urlFirmada` solo para quien la pidió y la auditoría de cada descarga.

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: depende del rol de administración de T1-86 (`plataforma/identidad`, que aprueba una persona). Pasa a `requiere_humano: true` porque las tareas `requiere_humano` son hojas (T0-30, regla 9: ninguna tarea automática depende de ellas) y porque entrega los datos personales reservados de toda la concesión. T1-84, que depende de ella, ya es `requiere_humano`.
