---
id: T1-167
titulo: Bienes: firma de las partes y huella verificable fuera del sistema en el inventario inicial
etapa: 1
modulo: modulos/bienes
estado: bloqueada
depende: [T1-77]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Que el inventario inicial firmado con el Acta de TdP (contrato 5.4.2 y 6.1; REQ-BIE-006) pruebe ante un tercero quién lo firmó y que no cambió. Hoy (T1-77, PR #173) las constancias de firma las arma el servidor con la huella que él mismo calcula, y la verificación recalcula la huella contra la misma fila: quien reescribe la fila reescribe también la huella y las firmas.

## Criterio de aceptación

- **Bloqueada por el [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md)** (Propuesta). Los criterios se completan con la opción que acepte una persona; no se implementa antes.
- Con cualquier opción:
  - ninguna firma de una parte la fabrica el servidor ni la carga otra persona en su nombre: o la firma la parte (opciones B y C), o el sistema registra la constancia del acta firmada fuera (opción A) y no la llama firma;
  - la verificación compara contra algo que el sistema no puede reescribir solo junto con el contenido (opción D, o la firma de la parte en B); un test reescribe contenido, huella y firmas de la fila con un rol con permiso de `UPDATE` y la verificación lo detecta;
  - la respuesta de la verificación dice qué comprobó y contra qué (sin afirmar una firma que no verificó).
- Lo que la opción elegida necesite de `plataforma/archivos` o `plataforma/auditoria` va en tareas propias (humanas) que se suman a `depende`.
- Los tests nombran REQ-BIE-006 en el título.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); revisión de la PR #173 (T1-77), hallazgo medio de la huella y las firmas.
- Contrato 5.4.2 (hallazgo C-121: «No dice qué tipo de firma»), 6.1 y 9.6.7; contrato 34.3; [plan/requisitos/BIE.md](../requisitos/BIE.md).

## Notas

- Creada por T1-165 (2026-12-01). `requiere_humano: true`: depende de T1-77 (humana) y de una decisión de arquitectura; además, la firma del acta tiene efecto legal.
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0017; el plan completa los criterios con la opción elegida y la tarea vuelve a `lista`.
