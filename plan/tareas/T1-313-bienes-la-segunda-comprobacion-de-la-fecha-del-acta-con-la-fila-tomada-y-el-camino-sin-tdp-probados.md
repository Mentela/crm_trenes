---
id: T1-313
titulo: Bienes: la segunda comprobación de la fecha del acta de constatación con la fila tomada y el camino sin Acta de TdP, probados
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-253]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión independiente de la PR #319 (T1-253, `origin/tarea/T1-253`, `993653a`), 2026-12-15, hallazgo bajo. T1-253 hace que la fecha del acta de constatación no sea anterior al reclamo ni al Acta de TdP de su línea de base (`faltaPorFechaAnterior` en `modulos/bienes/src/dominio/constatacion.ts`). `adjuntarActaDeConstatacion` (`src/aplicacion/constatacionDelReclamo.ts`) lo comprueba dos veces: antes de los candados, con `validarConstatacion(pedido, hoy, limitesDe(reclamo))`, y **de nuevo con la fila del reclamo tomada** (`faltaPorFechaAnterior(datos.fechaDeConstatacion, limitesDe(actual))`, comentario «por si cambió el bien (y con él la TdP) o se congeló el inventario inicial»). Quedaron dos huecos de tests:

1. **La segunda comprobación no tiene test.** Ningún test hace cambiar los límites entre la primera lectura y la fila tomada; si se borrara esa segunda comprobación, la suite seguiría en verde.
2. **El camino sin Acta de TdP solo está probado en el dominio** (`constatacion.test.ts`, «sin inventario inicial congelado solo se compara con el reclamo, y la falta no inventa una TdP»). Por HTTP solo hay el test de T1-253 sobre una línea con inventario congelado.

El impacto es nulo hoy: sin inventario inicial congelado no hay escudo del 9.6.7 (el reclamo no puede quedar no sancionable), y la segunda comprobación existe en el código. Se abre como tarea porque es la regla de una constatación con efecto legal (contrato 9.6.7, ADR 0017) y los tests son los que la sostienen.

## Criterio de aceptación

- **Segunda comprobación con la fila tomada.** Test con `REQ-BIE-007` en el título, contra PostgreSQL real y por la aplicación o por HTTP: con una barrera (una conexión del test toma la fila del reclamo `FOR UPDATE`, y el test espera a ver a `adjuntarActaDeConstatacion` bloqueado en esa fila en `pg_locks`/`pg_stat_activity`, sin `setTimeout` como sincronización), entre la primera comprobación y la segunda se mueve el límite:
  - (a) **se congela el inventario inicial** de la línea del bien (con `congelarInventarioInicial`, que no toma la fila del reclamo) con un Acta de TdP **posterior** a la fecha del acta que se adjunta, que la primera comprobación aceptó porque la línea no tenía TdP;
  - (b) **cambia el bien del reclamo** a uno de una línea con Acta de TdP posterior a la fecha del acta. Como `editarReclamo` espera la misma fila, el cambio lo hace la propia conexión que tiene la fila tomada y confirma antes de soltarla. Si se puede, con `editarReclamo` mismo, pasándole dependencias cuya `db` sea esa conexión (si `enTransaccion` lo admite); solo si no se puede, como preparación del test en la tabla de reclamos de `bienes`, con los mismos campos que escribe `editarReclamo` (bien, línea y ramal), sabiendo que eso acopla el test a esas columnas.
  - En los dos casos: 422 `constatacion-incompleta` con la falta en `fechaDeConstatacion` que nombra el Acta de TdP y su fecha, el almacén no recibe el PDF (la cuenta de subidas no cambia) y el reclamo queda sin constatación. El test falla si se saca la segunda comprobación (se anota en la PR cómo se comprobó).
- **Camino sin Acta de TdP por HTTP.** Test con `REQ-BIE-007` en el título en `src/http/constatacionDelReclamo.test.ts`: un reclamo sobre un bien de una línea **sin** inventario inicial congelado; un acta fechada antes del reclamo da 422 `constatacion-incompleta` con la falta en `fechaDeConstatacion`, el cuerpo nombra la fecha del reclamo y **no** nombra la TdP, y no sube nada; un acta de la misma fecha que el reclamo se adjunta. El reclamo no queda no sancionable (sin línea de base no hay escudo del 9.6.7: la calificación es la que da `calificarReclamo` sin línea de base).
- Solo tests nuevos: ningún test existente cambia de título ni de asserts, y el código de la aplicación no cambia (si un test nuevo descubre un error, la PR lo explica y lo corrige en `modulos/bienes`). `pnpm verificar` pasa.

## Fuentes

- Revisión independiente de las PR #319, #320 y #321 (2026-12-15), ítem n (bajo de la #319).
- Contrato 9.6.7 y 5.4.2; anexo IV 7; [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md); REQ-BIE-007.
- `origin/tarea/T1-253` (`993653a`): `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` (`adjuntarActaDeConstatacion`, `limitesDe`, la segunda llamada a `faltaPorFechaAnterior` dentro de la transacción), `src/dominio/constatacion.ts` (`faltaPorFechaAnterior`, `LimitesDeLaConstatacion`), `src/dominio/constatacion.test.ts` y `src/http/constatacionDelReclamo.test.ts` («REQ-BIE-007: un acta fechada antes del reclamo o antes del Acta de TdP da 422 `constatacion-incompleta` …»); `src/aplicacion/inventarioInicial.ts` (`congelarInventarioInicial`) y `src/aplicacion/reclamos.ts` (`editarReclamo`).

## Notas

- Creada el 2026-12-15 por [T1-312](T1-312-plan-seguimientos-de-las-pr-319-a-321.md).
- **Humana:** toca la constatación de un reclamo, que entra en el acta con efecto legal (contrato 9.6.7, ADR 0017), y depende de T1-253, humana (ninguna automática depende de una humana). Depende de T1-253 porque prueba el código que entra con la #319.
- Si [T1-307](T1-307-bienes-la-edicion-del-reclamo-autoriza-antes-del-candado-y-las-esperas-de-la-constatacion-tienen-tope.md) ya dejó en el archivo de tests una barrera sobre `pg_stat_activity`/`pg_locks`, se reusa.
- **Plan (2026-12-18):** solo tests nuevos en `src/http/constatacionDelReclamo.test.ts`, en un `describe` anidado al final (T1-313) sobre dos bienes nuevos del ramal U-1 de Urquiza, la línea sin inventario inicial congelado del entorno. Orden: el camino sin Acta de TdP; después (b), que mueve el reclamo a Belgrano; al final (a), que congela Urquiza. Sin cambios en la aplicación, en `entorno.test-utils.ts` ni migraciones. T1-307 no dejó una barrera en el archivo (la espera de «editar el bien…» es con `setTimeout`), así que la barrera es nueva.
- **Hecho (2026-12-18):**
  - La barrera (`esperarBloqueadoPor`): la transacción del test toma la fila del reclamo `FOR UPDATE` con la conexión de la aplicación, lanza `POST …/constatacion` y consulta `pg_stat_activity` hasta ver una sesión en espera de `Lock` sobre `reclamos_de_la_ac` cuyo `pg_blocking_pids` incluye su `pg_backend_pid()`. No hay `setTimeout`: el tope de 10 s con `Date.now()` solo evita colgar la suite. Mientras tanto se sube `esperaDelCandadoMs` a 30 s para que el 409 `reclamo-ocupado` de T1-252 no se cruce.
  - (b) `editarReclamo` mismo, con `{ ...entorno.dependencias, db: trx }` (la transacción que tiene la fila; `enTransaccion` la reusa): el reclamo del 2027-03-05 pasa del andén de Urquiza a la estación de Belgrano (TdP 2027-03-10) y el acta del 2027-03-08 da 422 `constatacion-incompleta` que nombra el Acta de TdP y el 2027-03-10.
  - (a) `congelarInventarioInicial` en otra conexión, con la fila todavía tomada: Urquiza se congela con Acta de TdP del 2027-03-10 y la misma acta del 2027-03-08 da el mismo 422.
  - En los dos: la cuenta de subidas y la de `bienes.constataciones_de_reclamo` no cambian y el reclamo queda sin constatación.
  - Sin Acta de TdP por HTTP: un acta del 2027-03-11 sobre un reclamo del 2027-03-12 da 422 en `fechaDeConstatacion` que nombra el 2027-03-12 y no dice «TdP», sin subir nada; la del 2027-03-12 se adjunta y, confirmada por el colega, el reclamo queda `sin_linea_de_base` (lo que da `calificarReclamo` sin línea de base), `noSancionable: false`.
  - Mutante: con la segunda comprobación reemplazada por `void falta`, los tests (a) y (b) fallan (201 en vez de 422); con el código original, 25/25 en verde, tres corridas seguidas.
  - Ningún test existente cambió; el código de la aplicación no cambió. REQ-BIE-007 ya estaba `hecho`.
  - La revisión de `/delta4c-dev:revision` la hizo este mismo agente con el rol de `revisor-codigo` (la sesión no tiene herramienta de subagentes): sin problemas críticos ni altos.
