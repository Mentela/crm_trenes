---
id: T1-407
titulo: Web: el e2e del tablero recorre el filtro de investigación
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-384]
requisitos: []
requiere_humano: false
---

## Objetivo

La API falsa del e2e no devuelve `investigacion` ([T1-384](T1-384-sucesos-la-investigacion-del-suceso-es-un-dato-aparte-de-su-estado.md)), así que en los recorridos se lee «Investigación sin datos» y nadie prueba el filtro.

## Criterio de aceptación

- `e2e/api-sucesos-falsa.ts` devuelve `investigacion` y filtra por ella, como la API.
- El recorrido del tablero filtra por investigación, ve el resultado, lo limpia y entra al detalle, en escritorio y en 375 px, sin violaciones de axe.
- `pnpm verificar` en verde. E2e en verde.

## Notas

- Solo cambia tests y su API falsa. Seguimiento de la PR #425.
