---
id: T1-473
titulo: Sucesos: prioridad alta: el valor anterior de un texto va a una tabla reservada
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-471]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

[T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md) deja en claro en la auditoría los textos que no están en ninguna otra parte: el valor anterior cuando alguien edita, y la autoridad y el motivo de un pedido de expediente o de una lectura de datos reservados. Pueden nombrar a una persona, y la auditoría no se puede corregir y sale entera en la exportación final. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Al editar un texto reservado, su valor anterior se guarda en una tabla del módulo, en la misma transacción que el cambio y la auditoría. La auditoría lleva el id de esa fila y qué dato cambió, sin el valor ni su huella.
- Cubre `otros_datos`, el detalle de la magnitud y los fundamentos de «no aplica» del suceso; las causas, las conclusiones y el fundamento de un informe sin firmar; el nombre de una persona del padrón; y el legajo de un asistente que se quita de una capacitación.
- Cubre también el motivo de un pedido de expediente y el de una lectura de datos reservados. La autoridad que pide queda en claro solo si se guarda como organismo; el nombre de quien la representa, no.
- El fundamento con que se descarta un hecho relevante se guarda también en esa tabla. La auditoría lleva quién lo descartó, cuándo y el id de la fila, sin el texto. **Solo si REQ-SUC-006 ya se cambió** (hoy dice que «queda en la auditoría»); si no, sigue como está. La PR lista los asserts que cambian.
- `@crm/sucesos` expone las listas de textos libres y de huellas reservadas por un punto de entrada que el worker pueda importar, sin exponer otra cosa.
- La tabla es inalterable, no se borra, se conserva lo mismo que el dato de origen y sus textos van marcados `reservado` en la migración. La lee solo quien hoy puede ver ese dato, y entra en `COLUMNAS_RESERVADAS` y en los filtros de la exportación.
- Con el id se reconstruye el antes y el después de cada edición. Con test, también para dos ediciones seguidas.
- Un test recorre esas ediciones por la API y comprueba que ningún valor aparece en la auditoría ni en el outbox. Los asserts que hoy exigen el valor en `antes` pasan a exigirlo en la tabla, y la PR los nombra. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; contrato 24.3.3; técnico 9.2.6; REQ-SUC-016.

## Notas

- **Sensible, prioridad alta:** datos personales en un registro que no se puede corregir.
- Decidida por la sesión de revisión en la PR #480, 2026-12-25.
- El fundamento del descarte lo decidió la sesión de revisión, por delegación, en la PR #484. Cambiar el texto de REQ-SUC-006 lo aprueba Lorenzo: `pr.mjs` lo frena. Propuesto: «descartarlo exige un fundamento que queda guardado sin poder cambiarse, y la auditoría lo referencia».
