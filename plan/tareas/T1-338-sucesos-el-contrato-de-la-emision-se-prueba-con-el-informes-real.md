---
id: T1-338
titulo: Sucesos: el contrato de la emisión del estado de situación se prueba con el @crm/informes real
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-143, T1-337]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

Cerrar la cobertura con el `@crm/informes` real de los dos caminos de `emitirConRegistro` (`modulos/sucesos/src/aplicacion/`): T1-337 deja el respaldo (sin `alRegistrar`) probado con el real envuelto; esta tarea suma el camino del contrato de T1-144 con el real completo, una vez que T1-143 lo implemente. Pedido de la sesión de revisión sobre la PR #354, 2026-12-16, por delegación de Lorenzo.

## Criterio de aceptación

- Test nuevo en `modulos/sucesos/src/aplicacion/emisionTransaccional.test.ts`, con `REQ-SUC-034` en el título, que use el `@crm/informes` real **sin envolver** (con `alRegistrar`): si la auditoría o la publicación fallan (mismo trigger de prueba que el caso del respaldo), la emisión se rechaza y **no queda** fila en `informes.emitidos`, ni auditoría ni evento; la reemisión del mismo corte, ya sin la falla, es `nuevo: true` y audita y publica exactamente una vez.
- Otro caso del mismo describe: la emisión nueva con el real devuelve `registradoEnTransaccion: true`, y la repetida, `nuevo: false` sin volver a auditar ni publicar.
- Sin cambiar títulos ni asserts de tests existentes (los de T1-337 incluidos).
- `pnpm verificar` en verde.

## Fuentes

- Sesión de revisión, PR #354 (T1-143), 2026-12-16.
- REQ-SUC-034; contrato de T1-144 (ADR 0012).

## Notas

- Creada por la sesión principal (2026-12-16). Humana porque depende de T1-143, que es humana (una automática no depende de una humana).
