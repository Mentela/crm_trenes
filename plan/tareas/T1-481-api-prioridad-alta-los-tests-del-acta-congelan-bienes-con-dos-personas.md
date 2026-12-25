---
id: T1-481
titulo: API: prioridad alta: los tests del acta congelan bienes con dos personas
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-454, T1-476]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Los tests de la aplicación armada congelan el inventario inicial de bienes con la ruta de un solo paso: `congelarBienes`, en `apps/api/src/actaDeTdPDeLaRed.test.ts`, y los que suma [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md). [T1-478](T1-478-bienes-prioridad-alta-sacar-el-congelamiento-del-inventario-inicial-en-un-solo-paso.md) saca esa ruta y los rompería.

## Criterio de aceptación

- Todos los tests de `apps/api` que congelan bienes lo hacen con el pedido de una persona y la confirmación de otra ([T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md)). Ninguno usa la ruta de un paso.
- Comprueban lo mismo que hoy, sin asserts más débiles, y la PR los lista uno por uno.
- Con la aplicación armada: quien pidió no puede confirmar, y con otra acta que la de la red responde 409 al pedir y al confirmar.
- `montar`, en `apps/api/src/actaDeLaRedEnBienes.test.ts`, cierra las aplicaciones y borra la base también si falla a mitad de camino.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** va en la cadena de la primera toma de posesión.
- Pedida por la sesión de revisión en la PR #484, 2026-12-25.
