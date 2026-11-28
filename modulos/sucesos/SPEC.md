# Módulo de sucesos y emergencias

Paquete `@crm/sucesos`, esquema `sucesos`. Registra los accidentes e incidencias de la concesión, los clasifica con las tipologías del pliego, controla el aviso inicial con los once datos mínimos, deriva los avisos del plan de respuesta ante emergencias (PRE), cuenta los relojes y arma el expediente. Requisitos: [plan/requisitos/SUC.md](../../plan/requisitos/SUC.md). Fuentes: técnico art. 8 y anexo 1 (SO-001 y SO-PE-001 de BCyL, que rigen mientras el concesionario no presente su PRE); contrato 7.6, 9.3, 24 y 26 y anexo IV; convenios del anexo 4 de los PBCP.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos y clasificación (`catalogos.ts`, `clasificacion.ts`), once datos del aviso inicial (`avisoInicial.ts`), derivación de avisos (`derivacion.ts`) y motivos de hecho relevante (`hechoRelevante.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento |
| `src/http/` | `crearPluginDeSucesos(dependencias)`: el plugin de Fastify que monta `apps/api`. Las dependencias (`DependenciasDeSucesos`) son la base, las fechas de la concesión y el puerto `consultasDeRed` de red ferroviaria (ADR 0009 §2), más un calendario administrativo opcional |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` bajo `/modulos/sucesos` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`sucesos.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Cada tabla nueva de registros lleva los dos triggers y su fecha de conservación: `conservar_hasta`, que calcula `conservarHasta({ finDeConcesion, aniosDeConservacion })` de `src/dominio/conservacion.ts` (10 años o más, de la configuración de la app) y que la base deja extender pero no acortar.
- Tablas (`db/migraciones/0002-suceso.sql`, tipos en `src/db/esquema.ts`): `sucesos` (la raíz, con `empresa_id`, `linea`, `ramal` y `km`, índice por los tres primeros y número único por empresa), y las que cuelgan de ella por `suceso_id`: `personas_del_suceso`, `relojes_del_suceso`, `avisos_del_suceso` y `comunicaciones_del_suceso`. Las hijas no repiten empresa ni ubicación: se autorizan cargando el suceso, y la base no deja pasarlas a otro suceso ni cambiar la empresa del suceso. Una comunicación no cambia lo comunicado: solo se completan una vez la hora de envío y la constancia.
- Alta y edición (`db/migraciones/0005-alta-del-suceso.sql`, T1-22; casos de uso en `src/aplicacion/sucesos.ts`): el suceso guarda además si la ubicación cae fuera de la concesión a la fecha del suceso (`fuera_de_la_concesion`, con `tramo_id` si está dentro; lo responde `ConsultasDeRed.tramo` dentro de la transacción, y fuera de la concesión no se rechaza), las marcas de incendio, derrame y daño ambiental, la no conformidad o deficiencia de seguridad (va al registro `sgso`; nunca un accidente) y los datos faltantes de los once (`datos_faltantes`). La base no deja un suceso «informado» con datos faltantes. El número visible es correlativo por empresa, línea y año del suceso (`BEL-2027-0001`, `dominio/numeracion.ts`). El conductor y el jefe de tren van a `personas_del_suceso` (uno por rol). Los relojes que corren (`dominio/relojes.ts`) quedan en `relojes_del_suceso`; una edición recalcula los abiertos y descarta, con ese fundamento, los que ya no corresponden.
- Expediente (`db/migraciones/0003-expediente.sql`): `expedientes_del_suceso` (uno por suceso), `documentos_del_suceso` (el tipo de `dominio/expediente.ts`, inalterable), `versiones_de_documento` (contenido y huella SHA-256, numeradas 1, 2, 3… sin saltos; la corrección desde la segunda dice su motivo), `firmas_de_documento` (cargo que firma y huella de lo firmado; una por cargo y versión, siempre sobre la vigente), `medidas_del_suceso` (origen, responsable, vencimiento y estado; «verificada» exige la evaluación de eficacia) y `evidencias_del_suceso` (clave y versión en `@crm/archivos`, huella SHA-256, autor como identificador, hora de captura con su origen y hora de carga). Todas cuelgan del suceso por `suceso_id`, con clave foránea compuesta cuando además cuelgan de un documento, una versión o una medida. Una versión firmada no se modifica: corregir es agregar la siguiente y la anterior queda con sus firmas. Documentos, firmas y evidencias no admiten ningún UPDATE salvo extender `conservar_hasta`.
- Documentos y firmas del expediente (`db/migraciones/0006-expediente-documentos-y-firmas.sql`, T1-24; casos de uso en `src/aplicacion/expediente.ts`): el expediente guarda además si hubo un tren de un operador, si hubo daños y si fue en un paso a nivel o cruce irregular (lo que decide los documentos exigidos con `requisitosDelExpediente`), y su `version`. Se presenta una sola vez y solo completo (`validarExpediente`): después la base no deja cambiarlo. La presentación cumple el reloj `expediente` de `relojes_del_suceso` (5 días hábiles administrativos desde el suceso). Las firmas de una versión anterior no cierran la vigente. `documentos_del_suceso.reservado` lo pone la base según el tipo (informe /03 y denuncia, Ley 25.326) y su contenido, en `versiones_de_documento`, no sale por ninguna ruta general.
- Firmas atadas a quien firma (`db/migraciones/0007-firmas-atadas-a-quien-firma.sql`, revisión de la PR #86; `validarQuienFirma` de `dominio/expediente.ts`): el expediente registra `empresa_operadora` (distinta de la del suceso; no cambia después de que firmó el operador). El cargo `operador` lo firma solo un usuario con rol `operador` de esa empresa (422 si el expediente no la registra, 403 si firma otro); los demás cargos, solo un usuario con rol `concesionario` de la empresa del suceso (403 para el operador, un subcontratista u otra empresa). Una misma persona (`firmado_por`) no firma dos cargos de la misma versión (409; `unique (version_id, firmado_por)`). Que cada cargo lo firme quien lo ocupa (los cuatro jefes del /02, el responsable del concesionario) pide roles funcionales: ADR 0013 (Propuesta).
- Pedidos de informe y descargos (`db/migraciones/0008-pedidos-de-informe-y-cruces.sql`, T1-25; REQ-SUC-007; casos de uso en `src/aplicacion/pedidosDeInforme.ts`): cada registro se parte en dos tablas. `pedidos_de_informe` y `descargos_de_pedido` guardan solo ids y horas (notificación; firma y recepción del descargo, uno por pedido); `pedidos_de_informe_reservados` (el agente, por nombre o legajo, y lo que se le pregunta, formulario /06) y `descargos_reservados` (lo que responde, /07) guardan el dato con su huella SHA-256 y llevan el comentario `reservado`: ninguna ruta las lee, a ningún rol (tampoco al concesionario), y la exportación las deja fuera (T1-56). Su lectura auditada es T1-87. Cada pedido abre su reloj de 48 h en `relojes_del_suceso` (clave `pedido_de_informe:<id>`, `relojDePedidoDeInforme` de `dominio/relojes.ts`), que cumple la recepción del descargo firmado; la edición del suceso lo recalcula con los demás y no lo descarta. La auditoría y los eventos guardan solo ids y horas: nunca el dato ni su huella.
- Paso a nivel y cruce irregular (misma migración; REQ-SUC-032; reglas en `src/dominio/pasoANivel.ts`, casos de uso en `src/aplicacion/pasoANivel.ts`): `ordenes_de_paso_del_suceso` (una por suceso y orden: `relevamiento`, de Infraestructura, y en un cruce irregular también `cierre`, de Vía y Obras; SO-PE-001 V.3.3.2 a V.3.3.4) y `cierres_de_cruce_del_suceso` (uno por suceso, con la fecha, el cruce de red ferroviaria si estaba relevado y la constancia de escribano del expediente). Las órdenes se emiten cuando el alta, la edición del suceso o el expediente dejan ver un accidente en el paso (por el subtipo o por `pasoANivel`); una reclasificación posterior no las retira. Todas inalterables.
- Plan de respuesta ante emergencias (`db/migraciones/0004-plan-de-respuesta.sql`, T1-33; reglas en `src/dominio/planDeRespuesta.ts`, casos de uso en `src/aplicacion/`): `versiones_del_pre` (cada revisión es una versión numerada por empresa y línea, con fecha, motivo, responsable y vigencia; la comunicación a la CNRT y su constancia se completan una sola vez y lo revisado no cambia), `coordinaciones_del_pre` (una por operador y versión, con constancia; inalterable), `cambios_significativos_del_pre` (abren una revisión pendiente hasta que una versión los nombra en `cambios_atendidos`; inalterables), `simulacros_del_pre` (ramal y km, escenario, participantes, resultados y acciones derivadas con evidencia), `personal_del_pre` (padrón del personal operativo y jerárquico, marcado `reservado`), `capacitaciones_del_pre` (asistentes como legajos, columna `reservado`) y `avisos_del_pre` (los avisos de los relojes, uno por empresa, línea, tipo, estado y referencia). Son registros de toda la línea (`empresa_id` y `linea`) salvo el simulacro, que lleva además `ramal` y `km`. Sin versión propia comunicada rige el PRE del anexo 1 (SO-001 y SO-PE-001). La revisión y el simulacro vencen a los 12 meses del último (o de la toma de posesión) y avisan 30 días antes (configurable); al cerrar el año sale el aviso del personal sin capacitación. Lo corre la tarea `sucesos.relojes-del-plan-de-respuesta` de `crearTareasDeSucesos` (`src/worker.ts`). La tarea mira las empresas y líneas con algún registro del plan y, además, las obligadas que la app pasa en `concesion.obligadasAlPlan` (la concesionaria en cada línea): una línea obligada sin ningún registro también recibe los avisos de revisión y simulacro desde la TdP.
- La ubicación es siempre ramal y km; las coordenadas se derivan (`plataforma/red`).
- Los datos personales reservados (testigos, víctimas, legajos de salud; Ley 25.326) van en `personas_del_suceso` (comentario `reservado`, fuera de la exportación general; el conductor y el jefe de tren también), nunca en el suceso, y nunca salen en un evento salvo en una ruta declarada en `reservados`.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos, reservados })` de `@crm/eventos`, dentro de la transacción del caso de uso. El nombre sigue la regla de la plataforma (`<modulo>.<hecho>`, minúsculas y guiones); las tareas del plan que lo citan con guion bajo (`sucesos.suceso_registrado`) se refieren a estos mismos eventos. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_SUCESOS`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Salvo que se diga otra cosa, ningún evento lleva datos personales: las víctimas van como cantidades y nunca hay nombres, documentos ni contactos de testigos, víctimas o personal.

Todas las fechas van en ISO 8601 con zona horaria. `km` es un número con tres decimales.

### Campos comunes del recurso

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `sucesoId` | string | Id del suceso |
| `numero` | string | Número visible del suceso (boletín, parte) |
| `empresaId` | string | Empresa dueña del registro (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | Línea |
| `ramal` | string | Ramal |
| `km` | number | Kilómetro |

### `sucesos.suceso-registrado` · versión 1

Lo publica el alta (T1-22). Lo usan el boletín de novedades (BOL, REQ-SUC-003), el parte diario y los módulos que reaccionan a un suceso (ambiente, T1-52). Datos: los campos comunes más la foto del suceso:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `estado` | `registrado` \| `informado` \| `normalizado` \| `en_investigacion` \| `cerrado` | Estado del suceso |
| `clase` | `accidente` \| `incidente` | Técnico 2.1.1.1 y 2.1.1.9 |
| `categoria` | `colision` \| `semicolision` \| `descarrilamiento` \| `suicida` \| `incendio_derrame` \| `danos_humanos` \| `otros` \| `incidencia` | Uno de los siete tipos de accidente o la incidencia operacional |
| `subtipo` | string \| null | Subtipo del catálogo (`src/dominio/catalogos.ts`) |
| `gravedad` | `accidente_grave` \| `accidente_leve` \| `incidente_grave` \| `incidente` | Escala de SO-001 III.1.3 y III.2 |
| `registro` | `accidentes` \| `incidencias` \| `sgso` | Registro al que va |
| `horaSuceso` | string | Hora del suceso |
| `horaConocimiento` | string | Hora en que lo supo el centro de control |
| `conTerceros` | boolean | Involucra a terceros |
| `victimas` | `{ fatales, heridosGraves, heridosLeves }` (enteros) | Cantidades, sin identidades |
| `interrumpe` | boolean | Interrumpe la circulación |
| `afectaViaPrincipal` | boolean \| null | Dato 6 del aviso; null si todavía no se sabe |
| `fueraDeLaConcesion` | boolean | La ubicación cae fuera de la concesión a la fecha del suceso (según red ferroviaria, REQ-RED-001) |
| `marcas` | `{ incendio, derrame, danoAmbiental }` (booleanos) | Marcas del suceso; las usan ambiente y el boletín |
| `datosFaltantes` | string[] | Ids de los once datos mínimos que faltan (`fecha_hora`, `tren`, `conductor`, `origen_destino`, `lugar`, `via_principal`, `magnitud`, `danos_via`, `clima`, `acceso_vehicular`, `otros_datos`) |
| `motivosDeHechoRelevante` | string[] | Motivos sugeridos de hecho relevante (contrato 24.3.1) |

Reservados: ninguno.

### `sucesos.suceso-actualizado` · versión 1

Lo publica cada cambio del suceso (edición, paso a informado, reclasificación). Lo usan el boletín (ampliación) y los mismos suscriptores del alta. Datos: la misma foto de `sucesos.suceso-registrado`, ya con el cambio, más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cambios` | string[] | Campos del suceso que cambiaron (de la foto o de los once datos del aviso; `conductor` y `jefeTren` solo por nombre de campo, nunca con su valor) |

Reservados: ninguno.

### `sucesos.suceso-normalizado` · versión 1

Lo publica la normalización (T1-28). Lo usan el boletín (normalización) y el aviso de fin de interrupción. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `normalizadoEn` | string | Cuándo se restableció la circulación |
| `interrupcion` | `{ inicio, fin }` \| null | Inicio y fin reales de la interrupción, si la hubo |

Reservados: ninguno.

### `sucesos.cruce-irregular-cerrado` · versión 1

Lo publica el cierre de un cruce irregular después de un accidente (T1-25, `POST /sucesos/:id/paso-a-nivel/cierre`; SO-PE-001 V.3.3.4: Vía y Obras lo cierra con constancia de escribano), una sola vez por suceso. Lo escucha red ferroviaria para dar de baja el cruce (T1-41, REQ-RED-014), suscrita por el nombre y sin importar este paquete. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cruceId` | string \| null | Id del cruce en red ferroviaria si estaba relevado; si no, vale el ramal y km |
| `cerradoEn` | string | Cuándo se cerró |
| `actaDeCierre` | string \| null | Referencia del acta del escribano: el id del documento `constancia_escribano` del expediente, que el cierre exige (desde T1-25 siempre está) |

Reservados: ninguno.

### `sucesos.no-conformidad-registrada` · versión 1

Lo publica el registro de una no conformidad o deficiencia de seguridad (REQ-SUC-002): no entra al registro de incidencias y va al SGSO. Datos: los campos comunes salvo `numero` (no es un suceso numerado), más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tipo` | `no_conformidad` \| `deficiencia_seguridad` | SO-001 III.2 |
| `gravedad` | `incidente_grave` \| `incidente` | Un no conforme crítico es un incidente grave |
| `categoria` | `incidencia` | Siempre la incidencia operacional |
| `subtipo` | string \| null | Subtipo del catálogo |
| `detectadaEn` | string | Cuándo se detectó |

Reservados: ninguno.

### `sucesos.arrollamiento-registrado` · versión 1

Lo publica un suceso de colisión con persona con el conductor identificado (REQ-SUC-026). Abre el seguimiento del conductor en el módulo de personal (evaluación psicofísica y entrevistas mensuales; CCT LF art. 34). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `horaSuceso` | string | Hora del suceso |
| `conductor` | `{ legajo }` | Legajo del conductor |

Reservados: `conductor`. Los handlers internos lo reciben; una entrega externa (webhook) nunca.

### `sucesos.version-del-pre-registrada` · versión 1

Lo publica el alta de una versión del PRE: cada revisión (REQ-SUC-020; contrato 7.6.2.3). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `versionId` | string | Id de la versión |
| `empresaId`, `linea` | string | Empresa y línea del PRE |
| `numero` | integer | 1, 2, 3… por empresa y línea |
| `revisadaEl`, `vigenteDesde` | string | `AAAA-MM-DD` |
| `motivo`, `responsable` | string | De la revisión |
| `cambiosAtendidos` | string[] | Cambios significativos que la revisión atiende |

Reservados: ninguno.

### `sucesos.version-del-pre-comunicada` · versión 1

Lo publica la comunicación de una versión a la CNRT (REQ-SUC-019; contrato 7.6.2.1): desde ahí puede regir. Datos: `versionId`, `empresaId`, `linea`, `numero`, `comunicadaEl` y `vigenteDesde` (`AAAA-MM-DD`). Reservados: ninguno.

### `sucesos.coordinacion-del-pre-registrada` · versión 1

Lo publica la coordinación de una versión con un operador (REQ-SUC-019; contrato 7.6.2.2). Datos: `versionId`, `coordinacionId`, `empresaId`, `linea`, `operador` y `coordinadaEl`. Reservados: ninguno.

### `sucesos.cambio-significativo-registrado` · versión 1

Lo publica el registro de un cambio significativo en la infraestructura o la operación, que abre una revisión pendiente del PRE (REQ-SUC-020; técnico 8.1.4). Datos: `cambioId`, `empresaId`, `linea`, `tipo` (`infraestructura` \| `operacion`) y `ocurridoEl`. Reservados: ninguno.

### `sucesos.simulacro-registrado` · versión 1

Lo publica el alta de un simulacro (REQ-SUC-021; contrato 7.6.2.4). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `simulacroId` | string | Id del simulacro |
| `empresaId`, `linea`, `ramal` | string | Empresa y ubicación |
| `km` | number | Kilómetro |
| `fecha` | string | `AAAA-MM-DD` |
| `escenario` | string | Lo que se simuló |
| `participantes` | `{ tipo, nombre }[]` | Operadores, organismos o personal propio, como empresas u organismos, nunca personas |
| `accionesPendientes` | integer | Acciones derivadas sin cumplir |
| `version` | integer | Versión del registro |

Reservados: ninguno.

### `sucesos.simulacro-actualizado` · versión 1

Lo publica cada edición de un simulacro. Datos: los de `sucesos.simulacro-registrado` más `cambios` (campos que cambiaron). Reservados: ninguno.

### `sucesos.personal-del-pre-actualizado` · versión 1

Lo publican el alta y cada cambio del padrón del personal alcanzado por la capacitación (REQ-SUC-022). Sin legajo ni nombre. Datos: `personalId`, `empresaId`, `linea`, `categoria` (`operativo` \| `jerarquico`), `activo` y `version`. Reservados: ninguno.

### `sucesos.capacitacion-registrada` · versión 1

Lo publica el alta de una capacitación en el PRE (REQ-SUC-022; técnico 8.1.7 inc. 3). Los asistentes van como cantidad, nunca sus legajos. Datos: `capacitacionId`, `empresaId`, `linea`, `fecha`, `contenido`, `instructor`, `cantidadDeAsistentes` y `version`. Reservados: ninguno.

### `sucesos.capacitacion-actualizada` · versión 1

Lo publica cada edición de una capacitación. Datos: los de `sucesos.capacitacion-registrada` más `cambios`. Reservados: ninguno.

### `sucesos.alerta-del-pre` · versión 1

Lo publica la tarea programada de los relojes del plan, una sola vez por empresa, línea, tipo, estado y referencia: revisión anual o simulacro por vencer o vencidos (REQ-SUC-020 y REQ-SUC-021) y, cerrado el año calendario, personal sin capacitación (REQ-SUC-022). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `empresaId`, `linea` | string | Empresa y línea |
| `tipo` | `revision` \| `simulacro` \| `capacitacion` | Qué reloj |
| `estado` | `por_vencer` \| `vencido` \| `sin_capacitacion` | Estado que se avisa |
| `vence` | string \| null | Vencimiento del reloj (revisión y simulacro) |
| `anio` | integer \| null | Año cerrado (capacitación) |
| `sinCapacitacion` | integer \| null | Cuántas personas no tuvieron capacitación ese año; la lista sale de `GET /sucesos/plan-de-respuesta/capacitaciones/faltantes` |

Reservados: ninguno.

### `sucesos.expediente-abierto` · versión 1

Lo publica la apertura del expediente del suceso (T1-24, REQ-SUC-008). Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `expedienteId` | string | Id del expediente |
| `conOperador` | boolean | Involucra un tren de un operador: exige el acta conjunta (REQ-SUC-011) |
| `conDanos` | boolean | Hubo daños: con terceros o corte de vía, exige la planilla /04 |
| `pasoANivel` | `regular` \| `cruce_irregular` \| null | Paso a nivel o cruce irregular (SO-PE-001 V.3.3) |
| `empresaOperadora` | string \| null | Empresa operadora del tren: solo un usuario suyo firma por el operador (SO-PE-001 V.5) |
| `version` | integer | Versión del expediente |

Reservados: ninguno.

### `sucesos.expediente-actualizado` · versión 1

Lo publica un cambio de los datos del expediente antes de presentarlo. Datos: los de `sucesos.expediente-abierto` más `cambios` (string[]: `conOperador`, `conDanos`, `pasoANivel`, `empresaOperadora`). Reservados: ninguno.

### `sucesos.expediente-presentado` · versión 1

Lo publica la presentación del expediente completo a Seguridad Operacional (técnico 8.3.2 y 8.3.3; REQ-SUC-008 y REQ-SUC-011), que cumple el reloj de 5 días hábiles. Datos: los campos comunes más `expedienteId`, `presentadoEn`, `vence` (string \| null: vencimiento del reloj) y `enPlazo` (boolean). Reservados: ninguno.

### `sucesos.documento-registrado` · versión 1

Lo publica el alta de un documento del expediente con su versión 1. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `documentoId` | string | Id del documento |
| `tipo` | string | `TipoDeDocumento` de `src/dominio/expediente.ts` |
| `reservado` | boolean | El informe /03 y la denuncia: con datos personales (Ley 25.326) |
| `versionId` | string | Id de la versión |
| `version` | integer | Número de la versión (1 en el alta) |

Nunca lleva el contenido, el motivo ni la huella de la versión: la de un contenido chico se recupera probando candidatos. Reservados: ninguno.

### `sucesos.documento-corregido` · versión 1

Lo publica una corrección: la versión siguiente del documento, que se vuelve a firmar. Datos: los de `sucesos.documento-registrado`, con la versión nueva. Reservados: ninguno.

### `sucesos.documento-firmado` · versión 1

Lo publica cada firma de la versión vigente de un documento. Datos: los de `sucesos.documento-registrado` (con la versión firmada) más `firmaId` y `firmante` (el cargo: `jefe_via_y_obras`, `jefe_transporte`, `jefe_mecanica`, `jefe_up`, `referente_so`, `concesionario` u `operador`). Reservados: ninguno.

### `sucesos.pedido-de-informe-notificado` · versión 1

Lo publica el registro de un pedido de informe notificado a un agente (T1-25, REQ-SUC-007; SO-PE-001 V.3.4 y formulario /06): abre su reloj de 48 h. Datos: los campos comunes más `pedidoId`, `notificadoEn` y `vence` (ISO 8601). Nunca el agente, lo que se le pregunta ni la huella. Reservados: ninguno.

### `sucesos.descargo-recibido` · versión 1

Lo publica el registro del descargo firmado del agente (formulario /07), que cumple el reloj de su pedido. Datos: los campos comunes más `pedidoId`, `descargoId`, `recibidoEn`, `vence` (ISO 8601) y `enPlazo` (boolean). Nunca el contenido ni la huella. Reservados: ninguno.

### `sucesos.orden-de-paso-a-nivel-emitida` · versión 1

Lo publica un accidente en un paso a nivel o un cruce irregular (T1-25, REQ-SUC-032; SO-PE-001 V.3.3.2 a V.3.3.4), una sola vez por suceso y orden: abre la orden de trabajo en mantenimiento. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `ordenId` | string | Id de la orden |
| `orden` | `relevamiento` \| `cierre` | Relevar el paso y corregir sus deficiencias, o cerrar el cruce irregular |
| `area` | `infraestructura` \| `via_y_obras` | Quién la cumple |
| `pasoANivel` | `regular` \| `cruce_irregular` \| null | Lo que registró el expediente; null si solo lo dice el subtipo del suceso |
| `horaSuceso` | string | Hora del suceso |
| `norma` | string | Artículo del SO-PE-001 |

Reservados: ninguno.

## Rutas del suceso

Bajo `/sucesos` (T1-22), con `config.permiso` `sucesos.suceso`: `GET /sucesos` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `estado`, `despuesDe` y `limite`), `POST /sucesos` (alta), `GET /sucesos/:id` (con sus relojes), `PATCH /sucesos/:id` (edición con `version`; 409 si cambió, o si con el expediente abierto una reclasificación de `clase`, `categoria`, `subtipo` o `conTerceros` deja de exigir un documento que ya está cargado) y `POST /sucesos/:id/informar` (paso a «informado», 422 con los datos faltantes). El alta exige hora del suceso, hora de conocimiento, ramal y km (422 con todo lo que falta), toma la empresa del usuario y rechaza una línea o un ramal fuera de su alcance (404). La consulta, la edición y el informe cargan el suceso y llaman `exigir`: otra empresa u otro ramal reciben 404. En la edición la empresa no cambia nunca, y una línea o un ramal nuevos también pasan por `exigir`. El conductor y el jefe de tren entran por el cuerpo (`{ nombre, legajo }`) pero nunca salen en la respuesta.

## Rutas del expediente

Bajo `/sucesos` (T1-24, `src/http/expediente.ts`), con `config.permiso` `sucesos.expediente`: `GET /sucesos/expedientes` (listado filtrado en SQL por el alcance, con `estado` pendiente o presentado, `linea`, `ramal`, `despuesDe` y `limite`), `POST /sucesos/:id/expediente` (abre el expediente con `conOperador`, `conDanos` y `pasoANivel`), `GET /sucesos/:id/expediente` (la descarga: reloj, requisitos, faltantes y documentos con su versión vigente y sus firmas), `PATCH /sucesos/:id/expediente` (con `version`, hasta presentarlo; 409 si quita el operador o borra la empresa operadora ya registrada, o si un dato deja de exigir un documento que ya está cargado; 422 si registra una empresa operadora sin operador, también en `POST`), `POST /sucesos/:id/expediente/documentos` (documento nuevo con su versión 1), `POST /sucesos/:id/expediente/presentar` (con `version`; 422 con todos los faltantes, 409 si ya se presentó), `GET /sucesos/documentos/:id` (con todas sus versiones y firmas), `POST /sucesos/documentos/:id/versiones` (corrección con motivo), `POST /sucesos/documentos/:id/firmas` (`firmante` y la `version` que se leyó; 409 si ya no es la vigente o si esa persona ya firmó la versión con otro cargo, 422 si el formulario no pide ese cargo, 403 si quien firma no es de la empresa que ese cargo representa) y `GET /sucesos/firmas/:id`. Cada caso de uso carga el suceso del que cuelga (por su id, o el del documento o la firma) y llama `exigir`: otra empresa u otro ramal reciben 404. La excepción es el operador registrado en el expediente (`empresaOperadora`, en `POST` y `PATCH`): un usuario suyo con rol `operador` lee (`GET /sucesos/documentos/:id`) y firma los documentos que llevan su firma (acta conjunta e informe conjunto final), con su alcance de línea y ramal; el resto del suceso y del expediente le responde 404.

Los documentos reservados (informe /03 y denuncia; `DOCUMENTOS_RESERVADOS` de `src/dominio/expediente.ts`) se ven como existentes, con su tipo, número de versión y firmas, y cuentan para la completitud; su `contenido`, su `huella` y su `motivo` salen en null por todas las rutas, para todos los roles. La auditoría y los eventos de lo reservado guardan solo ids. Su lectura auditada es T1-87.

## Rutas del plan de respuesta

Bajo `/sucesos/plan-de-respuesta` (T1-33), cada una con `config.permiso` (`sucesos.plan-de-respuesta`, `sucesos.simulacro`, `sucesos.personal-del-pre` y `sucesos.capacitacion`): `GET situacion?linea=` (qué PRE rige, relojes y revisiones pendientes), `versiones` (listado, alta, lectura, `POST :id/comunicacion` y `POST :id/coordinaciones`), `cambios-significativos`, `simulacros` (listado, alta, lectura y edición), `personal` (padrón: listado, alta y edición) y `capacitaciones` (listado, alta, lectura, edición, `GET faltantes?anio=` y `GET exportacion?anio=&formato=csv`). El alta toma la empresa del usuario; leer o escribir un registro de otra empresa, línea o ramal responde 404; la exportación del registro anual lleva datos personales y queda en la auditoría.

## Rutas de los pedidos de informe y del paso a nivel

Bajo `/sucesos` (T1-25, `src/http/pedidosYPaso.ts`), con `config.permiso` `sucesos.pedido-de-informe` y `sucesos.paso-a-nivel`: `GET /sucesos/pedidos-de-informe` (listado filtrado en SQL por el alcance, con `linea`, `ramal`, `pendientes`, `despuesDe` y `limite`), `GET /sucesos/:id/pedidos-de-informe` (el reloj de cada agente), `GET /sucesos/:id/pedidos-de-informe/cantidad` (solo cuántos pedidos y descargos hay; la usa T1-37), `POST /sucesos/:id/pedidos-de-informe` (`agente`, `contenido` y `notificadoEn`; 422 sin agente o con una notificación anterior al suceso o a futuro), `GET /sucesos/pedidos-de-informe/:id`, `POST /sucesos/pedidos-de-informe/:id/descargo` (`contenido`, `firmadoEn` y `recibidoEn`; 409 si ya tiene descargo, 422 si se firmó antes de la notificación o se recibió antes de firmarse), `GET /sucesos/descargos/:id`, `GET /sucesos/:id/paso-a-nivel` (órdenes emitidas y cierre del cruce) y `POST /sucesos/:id/paso-a-nivel/cierre` (`cerradoEn` y `cruceId`; 409 sin expediente o si ya se cerró, 422 si no es un accidente en un cruce irregular, si la fecha cae fuera de rango o si falta la constancia de escribano completa). Las respuestas de los pedidos y descargos tienen solo ids, horas y el estado del reloj: nunca el agente, el contenido ni la huella, para ningún rol. Cada caso de uso carga el suceso del que cuelga (por su id, o el del pedido o el descargo) y llama `exigir`: otra empresa u otro ramal reciben 404, y el 404 de un pedido o un descargo no nombra el suceso.
