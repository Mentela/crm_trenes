# Módulo de red ferroviaria

Paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria` ([ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)). Es el dueño del catálogo de la red concesionada: tramos con su origen en el anexo I y alcance de la concesión, situación, responsables, capas de atributos (clase, velocidad, carga, superestructura, régimen), atributos de las estaciones, pasos a nivel, obras de arte, otros activos, jurisdicción, zonas, límites, importación de los listados del pliego, discrepancias e inventario de inicio. Requisitos: [plan/requisitos/RED.md](../../plan/requisitos/RED.md). Fuentes: PBCG 3.2.2.1; PBCP de cada línea, art. 3.1 y anexo 1 («Ramales objeto de la Concesión»); contrato 6.2.1; técnico 24.1.3 y 25.3.7.10.

Las líneas, los ramales, el eje calibrado, los puntos fijos y las estaciones como punto de la red siguen en `plataforma/red` (`@crm/red`, esquema `red`): el módulo los escribe y los lee con sus funciones, dentro de la transacción de su caso de uso, que audita y publica.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: tramos y alcance de la concesión (`tramos.ts`), km y progresivas descendentes (`km.ts`), patrón de vigencia de los cambios (`vigencia.ts`), cambio de progresivas (`progresivas.ts`), límites de la concesión (`limites.ts`), jurisdicción (`jurisdiccion.ts`), situación de los tramos (`situacion.ts`), responsables de mantenimiento y circulación (`responsables.ts`), lectura de planillas (`planilla.ts`), informe de carga (`informeDeCarga.ts`), listados de ramales (`listadoDeRamales.ts`), capas de atributos (`capas.ts`), clase de vía, meta y brecha (`claseDeVia.ts`), tablas del anexo III (`anexoIII.ts`), activos lineales y superestructura sin dato (`activosLineales.ts`), zonas de vía (`zonas.ts`), puntos de la red y desvíos particulares (`puntos.ts`), coordenadas en grados, minutos y segundos (`coordenadas.ts`), lectura del anexo 2 (`anexo2.ts`), pasos a nivel (`pasosANivel.ts`), condición legal de los cruces (`condicionLegal.ts`), autoridad vial (`autoridadVial.ts`), desafectación de tramos con el reloj del Concedente (`desafectacion.ts`), inventario de inicio, qué empeoró y discrepancias del informe inicial (`inventarioDeInicio.ts`) y la huella del inventario (`huella.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento. Hoy: `registrarTramo`, `cambiarProgresivas`, `registrarLimite`, `registrarJurisdiccion`, `importarListadoDeRamales`, `cambiarSituacion`, `asignarResponsable`, `darDeBajaResponsable`, `registrarSegmentoDeCapa`, `cambiarClaseDeVia`, `importarAnexoIII`, `importarActivosLineales`, `registrarZona`, `cambiarLimitesDeZona`, `cerrarCargaDeZonas`, `registrarPunto`, `importarCoordenadasDelAnexo2`, `registrarDesvioParticular`, `darDeBajaDesvioParticular`, `importarPasosANivel`, `cambiarAtributosDePasoANivel`, `completarDatosFijosDePasoANivel`, `corregirDatosDePaso` y `corregirCondicionLegalDePaso` (`correccionesDePaso.ts`), `cargarSegmentoDeCapa`, `cargarClaseRecibida`, `corregirSegmentoDeCapa` y `corregirInicioDeImportacion` (`capasDelInventario.ts`), `cambiarCondicionLegalDePasoANivel`, `registrarAccionLegalDePaso`, `darDeBajaPasoANivel`, `asignarAutoridadVialDePaso`, `registrarSenalColocada`, `importarObrasDeArte`, `calificarObraDeArte`, `registrarActivo`, `pedirDesafectacion`, `responderPedidoDeDesafectacion`, `desafectarTramo` y `afectarTramo`; las lecturas de la red a una fecha (`tramosALaFecha`, `versionesDelTramo`, `traducirUbicacion`) en `redALaFecha.ts`, `limitesALaFecha`, `jurisdiccionesALaFecha`, `huecosDeJurisdiccion`, `situacionesALaFecha`, `situacionesDelTramo`, `responsablesALaFecha`, `ramalesAsignados`, `segmentosDeCapaALaFecha`, `versionesDelSegmento`, `atributosALaFecha`, `huecosDeCapasALaFecha`, `brechaDeClaseDeVia`, `superestructuraSinDato`, `zonasALaFecha`, `versionesDeZona`, `kmSinZonaALaFecha`, `puntosALaFecha`, `estacionesCercanas`, `desviosParticularesHabilitados`, `pasosANivelALaFecha`, `versionesDelPasoANivel`, `pasosANivelSinDato`, `pasosANivelCercanos`, `pasosANivelCercanosDeVarias`, `condicionesLegalesALaFecha`, `pasosNoAutorizadosExpuestos`, `historiaLegalDelPasoANivel`, `autoridadesVialesALaFecha`, `versionesDeAutoridadVial`, `reclamoPorAutoridadVial`, `obrasDeArteALaFecha`, `obrasDeArteParaRelevar`, `calificacionesDeObraDeArte`, `obrasDeArteCercanas`, `ubicacionDeLaFicha` (la ubicación de la ficha, por km o por coordenada proyectada al eje, en `ficha.ts`), `activosALaFecha`, `tableroDeLaCarga`, `pedidosDeDesafectacion`, `kmConcesionadosALaFecha` (`desafectacion.ts`), `inventarioDeInicio`, `compararConElInventarioDeInicio`, `elementosDeLaRedALaFecha` y `discrepanciasDelInformeInicial` (`inventarioDeInicio.ts`), la red operativa a una fecha (`tramosOperativosALaFecha`, `redOperativa.ts`) y las lecturas de las rutas HTTP con el alcance del usuario (`lecturas.ts`) |
| `src/http/` | `crearPluginDeRedFerroviaria({ db, tomaDePosesion?, empresaConcesionaria?, reloj?, almacen?, tamanoMaximoDeArchivo?, actaDeBienes? })`: el plugin de Fastify que monta `apps/api`, con las rutas de lectura, de carga inicial, de corrección y del Acta de TdP de la sección «Rutas HTTP» (sin `db` no monta ninguna) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` (sin páginas hasta T1-16) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y la interfaz del puerto `ConsultasDeRed` |
| `src/consultas.ts` | `crearConsultasDeRed()` y `crearAsignacionesDeRed()`: la implementación del puerto (export `@crm/red-ferroviaria/consultas`), que arman e inyectan las apps; `contratos.ts` nunca la reexporta |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`red_ferroviaria.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Una versión no se pisa: solo se le pone la baja, una vez (`red_ferroviaria.proteger_historia()`).
- `tramos` (`0002-tramos.sql`, REQ-RED-001): línea y ramal (de `plataforma/red`), km desde y km hasta (progresivas globales del ramal en milésimas de km, que pueden ser descendentes), origen y vigencia (`vigente_desde` inclusive, `vigente_hasta` exclusive). El origen es la línea, página y fila del listado del anexo I del PBCP de la línea del ramal, o el acto de afectación posterior del Concedente con su fecha (el tramo no rige antes del acto). La base rechaza un tramo sin origen y dos tramos del mismo ramal que comparten km mientras rigen a la vez; los contiguos (que comparten solo un extremo) valen.
- `cambios` (`0003-cambios-y-versiones-de-tramos.sql`, REQ-RED-033): todo cambio de un tramo, segmento o elemento de la red, con el recurso (`tramo/<tramoId>`) y el tipo (`progresivas`), la fecha de vigencia, el acto con su fecha o el fundamento (al menos uno), el autor y la marca `retroactivo` (rige desde antes del día en que se registró, en hora de Argentina: entonces exige fundamento). No se edita ni se borra: se corrige con otro cambio. La base rechaza un cambio sin acto ni fundamento, un acto sin fecha y uno retroactivo sin fundamento.
- Versiones de un tramo (`0003`, REQ-RED-003): todas comparten `tramo_id` (el id de la primera, que es el `tramoId` de los eventos) y no rigen a la vez; desde la segunda, cada una apunta al cambio que la creó (`cambio_id`). Un cambio de progresivas le pone la baja a la versión vigente y crea otra con los km nuevos desde la fecha del cambio.
- `limites` (`0004-limites-y-jurisdicciones.sql`, REQ-RED-007): línea, ramal, km, tipo (`fin-de-concesion`, `empalme`, `frontera`), fuente obligatoria, descripción opcional y vigencia. No hay dos límites en el mismo punto a la vez. Ningún tramo concesionado cruza un límite (el km del límite no puede quedar estrictamente dentro de un tramo que rige a la vez; terminar en él vale): lo controlan el dominio y la base, con un trigger sobre `tramos` y `limites` que toma un candado por ramal (`tramo_cruza_limite`, 23514), así dos altas en paralelo no lo saltean.
- `jurisdicciones` (`0004`, REQ-RED-020): segmentos ramal + km desde + km hasta (pueden ser descendentes) con la provincia por su código ISO 3166-2:AR (`PROVINCIAS` de `src/contratos.ts`), departamento y municipio opcionales, fuente y vigencia. Dos segmentos del mismo ramal que comparten km mientras rigen a la vez se rechazan (exclusión; los contiguos valen). Los km concesionados sin segmento no se pueden rechazar (la carga es por partes): se listan con `huecosDeJurisdiccion`.
- `importaciones` y `tramos_del_listado` (`0005-importacion-de-listados.sql`, REQ-RED-002 y REQ-RED-004): cada importación de un listado con la huella SHA-256 del archivo, la fecha de vigencia, el actor y su informe (`jsonb`); y cada fila cargada con lo que imprime el listado (código de ramal, entre, longitud, vías, km-vía, situación y el texto original), la longitud calculada (la base exige que sea la diferencia de progresivas y mayor que cero), el alcance (`concesion` con su `tramo_id`, o `fuera-de-la-concesion` sin tramo), el origen (archivo, página y fila) y sus observaciones. Una fila es una sola por línea, página y fila (única en la base). No se editan ni se borran.
- `situaciones` (`0006-situacion-y-responsables.sql`, REQ-RED-005): la situación de cada tramo (por su `tramo_id`) con su causa, el cambio que la respalda (`cambio_id`, recurso `tramo/<tramoId>` y tipo `situacion`), la habilitación de la obra (obra, acto y fecha, completa o vacía) y su vigencia. Dos situaciones del mismo tramo no rigen a la vez (exclusión).
- `responsables` (`0006`, REQ-RED-006): segmentos ramal + km desde + km hasta (pueden ser descendentes) por función (`mantenimiento`, `circulacion`) con la empresa, el tipo (`concesionario`, `subcontratista`, `operador-de-pasajeros`, `otra-concesion`, `adif`, `otra-linea`), la autorización del Concedente (acto y fecha; la base la exige a un subcontratista), el cambio que la respalda (recurso `ramal/<ramal>`, tipo `responsable`; su acto es el instrumento) y su vigencia. Dos segmentos de la misma función del mismo ramal no comparten km mientras rigen a la vez (exclusión). Sin clave foránea a `tramos` ni a `cambios`: nada de la red se borra y así su TRUNCATE sigue llegando a `rechazar_borrado()`.
- `segmentos_de_capa` (`0007-capas-de-atributos.sql`, REQ-RED-008 y REQ-RED-009): cada atributo de la vía (`clase`, `velocidad`, `carga-por-eje`, `superestructura`, `intervencion`, `regimen`) es una capa de segmentos ramal + km desde + km hasta (pueden ser descendentes) con la vía (`unica`, `ascendente`, `descendente`), el valor de la capa (`jsonb`), la fila del anexo III de la que sale (si sale de ahí), el cambio que la respalda (REQ-RED-033) y su vigencia. Dos segmentos de la misma capa y el mismo ramal no comparten km de la misma vía mientras rigen a la vez (exclusión con `rango_de_via`: la vía única ocupa la ascendente y la descendente). Cada segmento es una versión: todas comparten `segmento_id` (el id de la primera). La base rechaza una clase fuera de I a IV y una versión nueva con otra clase exigida cuyo cambio no tiene acto (`clase_exigida_sin_acto`). `reemplazada_por` (`0022-correcciones-de-capas.sql`; T1-444) es el cambio que reemplazó una versión mal cargada: la versión no se borra, pero deja de leerse como parte de la red y de contar para la superposición. Se pone una sola vez, con motivo, y al confirmar la transacción otras versiones del segmento tienen que cubrir todos sus días (`reemplazo_sin_version`), salvo los de antes del inicio nuevo cuando el cambio es de tipo `correccion-del-inicio`. `clase_exigida_sin_acto` también rechaza una versión que le mueve los km, la vía o el inicio a un segmento con exigida sin un acto.
- `filas_del_anexo_iii` (`0007`): cada fila cargada de las tablas de clase de vía con su texto, lo que se leyó (`datos`) y sus observaciones; una sola por línea, página y fila (REQ-RED-004). `importaciones.listado` suma `anexo-iii`.
- `filas_de_activos_lineales` (`0008-superestructura-y-zonas.sql`, REQ-RED-011): cada fila cargada de los listados de activos lineales con su texto, lo que se leyó (`datos`) y sus observaciones; una sola por línea, página y fila (REQ-RED-004). Cada segmento de superestructura apunta a su fila (`segmentos_de_capa.fila_de_activos_lineales_id`; un segmento sale de una fila del anexo III o de una de activos lineales, no de las dos). `importaciones.listado` suma `activos-lineales`.
- `zonas`, `limites_de_zona` y `cierres_de_zonas` (`0008`, REQ-RED-021): la zona (línea, código único en la línea, nombre y fuente); sus límites por ramal + km desde + km hasta (pueden ser descendentes), con el cambio que respalda la versión (REQ-RED-033) y su vigencia (todos los límites de una versión comparten el cambio y la vigencia); y cada cierre de la carga de las zonas de una línea a una fecha, con cuántas zonas y km operativos cubría. Dos límites del mismo ramal no comparten km mientras rigen a la vez, de la misma zona o de otra (exclusión): un km está en a lo sumo una zona vigente.
- `puntos_de_la_red`, `coordenadas_de_puntos` y `desvios_particulares` (`0009-puntos-y-desvios-particulares.sql`, REQ-RED-012): los atributos de cada estación de `red.estaciones` (por su id: tipo `estacion`, `apeadero`, `puerto` o `patio`, línea, ramal, fuente y, solo el patio y siempre, los km de inicio y fin de su límite, distintos); su posición del anexo 2 (una por estación y una por línea, página y fila, con el texto original de cada coordenada y su conversión a grados decimales); y cada desvío particular con su empalme (ramal y km), titular, descripción y vigencia (habilitación inclusive, baja exclusive, que se pone una sola vez). Los actos de habilitación y baja de un desvío están en `cambios` (recurso `desvio-particular/<id>`, tipos `habilitacion` y `baja`). `importaciones.listado` suma `anexo-2`.
- `pasos_a_nivel` y `atributos_de_pasos_a_nivel` (`0010-pasos-a-nivel.sql`, REQ-RED-013): cada PaN con lo que fija el anexo (línea, ramal, km, denominación, provincia por su código ISO 3166-2:AR, tipo `vehicular` o `peatonal` y carácter `publico` o `particular`) y su fila de origen (archivo, página, fila, texto y lo que se leyó; una sola por línea, página y fila, REQ-RED-004); y las versiones de su protección (`senalizacion-pasiva`, `barrera-manual`, `barrera-automatica`, `fonoluminosa`), zona urbana y presencia de las señales P.1 y P.3, con el cambio que las respalda (REQ-RED-033) y su vigencia. Una sola versión de un PaN rige cada día (exclusión). «Sin dato» es la columna en `null` con el texto del anexo en `sin_dato` (campo → texto). `importaciones.listado` suma `pasos-a-nivel`.
- `pedidos_de_desafectacion` y `tramos_de_pedidos_de_desafectacion` (`0015-desafectacion-de-tramos.sql`, REQ-RED-032; T1-70): cada pedido de desafectación ante el Concedente con su línea, la comunicación, las razones, el día del pedido, el último día para la respuesta (la base exige el día del pedido más 30), las obras adicionales en curso que informó quien pidió (`jsonb`) y el autor; la respuesta (resultado `aprobado` o `rechazado`, acto, fecha no anterior al pedido, fundamento, desde cuándo rige si se aprobó, autor e instante) se completa una sola vez (`red_ferroviaria.responder_pedido_una_vez()`) y nada más del pedido cambia; y los tramos de cada pedido por su `tramo_id`. No se borran.
- `inventarios_de_inicio`, `cierres_del_informe_inicial` y `discrepancias_del_informe_inicial` (`0016-inventario-de-inicio-y-discrepancias.sql`, REQ-RED-022 y REQ-RED-023; T1-71): la red de cada línea congelada al labrar el acta de TdP (uno por línea, con la fecha de la TdP, la referencia del acta, el contenido `jsonb` y su huella SHA-256), el cierre del informe inicial de cada línea (uno por línea, con su fecha y su acta) y cada discrepancia asentada para el informe (el elemento por su tipo e id, su ramal y km el día del relevamiento, la corrección con el valor original y el nuevo, distintos, o la observación de estado con su texto, el día del relevamiento, el acta, las fotos y el autor). Ninguna de las tres admite `UPDATE` (`red_ferroviaria.rechazar_edicion()`, también con el rol del migrador), `DELETE` ni `TRUNCATE`; la base rechaza una discrepancia de una línea con el informe inicial cerrado (contrato 6.3.5). Desde `0018-informe-inicial-desde-la-tdp.sql` (T1-211) la base también rechaza, como red de seguridad de lo que la aplicación ya controla, una discrepancia de una línea sin inventario de inicio o relevada antes de su TdP, y un cierre sin inventario de la línea, anterior a su TdP o a la última discrepancia relevada (contrato 6.1.1, 6.1.3 y 6.3.5; el límite de la TdP es el criterio conservador pendiente del asesor); los dos triggers toman el candado por línea de la aplicación.
- `datos_fijos_completados_de_pasos` (`0014-datos-fijos-completados-de-pasos.sql`, REQ-RED-013; T1-100): cada campo fijo de un PaN que estaba «sin dato» y se completó, con el valor, el texto que imprimió el anexo, el fundamento y el actor; uno por PaN y campo, y solo se agregan. La denominación, la provincia, el tipo, el carácter y `sin_dato` de `pasos_a_nivel` solo pasan de «sin dato» a un valor con su completado registrado (`red_ferroviaria.completar_dato_fijo_de_paso()`); el resto de la fila sigue sin pisarse.
- `bajas_por_cierre_de_cruce` y `mensajes_rechazados` (`0013-bajas-por-cierre-de-cruce.sql`, REQ-RED-014; T1-41): la referencia del suceso que dio de baja un PaN (una por suceso) y el registro de errores de los suscriptores del módulo (una fila por suscriptor y evento, con motivo y errores por campo, sin los datos del evento). Solo se agregan.
- `condiciones_legales_de_pasos`, `acciones_legales_de_pasos`, `autoridades_viales_de_pasos` y `senales_colocadas_en_pasos` (`0011-condicion-legal-y-autoridad-vial.sql`, REQ-RED-014 y REQ-RED-015): las versiones de la condición legal de cada cruce (`autorizado`, que la base exige con su antecedente, o `no-autorizado`) y de la autoridad vial de cada PaN (`nacional`, `provincial` o `municipal`, con su nombre), cada una con el cambio que la respalda (recurso `paso-a-nivel/<id>`, tipos `condicion-legal` y `autoridad-vial`) y su vigencia; una sola versión de cada una rige cada día (exclusión) y sin versión es «sin dato». Las acciones legales (fecha, tipo y constancia) y las señales colocadas por el concesionario (`p1` o `p3`, fecha y constancia; una por PaN, señal y fecha) solo se agregan. `pasos_a_nivel.vigente_hasta` es la baja del PaN, que se pone una vez (su cambio: tipo `baja`).
- `obras_de_arte`, `calificaciones_de_obras_de_arte` y `activos` (`0012-obras-de-arte-y-activos.sql`, REQ-RED-017 a REQ-RED-019): cada OdA con lo que fija el anexo (línea, ramal, km, tipo, tablero, longitud y luz en m, material, provincia ISO 3166-2:AR, estados por componente con sus códigos y su significado, observaciones), su alcance (`concesion` o `fuera-de-la-concesion`, REQ-RED-007), la vigencia de la carga y su fila de origen (una sola por línea, página y fila); las calificaciones (`bueno`, `regular`, `malo`, con el valor original, la fecha, el origen `inventario-inicial` o `inspeccion` y el inspector, que la base exige en la inspección), que solo se agregan y con una sola de inventario inicial por OdA (índice único parcial); y los activos de la taxonomía del técnico 26.1.1 con su ubicación puntual (`km`) o lineal (`km_desde` < `km_hasta`; la base exige una de las dos) y su vínculo opcional (`vinculo_tipo` y `vinculo_id`). Nada se pisa ni se borra. `importaciones.listado` suma `obras-de-arte`.
- `correcciones_de_nombres` (`0019-correcciones-de-nombres.sql`, REQ-RED-004; T1-379): cada nombre corregido de una línea, un ramal o una estación, con el anterior, el motivo y el actor. Solo se agregan. No son versiones: ninguna lectura a una fecha las usa. Sirven para reconocer una estación por el nombre que tenía antes (anexo 2 y carga repetida).
- `actas_de_tdp` (`0020-actas-de-tdp.sql`, REQ-RED-022; T1-421): cada Acta de TdP registrada, con su fecha, su referencia, el PDF firmado (clave, versión, SHA-256 y tamaño), las dos huellas de la red al registrar, quién la registró y quién la respondió. Nace `pendiente` y se responde una sola vez: `confirmada` (con su inventario) o `descartada` (con motivo). La base exige una sola pendiente y una sola confirmada por línea, que confirme otra persona (sin mirar mayúsculas ni espacios), que el inventario sea el de esa acta y esa huella, y que ni la API ni el worker (`crm_app` y `crm_worker`) inserten en `inventarios_de_inicio` sin un acta pendiente de otra persona.
- `correcciones_de_pasos_a_nivel` (`0021-correcciones-de-pasos-a-nivel.sql`, REQ-RED-013 y REQ-RED-033; T1-419): cada corrección del km, la denominación, la provincia, el tipo o el carácter de un PaN, con lo que decía antes, el valor nuevo, desde cuándo vale y su cambio. Solo se agregan. `pasos_a_nivel` conserva lo cargado; el valor a una fecha es el de la corrección con el inicio más cercano sin pasarla (con el mismo inicio, la última registrada) y, sin ninguna, el cargado. Una corrección se repite, con su propio cambio, en cada día del medio en que haya quedado registrado un inicio con el valor que reemplaza (lo que deja un cambio deshecho). Se lee siempre con `pasosConSusDatos` (`aplicacion/pasosANivel.ts`).
- REQ-RED-001 no pide una fecha de conservación propia: un tramo se conserva como todo registro y nunca se borra.
- La ubicación es siempre ramal y km; las coordenadas se derivan (`plataforma/red`).
- La red no guarda datos personales reservados; ningún evento ni puerto los expone.

## Alcance de la concesión

Dados un ramal, un km y una fecha, `situacionEnLaConcesion` (`src/dominio/tramos.ts`) devuelve el tramo concesionado vigente ese día que contiene el km (con sus extremos, comparando a la milésima) o la marca «fuera de la concesión» (`FUERA_DE_LA_CONCESION` de `src/contratos.ts`). Los demás módulos la reciben por el puerto `ConsultasDeRed`.

## Límites de la concesión y jurisdicción

- **Límites** (REQ-RED-007; PBCP Urquiza anexo 1, p. 22, 28, 33, 34 y 45; PBCP Belgrano anexo 1, mapa; circular 5, C62): `registrarLimite(db, { ramal, km, tipo, fuente, descripcion?, vigenteDesde, vigenteHasta? }, { actor })` guarda un punto ramal + km con su tipo y su fuente. Rechaza un límite inválido (`limite-invalido`, 422), un ramal que no está en la red (404), otro límite en el mismo punto a la vez (`limite-repetido`, 409) y uno que queda dentro de un tramo concesionado vigente (`tramo-cruza-limite`, 409). `registrarTramo` y `cambiarProgresivas` rechazan, con el mismo error, un tramo que seguiría del otro lado de un límite. Ejemplo: Urquiza termina en Garupá km 582,400 (`fin-de-concesion`); lo que sigue hasta Posadas km 598,199 queda «fuera de la concesión». `limitesALaFecha(conexion, { fecha, ramal? })` los lista.
- **Jurisdicción** (REQ-RED-020; PBCP de cada línea, anexos 1 y 2; SO-PE-001 V.1.2 y V.2.3): `registrarJurisdiccion(db, { ramal, kmDesde, kmHasta, provincia, departamento?, municipio?, fuente, vigenteDesde, vigenteHasta? }, { actor })`. Rechaza un segmento inválido (`jurisdiccion-invalida`, 422), un ramal que no existe (404) y uno que da dos provincias al mismo km (`jurisdiccion-superpuesta`, 409). Cada segmento abarca sus km de menor a mayor con el menor incluido y el mayor excluido, así el km que comparten dos segmentos contiguos cae en uno solo (el que empieza ahí); el mayor de un segmento sin otro a continuación también es suyo (`jurisdiccionEn`). `huecosDeJurisdiccion(conexion, { fecha, ramal? })` lista los km de los tramos concesionados vigentes sin provincia; vacío quiere decir que cada km concesionado cae en exactamente una.

## Situación de cada tramo

REQ-RED-005; PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 22 y 26; técnico anexo III, p. 521, 525 y 531, y 2.3; contrato 7.4; técnico 5.3.1 inc. 3.

- **Situaciones** (`SITUACIONES_DE_TRAMO` de `src/contratos.ts`): `en-operacion`, `a-la-demanda`, `sin-operacion`, `sin-circulacion`, `clausurado-transitorio`, `clausurado-definitivo` y `en-traspaso`. No operativas: sin operación, sin circulación y clausurado (transitorio o definitivo). «En traspaso» no cuenta como no operativa: el tramo sigue en servicio mientras se completa el traspaso y salir de él no pide obra («Interpretación: validar con el asesor»). Por eso un tramo no operativo que entra en traspaso pide la habilitación de la obra igual que si pasara a operar: si no, llegaría a «en operación» en dos cambios sin ninguna obra.
- **Cambio** (`cambiarSituacion(db, { tramoId, situacion, causa, acto, actoFecha, vigenteDesde?, fundamento?, habilitacion? }, { actor }, reloj?)`): sigue el patrón de vigencia (REQ-RED-033) con el acto obligatorio; registra el cambio, le pone la baja a la situación vigente y crea la nueva. Rechaza un tramo que no existe (404); sin causa, acto o su fecha, retroactivo sin fundamento, que no cambia nada o que rige desde antes que la vigente (`cambio-invalido`, 422); una fecha en que el tramo no rige (`tramo-sin-vigencia`, 422); y un tramo no operativo que pasa a una situación operativa (en operación o a la demanda) o a «en traspaso» sin la habilitación de la obra que lo rehabilita (`habilitacion: { obra, acto, fecha }`, de esa fecha o anterior; `cambio-invalido`, 422). Dos cambios del mismo tramo se ordenan con un candado sobre el tramo (`situacion-concurrente`, 409, si la base ve el choque). La habilitación se registra con la situación; el módulo de obras la va a validar con su propio puerto cuando exista.
- **Primera situación desde el listado**: la importación de los listados registra, por cada tramo concesionado que carga, la situación que imprime la fila (en operación o sin operación) desde la vigencia de la importación, con la causa «Listado de ramales del anexo I» y la fila (línea, página, fila y archivo) como fundamento. Un tramo dado de alta por un acto de afectación no tiene situación hasta su primer `cambiarSituacion`.
- **Lecturas**: `situacionesALaFecha(conexion, { fecha, tramoIds? })` devuelve la que regía ese día en cada tramo; `situacionesDelTramo(conexion, { tramoId })`, toda su historia.

## Desafectación y afectación de tramos

REQ-RED-032; contrato 6.2.1, 6.3.1 a 6.3.7 y 7.4.1; circular 5, C62. Cambia el alcance de la concesión: la tarea es `requiere_humano`.

- **Pedido** (`pedirDesafectacion(db, { tramoIds, comunicacion, razones, pedidoEl, obrasAdicionalesEnCurso }, { actor }, reloj?, { calendario? })`): la comunicación al Concedente con los tramos (por su `tramoId`) y las razones (6.3.2), desde el día del pedido (no posterior a hoy). Abre el reloj de 30 días corridos para la respuesta (6.3.4, `DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE`): `venceEl` es el día del pedido más 30, el último día dentro del plazo; si ese día es inhábil, pasa al Día Hábil siguiente (contrato 1.2.1.15), según el `calendario` de hábiles administrativos de `@crm/plazos` que se inyecta (por omisión, solo los feriados nacionales). La base exige que no sea antes del día 30, que caiga de lunes a viernes y que no se corra más de nueve días. Las obras adicionales son de OBR, que todavía no existe: quien pide informa las de la línea que están en curso (`[{ obra, ramal, kmDesde, kmHasta }]`, obligatoria aunque sea vacía) y el pedido las guarda como constancia; cuando exista OBR, las va a dar su puerto. Rechaza un pedido inválido o con tramos de más de una línea (`pedido-invalido`, 422), un tramo que no existe (404), que no rige el día del pedido o que ya tiene una baja, aunque rija después del pedido (`tramo-sin-vigencia`, 422), uno con progresivas nuevas que rigen después del día del pedido (`tramo-con-progresivas-futuras`, 422, con la fecha de la versión futura: la aprobación no le podría poner la baja), un tramo que comparte km con una obra adicional en curso (`obra-adicional-en-curso`, 409; contiguos, solo un extremo en común, no cuentan) y un tramo que ya está en otro pedido sin respuesta (`pedido-en-curso`, 409; los tramos se bloquean, así dos pedidos en paralelo no pasan los dos). Tras tomar el lock relee las versiones del tramo hasta que no cambien, así un `cambiarProgresivas` en paralelo no da un `tramo-sin-vigencia` falso: el pedido va sobre la versión nueva, o lo rechaza `tramo-con-progresivas-futuras`, o (si el pedido llegó primero) el cambio da `pedido-en-curso`. Audita y publica `red-ferroviaria.desafectacion-pedida`.
- **Respuesta** (`responderPedidoDeDesafectacion(db, { pedidoId, resultado, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)`): `aprobado` o `rechazado`, con el acto y su fecha (no anterior al pedido); detiene el reloj. Aprobada, cada tramo del pedido deja el alcance desde la fecha del acto (o `vigenteDesde`): se le pone la baja a su versión vigente y se registra un cambio de tipo `desafectacion` con el patrón de vigencia (REQ-RED-033: acto obligatorio, retroactiva con fundamento); audita el tramo y publica `red-ferroviaria.tramo-desafectado` por cada uno. Un tramo que el Concedente ya dio de baja por su cuenta (`desafectarTramo`, 6.3.6 y 6.3.7), antes o después de la fecha de la aprobación, no se vuelve a tocar (la baja ya rige), pero la omisión queda explícita: la respuesta trae `omitidos` (`[{ tramoId, bajaEl, acto, detalle }]`, con `detalle` «Tramo <id> ya dado de baja el <fecha> (<acto>): la aprobación no lo toca»), que también va en el evento y en la auditoría; la lectura de los pedidos no lo reconstruye. Rechazada, el alcance no cambia y el tramo se puede volver a pedir. Rechaza un pedido que no existe (404), uno ya respondido (`pedido-respondido`, 409), una respuesta inválida o anterior al pedido (`pedido-invalido`, 422) y una desafectación sin acto, retroactiva sin fundamento o que rige desde el inicio de la versión vigente de un tramo o antes (`cambio-invalido`, 422); todo o nada. Publica `red-ferroviaria.desafectacion-respondida`.
- **Desafectación por acto del Concedente** (`desafectarTramo(db, { tramoId, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)`): la que dispone el Concedente sin pedido (6.3.6 y 6.3.7, un acto que transfiere el dominio a un tercero, Ley 19.076). Igual que la aprobada, con `pedidoId: null`; un tramo que ya tiene su baja se rechaza (`tramo-sin-vigencia`, 422).
- **Afectación** (`afectarTramo(db, { ramal, kmDesde, kmHasta, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)`): el acto de afectación (6.2.1) da de alta el tramo con `registrarTramo` (origen `acto-de-afectacion` con el acto y su fecha, mismas validaciones y el evento `red-ferroviaria.tramo-registrado`) desde la fecha del acto, y registra un cambio de tipo `afectacion`.
- **Desafectación entera**: se desafecta el tramo completo. Para desafectar una parte, primero se cambian sus progresivas (`cambiarProgresivas`) y se afecta o registra el resto («Interpretación: validar con el asesor»). La intervención previa de la ADIF o la AABE (6.3.4) no se registra aparte: va en el acto de la respuesta.
- **La historia se conserva**: la versión conserva su vigencia y todas las lecturas a una fecha (red, capa de la concesión, totales, huecos, red operativa) muestran el tramo antes del acto y no después.
- **Lecturas**: `pedidosDeDesafectacion(conexion, { fecha, linea?, estado? })` lista los pedidos hechos hasta la fecha, del más nuevo al más viejo, con el estado del reloj ese día (`en-curso`, `vencido`, `aprobado` o `rechazado`; una respuesta cuenta desde la fecha de su acto) y `diasRestantes` (negativo si venció, `null` si se respondió). `kmConcesionadosALaFecha(conexion, { fecha, linea? })` da por línea `{ linea, tramos, km }`: los tramos del alcance que rigen ese día y la suma de sus longitudes a la milésima.

## Inventario de inicio y discrepancias del informe inicial

REQ-RED-022 y REQ-RED-023; contrato 6.1.1 a 6.1.6, 6.3.5, 9.6.7 y 1.1.1.78; técnico 26.2.6; circular 2, C63; circular 5, C112 y C125 (a) y (b). Fija la línea de base del escudo de los dos primeros años y cierra la oportunidad de observar: la tarea es `requiere_humano`.

- **Elementos** (`elementosDeLaRedALaFecha(conexion, { linea, fecha, tipos? })`, `TIPOS_DE_ELEMENTO`): la red de una línea que rige en la fecha, elemento por elemento, con su clave `<tipo>/<id>` (el id que comparten sus versiones), su ubicación por ramal y km y sus atributos: los tramos (`tramo`: km, origen y situación), los segmentos de las capas de clase, velocidad, carga por eje y superestructura (`segmento-de-capa`: capa, vía, km, el valor de la capa y la fila de origen), los PaN (`paso-a-nivel`: km, datos fijos, protección, zona urbana, señales P.1 y P.3 y origen) y las OdA dentro de la concesión (`obra-de-arte`: km, datos del anexo, la calificación vigente y origen). Ordenada por tipo, ramal, km e id: el mismo estado da el mismo contenido.
- **Acta de TdP** (`registrarActaDeTdP(db, { linea, fechaDeTdP, acta }, { actor }, reloj?)`): congela la red de la línea que rige el día de la TdP en `inventarios_de_inicio`, con la huella SHA-256 del JSON canónico de `{ linea, fechaDeTdP, acta, elementos }` (`src/dominio/huella.ts`, la misma regla que el inventario inicial de bienes). Uno por línea. La huella queda en la auditoría (encadenada, ADR 0017 D) y en el evento. Rechaza una entrada inválida (también un texto con U+0000 o con un surrogate UTF-16 sin pareja) o una TdP posterior a hoy (`inventario-de-inicio-invalido`, 422), una línea que no existe (404), un segundo inventario de la línea (`inventario-de-inicio-registrado`, 409) y una línea sin red ese día (`inventario-de-inicio-vacio`, 422). El acta firmada, la constancia de quién firmó y la comunicación fehaciente de la huella (ADR 0017, A y D) son del inventario inicial de bienes (T1-167): acá el acta va por su referencia.
- **Lectura** (`inventarioDeInicio(conexion, { linea })`): el inventario con su contenido y la huella recalculada sobre lo guardado (`verificacion: { huellaRecalculada, coincide }`), o `null`.
- **Comparación** (`compararConElInventarioDeInicio(conexion, { linea, fecha })`): la línea de base es el inventario congelado en el acta de TdP con las correcciones del informe inicial encima (contrato 6.1.4 a 6.1.6: el informe inicial forma parte del inventario inicial; circular 5, C125 (b): se sanciona lo que modifique las condiciones relevadas): las correcciones se recorren por fecha de relevamiento y orden de carga y **encadenan**: cada una se mide contra el valor vigente del atributo (el del acta con las ya aplicadas encima), y por elemento y atributo rige la última aplicada, que sale en `correcciones` (`valorDelActa`, `valorRelevado`, `discrepanciaId`, `relevadoEl`). Solo entra la corrección relevada hasta 120 días después de la TdP (`finDelInformeInicial`; REQ-RED-023, transición de 120 días; contrato 6.1.1 y 6.3.5), cuyo valor original es el vigente (si la red cambió entre la TdP y el relevamiento, o la corrección no encadena con las anteriores, no corrige la línea de base), con un valor del dominio del atributo y **con la conformidad de BCyL o de la CNRT** (ADR 0017, A + D, por decisión de la revisión de la PR #215: sin ella la corrección es una propuesta del concesionario; contrato 6.1.4 a 6.1.6, el informe inicial lo relevan las partes). Las demás salen en `correccionesNoAplicadas` con el primer `motivo` que no cumplen, en este orden: `fuera-de-plazo`, `otro-valor-del-acta`, `valor-no-comparable` o `sin-conformidad`, y no mueven la línea de base. La conformidad se carga con `registrarConformidadDeCorrecciones` (T1-210, ver «Conformidad»): sin ella la corrección queda `propuesta` y sale con `sin-conformidad` (o un motivo anterior); con ella, `conforme`, y entra en la línea de base con las mismas reglas. El inventario y su huella no cambian: la corrección se suma al comparar, así que poner la red al día con lo relevado no es un empeoramiento. «Interpretación: validar con el asesor». Por elemento del inventario, qué atributo empeoró respecto de esa línea de base, el valor inicial y el de la fecha, y desde cuándo rige peor (el primer día de la última racha de valores peores que llega a la fecha; una calificación de OdA rige desde el día siguiente a la inspección, REQ-RED-018); y los elementos del inventario que ya no rigen (`sinVigencia`: desafectados o dados de baja, que no son un empeoramiento). Empeoran, de peor a mejor según cada orden (`esPeor` de `src/dominio/inventarioDeInicio.ts`): la situación del tramo (clausurado definitivo < sin operación, sin circulación o clausurado transitorio < a la demanda < en operación o en traspaso), la clase actual del segmento, la velocidad, la carga por eje, la protección del PaN (señalización pasiva < fonoluminosa < barrera manual < barrera automática), sus señales P.1 y P.3 (colocada a no colocada) y la calificación de la OdA (malo < regular < bueno). Los órdenes de la situación y de la protección son «Interpretación: validar con el asesor». La superestructura, la zona urbana y los datos fijos no tienen orden: un cambio no es por sí solo un empeoramiento. Un valor «sin dato» no se compara. Rechaza una fecha inválida (`ubicacion-invalida`, 400), una línea sin inventario de inicio (404) y una fecha anterior a la TdP (`comparacion-invalida`, 422).
- **Discrepancias** (`registrarDiscrepancia(db, { linea, elemento: { tipo, id }, tipo, atributo?, valorNuevo?, observacion?, relevadoEl, fuente: { acta, fotos } }, { actor }, reloj?)`): `correccion` de un atributo de un elemento (el valor original no lo informa quien carga: es el **vigente en la línea de base** el día del relevamiento, el de la última corrección conforme de ese atributo relevada hasta ese día (`valorCorregidoVigente`) y, si no hay, el que rige en la red ese día; así una segunda corrección del mismo atributo encadena con la primera en vez de quedar para siempre en `otro-valor-del-acta`. Con todas las correcciones propuestas es el de la red, que es el del acta salvo que la red haya cambiado después de la TdP). La corrección queda `propuesta` (`estadoDeLaCorreccion`; `null` en una observación) hasta la conformidad de BCyL o de la CNRT (ADR 0017, A + D) y recién `conforme` mueve la línea de base. Una `observacion-de-estado` lleva el texto; el atributo es opcional. La fuente es el acta del relevamiento y hasta 50 fotos, cada una con la huella SHA-256 del archivo, el nombre, cuándo se tomó (ISO 8601 con zona, no futura) y dónde (ramal de la línea y km). Queda el autor. La corrección se asienta para el informe: cambiar la red vigente sigue siendo con su caso de uso (`cambiarSituacion`, `cambiarClaseDeVia`, `cambiarAtributosDePasoANivel`…). Rechaza con `discrepancia-invalida` (422, con el campo) una entrada inválida, un atributo que el elemento no tiene, el mismo valor que el vigente, en un atributo comparable un valor que no es de su dominio o no tiene la forma del que corrige, aunque el original no tenga dato (`erroresDelValorCorregido`: «Regular» en vez de «regular», `"II"` en vez de `{ recibida, actual, exigida }`, `60` en vez de `{ kmPorHora: 60 }`; una corrección así apagaría el control del escudo de los 2 primeros años), un día de relevamiento anterior a la TdP (lo relevado antes no es del informe inicial; contrato 6.1.1 y 6.3.5, criterio conservador pendiente del asesor), un texto o una clave con el carácter nulo (U+0000) o con un surrogate UTF-16 sin pareja (en el acta, el valor nuevo, la observación, el nombre de una foto o cualquier otro texto de la entrada: PostgreSQL no los admite en `text` ni en `jsonb` y darían un 500), una entrada anidada a más de 32 niveles (`PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA`: no se deja sin revisar), un `valorNuevo` anidado a más de 4 niveles (`PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO`, T1-211: un dato del pliego es un escalar o un objeto chico; contrato 6.1.5) o una foto en un ramal de otra línea; rechaza una línea sin inventario de inicio (`sin-inventario-de-inicio`, 422: primero el acta de TdP), un elemento que no rige en la línea el día del relevamiento (404) y, cerrado el informe inicial de la línea o pasados 120 días de su TdP aunque el cierre no se haya registrado, cualquier discrepancia nueva (`fuera-de-termino`, 422; contrato 6.1.1 y 6.3.5; el plazo es «Interpretación: validar con el asesor»). Toma el mismo candado por línea que el cierre.
- **Cierre del informe inicial** (`cerrarInformeInicial(db, { linea, cerradoEl, acta }, { actor }, reloj?)`): uno por línea; rechaza una entrada inválida (también un texto con U+0000 o con un surrogate UTF-16 sin pareja), un cierre posterior a hoy, una línea sin inventario de inicio (primero el acta de TdP), un cierre anterior a la TdP (criterio conservador pendiente del asesor), a la última discrepancia relevada de la línea o a la fecha de la última conformidad de correcciones (T1-210) (`informe-inicial-invalido`, 422), una línea que no existe (404) y un segundo cierre (`informe-inicial-cerrado`, 409). El cierre es el de la red; el informe conjunto de bienes tiene el suyo (T1-76).
- **Listado** (`discrepanciasDelInformeInicial(conexion, { linea })`): las discrepancias de la línea por ramal, km y orden de carga, con el cierre si ya se registró, para el informe inicial (contrato 6.1.5: se asientan expresamente).
- **Conformidad** (T1-210; contrato 6.1.1, 6.1.4 a 6.1.6, 6.3.5 y 34.3; ADR 0017, A + D, por la revisión de la PR #215): la de BCyL o de la CNRT a una o más correcciones de la línea, firmada fuera del sistema. `huellaDeLasCorrecciones(conexion, { linea, discrepancias })` da el contenido (línea y correcciones por id: elemento, ramal, km, atributo, valor original y nuevo, día del relevamiento y acta) y su huella SHA-256, que se imprime en el acta o nota antes de firmarla. `registrarConformidadDeCorrecciones({ db, almacen?, reloj?, tamanoMaximoDeArchivo? }, usuario, { linea, discrepancias, huellaDelContenido, constancia: { parte, representante, cargo, fecha }, comunicacion: { medio, destinatarios, fechaDeEnvio }, acta: { tipo, contenido }, constanciaDeEnvio: { tipo, contenido } })` registra (A) la «constancia de quién dio la conformidad según el acta» (`parte` `bcyl` o `cnrt`, representante, cargo y fecha que figuran en el PDF, nunca una firma) con el PDF del acta subido al almacén (COMPLIANCE; clave, versión, SHA-256 y tamaño), y (D) la comunicación fehaciente de la huella (contrato 34.3: `carta-documento`, `nota-con-cargo` o `correo-electronico`; a la CNRT y a BCyL, y opcionalmente al Concedente; fecha de envío no anterior a la conformidad) con la constancia de envío o recepción subida al almacén; quién la cargó y cuándo; y la secuencia y la huella del registro que la encadena en la auditoría (`auditar` en la misma transacción, acción `registrar-conformidad-de-correcciones`). Desde entonces cada corrección que cubre es `conforme`: el listado la devuelve así y la comparación la aplica con las reglas de `lineaDeBase`. Solo de alta (`conformidades_de_correcciones` y `correcciones_conformes`: la base rechaza UPDATE, DELETE y TRUNCATE, también al migrador, y una conformidad de una observación de estado o de otra línea). La carga la hace un usuario con el rol `concesionario` con escritura en la línea y los ramales (contrato 6.1.1 y 7.2.10.2; `cnrt` es de solo lectura, REQ-PLA-006), y nunca quien cargó la corrección (cuatro ojos, como en T1-175). Antes de subir nada rechaza: la entrada o un PDF faltante (`conformidad-invalida`, 422, con todas las faltas), un archivo que no es PDF (415) o muy grande (413), fuera del alcance (404), sin el rol o quien cargó la corrección (403), una línea o una corrección que no existe (404), una línea sin inventario de inicio (`sin-inventario-de-inicio`, 422), una discrepancia de otra línea o una observación de estado (`conformidad-invalida`, 422), una corrección que ya tiene su conformidad (`correccion-ya-conforme`, 409), una conformidad sin efecto (`conformidad-invalida`, 422: una corrección cubierta que con la conformidad igual no entraría en la línea de base, o una conformidad que dejaría sin efecto otra ya registrada; ver **Orden de las conformidades**), una fecha de conformidad anterior al relevamiento o una huella que no es la de las correcciones (`conformidad-invalida`, 422) y la falta del almacén (`almacen-no-configurado`, 503). **Orden de las conformidades** (`conformidadesSinEfecto`): el valor original de una corrección se fija al cargarla con las conformidades de ese momento, así que si A y B corrigen el mismo atributo y se cargaron las dos como propuestas, las dos parten del valor del acta: darles la conformidad juntas, o primero a A, dejaría B conforme y para siempre en `otro-valor-del-acta`, y dar la de A después de la de B dejaría sin efecto la de B; las dos se rechazan antes de subir nada. La salida es cargar otra corrección sobre el valor vigente (la de A encadena con B conforme; una nueva sobre A conforme encadena con A). **Concurrencia y archivos**: las cargas de conformidades de una línea se ordenan con un candado de sesión (`pg_try_advisory_lock`, una conexión propia) desde la revisión previa hasta el final, así que dos pedidos de las mismas correcciones no suben los dos sus PDF; el segundo no espera el candado (no retiene una conexión del pool mientras el primero sube): responde 409 `carga-en-curso` («reintentá») sin subir ni auditar nada (T1-258), y una carga posterior a la primera, 409 `correccion-ya-conforme`. `deps.db` es la conexión raíz: con una transacción del llamador lanza un `Error` de uso antes de validar nada (T1-258; el intento rechazado se desharía con esa transacción o esperaría para siempre la cabeza de la cadena de auditoría que ella tiene, como `verificarParaTerceros`). Si el pedido falla después de subir algún PDF (el cierre entró mientras se subía, el almacén guardó otro archivo, falló la transacción, también después de auditar la conformidad), lo subido queda en COMPLIANCE y se audita el intento rechazado en la conexión raíz, fuera de la transacción revertida (acción `rechazar-conformidad-de-correcciones`, con la clave, la versión y la huella de cada archivo y el código del error); si esa auditoría falla, el llamador recibe el error del pedido con el de la auditoría en la propiedad `falloDeLaAuditoria`. En `huellaDeLasCorrecciones` cada error `discrepancias/<i>` nombra la posición en la lista del pedido: los ids se normalizan sin ceros a la izquierda y un repetido se rechaza en su posición («Sin repetir», 422), como en `validarConformidad`. **Plazo** (contrato 6.1.1 y 6.3.5): la conformidad es parte del informe inicial conjunto; registrado el cierre de la línea o pasados 120 días de su TdP, `fuera-de-termino` (422). El pliego no dice qué pasa con una conformidad dada después: se toma la opción conservadora (no entra en la línea de base). «Interpretación: validar con el asesor». `conformidadesDelInformeInicial(conexion, { linea })` las lista en el orden de carga.
- El acta de TdP tiene sus rutas (T1-421, ver «Acta de Toma de Posesión»). Lo demás de esta sección, sin rutas HTTP ni pantalla todavía: lo usan los casos de uso y los agentes.

## Responsables de mantenimiento y circulación

REQ-RED-006; PBCP San Martín anexo 1, p. 24, notas 1 a 6; técnico anexo III, p. 523; PBCP Belgrano anexo 4; contrato 21.1 y 21.2.

- **Por defecto**: cada km concesionado sin otra asignación de una función está a cargo del concesionario de la línea (`EMPRESA_CONCESIONARIA`, `"concesionaria"`, el identificador de empresa de la autorización; las apps pueden indicar otro con `crearConsultasDeRed({ empresaConcesionaria })`), con el contrato como instrumento («Contrato de concesión, art. 21») y la vigencia del tramo. Con la exclusión de la base, cada km tiene exactamente un responsable de mantenimiento y uno de circulación.
- **Asignación** (`asignarResponsable(db, { ramal, kmDesde, kmHasta, funcion, empresa, tipo, acto, actoFecha, vigenteDesde?, vigenteHasta?, fundamento?, autorizacion? }, { actor }, reloj?)`): el acto y su fecha son el instrumento que la respalda (patrón de vigencia, REQ-RED-033). Un subcontratista exige la autorización del Concedente (`autorizacion: { acto, fecha }`, previa a la vigencia; contrato 21.1.1). Rechaza una asignación inválida (`cambio-invalido`, 422), un ramal que no existe (404), km que no son de la red concesionada que rige desde su inicio (`responsable-fuera-de-la-concesion`, 422) y otro responsable de la misma función en esos km a la vez (`responsable-superpuesto`, 409; también en paralelo, con un candado por ramal y la exclusión de la base). El tope del 30 % de REQ-RED-031 queda para su tarea.
- **Baja** (`darDeBajaResponsable(db, { responsableId, acto?, actoFecha?, fundamento?, vigenteDesde? }, { actor }, reloj?)`): pone la baja desde esa fecha con su propio cambio (tipo `baja-de-responsable`); desde ahí los km vuelven al concesionario, salvo otra asignación. Una sola vez y después del inicio.
- **Lecturas**: `responsablesALaFecha(conexion, { fecha, ramal? })` lista las asignaciones que rigen; `ramalesAsignados(conexion, { empresa, fecha })` (ADR 0009 §4, granularidad ramal) los `{ linea, ramal }` que la empresa mantiene u opera ese día: los ramales con una asignación suya y, para la concesionaria, también los que tienen km sin otra asignación en alguna función.

## Capas de atributos y clase de vía

REQ-RED-008 y REQ-RED-009; técnico anexo III, p. 511 a 531, 25.3.7.9, 26.2.6 y 26.4.5; contrato 9.2.1.1, 9.6.7 y 28.3.1.1 inc. 10; circular 5, C121 a C127.

- **Capas** (`CAPAS` de `src/contratos.ts`): `clase` (`{ recibida, actual, exigida }`, cada una `I` a `IV` o `null`), `velocidad` (`{ kmPorHora }`), `carga-por-eje` (`{ toneladas }`), `superestructura` (los campos de los activos lineales como texto), `intervencion` (`mantenimiento`, `mejoramiento-liviano`, `mejoramiento-pesado`, `renovacion`, `via-renovada`) y `regimen` (`tarifa-regulada`, `tarifa-no-regulada-por-operacion-especial`, `tarifa-no-regulada-por-limitacion`). Cada capa tiene su propia partición: segmentos de capas distintas en los mismos km no chocan.
- **Alta** (`registrarSegmentoDeCapa(db, { capa, ramal, kmDesde, kmHasta, via?, valor, vigenteDesde, vigenteHasta?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): patrón de vigencia (REQ-RED-033); un segmento de clase con exigida pide el acto de la AC. Rechaza uno inválido (`segmento-invalido` o `cambio-invalido`, 422), un ramal que no existe (404) y uno que comparte km de la misma vía con otro vigente de la capa (`segmento-superpuesto`, 409; también en paralelo, con un candado por ramal y la exclusión de la base).
- **Clase de vía** (REQ-RED-009): la recibida es la del inventario inicial (el anexo III no la trae: se carga aparte, con su fundamento); la actual, la que corresponde a la velocidad del sector (Res. 87/2019); la exigida, la de la columna del anexo III de la línea («Clase de Vía Concesionario» en Belgrano, «Clase de Vía Mínima de la Concesión» en San Martín y Urquiza, `COLUMNA_DE_CLASE_EXIGIDA` de `src/dominio/anexoIII.ts`). `cambiarClaseDeVia(db, { segmentoId, recibida?, actual?, exigida?, acto?, actoFecha?, fundamento?, vigenteDesde? }, { actor }, reloj?)` le pone la baja a la versión vigente y crea otra; la exigida no cambia sin acto y su fecha (`cambio-invalido`, 422; también lo controla la base). Rechaza un segmento que no existe (404), uno que no es de clase, sin versión vigente o un cambio que rige desde el inicio de la vigente o antes (`cambio-invalido`, 422) y otro cambio confirmado en paralelo (`segmento-concurrente`, 409).
- **Meta y brecha** (`src/dominio/claseDeVia.ts`): dada una fecha, la clase meta del segmento es la recibida antes de la TdP + 2 años (`plazoParaLaClaseExigida`; un 29 de febrero vence el 1 de marzo) o mientras haya una OO u OP comprometida sin habilitar en sus km, y la exigida después. Cumple si la clase actual alcanza la meta (IV es la más exigente); una exigida menor que la actual se cumple («Interpretación: validar con el asesor», cláusula 9.2.3). Sin clase actual o sin meta queda «sin dato» y no cuenta como cumplido. `brechaDeClaseDeVia(conexion, { fecha, tomaDePosesion, linea?, obras? })` devuelve por línea `{ linea, kmCumplidos, kmConBrecha, kmSinDato, segmentos }` (en doble vía, cada vía cuenta sus km). La TdP y las obras comprometidas las informa quien consulta: el módulo no guarda la TdP y las obras son de otro módulo, que las dará por su puerto cuando exista.
- **Lecturas**: `atributosALaFecha(conexion, { ramal, km, fecha, via? })` devuelve el valor de cada capa en el km (los segmentos que rigen, uno por vía, o «sin dato» donde la capa tiene un hueco; nunca el valor de al lado); `huecosDeCapasALaFecha(conexion, { fecha, linea?, capas? })` lista por capa y por línea los km de los tramos concesionados sin segmento, con su total; `segmentosDeCapaALaFecha` y `versionesDelSegmento` dan los segmentos a una fecha y la historia de uno. Ninguna lectura trae una versión reemplazada: todas pasan por `leerSegmentos`.
- **Corrección de las cuatro capas que congela el acta** (`corregirSegmentoDeCapa`, `src/dominio/correccionDeCapas.ts`; T1-444): se pide sobre la versión que se leyó (`versionId`). Cada dato (vía, km o dato de la capa) se sigue por separado. `mal-cargado` lo corrige en todas las versiones seguidas que lo traían igual, desde el principio; `cambio`, desde `vigenteDesde` hasta que el dato volvió a cambiar. Lo que cambia solo al final le pone la baja a la última versión; lo demás reemplaza las versiones tocadas. La clase recibida no admite `cambio`, porque es la del inventario inicial. No parte un segmento en dos ni le da la baja.
- **Cuándo una corrección pide el acto** (422 en el campo `acto` si falta): si cambia la clase exigida, o los km, la vía o el inicio de un segmento que la trae, en los dos casos (contrato 9.6.7). Si desde un día la velocidad o la carga por eje es mayor que la del día anterior, ocupa km que no tenía o cambia de vía (anexo IV 5.2); vale para `cambio` y para corregir como `mal-cargado` lo que empezó con un cambio. Corregir como `mal-cargado` una velocidad o una carga por eje desde el inicio del segmento lleva solo el motivo.
- **Lo mismo en dos pasos** (`actoPorLoQueRegia`): se mira lo que otro segmento cargó en esos km, también en versiones reemplazadas. Pide el acto un alta, o una corrección que ocupa más km o sube el valor, con una velocidad o una carga por eje mayor que la que hubo ahí desde un día anterior. La fila de un anexo III con otra exigida que la que tuvieron esos km, o con un valor mayor, se rechaza en el informe (`superposicion`): se carga por segmento, con el acto.
- **Desde cuándo rige** (`inicio`): una carga o una importación de las capas no rige desde después de hoy (422). Un inicio mal cargado se corrige con `mal-cargado` e `inicio`, sin otros datos. Para atrás, la primera versión empieza antes. Para adelante, los días anteriores quedan sin versión y las versiones que terminaban antes dejan de valer, sin borrarse. `corregirInicioDeImportacion` lo hace de una vez con los segmentos de una importación que empiezan en `inicioAnterior`, también los de intervención; es todo o nada.
- **Importación del anexo III** (`importarAnexoIII(db, { linea, archivo, contenido, vigenteDesde }, { actor }, reloj?)`): la planilla `pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;<columna exigida>`, con la columna de la clase exigida de la línea (`clase_concesionario` en Belgrano, `clase_minima` en San Martín y Urquiza); con otra, el archivo se rechaza (`planilla-invalida`, 422). Cada fila da un segmento por capa (clase, velocidad, carga por eje e intervención) desde la vigencia de la importación, con un cambio cuyo fundamento es el anexo. Usa el informe de carga de T1-05 (`importaciones`, entradas con archivo, página, fila, motivo y texto): una celda vacía queda «sin dato» (`sin-dato`, observada; la carga por eje vacía de Belgrano no, porque no la imprime) y un valor que no se reconoce («Según Mant. SOFSA») también, con su texto (`valor-no-reconocido`); se rechazan la fila sin ramal, de longitud cero, con progresivas inválidas, con una vía que no es única, ascendente ni descendente, sin ningún atributo, superpuesta (en el archivo o con lo ya cargado), con un ramal que no está en la red (`ramal-desconocido`) o es de otra línea, y la ya cargada con otros datos. Idempotente como la de los listados. Fixtures: `fixtures/anexo-iii/` (extractos; las filas marcadas «cotejar» se cotejan con el PDF).

## Superestructura de los activos lineales

REQ-RED-011; PBCP Belgrano anexo 1, p. 24; PBCP San Martín anexo 1, p. 26; PBCP Urquiza anexo 1, p. 24–25 («Listado de Activos Lineales»); técnico 26.2.6; hallazgos 10 (LB-27), 12 (SM-24) y 13.

- **Importación** (`importarActivosLineales(db, { linea, archivo, contenido, vigenteDesde }, { actor }, reloj?)`): cada fila es un segmento de la capa `superestructura` desde la vigencia de la importación, con un cambio cuyo fundamento es el listado y la fila como origen (`origen.tipo: "activos-lineales"`). La planilla empieza por la ubicación (`pagina;fila;ramal;via;km_desde;km_hasta;longitud`: el código del ramal de la red y la vía, vacía si es única) y sigue con las columnas que imprime cada línea (`columnasDeActivosLineales`): Belgrano `tramo;situacion;tipo_durmiente;fijaciones;perfil_riel;largo_barra;balasto;toneladas_por_eje`; San Martín `division;tramo;situacion;tipo_durmiente;fijaciones;perfil_riel;largo_barra;balasto;toneladas_por_eje`; Urquiza `division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje`. Con otro encabezado el archivo se rechaza (`planilla-invalida`, 422); una línea sin listado, con `importacion-invalida` (422).
- **Todos los campos** se conservan en el valor del segmento, con el nombre de la columna en guiones (`tipo-durmiente`, `perfil-riel`, `toneladas-por-eje`…) y el texto como se imprime. Lo que el listado no informa («No Informa», «S/D», «-» o la celda vacía) queda «sin dato» con el texto original: `{ sinDato: true, texto: "No Informa" }` (`CampoSinDato`). Si es un campo de la línea de base (`CAMPOS_DE_SUPERESTRUCTURA`: tipo de durmiente, fijaciones, perfil de riel, largo de barra, balasto, toneladas por eje, durmientes por km y conservación), la fila se carga observada en el informe de carga de T1-05 (`sin-dato` si la celda está vacía, `valor-no-reconocido` con el texto si no). Se rechazan la fila sin ramal, con progresivas inválidas, de largo cero, con una vía que no es única, ascendente ni descendente, superpuesta con otra de superestructura (en el archivo o con lo ya cargado), con un ramal que no está en la red o es de otra línea, y la ya cargada con otros datos. Idempotente como la de los listados. Fixtures: `fixtures/activos-lineales/` (extractos; las filas marcadas «cotejar» se cotejan con el PDF).
- **Superestructura sin dato** (`superestructuraSinDato(conexion, { fecha, linea? })`): por línea, los km de la red operativa (`tramosOperativosALaFecha`: los tramos que rigen y no están sin operación, sin circulación ni clausurados; uno sin situación registrada cuenta como operativo, «Interpretación: validar con el asesor») con algún campo de la línea de base sin dato (`motivo: "campos-sin-dato"`, con los campos y su texto) o sin segmento de superestructura (`"sin-segmento"`), con sus km y el total (`{ linea, km, segmentos }`; en doble vía cada vía cuenta sus km). Es el listado para relevar en la transición.

## Zonas de vía

REQ-RED-021; anexo IV 5.3.1 («Registro por zona»: 3.000 UP por mes sin registro y 2.000 UP por mes con registro deficiente, que controla MAN); PBCP San Martín anexo 1, p. 21–22 y PBCP Urquiza (divisiones).

- **Qué es una zona**: el pliego no la define; por defecto es la división de cada línea («Interpretación: validar con el asesor»), con un código estable en la línea (`division-31`), su nombre, la fuente y sus límites por ramal y km. Cada km de la red operativa pertenece a exactamente una zona vigente: a lo sumo una por la exclusión de la base y el dominio; al menos una, por el cierre de la carga.
- **Alta** (`registrarZona(db, { linea, codigo, nombre, fuente, limites: [{ ramal, kmDesde, kmHasta }], vigenteDesde, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): patrón de vigencia (REQ-RED-033), con la fuente como fundamento si no se da otro. Rechaza una zona inválida, con límites que se superponen entre sí o con un ramal de otra línea (`zona-invalida`, 422), un cambio inválido (`cambio-invalido`, 422), una línea o un ramal que no están en la red (404), otra zona con el mismo código (`zona-repetida`, 409) y límites que comparten km con otra zona vigente (`zona-superpuesta`, 409; también en paralelo, con un candado por línea y la exclusión de la base).
- **Cambio de límites** (`cambiarLimitesDeZona(db, { zonaId, limites, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): pide el acto o el fundamento; le pone la baja a la versión vigente en la fecha del cambio y crea otra con los límites nuevos, así la anterior queda con su fecha (`versionesDeZona`). Para pasar km de una zona a otra, primero se achica una y después se agranda la otra, con la misma fecha. Rechaza una zona que no existe (404), un cambio que rige desde el inicio de la vigente o antes (`cambio-invalido`, 422), límites que invaden otra zona (`zona-superpuesta`, 409) y otro cambio confirmado en paralelo (`zona-concurrente`, 409).
- **Cierre de la carga** (`cerrarCargaDeZonas(db, { linea, fecha }, { actor })`): registra que cada km operativo de la línea en esa fecha tiene zona; si queda alguno sin zona se rechaza (`zonas-incompletas`, 422) con el listado en `errores` (ramal y km). Los km sin operación no frenan el cierre.
- **Lecturas**: `zonasALaFecha(conexion, { fecha, linea? })` (cada zona en la versión de ese día), `versionesDeZona(conexion, { zonaId })` y `kmSinZonaALaFecha(conexion, { fecha, linea? })` (por línea, los km operativos sin zona con su total; vacío quiere decir que cada km operativo tiene zona).

## Estaciones, apeaderos, puertos, patios y desvíos particulares

REQ-RED-012; PBCP Urquiza anexo 1, p. 27–28 (estaciones, puertos y apeaderos con km); anexo 2 de cada línea (estaciones con coordenadas; hallazgos 10, LB-28; 12, SM-27; y 13); técnico 2.1.1.19 y 5.5.1 inc. 7 y 8; reglamento operativo art. 14 y 310.

- **La estación es de `plataforma/red`** (ADR 0009 §1): `red.estaciones` (ramal y nombre, únicos en el ramal) y `red.km_de_estaciones` (su km con vigencia). El módulo guarda solo los atributos, con el id de `red.estaciones` (`estacionId`); no hay una segunda tabla de estaciones.
- **Alta** (`registrarPunto(db, { tipo, nombre, ramal, km, fuente, vigenteDesde, limitesDePatio? }, { actor })`): registra la estación con `registrarEstacion` de `@crm/red` y sus atributos en la misma transacción, la audita y publica `red-ferroviaria.punto-registrado`. El tipo es `estacion`, `apeadero`, `puerto` o `patio` (`TIPOS_DE_PUNTO`); un patio lleva `limitesDePatio: { kmInicio, kmFin }` (distintos, con el km del patio entre ellos) y los demás no. Rechaza un punto inválido (`punto-invalido`, 422), un ramal que no está en la red (404) y otra estación con el mismo nombre en el ramal (409).
- **Lectura** (`puntosALaFecha(conexion, { fecha, ramal?, linea?, tipo? })`): los puntos con atributos que rigen en la fecha, con el km de ese día (si `plataforma/red` lo cambió, la versión que regía), por ramal y km, con su posición del anexo 2 si está (`coordenadas: { latitud, longitud, latitudOriginal, longitudOriginal, origen }` o `null`).
- **Coordenadas del anexo 2** (`importarCoordenadasDelAnexo2(db, { linea, archivo, contenido, vigenteDesde }, { actor })`): la planilla es `pagina;fila;nombre;ramal;latitud;longitud`, con el código del ramal como lo imprime el anexo y las coordenadas tal como vienen. Cada coordenada se convierte de grados, minutos y segundos a grados decimales (`convertirDms` de `src/dominio/coordenadas.ts`: seis decimales; acepta `°`/`º`, `'`/`’`/`′`, `"`/`''`/`”`/`″`, coma o punto decimal en el último componente, el hemisferio adelante o atrás o el signo menos; sin hemisferio toma el de la columna, latitud sur y longitud oeste) y se guarda junto al texto original. El anexo 2 no trae km: la estación se busca por ramal y nombre (sin tildes, mayúsculas ni puntos) entre las ya cargadas. Van al informe de carga (rechazadas): la coordenada que no se puede convertir (`coordenada-invalida`: no es DMS, minutos o segundos de 60 o más, hemisferio norte o este, fuera de la zona de la concesión), la estación que no está cargada o es ambigua (`punto-desconocido`), la que ya vino en el archivo o ya tiene posición de otra fila (`duplicado`), el ramal que no está en la red o es de otra línea, la fila sin nombre o sin ramal y la ya cargada con otros datos. La fila que coincide solo con un nombre anterior a una corrección se carga y sale observada (`nombre-anterior`), con el nombre del archivo y el de la estación, y cuenta en `observadas`: puede ser de otra estación todavía sin cargar. Repetir el archivo da la misma observación. Idempotente como las demás importaciones. Publica `red-ferroviaria.coordenadas-del-anexo-2-importadas`.
- **Nombre corregido** (T1-379): el anexo sigue imprimiendo el nombre viejo. La importación busca primero por el nombre de hoy y, si ninguna estación del ramal lo tiene, por uno anterior a una corrección; así reimportar no pierde ni duplica nada. Si el archivo trae además la estación con otro nombre, la fila del nombre anterior se rechaza (`duplicado`) y el informe lo dice. `registrarPunto` rechaza (409) la estación que ya está en ese km con el nombre corregido. Los demás importadores no comparan nombres que se puedan corregir: los ramales van por su código, y los PaN y las OdA por la página y la fila del anexo.
- **Desvíos particulares** (`registrarDesvioParticular(db, { ramal, km, titular, descripcion?, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)`): el empalme con la red (ramal y km), el titular y la habilitación con su acto (patrón de vigencia, REQ-RED-033, con el acto obligatorio; rige desde `vigenteDesde` o la fecha del acto). `darDeBajaDesvioParticular(db, { desvioId, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)` le pone la baja una sola vez, posterior a la habilitación. Rechazan un desvío inválido (`desvio-invalido`, 422), un acto inválido o una baja que no corresponde (`cambio-invalido`, 422) y un ramal o un desvío que no existen (404). No se controla que el empalme caiga dentro de un tramo concesionado vigente («Interpretación: validar con el asesor»: los desvíos del inventario pueden ser anteriores al alcance).
- **Habilitados a una fecha** (`desviosParticularesHabilitados(conexion, { fecha, linea?, ramal? })`): solo los vigentes ese día (habilitación inclusive, baja exclusive), por ramal y km, con su habilitación y su baja. La publicación de esta lista es de WEB.
- **Cercanía** (`estacionesCercanas(conexion, { ramal, km, fecha, distanciaKm })`, la del puerto): ver abajo.

## Pasos a nivel

REQ-RED-013 y REQ-RED-020; PBCP Belgrano anexo 1, p. 25 y ss. («Listado de cruces ferroviales oficiales»); PBCP San Martín anexo 1, p. 35–77 (con la protección; hallazgo 12, SM-26); PBCP Urquiza anexo 1, p. 40–53 (con la provincia, sin la protección; hallazgo 13); técnico 2.1.1.18, 27.10.1 y 27.10.4; anexo IV 5.3.3.

- **Importación** (`importarPasosANivel(db, { linea, archivo, contenido, vigenteDesde }, { actor }, reloj?)`): la planilla es la misma para las tres líneas, `pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3`, con el código del ramal como lo imprime el anexo y vacío lo que el anexo no imprime. Cada celda se lee con `analizarPasosANivel` (`src/dominio/pasosANivel.ts`): la provincia por su nombre (sin tildes, mayúsculas ni puntos, y «Capital Federal», «Bs. As.») o su código; tipo `vehicular`/`peatonal`; carácter `público`/`particular`; protección «Señalización pasiva», «Barrera manual», «Barrera(s) automática(s)», «Fonoluminosa»; zona urbana, P.1 y P.3 «sí»/«no». Lo vacío, «No Informa», «S/D» o «-» queda «sin dato» (`{ sinDato: true, texto }`) y **no** se observa (lo haría con cada fila de Urquiza): sale en el listado para relevar. Un valor impreso que no se reconoce («Barrera semiautomática») también queda «sin dato» con su texto y la fila se carga observada (`valor-no-reconocido`). En Urquiza la columna tipo (p. 40–53) trae «paso a nivel» o «eje de estación» (T1-100): «paso a nivel» se carga **sin observar** la fila, con el tipo «sin dato» (texto «Paso a nivel») y el carácter «sin dato», para relevar; «eje de estación» no se carga como PaN y sale en el informe como referencia (`eje-de-estacion`), contada en `filas.referencias` y no en `rechazadas`. Se rechazan la fila sin ramal, con un km que no se puede leer (`progresiva-invalida`), el PaN que ya vino en el archivo o ya está cargado con el mismo ramal, km y denominación tal como la imprimió el anexo (`texto_del_anexo` si después se completó; `duplicado`; dos PaN en el mismo km con distinto nombre valen), el ramal que no está en la red o es de otra línea y la fila ya cargada con otros datos. La primera versión de los atributos rige desde la vigencia de la importación, con un cambio cuyo fundamento es el listado. Idempotente como las demás importaciones. Publica `red-ferroviaria.pasos-a-nivel-importados`. Fixtures: `fixtures/pasos-a-nivel/` (extractos; las filas marcadas «cotejar» se cotejan con el PDF; el de Belgrano es de ejemplo porque sus páginas quedaron fuera de la extracción de las fuentes).
- **Provincia contra la jurisdicción** (REQ-RED-020): si la provincia del anexo no es la del segmento de jurisdicción que contiene el km a la vigencia de la importación (`jurisdiccionEn`), la fila se carga igual y queda observada en el informe (`provincia-distinta`, con las dos provincias). Sin jurisdicción cargada o sin provincia en el anexo no se observa (los km sin provincia los lista `huecosDeJurisdiccion`).
- **Cambio con fecha** (`cambiarAtributosDePasoANivel(db, { pasoANivelId, proteccion?, zonaUrbana?, senalP1?, senalP3?, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): anexo IV 5.3.3, las infracciones de un PaN dependen de su protección y las de barreras automáticas solo rigen en zona urbana; por eso estos atributos se versionan. Patrón de vigencia (REQ-RED-033): le pone la baja a la versión vigente y crea otra con lo que cambia y el resto igual. No se vuelve a «sin dato». Rechaza un PaN que no existe (404), un valor que no es del pliego o un cambio vacío (`paso-a-nivel-invalido`, 422), un cambio sin acto ni fundamento, que no cambia nada o que rige desde el inicio de la vigente o antes (`cambio-invalido`, 422) y otro cambio que la base ve a la vez (`paso-a-nivel-concurrente`, 409). Dos cambios del mismo PaN se ordenan con un candado por PaN. Publica `red-ferroviaria.atributos-de-paso-a-nivel-cambiados`.
- **Completar los campos fijos** (`completarDatosFijosDePasoANivel(db, { pasoANivelId, denominacion?, provincia?, tipo?, caracter?, fundamento }, { actor })`, T1-100): lo fijo que el anexo no trae (el tipo y el carácter en Urquiza, la provincia en San Martín) se completa **una sola vez**, con el fundamento del relevamiento; la provincia va por su nombre o su código ISO. Un valor ya cargado, del anexo o completado, no se pisa (`paso-a-nivel-invalido`, 422, con cada campo): se corrige. Rechaza un PaN que no existe (404), uno dado de baja (`cambio-invalido`, 422), un completado sin campos, sin fundamento o con valores que no son del pliego (`paso-a-nivel-invalido`, 422) y el tipo «peatonal» de un PaN con autoridad vial vigente (`paso-a-nivel-invalido`, 422, campo `tipo`; técnico 27.10.4). Cada campo queda en `datos_fijos_completados_de_pasos` con el texto que imprimió el anexo (`datosFijosCompletadosDelPasoANivel(conexion, { pasoANivelId })`), la columna del PaN pasa de «sin dato» al valor y deja de salir en el listado para relevar. Audita (`completar-datos-fijos-de-paso-a-nivel`) y publica `red-ferroviaria.datos-fijos-de-paso-a-nivel-completados`. La fila del anexo (`texto` y `datos`) no cambia: reimportar el mismo archivo sigue dando el mismo informe.
- **Corregir el km y los datos del anexo** (`corregirDatosDePaso`, T1-419): también lo completado a mano. `caso` dice qué pasó. `mal-cargado`: nunca fue ese valor; el nuevo vale desde el inicio del equivocado y lo reemplaza entero (el equivocado es el último o, con `enFecha`, el que regía ese día). `cambio`: el valor nuevo rige desde `vigenteDesde`, y antes se sigue leyendo el anterior. Si ya había un valor posterior, el corregido llega hasta él (`vigenteHasta` en la respuesta). Dos tramos seguidos con el mismo valor son uno solo: después de deshacer un cambio, el valor vuelve a contar desde su principio, y ese día se puede registrar otro `cambio`. Rechaza un dato «sin dato» (se completa), una fecha anterior al inicio del PaN, un `cambio` el mismo día en que empieza un valor, un PaN dado de baja y el tipo «peatonal» en días con autoridad vial (422; técnico 27.10.4); un km al otro lado de un límite (422 `cambio-de-extension`), y la corrección que no cambia nada o deja el PaN con el ramal, el km y la denominación de otro (409). La autoridad vial no se asigna si el PaN es peatonal algún día desde que regiría, y la baja del PaN es posterior al inicio de su último valor distinto; un cambio deshecho no la frena (422).
- **Reimportar después de corregir** (T1-419): el PaN se reconoce por el ramal, el km y la denominación del anexo y también por cada km y cada denominación que tuvo, completados o corregidos, en todas las combinaciones. Ni el listado viejo, ni uno con los datos buenos, ni una mezcla lo duplican: esas filas salen como `duplicado`, y ninguno deshace la corrección.
- **Lecturas**: `pasosANivelALaFecha(conexion, { fecha, linea?, ramal?, kmDesde?, kmHasta? })` devuelve los PaN que rigen en la fecha con la versión de sus atributos de ese día (`PasoANivelDeLaRed`); con `kmDesde` y `kmHasta`, los que caen entre los dos km (el listado de un tramo: con los extremos y en cualquier orden). `versionesDelPasoANivel(conexion, { pasoANivelId })` da la historia de sus atributos. `pasosANivelSinDato(conexion, { fecha, linea? })` es el listado para relevar: cada PaN con los campos sin dato (`CAMPOS_DE_PASO_A_NIVEL`) y el texto que imprimió el anexo; lo ya relevado con `cambiarAtributosDePasoANivel` o `completarDatosFijosDePasoANivel` deja de salir. `pasosANivelCercanos` y `pasosANivelCercanosDeVarias` son las del puerto (abajo).
- **Condición legal** (REQ-RED-014; anexo IV 5.3.3; SO-PE-001 V.3.3.4; técnico 25.3.10.4): `cambiarCondicionLegalDePasoANivel(db, { pasoANivelId, condicion, antecedente?, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)` registra `autorizado` (con el antecedente de su habilitación: acto, expediente o convenio) o `no-autorizado` desde una fecha, con el patrón de vigencia (le pone la baja a la vigente, si hay). El «cruce irregular» del SO-PE-001 se registra como no autorizado («Interpretación: validar con el asesor»). Sin versión, la condición es «sin dato». Rechaza un PaN que no existe (404), una condición inválida o autorizada sin antecedente (`paso-a-nivel-invalido`, 422) y un cambio sin acto ni fundamento, que no cambia nada, que rige desde el inicio de la vigente o antes o de un PaN dado de baja (`cambio-invalido`, 422). Publica `red-ferroviaria.condicion-legal-de-paso-cambiada`.
- **Acciones legales**: `registrarAccionLegalDePaso(db, { pasoANivelId, fecha, tipo, constancia }, { actor }, reloj?)` registra una acción iniciada (fecha no futura; tipo y constancia de texto libre, porque el pliego no los enumera). Rechaza un PaN que no existe (404), una acción inválida (`paso-a-nivel-invalido`, 422) y una de fecha igual o posterior a la baja del PaN (`cambio-invalido`, 422). Publica `red-ferroviaria.accion-legal-de-paso-registrada`.
- **Exposición** (`pasosNoAutorizadosExpuestos(conexion, { fecha, linea? })`): anexo IV 5.3.3, los pasos **vehiculares** que rigen en la fecha, no autorizados ese día y sin acción legal con fecha hasta ese día, cada uno con `multaUP: 10000` (`MULTA_PASO_NO_AUTORIZADO_UP`) y el artículo. Un peatonal, uno de tipo o condición «sin dato» o uno autorizado no se expone (la regla pura es `expuestoSinAccionLegal`). `condicionesLegalesALaFecha(conexion, { fecha, linea? })` da cada PaN con su condición de ese día o «sin dato»; `historiaLegalDelPasoANivel(conexion, { pasoANivelId })`, todas las versiones de su condición, sus acciones y su baja.
- **Baja** (`darDeBajaPasoANivel(db, { pasoANivelId, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): le pone la baja al PaN y a sus versiones abiertas (atributos, condición legal y autoridad vial) desde esa fecha, con un cambio que la respalda; nada se borra y antes de la baja todo se lee igual. Rechaza un PaN que no existe (404), uno ya dado de baja o una baja sin acto ni fundamento o no posterior al inicio de alguna versión vigente (`cambio-invalido`, 422). Una baja retroactiva también se rechaza si el PaN tiene acciones legales o señales colocadas con fecha igual o posterior a la baja (`cambio-invalido`, 422, un error por hecho; T1-100): ningún hecho registrado queda después de que el paso dejó de existir. Publica `red-ferroviaria.paso-a-nivel-dado-de-baja`.
- **Baja por el cierre de un cruce irregular** (REQ-RED-014 y REQ-SUC-032; SO-PE-001 V.3.3.4; T1-41): el suscriptor `red-ferroviaria.baja-por-cierre-de-cruce` (`src/worker.ts`, `src/aplicacion/cierreDeCruce.ts`) escucha `sucesos.cruce-irregular-cerrado` por su nombre, sin importar `@crm/sucesos` (ADR 0009 §3; lo controla `src/sinCiclos.test.ts`), y lee la versión 1 con un esquema propio y tolerante (`leerCierreDeCruce`, `src/dominio/cierreDeCruce.ts`: ignora los campos de más; `cruceId` y `actaDeCierre` que faltan valen null). Con el PaN identificado (`cruceId`, o sin él el único PaN no autorizado sin baja de esa línea y ramal en ese km exacto, como dice el SPEC de sucesos), en la línea, el ramal y el km exacto del suceso, sin baja y con la condición legal «no autorizado» el día del cierre (el cruce irregular de SO-PE-001 V.3.3.4: quien escribe sucesos no puede dar de baja un PaN autorizado), lo da de baja con `darDeBajaPasoANivel` desde el día del cierre en Argentina, con acto «Cierre del cruce irregular del suceso <número> (acta <documento>)» de esa fecha y un fundamento que cita el suceso (siempre: si el worker lo procesa días después, la baja es retroactiva), autor `sistema:red-ferroviaria.baja-por-cierre-de-cruce`, y deja la referencia en `bajas_por_cierre_de_cruce` (suceso, número, acta, hora del cierre, PaN y evento; una por suceso). Es idempotente: el mismo evento, u otro del mismo suceso, no hace nada. Lo que no puede aplicar va al registro de errores `mensajes_rechazados` (una vez por evento, sin los datos del evento) con su motivo y el handler termina bien: `no-valida`, `version-desconocida`, `sin-cruce` (sin `cruceId` y ninguno o más de un PaN no autorizado sin baja en ese ramal y km: se da de baja a mano), `cruce-inexistente`, `cruce-de-otro-ramal`, `cruce-en-otro-km` (el PaN de `cruceId` está en otro km: sin artículo que fije una tolerancia se exige igualdad y va a revisión manual; pendiente de validar con el asesor), `cruce-no-irregular` (el PaN de `cruceId` está autorizado o sin condición legal registrada el día del cierre: va a revisión manual) y `baja-rechazada` (ya tenía baja o la fecha no es posterior a sus versiones vigentes). Un error de la base se propaga y el worker reintenta. `mensajesRechazados(conexion, { eventoId?, limite?, antesDe? })` lee el registro, del más nuevo al más viejo, hasta 500 por página; `antesDe` (el `id` del último de la página anterior) sigue con los más viejos.
- **Autoridad vial** (REQ-RED-015; técnico 27.10.3 a 27.10.6, Dto. 747/1988): `asignarAutoridadVialDePaso(db, { pasoANivelId, nivel, nombre, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`, con el patrón de vigencia. Solo para pasos vehiculares (o de tipo «sin dato»): un peatonal se rechaza (`paso-a-nivel-invalido`, 422); el resto de los rechazos, como la condición legal. Publica `red-ferroviaria.autoridad-vial-de-paso-asignada`. `autoridadesVialesALaFecha(conexion, { fecha, linea? })` da cada PaN vehicular (y los de tipo «sin dato», que pueden serlo y quedan a la vista para relevar) con su autoridad de ese día o «sin dato»; `versionesDeAutoridadVial(conexion, { pasoANivelId })`, su historia.
- **Señales colocadas**: `registrarSenalColocada(db, { pasoANivelId, senal, fecha, constancia }, { actor }, reloj?)` registra que el concesionario colocó la P.1 (`p1`) o la P.3 (`p3`) en una fecha no futura, con su constancia. La presencia de la señal en los atributos del PaN sigue versionándose con `cambiarAtributosDePasoANivel`. Rechaza un PaN que no existe (404), una colocación inválida (`paso-a-nivel-invalido`, 422) y la misma señal ya registrada ese día o con fecha de la baja o posterior (`cambio-invalido`, 422). Publica `red-ferroviaria.senal-de-paso-colocada`.
- **Listado por autoridad vial** (`reclamoPorAutoridadVial(conexion, { fecha, linea?, nivel?, nombre? })`): la base del reclamo de pago del técnico 27.10.4. Por cada autoridad vial que rige en la fecha (nacional, provincial y municipal, por nombre; al final la «sin dato»), sus PaN no peatonales que rigen ese día con las señales colocadas hasta ese día y la fecha de cada colocación. Un PaN sin colocaciones no sale, y tampoco uno dado de baja antes de la fecha consultada (para reclamar lo colocado antes de una baja se consulta a una fecha anterior). Con `nivel` o `nombre` (sin distinguir mayúsculas), solo esa autoridad.

## Obras de arte

REQ-RED-017, REQ-RED-018, REQ-RED-007 y REQ-RED-020; PBCP Belgrano anexo 1, p. 57–88 (leyenda de códigos en la p. 88); PBCP San Martín anexo 1, p. 28–33 (hallazgo 12, SM-25); PBCP Urquiza anexo 1, p. 30–38 (hallazgo 13); técnico 2.1.1.15, 26.2.6 y 27.9.1; anexo IV 5.3.1.1 y 5.3.1.2.

- **Importación** (`importarObrasDeArte(db, { linea, archivo, contenido, vigenteDesde }, { actor })`): la planilla es la misma para las tres líneas, `pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones`, con vacío lo que el anexo no imprime. `analizarObrasDeArte` (`src/dominio/obrasDeArte.ts`) lee el tipo («Puente metálico», «Puente de hormigón», «Alcantarilla», «Viaducto», «Túnel», «Puente a desnivel»; el «Obra de arte» genérico de Urquiza queda «sin dato» con su texto), el tablero («Abierto», «Cerrado»; solo en puentes y viaductos, o si no se sabe la clase), la longitud y la luz en m (coma decimal; «Solo menores a 10 mt» queda «sin dato» con su texto), la provincia como en los PaN y cada estado como una lista de códigos (`B`, `R`, `M`, `MB`, `EA`, `CB`, `FB`, `CR`, `ES`, separados por espacio, coma o guion) que se guardan con su significado (`CODIGOS_DE_ESTADO`). Lo vacío queda «sin dato» y no se observa; lo impreso que no se reconoce queda «sin dato» con su texto y la fila se carga observada (`valor-no-reconocido`). Las filas de «eje de estación» de Urquiza **no se cargan como OdA**: quedan en el informe como referencia (`eje-de-estacion`) y se cuentan aparte (`filas.referencias`). Se rechazan la fila sin ramal, con un km ilegible, la OdA que ya vino o ya está cargada con el mismo ramal, km y tipo (`duplicado`), el ramal que no está en la red o es de otra línea y la fila ya cargada con otros datos. Idempotente como las demás importaciones. Publica `red-ferroviaria.obras-de-arte-importadas`. Fixtures: `fixtures/obras-de-arte/` (extractos; las filas «cotejar» se cotejan con el PDF; el de Belgrano es de ejemplo).
- **Fuera de la concesión** (REQ-RED-007): con los límites que rigen en la vigencia de la carga (`limitesALaFecha`), la OdA cuyo km queda estrictamente más allá de un límite de su ramal (del lado de las progresivas mayores, `limiteSuperado` de `src/dominio/limites.ts`) se carga con `alcance: "fuera-de-la-concesion"` y queda observada (`fuera-de-la-concesion`, con el km del límite); justo en el límite sigue dentro. El «eje de estación» más allá de un límite (Posadas km 598,199) también sale en el informe con ese motivo. Las estaciones registradas con `registrarPunto` salen en `puntosALaFecha` con `alcance` contra los límites que rigen en la fecha consultada.
- **Provincia contra la jurisdicción** (REQ-RED-020): como en los PaN, la OdA cuya provincia del anexo no es la de la jurisdicción del km se carga igual, observada (`provincia-distinta`).
- **Calificación** (REQ-RED-018; técnico 27.9.1): la carga guarda la del **inventario inicial** con la fecha de la carga, a partir del primer código B, R, M o MB del estado general (EA y los demás de Belgrano no califican; sin estado general no hay). «MB» se toma como «bueno» («Interpretación: validar con el asesor»: el pliego solo usa tres niveles) y conserva el valor original. `calificarObraDeArte(db, { obraDeArteId, calificacion, fecha, inspector, observaciones? }, { actor }, reloj?)` agrega la de una inspección (`bueno`, `regular`, `malo` o el código del anexo), con fecha no futura e inspector; la del inventario inicial no se pisa: una inspección de esa fecha o anterior se rechaza (`calificacion-invalida`, 422), igual que una calificación, fecha o inspector inválidos; una OdA que no existe, 404. Publica `red-ferroviaria.obra-de-arte-calificada`. La **vigente a una fecha** es la última con fecha **anterior** a ese día, como dice el criterio del requisito (a igual fecha, la registrada después): una inspección rige desde el día siguiente al de su fecha, y la del inventario inicial, desde el día siguiente al de la carga (T1-100).
- **Lecturas**: `obrasDeArteALaFecha(conexion, { fecha, linea?, ramal?, kmDesde?, kmHasta? })` devuelve las OdA cargadas hasta la fecha (`ObraDeArteDeLaRed`) con la calificación vigente ese día (o `null`); `calificacionesDeObraDeArte(conexion, { obraDeArteId })`, su historia. `obrasDeArteParaRelevar(conexion, { fecha, linea? })` es el listado para relevar: cada OdA con los campos sin dato (`CAMPOS_DE_OBRA_DE_ARTE`: tipo, tablero, longitud —falta si tampoco está la luz—, material y provincia) y el texto del anexo. Un puente sin el dato del tablero sale acá porque cambia la multa (anexo IV 5.3.1.1: × 1,5 en tablero abierto). `obrasDeArteCercanas` es la del puerto (abajo).

## Otros activos de la infraestructura

REQ-RED-019; técnico 26.1.1, 25.4.1.2.11 y 27.10.9; anexo 7 de cada línea (ADV y barreras automáticas).

- **Taxonomía** (`TAXONOMIA_DE_ACTIVOS` de `src/dominio/activos.ts`): cada clase con su categoría del técnico 26.1.1 (`CATEGORIAS_DE_ACTIVO`): `aparato-de-via` (superestructura), `terraplen` (subestructura y terraplenes), `obra-de-arte` (obras de arte), `paso-a-nivel` y `paso-elevado` (pasos a nivel y pasos elevados), `barrera-automatica`, `senal`, `enclavamiento`, `telecomunicaciones` y `energia` (señalamiento, telecomunicaciones y energía), `drenaje` (drenajes) e `instalacion-de-apoyo` (instalaciones de apoyo a la operación). Las OdA y los PaN tienen inventario propio con su listado del pliego y no se registran como activo genérico.
- **Alta** (`registrarActivo(db, { clase, ramal, km? | kmDesde?, kmHasta?, descripcion, fuente, vinculo?, vigenteDesde }, { actor })`): un activo puntual lleva `km`; uno lineal, `kmDesde` y `kmHasta` (distintos; se guardan ordenados). El vínculo opcional es `{ tipo, id }` con el tipo `activo`, `paso-a-nivel`, `obra-de-arte` o `punto` (el `estacionId` de un patio), y tiene que existir y ser del mismo ramal (la barrera a su PaN, el ADV a su patio). Rechaza un activo o un vínculo inválidos (`activo-invalido`, 422) y un ramal que no está en la red (404). Publica `red-ferroviaria.activo-registrado`. `activosALaFecha(conexion, { fecha, linea?, ramal?, clase? })` da los registrados hasta la fecha, por ramal y km.
- **Tablero de la carga** (`tableroDeLaCarga(conexion, { fecha, linea? })`): una fila por clase de la taxonomía (`FilaDelTablero`: `clase`, `nombre`, `categoria`, `conListado`, `cantidad`, `pendienteDeRelevamiento`), en el orden del 26.1.1. Las OdA cuentan desde su inventario, los PaN que rigen en la fecha desde el suyo y el resto desde los activos. Una clase sin listado en el pliego y con cero elementos sale «pendiente de relevamiento».

## Eje georreferenciado, capa de la concesión y calibración

REQ-RED-024; técnico 25.2.14.2 (planimetría en Gauss-Krüger POSGAR 07); PBCG 2.1.1.85 a 2.1.1.87 (mapa de la red); circular 5, C62 (capa geográfica a partir del anexo I).

- **El eje es de `plataforma/red`** (ADR 0009 §1): `red.ejes` (versiones con vigencia) y `red.puntos_fijos`. El módulo no guarda geometría: escribe con `registrarEje` y `registrarPuntoFijo` de `@crm/red` dentro de la transacción de su caso de uso.
- **Alta** (`registrarEjeDeRamal(db, { ramal, vertices, kmInicial, kmFinal, vigenteDesde?, acto?, actoFecha?, fundamento? }, { actor }, reloj?)`): `vertices` es la línea en WGS 84 (`[lon, lat]`, al menos dos) y `kmInicial`/`kmFinal` el km de su primer y su último vértice (pueden ser descendentes), que quedan como puntos fijos de la calibración desde la misma fecha. El eje que regía queda con su baja y ningún km guardado cambia. Registra el cambio en `cambios` (recurso `eje/<ramal>`, tipo `eje`, con acto o fundamento: REQ-RED-033), audita y publica `red-ferroviaria.eje-registrado`. Rechaza un eje inválido (`eje-invalido`, 422), un cambio sin acto ni fundamento (`cambio-invalido`, 422), un ramal que no está en la red (404) y una versión que no es posterior a la vigente (`vigencia-superpuesta`, 409). Los puntos fijos de obra cada 500 m (REQ-RED-025, etapa 4) afinan la calibración después; si un eje nuevo cambia los km de sus extremos, los puntos fijos de los extremos anteriores siguen vigentes hasta que se les dé la baja.
- **Capa de la concesión** (`capaDeLaConcesion(conexion, { fecha, linea?, sistema?, faja? })`): un `FeatureCollection` GeoJSON con un `Feature` por cada tramo del alcance vigente a la fecha (REQ-RED-001; los que todavía no rigen o ya tienen su baja no están), con la geometría del eje entre sus km y las propiedades `tramoId`, `linea`, `ramal`, `kmDesde`, `kmHasta`, `operativo` (su situación a la fecha no es una de las no operativas de REQ-RED-005) y `longitudM`. Los tramos del alcance sin geometría salen en `sinGeometria` con el motivo: `sin-eje`, `sin-calibrar` (menos de dos puntos fijos, o puntos fijos que no avanzan en el mismo sentido) o `km-fuera-del-eje`. `sistema` es `wgs84` (por omisión, EPSG 4326) o `posgar07`: en la faja pedida (`faja` de 1 a 7) o, si no se pide, en la que corresponde al centro de la capa, toda la capa en una sola faja (`sistema: { nombre, epsg, faja }`). Rechaza una fecha (`ubicacion-invalida`) o un sistema o faja inválidos (`sistema-de-coordenadas-invalido`), los dos 400.
- **Calibración contra las estaciones del anexo 2** (`calibracionContraEstaciones(conexion, { fecha, umbralM, linea?, ramal? })`): para cada estación con coordenadas del anexo 2 (`coordenadas_de_puntos`) y su km vigente a la fecha, la posición que da ese km sobre el eje (`kmACoordenada`) y la distancia geodésica a la del anexo, en metros al centímetro. Devuelve `estaciones` (todas las medidas, por ramal y km, cada una con `anexo2` y `sobreElEje` en WGS 84 y en POSGAR 07 con su faja y EPSG), `paraCalibrar` (las que superan `umbralM`, de la más lejana a la más cercana) y `sinPosicionSobreElEje` (las que no se pueden ubicar sobre el eje, con el motivo). El umbral lo fija quien consulta (lo configura la app o la pantalla que lo use); el control no corrige nada (contrato 5.2.7). Rechaza un umbral que no es mayor que cero (`umbral-invalido`, 400) y una fecha inválida (400).

## Importación de los listados de ramales

PBCP Belgrano anexo 1, p. 22; PBCP San Martín anexo 1, p. 24; PBCP Urquiza anexo 1, p. 21–22; contrato 5.2.7; hallazgos 09, 10, 12 y 13. `importarListadoDeRamales(db, { linea, archivo, contenido, vigenteDesde }, { actor })` carga un listado de una línea y devuelve `{ importacionId, huella, informe, tramosNuevos }`. Rechaza una entrada inválida (`importacion-invalida`, 422), un archivo sin el encabezado del listado (`planilla-invalida`, 422) y una línea que no está en la red (404); las filas con problemas no frenan la carga: quedan en el informe.

- **Formato** (`leerPlanilla`, `src/dominio/planilla.ts`): la transcripción del PDF a texto separado por punto y coma, con el encabezado `pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion` (`vias` y `km_via` vacías en las líneas que no los imprimen). Las líneas vacías y las que empiezan con `#` son notas. Las filas `TOTAL` traen los totales impresos: el concepto en `entre` (`en operación`, `sin operación`, `km de ramal` o vacío, `km-vía`, `km-vía en operación`, `km-vía sin operación`) y la cifra en `longitud` o `km_via`. Fixtures: `fixtures/listados/` (extractos; las filas marcadas «cotejar» se cotejan con el PDF).
- **Cada fila** (REQ-RED-002): el código de ramal pasa a id de la red (`idDeRamal`: «C14» → `c14`); el ramal que falta se da de alta en la línea del listado. La longitud es la diferencia de progresivas en valor absoluto; si difiere de la impresa en más de 1 m la fila se carga observada (`longitud-distinta`) con las dos cifras; lo mismo con el km-vía impreso frente a vías × longitud (`km-via-distinto`). Los tramos de un ramal no se superponen: ni entre filas del archivo ni con los tramos ya cargados. El tramo que queda más allá de un límite de la concesión (del lado de las progresivas mayores; REQ-RED-007) se carga marcado «fuera de la concesión», sin tramo de la red, y queda observado en el informe; el que cruza un límite se rechaza. El tramo concesionado se registra con `registrarTramo` y origen `anexo-i` (línea, página y fila), con su primera situación (REQ-RED-005).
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

Desde T1-06 la respuesta de `tramo` con `dentro: true` trae además dos campos (opcionales en la interfaz, así las implementaciones en memoria de los consumidores siguen valiendo):

- `situacion`: la situación del tramo que regía en la fecha (`SituacionDelTramo`: `situacionId`, `tramoId`, `linea`, `ramal`, `situacion`, `causa`, `habilitacion`, `vigenteDesde`, `vigenteHasta`, `cambio`), o `null` si el tramo no tiene una registrada (REQ-RED-005). Con `dentro: false`, `situacion` sigue siendo la marca «fuera de la concesión».
- `clase`, `velocidad` y `cargaPorEje` (desde T1-07, REQ-RED-008 y REQ-RED-009): cada uno `AtributoDelKm`, la lista de segmentos que rigen en ese km (uno por vía, dos en doble vía; `ValorDelKm`: `segmentoId`, `via`, `kmDesde`, `kmHasta`, `valor`, `vigenteDesde`, `vigenteHasta`) o «sin dato» (`SIN_DATO`). `clase.valor` es `{ recibida, actual, exigida }`, `velocidad.valor` `{ kmPorHora }` y `cargaPorEje.valor` `{ toneladas }`.
- `zona` (desde T1-08, REQ-RED-021): la zona de vía del km a la fecha (`ZonaDelKm`: `zonaId`, `linea`, `codigo`, `nombre`, `limite: { ramal, kmDesde, kmHasta }`, `vigenteDesde`, `vigenteHasta`), en la versión de los límites que regía ese día, o `null` si el km no tiene zona. Dos zonas contiguas: el km que comparten es de la que empieza ahí.
- `responsables`: `{ mantenimiento, circulacion }`, cada uno `ResponsableDelKm` (`porDefecto`, `responsableId`, `empresa`, `tipo`, `instrumento: { acto, fecha }`, `autorizacion`, `kmDesde`, `kmHasta`, `vigenteDesde`, `vigenteHasta`): la asignación que rige en ese km o el concesionario por defecto (REQ-RED-006).

Desde T1-09 el puerto suma un método, opcional en la interfaz por la misma razón (la implementación de `crearConsultasDeRed()` siempre lo trae):

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `estacionesCercanas(conexion, { ramal, km, fecha, distanciaKm })` | Ubicación por ramal y km a una fecha y la distancia en km (0 a 1.000) | Las estaciones, apeaderos, puertos y patios del ramal que rigen en la fecha a menos de `distanciaKm` del km (la distancia justa cuenta), sobre las progresivas del ramal y del más cercano al más lejano (`EstacionCercana`: `estacionId`, `nombre`, `ramal`, `km`, `distanciaKm`, `tipo` o `null` si la estación está en `plataforma/red` sin atributos, `coordenadas: { latitud, longitud }` o `null`, `vigenteDesde`, `vigenteHasta`). Una distancia inválida se rechaza con `ubicacion-invalida` (400) (REQ-RED-012) |

Desde T1-10 suma otro, también opcional en la interfaz:

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `pasosANivelCercanos(conexion, { ramal, km, fecha, distanciaKm })` | Ubicación por ramal y km a una fecha y la distancia en km (0 a 1.000) | Los pasos a nivel del ramal a menos de `distanciaKm` del km (la distancia justa cuenta), del más cercano al más lejano, con los atributos que regían en la fecha (`PasoANivelCercano`: `pasoANivelId`, `linea`, `ramal`, `km`, `distanciaKm`, `denominacion`, `tipo`, `caracter`, `proteccion` y `zonaUrbana`, cada uno su valor o «sin dato» `{ sinDato: true, texto }`). SUC los usa para la recurrencia. Una distancia inválida se rechaza con `ubicacion-invalida` (400) (REQ-RED-013) |

Desde T1-391 suma la misma consulta para varias ubicaciones, también opcional en la interfaz (para los listados que hoy preguntan por fila, como la recurrencia del tablero de SUC):

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `pasosANivelCercanosDeVarias(conexion, ubicaciones)` | Una lista de hasta 200 ubicaciones (`MAXIMO_DE_UBICACIONES_POR_CONSULTA`, exportada en `contratos.ts`), cada una `{ ramal, km, fecha, distanciaKm }` | Una lista de `PasoANivelCercano` por ubicación, en el mismo orden (vacía si no hay pasos; una ubicación repetida se contesta cada vez), igual a la de `pasosANivelCercanos`: las dos usan la misma lectura. Hace una sola consulta a la base sin importar cuántas ubicaciones reciba; con una lista vacía devuelve `[]` sin consultar. Una ubicación inválida rechaza todo el pedido, sin consultar, con el mismo código que de a una (`ubicacion-invalida`, 400, o `km-invalido`, 422) y su lugar en `errores[].campo` (`ubicaciones/3/km`, desde 0). Más del máximo, o algo que no es una lista, se rechaza con `ubicacion-invalida` (400) (REQ-RED-013) |

Desde T1-120 suma la consulta de un PaN por su id, también opcional en la interfaz (SUC la usa en T1-118 para validar el cruce antes de publicar el cierre):

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `pasoANivel(conexion, { id, fecha })` | El `pasoANivelId` y una fecha | `{ id, linea, ramal, km, vigente }` (`PasoANivelPorId`), o `null` si no existe (también si el id no tiene forma de id). `vigente` dice si el PaN regía ese día: una versión de sus atributos cubre la fecha y no tiene su baja para entonces. Un PaN dado de baja sigue existiendo, con `vigente: false` desde el día de su baja (contrato 24.3.3); también antes de que el listado lo cargara. Una fecha inválida se rechaza con `ubicacion-invalida` (400) (REQ-RED-013 y REQ-RED-014) |

Desde T1-12 suma otro, también opcional en la interfaz:

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `obrasDeArteCercanas(conexion, { ramal, km, fecha, distanciaKm })` | Ubicación por ramal y km a una fecha y la distancia en km (0 a 1.000) | Las obras de arte cargadas hasta la fecha del ramal a menos de `distanciaKm` del km (la distancia justa cuenta), de la más cercana a la más lejana (a igual distancia, por km), con `ObraDeArteCercana`: `obraDeArteId`, `linea`, `ramal`, `km`, `distanciaKm`, `tipo` y `tablero` (su valor, «sin dato» o `null` si la clase no tiene tablero), `alcance` y la calificación vigente en la fecha (`{ calificacion, valorOriginal, fecha, origen }` o `null`). Una distancia inválida se rechaza con `ubicacion-invalida` (400) (REQ-RED-017 y REQ-RED-018) |

Desde T1-14 suma la **ficha de una ubicación** (REQ-RED-035 y REQ-RED-033; técnico 9.2.1 inc. 2 y 25.3.7.10), también opcional en la interfaz:

| Método | Recibe | Devuelve |
| --- | --- | --- |
| `ficha(conexion, consulta)` | `ConsultaDeFicha`: `{ ramal, km }` o `{ coordenada, ramal? }` (`{ wgs84: { lon, lat } }` o `{ posgar07: { x, y } }`), más `fecha`, `distanciaKm` (0 a 1.000), y opcionales `tomaDePosesion` y `obras` (las OO y OP comprometidas, `ObraComprometida[]`) para la clase meta | `FichaDeUbicacion`: `ramal`, `km` (a la milésima), `fecha`, `distanciaKm`, `proyeccion` (`{ coordenada, enEje, desvioM }` o `null` si se consultó por km), `dentro`, `tramo` (o `null`), `situacion` (sin el cambio; `null` si el tramo no tiene, o la marca «fuera de la concesión»), `responsables` (o `null` fuera de la concesión), `clase` (cada segmento con `meta: { meta, criterio, obra }`, o `null` si no se conoce la TdP), `velocidad`, `cargaPorEje`, `jurisdiccion` (`{ provincia, departamento, municipio, segmento }` o `null`), `zona`, y `estaciones`, `pasosANivel` y `obrasDeArte` a menos de `distanciaKm` con sus km (las mismas formas que los métodos de cercanía) |

- **Coordenada**: se proyecta con `coordenadaAKm` de `plataforma/red` sobre el eje vigente a la fecha del ramal pedido o, sin ramal, del ramal cuyo eje pasa más cerca. El km sigue siendo la fuente de verdad: la ficha por coordenada es la del ramal y km proyectados, con `desvioM` para que el consumidor juzgue si el punto está sobre la vía. Sin ningún eje vigente a la fecha se rechaza con `red-sin-eje` (422); con un ramal sin eje, `ramal-sin-eje` (422).
- **Clase meta**: la TdP sale de la consulta o, si no viene, de `crearConsultasDeRed({ tomaDePosesion })`; sin ninguna, `meta` es `null` (no se inventa). Una TdP mal escrita se rechaza con `ubicacion-invalida` (400).
- **A una fecha pasada** devuelve las mismas versiones con los mismos valores que regían ese día; lo único que puede aparecer de más es el `vigenteHasta` de una versión que dejó de regir después.
- **Sin datos personales ni filtro por usuario** (ADR 0009 §2): la situación va sin `cambio` (que dice quién la cargó) y la calificación de las OdA sin el inspector. La ficha no recibe usuario; autorizar es del consumidor.

**Asignaciones de red** (ADR 0009 §4): `crearAsignacionesDeRed({ empresaConcesionaria? })` de `src/consultas.ts` devuelve `{ ramalesAsignados(conexion, { empresa, fecha }) }` con la forma exacta de la interfaz `AsignacionesDeRed` que define `plataforma/identidad` (T1-83) y que `apps/api` inyecta sin adaptador (T1-84). Devuelve `{ linea, ramal }[]` ordenada; una fecha inválida se rechaza con `ubicacion-invalida` (400) y una empresa con un identificador inválido no tiene ramales.

**Estabilidad:** la interfaz crece agregando métodos o campos opcionales (la ficha completa de REQ-RED-035 llegó con T1-14; los PaN cercanos llegaron con T1-10, en lote con T1-391, y las OdA cercanas con T1-12). Quitar o cambiar un método o un campo es un cambio incompatible que actualiza a todos los consumidores en la misma tarea.

## Progresivas y la red a una fecha

- **Km de los listados** (REQ-RED-003; técnico 25.3.7.10): `normalizarKm` (`src/dominio/km.ts`) acepta un número o un texto con punto de miles, coma decimal, espacios y el prefijo «km» («7.165,092», «1 234,5», «km 12,345») y devuelve el km con sus milésimas exactas. Rechaza (`km-invalido`, 422) lo que no es un km, más precisión que el metro (salvo ceros de más) y lo ambiguo: sin coma, un punto solo con tres cifras detrás de un grupo de una a tres («1.200») puede ser de miles o decimal y no se adivina; con otro largo («12.5», «1234.567») es decimal.
- **Progresivas descendentes** (técnico anexo III, ramal F1 de Belgrano): `longitudDelTramo` y `tramosEntre` (rango en cualquier orden) dan lo mismo para un ramal descendente que para uno ascendente, como ya lo hacían `situacionEnLaConcesion` y la superposición.
- **Cambio de progresivas** (técnico 24.1.3): `cambiarProgresivas(db, { tramoId, kmDesde, kmHasta, acto, actoFecha, vigenteDesde?, fundamento? }, { actor }, reloj?)` exige el acto que lo ordena y su fecha (rige desde ella si no se dice otra), solo cambia la versión que rige sin baja y desde después de su inicio, y no deja que el tramo pase a superponerse con otro del ramal (`tramo-superpuesto`, 409). Rechaza un tramo con un pedido de desafectación sin respuesta (`pedido-en-curso`, 409; contrato 6.3.4): con una versión nueva, la aprobación ya no le podría poner la baja. Devuelve la versión nueva (`VersionDeTramo` de `src/contratos.ts`).
- **Patrón de vigencia** (REQ-RED-033): `validarCambio` (`src/dominio/vigencia.ts`) es la regla que siguen todos los cambios del módulo: fecha de vigencia, acto con fecha o fundamento, autor y, si rige desde antes de hoy, fundamento obligatorio y marca `retroactivo`. «Hoy» es la fecha de Argentina del `Reloj` inyectado. El cambio queda en `cambios`, en la versión que crea y en la auditoría de la plataforma (`antes` y `despues`).
- **Traducción entre versiones** (REQ-RED-003): `traducirUbicacion(conexion, { ramal, km, fecha, aFecha })` lee la ubicación con la versión que regía en `fecha` y la lleva a la versión del mismo tramo que rige en `aFecha`. El punto de la vía no se mueve: conserva la fracción del recorrido desde el km desde (`traducirKm`), así un corrimiento suma lo mismo a cada km, una inversión de sentido lo refleja y una remedición lo reparte. Si no cae en un tramo o el tramo no rige en `aFecha`, queda «fuera de la concesión».
- **La red a una fecha** (REQ-RED-033; anexo IV 5): `tramosALaFecha(conexion, { fecha, ramal? })` devuelve cada tramo en la versión que regía ese día, con el cambio que la creó; `versionesDelTramo` trae toda su historia.

## Rutas HTTP

### Lecturas

Son `GET`, con `config.permiso` `{ accion: "leer", recurso: "red-ferroviaria.red" }`, la entrada validada con esquema, errores problem+json (RFC 9457) y su entrada en el OpenAPI. Leen a una fecha explícita y nunca devuelven el autor de un cambio ni el actor de una importación. El alcance del usuario (`filtroDeAlcance` de `@crm/identidad`) se aplica en la consulta por línea y ramal; la empresa no restringe la red, que son datos maestros no reservados (ADR 0009 §2), salvo un alcance sin ninguna empresa, que no ve nada. Pedir una línea, un ramal, un tramo o una importación fuera del alcance responde 404.

| Ruta | Qué devuelve |
| --- | --- |
| `/red/ramales` | Los ramales por línea que el usuario ve (el selector de alcance de la web) |
| `/red/tramos?fecha&linea&ramal&limite&cursor` | Los tramos que regían a la fecha (REQ-RED-001 y REQ-RED-033), por ramal y km, paginados con cursor |
| `/red/tramos/:tramoId` | Las versiones de un tramo (REQ-RED-003) |
| `/red/ficha?fecha&distanciaKm&(ramal&km \| lon&lat \| x&y)&tomaDePosesion` | La ficha de una ubicación (REQ-RED-035); `distanciaKm` por omisión 1 |
| `/red/importaciones?linea&listado&limite&cursor` y `/red/importaciones/:importacionId` | Las importaciones con el resumen y el informe de carga completo (REQ-RED-004); un informe es de una línea entera, así que no lo ve quien tiene el ramal restringido |
| `/red/segmentos-de-capa?fecha&ramal&capa` | Los segmentos de las capas de la vía de un ramal (REQ-RED-008), con el `versionId` que pide una corrección; sin paginar |
| `/red/relevar/huecos?fecha&linea` | Km sin capa (REQ-RED-008), sin jurisdicción (REQ-RED-020) y sin zona (REQ-RED-021) |
| `/red/relevar/sin-dato?fecha&linea` | Superestructura (REQ-RED-011), PaN (REQ-RED-013) y OdA (REQ-RED-017) sin dato |
| `/red/relevar/calibracion?fecha&umbralM&linea&ramal` | El control del eje contra las estaciones del anexo 2 (REQ-RED-024) |

En los listados para relevar, con el ramal restringido el total de km de cada línea se recalcula con lo que el usuario ve.

### Carga inicial y correcciones

T1-379; contrato 5.4.2, 6.2.1 y 7.2.10.2; plan/decisiones.md, 2026-12-22. Son `POST`, responden 201, con `config.permiso` `{ accion: "escribir", recurso: "red-ferroviaria.red" }`, y no hay ninguna `DELETE`: la base también rechaza el borrado. Cada una audita y publica en la misma transacción que escribe.

- **Quién:** el rol `concesionario` de la empresa concesionaria, con alcance sobre la línea y el ramal; los demás, 403. Un listado, una línea, un ramal nuevo y el nombre de una línea piden la línea entera: quien tiene el ramal restringido recibe 403. Lo que está fuera del alcance responde 403 y no 404 como en las lecturas; lo que no existe, 404.
- **Códigos:** 400 entrada mal formada (también un texto con U+0000 o un surrogate suelto, o un id con ceros adelante), 409 si ya está cargado, 422 si no cumple una regla del pliego.
- **Sin conversión de tipos:** a diferencia de las lecturas, el cuerpo se valida con `coerceTypes: false` (`validarSinConvertirTipos`): un `null` donde va un número o un sí/no, o un número mandado como texto, responde 400. Con la conversión de Fastify, un `km: null` se guardaría como 0.

| Ruta (`/red/carga-inicial/…`) | Qué carga |
| --- | --- |
| `lineas` | Una línea: `belgrano`, `san-martin` o `urquiza` (otra, 422 `linea-fuera-de-la-concesion`) |
| `ramales` | Un ramal sin tramos, para poder registrar sus límites antes del listado |
| `limites` | Un límite de la concesión (`registrarLimite`) |
| `listados-de-ramales` | El listado de ramales: ramales que falten, tramos y su primera situación (`importarListadoDeRamales`) |
| `estaciones` | Un lote de hasta 500 puntos de una línea, todos o ninguno (`registrarPunto`); el error dice cuál falló (`estaciones/3/km`, desde 0) |
| `coordenadas-de-estaciones` | El anexo 2 (`importarCoordenadasDelAnexo2`) |
| `pasos-a-nivel`, `obras-de-arte` | Los listados del anexo 1 (`importarPasosANivel`, `importarObrasDeArte`) |
| `anexo-iii` | La clase actual y la exigida, la velocidad, la carga por eje y la intervención (`importarAnexoIII`) |
| `activos-lineales` | La superestructura (`importarActivosLineales`) |
| `segmentos-de-capa` | Un segmento de clase, velocidad, carga por eje o superestructura (`cargarSegmentoDeCapa`), con su acto o su fundamento; la exigida pide el acto y la recibida, el fundamento |
| `clase-de-via-recibida` | La Clase de Vía recibida de un segmento ya cargado (`cargarClaseRecibida`): `versionId`, `recibida` y `fundamento`. Desde el principio del segmento; si ya la tiene, 409 |
| `ejes` | El eje de un ramal (`registrarEjeDeRamal`) |
| `situaciones` | La situación de un tramo distinta de la del listado (`cambiarSituacion`) |
| `responsables` | Un responsable de mantenimiento o de circulación (`asignarResponsable`) |

- **Orden desde una base recién migrada:** líneas, ramales con límite, límites, listados de ramales, estaciones, coordenadas, PaN y OdA; ejes, situaciones, responsables, anexo III y activos lineales, después del listado; la clase recibida, después del anexo III.
- **Progresivas de las capas (T1-444):** las dos de cada segmento caen en un tramo del ramal que rija desde ese día. En una importación, la fila que no cumple se rechaza en el informe (`fuera-de-la-concesion`); en las demás rutas, 422 `segmento-invalido`. No se miran los km del medio: los listados del pliego dejan huecos entre tramos.
- **Hasta cuándo:** la carga de una línea vale mientras no tenga su Acta de TdP (`inventarios_de_inicio`). Después, toda la carga inicial de esa línea responde 409 `carga-inicial-cerrada`: lo que se agrega es un cambio de extensión (T1-382). El control toma el mismo candado que `registrarActaDeTdP`.
- **Repetir una importación** no responde 409: da 201 con el mismo informe y `nuevos: 0` (REQ-RED-004). Las demás cargas repetidas responden 409.
- Un cambio que rige desde antes de hoy (`ejes`, `situaciones`, `responsables`) exige `fundamento` (REQ-RED-033). El cuerpo tiene el límite de Fastify, 1 MiB.

| Ruta (`/red/correcciones/…`) | Qué corrige |
| --- | --- |
| `nombres` | Un error de tipeo en el nombre de una línea, un ramal o una estación (`corregirNombre` de `@crm/red`). No guarda versiones: el anterior y el motivo quedan en la auditoría. Un cambio de nombre real, con acto y fecha, no va por acá |
| `km-de-estaciones` | El km de una estación desde una fecha; no la pasa al otro lado de ningún límite (422 `cambio-de-extension`), ni saca un patio de los suyos, ni repone una dada de baja (422) |
| `progresivas` | Las progresivas de un tramo sin cambiarle el largo, con el acto de la AC (`cambiarProgresivas`); otro largo, o pasar entero o en parte al otro lado de un límite de la concesión, 422 `cambio-de-extension` |
| `pasos-a-nivel` | Protección, zona urbana, P.1 y P.3 desde una fecha (`cambiarAtributosDePasoANivel`) |
| `datos-sin-dato-de-pasos-a-nivel` | Denominación, provincia, tipo y carácter que el anexo dejó sin dato, una sola vez (`completarDatosFijosDePasoANivel`) |
| `datos-de-pasos-a-nivel` | Km, denominación, provincia, tipo y carácter ya cargados, con `caso` `mal-cargado` o `cambio` (`corregirDatosDePaso`) |
| `condicion-legal-de-pasos-a-nivel` | La condición legal desde una fecha (`cambiarCondicionLegalDePasoANivel`); la que ya rige, 409 |
| `segmentos-de-capa` | La vía, los km o los datos de un segmento de clase, velocidad, carga por eje o superestructura, con `caso` `mal-cargado` o `cambio`, o su `inicio` (`corregirSegmentoDeCapa`). Una versión que ya no vale, 409 `segmento-concurrente` |
| `inicio-de-importaciones` | El inicio de los segmentos de una importación del anexo III o de los activos lineales: `importacionId`, `inicioAnterior`, `inicio` (`corregirInicioDeImportacion`). Pide alcance sobre la línea entera; si ninguno empieza en `inicioAnterior`, 409 |

- Toda corrección lleva `motivo` (sin él, 422 `motivo-obligatorio`), que queda como fundamento del cambio. Valen también después del Acta de TdP: el inventario congelado guarda su propia copia y no cambia.
- La `vigenteDesde` de una corrección no puede ser posterior a hoy (fecha civil argentina; 422 `cambio-invalido`).
- **Qué se deshace:** el nombre, con otra corrección. El km de una estación, las progresivas y la protección, la zona urbana y las señales de un PaN, solo desde una fecha posterior a la de la corrección: para las fechas ya cubiertas queda el valor equivocado. El km y los datos del anexo de un PaN, completados o no, con otra corrección `mal-cargado`, también para esas fechas. Un segmento de las cuatro capas, igual. La condición legal de un PaN, solo desde un día posterior al inicio de la vigente: ese inicio queda, y no vuelve a «sin dato».
- **Sin ruta todavía:** corregir cualquier dato de una OdA (T1-446) y el tipo o los límites de patio de una estación (T1-420): no guardan versiones, y pisarlos perdería la lectura a una fecha anterior. La condición legal de un PaN sí las guarda, pero solo admite un cambio posterior al inicio de la vigente: corregirla desde el principio va en T1-446. Tampoco la tiene cambiar la situación, los responsables y el eje después del acta (T1-422).

### Acta de Toma de Posesión

T1-421; REQ-RED-022; PBCG 2.1.1.1; contrato 5.4.1, 5.4.2, 6.1.4 a 6.1.6 y 9.6.7. Congela la red de una línea, sin vuelta atrás. La **registra** un usuario con el rol `concesionario`, de la empresa concesionaria y con alcance sobre la línea entera, y la **confirma otro** con lo mismo; los demás roles solo leen (403).

| Ruta | Qué hace |
| --- | --- |
| `GET /red/actas-de-tdp?linea&estado&limite&cursor` | Las actas de las líneas que el usuario ve enteras, de la más nueva a la más vieja, también las descartadas. Sin los usuarios: `registradaPorVos` dice si la registró quien pregunta |
| `GET /red/actas-de-tdp/:actaId` | Un acta y, si está pendiente, `seCongela`: cantidades por tipo, si la red cambió desde el registro, filas observadas y rechazadas (cada archivo una sola vez, por su última importación), importaciones (las 500 más nuevas), lo que está «sin dato» el día del acta (`sinDato`: PaN, OdA, km de superestructura de la red operativa y km de clase recibida, velocidad y carga por eje de todos los tramos que se congelan; en doble vía cada vía cuenta sus km) y si coincide con la de bienes |
| `GET /red/actas-de-tdp/:actaId/pdf` | Un enlace de 300 segundos al PDF, solo para el concesionario con la línea entera: el PDF nombra a quienes firmaron. Cada enlace se audita antes de entregarlo (`pedir-enlace-al-pdf-del-acta-de-tdp`, sobre el recurso del acta): quién lo pidió, la clave y la versión del archivo y cuándo vence, nunca la URL (Ley 25.326). Si la auditoría falla, no se entrega |
| `POST /red/actas-de-tdp` | La registra `pendiente`: `linea`, `fechaDelActa`, `referenciaDelActa` y `archivo` (`{ tipo, contenido }`, PDF en base64) |
| `POST /red/actas-de-tdp/:actaId/confirmacion` | La confirma: congela la red con `registrarActaDeTdP` y cierra la carga inicial de esa línea |
| `POST /red/actas-de-tdp/:actaId/descarte` | La descarta con `motivo`: la rechaza otra persona o la retira quien la registró. No se borra, y la línea puede registrar otra. Una confirmada no se descarta |

- **Pendiente no cambia nada:** no congela, no cierra la carga inicial y se ve como pendiente. Una sola por línea (409 `acta-de-tdp-pendiente`).
- **Al registrar:** 422 `acta-de-tdp-incompleta` con todas las faltas (fecha, referencia o PDF; una fecha posterior a hoy, en hora argentina), 415 si no es un PDF, 413 si pasa el máximo (`tamanoMaximoDeArchivo`; mientras `apps/api` no lo pase, el cuerpo queda en 1 MiB: un PDF de unos 750 KB), 422 `inventario-de-inicio-vacio` sin red ese día. Todo se controla antes de subir el PDF, que entra en COMPLIANCE y no se borra. Su clave y su huella se auditan antes de subirlo (`subir-pdf-del-acta-de-tdp`), así que un archivo que quedó sin acta se encuentra ahí.
- **Al confirmar:** 403 `separacion-de-funciones` a quien la registró; 409 `pdf-del-acta-alterado` si el PDF falta o no tiene su huella; 502 si el almacén no responde.
- **Si cambió la red, 409 `red-cambiada`:** hay que descartar y registrar de nuevo. Al registrar se guardan dos huellas, que se vuelven a tomar al confirmar con el candado que comparten la carga inicial y las correcciones. Una es la del inventario que se congela. La otra es la de lo demás que cierra la carga: los nombres de la línea, los ramales y las estaciones; el km, los atributos y las coordenadas de las estaciones; los límites, los responsables, los ejes con sus puntos fijos, la versión de cada situación (su causa y su acto), la condición legal de cada PaN, lo que dice cada segmento de las capas de la vía con el cambio que lo respalda (así frena también una corrección que va y vuelve, o que cambia solo el fundamento) y los archivos importados con el informe de su última importación. Importar otra vez un archivo que no cambia nada no frena el acta (REQ-RED-004). De lo que tiene vigencia cuenta lo que rige el día del acta: un cambio desde una fecha posterior no la frena. No cuentan las jurisdicciones, las zonas, los desvíos ni los otros activos, que no tienen ruta de carga ni de corrección. El worker da de baja un paso a nivel sin ese candado: si la baja entra entre la comparación y la lectura que se congela, `registrarActaDeTdP` compara otra vez con `huellaEsperada` antes de insertar y responde el mismo 409.
- **El acta de bienes** (contrato 5.4.2; ADR 0009 §2): la fecha y la referencia son las del inventario inicial de bienes de la línea, si ya se congeló; si no, 409 `acta-distinta-de-la-de-bienes`, al registrar y al confirmar. Se lee por el puerto `LeerActaDeBienes` de `src/contratos.ts`, que implementa la composición porque bienes ya depende de la red. **Sin ese puerto, confirmar responde 503 `acta-de-bienes-sin-conexion` y no congela nada.** `apps/api` todavía no lo pasa.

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

### `red-ferroviaria.situacion-cambiada` · versión 1

Lo publica cada cambio de situación de un tramo (`cambiarSituacion`, T1-06), también la primera que registra la importación de un listado. Lo usan los módulos que dependen de si un tramo opera y la capa de la red. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tramoId` | string | Id del tramo (el de su primera versión) |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `anterior` | `SituacionDelTramo` \| null | La situación que deja de regir, con su baja (la fecha del cambio); `null` si es la primera |
| `nueva` | `SituacionDelTramo` | La situación que rige desde la fecha del cambio: `situacionId`, `tramoId`, `linea`, `ramal`, `situacion`, `causa`, `habilitacion` (`{ obra, acto, fecha }` o `null`), `vigenteDesde`, `vigenteHasta` (`null`) y `cambio` (`{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }`) |

Reservados: ninguno.

### `red-ferroviaria.responsable-asignado` · versión 1

Lo publica la asignación de un responsable (`asignarResponsable`, T1-06). Lo usan la autorización de la plataforma (para refrescar el alcance de un subcontratista) y la capa de la red. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `responsableId` | string | Id de la asignación |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `kmDesde` | number | Progresiva de inicio del segmento |
| `kmHasta` | number | Progresiva de fin (puede ser menor que `kmDesde`) |
| `funcion` | `"mantenimiento"` \| `"circulacion"` | Qué responsabilidad es |
| `empresa` | string | Identificador de la empresa responsable |
| `tipo` | `"concesionario"` \| `"subcontratista"` \| `"operador-de-pasajeros"` \| `"otra-concesion"` \| `"adif"` \| `"otra-linea"` | Quién es |
| `instrumento` | `{ acto, fecha }` | El instrumento que respalda la asignación |
| `autorizacion` | `{ acto, fecha }` \| null | La autorización del Concedente (obligatoria para un subcontratista) |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive); `null` mientras rige |
| `cambio` | `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }` | El cambio que la registró |

Reservados: ninguno.

### `red-ferroviaria.responsable-dado-de-baja` · versión 1

Lo publica la baja de una asignación (`darDeBajaResponsable`, T1-06). Datos: los mismos de `red-ferroviaria.responsable-asignado`, con `vigenteHasta` en la fecha de la baja, y `baja` (`{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }`), el cambio que la ordena.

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

### `red-ferroviaria.segmento-de-capa-registrado` · versión 1

Lo publica el alta de un segmento de una capa (`registrarSegmentoDeCapa`, T1-07). Lo usan la capa de la red y los módulos que cachean atributos de la vía. Datos (`SegmentoDeCapaDeLaRed` de `src/contratos.ts`):

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `segmentoId` | string | Id del segmento (el de su primera versión) |
| `versionId` | string | Id de esta versión |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `capa` | `"clase"` \| `"velocidad"` \| `"carga-por-eje"` \| `"superestructura"` \| `"intervencion"` \| `"regimen"` | La capa |
| `via` | `"unica"` \| `"ascendente"` \| `"descendente"` | La vía (en doble vía, cada una es un segmento) |
| `kmDesde` | number | Progresiva de inicio |
| `kmHasta` | number | Progresiva de fin (puede ser menor que `kmDesde`) |
| `valor` | object | El valor de la capa (ver «Capas de atributos y clase de vía») |
| `origen` | `{ tipo: "anexo-iii" \| "activos-lineales", linea, archivo, pagina, fila }` \| null | La fila del anexo III o del listado de activos lineales (desde T1-08) de la que sale; `null` en un alta |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive) |
| `cambio` | `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }` | El cambio que lo respalda |

Reservados: ninguno.

### `red-ferroviaria.clase-de-via-cambiada` · versión 1

Lo publica el cambio de la clase de un segmento (`cambiarClaseDeVia`, T1-07). Lo usan los indicadores de cumplimiento de la clase y el plan de mantenimiento. Datos: `segmentoId`, `linea`, `ramal`, `anterior` (la versión que deja de regir, con su baja) y `nueva` (la versión que rige desde la fecha del cambio, con el cambio que la respalda), ambas `SegmentoDeCapaDeLaRed` de capa `clase`.

Reservados: ninguno.

### `red-ferroviaria.segmento-de-capa-corregido` · versión 1

Lo publica la corrección de un segmento de clase, velocidad, carga por eje o superestructura (`corregirSegmentoDeCapa`, T1-444) y la carga de la clase recibida (`cargarClaseRecibida`, con caso `mal-cargado` y el fundamento como motivo). Lo usa quien guarda una copia de esos atributos; lo ya emitido no se reescribe. Datos (`DatosSegmentoDeCapaCorregido`): `segmentoId`, `linea`, `ramal`, `capa`, `caso` (`mal-cargado` o `cambio`), `corregidos` (cada uno `{ campo, anterior, valor, vigenteDesde, vigenteHasta }`; el campo es `via`, `kmDesde`, `kmHasta`, `inicio` o `valor/<dato>`, y `null` es «sin dato»), `acto`, `actoFecha` y `motivo`. Sin el autor.

Reservados: ninguno.

### `red-ferroviaria.inicio-de-importacion-corregido` · versión 1

Lo publica la corrección del inicio de una importación del anexo III o de los activos lineales (`corregirInicioDeImportacion`, T1-444), uno solo por corrección. Datos (`DatosInicioDeImportacionCorregido`): `importacionId`, `linea`, `listado`, `inicioAnterior`, `inicio`, `segmentoIds`, `acto`, `actoFecha` y `motivo`. Lo que esos segmentos decían antes de `inicio` deja de valer. Sin el autor.

Reservados: ninguno.

### `red-ferroviaria.anexo-iii-importado` · versión 1

Lo publica la importación de las tablas de clase de vía del anexo III (`importarAnexoIII`, T1-07). Datos: `importacionId`, `linea`, `archivo`, `huella` (SHA-256 del contenido), `vigenteDesde`, `filas` (`{ leidas, cargadas, observadas, rechazadas }`) y `segmentosNuevos` (los segmentos de todas las capas que cargó esta vez; 0 si el archivo ya estaba cargado). El informe completo queda en `importaciones`.

Reservados: ninguno.

### `red-ferroviaria.activos-lineales-importados` · versión 1

Lo publica la importación de un listado de activos lineales (`importarActivosLineales`, T1-08). Lo usan el plan de mantenimiento y los módulos que cachean la superestructura. Datos (`DatosActivosLinealesImportados` de `src/contratos.ts`): `importacionId`, `linea`, `archivo`, `huella` (SHA-256 del contenido), `vigenteDesde`, `filas` (`{ leidas, cargadas, observadas, rechazadas }`) y `segmentosNuevos` (los segmentos de superestructura que cargó esta vez; 0 si el archivo ya estaba cargado). El informe completo queda en `importaciones`.

Reservados: ninguno.

### `red-ferroviaria.zona-registrada` · versión 1

Lo publica el alta de una zona de vía (`registrarZona`, T1-08). Lo usa el registro de inspecciones de vía (MAN). Datos (`ZonaDeLaRed` de `src/contratos.ts`):

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `zonaId` | string | Id de la zona |
| `linea` | string | Línea |
| `codigo` | string | Código de la zona en la línea (`division-31`) |
| `nombre` | string | Nombre (la división) |
| `fuente` | string | De dónde sale la zona |
| `limites` | `{ ramal, kmDesde, kmHasta }[]` | Los límites por ramal y km |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive) |
| `cambio` | `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }` | El cambio que la respalda |

Reservados: ninguno.

### `red-ferroviaria.limites-de-zona-cambiados` · versión 1

Lo publica el cambio de los límites de una zona (`cambiarLimitesDeZona`, T1-08). Datos: `zonaId`, `linea`, `anterior` (la versión que deja de regir, con su baja) y `nueva` (la versión que rige desde la fecha del cambio, con el cambio que la respalda), ambas `ZonaDeLaRed`.

Reservados: ninguno.

### `red-ferroviaria.carga-de-zonas-cerrada` · versión 1

Lo publica el cierre de la carga de las zonas de una línea (`cerrarCargaDeZonas`, T1-08): desde ahí MAN puede tomar el registro por zona como completo a esa fecha. Datos (`CierreDeZonas` de `src/contratos.ts`): `cierreId`, `linea`, `fecha`, `zonas` (las zonas vigentes de la línea ese día), `kmOperativos` (los km operativos de la línea, todos con zona) y `actor`.

Reservados: ninguno.

### `red-ferroviaria.punto-registrado` · versión 1

Lo publica el alta de una estación, apeadero, puerto o patio (`registrarPunto`, T1-09). Datos (`DatosPuntoRegistrado` de `src/contratos.ts`): `estacionId` (el id de `red.estaciones`), `linea`, `ramal`, `tipo`, `nombre`, `km`, `limitesDePatio` (`{ kmInicio, kmFin }` o `null`), `fuente` y `vigenteDesde`.

Reservados: ninguno.

### `red-ferroviaria.coordenadas-del-anexo-2-importadas` · versión 1

Lo publica la importación de las coordenadas del anexo 2 de una línea (`importarCoordenadasDelAnexo2`, T1-09). Datos (`DatosCoordenadasDelAnexo2Importadas`): `importacionId`, `linea`, `archivo`, `huella` (SHA-256 del contenido), `vigenteDesde`, `filas` (`{ leidas, cargadas, observadas, rechazadas }`) y `coordenadasNuevas` (las estaciones con posición cargada esta vez; 0 si el archivo ya estaba cargado). El informe completo queda en `importaciones`.

Reservados: ninguno.

### `red-ferroviaria.desvio-particular-registrado` · versión 1

Lo publica el alta de un desvío particular (`registrarDesvioParticular`, T1-09). Lo va a usar WEB para publicar los desvíos habilitados. Datos (`DesvioParticular` de `src/contratos.ts`): `desvioId`, `linea`, `ramal` y `km` (el empalme), `titular`, `descripcion`, `vigenteDesde` (la habilitación), `vigenteHasta` (`null`), `habilitacion` (el cambio con su acto: `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }`) y `baja` (`null`).

Reservados: ninguno.

### `red-ferroviaria.desvio-particular-dado-de-baja` · versión 1

Lo publica la baja de un desvío particular (`darDeBajaDesvioParticular`, T1-09). Datos: el `DesvioParticular` con `vigenteHasta` (la fecha de la baja, exclusiva) y `baja` (el cambio con su acto).

Reservados: ninguno.

### `red-ferroviaria.pasos-a-nivel-importados` · versión 1

Lo publica cada importación del listado de pasos a nivel de una línea (`importarPasosANivel`, T1-10), también la que no carga nada nuevo. Datos (`DatosPasosANivelImportados`): `importacionId`, `linea`, `archivo`, `huella` (SHA-256 del contenido), `vigenteDesde`, `filas` (`{ leidas, cargadas, observadas, rechazadas, referencias }`, con las filas de «eje de estación» de Urquiza en `referencias`, desde T1-100) y `pasosNuevos` (0 si el archivo ya estaba cargado). El informe completo queda en `importaciones`.

Reservados: ninguno.

### `red-ferroviaria.atributos-de-paso-a-nivel-cambiados` · versión 1

Lo publica el cambio de la protección, la zona urbana o las señales P.1 y P.3 de un PaN (`cambiarAtributosDePasoANivel`, T1-10). Lo van a usar MAN (el régimen de multa de cada día) y SUC. Datos (`DatosAtributosDePasoANivelCambiados`): `pasoANivelId`, `linea`, `ramal`, `anterior` (la versión que deja de regir, con su baja) y `nueva` (`VersionDeAtributosDePaso`: `versionId`, `proteccion`, `zonaUrbana`, `senalP1`, `senalP3`, cada uno su valor o «sin dato», `vigenteDesde`, `vigenteHasta` y `cambio` con `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }`).

Reservados: ninguno.

### `red-ferroviaria.datos-fijos-de-paso-a-nivel-completados` · versión 1

Lo publica el completado de campos fijos de un PaN que estaban «sin dato» (`completarDatosFijosDePasoANivel`, T1-100). Datos (`DatosFijosDePasoANivelCompletados`): `pasoANivelId`, `linea`, `ramal`, `km`, `completados` (cada uno `{ campo, valor, textoDelAnexo }`, con `campo` de `CAMPOS_FIJOS_DE_PASO`: `denominacion`, `provincia`, `tipo` o `caracter`) y `fundamento`.

Reservados: ninguno.

### `red-ferroviaria.datos-de-paso-a-nivel-corregidos` · versión 1

Lo publica la corrección del km o de los datos del anexo de un PaN (`corregirDatosDePaso`, T1-419). Lo usa quien guarda una copia de esos datos; lo ya emitido no se reescribe. Datos (`DatosDePasoANivelCorregidos`): `pasoANivelId`, `linea`, `ramal`, `caso` (`mal-cargado` o `cambio`), `corregidos` (cada uno `{ campo, anterior, valor, vigenteDesde, vigenteHasta }`; el km, como número) y `motivo`.

Reservados: ninguno.

### `red-ferroviaria.condicion-legal-de-paso-cambiada` · versión 1

Lo publica el registro o el cambio de la condición legal de un cruce (`cambiarCondicionLegalDePasoANivel`, T1-11). Lo va a usar MAN (la exposición del anexo IV 5.3.3). Datos (`DatosCondicionLegalDePasoCambiada`): `pasoANivelId`, `linea`, `ramal`, `anterior` (la versión que deja de regir, con su baja, o `null` si era «sin dato») y `nueva` (`VersionDeCondicionLegal`: `versionId`, `condicion`, `antecedente`, `vigenteDesde`, `vigenteHasta` y `cambio`).

Reservados: ninguno.

### `red-ferroviaria.accion-legal-de-paso-registrada` · versión 1

Lo publica cada acción legal registrada por un cruce (`registrarAccionLegalDePaso`, T1-11). Datos (`DatosAccionLegalDePasoRegistrada`): `accionId`, `pasoANivelId`, `linea`, `ramal`, `fecha`, `tipo`, `constancia` y `autor`.

Reservados: ninguno.

### `red-ferroviaria.paso-a-nivel-dado-de-baja` · versión 1

Lo publica la baja de un PaN (`darDeBajaPasoANivel`, T1-11). Datos (`DatosPasoANivelDadoDeBaja`): `pasoANivelId`, `linea`, `ramal`, `km`, `vigenteHasta` (desde cuándo deja de regir) y `baja` (el cambio: `{ vigenteDesde, acto, actoFecha, fundamento, autor, retroactivo }`).

Reservados: ninguno.

### `red-ferroviaria.autoridad-vial-de-paso-asignada` · versión 1

Lo publica la asignación o el cambio de la autoridad vial de un PaN (`asignarAutoridadVialDePaso`, T1-11). Datos (`DatosAutoridadVialDePasoAsignada`): `pasoANivelId`, `linea`, `ramal`, `anterior` (la versión que deja de regir, con su baja, o `null` si era «sin dato») y `nueva` (`VersionDeAutoridadVial`: `versionId`, `nivel`, `nombre`, `vigenteDesde`, `vigenteHasta` y `cambio`).

Reservados: ninguno.

### `red-ferroviaria.senal-de-paso-colocada` · versión 1

Lo publica cada colocación de una señal P.1 o P.3 por el concesionario (`registrarSenalColocada`, T1-11). Datos (`DatosSenalDePasoColocada`): `colocacionId`, `pasoANivelId`, `linea`, `ramal`, `senal` (`p1` o `p3`), `fecha`, `constancia` y `autor`.

Reservados: ninguno.

### `red-ferroviaria.obras-de-arte-importadas` · versión 1

Lo publica cada importación del listado de obras de arte de una línea (`importarObrasDeArte`, T1-12), también la que no carga nada nuevo. Datos (`DatosObrasDeArteImportadas`): `importacionId`, `linea`, `archivo`, `huella` (SHA-256 del contenido), `vigenteDesde`, `filas` (`{ leidas, cargadas, observadas, rechazadas, referencias }`, con las filas de «eje de estación» en `referencias`) y `obrasNuevas` (0 si el archivo ya estaba cargado). El informe completo queda en `importaciones`.

Reservados: ninguno.

### `red-ferroviaria.obra-de-arte-calificada` · versión 1

Lo publica cada calificación de una inspección de una OdA (`calificarObraDeArte`, T1-12; la del inventario inicial va con la importación). Lo van a usar MAN (programa de inspección y multas del anexo IV 5.3.1.2) y SGSO. Datos (`DatosObraDeArteCalificada`): `obraDeArteId`, `linea`, `ramal`, `calificacionId`, `calificacion` (`bueno`, `regular` o `malo`), `valorOriginal`, `fecha`, `origen` (`inspeccion`), `inspector` y `observaciones`.

Reservados: ninguno.

### `red-ferroviaria.activo-registrado` · versión 1

Lo publica el alta de un activo de la infraestructura (`registrarActivo`, T1-12). Datos (`DatosActivoRegistrado`, igual a `ActivoDeLaRed`): `activoId`, `linea`, `ramal`, `clase`, `categoria`, `ubicacion` (`{ tipo: "puntual", km }` o `{ tipo: "lineal", kmDesde, kmHasta }`), `descripcion`, `fuente`, `vinculo` (`{ tipo, id }` o `null`) y `vigenteDesde`.

Reservados: ninguno.

### `red-ferroviaria.eje-registrado` · versión 1

Lo publica el alta de un eje georreferenciado (`registrarEjeDeRamal`, T1-13). Lo van a usar los que muestran la red en un mapa (WEB, el mapa de sucesos). Datos (`DatosEjeRegistrado`, igual a `EjeDelRamal`): `ejeId` (el id de `red.ejes`), `linea`, `ramal`, `kmInicial`, `kmFinal`, `vigenteDesde` y `cambio` (con su acto o fundamento, autor y marca de retroactivo). La geometría no viaja en el evento: se lee de `plataforma/red` a la fecha.

Reservados: ninguno.

### `red-ferroviaria.desafectacion-pedida` · versión 1

Lo publica el pedido de desafectación de tramos ante el Concedente (`pedirDesafectacion`, T1-70). Lo van a usar BIE (el bien queda «desafectación pedida», REQ-BIE-011) y los avisos de plazos de la contraparte. Datos (`DatosDesafectacionPedida`): `pedidoId`, `linea`, `tramoIds`, `comunicacion`, `razones`, `pedidoEl`, `venceEl` (el último día para la respuesta, 30 días corridos, o el hábil siguiente si el día 30 es inhábil) y `obrasAdicionalesEnCurso` (las que informó quien pidió).

Reservados: ninguno.

### `red-ferroviaria.desafectacion-respondida` · versión 1

Lo publica la respuesta del Concedente a un pedido (`responderPedidoDeDesafectacion`, T1-70). Datos (`DatosDesafectacionRespondida`): `pedidoId`, `linea`, `tramoIds` y `respuesta` (`{ resultado, acto, actoFecha, fundamento, vigenteDesde, omitidos? }`, con `vigenteDesde` `null` si se rechazó; `omitidos`, opcional y solo si hay alguno, lista los tramos que la aprobación no tocó porque ya estaban dados de baja: `{ tramoId, bajaEl, acto, detalle }`). `omitidos` es un campo opcional agregado sin cambiar de versión: los consumidores de la versión 1 lo pueden ignorar.

Reservados: ninguno.

### `red-ferroviaria.tramo-desafectado` · versión 1

Lo publica cada tramo que deja el alcance de la concesión, por una respuesta aprobatoria o por un acto del Concedente (`responderPedidoDeDesafectacion` y `desafectarTramo`, T1-70). Lo usan la capa de la concesión, los totales por línea y los módulos que cachean el alcance. Datos (`DatosTramoDesafectado`): los de `tramo-registrado` (`tramoId`, `linea`, `ramal`, `kmDesde`, `kmHasta`, `origen`, `vigenteDesde`) con `vigenteHasta` (la fecha desde la que deja de regir), `versionId`, `pedidoId` (`null` si fue por acto del Concedente) y `cambio` (con su acto o fundamento, autor y marca de retroactivo).

Reservados: ninguno.

### `red-ferroviaria.inventario-de-inicio-congelado` · versión 1

Lo publica `registrarActaDeTdP` (REQ-RED-022, T1-71): la red de una línea quedó congelada al labrar el acta de TdP. Lo pueden usar MAN, OBR y REG como línea de base de los 2 primeros años (contrato 9.6.7). Datos (`DatosInventarioDeInicioCongelado`): `inventarioId`, `linea`, `fechaDeTdP`, `acta`, `huella` (SHA-256 del contenido), `cantidades` (por tipo de elemento) y `registradoEn`. No lleva el usuario que lo congeló, que queda en la auditoría (T1-421: el campo `autor` se quitó antes de que una ruta publicara el evento y sin que nadie lo consumiera, por eso sigue en la versión 1). No lleva el contenido: se lee con `inventarioDeInicio`.

Reservados: ninguno.

### `red-ferroviaria.discrepancia-registrada` · versión 1

Lo publica `registrarDiscrepancia` (REQ-RED-023, T1-71). Datos (`DatosDiscrepanciaRegistrada`): `discrepanciaId`, `linea`, el elemento (`clave`, `tipo`, `id`, `ramal`, `kmDesde`, `kmHasta`), `tipoDeDiscrepancia` (`correccion` u `observacion-de-estado`), `atributo`, `valorOriginal` (el vigente en la línea de base) y `valorNuevo` (`null` en una observación), `estadoDeLaCorreccion` (`propuesta` o `conforme`; `null` en una observación), `observacion`, `relevadoEl`, `fuente` (`{ acta, fotos: [{ huella, nombre, tomadaEn, ramal, km }] }`), `autor` y `registradoEn`.

Reservados: ninguno.

### `red-ferroviaria.informe-inicial-cerrado` · versión 1

Lo publica `cerrarInformeInicial` (REQ-RED-023, T1-71): desde entonces una discrepancia nueva de la línea está fuera de término. Datos (`DatosInformeInicialCerrado`): `cierreId`, `linea`, `cerradoEl`, `acta`, `autor`, `registradoEn` y `discrepancias` (cuántas se asentaron).

Reservados: ninguno.

### `red-ferroviaria.conformidad-de-correcciones-registrada` · versión 1

Lo publica `registrarConformidadDeCorrecciones` (REQ-RED-022 y REQ-RED-023, T1-210; ADR 0017, A + D): las correcciones que cubre pasan a `conforme` y entran en la línea de base. Datos (`DatosConformidadDeCorreccionesRegistrada`): `conformidadId`, `linea`, `discrepancias` (ids), `parte` (`bcyl` o `cnrt`), `fechaDeLaConformidad`, `huellaDelContenido`, `huellaDelActa` (SHA-256 del PDF), `medio`, `destinatarios`, `fechaDeEnvio`, `huellaDeLaConstanciaDeEnvio`, `registro` (`{ secuencia, huella }` de la auditoría), `cargadaEn` y `autor`. El representante y su cargo quedan en la auditoría y en el módulo, no en el evento.

Reservados: ninguno.

### `red-ferroviaria.linea-registrada` · versión 1

Lo publica el alta de una línea en la carga inicial (T1-379). Datos: `codigo` y `nombre` (string).

Reservados: ninguno.

### `red-ferroviaria.ramal-registrado` · versión 1

Lo publica el alta de un ramal sin tramos en la carga inicial (T1-379); los que da de alta `importarListadoDeRamales` van en `red-ferroviaria.listado-importado`. Datos: `id`, `linea` y `nombre` (string).

Reservados: ninguno.

### `red-ferroviaria.nombre-corregido` · versión 1

Lo publica la corrección del nombre de una línea, un ramal o una estación (T1-379). Lo usa quien guarda una copia del nombre para mostrarlo; lo ya emitido no se reescribe. Datos: `de` (`linea`, `ramal` o `estacion`), `id` (el código o el id, que no cambia), `linea`, `ramal` (`null` si es una línea), `anterior`, `nombre` y `motivo`.

Reservados: ninguno.

### `red-ferroviaria.km-de-estacion-corregido` · versión 1

Lo publica la corrección del km de una estación (T1-379; REQ-RED-033). Datos: `estacionId`, `linea`, `ramal`, `kmAnterior`, `km`, `vigenteDesde` y `cambio` (como en los demás cambios con vigencia).

Reservados: ninguno.

### `red-ferroviaria.acta-de-tdp-registrada` · versión 1

Lo publica el registro de un Acta de TdP (T1-421; REQ-RED-022): queda pendiente de otra persona y todavía no congela nada. Datos (`DatosActaDeTdP`): `actaId`, `linea`, `fechaDelActa`, `referenciaDelActa` y `huellaDelPdf` (SHA-256). No lleva quién la registró ni lo que figura en el PDF. Su confirmación la avisa `red-ferroviaria.inventario-de-inicio-congelado`.

Reservados: ninguno.

### `red-ferroviaria.acta-de-tdp-descartada` · versión 1

Lo publica el descarte de un acta pendiente (T1-421). Los mismos datos que el registro (`DatosActaDeTdP`); el motivo y quién la descartó quedan en el módulo y en la auditoría.

Reservados: ninguno.
