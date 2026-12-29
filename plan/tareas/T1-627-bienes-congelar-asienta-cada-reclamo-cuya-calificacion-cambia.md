---
id: T1-627
titulo: Bienes: congelar asienta cada reclamo cuya calificación cambia
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-369]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Congelar un inventario puede dar o cambiar la línea de base de un reclamo, y con ella su calificación. La lectura es correcta, pero no se audita ni se publica nada de ese reclamo: lo último asentado puede decir otra cosa, incluso `no_sancionable` cuando ya no lo es. **Va antes de la primera toma de posesión, y antes de que alguien fuera de bienes consuma esos eventos, si eso llega primero.**

## Criterio de aceptación

- Después de congelar, lo último asentado de cada reclamo coincide con su lectura. Vale para la marca de [T1-369](T1-369-bienes-el-congelamiento-del-inventario-inicial-marca-las-constataciones-anteriores-a-la-tdp.md), para la línea de base nueva y para la que cambia, y también para los reclamos sin acta. Con test de cada caso, y del tercer congelamiento que vuelve a dejar anterior un acta ya marcada.
- Un registro y un evento por reclamo, no dos: si el congelamiento marca el acta, el cambio de calificación va en esa misma marca.
- El registro de un cambio de calificación no tiene fila propia: la verificación de [T1-614](T1-614-bienes-prioridad-alta-la-verificacion-del-reclamo-cruza-los-registros-con-las-filas.md) no lo cuenta como «sin fila». La que entre segunda de las dos tareas lo prueba con un reclamo que tenga los dos tipos de registro.
- Solo los que cambian, con la calificación anterior y la nueva. La respuesta trae el total y la lista de los que puede leer quien confirma, con test de alcance.
- Cada inventario se lee una sola vez. La PR trae la medición con 5.000 bienes y 2.000 reclamos, antes y después, y actualiza el límite escrito en `SPEC.md`: hoy 2.000 marcas tardan unos 45 s con la cabeza de la auditoría tomada.
- Nada de datos de personas en el registro, el evento ni el log. El evento no se declara externo.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-BIE-007; contrato 5.4.2 y 9.6.7.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #618, 2026-12-29, por delegación.
