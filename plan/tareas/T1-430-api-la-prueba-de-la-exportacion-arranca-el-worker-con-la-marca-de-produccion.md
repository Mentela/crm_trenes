---
id: T1-430
titulo: API: la prueba de la exportación arranca el worker con la marca de producción
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-402]
requisitos: []
requiere_humano: true
---

## Objetivo

`src/exportacionDePuntaAPunta.test.ts` arranca el worker real en modo producción sobre una base sin la marca `entorno=produccion`. Cuando entre [T1-386](T1-386-worker-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md), ese worker no va a arrancar y el test queda en rojo.

## Criterio de aceptación

- La base de ese test lleva la marca `produccion`, creada con el mismo SQL de `README.md` (`marcarBase`, en `src/pruebas.test-utils.ts`), antes de levantar el worker.
- Solo cambia la preparación: ningún assert se toca.
- `pnpm verificar` en verde.

## Notas

- **Humana** solo porque T1-386, que la espera, es humana y toca el arranque en producción.
- Salió de las Notas de T1-386: va antes, en su propia tarea.
