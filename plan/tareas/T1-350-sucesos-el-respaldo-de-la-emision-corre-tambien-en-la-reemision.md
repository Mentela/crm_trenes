---
id: T1-350
titulo: Sucesos: el respaldo de la emisión de informes corre también cuando la emisión devuelve un informe ya registrado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-143]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #365 (T1-143), 2026-12-17, hallazgo sobre la auditoría. Con T1-143, `@crm/informes` devuelve en la reemisión de un informe ya registrado `resultado(existente, false)` con `registradoEnTransaccion: true` (`plataforma/informes/src/informes.ts`, cerca de `:151-155` en la rama de T1-143), pero sin correr `alRegistrar`. `emitirConRegistro` (`modulos/sucesos/src/aplicacion/informes.ts:76`) ve `registradoEnTransaccion` y se saltea el respaldo que audita y publica.

Así, un informe registrado antes de T1-143 (cuando la auditoría podía fallar después de registrar) y nunca auditado queda sin auditoría ni evento aunque se lo vuelva a emitir.

## Criterio de aceptación

- `emitirConRegistro` corre el respaldo cuando la emisión devuelve `nuevo === false`, aunque `registradoEnTransaccion` sea `true`. El respaldo sigue siendo idempotente: si el informe ya tiene su auditoría y su evento, no los repite (una auditoría y un evento por informe).
- Alternativa, si se elige y se anota por qué en Notas: una migración de backfill que audite y publique los informes registrados sin auditoría.
- Tests `REQ-SUC-034` nuevos, contra PostgreSQL real:
  - un informe registrado sin auditoría ni evento (cargado a mano en el test) queda con una auditoría y un evento al reemitirlo;
  - reemitir un informe que ya los tiene no suma otra auditoría ni otro evento.
- Sin cambiar asserts de tests existentes. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #365 (T1-143), 2026-12-17.
- Pliego: REQ-SUC-034, como T1-143.
- Código leído en la rama `tarea/T1-143` (`64f5fe1`): `plataforma/informes/src/informes.ts`; en `desarrollo`: `modulos/sucesos/src/aplicacion/informes.ts`.

## Notas

- Creada el 2026-12-17 por [T1-348](T1-348-plan-seguimientos-de-las-pr-363-a-371.md).
- **Humana:** depende de T1-143, que es humana, y toca la auditoría. Puede ir junto con T1-338 si esa tarea se toma antes.
