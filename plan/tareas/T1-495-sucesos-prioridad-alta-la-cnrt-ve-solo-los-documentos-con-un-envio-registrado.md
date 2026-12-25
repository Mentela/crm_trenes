---
id: T1-495
titulo: Sucesos: prioridad alta: la CNRT ve solo los documentos con un envío registrado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-474]
requisitos: [REQ-SUC-014, REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Hoy la CNRT ve y baja un documento apenas se emite, aunque nadie registró todavía que se envió (`exigirLectura`, en `documentosALaCnrt.ts`; viene de T1-72). Puede leer un corte que después se descarta. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- La CNRT y los demás roles externos ven y bajan solo los documentos con algún envío registrado, también si ese envío se anuló después.
- Un documento emitido y sin envío no figura en sus listados. Pedido por su id, responde igual que uno que no existe.
- El concesionario lo sigue viendo desde que se emite.
- Si un assert existente fija que la CNRT lo ve apenas emitido, se nombra en la PR con el motivo del cambio.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; REQ-SUC-014 y REQ-SUC-018.

## Notas

- **Sensible, prioridad alta:** cambia qué ve la autoridad.
- Pedida por la sesión de revisión en la PR #505, 2026-12-25.
