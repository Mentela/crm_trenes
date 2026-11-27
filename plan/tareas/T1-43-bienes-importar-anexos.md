---
id: T1-43
titulo: Bienes: importación de los anexos 1 a 3 con origen, duplicados y coordenadas DMS
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-42]
requisitos: [REQ-BIE-002]
requiere_humano: false
---

## Objetivo

Importar los anexos 1 a 3 del PBCP de cada línea como bienes, sin descartar filas y con un informe de lo que no se pudo ubicar o está duplicado.

## Criterio de aceptación

- Cada fila queda como bien con su origen (línea, anexo, página y fila); los duplicados (misma patente, o mismo nombre y coordenadas) y las filas sin ubicar se marcan sin descartarlas.
- Las coordenadas DMS se convierten a decimales y se guardan junto a las originales.
- Los equipos que no figuran en los anexos (consulta 111) no se dan de alta como transferidos.
- Importar dos veces el mismo archivo no duplica bienes; los fixtures son extractos de los anexos públicos.
- Cada bien importado lleva la empresa de quien importa y su línea; importar a una línea fuera de su alcance se rechaza (`exigir()` sobre la línea).
- Pasa REQ-BIE-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- PBCP de cada línea, art. 3.1 y anexos 1 a 3; circular 2, consulta 34; circular 5, consulta 111

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Plan (T1-43, autónomo): 1) dominio puro `src/dominio/anexos.ts` (planilla `;` con página y fila, grados-minutos-segundos a decimales, claves de duplicado, consulta 111, el bien de cada fila) con sus tests; 2) migración `0003-importacion-de-anexos.sql` (origen en la identidad del bien, coordenadas impresas, clave y `duplicado_de`, motivo de sin ubicar, todo inmutable; `versiones_bien.sin_ubicar`); 3) caso de uso `importarAnexo` en `src/aplicacion/anexos.ts` reutilizando el alta del maestro; 4) `POST /bienes/importaciones`; 5) tests de integración contra la base con los fixtures; 6) SPEC.md y evento `bienes.anexo-importado`.
- Hecho: cada fila de un anexo queda como bien `transferido` de la empresa de quien importa y de la línea, con su origen (línea, anexo, página, fila, archivo y texto) en `bienes.bienes`; único por empresa, línea, anexo, página y fila (importar dos veces no duplica y da las mismas observaciones; una fila ya cargada con otro texto queda rechazada en el informe). Las coordenadas DMS del anexo 2 pasan a decimales en la versión y lo impreso queda en `latitud_impresa`/`longitud_impresa`. Duplicados (misma patente, o mismo nombre y coordenadas, contra el archivo y lo ya cargado de la empresa) entran con `duplicado_de`; las filas sin ubicar entran por línea con `sinUbicar: true` y el motivo (una edición con ubicación quita la marca). Guinche, zorras, vagones y casillas (consulta 111) quedan excluidos en el informe. `exigir` sobre la línea (sin ramal): fuera del alcance, 404.
- Interpretaciones (validar con el asesor): el anexo 2 no trae encabezado y sus columnas se deducen de los hallazgos; una máquina vial del anexo 3 viene por modelo y cantidad sin número de serie, así que es un bien por fila con la cantidad en la descripción; una vía del anexo 1 se ubica por su km desde; los duplicados se buscan en toda la empresa (cualquier línea o anexo). Los fixtures de `modulos/bienes/fixtures/anexos/` son extractos armados desde los hallazgos (las patentes son ficticias): hay que cotejarlos con el PDF antes de usarlos como dato.
- Se extendió la lista de rutas de `src/http/plugin.test.ts` con la ruta nueva (como hizo T1-22 en sucesos): el test fija el manifiesto de rutas del plugin, no se aflojó.
- Pendiente fuera de esta tarea: la pantalla de importación (no la pide el criterio) y mostrar el origen de un bien en la lectura del inventario.
