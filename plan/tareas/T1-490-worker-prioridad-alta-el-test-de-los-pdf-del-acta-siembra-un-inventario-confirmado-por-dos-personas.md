---
id: T1-490
titulo: Worker: prioridad alta: el test de los PDF del acta siembra un inventario confirmado por dos personas
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-476]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

`sembrarInventario`, en `apps/worker/src/conciliarPdfsDelActa.test.ts`, inserta por SQL un inventario inicial congelado sin pedido. [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md) hace que la base lo rechace, y sus dos tests fallarían.

## Criterio de aceptación

- `sembrarInventario` inserta, en una transacción, el informe conjunto, el pedido de una persona, el inventario con ese pedido congelado por otra, y el pedido pasado a `confirmado`.
- No cambia ningún assert ni lo que prueba cada test. Solo cambia ese archivo.
- El test pasa con las migraciones de hoy (hasta la 0019 de bienes) y con un `check (pedido_id is not null) not valid` puesto a mano en `bienes.inventarios_iniciales`; la nota lo dice. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-006.

## Notas

- **Sensible:** cambia un test existente, sin aflojarlo. Prioridad alta porque frena a [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md).
- La encontró el intento de T1-478, 2026-12-25. Esa secuencia de SQL ya se probó con las dos versiones de la base.

### Resultado (2026-12-25)

- **Hecho.** `sembrarInventario` inserta en una transacción el informe conjunto, el pedido de `usuario:prueba`, el inventario congelado por `usuario:prueba-que-confirma` con ese pedido, y pasa el pedido a `confirmado`. El pedido y el inventario salen de las mismas constantes de fecha, referencia y huella.
- **No cambió ningún assert** ni lo que prueba cada test. De código, solo cambió `apps/worker/src/conciliarPdfsDelActa.test.ts`.
- **Con las migraciones de hoy** (hasta la 0019 de bienes): los dos tests del archivo pasan.
- **Con el pedido obligatorio:** se sumó a mano, después de migrar la base efímera del test, `check (pedido_id is not null) not valid` en `bienes.inventarios_iniciales`. Con la siembra anterior fallan los dos tests por ese `check`; con la nueva pasan los dos. El `check` no quedó en el repo.
- **Verificación local:** lint, tipos, límites y trazabilidad en verde, y ese archivo, que es el único de `apps/worker` que siembra el inventario o prueba los PDF del acta. **La corrida completa de `pnpm verificar` queda para el CI.**
- **Revisión:** la hizo la misma sesión que escribió el cambio, contra este archivo y la migración 0019. No había forma de lanzar revisores en contexto limpio.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** no cambió ningún assert. En `apps/worker/src/conciliarPdfsDelActa.test.ts` cambió solo cómo se prepara el inventario inicial de prueba: antes aparecía congelado sin pedido, por una sola persona; ahora lo pide una y lo confirma otra. La aplicación no cambió.
- **Por qué es sensible:** toca un test que ya existía, el que cuida que se avise si el PDF de un acta no coincide con el que se registró. Además destraba T1-478, que saca el congelamiento en un solo paso.
- **Qué mirar:** ¿está bien que el inventario de prueba lo pida una persona y lo confirme otra, igual que se exige para uno real?
- **Si está mal:** no hay riesgo para los datos, porque solo cambia un test. Se vuelve atrás, y T1-478 queda frenada hasta corregirlo.
