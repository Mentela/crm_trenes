---
id: T1-179
titulo: Ambiente: el filtro de pedidos vencidos lee los plazos y la página en una misma foto de la base
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

T1-163 (PR #194) resolvió el filtro `vencido` de `listarPedidos` (`src/aplicacion/pedidos.ts`) en SQL, pero en dos consultas sin una foto común de la base: primero trae los plazos distintos de los pedidos sin respuesta y calcula sus límites, después filtra la página contra esos límites. Si entre las dos se da de alta un pedido con un plazo que no estaba, `vencido=false` lo devuelve aunque esté vencido y `vencido=true` no lo devuelve (lo dicen las Notas de T1-163, «Límite conocido»). Las respuestas y los documentos de la página también se leen aparte, así que el reloj que se devuelve puede no coincidir con el filtro. Lo marcó la revisión de la PR #194 (bajo).

## Criterio de aceptación

- Se elige y se escribe en Notas una de estas, o una equivalente:
  - las consultas de `listarPedidos` (plazos, página, respuestas y documentos) corren en una transacción de solo lectura `repeatable read`, con una sola foto de la base; o
  - un pedido cuyo plazo no está en los límites calculados se trata como indeterminado: no sale en `vencido=true` ni en `vencido=false` de esa página, y el resultado lo dice (sin afirmar que no venció).
- Test de integración: un pedido con un plazo nuevo que se da de alta entre la consulta de plazos y la de la página (con un gancho de prueba o una conexión aparte) no sale como «no vencido» si está vencido; los tests de T1-163 (`src/http/comunicaciones.test.ts` y `src/dominio/pedidos.test.ts`) siguen pasando sin cambios.
- Sin cambios en el contrato HTTP salvo lo que pida la opción elegida, documentado en el esquema.

## Fuentes

- Revisión de la PR #194 (T1-163), tanda del 2026-12-01: hallazgo bajo; Notas de T1-163.
- Contrato 19.5.1 y 19.6.8; anexo IV 5.5 (plazos de los pedidos de información, como en T1-134); estándar de paginación y transacciones de `delta4c-dev:api`.

## Notas

- Creada por T1-174 (2026-12-01).
- Opción elegida (2026-12-01): la primera. `listarPedidos` corre los plazos, la página, las respuestas y los documentos en una transacción de solo lectura `repeatable read` (una sola foto de la base; el patrón ya estaba en `plataforma/db/src/exportacion.ts`, así que no es una decisión de arquitectura nueva). Las respuestas y los documentos se leen una tras otra porque la transacción tiene una sola conexión. Sin cambios en el contrato HTTP ni en el esquema: un alta posterior a la foto simplemente no figura en esa página y sale en la próxima lectura.
- Test: `src/http/pedidosEnUnaFoto.test.ts`, con un plugin de Kysely sobre las dependencias que, apenas vuelve la consulta de plazos (la única `select distinct` del listado), da de alta por otra conexión un pedido vencido con un plazo nuevo. Antes del cambio salía en `vencido=false` (el test fallaba); ahora no figura en esa página y la lectura siguiente lo da vencido. Los tests de T1-163 (`src/http/comunicaciones.test.ts`, `src/dominio/pedidos.test.ts`) pasan sin cambios.
- Sin requisitos propios (`requisitos: []`); los tests nombran REQ-AMB-017, que ya estaba hecho.
