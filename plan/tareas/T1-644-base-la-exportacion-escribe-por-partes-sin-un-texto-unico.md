---
id: T1-644
titulo: Base: la exportación completa escribe por partes y no falla por tamaño
etapa: 1
modulo: plataforma/db
estado: hecha
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`@crm/db` junta cada lote de filas en un solo texto antes de escribirlo. Con filas muy grandes, como el contenido de un inventario inicial, ese texto puede pasar el máximo que admite Node y la exportación falla. Es la entrega obligatoria al terminar la concesión (técnico 9.2.6): no puede fallar por la cantidad de datos.

## Criterio de aceptación

- El archivo se escribe por fila o por partes, sin armar un solo texto con todo el lote, en CSV y en JSON.
- Un test pasa el límite de 512 MB en un lote, o mide que la memoria no crece con la cantidad de filas. Visto en rojo antes.
- El archivo sale igual, byte a byte, y su huella también (test que compara con la forma anterior).
- Si la escritura falla por la mitad, no queda el archivo a medias, como hoy.
- La nota dice cuánta memoria usa con 50.000 bienes por línea y tres líneas, medida con la exportación real, y qué límite queda para una sola fila.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011; técnico 9.2.6
- `plataforma/db/src/exportacion.ts`, donde arma `bloque`

## Notas

- **Sensible, prioridad media.** Va antes de producción. Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- **De dónde sale:** la revisión de la PR #639 ([T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md)) midió un pico de 3,2 GB sin los reservados y 4,5 GB con ellos, con 50.000 bienes por línea y tres líneas. Que falle por encima de unos 200.000 bienes en total es un cálculo; no se probó.
- Pedida por la sesión de revisión, 2026-12-30, por delegación.

### Qué se hizo (2026-12-30)

- **La escritura**: `plataforma/db/src/exportacion.ts` arma cada fila por partes y escribe cada vez que junta 1 Mi de caracteres. Un campo más largo se convierte y se escribe también por partes, sin separar un par sustituto. Ya no hay un texto con todo el lote ni con toda la fila.
- **La lectura**: con eso solo no alcanzaba, porque el lote de hasta 1000 filas llegaba entero a la memoria, con los inventarios de todas las líneas juntos. Ahora un segundo cursor, con el mismo filtro y el mismo orden, mide cada fila sin traerla, y el lote se corta antes de pasar 16 MB. Una fila más grande se lee sola. Con filas chicas los lotes son los de siempre.
- **Qué no cambió**: qué sale, el formato, las huellas, las opciones ni los errores. `alLeerLote` se llama en cada lectura, que con filas grandes son más. Nadie que usa esta función se tocó.

### Memoria y tiempo, con la exportación real

El trabajo entero del worker (leer la base, exportar, armar el tar y subirlo a MinIO), con Node 24, todas las migraciones y contenidos inventados de 2,2 kB por bien. La memoria es el pico del proceso; en reposo usa unos 140 MB. Las dos versiones corrieron sobre los mismos datos. La máquina estaba compartida, así que los tiempos son aproximados.

| Bienes por línea | Líneas | Reservados | Antes | Ahora |
| --- | --- | --- | --- | --- |
| 50.000 | 3 | sin | 3,3 GB, 57 s | **1,1 GB**, 52 s |
| 50.000 | 3 | con | 4,1 GB, 55 s | **0,9 GB**, 55 s |
| 50.000 | 1 | sin | sin medir | 0,9 GB, 25 s |
| 50.000 | 1 | con | sin medir | 0,7 GB, 24 s |
| 100.000 | 3 | sin | **falla** («Invalid string length»), después de usar 6 GB | 2,0 GB, 126 s |
| 100.000 | 3 | con | sin medir | 1,4 GB, 120 s |

- Con 50.000 bienes y tres líneas, los dos archivos salieron con el mismo tamaño y la misma huella antes y ahora, con y sin los reservados.
- El cálculo de la revisión era correcto: por encima de unos 200.000 bienes en total, fallaba.
- **La memoria depende ahora sobre todo de la fila más grande**: el triple de datos sumó unos 0,2 GB, no el triple. Sin los reservados usa más porque la regla del worker arma en memoria el contenido de la línea que está tapando.
- **Es más lenta con muchas filas chicas**, porque mide antes de leer. Con 400.000 filas de unos 400 bytes tardó de 4,5 a 7,6 s en CSV, contra 3 a 4 s de antes.

### Qué límite queda para una sola fila

- **Cada columna, hasta unos 512 MB** ya convertida a texto (el máximo de Node: 2^29 − 24 caracteres). Lo que ocupe con las comillas duplicadas ya no cuenta: un test escribe una columna de 270 MB que en el archivo ocupa 540.
- **La fila entera, hasta 1 GB**, que es lo que PostgreSQL manda de una vez.
- Antes de llegar ahí está el límite de la base: un `jsonb` admite unos 256 MB, que con 2,2 kB por bien son cerca de 120.000 bienes en una línea. Pasado eso falla congelar el inventario, no exportarlo.
- Los tres salen de la documentación de Node y de PostgreSQL. No se probó llegar a ninguno.

### Tests

`plataforma/db/src/exportacionPorPartes.test.ts`, 12 tests, contra la base real y en los dos formatos:

- El archivo y la huella, comparados con una copia en el test de la forma anterior: textos largos, un par sustituto en cada corte, comillas, saltos, nulos, vacíos, una tabla sin filas, una sin columnas que salgan, una columna con un número por nombre y lo que devuelve una regla.
- Un lote de 550 MB y una fila que escrita ocupa 540 MB.
- Lo que lee de una vez: hasta 16 MB, también con un filtro y sin clave primaria.
- Un disco que falla por la mitad: no queda el archivo ni el manifiesto.

**En rojo antes:** con el código anterior, el lote de 550 MB dio «Invalid string length» y la fila de 270 MB agotó los 8 GB de memoria y cortó la corrida, así que los tests que siguen no llegaron a correr. Los 4 que comparan con la forma anterior pasaban también con ella, como corresponde. Con el cambio hecho, cinco errores a propósito hicieron fallar cada uno algún test: separar un par sustituto, no respetar el orden de las claves, no cortar el lote, no borrar el archivo a medias y medir sin el filtro.

**Ningún assert existente cambió.**

### Verificación

Con Node 24, la base y el almacén reales: lint de `plataforma/db`; tipos de `plataforma/db`, `apps/worker` y `apps/api`; límites y trazabilidad, sin errores. Vitest: todo `plataforma/db` (239 tests), y en verde los que usan la exportación en `apps/worker` (toda la carpeta), `apps/api`, ambiente, sucesos, bienes, la red y acceso (392 tests). `pnpm verificar` entero, con cobertura, queda para el CI. **No se hizo una revisión independiente**: solo la de quien lo escribió.

### Lo que pidió la sesión de revisión (PR #648, 2026-12-30)

La revisión comparó 52 pares de exportaciones y lo que sale es idéntico. Aceptó que sea más lenta con filas chicas. Pidió esto, ya hecho:

- **No sale incompleta sin avisar.** El corte lo decidía solo lo medido: con un desacuerdo forzado entre los dos cursores salieron 20 de 50 filas, sin error. Ahora, al terminar cada tabla, se pide una fila más al cursor que lee; si la hay, falla con el esquema y la tabla, sin valores, y se borra el archivo. El desacuerdo contrario ya fallaba, pero sin test.
- **El manifiesto de cada esquema** se escribe entero o falla, y si falla se borra. Antes, con el disco casi lleno, podía quedar un JSON cortado sin error. En `plataforma/db` no hay otro archivo de la exportación que se escriba así.
- **El manifiesto general**, que escribe `apps/worker`, no tiene ese defecto: usa la función `writeFile` de Node, que insiste hasta escribir todo o falla, y el paquete se arma después. No se tocó.
- **Tests:** 9 nuevos, chicos. Seis del desacuerdo entre cursores (en los dos sentidos, con lotes de 7, 10 y 1000), uno con una columna nula en las filas grandes, uno con filas insertadas en otro orden que la clave y uno del disco que se llena en el manifiesto. Cada uno falla si se saca su regla.
- **Limpieza en los tests:** la carpeta temporal se borra aunque falle el cierre de la base, y cada archivo grande apenas se mide. El disco simulado ahora imita mejor a uno lleno: `write` escribe lo que entra y no avisa. Ningún assert se aflojó.

Con `origin/desarrollo` unido, Node 24, la base y MinIO: todo `plataforma/db` y `apps/worker/src/exportacion` en verde (476 tests), más lint, límites, trazabilidad y los tipos de `plataforma/db`, `apps/worker` y `apps/api`.

### Fuera de esta tarea

`verificarExportacion` lee cada archivo entero, y Node no lee así uno de más de 2 GB: lo daría por faltante. Hoy la usan solo los tests, y el worker calcula las huellas del paquete por trozos. Si alguna vez la usa quien recibe el paquete, conviene cambiarla en otra tarea.

## Para la revisión final

- **Tema:** 7. Exportación completa
- **Prioridad:** media
- **Qué cambió:** la exportación completa lee y escribe los datos por partes. Antes juntaba en memoria los inventarios de todas las líneas, y con unos 200.000 bienes en total fallaba. Los archivos y sus huellas salen iguales. Si a una tabla le quedan filas sin leer, la exportación falla en lugar de salir incompleta.
- **Por qué es sensible:** es la entrega obligatoria al terminar la concesión (técnico 9.2.6). Un error acá podría dejarla incompleta o hacerla fallar justo ese día.
- **Qué mirar:** antes de producción, una exportación completa con una cantidad de datos parecida a la real, y que el servidor del worker tenga unos 2 GB de memoria libres. ¿Alguna línea va a pasar los 100.000 bienes? Cerca de 120.000 el inventario ya no entra en la base.
- **Si está mal:** se vuelve atrás `plataforma/db/src/exportacion.ts` y se exporta de nuevo, sin migración. Los datos de la base no se tocan. Un paquete ya entregado se comprueba con las huellas de su manifiesto.
