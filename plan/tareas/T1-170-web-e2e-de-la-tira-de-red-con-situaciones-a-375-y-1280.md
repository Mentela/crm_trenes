---
id: T1-170
titulo: Web: la API falsa del e2e atiende las situaciones de red y el e2e recorre la tira a 375 y 1280 px
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-169]
requisitos: []
requiere_humano: false
---

## Objetivo

El journey de red (`apps/web/e2e/red.spec.ts`) recorre hoy la tira en estado de error: la API falsa (`apps/web/e2e/api-red-falsa.ts`) no atiende `GET /red/situaciones`, que sumó T1-101, y la tira muestra «No pudimos traer la situación de los tramos». El e2e pasa, pero no cubre la tira con situación.

## Criterio de aceptación

- `api-red-falsa.ts` atiende `GET /red/situaciones?fecha&ramal` con la forma de `situacionesDelRamal` (`modulos/red-ferroviaria/src/http/esquemas.ts`): `{ fecha, ramal, situaciones }`, con datos de prueba coherentes con los tramos que ya sirve.
- `red.spec.ts` recorre la tira con situación a 375 × 812 y a 1280 × 800 px, con un ramal de prueba con tramos cortos (de menos de 100 m) y un hueco:
  - la página no tiene scroll horizontal (la tira se desplaza dentro de su caja), los botones de los tramos no se superponen y en el teléfono miden al menos 44 × 44 px (área táctil);
  - el foco vuelve al tramo al cerrar la ficha, también después de cambiar la fecha con la ficha abierta (T1-169);
  - reintento de la situación: `page.route` hace fallar una vez `GET /red/situaciones`, la tira se dibuja con «situación no disponible» y el reintento la trae;
  - reintento del dibujo del mapa: `page.route` bloquea una vez el chunk del dibujo y el «Reintentar» lo vuelve a pedir y dibuja (T1-169);
  - axe sin violaciones en los dos anchos.
- Ningún assert existente de `red.spec.ts` se afloja. `pnpm --filter @crm/web e2e` y `pnpm verificar` pasan.

## Fuentes

- Notas de T1-101 («Pendiente fuera del módulo»); revisión de la tanda que integró la PR #181, 2026-12-01.
- WCAG 2.2: 1.4.10 (reflujo), 2.4.3 (orden del foco) y 2.5.8 (tamaño del objetivo); estándar de UI de Delta 4C.

## Notas

- Creada por T1-165 (2026-12-01). Depende de T1-169 por el foco tras cambiar la fecha y el reintento real del chunk del mapa: sin eso, esos dos pasos del e2e fallan.
- T1-101 lo comprobó con un spec temporal a 375 y 1280 px; esta tarea lo deja fijo en el journey.
- Plan (2026-12-09, agente autónomo): todo en `apps/web/e2e`. (1) `api-red-falsa.ts`: los tramos de cada ramal salen de una sola tabla sintética, de la que se arman `GET /red/tramos`, `GET /red/situaciones` (nuevo, con la forma de `situacionesDelRamal`), la ficha y la capa; un ramal C6 de Belgrano con tramos de 60 y 80 m y un hueco del km 8,140 al 10,000, que se suma solo con `conRamalDeTramosCortos()` para no cambiar las opciones del selector ni la capa que ven los otros journeys. (2) `red.spec.ts`: tres tests nuevos que corren en los dos proyectos (375 × 812 y 1280 × 800).
- Hecho (2026-12-09):
  - La API de prueba atiende `GET /red/situaciones?fecha&ramal`: C3 y U1 en operación, F1 sin operación (lo mismo que ya decía la capa con `operativo: false`), y en C6 en operación, a la demanda, sin operación y el último tramo sin situación registrada (no aparece en la respuesta). La ficha toma el tramo y la situación de la misma tabla. Con esto el journey existente de la tira ya no la recorre en estado de error.
  - Test «la tira de un ramal con tramos cortos y un hueco…»: nombres de los cuatro botones con su situación, leyenda, pedidos con fecha y ramal; sin scroll horizontal en la página; botones sin superponerse y de al menos 44 × 44 px en el teléfono; foco al tramo al cerrar la ficha, y también tras cambiar la fecha con la ficha abierta (el botón final es el de la tira redibujada: se marca el anterior con un atributo y se comprueba que el enfocado no lo tiene); axe.
  - Test «sin la situación de los tramos…»: `page.route` hace fallar `GET /red/situaciones` del C6 hasta el reintento. Una sola falla no alcanza: la consulta tiene `retry: 1` (`apps/web/src/main.tsx`) y el reintento automático la traería sin mostrar el error; por eso falla mientras una bandera está prendida y se apaga antes de «Reintentar». La tira se dibuja con «situación no disponible» en los cuatro tramos y el reintento trae la situación.
  - Test «si el archivo del dibujo del mapa no llega…»: `page.route` corta el primer pedido de `DibujoDelMapa`; «Reintentar» lo pide con `?reintento=1` y el mapa se dibuja. Confirma en el navegador lo que T1-169 dejó sin probar: Vite en desarrollo sirve `DibujoDelMapa.tsx?reintento=1` transformado.
  - Ningún assert existente cambió. La revisión se hizo siguiendo los roles de revisor de delta4c-dev sin subagentes (esta sesión no tiene herramienta para lanzarlos); solo cambia código de e2e, sin pantallas ni rutas.
