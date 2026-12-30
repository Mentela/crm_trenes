---
id: T1-643
titulo: API: prioridad alta: prender el 503 del alcance del subcontratista y documentarlo en el OpenAPI
etapa: 1
modulo: apps/api
estado: bloqueada
depende: [T1-639]
requisitos: [REQ-RED-006]
requiere_humano: true
---

## Objetivo

[T1-639](T1-639-identidad-prioridad-alta-503-si-no-se-pudo-leer-el-alcance-de-un-subcontratista.md) deja en el plugin de identidad, apagado, el 503 para un subcontratista cuyos ramales no se pudieron leer. La API lo tiene que prender y anunciar.

## Criterio de aceptación

- `apps/api/src/composicion.ts` (`componerAsignacionesDeRed`) prende la opción. Con la base de la red caída, un subcontratista recibe 503 en el inventario de bienes, con `Retry-After` y sin ningún dato, y el concesionario sigue viendo todo (test REQ-RED-006).
- El OpenAPI documenta ese 503, con su código y `Retry-After`, en toda ruta con permiso y en ninguna pública. Si la ruta ya declara un 503 propio, quedan los dos motivos (tests).
- `apps/api/src/asignacionesDeRed.test.ts:149` pasa de esperar una lista vacía a esperar el 503. Va con el assert de antes y el de después: no se afloja, cambia la decisión. Sigue probando que no ve nada.
- Tests vistos en rojo antes. Los demás asserts no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-006; contrato 21.1 y 21.2; [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §4
- `apps/api/src/openapi.ts` (`transform`): donde se suman las respuestas comunes

## Notas

- **Bloqueada:** espera la misma decisión de Lorenzo que T1-639, porque cambia lo que decide el ADR 0009. Si contesta que no, se cierra sin cambios.
- **Orden:** entra después de T1-639. Hasta entonces nada cambia para el subcontratista. Si se aprueba, las dos van antes de producción.
- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final», también por el assert que cambia (tema 11).
