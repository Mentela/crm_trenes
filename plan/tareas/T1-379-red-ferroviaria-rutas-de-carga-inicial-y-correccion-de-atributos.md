---
id: T1-379
titulo: Red ferroviaria: rutas para la carga inicial de la red y la corrección de atributos
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-378, T1-401]
requisitos: [REQ-RED-001, REQ-RED-004]
requiere_humano: true
---

## Objetivo

Los casos de uso que cargan la red existen y tienen tests, pero ninguna ruta los llama: `src/http/index.ts` solo tiene `GET`. Sin ellas, la red no se carga por la aplicación, ni en la demo ni en producción. Seguimiento de T1-375 (datos de prueba), 2026-12-22.

## Criterio de aceptación

- **Carga inicial:** la hace el rol `concesionario`, por lote y con auditoría, desde el anexo 1 de cada PBCP. Rutas sobre los casos de uso que ya hay en `src/aplicacion/`: `importarListadoDeRamales`, `registrarPunto`, `importarCoordenadasDelAnexo2`, `importarPasosANivel` e `importarObrasDeArte`. Se suma lo que haga falta para que una base recién migrada llegue a tenerlos (línea, eje, situación, responsables).
- La carga inicial de una línea vale mientras no tenga registrada su Acta de TdP. Después, un ramal, tramo, estación o paso a nivel nuevo es un cambio de extensión: la ruta de carga inicial devuelve 409, con test, y el alta va por [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
- **Corrección de atributos** (km, nombre, tipo, datos del paso a nivel o de la obra de arte) sin cambiar la extensión: rol `concesionario`, con motivo obligatorio (422 si falta).
- Nunca se borra: los cambios van por vigencia y la historia se consulta a una fecha. No hay ruta `DELETE`, y un intento de borrado se rechaza.
- La AC, la CNRT y los demás roles solo leen: 403.
- Alcance por empresa, línea y ramal; entrada validada con esquema; problem+json; OpenAPI; auditoría y outbox en la misma transacción.
- Tests por ruta atendidos con `crm_app`: 201, 400, 403 por rol y por alcance, 409 al repetir, 422 sin motivo, lectura a una fecha anterior a la corrección y borrado rechazado. Los que cubren un requisito lo nombran en el título.
- `SPEC.md`: la sección «Rutas HTTP» deja de decir «Todas `GET`». `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; PBCG 3.2.2.1 inc. 1 ap. a; circular 5, C62 (lo que no está en el Anexo I no forma parte de la concesión); PBCP de cada línea, anexo 1; [plan/decisiones.md](../decisiones.md), 2026-12-22, «Quién carga y quién cambia la red».

## Notas

- **Sensible:** decide quién escribe el inventario de la concesión.
- El corte es el Acta de TdP de la línea porque ahí se congela el inventario inicial (contrato 5.4.2). Aceptado por la sesión de revisión, 2026-12-22.
- Si no entra en una PR, se parte por tipo de activo, con una tarea por parte.
- Corregir el nombre de una línea, un ramal o una estación usa lo que agrega [T1-401](T1-401-red-corregir-el-nombre-de-una-linea-un-ramal-o-una-estacion.md): desde T1-378 `crm_app` puede agregar y dar de baja, pero no cambiar un nombre.

### Plan y resultado, 2026-12-24

- **Plan seguido:** migración con los nombres corregidos, autorización de escritura, carga inicial con el corte del acta, correcciones con motivo, rutas y esquemas, SPEC y arquitectura. Las rutas llaman a los casos de uso que ya existían.
- **Carga inicial, completa:** once rutas `POST /red/carga-inicial/…`. Además de las cinco del criterio están línea, ramal, límite, eje, situación y responsable. El límite hace falta antes del listado: sin él, lo que está más allá entraría como concesionado (circular 5, C62).
- **Correcciones hechas:** nombre (línea, ramal, estación), km de una estación, progresivas de un tramo sin cambiar el largo, y del paso a nivel la protección, la zona urbana, P.1 y P.3; también se completa lo que el anexo dejó sin dato.
- **Correcciones que quedan sin hacer:** el km y los datos ya cargados de un paso a nivel (denominación, provincia, tipo, carácter), todos los datos de una obra de arte, y el tipo y los límites de patio de una estación. La base no les guarda versiones: pisarlos perdería la lectura a una fecha anterior, que es lo que se exige. Van en T1-419 (pasos a nivel y obras de arte) y T1-420 (estaciones), cada una con su modelo de versiones.

Decisiones de esta tarea:

- **Repetir una importación no responde 409.** REQ-RED-004 pide que el mismo archivo dé el mismo informe sin duplicar: responde 201 con `nuevos: 0`. Las demás cargas y las correcciones repetidas sí responden 409.
- **Fuera del alcance, 403** (lo pide el criterio), y no 404 como en las lecturas. La sesión de revisión lo aceptó solo para la red. La consecuencia es que quien escribe puede saber que un ramal, un tramo o una estación de otra línea existe.
- **Líneas:** solo `belgrano`, `san-martin` y `urquiza`. Otra línea quedaría siempre abierta a la carga, porque nunca tendría acta.
- **Nombres:** el anexo 2 reconoce la estación por el nombre que tenía antes de la corrección, y cargar la estación con el nombre viejo en el mismo km responde 409. Se revisaron los demás importadores: los ramales van por código, y pasos a nivel y obras de arte por página y fila; el anexo III y los activos lineales no comparan nombres de línea, ramal o estación.
- **Riesgo que queda en el anexo 2:** si una estación se cargó con el nombre de otra y se corrigió, la otra todavía no está cargada y el archivo no trae el nombre corregido, las coordenadas de la segunda quedan en la primera. El informe lo dice: la fila sale observada (`nombre-anterior`) con los dos nombres. Se evita cargando todas las estaciones antes del anexo 2; una posición ya cargada no tiene ruta para corregirse.
- **Qué se deshace y qué no:** un nombre se vuelve a corregir. El km, las progresivas y los atributos de un paso a nivel solo admiten otra corrección con fecha posterior: el valor equivocado queda para las fechas ya cubiertas. Lo completado en un paso a nivel vale una sola vez y no se deshace.
- **Un responsable o un límite mal cargado no se puede dar de baja desde la aplicación**, ni antes ni después del acta. El responsable decide qué ramales ve un subcontratista, dentro de los que ya trae su identidad (contrato 7.2.10.2): con la empresa equivocada, la correcta no los ve. La baja del responsable va en T1-422; la del límite, en [T1-433](T1-433-red-ferroviaria-prioridad-alta-dar-de-baja-un-limite-de-la-concesion-mal-cargado.md).
- **Nombres cruzados:** si dos estaciones se cargaron con los nombres cambiados y ya se importó el anexo 2, corregir los nombres deja las coordenadas cruzadas. Va en [T1-420](T1-420-red-ferroviaria-corregir-el-tipo-y-los-limites-de-patio-de-una-estacion.md).
- **Correr un tramo no mueve lo que tiene encima** (responsables, estaciones, pasos a nivel y obras). Va en [T1-434](T1-434-red-ferroviaria-prioridad-alta-correr-un-tramo-no-deja-colgado-lo-que-tiene-encima.md); las correcciones a la vez, en [T1-435](T1-435-red-ferroviaria-dos-correcciones-a-la-vez-responden-bien-y-no-se-traban.md).
- **Extensión en las progresivas:** además del largo se compara de qué lado de cada límite queda el tramo, también de los que empiezan a regir después. **Sigue siendo posible** correr un tramo, con el mismo largo, a otro rango libre del ramal si no hay un límite cargado de por medio: nada en la base distingue eso de un cambio de progresivas de la AC, y lo respaldan el acto, su fecha y el motivo.
- **Fechas:** una corrección no rige desde después de hoy (422). La carga inicial sí admite una vigencia futura, como antes.
- **Entrada estricta:** las rutas que escriben validan sin convertir tipos (`null` o un número como texto, 400) y no aceptan ids con ceros adelante. Para eso el módulo declara `@fastify/ajv-compiler` 4.0.8, la misma versión que ya usa Fastify; no entra ningún paquete nuevo.
- **`corregirNombre` y el inventario congelado:** el test registra un acta, corrige los tres tipos de nombre y un paso a nivel, y comprueba que el inventario leído es idéntico y su huella coincide.

Qué no se cumple o no se probó:

- **El corte 409 depende de que se registre el acta.** Hoy ninguna ruta llama a `registrarActaDeTdP`: los tests la registran con el caso de uso. Hasta que haya una, la carga inicial sigue abierta en la aplicación aunque la TdP haya ocurrido. Esa ruta va en T1-421.
- **Después del acta** el eje, la situación y los responsables no tienen ruta (la carga inicial da 409). Va en T1-422.
- **Informes emitidos y actas de otros módulos:** no se comprobó que un nombre corregido no cambie documentos de otros módulos (`bienes`, `acceso`, `peaje` y `ambiente`, entre otros, consultan tablas de `red.*`). El test cubre solo el inventario inicial de este módulo. Es de esos módulos.
- **Campos que no existen en el esquema:** Fastify los descarta sin avisar, como en el resto de la API. Un campo opcional mal escrito no da error.
- **Listados completos:** se probó con extractos. El cuerpo admite 1 MiB, el límite por omisión de Fastify.
- **Sin ruta:** jurisdicciones, capas, anexo III, activos lineales, zonas y desvíos particulares. No están en el criterio.
- **Revisión:** en esta sesión no había herramienta de subagentes. Los papeles de `revisor-codigo` y `revisor-seguridad` se aplicaron en el mismo contexto que escribió el código: no es una revisión independiente.
- **Segunda revisión, 2026-12-24:** revisores de código y de seguridad en contexto aparte, sobre 60ba2cf. Sin hallazgos críticos ni altos. Se corrigieron dos: con dos límites en el ramal, una estación que ya estaba más allá del primero podía pasar el segundo sin el 422; y, con dos nombres anteriores de la misma estación, repetir el anexo 2 cambiaba el detalle de la fila rechazada. Cada uno tiene su test, visto en rojo.
- **Assert cambiado:** en `src/http/rutas.test.ts` la lista exacta de rutas de `/red/` incluía todas; ahora incluye las que tienen `GET`. Las dieciséis que escriben tienen su propia lista exacta, con todo método distinto de `GET`, en `src/http/cargaInicial.test.ts`.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** alta
- **Qué cambió:** el concesionario ya puede cargar la red de cada línea por la aplicación y corregir el nombre de una línea, un ramal o una estación, el km de una estación, las progresivas de un tramo sin cambiarle el largo, y la protección, la zona urbana y las señales de un paso a nivel. También puede completar, una sola vez, los datos que el anexo dejó vacíos en un paso a nivel. La carga de una línea se cierra cuando se registra su Acta de Toma de Posesión. Los demás roles solo leen.
  Todavía no se puede corregir el km ni los datos del anexo de un paso a nivel, una obra de arte, ni el tipo o los límites de patio de una estación (T1-419 y T1-420).
  En `modulos/red-ferroviaria/src/http/rutas.test.ts` cambió un assert: antes exigía la lista exacta de todas las rutas de la red; ahora, la de las rutas de lectura, y la lista exacta de las que escriben está en `cargaInicial.test.ts`.
- **Por qué es sensible:** decide quién escribe el inventario de la concesión y hasta cuándo (contrato 5.4.2 y 6.2.1). Hoy ninguna pantalla ni ruta registra el Acta de Toma de Posesión, así que el cierre no se activa desde la aplicación (T1-421). No se comprobó que un nombre corregido no cambie documentos de otros módulos.
- **Qué mirar:** ¿se acepta que una sola persona del concesionario corrija un nombre o un km con un motivo escrito, también después de la Toma de Posesión, sin que otra persona lo confirme?
- **Si está mal:** la corrección queda en la auditoría con quién, cuándo, el valor anterior y el motivo, y el inventario ya congelado no cambia. Un nombre se vuelve a corregir. Un km, unas progresivas o un atributo de un paso a nivel solo se corrigen desde una fecha posterior: para las fechas ya cubiertas queda el valor equivocado. Lo completado en un paso a nivel no se deshace. Un responsable o un límite mal cargado todavía no se puede dar de baja desde la aplicación (el responsable, en T1-422). Para exigir una segunda persona hay que abrir otra tarea.
