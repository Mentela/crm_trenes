---
id: T1-470
titulo: Base: prioridad alta: una conexión que se corta en uso no tumba el proceso
etapa: 1
modulo: plataforma/db
estado: hecha
depende: []
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Si la base se reinicia o la red corta una conexión en medio de una transacción, `pg` emite `error` en ese cliente. `pg-pool` saca su oyente al entregarlo, Kysely no pone otro y `pool.on("error")` solo cubre las conexiones libres: Node termina el proceso por un evento sin atender. Se reprodujo con la lectura de la marca de la API y del worker; las demás transacciones usan el mismo `crearPool`. **Tiene que estar antes de producción.**

## Criterio de aceptación

- `crearPool` (`src/pool.ts`) atiende el `error` de cada conexión desde que se abre, también mientras está en uso. La consulta en curso ya se rechaza sola: no se tapa ningún error.
- Tests con un servidor que corta la conexión, con cierre normal y con reinicio, al empezar la transacción, en una consulta y al confirmarla. En cada caso la transacción se rechaza, el proceso sigue y el pool atiende la consulta siguiente. Vistos en rojo.
- Quien ya escucha `pool.on("error")` lo sigue recibiendo igual para las conexiones libres. Ninguna otra opción de `crearPool` cambia. `pnpm verificar` en verde.

## Fuentes

- Técnico 9.2.2 y 9.2.3 (funcionamiento 24 h); REQ-PLA-010.

## Notas

- **Sensible, prioridad alta:** lo usan la API, el worker y todos los módulos.
- Pedida por la sesión de revisión en la PR #473, 2026-12-25.
- **Hecha (2026-12-25) por el orquestador.** `crearPool` agrega un oyente de `error` a cada conexión cuando se abre (`pool.on("connect")`), que le dura toda la vida. No tapa nada: la consulta en curso y las siguientes de ese cliente se rechazan, y el pool lo descarta al devolverlo.
- **Tests** (`src/pool.test.ts`, nuevo): un intermediario corta la conexión con cierre normal y con reinicio, en el `begin`, en una consulta y en el `commit`; y la base termina la conexión entre dos consultas de una transacción. Los siete se vieron en rojo: el proceso habría terminado. El octavo ya pasaba: cuida que el corte de una conexión libre se siga avisando una sola vez por `pool.on("error")`.
- Un corte en el `commit` rechaza la transacción, pero la base puede haberla confirmado: ya era así, y quien reintenta tiene que contar con eso.
- **Sin cubrir:** un proceso que use `crearPool` y no escuche `pool.on("error")` todavía termina si se corta una conexión libre. La API y el worker lo escuchan. pg-boss usa su propio pool, que no pasa por `crearPool`.
- **Verificación:** `plataforma/db`, `plataforma/auditoria` y `plataforma/eventos`, 605 tests en verde; lint, tipos, límites y trazabilidad. La corrida completa queda para el CI. La escribió y la revisó la misma sesión: la revisión independiente es la de la sesión de revisión.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base. Es el más cercano: no hay un tema para la conexión a la base.
- **Prioridad:** alta
- **Qué cambió:** si la base se reinicia o la red corta una conexión en medio de una operación, esa operación falla y la API o el worker siguen atendiendo. Antes el proceso terminaba. Ningún assert existente cambió.
- **Por qué es sensible:** por ahí pasa toda escritura de la API, del worker y de los módulos, y el sistema tiene que funcionar las 24 horas (técnico 9.2.2 y 9.2.3).
- **Qué mirar:** en el ambiente de pruebas, reiniciar la base mientras se usa el sistema: ¿la operación en curso avisa el error y la siguiente funciona sin reiniciar la API ni el worker?
- **Si está mal:** el proceso termina con un corte, como antes, y lo tiene que volver a levantar el despliegue. Lo que estaba en una transacción sin confirmar se pierde entero, nunca a medias.
