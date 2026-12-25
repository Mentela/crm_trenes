---
id: T1-454
titulo: API: prioridad alta: conectar el acta de la red con el inventario inicial de bienes
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-432, T1-440, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md) exporta el acta confirmada de la red y [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) la usa por un puerto, pero nadie la inyecta en la aplicación. [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md) conecta solo el otro sentido. Sin esto, bienes se puede congelar con otra acta que la de la red. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `apps/api/src/registro.ts` le pasa al plugin de bienes la lectura de `@crm/red-ferroviaria/consultas`.
- Con la aplicación armada: primero la red y después bienes, y al revés. Con la misma acta se congelan los dos; con otra fecha u otra referencia, el segundo responde 409 y no congela nada.
- Con la aplicación armada: las dos congelaciones a la vez con actas distintas dejan una sola, sin abrazo mortal.
- Si cambia lo que importa `composicion.ts`, la lista de `composicion.test.ts` sigue siendo exacta y la PR lo justifica. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24.
