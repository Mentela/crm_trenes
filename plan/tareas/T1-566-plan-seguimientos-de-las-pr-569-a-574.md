---
id: T1-566
titulo: Plan: seguimientos de las PR 569 a 574
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Anotar en la revisión final las PR integradas desde la #569, dar por cumplido lo que cierran y cargar las tareas que salieron de la revisión de la #570, la #572, la #573 y la #574.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #569, #570, #571 y #573, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` dicen qué se cumplió, qué falta y qué se decidió.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md) (bienes), condición de la primera toma de posesión; [T1-562](T1-562-worker-la-exportacion-completa-recorta-la-direccion-de-las-suscripciones-y-explica-los-cambios-de-un-suceso.md) (worker), condición de la primera suscripción externa; [T1-563](T1-563-base-una-columna-reservada-puede-salir-en-parte-con-una-regla-declarada.md) (base), que espera [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md); [T1-565](T1-565-bienes-el-cierre-manual-guarda-siempre-la-huella-del-archivo-encontrado.md) (bienes), sin fecha.
- **Tareas que cambian:** [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md) vuelve a `lista`, depende de T1-563 y T1-564, y su límite sobre la huella se reemplaza. [T1-554](T1-554-sucesos-prioridad-alta-marcar-en-la-pantalla-lo-que-se-reserva-a-mano.md) espera a T1-559 y resuelve el texto repetido. [T2-26](T2-26-trafico-otras-redes-y-operadores.md) no devuelve entera la dirección de una suscripción.
- La #574 (T1-509) quedó bloqueada y sin código: no lleva fila. La #572 (T1-496) no estaba integrada al escribir esta, pero sus dos decisiones ya están en `plan/decisiones.md`.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se suman cuatro tareas y cambian las condiciones. Antes de la primera toma de posesión se agrega T1-564, sobre la huella del inventario inicial. Antes de la primera suscripción externa se agrega T1-562. Se dan por cumplidas T1-536, T1-540 y T1-547. Cambia el estado de una tarea, T1-509: bloqueada → lista. También cambia su criterio: en lugar de declarar un límite cuando hay pocos nombres tapados, espera el valor secreto de T1-564. Cambian también T1-554 y T2-26. No cambia código.
- **Por qué es sensible:** dice qué falta antes de registrar un acta que después no se puede cambiar (contrato 9.6.7) y qué datos de personas salen del sistema (Ley 25.326).
- **Qué mirar:** ¿está bien que el inventario inicial lleve un valor secreto, y que quien reciba la copia sin los datos reservados no pueda comprobar la huella por su cuenta?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
