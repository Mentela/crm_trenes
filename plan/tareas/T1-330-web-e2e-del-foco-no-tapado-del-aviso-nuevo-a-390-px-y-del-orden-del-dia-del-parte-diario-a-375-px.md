---
id: T1-330
titulo: Web: e2e del foco no tapado del aviso nuevo a 390 px y del orden del día del parte diario a 375 px
etapa: 1
modulo: apps/web
estado: hecha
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

### Plan y resultado (2026-12-16)

Plan: dos tests al final de `apps/web/e2e/sucesos.spec.ts` (usan su `ingresarComo` con la API falsa de sucesos; un archivo nuevo tendría que duplicar el arranque de la sesión), primero el test, después probar a mano que falla con la regresión, sin tocar la pantalla.

- **`REQ-SUC-001: a 390 px el teclado recorre el aviso nuevo…`** Con `page.setViewportSize(390 × 844)` (no se tocó `playwright.config.ts`) recorre el aviso nuevo con Tab desde arriba hasta la última parada de la página y mide cada parada en el navegador (`getBoundingClientRect` contra `innerWidth`/`innerHeight` y `document.elementFromPoint` en el centro). Nombra las dos paradas del criterio («11 Otra información útil» de la lista de los once, la última antes de «Registrar e informar», y «Sistema de diseño» del pie, la última de la página) y pide que estén enteras y sin tapar. Después de «Cargar otro aviso», el foco está en «Línea» (no en el body), entera y sin tapar. Corre en los dos proyectos.
  - Hallazgo al probar la regresión: con `position: sticky; bottom: 0` de vuelta en `.sucesos-aviso__acciones`, esas dos paradas **no** quedan tapadas (Chromium, al enfocar un control fuera de la ventana, lo centra). Lo que la barra pegada tapa son los controles que ya estaban en la ventana cerca del borde de abajo, donde Chromium no desplaza. Por eso el test también pide, para **cada** parada, el centro dentro de la ventana y sin nada encima (WCAG 2.4.11). Con la barra pegada falla con 8 controles tapados («Hora de conocimiento», «Interrumpe la circulación», «Incendio», «Destino», «Estado del tiempo»…). Para las paradas intermedias no se pide la caja entera: sin regresión, el borde de «Destino» queda a 0,34 px del fondo, porque Chromium no desplaza por una fracción de píxel (2.4.11, nivel AA, pide que no quede del todo tapado; la caja entera es 2.4.12, AAA). Las dos paradas que nombra el criterio sí tienen que estar enteras.
- **`REQ-SUC-018: el día del parte diario se ve en el mismo orden en que se recorre con Tab…`** Con la hora fija, entra al parte por las consultas del tablero, elige el día anterior (así «Día siguiente» se habilita y entra en el orden de Tab) y, a 375, 640 y 1280 px, compara el orden de Tab desde «Día anterior» hasta «Día siguiente» (el campo Día recorre día, mes y año sin cambiar de elemento) con el orden visual de las cajas (de arriba abajo y, en una fila, de izquierda a derecha). Desde 640 px pide que cada par se solape en vertical (los tres en una fila).
  - Regresión probada a mano: con `order: -1` en `.sucesos-parte__campo-dia` falla a 375 px («Día» antes de «Día anterior»); con `order: -1` en el último hijo de `.sucesos-parte__dia` desde 640 px falla a 640 px. Los cambios de CSS se descartaron.
- `REQ-SUC-018` queda `en-curso`: este e2e cubre solo el orden del día de la pantalla, no la obligación entera (armar y enviar el parte a la CNRT). `REQ-SUC-001` ya estaba `hecho`.
- No se tocó `tactil.spec.ts` (la sesión principal avisó que su línea 109 es inestable bajo carga).
- Revisión (`delta4c-dev:revision`, rol `revisor-codigo`): esta sesión no tenía herramienta de subagentes, así que el rol lo aplicó el mismo agente sobre el diff. Sin problemas de correctitud ni de requisitos. El pre-commit avisa de «asserts negados»: el único es `expect(caja).not.toBeNull()` sobre la caja medida, no sobre un locator.
- Verificación: `pnpm verificar` en verde (467 archivos, 5113 tests; límites y trazabilidad ok) y `pnpm --filter @crm/web e2e` en verde (166 tests). Una primera corrida de `verificar` falló porque el contenedor de PostgreSQL compartido se reinició a mitad de la corrida («the database system is shutting down»), sin relación con este cambio.

### Correcciones de la revisión (2026-12-16)

- **La parte «ni la cabecera» del título del test de 390 px no se ejercitaba** (hallazgos 0 y 1, el mismo). Con Tab hacia adelante, la cabecera pegada arriba (`.cabecera`, `position: sticky; top: 0` en `apps/web/src/shell/shell.css`) nunca tapa el foco, porque Chromium centra el control que sale por abajo. El título y los asserts del test existente quedaron como estaban. Se sumó un test aparte, `REQ-SUC-001: a 390 px el teclado recorre el aviso nuevo hacia atrás con Shift+Tab sin que la cabecera tape el control con foco`: enfoca «Registrar e informar» a 390 × 844 y retrocede con Shift+Tab hasta salir de la página, mide cada parada igual que el test de Tab y pide que ninguna quede tapada ni con el centro fuera de la ventana. También pide que el recorrido pase por «Destino» y tenga más de 20 paradas, para que no corte antes.
  - Antes del arreglo falla en los dos proyectos con 4 controles tapados: «“Magnitud: vagones afectados y posición” no aplica» (arriba 0, lo tapa el botón «Menú»), «Destino» (arriba 16) e «Incendio» (arriba 18), que tapa la cabecera, e «Interrumpe la circulación» (arriba 18, «Menú»).
- **Arreglo del defecto (WCAG 2.4.11)** en `apps/web/src/shell/shell.css`: `html { scroll-padding-top: calc(var(--alto-cabecera) + var(--esp-2)); }`. Así, el navegador deja el control al que se vuelve con Shift+Tab, o al que se salta por un ancla, debajo de la cabecera y no detrás. Queda en `apps/web` (el shell), así que no hizo falta otra tarea. Las pestañas pegadas (`.pestanas`, `top: var(--alto-cabecera)`) no están en el aviso nuevo; si hiciera falta compensarlas en otras pantallas, sería otra tarea.
- Verificación: el test nuevo y el de Tab, en verde en los dos proyectos (4 passed); `pnpm --filter @crm/web e2e` en verde (168 tests). `pnpm verificar`: lint, tipos, límites (23 paquetes) y trazabilidad en verde; en los tests, 3 fallidos y 46 archivos caídos, todos porque este entorno no tiene Docker ni `ARCHIVOS_S3_ENDPOINT` y no se puede levantar MinIO (`plataforma/archivos/src/pruebas.ts`). No tienen relación con este cambio. Los tests de `apps/web` corridos aparte: 31 archivos y 289 tests en verde.
