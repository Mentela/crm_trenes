---
id: T1-508
titulo: Red ferroviaria: lo que se carga o se asigna fuera de los tramos
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-434]
requisitos: [REQ-RED-003, REQ-RED-006]
requiere_humano: true
---

## Objetivo

[T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md) controla lo que un tramo tiene encima solo al correrlo. Quedan dos huecos: asignar un responsable desde antes de un cambio controla los km solo del día en que empieza, y una estación, un paso a nivel o una obra de arte se puede cargar en un km que no es de ningún tramo, sin aviso.

## Criterio de aceptación

- **Asignar un responsable:** se controlan los km todos los días en que rige la asignación. Si algún día una parte cae fuera de los tramos, se rechaza y se dice desde qué día.
- **Cargar una estación, un paso o una obra fuera de los tramos:** se avisa, no se rechaza. Los listados de los anexos se cargan como vienen, aunque un km no cierre con el del ramal.
- El aviso se ve también antes de confirmar el Acta de TdP, con la lista de lo que quedó afuera.
- El aviso cuenta también lo que quedó en un km sin tramo después de sacar un tramo o de dar de baja un límite.
- La lista lleva el tipo, el id y el km, sin nombres.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 7.2.10.2 y 21.1; técnico 24.1.3; REQ-RED-003 y REQ-RED-006.

## Notas

- **Sensible, prioridad media:** quién es responsable de un tramo decide qué ve un subcontratista, y lo que se avisa entra en el acta.
- Si la pantalla del acta necesita un cambio, va en esta tarea solo si es del módulo.
- Pedida por la sesión de revisión en la PR #520, 2026-12-25. En la PR #527 la hizo condición de la primera toma de posesión.

### Plan

1. Tests por la ruta en rojo. 2. Reglas puras: el primer día en que una asignación queda fuera y lo que a una fecha está en km sin tramo. 3. Un lector único de lo que va por ramal y km, que usan el control de T1-434 y la lista nueva. 4. Aviso en la respuesta de cada carga, ruta de lectura y lista en el acta pendiente. 5. `SPEC.md`, OpenAPI y arquitectura.

### Qué se hizo

- **Asignar un responsable:** se miran todos los días en que rige, también los de un cambio ya registrado que rige más adelante. Si algún día una parte de los km no es de ningún tramo, 422 `responsable-fuera-de-la-concesion` con el primero de esos días y los km, sin guardar nada. A plazo fijo, el día en que termina no cuenta.
- **Cargar una estación, un paso o una obra:** entra igual y la respuesta trae `fueraDeTramo`, con el tipo, el id, la línea, el ramal, el km y el primer día en que queda afuera. Avisa por todas las filas cargadas del archivo, las haya cargado esta importación u otra: repetirlo, o volver a subirlo con correcciones, avisa igual.
- **La lista completa:** `GET /red/relevar/fuera-de-los-tramos?fecha&linea`, que se puede mirar antes de preparar el acta, y `fueraDeTramo` en el acta pendiente. Se calcula al leer, así cuenta lo que quedó afuera al sacar un tramo, dar de baja un límite o desafectar. Suma los responsables y los segmentos de capa, con los km sin tramo. Lo que está más allá de un límite sale marcado.
- **Qué fecha usa la lista del acta:** la del acta y no la de hoy, porque es la red de ese día la que se congela. Lo que queda afuera por un cambio posterior se ve en la otra ruta, pidiendo la fecha de hoy.
- **El acta no cambia:** el aviso va fuera del informe de la importación, que entra en la huella del acta, y fuera de lo que se congela. Repetir una importación con el acta pendiente no la invalida, y confirmarla no se frena por el aviso. Los eventos y la auditoría son los de antes.
- **Sin migración.** No hay pantalla del acta en el módulo: no se tocó `src/web`.
- **Asserts existentes:** ninguno exigía aceptar una asignación que ahora se rechaza. El único que se tocó es la lista de rutas del OpenAPI en `rutas.test.ts`: exigía las 15 de lectura y ahora exige esas mismas y la nueva.

### Qué queda sin cumplir o sin probar

- `filasQueSiguenSinTramo` no hizo falta: la lista lee dónde está cada cosa y no la calcula desde la baja del límite.
- Una asignación desde antes de un cambio de progresivas cuyos km siguen dentro de algún tramo, aunque después sean de otra vía, se aceptaba: el criterio pedía solo que no cayeran fuera de los tramos. Desde [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md) se rechaza.
- Las asignaciones ya guardadas que tienen km sin tramo no se rechazan ni se corrigen: salen en la lista.
- No se miran las zonas, la jurisdicción, los desvíos particulares ni los otros activos.
- La lista no se pagina, como los otros listados para relevar.
- La primera revisión la hizo quien escribió el cambio. Después lo leyeron revisores en contexto limpio: los del plugin, sobre `5a6a243`, sin hallazgos, y los de la sesión de revisión, que lo compararon con un cálculo independiente en 210 redes al azar. De ahí salieron dos arreglos: volver a subir una planilla con una fila más dejaba sin aviso las que ya estaban cargadas, y faltaba un test del primer día en un lote con fechas distintas.
- Una fila rechazada no se avisa: el informe ya dice por qué no entró. Si estaba cargada con otros datos, lo cargado sigue en la lista completa.
- `pnpm verificar` se corrió por partes: lint, tipos, límites, trazabilidad y los tests del módulo y de quienes usan la red. La corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** Asignar un responsable en km que algún día de la asignación no son de ningún tramo ahora se rechaza, y dice desde qué día.
  Una estación, un paso a nivel o una obra de arte en un km sin tramo se carga igual y el sistema avisa.
  Antes de confirmar el Acta de Toma de Posesión se ve la lista de todo lo que el día del acta está en km sin tramo, también los responsables y los datos de vía.
- **Por qué es sensible:** El responsable de un tramo decide qué ve un subcontratista (contrato 7.2.10.2 y 21.1), y lo que está en un km equivocado se congela así con el acta.
  La lista avisa y no frena: se puede confirmar el acta con elementos en ella.
- **Qué mirar:** ¿Está bien que se pueda confirmar el acta aunque la lista no esté vacía, y que la lista sea la del día del acta y no la de hoy?
- **Si está mal:** Un acta se puede confirmar con pasos, obras o responsables en km que no son de la red, y después de confirmada la carga inicial queda cerrada.
  Hacer que frene es agregar un control al confirmar; la lista ya está calculada.
