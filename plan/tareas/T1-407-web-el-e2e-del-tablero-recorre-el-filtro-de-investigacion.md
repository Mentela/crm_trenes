---
id: T1-407
titulo: Web: el e2e del tablero recorre el filtro de investigación
etapa: 1
modulo: apps/web
estado: hecha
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
- La API falsa deduce la investigación de lo guardado, con la regla de `investigacionDelSuceso` (contrato 7.6.4.1 a 7.6.4.3): en curso con el informe interno abierto; concluida con él firmado y el expediente abierto. El test la carga con `abrirInvestigacion` y `firmarInvestigacion`. La devuelven el tablero y el detalle; el tablero filtra por ella y un valor fuera del catálogo es un 400, como en la API.
- Dos recorridos nuevos en `sucesos.spec.ts`: las tres situaciones, el filtro, «Todas» y el detalle; y el resultado vacío con «Ver todos los sucesos abiertos». Ningún test existente cambió.
- Límites: la API falsa no modela sucesos con operador ni el informe conjunto (técnico 8.3.6), y su regla es una copia que ningún test compara con la del módulo; la real se prueba en `modulos/sucesos/src/http/situacionDeInvestigacion.test.ts`.
