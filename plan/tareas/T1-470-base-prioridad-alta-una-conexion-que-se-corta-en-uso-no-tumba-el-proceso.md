---
id: T1-470
titulo: Base: prioridad alta: una conexión que se corta en uso no tumba el proceso
etapa: 1
modulo: plataforma/db
estado: lista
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
