---
id: T1-435
titulo: Red ferroviaria: dos correcciones a la vez responden bien y no se traban
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-004, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Dos correcciones simultáneas ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)) no duplican datos ni cruzan un límite, pero responden mal o se pueden trabar.

## Criterio de aceptación

- Dos correcciones de km de la misma estación a la vez: hoy la segunda recibe 422 «está dada de baja», que es falso (`src/aplicacion/correcciones.ts`). Tiene que aplicarse sobre la versión nueva o responder 409. Es la misma trampa que ya resuelve `desafectacion.ts`.
- Una corrección repetida a la vez (progresivas, atributos o datos sin dato) responde 409, y no 422.
- Correr un tramo mientras corre una importación del mismo ramal no termina en un abrazo mortal (40P01, error interno). Se dedujo del código: primero se reproduce.
- Los tests usan dos pedidos a la vez, con transacciones reales.
- Repetir el anexo 2 da el mismo informe también si, después de la primera importación, se vuelve a corregir el nombre de una estación que estaba en dos filas. Hoy cambia el detalle de la fila rechazada; no cambian el motivo, las cuentas ni los datos.
- `pnpm verificar` en verde.

## Fuentes

- REQ-RED-004 y REQ-RED-033.

## Notas

- **Sensible:** corrige el inventario de la concesión. Prioridad media.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24.
- La salida probable de los tres primeros es una sola: tomar `candadoDeImportacion` en `corregir`, antes de leer.
