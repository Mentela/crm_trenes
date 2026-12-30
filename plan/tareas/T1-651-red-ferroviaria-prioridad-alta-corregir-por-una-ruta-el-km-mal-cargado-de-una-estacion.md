---
id: T1-651
titulo: Red ferroviaria: prioridad alta: corregir por una ruta el km mal cargado de una estación
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-613, T1-645]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-613](T1-613-red-el-km-de-una-estacion-se-corrige-desde-su-primer-dia.md) dejó en `@crm/red` la función que corrige el km de una estación desde su primer día (`corregirKmMalCargado`), pero nadie la usa: un km mal cargado todavía no se puede arreglar. **Va antes de la primera toma de posesión: con el acta confirmada ya no se puede.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Una ruta corrige el km con un motivo obligatorio. Solo el concesionario con la línea en su alcance; una estación ajena y una inexistente dan la misma respuesta.
- **El acta:** toma el candado del acta de la línea y mira las actas reales. Con una confirmada o una pendiente responde 409 y no cambia nada. Test con las dos, y otro con la corrección y el registro del acta a la vez.
- El motivo pasa por los controles de textos admitidos del módulo. El evento de la corrección no lleva el motivo.
- **Repetir la carga original no duplica la estación** cuyo nombre y km se corrigieron: `estacionConNombreAnterior` la reconoce (test).
- La baja de estación del módulo, si espera a una corrección sin confirmar, no responde que la estación no existe (test). El mismo caso en `@crm/red` es de [T1-652](T1-652-red-la-baja-de-una-estacion-no-dice-que-no-existe-si-se-acaba-de-corregir-su-km.md).
- Las consultas, la ficha y la carga inicial muestran solo el km corregido. Si [T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md) ya está, el acta congela el km corregido y no el marcado (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 5.4.2 y 9.6.7
- `plataforma/red/src/escritura.ts` (`corregirKmMalCargado`) y `plataforma/red/SPEC.md`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión en la PR #645, 2026-12-30.
