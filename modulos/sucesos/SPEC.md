# Módulo de sucesos y emergencias

Paquete `@crm/sucesos`, esquema `sucesos`. Registra los accidentes e incidencias de la concesión, los clasifica con las tipologías del pliego, controla el aviso inicial con los once datos mínimos, deriva los avisos del plan de respuesta ante emergencias (PRE), cuenta los relojes y arma el expediente. Requisitos: [plan/requisitos/SUC.md](../../plan/requisitos/SUC.md). Fuentes: técnico art. 8 y anexo 1 (SO-001 y SO-PE-001 de BCyL, que rigen mientras el concesionario no presente su PRE); contrato 7.6, 9.3, 24 y 26 y anexo IV; convenios del anexo 4 de los PBCP.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: catálogos y clasificación (`catalogos.ts`, `clasificacion.ts`), once datos del aviso inicial (`avisoInicial.ts`), derivación de avisos (`derivacion.ts`) y motivos de hecho relevante (`hechoRelevante.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento |
| `src/http/` | `crearPluginDeSucesos(dependencias)`: el plugin de Fastify que monta `apps/api` |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` bajo `/modulos/sucesos` |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos y tipos públicos |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`sucesos.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Cada tabla nueva de registros lleva los dos triggers y su fecha de conservación: `conservar_hasta`, que calcula `conservarHasta({ finDeConcesion, aniosDeConservacion })` de `src/dominio/conservacion.ts` (10 años o más, de la configuración de la app) y que la base deja extender pero no acortar.
- Tablas (`db/migraciones/0002-suceso.sql`, tipos en `src/db/esquema.ts`): `sucesos` (la raíz, con `empresa_id`, `linea`, `ramal` y `km`, índice por los tres primeros y número único por empresa), y las que cuelgan de ella por `suceso_id`: `personas_del_suceso`, `relojes_del_suceso`, `avisos_del_suceso` y `comunicaciones_del_suceso`. Las hijas no repiten empresa ni ubicación: se autorizan cargando el suceso, y la base no deja pasarlas a otro suceso ni cambiar la empresa del suceso. Una comunicación no cambia lo comunicado: solo se completan una vez la hora de envío y la constancia.
- Expediente (`db/migraciones/0003-expediente.sql`): `expedientes_del_suceso` (uno por suceso), `documentos_del_suceso` (el tipo de `dominio/expediente.ts`, inalterable), `versiones_de_documento` (contenido y huella SHA-256, numeradas 1, 2, 3… sin saltos; la corrección desde la segunda dice su motivo), `firmas_de_documento` (cargo que firma y huella de lo firmado; una por cargo y versión, siempre sobre la vigente), `medidas_del_suceso` (origen, responsable, vencimiento y estado; «verificada» exige la evaluación de eficacia) y `evidencias_del_suceso` (clave y versión en `@crm/archivos`, huella SHA-256, autor como identificador, hora de captura con su origen y hora de carga). Todas cuelgan del suceso por `suceso_id`, con clave foránea compuesta cuando además cuelgan de un documento, una versión o una medida. Una versión firmada no se modifica: corregir es agregar la siguiente y la anterior queda con sus firmas. Documentos, firmas y evidencias no admiten ningún UPDATE salvo extender `conservar_hasta`.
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
| `datosFaltantes` | string[] | Ids de los once datos mínimos que faltan (`fecha_hora`, `tren`, `conductor`, `origen_destino`, `lugar`, `via_principal`, `magnitud`, `danos_via`, `clima`, `acceso_vehicular`, `otros_datos`) |
| `motivosDeHechoRelevante` | string[] | Motivos sugeridos de hecho relevante (contrato 24.3.1) |

Reservados: ninguno.

### `sucesos.suceso-actualizado` · versión 1

Lo publica cada cambio del suceso (edición, paso a informado, reclasificación). Lo usan el boletín (ampliación) y los mismos suscriptores del alta. Datos: la misma foto de `sucesos.suceso-registrado`, ya con el cambio, más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cambios` | string[] | Campos de la foto que cambiaron |

Reservados: ninguno.

### `sucesos.suceso-normalizado` · versión 1

Lo publica la normalización (T1-28). Lo usan el boletín (normalización) y el aviso de fin de interrupción. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `normalizadoEn` | string | Cuándo se restableció la circulación |
| `interrupcion` | `{ inicio, fin }` \| null | Inicio y fin reales de la interrupción, si la hubo |

Reservados: ninguno.

### `sucesos.cruce-irregular-cerrado` · versión 1

Lo publica el cierre de un cruce irregular después de un accidente (T1-25; SO-PE-001 V.3.3.4: Vía y Obras lo cierra con constancia de escribano). Lo escucha red ferroviaria para dar de baja el cruce (T1-41, REQ-RED-014), suscrita por el nombre y sin importar este paquete. Datos: los campos comunes más:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `cruceId` | string \| null | Id del cruce en red ferroviaria si estaba relevado; si no, vale el ramal y km |
| `cerradoEn` | string | Cuándo se cerró |
| `actaDeCierre` | string \| null | Referencia del acta del escribano, si ya está |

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
