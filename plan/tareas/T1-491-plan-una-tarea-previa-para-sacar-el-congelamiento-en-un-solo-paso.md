---
id: T1-491
titulo: Plan: una tarea previa para sacar el congelamiento en un solo paso
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Destrabar [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md), que saca el congelamiento del inventario inicial con una sola persona.

## Criterio de aceptación

- Existe la tarea que cambia el test del worker, y T1-478 depende de ella.
- `plan/revision-final.md` tiene la fila de la PR #502. `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tarea nueva:** [T1-490](T1-490-worker-prioridad-alta-el-test-de-los-pdf-del-acta-siembra-un-inventario-confirmado-por-dos-personas.md), solo de test, en `apps/worker`.
- **Tareas que cambian:** [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md) depende de ella y suma lo que vio el primer intento. [T1-486](T1-486-sucesos-registrar-una-medida-de-investigacion-y-cerrar-el-suceso-a-la-vez-no-se-traban.md), ya hecha, corrige quién la revisó; su sección para la revisión final no se toca.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** se suma T1-490, que cambia un test del worker, y T1-478 pasa a depender de ella. En T1-486 se corrige la nota que decía que la revisión no fue independiente. No cambia código.
- **Por qué es sensible:** mientras T1-478 no se integre, una sola persona puede congelar el inventario inicial, y eso no tiene vuelta atrás. Esta dependencia la atrasa.
- **Qué mirar:** ¿T1-490 y T1-478 están integradas antes de la primera toma de posesión?
- **Si está mal:** no se registra ningún inventario inicial real hasta que lo estén. Uno congelado por una sola persona no se puede deshacer; hoy no hay datos reales.
