---
id: T1-500
titulo: Red ferroviaria: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. La red guarda ahí, y en un evento, el nombre de quien inspeccionó una obra de arte. **Es condición de la primera toma de posesión:** los datos reales de la red se cargan antes. Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Cubre las tablas, la auditoría y los eventos.
- Van a la tabla reservada, por lo menos, el `inspector` de una calificación de obra de arte y el `titular` de un desvío particular, que puede ser una persona. Los dos salen hoy también en los eventos.
- El representante que firma una conformidad se escribe hoy como «Nombre y documento», en un solo texto. Se separa en dos campos: el documento va a la tabla.
- El representante que firma una conformidad y su cargo quedan en la auditoría, declarados: es la prueba de quién la dio. El documento, el teléfono, el correo y el domicilio, si están, van a la tabla.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.
