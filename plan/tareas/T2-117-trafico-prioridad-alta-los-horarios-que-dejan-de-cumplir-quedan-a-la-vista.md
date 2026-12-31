---
id: T2-117
titulo: Tráfico: prioridad alta: los horarios que dejan de cumplir quedan a la vista
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-09]
requisitos: []
requiere_humano: true
---

## Objetivo

[T2-09](T2-09-trafico-surcos-diagramas-y-horarios.md) mide un surco contra la red cuando se guarda. Si después baja una velocidad, sale una precaución o se da de baja un tramo, nadie lo vuelve a medir y el horario sigue vigente.

## Criterio de aceptación

- Cuando la red cambia una velocidad, una precaución o un tramo, los surcos que dejan de cumplir quedan a la vista, con el tramo y desde qué día (tests, uno por clase de cambio).
- **No se cambian ni se dan de baja solos:** lo decide la concesionaria (test).
- Incluye lo que cae entero después de los primeros 31 días, que hoy no se mira (test).
- Un surco que vuelve a cumplir deja de figurar (test).
- Se puede cargar un horario con un último día, y se mide solo hasta ahí. Hoy se rechaza si el tramo tiene una baja con fecha, aunque el tren deje de correr antes (test).
- Un operador ve solo los suyos (test por ruta, atendido con `crm_app`).
- OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-TRA-005; ADR 0009
- La nota de T2-09

## Notas

- **Sensible, prioridad alta, antes de usar los surcos con trenes reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Si hace falta que la red liste sus cambios entre dos fechas, se frena y va antes una tarea de `modulos/red-ferroviaria`.
- Pedida por la sesión de revisión al leer la PR #662, 2026-12-31.
