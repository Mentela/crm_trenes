---
id: T1-650
titulo: API: el test de punta a punta de la exportación levanta el worker con su máquina y su carpeta
etapa: 1
modulo: apps/api
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

[T1-427](T1-427-worker-un-resto-de-exportacion-que-no-se-puede-borrar-le-llega-a-una-persona.md) hace obligatorias en producción dos variables del worker: `WORKER_MAQUINA`, el nombre de la máquina, y `WORKER_CARPETA_DEL_DISCO`, la carpeta donde guarda el id de su disco. `exportacionDePuntaAPunta.test.ts` levanta el worker real en modo producción: sin ellas no arrancaría. Se suman antes, en una PR propia, para que cada PR toque un solo módulo.

## Criterio de aceptación

- La preparación de `apps/api/src/exportacionDePuntaAPunta.test.ts` suma solo esas dos variables. No cambia ningún assert, plazo ni otro dato.
- Los valores son de la prueba: un nombre inventado, y una carpeta temporal propia, en el mismo disco que la de los restos y fuera de ella, que se borra al terminar.
- Hoy el worker no las lee: el test da lo mismo con y sin ellas. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md)

## Notas

- T1-427 (PR #649) la espera. Después de integrarla, esa PR no toca nada de `apps/api`.
- Decidida por la sesión de revisión, 2026-12-30.
- **Qué cambió:** la preparación de `exportacionDePuntaAPunta.test.ts` suma las dos variables, y la limpieza borra también esa carpeta. No cambió ningún assert, plazo ni otro dato.
- **Comprobado:** el archivo pasa entero, igual que antes del cambio. Hoy el worker no lee las variables, así que no crea la carpeta.
