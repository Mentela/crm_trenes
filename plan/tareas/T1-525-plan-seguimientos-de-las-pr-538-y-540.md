---
id: T1-525
titulo: Plan: seguimientos de las PR 538 y 540
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar las tareas que salieron de la revisión de las PR #538 y #540, las filas de las PR #536 y #540 en la revisión final, la decisión sobre la Clase de Vía exigida mal cargada y lo que cambió del handoff.

## Criterio de aceptación

- `plan/revision-final.md` tiene las filas de las PR #536 y #540, sin tocar las que ya estaban. La #537 no es sensible y no lleva fila; la de la #538 va cuando se integre.
- `plan/handoff-cierre.md` y `plan/decisiones.md` tienen la decisión y las condiciones nuevas.
- `node herramientas/tareas.mjs` no da errores.

## Notas

- **Tareas nuevas:** [T1-526](T1-526-api-prioridad-alta-el-modo-degradado-no-se-esquiva-con-la-direccion.md), [T1-527](T1-527-identidad-lo-que-sigue-al-camino-de-la-direccion-no-queda-en-la-auditoria.md), [T1-528](T1-528-red-el-nombre-de-una-estacion-dada-de-baja-se-puede-volver-a-usar.md), [T1-529](T1-529-red-ferroviaria-avisar-si-otro-modulo-nombra-el-elemento-que-se-da-de-baja.md) y [T1-530](T1-530-red-ferroviaria-cargar-la-estacion-bien-y-pedir-un-acto-que-no-este-en-blanco.md).
- **Tarea que cambia:** [T2-04](T2-04-red-ferroviaria-regimen-aptitud-y-subcontratacion.md) suma un criterio: su ruta sirve también para volver a cargar un régimen dado de baja.
- **Condiciones de la primera toma de posesión que faltan:** T1-420, T1-422, T1-423, T1-499, T1-500, T1-517 y T1-526. T1-514 ya está.
- Se integra después de la PR #540, porque da por hecha la T1-514.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** se suman cinco tareas. T1-526 cierra una forma de esquivar el corte de la operación en una línea sin sistema de tráfico, y es condición de la primera toma de posesión. T1-527 evita que lo que se buscó en una dirección quede en la auditoría, y es condición para cargar datos reales. T1-528 y T1-530 dejan volver a cargar una estación con el nombre de una que se sacó. T1-529 avisa si otro módulo nombra lo que se da de baja. T2-04 suma un criterio chico. El handoff da por cumplida T1-514, pide revisar qué se sacó antes de registrar el acta y dice qué acto citar si la Clase de Vía exigida se cargó mal. No cambia código.
- **Por qué es sensible:** dice qué falta y qué no falta antes de la primera toma de posesión y antes de cargar datos reales. Y fija qué acto se cita para corregir la clase exigida, que es la base de la obligación de mantener la vía (contrato 9.2.1.1).
- **Qué mirar:** ¿acepta el asesor que, para corregir una planilla nuestra, se cite el acto que aprobó el pliego y no uno nuevo de la Autoridad de Control?
- **Si está mal:** se pide el acto a la Autoridad de Control antes de registrar el acta de esa línea. El sistema ya guarda qué acto se citó en cada caso, así que se puede encontrar y corregir.
