---
id: T1-269
titulo: Auditoría: verificarParaTerceros audita el corte por tiempo con el candado del actor y lo cuenta para el tope
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T1-212]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

T1-257 monta la ruta de `verificarParaTerceros` en `apps/api` con un pool propio que pone `transaction_timeout` (PostgreSQL 17) como tope del recorrido entero de la cadena. Cuando ese tope corta un recorrido, el pedido tiene que quedar auditado como intento de verificación del actor y contar para el tope por actor de T1-212. Desde `apps/api` no se puede: en `plataforma/auditoria/src/terceros.ts` (`origin/tarea/T1-212`, `a6277eb`), `contar` solo suma las acciones `verificar-cadena` y `verificar-cadena-rechazada`, y el `pg_advisory_xact_lock` por actor usa una clave interna del módulo (`auditoria.verificacion-para-terceros/<id>`). Un registro escrito por la ruta con otra acción no contaría, y sin el mismo candado pedidos cortados en paralelo pasarían el tope (revisión de la PR de T1-264, 2026-12-10).

## Criterio de aceptación

- **Corte por tiempo auditado aparte.** Si la transacción de `verificarParaTerceros` falla porque la base cortó el recorrido por tiempo (`statement_timeout`, SQLSTATE `57014`, o `transaction_timeout`, que termina la sesión con `25P04`; la función reconoce los dos por código, nunca por el texto del mensaje), audita el corte en una transacción nueva sobre `db` (otra conexión del pool: la del recorrido quedó revertida o terminada), que toma el mismo `pg_advisory_xact_lock` por actor que la de la verificación, dentro de la misma cola del usuario y del mismo turno del proceso. Otro error de la base no se audita como corte y se propaga como hoy.
- **Acción que cuenta.** El corte se registra con una acción nueva de `ACCIONES_DE_VERIFICACION_PARA_TERCEROS` (por ejemplo `cortada: "verificar-cadena-cortada"`) y `contar` la suma a las llamadas, junto con `aceptada` y `rechazada`; el comentario de `TOPE_DE_VERIFICACION_PARA_TERCEROS` y el de `ACCIONES_DE_VERIFICACION_PARA_TERCEROS` lo dicen. El detalle es `{ autoridad, motivo: "tiempo agotado" }`, sin datos de la cadena (ni secuencias, ni huellas, ni el `hasta` pedido). Si al tomar el candado el actor ya está en el tope, se audita el 429 como hoy (una vez por ventana) en lugar del corte.
- **Error del corte.** Después de confirmar el registro, lanza un `ErrorDeDominio` 503 (por ejemplo `codigo: "verificacion-cortada"`), sin detalle de la base, que la API responde como `application/problem+json`. Si auditar el corte falla, se lanza ese fallo (el pedido no se responde como cortado sin registro).
- Tests en `src/terceros.test.ts`, con REQ-PLA-003 en el título, contra PostgreSQL como `crm_app`, con un pool cuyo `transaction_timeout` (en `options: "-c transaction_timeout=…"`) corta un recorrido con `{ lote: 1 }` sobre una cadena larga: el pedido lanza el 503; el registro del corte se lee con otra conexión, con la acción y el detalle exactos; no queda un `verificar-cadena` de ese pedido; con cortes hasta el tope, el pedido siguiente da 429; dos copias independientes de `verificarParaTerceros` (como en T1-256) que se cortan en paralelo para el mismo usuario a una llamada del tope no dejan más registros que cuentan que el tope. El mismo test con `statement_timeout` también da el 503 auditado.
- `SPEC.md` del paquete describe el corte. Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR de T1-264 (2026-12-10), hallazgo sobre T1-257: el registro del corte no contaba para el tope y no tomaba el candado.
- REQ-PLA-003; técnico 9.1.4, 9.2.5 y 10.2; contrato 24.3.3.
- Verificado contra `origin/tarea/T1-212` (`a6277eb`): `plataforma/auditoria/src/terceros.ts` (`verificarParaTerceros`, `contar`, `ACCIONES_DE_VERIFICACION_PARA_TERCEROS`, `enColaDelUsuario`, `conTurno`); `docker-compose.yml` (`postgis/postgis:17-3.5`); `@types/pg` (`PoolConfig` tiene `statement_timeout` y `options`, no `transaction_timeout`).

## Notas

- Creada por T1-264 (2026-12-10). Humana: `plataforma/auditoria` siempre lo es, y depende de T1-212 (humana). T1-257 depende de esta.
- Toca las mismas funciones que T1-256 (`verificarParaTerceros`, `contar`): la que se tome segunda rebasa sobre la otra. No cambia la regla de T1-256 sobre el orden del 403 y el 422.
- El mecanismo del tope (`transaction_timeout` en el pool) lo pone la composición (T1-257); esta tarea solo reconoce el corte, lo audita y lo cuenta.
