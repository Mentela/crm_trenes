---
id: T1-562
titulo: Worker: la exportación recorta las direcciones y explica los cambios de un suceso
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-547, T1-496]
requisitos: [REQ-PLA-011, REQ-PLA-004]
requiere_humano: true
---

## Objetivo

La exportación completa lleva entera la dirección de cada sistema suscripto (`eventos.suscripciones.url`), que puede tener una clave en el camino o en la consulta: [T1-547](T1-547-eventos-una-suscripcion-no-admite-usuario-ni-clave-en-la-direccion.md) rechaza solo el usuario y la clave. Además su manifiesto no aclara cómo se lee la lista de cambios de un suceso, y el del expediente sí ([T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md)). **Lo primero tiene que estar antes de dar de alta la primera suscripción externa.**

## Criterio de aceptación

- De la dirección salen solo el protocolo, el servidor y el puerto. El camino tampoco: muchos receptores ponen ahí la clave.
- Vale en las dos exportaciones, con y sin los datos reservados: es una credencial, como `suscripciones.secreto`.
- Una dirección guardada que no se puede leer sale como «[no se puede leer]», nunca entera, y no corta la exportación.
- El manifiesto o la documentación de la exportación dice que la dirección sale recortada.
- La nota dice si otra tabla de `eventos` o la auditoría guarda la dirección, y qué se hizo.
- Tests con la clave en el usuario, el camino, la consulta y el fragmento, buscando en todo el archivo exportado.
- El manifiesto lleva la nota sobre los cambios de un suceso: el texto se toma de `@crm/sucesos/contratos`, no se escribe de nuevo.
- El test que exige `CREDENCIALES_POR_ESQUEMA.eventos` igual a `["suscripciones.secreto"]` no se afloja: si cambia, es para sumar. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; contrato 7.6.4.2; técnico 9.2.6; REQ-PLA-004 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Decidida por la sesión de revisión en las PR #572 y #573, 2026-12-28, por delegación.
