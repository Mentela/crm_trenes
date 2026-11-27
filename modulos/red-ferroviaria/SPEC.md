# Módulo de red ferroviaria

Paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria` ([ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)). Es el dueño del catálogo de la red concesionada: tramos con su origen en el anexo I y alcance de la concesión, situación, responsables, capas de atributos (clase, velocidad, carga, superestructura, régimen), atributos de las estaciones, pasos a nivel, obras de arte, otros activos, jurisdicción, zonas, límites, importación de los listados del pliego, discrepancias e inventario de inicio. Requisitos: [plan/requisitos/RED.md](../../plan/requisitos/RED.md). Fuentes: PBCG 3.2.2.1; PBCP de cada línea, art. 3.1 y anexo 1 («Ramales objeto de la Concesión»); contrato 6.2.1; técnico 24.1.3 y 25.3.7.10.

Las líneas, los ramales, el eje calibrado, los puntos fijos y las estaciones como punto de la red siguen en `plataforma/red` (`@crm/red`, esquema `red`): el módulo los escribe y los lee con sus funciones, dentro de la transacción de su caso de uso, que audita y publica.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: tramos y alcance de la concesión (`tramos.ts`), km y progresivas descendentes (`km.ts`), patrón de vigencia de los cambios (`vigencia.ts`), cambio de progresivas (`progresivas.ts`), límites de la concesión (`limites.ts`), jurisdicción (`jurisdiccion.ts`), lectura de planillas (`planilla.ts`), informe de carga (`informeDeCarga.ts`) y listados de ramales (`listadoDeRamales.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento. Hoy: `registrarTramo`, `cambiarProgresivas`, `registrarLimite`, `registrarJurisdiccion` e `importarListadoDeRamales`; las lecturas de la red a una fecha (`tramosALaFecha`, `versionesDelTramo`, `traducirUbicacion`) en `redALaFecha.ts`, y `limitesALaFecha`, `jurisdiccionesALaFecha` y `huecosDeJurisdiccion` |
| `src/http/` | `crearPluginDeRedFerroviaria(dependencias)`: el plugin de Fastify que monta `apps/api` (sin rutas hasta T1-15) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` (sin páginas hasta T1-16) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y la interfaz del puerto `ConsultasDeRed` |
| `src/consultas.ts` | `crearConsultasDeRed()`: la implementación del puerto (export `@crm/red-ferroviaria/consultas`), que arman e inyectan las apps; `contratos.ts` nunca la reexporta |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`red_ferroviaria.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Una versión no se pisa: solo se le pone la baja, una vez (`red_ferroviaria.proteger_historia()`).
- `tramos` (`0002-tramos.sql`, REQ-RED-001): línea y ramal (de `plataforma/red`), km desde y km hasta (progresivas globales del ramal en milésimas de km, que pueden ser descendentes), origen y vigencia (`vigente_desde` inclusive, `vigente_hasta` exclusive). El origen es la línea, página y fila del listado del anexo I del PBCP de la línea del ramal, o el acto de afectación posterior del Concedente con su fecha (el tramo no rige antes del acto). La base rechaza un tramo sin origen y dos tramos del mismo ramal que comparten km mientras rigen a la vez; los contiguos (que comparten solo un extremo) valen.
- `cambios` (`0003-cambios-y-versiones-de-tramos.sql`, REQ-RED-033): todo cambio de un tramo, segmento o elemento de la red, con el recurso (`tramo/<tramoId>`) y el tipo (`progresivas`), la fecha de vigencia, el acto con su fecha o el fundamento (al menos uno), el autor y la marca `retroactivo` (rige desde antes del día en que se registró, en hora de Argentina: entonces exige fundamento). No se edita ni se borra: se corrige con otro cambio. La base rechaza un cambio sin acto ni fundamento, un acto sin fecha y uno retroactivo sin fundamento.
- Versiones de un tramo (`0003`, REQ-RED-003): todas comparten `tramo_id` (el id de la primera, que es el `tramoId` de los eventos) y no rigen a la vez; desde la segunda, cada una apunta al cambio que la creó (`cambio_id`). Un cambio de progresivas le pone la baja a la versión vigente y crea otra con los km nuevos desde la fecha del cambio.
- `limites` (`0004-limites-y-jurisdicciones.sql`, REQ-RED-007): línea, ramal, km, tipo (`fin-de-concesion`, `empalme`, `frontera`), fuente obligatoria, descripción opcional y vigencia. No hay dos límites en el mismo punto a la vez. Ningún tramo concesionado cruza un límite (el km del límite no puede quedar estrictamente dentro de un tramo que rige a la vez; terminar en él vale): lo controlan el dominio y la base, con un trigger sobre `tramos` y `limites` que toma un candado por ramal (`tramo_cruza_limite`, 23514), así dos altas en paralelo no lo saltean.
- `jurisdicciones` (`0004`, REQ-RED-020): segmentos ramal + km desde + km hasta (pueden ser descendentes) con la provincia por su código ISO 3166-2:AR (`PROVINCIAS` de `src/contratos.ts`), departamento y municipio opcionales, fuente y vigencia. Dos segmentos del mismo ramal que comparten km mientras rigen a la vez se rechazan (exclusión; los contiguos valen). Los km concesionados sin segmento no se pueden rechazar (la carga es por partes): se listan con `huecosDeJurisdiccion`.
- `importaciones` y `tramos_del_listado` (`0005-importacion-de-listados.sql`, REQ-RED-002 y REQ-RED-004): cada importación de un listado con la huella SHA-256 del archivo, la fecha de vigencia, el actor y su informe (`jsonb`); y cada fila cargada con lo que imprime el listado (código de ramal, entre, longitud, vías, km-vía, situación y el texto original), la longitud calculada (la base exige que sea la diferencia de progresivas y mayor que cero), el alcance (`concesion` con su `tramo_id`, o `fuera-de-la-concesion` sin tramo), el origen (archivo, página y fila) y sus observaciones. Una fila es una sola por línea, página y fila (única en la base). No se editan ni se borran.
- REQ-RED-001 no pide una fecha de conservación propia: un tramo se conserva como todo registro y nunca se borra.
- La ubicación es siempre ramal y km; las coordenadas se derivan (`plataforma/red`).
- La red no guarda datos personales reservados; ningún evento ni puerto los expone.

## Alcance de la concesión

Dados un ramal, un km y una fecha, `situacionEnLaConcesion` (`src/dominio/tramos.ts`) devuelve el tramo concesionado vigente ese día que contiene el km (con sus extremos, comparando a la milésima) o la marca «fuera de la concesión» (`FUERA_DE_LA_CONCESION` de `src/contratos.ts`). Los demás módulos la reciben por el puerto `ConsultasDeRed`.

## Límites de la concesión y jurisdicción

- **Límites** (REQ-RED-007; PBCP Urquiza anexo 1, p. 22, 28, 33, 34 y 45; PBCP Belgrano anexo 1, mapa; circular 5, C62): `registrarLimite(db, { ramal, km, tipo, fuente, descripcion?, vigenteDesde, vigenteHasta? }, { actor })` guarda un punto ramal + km con su tipo y su fuente. Rechaza un límite inválido (`limite-invalido`, 422), un ramal que no está en la red (404), otro límite en el mismo punto a la vez (`limite-repetido`, 409) y uno que queda dentro de un tramo concesionado vigente (`tramo-cruza-limite`, 409). `registrarTramo` y `cambiarProgresivas` rechazan, con el mismo error, un tramo que seguiría del otro lado de un límite. Ejemplo: Urquiza termina en Garupá km 582,400 (`fin-de-concesion`); lo que sigue hasta Posadas km 598,199 queda «fuera de la concesión». `limitesALaFecha(conexion, { fecha, ramal? })` los lista.
- **Jurisdicción** (REQ-RED-020; PBCP de cada línea, anexos 1 y 2; SO-PE-001 V.1.2 y V.2.3): `registrarJurisdiccion(db, { ramal, kmDesde, kmHasta, provincia, departamento?, municipio?, fuente, vigenteDesde, vigenteHasta? }, { actor })`. Rechaza un segmento inválido (`jurisdiccion-invalida`, 422), un ramal que no existe (404) y uno que da dos provincias al mismo km (`jurisdiccion-superpuesta`, 409). Cada segmento abarca sus km de menor a mayor con el menor incluido y el mayor excluido, así el km que comparten dos segmentos contiguos cae en uno solo (el que empieza ahí); el mayor de un segmento sin otro a continuación también es suyo (`jurisdiccionEn`). `huecosDeJurisdiccion(conexion, { fecha, ramal? })` lista los km de los tramos concesionados vigentes sin provincia; vacío quiere decir que cada km concesionado cae en exactamente una.

## Importación de los listados de ramales

PBCP Belgrano anexo 1, p. 22; PBCP San Martín anexo 1, p. 24; PBCP Urquiza anexo 1, p. 21–22; contrato 5.2.7; hallazgos 09, 10, 12 y 13. `importarListadoDeRamales(db, { linea, archivo, contenido, vigenteDesde }, { actor })` carga un listado de una línea y devuelve `{ importacionId, huella, informe, tramosNuevos }`. Rechaza una entrada inválida (`importacion-invalida`, 422), un archivo sin el encabezado del listado (`planilla-invalida`, 422) y una línea que no está en la red (404); las filas con problemas no frenan la carga: quedan en el informe.

- **Formato** (`leerPlanilla`, `src/dominio/planilla.ts`): la transcripción del PDF a texto separado por punto y coma, con el encabezado `pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion` (`vias` y `km_via` vacías en las líneas que no los imprimen). Las líneas vacías y las que empiezan con `#` son notas. Las filas `TOTAL` traen los totales impresos: el concepto en `entre` (`en operación`, `sin operación`, `km de ramal` o vacío, `km-vía`, `km-vía en operación`, `km-vía sin operación`) y la cifra en `longitud` o `km_via`. Fixtures: `fixtures/listados/` (extractos; las filas marcadas «cotejar» se cotejan con el PDF).
- **Cada fila** (REQ-RED-002): el código de ramal pasa a id de la red (`idDeRamal`: «C14» → `c14`); el ramal que falta se da de alta en la línea del listado. La longitud es la diferencia de progresivas en valor absoluto; si difiere de la impresa en más de 1 m la fila se carga observada (`longitud-distinta`) con las dos cifras; lo mismo con el km-vía impreso frente a vías × longitud (`km-via-distinto`). Los tramos de un ramal no se superponen: ni entre filas del archivo ni con los tramos ya cargados. El tramo que queda más allá de un límite de la concesión (del lado de las progresivas mayores; REQ-RED-007) se carga marcado «fuera de la concesión», sin tramo de la red, y queda observado en el informe; el que cruza un límite se rechaza. El tramo concesionado se registra con `registrarTramo` y origen `anexo-i` (línea, página y fila).
- **Informe** (REQ-RED-004; `InformeDeListadoDeRamales` de `src/dominio/listadoDeRamales.ts`, con las entradas genéricas de `src/dominio/informeDeCarga.ts` que reutilizan las importaciones siguientes): `filas` (leídas, cargadas, observadas, rechazadas y de totales), `entradas` (cada fila rechazada u observada con archivo, página, fila, línea del archivo, estado, motivo, detalle y texto original, ordenadas por línea del archivo), `huecos` (km sin tramo entre dos tramos cargados de un ramal) y `totales` (en operación, sin operación, km de ramal, km-vía y km-vía por situación: el calculado con las filas cargadas dentro de la concesión, el impreso y la diferencia; sin el número de vías en todas las filas el km-vía es `null`: no se supone una vía). Motivos (`MOTIVOS_DE_CARGA`): `sin-ramal`, `longitud-cero`, `progresiva-invalida`, `duplicado`, `superposicion`, `celda-vacia`, `fila-desalineada`, `ubicacion-invalida`, `fila-repetida`, `numero-invalido`, `situacion-invalida`, `cruza-limite`, `ramal-de-otra-linea`, `fila-ya-cargada-con-otros-datos`, `longitud-distinta`, `km-via-distinto`, `fuera-de-la-concesion` y `total-desconocido`.
- **Idempotencia** (REQ-RED-004): una fila es una sola por línea, página y fila. Volver a importar el mismo archivo no carga nada (`tramosNuevos: 0`) y da el mismo informe; una fila ya cargada que vuelve con otros datos se rechaza (`fila-ya-cargada-con-otros-datos`), no se pisa. Dos importaciones de la misma línea en paralelo se ordenan con un candado por línea.
- La carga de producción, con los listados completos, es un paso operativo aparte.

## Puerto de consulta `ConsultasDeRed`

La interfaz está en `src/contratos.ts`; la implementación, `crearConsultasDeRed()`, en `src/consultas.ts` ([ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2). Los consumidores importan solo la interfaz (`@crm/red-ferroviaria/contratos`); las apps arman la implementación (`@crm/red-ferroviaria/consultas`) en su punto de composición y la inyectan al registrar a cada consumidor. Los consumidores se prueban con una implementación en memoria de la interfaz, escrita en sus propios tests.

Cada método es `async`, recibe primero la `Conexion` del consumidor (`QueryExecutorProvider`: su `Kysely` o su `Transaction`, con las tablas que sea, para leer dentro de su transacción) y después un objeto con la **fecha de vigencia explícita** (`AAAA-MM-DD`, sin «ahora» implícito). Devuelve objetos planos congelados (`SoloLectura<…>`), sin tipos de Kysely ni filas de la base. Nunca escribe; la red no tiene datos reservados. Una fecha inválida se rechaza con `ubicacion-invalida` (400) y un km inválido con `km-invalido` (422).

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `tramo(conexion, { ramal, km, fecha })` | Ubicación por ramal y km a una fecha | `{ ramal, km, fecha, dentro: true, tramo }` con el tramo concesionado en la versión de progresivas de esa fecha (`TramoDeLaUbicacion`: `tramoId`, `versionId`, `linea`, `ramal`, `kmDesde`, `kmHasta`, `origen`, `vigenteDesde`, `vigenteHasta`), o `{ ramal, km, fecha, dentro: false, situacion: «fuera de la concesión» }` (REQ-RED-001) |
| `jurisdiccion(conexion, { ramal, km, fecha })` | Ubicación por ramal y km a una fecha | `{ ramal, km, fecha, provincia: { codigo, nombre }, departamento, municipio, segmento: { jurisdiccionId, kmDesde, kmHasta, fuente } }`, o `null` si ese km no tiene jurisdicción cargada (REQ-RED-020) |

**Estabilidad:** la interfaz crece agregando métodos o campos opcionales (la ficha completa de REQ-RED-035 llega con T1-14; la zona, los PaN y las OdA cercanas con las tareas que cargan cada dato). Quitar o cambiar un método o un campo es un cambio incompatible que actualiza a todos los consumidores en la misma tarea.

## Progresivas y la red a una fecha

- **Km de los listados** (REQ-RED-003; técnico 25.3.7.10): `normalizarKm` (`src/dominio/km.ts`) acepta un número o un texto con punto de miles, coma decimal, espacios y el prefijo «km» («7.165,092», «1 234,5», «km 12,345») y devuelve el km con sus milésimas exactas. Rechaza (`km-invalido`, 422) lo que no es un km, más precisión que el metro (salvo ceros de más) y lo ambiguo: sin coma, un punto solo con tres cifras detrás de un grupo de una a tres («1.200») puede ser de miles o decimal y no se adivina; con otro largo («12.5», «1234.567») es decimal.
- **Progresivas descendentes** (técnico anexo III, ramal F1 de Belgrano): `longitudDelTramo` y `tramosEntre` (rango en cualquier orden) dan lo mismo para un ramal descendente que para uno ascendente, como ya lo hacían `situacionEnLaConcesion` y la superposición.
- **Cambio de progresivas** (técnico 24.1.3): `cambiarProgresivas(db, { tramoId, kmDesde, kmHasta, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)` exige el acto que lo ordena y su fecha (rige desde ella si no se dice otra), solo cambia la versión que rige sin baja y desde después de su inicio, y no deja que el tramo pase a superponerse con otro del ramal (`tramo-superpuesto`, 409). Devuelve la versión nueva (`VersionDeTramo` de `src/contratos.ts`).
- **Patrón de vigencia** (REQ-RED-033): `validarCambio` (`src/dominio/vigencia.ts`) es la regla que siguen todos los cambios del módulo: fecha de vigencia, acto con fecha o fundamento, autor y, si rige desde antes de hoy, fundamento obligatorio y marca `retroactivo`. «Hoy» es la fecha de Argentina del `Reloj` inyectado. El cambio queda en `cambios`, en la versión que crea y en la auditoría de la plataforma (`antes` y `despues`).
- **Traducción entre versiones** (REQ-RED-003): `traducirUbicacion(conexion, { ramal, km, fecha, aFecha })` lee la ubicación con la versión que regía en `fecha` y la lleva a la versión del mismo tramo que rige en `aFecha`. El punto de la vía no se mueve: conserva la fracción del recorrido desde el km desde (`traducirKm`), así un corrimiento suma lo mismo a cada km, una inversión de sentido lo refleja y una remedición lo reparte. Si no cae en un tramo o el tramo no rige en `aFecha`, queda «fuera de la concesión».
- **La red a una fecha** (REQ-RED-033; anexo IV 5): `tramosALaFecha(conexion, { fecha, ramal? })` devuelve cada tramo en la versión que regía ese día, con el cambio que la creó; `versionesDelTramo` trae toda su historia.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. El nombre sigue la regla de la plataforma (`<modulo>.<hecho>`, minúsculas y guiones). Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_RED_FERROVIARIA`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Las fechas de vigencia van como `AAAA-MM-DD`. Los km son números con tres decimales.

### `red-ferroviaria.tramo-registrado` · versión 1

Lo publica el alta de un tramo concesionado (`registrarTramo`, T1-02). Lo usan la capa de la concesión, los totales por línea y los módulos que cachean el alcance. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tramoId` | string | Id del tramo |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `kmDesde` | number | Progresiva de inicio del tramo |
| `kmHasta` | number | Progresiva de fin del tramo (puede ser menor que `kmDesde`) |
| `origen` | `{ tipo: "anexo-i", linea, pagina, fila }` \| `{ tipo: "acto-de-afectacion", acto, fecha }` | De dónde sale el tramo: la fila del listado del anexo I o el acto de afectación con su fecha |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive); `null` mientras rige |

Reservados: ninguno.

### `red-ferroviaria.limite-registrado` · versión 1

Lo publica el alta de un límite de la concesión (`registrarLimite`, T1-04). Lo usan la carga de los listados (para marcar lo que queda más allá) y la capa de la red. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `limiteId` | string | Id del límite |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `km` | number | Progresiva del límite |
| `tipo` | `"fin-de-concesion"` \| `"empalme"` \| `"frontera"` | Qué clase de límite es |
| `fuente` | string | El documento que lo fija |
| `descripcion` | string \| null | Qué hay en el límite (Garupá, un puente internacional) |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive); `null` mientras rige |

Reservados: ninguno.

### `red-ferroviaria.jurisdiccion-registrada` · versión 1

Lo publica el alta de un segmento de jurisdicción (`registrarJurisdiccion`, T1-04). Lo usan los módulos que derivan avisos por provincia y la capa de la red. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `jurisdiccionId` | string | Id del segmento |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `kmDesde` | number | Progresiva de inicio del segmento |
| `kmHasta` | number | Progresiva de fin (puede ser menor que `kmDesde`) |
| `provincia` | `{ codigo, nombre }` | Provincia, con su código ISO 3166-2:AR |
| `departamento` | string \| null | Departamento, si está |
| `municipio` | string \| null | Municipio, si está |
| `fuente` | string | El documento del que sale |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive); `null` mientras rige |

Reservados: ninguno.

### `red-ferroviaria.listado-importado` · versión 1

Lo publica cada importación de un listado de ramales (`importarListadoDeRamales`, T1-05), también la que no carga nada nuevo. Lo usan la capa de la red y los tableros de la carga. Cada tramo concesionado que carga sale además en su `red-ferroviaria.tramo-registrado`. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `importacionId` | string | Id de la importación (su informe queda en el módulo) |
| `linea` | string | Línea del listado |
| `listado` | `"ramales"` | Qué listado del anexo I es |
| `archivo` | string | Nombre del archivo |
| `huella` | string | SHA-256 del contenido |
| `vigenteDesde` | string | Desde cuándo rigen los tramos cargados |
| `filas` | `{ leidas, cargadas, observadas, rechazadas, totales }` | La cuenta de filas del informe |
| `tramosNuevos` | number | Filas que cargó esta importación (0 si el archivo ya estaba cargado) |

Reservados: ninguno.

### `red-ferroviaria.progresivas-cambiadas` · versión 1

Lo publica el cambio de progresivas de un tramo (`cambiarProgresivas`, T1-03). Lo usan los módulos que guardan ubicaciones por km (para traducirlas o marcar que cambió la referencia) y la capa de la red. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tramoId` | string | Id del tramo (el de su primera versión) |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `anterior` | `{ versionId, kmDesde, kmHasta, vigenteDesde, vigenteHasta }` | La versión que deja de regir, con su baja (la fecha del cambio) |
| `nueva` | `{ versionId, kmDesde, kmHasta, vigenteDesde, vigenteHasta }` | La versión que rige desde la fecha del cambio (`vigenteHasta` es `null`) |
| `cambio` | `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }` | El acto que lo ordena con su fecha, el fundamento (obligatorio si es retroactivo), el autor y si rige desde antes del día en que se registró |

Reservados: ninguno.
