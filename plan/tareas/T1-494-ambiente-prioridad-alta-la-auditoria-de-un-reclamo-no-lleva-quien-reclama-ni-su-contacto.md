---
id: T1-494
titulo: Ambiente: prioridad alta: la auditoría de un reclamo no lleva quién reclama ni su contacto
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: []
requisitos: [REQ-AMB-012]
requiere_humano: true
---

## Objetivo

La recepción, la edición y la respuesta de un reclamo de la comunidad auditan el reclamo entero (`src/aplicacion/gestionSocial.ts`, `reclamoDe` y `datosDelReclamo`), con el nombre de quien reclama y su contacto en claro. La migración 0010 marca esas dos columnas `reservado`, pero la auditoría sale entera en la exportación final, también sin los datos reservados. **Tiene que estar antes de cargar reclamos con datos reales:** lo auditado no se puede quitar después.

## Criterio de aceptación

- La auditoría de un reclamo no lleva `reclamante` ni `contacto` en claro, ni una huella suya, en `antes` ni en `despues`. En su lugar va «[reservado]», como en sucesos desde [T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md), y se sigue viendo si cambiaron.
- El valor anterior de una edición no se pierde: hoy la única copia es la auditoría. Va a una tabla reservada, con su id en la auditoría, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). La tabla sigue las reglas de conservación del módulo.
- Se revisa cada llamada a `auditar` y `publicar` del módulo: ninguna lleva en claro lo que una migración marca `reservado`. En Notas se listan los textos que pueden nombrar a una persona y no están marcados, como `responsable`, la descripción y la respuesta de un reclamo, y las partes de una reunión, con lo que se decide de cada uno.
- Un test recibe, edita y responde un reclamo por la API y comprueba que ninguno de los valores aparece en la auditoría ni en el outbox.
- Los asserts existentes no se aflojan. Tests atendidos con `crm_app`; `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015; REQ-AMB-012.

## Notas

- **Sensible, prioridad alta:** datos personales en un registro que no se puede corregir.
- Pedida por la revisión independiente de la PR #514, 2026-12-25. Ya pasaba antes de [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md), que lo comprobó con una exportación.
- En `apps/worker`, `textosDeSucesos.test.ts` exige que esos valores no estén en ningún archivo del paquete salvo la auditoría. Sigue pasando cuando esta tarea esté hecha, y ahí se puede pasar a exigir que no estén en ninguno, en una tarea de `apps/worker`.
