---
id: T1-269
titulo: Auditoría: verificarParaTerceros recibe un plazo, corta el recorrido entre lotes, audita el corte con el candado del actor y lo cuenta para el tope
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-212]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

T1-257 monta la ruta de `verificarParaTerceros` en `apps/api` con un pool propio que pone `statement_timeout` por sentencia. Eso no acota un recorrido de muchos lotes cortos: hace falta un tope del recorrido entero, y desde `apps/api` no se puede poner sin `transaction_timeout`, que se descartó (ver Notas). Esta tarea le da a `verificarParaTerceros` un plazo que `recorrer` revisa entre lotes. Al vencerse, el pedido queda auditado como intento de verificación del actor y cuenta para el tope por actor de T1-212.

Las dos cosas son de `@crm/auditoria`. En `plataforma/auditoria/src/terceros.ts`, `recorrer` (línea 259) es interna y lee la cadena por lotes con `leerLote` (`src/cadena.ts`). `contar` (línea 234) solo suma `verificar-cadena` y `verificar-cadena-rechazada`. El `pg_advisory_xact_lock` por actor usa una clave interna del módulo (`auditoria.verificacion-para-terceros/<id>`). Un registro escrito por la ruta con otra acción no contaría, y sin el mismo candado pedidos cortados en paralelo pasarían el tope (revisiones de la PR de T1-264 y de la PR #265, 2026-12-10).

## Criterio de aceptación

- **Plazo en las opciones.** `verificarParaTerceros` acepta en sus opciones un plazo (un `AbortSignal`, por ejemplo `plazo?: AbortSignal`, o una fecha límite con su reloj inyectable; la tarea elige uno y lo documenta en el comentario de la función). Va en un tipo propio de `terceros.ts` que extiende `OpcionesDeVerificacion` (`src/verificar.ts`, línea 35), sin cambiar `verificarCadena` ni sus opciones. Sin plazo, el comportamiento es el de hoy. El plazo lo pone la composición, nunca el pedido (el pedido sigue siendo `{ hasta? }`).
- **`recorrer` revisa el plazo entre lotes.** Antes de cada `leerLote` (también el primero), si el plazo venció, `recorrer` deja de leer y lanza un error interno del paquete (no exportado) que `verificarParaTerceros` reconoce por su clase, nunca por un mensaje ni por un SQLSTATE. No corta una sentencia en curso: el lote en curso lo acota `statement_timeout`, que pone la composición (T1-257). Un recorrido que termina antes de la próxima revisión devuelve su resultado aunque el plazo venza justo después.
- **Corte auditado en su propia transacción.** Al reconocer el corte, la transacción del recorrido se revierte (sin `verificar-cadena`, y suelta su candado). Dentro de la misma cola del usuario (`enColaDelUsuario`) y del mismo turno del proceso (`conTurno`), `verificarParaTerceros` abre una transacción nueva sobre `db` que toma el mismo candado por actor, vuelve a `contar` y:
  - si el actor ya está en el tope, audita el 429 como hoy (una vez por ventana) y lanza el 429, en lugar del corte;
  - si no, registra el corte con una acción nueva de `ACCIONES_DE_VERIFICACION_PARA_TERCEROS` (por ejemplo `cortada: "verificar-cadena-cortada"`), con detalle `{ autoridad, motivo: "tiempo agotado" }`, sin datos de la cadena (ni secuencias, ni huellas, ni el `hasta` pedido), y la confirma.
- **Acción que cuenta.** `contar` suma la acción del corte a las llamadas, junto con `aceptada` y `rechazada`. El comentario de `TOPE_DE_VERIFICACION_PARA_TERCEROS` y el de `ACCIONES_DE_VERIFICACION_PARA_TERCEROS` lo dicen.
- **Error del corte.** Después de confirmar el registro, lanza un `ErrorDeDominio` 503 (por ejemplo `codigo: "verificacion-cortada"`), sin detalle de la base, que la API responde como `application/problem+json`. Si auditar el corte falla, se lanza ese fallo (el pedido no se responde como cortado sin registro).
- **El candado del corte con espera propia.** La transacción del corte corre en el pool de la composición, que puede tener un `statement_timeout` corto (T1-257). Esperar el candado de otro pedido del mismo actor no puede quedar a merced de ese límite. La transacción toma el candado con una espera acotada por una constante del paquete con su comentario, por ejemplo `ESPERA_DEL_CANDADO_DEL_CORTE_MS`. Lo hace de una de dos formas:
  - `set local lock_timeout` a esa espera y `set local statement_timeout` a un valor mayor, antes de `pg_advisory_xact_lock`;
  - o `pg_try_advisory_xact_lock` con reintentos acotados por esa espera, donde cada sentencia vuelve enseguida.

  Las demás sentencias de la transacción (`contar` y el registro) tampoco dependen del `statement_timeout` del pool: la tarea fija su `set local statement_timeout` y lo deja en el comentario. Si la espera vence sin candado, se lanza ese fallo (sin registro del corte), como cualquier fallo al auditar.
- **Otros errores** de la base durante el recorrido (también un `statement_timeout` de un lote, SQLSTATE `57014`) no se auditan como corte y se propagan como hoy. El corte es solo el del plazo.
- **Tests** en `src/terceros.test.ts`, con REQ-PLA-003 en el título, contra PostgreSQL como `crm_app`:
  - con un plazo ya vencido, el pedido de un usuario `cnrt` lanza el 503 sin ningún `leerLote`. Antes corren el candado, `contar` y el `select max(secuencia)` del principio de `recorrer`: el criterio es sobre los lotes, no sobre toda lectura de `auditoria.registro`. Se comprueba contando las llamadas a `leerLote` (por ejemplo con `vi.mock` de `./cadena.ts` que envuelve la función real, o con el `log` de un `Kysely` del test que cuenta las consultas del lote). El registro del corte se lee con otra conexión, con la acción y el detalle exactos. No queda un `verificar-cadena` de ese pedido.
  - **corte entre lotes, determinista:** con `{ lote: 1 }` sobre una cadena de más de N registros, el plazo vence después del lote N por una acción del test, no por el reloj. Con `AbortSignal`, un `AbortController` que el envoltorio de `leerLote` (o el `log` del `Kysely` del test) aborta al terminar el lote N. Con fecha límite, un reloj inyectado que la da por vencida desde la revisión N+1. El pedido lanza el 503 después de exactamente N llamadas a `leerLote`, con el mismo registro del corte y sin `verificar-cadena`. Ningún test del corte usa `AbortSignal.timeout` ni otro plazo de reloj real: con un plazo de tiempo, el recorrido puede terminar antes y el test sería intermitente. Con un plazo que nunca vence, el mismo pedido devuelve el resultado y audita `verificar-cadena` como hoy.
  - con cortes hasta el tope, el pedido siguiente da 429. Dos copias independientes de `verificarParaTerceros` (como en T1-256) que se cortan en paralelo para el mismo usuario a una llamada del tope no dejan más registros que cuentan que el tope.
  - **candado del corte:** con un pool cuyo `statement_timeout` es menor que `ESPERA_DEL_CANDADO_DEL_CORTE_MS`, otra conexión retiene el candado del actor más que ese `statement_timeout` y menos que la espera. El corte queda auditado igual y se lanza el 503. Si lo retiene más que la espera, se lanza el fallo de la espera, sin registro del corte ni 503.
  - un `statement_timeout` (`57014`) en un lote se propaga sin registro del corte.
- `SPEC.md` del paquete describe el plazo y el corte. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR de T1-264 (2026-12-10), hallazgo sobre T1-257: el registro del corte no contaba para el tope y no tomaba el candado. Revisión de la PR #265 (2026-12-10, por delegación de Lorenzo): se descarta `transaction_timeout` y la espera del candado del corte no puede depender de `statement_timeout`.
- REQ-PLA-003; técnico 9.1.4, 9.2.5 y 10.2; contrato 24.3.3.
- Verificado contra `origin/desarrollo` (`7c22fb7`, con T1-212 integrada): `plataforma/auditoria/src/terceros.ts`:
  - `verificarParaTerceros`, líneas 132 a 193, con el candado en la línea 159;
  - `enColaDelUsuario`, línea 198; `conTurno`, línea 217; `contar`, línea 234; `recorrer`, línea 259, con `leerLote` en la línea 282;
  - `ACCIONES_DE_VERIFICACION_PARA_TERCEROS`, línea 51.

  También `src/cadena.ts` (`leerLote`, línea 96), `src/verificar.ts` (`OpcionesDeVerificacion`, línea 35), `src/terceros.test.ts` y `plataforma/db/src/pool.ts` (`crearPool`, línea 12).

## Notas

- Creada por T1-264 (2026-12-10). Humana: `plataforma/auditoria` siempre lo es, y depende de T1-212 (humana). T1-257 depende de esta.
- Toca las mismas funciones que T1-256 (`verificarParaTerceros`, `contar`): la que se tome segunda rebasa sobre la otra. No cambia la regla de T1-256 sobre el orden del 403 y el 422.
- **Se descartó `transaction_timeout` (revisión de la PR #265, 2026-12-10, por delegación de Lorenzo).** La primera versión de esta tarea reconocía el corte por SQLSTATE (`57014` de `statement_timeout` o `25P04` de `transaction_timeout`). Con pg 8.23.1, pg-pool 3.14.0 y Kysely 0.29.9, el FATAL `25P04` termina la sesión y llega como evento `error` del cliente. Mientras el cliente está prestado, pg-pool no le deja un listener de error, así que el evento queda sin manejar y tira el proceso de la API. Cuando sobrevive, Kysely propaga el error de la conexión terminada sin `code`, y el corte no se podía reconocer por código. El plazo entre lotes no depende de cómo la base termine la sesión: el recorrido lo corta el propio paquete, con la conexión sana. Por eso T1-257 pasa el plazo y deja solo `statement_timeout` por sentencia.
- **Tests deterministas (revisión de la PR de T1-264, 2026-12-10).** La primera redacción pedía un plazo corto real (`AbortSignal.timeout`) sobre una cadena larga y «sin leer la cadena» con el plazo vencido. Lo primero depende del reloj: si el recorrido termina antes del plazo, no hay corte y el test falla de a ratos. Lo segundo no es exacto: `recorrer` ejecuta `select max(secuencia)` antes del primer lote, y `contar` corre antes. Los criterios piden ahora un corte provocado por el test después del lote N y cuentan llamadas a `leerLote`.
- El `statement_timeout` de un lote (`57014`) no se audita como corte: es un fallo de la base como cualquier otro, y lo acota la composición. Si se quiere contarlo para el tope, es un cambio a esta regla que decide una persona.
