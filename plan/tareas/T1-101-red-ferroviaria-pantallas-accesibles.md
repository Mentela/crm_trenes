---
id: T1-101
titulo: Red ferroviaria: tira en lote, accesibilidad y estados de error de las pantallas de red
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-17]
requisitos: []
requiere_humano: false
---

## Objetivo

Dejar las pantallas de red (T1-16 y T1-17) listas para usar con ramales reales y con WCAG 2.2 AA, como pide el estándar de UI del repo.

## Criterio de aceptación

- La tira del ramal pide la situación de todos sus tramos en un solo pedido (ruta o parámetro que usa `situacionesALaFecha` en lote), no una ficha por tramo; si falla, la tira lo dice sin caerse entera.
- Cada situación de la tira se distingue por algo más que el color (patrón o borde propio). «Sin operación» y «sin circulación» no comparten estilo, y la leyenda usa las mismas muestras (WCAG 1.4.1).
- Al cerrar la ficha, el foco vuelve al elemento que la abrió (WCAG 2.4.3). La ficha se cierra o se recarga cuando cambian la fecha o el ramal.
- Los botones de tramo y de km tienen el área táctil del design system (`--area-tactil`) en pantallas táctiles. Los tramos cortos no se superponen ni se salen de la tira, y no hay scroll horizontal a 375 px (e2e).
- El «Reintentar» del mapa vuelve a cargar el dibujo de verdad. En el informe de carga, si falla «Ver más importaciones» no se pierden las filas ya cargadas. La huella completa se puede leer y copiar con teclado.
- El radio de cercanía de la tira cubre el ramal entero, o la pantalla avisa que el listado está incompleto.

## Fuentes

- `docs/arquitectura.md` (UI) y la skill delta4c-dev:ui
- Revisión de las PR #109 y #111

## Notas

- Creada por T1-97 (2026-11-28), con los seguimientos de la revisión de la etapa 1 que el dueño mandó resolver ateniéndose al pliego.

### Plan (2026-12-01)

1. API: `GET /red/situaciones?fecha&ramal` (`situacionesDelUsuario` en `aplicacion/lecturas.ts`), que usa `situacionesALaFecha` en lote para los tramos del ramal a la fecha, sin el cambio (trae el autor) y con el mismo alcance que `/red/tramos` (404 fuera de alcance). Test contra la base en `http/rutas.test.ts`.
2. Modelo (`web/modelo.ts`): `situacionesPorTramo`, la clave `situacion-no-disponible` (la API no respondió: no se afirma «sin situación»), `cercaniaDelRamal` (radio en metros enteros que cubre los dos extremos; si pasa los 1.000 km de la ficha, `completa: false`), segmentos de la tira (una columna por tramo o hueco, con su peso en km; tramos que se pisan no se dibujan encima) y `kmEnElTramo`.
3. Tira: dos consultas (tramos + cercanos, y situaciones); si falla la situación, la tira se dibuja con «situación no disponible» y un `EstadoError` con reintento. Grilla con `minmax(var(--red-tramo-minimo), <peso>fr)` por tramo; `--red-tramo-minimo` es `--area-tactil` en `(pointer: coarse), (max-width: 959px)`. Cada situación con forma propia (lleno, rayado a 45° o 135°, segmentado, hueco con borde fino, grueso o punteado) y la leyenda con las mismas clases. Foco de vuelta a quien abrió la ficha; la ficha sigue a la fecha (sin robar el foco) y se cierra al cambiar de ramal. Aviso `role="note"` si lo cercano no cubre el ramal.
4. Mapa: el `lazy` del dibujo se recrea en cada «Reintentar». Carga: con `isFetchNextPageError` las filas quedan y el reintento pide solo esa página. Informe: la huella entera en un campo de solo lectura que se selecciona al llegar con Tab, con botón «Copiar» y aviso.

### Hecho

- Todo lo del plan, con tests primero: `http/rutas.test.ts` (GET /red/situaciones), `web/modelo.test.ts`, `web/Tira.test.tsx`, `web/estilos.test.ts` (forma única por situación y área táctil en red.css), `web/MapaReintento.test.tsx`, `web/Carga.test.tsx` e `web/InformeDeImportacion.test.tsx`.
- Dos asserts existentes cambiaron porque cambió lo que se pide: en `Tira.test.tsx` el tramo se ubica por `--columna` (grilla) y no por `--desde`; en `InformeDeImportacion.test.tsx` la huella ya no es «aaaaaaaaaaaa…» sino el valor entero del campo (se agregó el assert del valor completo).
- `docs/arquitectura.md`: patrón «pantalla que se degrada por partes».
- Los requisitos citados (REQ-RED-001, 004, 005, 024 y 035) ya estaban `hecho`; la tarea no tiene requisitos propios.
- Con muchos tramos en un teléfono, 44 px por tramo puede no entrar en el ancho: la tira se desplaza dentro de su caja (`overflow-x: auto`) y la página no tiene scroll horizontal. Comprobado en Playwright a 375 y 1280 px con un spec temporal (8 tramos, tres de menos de 100 m, un hueco): sin scroll de página, botones sin superponerse y de 44 × 44 px en el teléfono, foco de vuelta al tramo, reintento de la situación y axe sin violaciones.

### Pendiente fuera del módulo

- `apps/web/e2e/api-red-falsa.ts` no atiende `GET /red/situaciones`: en el journey de `red.spec.ts` la tira muestra ahora «No pudimos traer la situación de los tramos» (el e2e pasa, pero no cubre la tira con situación). Hace falta una tarea de `apps/web` que sume la ruta a la API falsa y pase al e2e el caso de la tira (tramos cortos sin scroll a 375 px, foco al cerrar la ficha, reintento de la situación). No se tocó por estar fuera del alcance de esta tarea.
- La revisión se hizo sobre el diff sin subagentes (la sesión no tiene herramienta para lanzarlos).
