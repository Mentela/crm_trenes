---
id: T1-505
titulo: Plan: datos de personas en la auditoría y seguimientos de las PR 505 a 514
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que pidió la sesión de revisión en las PR #505, #510, #513 y #514, las filas de la revisión final de las PR #510 a #513, las decisiones tomadas en ellas y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene una fila por cada una de las PR #510 a #513, sin tocar las que ya estaban.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen las cinco decisiones. La de las huellas de la PR #480 queda, marcada como reemplazada en parte.
- «Antes de cargar datos reales, de cualquier módulo» deja de figurar como cumplido.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md), [T1-495](T1-495-sucesos-prioridad-alta-la-cnrt-ve-solo-los-documentos-con-un-envio-registrado.md), [T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md), [T1-497](T1-497-red-ferroviaria-prioridad-alta-sacar-un-tramo-mal-incorporado-y-corregir-una-fila-mal-cargada.md), [T1-498](T1-498-ambiente-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md), [T1-499](T1-499-bienes-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md), [T1-500](T1-500-red-ferroviaria-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md), [T1-501](T1-501-sucesos-prioridad-alta-la-auditoria-guarda-un-compromiso-con-sal-en-vez-de-las-huellas-de-lo-exportado.md), [T1-502](T1-502-acceso-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md), [T1-503](T1-503-trafico-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md), [T1-504](T1-504-exportacion-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md).
- **Tarea que cambia, ya hecha:** en [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md) se corrige quién la revisó y se suma un cuidado al restaurar un respaldo. Su sección para la revisión final no se toca.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** se suman once tareas. Tres sacan de la auditoría y los eventos de ambiente, bienes y la red los datos de personas, y otras tres clasifican los textos de acceso, tráfico y exportación. Una cambia cómo se guardan las huellas de lo exportado en sucesos. Las demás son reservar a mano un texto que va a la CNRT, que la CNRT vea solo lo enviado, que el expediente diga qué cambió y sacar un tramo mal incorporado. En el handoff deja de estar cumplida la condición para cargar datos reales, se suman cuatro condiciones y se da por cumplida la de las dos personas para el inventario inicial. En T1-478 se corrige la nota. No cambia código.
- **Por qué es sensible:** dice qué falta antes de cargar datos reales, de la primera toma de posesión y del primer envío a la CNRT. Lo que entra en la auditoría no se puede sacar después.
- **Qué mirar:** ¿está bien que en la auditoría queden el nombre y el cargo de quien firma un acta, y que los motivos y fundamentos queden en claro, con un aviso de no escribir nombres?
- **Si está mal:** se pide una tarea que lo cambie, antes de cargar datos reales. Hoy no los hay.
