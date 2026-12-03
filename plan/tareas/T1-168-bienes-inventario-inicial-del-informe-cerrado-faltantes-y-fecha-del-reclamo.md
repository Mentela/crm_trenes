---
id: T1-168
titulo: Bienes: inventario inicial desde el informe cerrado, bien faltante al inicio y fecha del reclamo normalizada
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-77]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Corregir tres puntos que la revisión de la PR #173 (T1-77) dejó para después de integrarla: el inventario inicial toma el estado vivo de los bienes en vez del relevado en el informe conjunto cerrado, un bien faltante al inicio sale siempre sin deterioro, y la fecha del reclamo de la AC se compara sin normalizar.

## Criterio de aceptación

- **Inventario desde el informe cerrado** (REQ-BIE-006; contrato 5.4.2 y 6.1: el inventario que acompaña el acta es el relevado). Al congelar, cada bien lleva la versión del maestro (número, km y estado) que regía al cierre del informe conjunto de la línea, no la vigente al momento de congelar. Hoy `inventarioInicial.ts` (rama `tarea/T1-77`) lee «su versión vigente del maestro». Test: se cierra el informe, se cambia el estado o el km de un bien en el maestro, se congela, y el inventario tiene lo que había al cierre; la huella es la del contenido al cierre.
- **Bien faltante al inicio** (REQ-BIE-007; contrato 9.6.7: el escudo cubre «las condiciones relevadas en los inventarios de inicio»). Hoy `compararConElInicio` (`dominio/lineaDeBase.ts`) devuelve «comparable, sin deterioro» para todo bien con existencia `faltante` en el inicial, así un reclamo sobre su estado sale `no_sancionable`. Pasa a: si el bien sigue faltando, la condición es la relevada (sin deterioro, con la cita del 9.6.7); si el bien aparece después con un estado cargado (o constatado por la AC), no hay estado inicial con qué compararlo y el reclamo queda `sin_linea_de_base` (no se le da el escudo), igual que un bien sin estado inicial (decisión pendiente de 2026-12-01 en `plan/decisiones.md`). Tests de dominio y de integración con los dos casos.
- **Fecha del reclamo normalizada.** La fecha del reclamo se lleva a fecha argentina `AAAA-MM-DD` (`fechaArgentina` de `dominio/bienes.ts`) antes de compararla con la ventana de 2 años (`dentroDeLaLineaDeBase`) y con la fecha del acta; una fecha con hora o en otro formato válido no cae del lado equivocado de la ventana. Tests en el borde: el día del acta, el día anterior, el aniversario y el día anterior al aniversario, con y sin hora.
- El reclamo sin estado constatado por la AC ya lo resolvió Lorenzo (opción A, `plan/decisiones.md`, 2026-12-01): queda «pendiente de constatación» y se aplica en la propia PR #173 (T1-77); esta tarea parte de ese comportamiento y no lo cambia.
- Ningún test existente de T1-77 se edita para que pase. Los tests nombran REQ-BIE-006 o REQ-BIE-007 en el título.

## Fuentes

- Revisión de la PR #173 (T1-77): hallazgos medio (inventario del estado vivo) y bajos (faltante sin deterioro, fecha sin normalizar).
- Contrato 5.4.2, 6.1 y 9.6.7; [plan/requisitos/BIE.md](../requisitos/BIE.md); `plan/decisiones.md`.

## Notas

- Creada por T1-165 (2026-12-01). `requiere_humano: true` porque depende de T1-77, que es humana (T0-30 inst. 9, ADR 0012: una automática no depende de una humana), y porque cambia la línea de base que decide si un reclamo es sancionable.
- Se toma después de integrar la PR #173. Si al tomarla los nombres de T1-77 cambiaron, se ubica lo equivalente.
