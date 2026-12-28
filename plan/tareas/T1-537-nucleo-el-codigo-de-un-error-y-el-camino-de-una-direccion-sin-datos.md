---
id: T1-537
titulo: Núcleo: el código de un error y el camino de una dirección, sin datos
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-512, T1-527]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: false
---

## Objetivo

Dos reglas para no guardar datos de personas ya están escritas en un solo lugar cada una, y otros paquetes las necesitan sin poder importarlas: qué se puede guardar de un error (`apps/worker/src/codigoDelError.ts`, [T1-512](T1-512-worker-el-motivo-de-una-exportacion-fallida-no-lleva-el-mensaje-del-error.md)) y cómo se corta una dirección (`plataforma/identidad/src/direccion.ts`, [T1-527](T1-527-identidad-lo-que-sigue-al-camino-de-la-direccion-no-queda-en-la-auditoria.md)). Pasan a `plataforma/nucleo`.

## Criterio de aceptación

- `@crm/nucleo` ofrece las dos funciones, con el mismo resultado que hoy para las mismas entradas, y sus tests.
- **`apps/web` también usa `@crm/nucleo`**, y `codigoDelError` importa `node:dns` y `node:util`: va en una entrada aparte del paquete (por ejemplo `@crm/nucleo/errores-en-registros`) o sin esos módulos. La web compila igual que antes y no los lleva.
- La del camino saca el esquema, el servidor, el usuario, la clave y todo lo que sigue al primer «?» o «#», y no lanza.
- No cambia ningún otro paquete: los que las usan tienen su tarea. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- Prioridad media: la esperan T1-538 a T1-541.
- Acordada con la sesión de revisión en las PR #549 y #550, 2026-12-28.
