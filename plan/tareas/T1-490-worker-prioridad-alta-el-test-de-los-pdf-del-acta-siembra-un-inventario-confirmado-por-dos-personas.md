---
id: T1-490
titulo: Worker: prioridad alta: el test de los PDF del acta siembra un inventario confirmado por dos personas
etapa: 1
modulo: apps/worker
estado: lista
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
