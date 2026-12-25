---
id: T1-499
titulo: Bienes: prioridad alta: la auditoría no lleva datos de personas en claro
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. Bienes guarda ahí nombres de personas, y algunos salen también en los eventos. **Es condición de la primera toma de posesión:** los datos reales del inventario se cargan antes. Lo encontró un barrido por lectura del código el 2026-12-25, a partir de la PR #514; hay que volver a revisar el módulo, porque no se leyó entero.

## Criterio de aceptación

- Cubre las tablas, la auditoría y los eventos.
- Van a la tabla reservada, por lo menos: `responsable` de un relevamiento y `autor` de una foto; `detalle` de una ocupación; y el motivo de leer la identidad de un ocupante. Los tres primeros salen hoy también en los eventos.
- El representante de cada parte en el acta del inventario se escribe hoy como «Nombre y documento», en un solo texto. Se separa en dos campos: el documento va a la tabla.
- Quien firma el acta del inventario inicial y quien constata un reclamo quedan en la auditoría, declarados: es la prueba de quién lo hizo, y la verificación lo compara con el registro. Solo su nombre, su cargo y a quién representa. El documento, el teléfono, el correo y el domicilio van a la tabla.
- La verificación del acta y la de la constatación siguen dando lo mismo, también con lo ya registrado.
- El valor va a una tabla reservada del módulo y la auditoría lleva su id, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Al editar no se pierde el valor anterior.
- La columna de origen queda marcada `reservado` en la base, para que la exportación final pedida sin los reservados la deje afuera.
- Los eventos no llevan el dato. Si otro módulo lo necesita, el evento lo declara reservado.
- Los fundamentos, los motivos y las observaciones técnicas quedan en claro, como límite declarado. La ayuda del campo dice que no se escriban nombres ni datos de personas.
- Si un campo no entra claro en ninguno de los dos grupos, va a la tabla.
- La nota de la tarea lista todos los campos del módulo revisados y qué se hizo con cada uno.
- Un test carga cada campo por la API y lo busca en la auditoría y en los eventos: no aparece.
- El comentario de `src/aplicacion/bienes.ts` que dice «congelarlo» se corrige.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad alta:** lo que entra en la auditoría no se puede sacar.
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.
