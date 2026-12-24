---
id: T1-430
titulo: API: la prueba de la exportación arranca el worker con la marca de producción
etapa: 1
modulo: apps/api
estado: hecha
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
- **Hecho (2026-12-24):** el test marca su base con `marcarBase`, el SQL de `apps/api/README.md`, antes de levantar el worker. Ningún assert cambió. El worker todavía no exige la marca: eso es T1-386.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** la prueba de la exportación completa marca su base como de producción antes de arrancar el worker, igual que lo hace el despliegue. Es solo preparación del test: ningún assert ni código de la aplicación cambia.
- **Por qué es sensible:** la tarea está marcada como humana porque de ella depende T1-386, que cambia el arranque en producción.
- **Qué mirar:** ¿la base del test se marca con el mismo SQL que documenta `apps/api/README.md`?
- **Si está mal:** se quita la línea del test; la aplicación no se ve afectada.
