---
id: T1-498
titulo: Ambiente: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-473, T1-501]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. Ambiente guarda ahí el nombre y el contacto de cada persona que hace un reclamo (`gestionSocial.ts`), aunque la migración 0010 los marca como reservados. **Tiene que estar antes de cargar datos reales de ambiente.** Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Van a la tabla reservada, por lo menos: `reclamante`, `contacto`, `descripcion` y `respuesta` de un reclamo; `partes` de los registros sociales; `responsable` del SGAS, de las inspecciones, las acciones correctivas, las remediaciones y las medidas de contención; `requirente` de un pedido de información; `destinatario` de un aviso de seguridad; la razón social y el CUIT de un legajo; y el transportista de un retiro, que además sale en el evento.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- La exportación del módulo hecha con los reservados (`exportacion.ts`) no deja las huellas de sus tablas en claro en la auditoría: usa el compromiso con sal de T1-501.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Cambia solo la auditoría, los eventos y la exportación sin los reservados. Quién ve en las pantallas el transportista, la razón social y el CUIT queda como está.
- Depende de T1-501 porque usa su compromiso con sal.
- Si no entra en una PR, se frena y se propone cómo partirla. Los reclamos van primero.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.
