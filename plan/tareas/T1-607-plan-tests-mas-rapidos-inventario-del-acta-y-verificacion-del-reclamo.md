---
id: T1-607
titulo: Plan: tests más rápidos, inventario del acta y verificación del reclamo
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que decidió la sesión de revisión en las PR #609, #610, #612, #613, #616 y #618, y las tareas que acortan la suite.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #609, #612 y #613, sin tocar las que ya estaban.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- Las tareas que acortan la suite, [T1-608](T1-608-red-ferroviaria-los-tests-de-correcciones-copian-una-base-ya-preparada.md), [T1-609](T1-609-api-los-tests-de-arranque-migran-una-sola-vez.md) y [T1-610](T1-610-datos-de-prueba-montar-la-aplicacion-no-vuelve-a-compilar-los-esquemas.md), bajaron juntas el total de 892 a 817 segundos en una máquina local, con dos vueltas. Entran cuando su módulo queda libre: no van antes que lo que falta para la toma de posesión o el primer envío.
- `plan/handoff-cierre.md` y `plan/decisiones.md` siguen esperando a la PR #587, como dice [T1-578](T1-578-plan-seguimientos-de-las-pr-584-a-591.md).
- Orden acordado con la sesión de revisión para red: [T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md), [T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md), [T1-625](T1-625-red-ferroviaria-prioridad-alta-revisar-los-textos-antes-de-registrar-el-acta.md), [T2-02](T2-02-red-ferroviaria-secciones-de-bloqueo.md), [T1-449](T1-449-red-ferroviaria-prioridad-alta-la-discrepancia-del-informe-inicial-parte-de-lo-congelado.md), [T1-612](T1-612-red-ferroviaria-prioridad-alta-asentar-discrepancias-sobre-estaciones-y-limites.md) y [T1-621](T1-621-red-ferroviaria-los-limites-de-un-patio-y-los-de-la-concesion-se-miran-por-periodo.md). T1-611 espera a T2-01, que agrega datos a lo que se congela.
- La Res. MEC 1984/2026 y los requisitos de acceso van en otra PR.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** se suman diecisiete tareas, de T1-608 a T1-621 y de T1-625 a T1-627. T1-382, que ya existía, tiene que decir qué km quedan sin responsable al desafectar un pedazo y pasa a depender de T1-621. T1-447, que ya existía, tiene que sumar las zonas y las jurisdicciones a lo que se compara al confirmar un acta. Cuatro de la etapa 2, que ya existían, se ponen al día: T2-01 usa las capas de velocidad y carga que ya hay, T2-05 toma la fecha del acta confirmada, y T2-02 y T2-60 suman una nota. No cambia código.
- **Por qué es sensible:** hasta T1-611 el acta no congela las estaciones, los límites ni los responsables, y hasta T1-614 la verificación de un reclamo no ve una comunicación borrada (contrato 9.6.7 y 34.3).
- **Qué mirar:** ¿están hechas T1-611, T1-612, T1-614, T1-615, T1-616, T1-621, T1-625, T1-626 y T1-627 antes de la primera toma de posesión? ¿Validó el asesor qué se congela?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
