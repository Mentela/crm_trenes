---
id: T1-05
titulo: Red ferroviaria: importación de los listados de ramales con informe de carga idempotente y totales por línea
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-04]
requisitos: [REQ-RED-002, REQ-RED-004]
requiere_humano: false
---

## Objetivo

Importar los listados de ramales de las tres líneas a tramos, sin corregir nada en silencio. Deja armado el informe de carga que reutilizan las importaciones siguientes del módulo (atributos, estaciones, PaN, OdA).

## Criterio de aceptación

- Cada fila queda como un tramo con todos sus campos y su origen; la longitud es la diferencia de progresivas en valor absoluto y, si difiere de la impresa en más de 1 m, el tramo queda observado con las dos cifras.
- Los tramos de un ramal no se superponen y los huecos se listan con sus km; un tramo más allá de un límite (T1-04) se carga marcado «fuera de la concesión».
- Cada fila rechazada u observada queda en el informe con archivo, página, fila, motivo (sin ramal, longitud cero, progresiva inválida, duplicado, superposición, celda vacía obligatoria) y texto original.
- Importar dos veces el mismo archivo da el mismo informe y no duplica tramos.
- Los totales por línea (en operación, sin operación, km de ramal y km-vía) se calculan y se devuelven junto a los impresos.
- Los fixtures son extractos de los listados públicos del pliego; la carga de producción es un paso operativo aparte.
- Pasa REQ-RED-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- PBCP Belgrano anexo 1, p. 22; San Martín anexo 1, p. 24; Urquiza anexo 1, p. 21–22
- Hallazgos 09, 10, 12 y 13 en `docs/fuentes/hallazgos/`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-05): (1) lector genérico de planillas `;` con página y fila (`dominio/planilla.ts`) y entradas del informe de carga reutilizables (`dominio/informeDeCarga.ts`); (2) regla pura del listado de ramales (`dominio/listadoDeRamales.ts`): fila → tramo con lo impreso y lo calculado, rechazos y observaciones, huecos y totales; (3) migración `0005-importacion-de-listados.sql` (`importaciones` con huella e informe, `tramos_del_listado` único por línea, página y fila, inalterables); (4) caso de uso `importarListadoDeRamales` con candado por línea, rechazos que salen de la base, `registrarTramo` para lo concesionado y evento `red-ferroviaria.listado-importado`; (5) SPEC, arquitectura y fixtures.
- Hecho: todo lo del plan. Tests: `dominio/planilla.test.ts`, `dominio/informeDeCarga.test.ts`, `dominio/listadoDeRamales.test.ts`, `aplicacion/listados.test.ts` (base real) y `db/listados.test.ts`. `pnpm verificar` en verde.
- Formato de entrada: la transcripción del PDF a planilla `pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion`, con filas `TOTAL` para los totales impresos (ver SPEC del módulo). Pasar el PDF a planilla es parte del paso operativo de la carga de producción.
- Interpretación a confirmar por una persona: «más allá de un límite» se toma como el lado de las progresivas mayores (coincide con Garupá km 582,400 → Posadas km 598,199, Salto Grande y Paso de los Libres). Un límite en el arranque de un ramal (la concesión del lado de los km mayores) no está contemplado; si aparece, hace falta guardar el sentido en el límite (T1-04).
- Un tramo que cruza un límite se rechaza (`cruza-limite`) en vez de partirlo: partirlo sería corregir en silencio.
- Fixtures: no hay en el repo una transcripción fila por fila de los listados (docs/fuentes tiene los hallazgos, no las tablas). Los extractos de `modulos/red-ferroviaria/fixtures/listados/` usan las filas y totales que citan los hallazgos 10, 12 y 13; las filas marcadas «cotejar» se armaron para cubrir las anomalías y hay que cotejarlas con el PDF antes de usarlas como dato.
- `tramos_del_listado.tramo_id` no tiene clave foránea a `tramos` (la existencia la controla un trigger): una FK desde otra tabla haría fallar el TRUNCATE de `tramos` antes del trigger de inalterabilidad que prueban los tests existentes.
- Revisión: el entorno de esta corrida no tiene herramienta de subagentes; la revisión de código y seguridad se hizo en la misma sesión con los criterios de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`.
