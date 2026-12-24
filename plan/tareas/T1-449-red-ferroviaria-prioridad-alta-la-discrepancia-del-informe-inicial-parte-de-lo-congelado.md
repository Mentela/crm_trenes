---
id: T1-449
titulo: Red ferroviaria: prioridad alta: la discrepancia del informe inicial parte de lo congelado
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-419]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

`registrarDiscrepancia` toma como valor original el de la red el día del relevamiento, no el del inventario congelado. Con [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md) la red se puede corregir después del acta, así que los dos pueden ser distintos. Ejemplo: el acta congela un paso en el km 10, después se lo corrige a 12 como «mal cargado», y al asentar la discrepancia con 12 responde 422 «es el mismo valor», aunque lo congelado diga 10. **Tiene que estar antes de abrir una ruta para las discrepancias del informe inicial.**

## Criterio de aceptación

- El valor original de una discrepancia sale de la línea de base: el inventario congelado más las correcciones conformes relevadas hasta ese día. Una corrección de la red posterior al acta no lo cambia.
- El ejemplo del objetivo se registra, con 10 como valor original. Si el valor nuevo es igual al de la línea de base, responde 422. Con test para el km y para el tipo de un paso a nivel.
- Un elemento que no está en el inventario congelado sigue la regla de hoy para los agregados, sin perder ningún caso cubierto por los tests existentes.
- Los tests existentes no se aflojan; si alguno fijaba el valor de la red como original, se explica por qué estaba mal. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.1.1, 6.1.4 a 6.1.6 y 9.6.7; circular 5, C125 (b); REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** las discrepancias corrigen la línea de base de los dos primeros años.
- Hoy ninguna ruta llama a `registrarDiscrepancia`: el error no alcanza a la aplicación. Está en `src/aplicacion/inventarioDeInicio.ts`.
- Precisa la fila del 2026-12-02 de [`plan/decisiones.md`](../decisiones.md) («Valor nuevo y valor original de una corrección del informe inicial»), que ya pide el vigente en la línea de base.
- Pedida por la sesión de revisión en la PR #460, 2026-12-24.
