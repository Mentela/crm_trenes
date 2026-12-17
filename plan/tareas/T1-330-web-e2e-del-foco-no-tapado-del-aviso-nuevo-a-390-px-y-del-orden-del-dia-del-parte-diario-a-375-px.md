---
id: T1-330
titulo: Web: e2e del foco no tapado del aviso nuevo a 390 px y del orden del día del parte diario a 375 px
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-105, T1-154]
requisitos: [REQ-SUC-001, REQ-SUC-018]
requiere_humano: false
---

## Objetivo

Seguimiento de las PR #340 (T1-105) y #344 (T1-154), integradas en `desarrollo` (`3b998d9` y `60d08e7`). Las dos dejaron fuera de su alcance un e2e en `apps/web/e2e`, que es otro paquete:

- T1-105 pedía un «test e2e o de componente que enfoca el último campo en 390 px y comprueba que queda visible» (WCAG 2.4.11). Lo cubre solo `modulos/sucesos/src/web/estilos.test.ts:19`, que lee la hoja y comprueba que `.sucesos-aviso__acciones` no es `sticky` ni fija; nada lo mide en un navegador (Notas de T1-105, «Pasan a otras tareas»).
- T1-154 dejó el orden visual del día del parte diario igual al del DOM en cualquier ancho (`sucesos-parte__dia` y `sucesos-parte__campo-dia` en `modulos/sucesos/src/web/parte.css`, sin `order`) y lo probó con un test de componente que lee las hojas; «un e2e propio del orden iría en `apps/web/e2e`» (Notas de T1-154).

## Criterio de aceptación

- **Aviso nuevo a 390 px (WCAG 2.4.11 y 2.4.3).** En `apps/web/e2e/sucesos.spec.ts` (o un archivo nuevo junto a él), con la API falsa de sucesos (`apps/web/e2e/api-sucesos-falsa.ts`) y la ventana en 390 × 844 con `page.setViewportSize` dentro del test (sin tocar `playwright.config.ts`, que es archivo de control): se abre el aviso nuevo, se enfoca con el teclado el último control del formulario antes de la barra de acciones y el último control de la página, y para cada uno se comprueba que su caja queda entera dentro de la ventana (`getBoundingClientRect` contra `innerHeight` e `innerWidth`) y que ningún otro elemento lo tapa (`document.elementFromPoint` en el centro de la caja devuelve el control o un descendiente). También que después de «Cargar otro aviso» el foco no queda en el `body`. Título con `REQ-SUC-001`.
- **Orden del día del parte diario a 375 px.** En el proyecto `movil-375` (o con `setViewportSize` a 375 px), en `/modulos/sucesos/parte-diario`: el orden visual de «Día anterior», el campo Día y «Día siguiente» (por la posición de sus cajas, de arriba abajo y de izquierda a derecha) es el mismo que el orden de Tab; y desde 640 px, los tres en una fila. Título con `REQ-SUC-018`.
- Las dos pruebas fallan si se vuelve a poner `position: sticky` en `.sucesos-aviso__acciones` o un `order` en el día del parte: la PR lo muestra probándolo a mano (sin dejar el cambio).
- `pnpm verificar` y `pnpm --filter @crm/web e2e` en verde.

## Fuentes

- Criterios y Notas de [T1-105](T1-105-sucesos-aviso-nuevo-accesible.md) (PR #340) y Notas de [T1-154](T1-154-sucesos-expediente-parte-y-registro-accesibles.md) (PR #344).
- WCAG 2.2: 2.4.3, 2.4.11 y 1.3.2; skill `delta4c-dev:e2e`.
- Código leído en `origin/desarrollo` (`60d08e7`): `apps/web/e2e/sucesos.spec.ts` (corre a 375 y 1280 px), `apps/web/playwright.config.ts` (proyectos `movil-375` y `escritorio-1280`), `modulos/sucesos/src/web/estilos.test.ts`, `sucesos.css` y `parte.css`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Automática:** solo suma e2e en `apps/web/e2e`. Van juntas porque las dos son e2e de pantallas de sucesos en el mismo archivo y la misma API falsa.
- Si alguna falla porque la pantalla no cumple, no se afloja: se anota y se abre una tarea de `modulos/sucesos`.
