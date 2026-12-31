---
id: T1-693
titulo: Red ferroviaria: prioridad alta: el acta explica todas las correcciones de lo recibido
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611]
requisitos: [REQ-RED-007]
requiere_humano: true
---

## Objetivo

El acta de toma de posesión congela lo recibido. [T1-611](T1-611-red-ferroviaria-prioridad-alta-el-acta-congela-toda-la-red-recibida.md) le suma de qué valor venía cada corrección de las estaciones y del km de una obra. Faltan los pasos a nivel, los segmentos de capa y los demás datos. Lo que no se congela ese día no se puede agregar después.

## Criterio de aceptación

- Para cada corrección el acta congela el valor anterior, el corregido, desde cuándo rige, el acto y el id de la corrección (tests, uno por clase). Vale para:
  - los pasos a nivel: el km, la condición legal y sus demás datos corregibles;
  - los segmentos de capa y la clase de vía recibida;
  - los demás datos de una obra, junto con su km.
- El texto libre sigue las reglas de omitir de T1-611 (test).
- Un test recorre todas las rutas que corrigen y falla si aparece una que el acta no explica ni declara afuera.
- Un acta confirmada con el formato anterior se sigue leyendo y su huella coincide (test).
- Los borradores y la exportación completa muestran lo mismo que se congela. Si hace falta tocar otro módulo, va en otra tarea y se dice en la nota.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 9.6.7 y 5.4.2; REQ-RED-007

## Notas

- **Sensible, prioridad alta, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Acordada con la sesión de revisión al leer la PR #661, 2026-12-31.
