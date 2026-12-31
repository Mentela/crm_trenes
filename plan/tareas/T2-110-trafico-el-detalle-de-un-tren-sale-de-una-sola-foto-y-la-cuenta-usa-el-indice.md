---
id: T2-110
titulo: Tráfico: el detalle de un tren sale de una sola foto y la cuenta usa el índice
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-101, T2-09]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

[T2-101](T2-101-trafico-prioridad-alta-corregir-la-hora-de-un-paso-entre-dos-personas.md) permite corregir la hora de un paso. La revisión la probó con carreras y con 280.000 pasos y encontró tres cosas para ajustar, que no guardan nada mal.

## Criterio de aceptación

- **El detalle de un tren se lee con una sola foto de la base.** Hoy `leerCirculacion` hace dos consultas sueltas: leído mientras se confirma una corrección, puede decir que el tren es de BCyL y que ese mismo paso es propio (test simultáneo, sin pausas fijas).
- **La cuenta de qué trenes cambian vuelve a usar el índice por hora.** Con 280.000 pasos pasó de 0,2 a unos 450 ms, con el candado de la línea tomado. Se unen los pasos cuya hora original cae en el rango con los que tienen una corrección confirmada, y después se filtra por la hora que vale. Da lo mismo que hoy (test con correcciones que entran y que salen del rango), y la nota dice lo medido.
- Un concesionario de otra empresa con esta en su alcance (`empresas: ["otra", "concesionaria"]`) recibe 403 al pedir, confirmar y descartar una corrección (test, falta hoy).
- **Un motivo o un respaldo con solo caracteres invisibles da 422:** U+200B, U+0085, U+001C, U+180E y U+2060. Vale también para la hora de la toma, y para `acto` y `acuerdoConElPrestador` de los surcos: hoy se aprueba un horario con esos dos textos hechos solo de caracteres invisibles (tests).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-TRA-001; contrato 5.5.2
- `modulos/trafico/src/aplicacion/`, `leerCirculacion` y `textoAdmitido`

## Notas

- **Sensible, prioridad media, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Lo de los caracteres invisibles es anterior a [T2-101](T2-101-trafico-prioridad-alta-corregir-la-hora-de-un-paso-entre-dos-personas.md).
- Pedida por la sesión de revisión al leer la PR #653, 2026-12-30.
- Ajustada el 2026-12-31 por [T2-116](T2-116-plan-seguimientos-de-las-pr-662-671-y-676.md): suma los dos textos de los surcos y por eso espera a T2-09 (revisión de la PR #662).
