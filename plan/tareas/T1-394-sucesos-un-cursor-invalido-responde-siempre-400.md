---
id: T1-394
titulo: Sucesos: un cursor inválido responde siempre 400
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-155]
requisitos: []
requiere_humano: false
---

## Objetivo

Los listados del plan de respuesta (T1-155, PR #418) responden 422 a un cursor mal formado. El tablero, las evidencias, el parte y las lecturas de la red responden 400 con el mismo código, `cursor-invalido`. Se unifica en 400, que es lo que ya hace el resto.

## Criterio de aceptación

- Todas las rutas paginadas del módulo responden 400 `cursor-invalido`. Un test recorre cada una.
- OpenAPI y `SPEC.md` dicen 400. La web y su API de prueba no dependen del 422.
- `pnpm verificar` en verde.

## Notas

- Cambian los asserts que hoy esperan 422 en los listados de T1-155. La PR los lista.
- `modulos/red-ferroviaria` ya responde 400: no se toca.
- Los avisos de STC y de tráfico (T1-387 y T1-388) ya responden 400 `cursor-invalido`: tampoco se tocan.
