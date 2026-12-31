---
id: T2-123
titulo: Plan: la frontera con la seguridad vital y seguimientos de las PR #661, #662, #680 y #685
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Dejar escrita la frontera con la seguridad vital antes de T2-60, y poner al día los registros.

## Criterio de aceptación

- El ADR 0026 está en `Propuesta`, y lo citan las tareas de STC, tráfico y boletines que mandan o levantan una restricción.
- Quedan cargadas T1-693, T1-694 y T1-695.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Cambian trece tareas que ya existían, sin sacar ningún criterio.** Por el ADR 0026: T2-13, T2-60, T2-61, T2-64, T2-67, T2-68, T2-73, T2-74 y T2-78. Por las revisiones: T1-670, T1-676 y T2-118. T2-17 solo cambia su marca.
- T2-13 y T2-17 pasan a `requiere_humano: true`. Ninguna deja de estar marcada ni cambia de módulo o de dependencias.
- El ADR 0026 lo decide la sesión de revisión en la PR de plan siguiente, que cambia solo su línea «Estado:». Hasta entonces T2-60 no empieza.
- El texto de `plan/requisitos` no se toca.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** el ADR 0026, todavía en `Propuesta`, dice qué puede mandar el sistema al STC y que aflojar una restricción pide dos personas distintas. Lo aplican T2-13, T2-60, T2-61, T2-64, T2-67, T2-68, T2-73, T2-74 y T2-78. T2-13 y T2-17 quedan marcadas como sensibles. T2-118 suma el cálculo que frena a la API; T1-670, la clave de un envío anterior, y T1-676, el tamaño de los archivos. Hay tres tareas nuevas: T1-693, T1-694 y T1-695. No cambia código.
- **Por qué es sensible:** una restricción levantada antes de tiempo o una sección mal cargada pueden causar un accidente (técnico 9.3.1 inc. 3; BS 38, ARO, arts. 10 y 12).
- **Qué mirar:** ¿revisó la frontera un responsable de seguridad ferroviaria, contra el manual del STC, antes de conectar un adaptador real? ¿Alguna operación hacia el STC quedó fuera de la lista del ADR? ¿Hay siempre dos personas de guardia para levantar una restricción? ¿Están T1-693 y T1-695 antes de la primera toma de posesión, y T1-694 antes de usar la carga sin conexión?
- **Si está mal:** se cambia con otro ADR y otra PR de plan. Ningún dato cambia.
