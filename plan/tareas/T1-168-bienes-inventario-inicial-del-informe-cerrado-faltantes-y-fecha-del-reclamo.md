---
id: T1-168
titulo: Bienes: inventario inicial desde el informe cerrado, bien faltante al inicio y fecha del reclamo normalizada
etapa: 1
modulo: modulos/bienes
estado: hecha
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
- Plan (2026-12-09): (1) tests de dominio en el borde de la ventana y del faltante; (2) test de integración del congelamiento con el maestro cambiado entre el cierre y el congelamiento, del faltante y de la fecha con hora por HTTP; (3) código mínimo en `dominio/bienes.ts`, `dominio/lineaDeBase.ts`, `aplicacion/inventarioInicial.ts`, `aplicacion/reclamos.ts` y el esquema del reclamo; (4) `pnpm verificar`.
- Hecho (2026-12-09):
  - **Inventario desde el informe cerrado** (REQ-BIE-006): `congelarInventarioInicial` ya no rearma el contenido vivo (`armarContenido`): toma los bienes del contenido guardado del informe conjunto cerrado (relevamiento, observaciones y ocupaciones tal como se cerraron) y a cada uno le pone la versión del maestro que regía en `cerrado_en` (`vigente_desde <= cerrado_en < vigente_hasta`). Se quitó el `FOR SHARE` sobre las raíces de los bienes: todo lo que se lee es inmutable. Test: `http/inventarioDelInformeCerrado.test.ts` (estado y km cambiados después del cierre; la huella es la del contenido al cierre).
  - **Bien faltante al inicio** (REQ-BIE-007): `compararConElInicio` da «comparable, sin deterioro» solo si el bien sigue sin estado; si aparece con un estado (del maestro o constatado por la AC), no es comparable y `calificarReclamo` lo deja `sin_linea_de_base`, sin cita y con un detalle propio. Mientras sigue faltando, el reclamo queda `pendiente_de_constatacion` con la cita del 9.6.7 (opción A de T1-77, sin cambio). Tests de dominio (`dominio/lineaDeBaseEnElBorde.test.ts`) y de integración.
  - **Fecha del reclamo normalizada** (REQ-BIE-007): `aFechaArgentina` (`dominio/bienes.ts`, junto a `fechaArgentina`) lleva AAAA-MM-DD o una fecha y hora ISO 8601 (con zona, al día argentino de ese instante; sin zona, la hora se toma como argentina) a AAAA-MM-DD, y `null` para lo demás. La usan `validarReclamo` (se guarda la fecha argentina y la «no futura» se mide sobre ella), `dentroDeLaLineaDeBase` y `finDeLaLineaDeBase` (las dos fechas, la del reclamo y la del acta), `calificarReclamo` y la edición del reclamo (la misma fecha argentina escrita con hora no es un cambio de un dato de la AC). El esquema HTTP de la fecha del reclamo pasa de 10 a 40 caracteres. Tests en el borde: el día del acta, el anterior, el aniversario y el anterior al aniversario, con y sin hora.
  - Ningún test de T1-77 se editó. REQ-BIE-006 y REQ-BIE-007 ya estaban `hecho`.
- Queda abierto: si una versión del maestro empezara en el mismo instante exacto del cierre del informe (mismo milisegundo), rige esa versión nueva (la semántica `vigente_desde <= t` del maestro). En producción el cambio es de otra transacción, posterior al cierre; con un reloj fijo de prueba hay que avanzarlo. Argentina sin horario de verano (UTC−3), como `fechaArgentina`.
- Revisión (paso de `/delta4c-dev:revision`): esta sesión no tiene herramienta de subagentes, así que la hizo el mismo agente leyendo los roles `revisor-codigo` y `revisor-seguridad`; sin hallazgos críticos ni altos.
