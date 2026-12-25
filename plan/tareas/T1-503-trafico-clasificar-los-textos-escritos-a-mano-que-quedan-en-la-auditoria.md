---
id: T1-503
titulo: Tráfico: clasificar los textos escritos a mano que quedan en la auditoría
etapa: 1
modulo: modulos/trafico
estado: lista
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tráfico guarda en la auditoría, y en sus eventos, el fundamento de cada decisión sobre el sistema de tráfico. Ninguna migración los marca y nadie los clasificó. La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. **Tiene que estar antes de cargar datos reales de este módulo.**

## Criterio de aceptación

- La nota lista todos los textos escritos a mano del módulo que llegan a la auditoría o a un evento, y qué se hizo con cada uno. Por lo menos: el fundamento de una decisión del sistema.
- Los fundamentos, los motivos y las observaciones técnicas pueden quedar en claro. El `SPEC.md` lo declara, y la ayuda del campo dice que no se escriban nombres ni datos de personas.
- Lo que suele nombrar a una persona, y lo que no entre claro en ninguno de los dos grupos, va a una tabla reservada, con su id en la auditoría, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Los eventos no lo llevan o lo declaran reservado.
- Si algo pasa a una tabla reservada, un test lo carga por la API y comprueba que no aparece en la auditoría ni en los eventos.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.**
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.
