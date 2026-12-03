---
id: T1-134
titulo: Ambiente: estado, vencimiento y filtro de vencidos con el mismo cálculo del calendario inyectado
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-108]
requisitos: []
requiere_humano: false
---

## Objetivo

Desde T1-108, el calendario de hábiles administrativos se inyecta (`calendarioDe` en `src/aplicacion/comun.ts`). Lo marcó la revisión de la PR #148: el estado de un reloj sin envío se recalcula con ese calendario en cada lectura, pero `venceEn` y el filtro de vencidos usan el vencimiento guardado. Si se carga un asueto, la misma respuesta puede decir «vencido» con un `venceEn` que todavía no pasó, o al revés.

## Criterio de aceptación

- En los pedidos de la AC (`src/aplicacion/pedidos.ts`: `pedidoDe` y el filtro `vencido`) y en el aviso del pasivo detectado (`src/aplicacion/pasivosDetectados.ts`: `resumenDe`), el estado, `venceEn` y el filtro usan el mismo vencimiento:
  - el recalculado con el calendario inyectado mientras no hay envío;
  - el guardado al enviar, porque el trigger de la base lo congela.
- Test con un calendario inyectado que agrega un asueto después del alta: el estado, `venceEn` y el listado con `vencido=true` y `vencido=false` coinciden.

## Fuentes

- Revisión de la PR #148 (T1-108), 2026-11-30. Contrato 19.5.1 y 19.6.8; anexo IV 5.5.

## Notas

- Creada por T1-128 (2026-11-30).
- Plan (2026-12-01): 1) tests de integración primero, con un calendario inyectado que agrega un asueto después del alta; 2) un único cálculo del reloj por registro (`relojDe` en `pedidos.ts`, `relojDelAvisoDe` en `pasivosDetectados.ts`) del que salen el estado, `venceEn` y el filtro; 3) al enviar, guardar el vencimiento recalculado para que lo congele el trigger.
- Hecho (2026-12-01):
  - `pedidos.ts`: `relojDe` devuelve, sin respuesta, el vencimiento y el estado recalculados con `calendarioDe(deps)`; con respuesta, el `vence_en` guardado y el cumplimiento. `pedidoDe` recibe ese reloj. El filtro `vencido` de `listarPedidos` usa el mismo reloj: como el recalculado no está en SQL, recorre de a lotes de 200 por id (con `vencido=true` descarta los respondidos en la consulta) hasta juntar la página más uno, así la paginación por `despuesDe` no saltea ni repite.
  - `responderPedido` guarda en el pedido el vencimiento recalculado (el que se mostraba) antes de insertar la respuesta, y con él juzga `a_tiempo`: desde ahí el trigger `pedido_respondido_inmutable` lo congela y pedido y respuesta coinciden.
  - `pasivosDetectados.ts`: `resumenDe` usa `relojDelAvisoDe` (misma regla). `comunicarPasivoALaAc` guarda el vencimiento recalculado en `aviso_vence_en` antes de insertar la comunicación y arma la respuesta con la fila releída.
  - Tests en `src/http/comunicaciones.test.ts` (describe «estado, vencimiento y filtro de vencidos con el calendario de hábiles inyectado»): asueto que saca un pedido de vencido y al revés, respondido que no cambia con el calendario, paginación del filtro con límite 1, y el aviso del pasivo antes y después de comunicarlo.
- A considerar: el filtro `vencido=false` recorre todos los pedidos del alcance en el peor caso (lotes de 200); para el volumen de pedidos de la AC alcanza. La actualización del vencimiento al enviar no tiene un registro de auditoría propio: queda en el `venceEn` de la respuesta o la comunicación auditada.
- Revisión: no había herramienta de subagentes en la sesión; se hizo con los criterios de `revisor-codigo` y `revisor-seguridad` sobre el diff, sin hallazgos críticos ni altos.
