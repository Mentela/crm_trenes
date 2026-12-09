---
id: T1-169
titulo: Red ferroviaria: foco al cerrar la ficha tras cambiar la fecha, reintento real del mapa y Copiar que vuelve a anunciar
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Tres ajustes de accesibilidad y de resiliencia de las pantallas de red que dejó la revisión de la tanda que integró T1-101 (PR #181): el foco no vuelve a su origen si la fecha cambió con la ficha abierta, el «Reintentar» del mapa no vuelve a pedir el archivo y «Copiar» no se anuncia la segunda vez.

## Criterio de aceptación

- **Foco al cerrar la ficha tras cambiar la fecha** (WCAG 2.4.3, orden del foco). Hoy `Tira.tsx` guarda en `origenDelFoco` el elemento que abrió la ficha; al cambiar la fecha, la tira se vuelve a dibujar con los datos nuevos, ese botón se desmonta y al cerrar la ficha `origen.isConnected` es falso: el foco cae al `body`. Pasa a: el origen se recuerda por algo estable (p. ej. un `data-` atributo con el tramo o la ubicación) y se busca al cerrar, o la tira conserva los datos anteriores mientras llegan los nuevos (`placeholderData: keepPreviousData`) para que el botón no se desmonte. Si el tramo ya no está a la fecha nueva, el foco va a la tira (su título o contenedor), nunca al `body`. Test en `Tira.test.tsx`: abrir la ficha, cambiar la fecha, cerrar y verificar `document.activeElement`.
- **Reintento real del dibujo del mapa.** `dibujoCargado` en `Mapa.tsx` crea un `lazy` nuevo por intento, pero `import("./DibujoDelMapa.tsx")` con la misma URL devuelve la misma promesa fallida en el navegador (el mapa de módulos guarda el error): el reintento no vuelve a pedir el archivo. Pasa a: el reintento pide una URL distinta (p. ej. un `import()` de `./DibujoDelMapa.tsx?reintento=n` con lo que el empaquetador permita, o la URL del chunk resuelta con un parámetro), o, si no se puede, el botón ofrece recargar la página y lo dice. Test en `MapaReintento.test.tsx` que verifica que el segundo intento hace un pedido nuevo (el e2e con `page.route` que falla una vez es de T1-170).
- **«Copiar» vuelve a anunciar.** En `InformeDeImportacion.tsx` el aviso `role="status"` queda con «Huella copiada» y un segundo clic no cambia el texto: el lector no lo vuelve a leer. Pasa a vaciar el aviso antes de escribirlo (en el siguiente cuadro), así cada clic se anuncia. Test en `InformeDeImportacion.test.tsx` con dos clics seguidos.
- Ningún test existente se edita para que pase. `pnpm verificar` pasa.

## Fuentes

- Revisión de la tanda que integró las PR #181 (T1-101), #182 (T1-130) y #183 (T1-127), 2026-12-01; Notas de T1-101.
- WCAG 2.2: 2.4.3 (orden del foco) y 4.1.3 (mensajes de estado); estándar de UI de Delta 4C (`/delta4c-dev:ui`).

## Notas

- Creada por T1-165 (2026-12-01). Pantallas: se hace con la skill `impeccable` y `/delta4c-dev:ui`, con e2e si toca `src/web` (T1-170 cubre el journey en `apps/web`).
- Plan (2026-12-09, agente autónomo): TDD por criterio, todo en `modulos/red-ferroviaria/src/web`. (1) Foco: clave estable `data-origen-de-ficha` en lo que abre la ficha y `devolverElFoco` al cerrar (mismo elemento → el de su clave → título del panel de la tira). Se descartó `keepPreviousData`: al cambiar de ramal mostraría la tira del ramal anterior con el nombre nuevo. (2) Mapa: el reintento pide el chunk con `?reintento=n`, tomando la URL del error del navegador. (3) Copiar: vaciar y reescribir en el cuadro siguiente.
- Hecho (2026-12-09):
  - Foco (WCAG 2.4.3): `Tira.tsx` guarda el origen con su clave (`tramo:<id>`, `marca:<clave>`, `ir-a-un-km:campo|boton`). Al cerrar, si el botón se desmontó porque la tira se redibujó a otra fecha, el foco va al que tiene la misma clave; si el tramo ya no rige o la tira todavía carga, al título «Ramal X» del panel de la tira (envuelto en `.red-tira__region`, `display: contents`, sin cambio visual). Cuatro tests nuevos en `Tira.test.tsx` (mismo tramo, km de la tabla, tramo que ya no está, cierre mientras carga).
  - Mapa: `reintentoDelDibujo.ts` (puro) saca del error la URL del chunk que falló (Chromium y Firefox la dicen; también en `cause`), solo si es un módulo JS del origen de la página o de los chunks, y le pone `?reintento=n`; `importarModulo.ts` la importa (archivo aparte para que el test registre la URL). Si el error no dice la URL (Safari, o un error al pintar), el primer reintento repite el `import()` de siempre; si vuelve a fallar sin URL, el estado de error ofrece «Recargar la página» y lo dice. Tests: `reintentoDelDibujo.test.ts` y tres nuevos en `MapaReintento.test.tsx` (URL nueva en el segundo intento, otra más en el tercero, recargar). Ese archivo ahora vacía el registro de módulos y vuelve a declarar el mock en cada test (el mock guarda el módulo ya entregado); el test existente no cambió.
  - Copiar (WCAG 4.1.3): `Huella` escribe enseguida un texto distinto del que hay; si es el mismo, vacía el aviso (con `flushSync`) y lo reescribe en el cuadro siguiente (`requestAnimationFrame`, cancelado al desmontar). Vaciar siempre hacía que el test existente leyera el aviso vacío. Test nuevo en `InformeDeImportacion.test.tsx` con dos clics seguidos.
  - Patrones nuevos anotados en `docs/arquitectura.md`.
  - Sin probar en el navegador: que Vite en desarrollo sirva `DibujoDelMapa.tsx?reintento=n` transformado (en el build el chunk es `.js` y la URL nueva va directo); lo cubre el e2e con `page.route` de T1-170.
  - La revisión se hizo siguiendo los roles de revisor de delta4c-dev sin subagentes (esta sesión no tiene herramienta para lanzarlos).
