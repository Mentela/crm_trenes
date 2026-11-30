---
id: T1-134
titulo: Ambiente: estado, vencimiento y filtro de vencidos con el mismo cálculo del calendario inyectado
etapa: 1
modulo: modulos/ambiente
estado: lista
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
