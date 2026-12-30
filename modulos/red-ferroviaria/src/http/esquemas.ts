// Esquemas JSON de las rutas de la red: validan la forma de la entrada (ajv de Fastify) y alimentan el OpenAPI que
// publica `apps/api`. Las reglas (la fecha civil, el km a la milésima, la coordenada) las aplica el dominio. Las
// respuestas declaran sus campos de primer nivel; lo anidado que ya describe `contratos.ts` va como objeto abierto, para
// que el serializador no descarte nada.
import { CAPAS, VIAS } from "../dominio/capas.ts";
import { TIPOS_FUERA_DE_TRAMO } from "../dominio/fueraDeTramo.ts";
import { TIPOS_DE_PRECAUCION } from "../dominio/precauciones.ts";

/** El problem+json (RFC 9457) de toda respuesta de error; igual al de `apps/api/src/problema.ts`. */
export const esquemaDeProblema = {
  type: "object",
  required: ["type", "title", "status", "codigo"],
  properties: {
    type: { type: "string" },
    title: { type: "string" },
    status: { type: "integer" },
    detail: { type: "string" },
    instance: { type: "string" },
    codigo: { type: "string" },
    traceId: { type: "string" },
    errores: {
      type: "array",
      items: {
        type: "object",
        required: ["campo", "mensaje"],
        properties: { campo: { type: "string" }, mensaje: { type: "string" } },
      },
    },
  },
} as const;

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLectura = {
  400: problema("Consulta mal formada: una fecha que no es AAAA-MM-DD, un número fuera de rango o un cursor inválido"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o es de una línea o un ramal fuera del alcance del usuario"),
  422: problema("La consulta no se puede responder (km inválido, sin eje para proyectar la coordenada)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const fechaONulo = { type: ["string", "null"], description: "AAAA-MM-DD; `null` si sigue vigente" } as const;
export const limite = { type: "integer", minimum: 1, maximum: 500, description: "Por omisión, 100" } as const;
export const cursor = {
  type: "string",
  maxLength: 400,
  description: "El `siguiente` de la página anterior",
} as const;
export const siguiente = {
  type: ["string", "null"],
  description: "Cursor de la página siguiente; `null` si no hay más",
} as const;
const abierto = { type: "object", additionalProperties: true } as const;
const lista = (description: string) => ({ type: "array", description, items: abierto }) as const;

export const ramalesPorLinea = {
  type: "object",
  required: ["lineas"],
  properties: {
    lineas: {
      type: "array",
      items: {
        type: "object",
        required: ["codigo", "nombre", "ramales"],
        properties: {
          codigo: { type: "string" },
          nombre: { type: "string" },
          ramales: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "nombre"],
              properties: { id: { type: "string" }, nombre: { type: "string" } },
            },
          },
        },
      },
    },
  },
} as const;

export const filtroDeTramos = {
  type: "object",
  required: ["fecha"],
  additionalProperties: false,
  properties: { fecha, linea: codigo, ramal: codigo, limite, cursor },
} as const;

const cambio = {
  type: ["object", "null"],
  description: "El cambio que creó la versión (acto, fundamento y vigencia), sin su autor",
  properties: {
    vigenteDesde: fecha,
    acto: { type: ["string", "null"] },
    actoFecha: { type: ["string", "null"] },
    fundamento: { type: ["string", "null"] },
    retroactivo: { type: "boolean" },
  },
} as const;

export const tramo = {
  type: "object",
  required: ["tramoId", "versionId", "linea", "ramal", "kmDesde", "kmHasta", "origen", "vigenteDesde"],
  properties: {
    tramoId: { type: "string" },
    versionId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    kmDesde: { type: "number", description: "Progresiva global del ramal, a la milésima" },
    kmHasta: { type: "number" },
    origen: { ...abierto, description: "Fila del anexo I (línea, página, fila) o acto de afectación con su fecha" },
    vigenteDesde: fecha,
    vigenteHasta: fechaONulo,
    cambio,
  },
} as const;

export const paginaDeTramos = {
  type: "object",
  required: ["fecha", "tramos", "siguiente"],
  properties: { fecha, tramos: { type: "array", items: tramo }, siguiente },
} as const;

export const parametroTramo = {
  type: "object",
  required: ["tramoId"],
  properties: { tramoId: { type: "string", pattern: "^\\d{1,18}$" } },
} as const;

/** La numeración de los km que se leen, que devuelve un pedido con km (T1-560; REQ-RED-003). */
const numeracion = {
  type: "string",
  description:
    "La numeración de los km que devuelve esta lectura: las progresivas que el ramal tiene a su fecha. `0` si nunca se corrió " +
    "un tramo. Va tal cual en el pedido que se arma con estos km, que responde 409 si los toma con las progresivas de otra " +
    "fecha o si después se corrió un tramo del ramal. No se interpreta: solo se compara",
} as const;

export const versionesDeTramo = {
  type: "object",
  required: ["tramoId", "versiones"],
  properties: {
    tramoId: { type: "string" },
    versiones: {
      type: "array",
      items: {
        ...tramo,
        required: [...tramo.required, "numeracion"],
        properties: {
          ...tramo.properties,
          numeracion: {
            ...numeracion,
            description:
              "La numeración de los km de esta versión: la de hoy si rige; si ya terminó, la de sus últimos días; si todavía no " +
              "empezó, la de su comienzo. Al corregir las progresivas del tramo va la de la última. `0` si nunca se corrió un " +
              "tramo del ramal",
          },
        },
      },
    },
  },
} as const;

export const consultaDeSituaciones = {
  type: "object",
  required: ["fecha", "ramal"],
  additionalProperties: false,
  properties: { fecha, ramal: codigo },
} as const;

export const situacionesDelRamal = {
  type: "object",
  required: ["fecha", "ramal", "situaciones"],
  properties: {
    fecha,
    ramal: { type: "string" },
    situaciones: {
      type: "array",
      description: "Una por tramo con situación cargada, en el orden de los tramos por km; sin el autor del cambio",
      items: {
        type: "object",
        required: ["situacionId", "tramoId", "linea", "ramal", "situacion", "causa", "vigenteDesde"],
        properties: {
          situacionId: { type: "string" },
          tramoId: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
          situacion: { type: "string" },
          causa: { type: "string" },
          habilitacion: { type: ["object", "null"], additionalProperties: true },
          vigenteDesde: fecha,
          vigenteHasta: fechaONulo,
        },
      },
    },
  },
} as const;

export const consultaDeFicha = {
  type: "object",
  required: ["fecha"],
  additionalProperties: false,
  properties: {
    fecha,
    distanciaKm: {
      type: "number",
      minimum: 0,
      maximum: 1000,
      default: 1,
      description: "Hasta cuántos km buscar estaciones, PaN y OdA (por omisión, 1)",
    },
    ramal: codigo,
    km: { type: "number", description: "Progresiva global del ramal; va con `ramal`" },
    lon: { type: "number", minimum: -180, maximum: 180, description: "WGS 84; va con `lat`" },
    lat: { type: "number", minimum: -90, maximum: 90, description: "WGS 84; va con `lon`" },
    x: { type: "number", description: "POSGAR 07 (la faja sale de x); va con `y`" },
    y: { type: "number", description: "POSGAR 07; va con `x`" },
    tomaDePosesion: { ...fecha, description: "AAAA-MM-DD, para la clase meta (técnico 26.2.6)" },
  },
} as const;

export const ficha = {
  type: "object",
  required: ["ramal", "km", "fecha", "distanciaKm", "dentro", "numeracion"],
  description:
    "`FichaDeUbicacion` de contratos.ts: todo lo que regía en ese punto a la fecha, y la numeración de los km a esa fecha",
  properties: {
    numeracion,
    ramal: { type: "string" },
    km: { type: "number" },
    fecha,
    distanciaKm: { type: "number" },
    proyeccion: { type: ["object", "null"], additionalProperties: true },
    dentro: { type: "boolean" },
    tramo: { type: ["object", "null"], additionalProperties: true },
    situacion: { description: "La situación del tramo, `null` o «fuera de la concesión»" },
    responsables: { type: ["object", "null"], additionalProperties: true },
    clase: { description: "Segmentos de clase con su meta, o «sin dato»" },
    velocidad: { description: "Segmentos de velocidad, o «sin dato»" },
    cargaPorEje: { description: "Segmentos de carga por eje, o «sin dato»" },
    jurisdiccion: { type: ["object", "null"], additionalProperties: true },
    zona: { type: ["object", "null"], additionalProperties: true },
    estaciones: lista("Estaciones, apeaderos, puertos y patios cercanos"),
    pasosANivel: lista("Pasos a nivel cercanos con sus atributos a la fecha"),
    obrasDeArte: lista("Obras de arte cercanas con su calificación"),
  },
} as const;

const LISTADOS = ["ramales", "anexo-iii", "activos-lineales", "anexo-2", "pasos-a-nivel", "obras-de-arte"];

export const filtroDeImportaciones = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, listado: { type: "string", enum: LISTADOS }, limite, cursor },
} as const;

export const filtroDeBajasYCorrecciones = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  properties: { linea: codigo, limite, cursor },
} as const;

const datosDeUnaFila = {
  type: ["object", "null"],
  properties: {
    ramal: { type: "string" },
    entre: { type: ["string", "null"] },
    kmDesde: { type: "number" },
    kmHasta: { type: "number" },
    longitudImpresa: { type: "number" },
    vias: { type: ["integer", "null"] },
    kmViaImpreso: { type: ["number", "null"] },
    situacion: { type: "string" },
  },
} as const;
export const paginaDeBajasYCorrecciones = {
  description: "Lo dado de baja y lo corregido, de lo último a lo primero",
  type: "object",
  properties: {
    linea: { type: "string" },
    elementos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          cambioId: { type: "string" },
          que: { type: "string", enum: ["baja", "correccion"] },
          tipo: {
            type: "string",
            enum: [
              "tramo",
              "limite",
              "responsable",
              "estacion",
              "paso-a-nivel",
              "obra-de-arte",
              "segmento-de-capa",
              "fila-del-listado",
            ],
          },
          id: { type: "string", description: "El id de lo que se dio de baja o de la fila corregida" },
          linea: { type: "string" },
          ramal: { type: "string" },
          kmDesde: { type: "number" },
          kmHasta: { type: "number" },
          capa: { type: ["string", "null"] },
          pagina: { type: ["integer", "null"] },
          fila: { type: ["integer", "null"] },
          registradoEn: { type: "string", format: "date-time" },
          antes: { ...datosDeUnaFila, description: "Lo que decía la fila corregida; `null` en una baja" },
          ahora: { ...datosDeUnaFila, description: "Lo que dice desde esa corrección; `null` en una baja" },
          motivo: { type: "string", description: "Solo si quien lee es del concesionario" },
          autor: { type: "string", description: "Quién lo pidió. Solo si quien lee es del concesionario" },
        },
      },
    },
    siguiente,
  },
} as const;

export const camposDeImportacion = {
  importacionId: { type: "string" },
  linea: { type: "string" },
  listado: { type: "string", enum: LISTADOS },
  archivo: { type: "string" },
  huella: { type: "string", description: "SHA-256 del archivo" },
  vigenteDesde: fecha,
  registradoEn: { type: "string", format: "date-time" },
  filas: {
    type: "object",
    additionalProperties: { type: "integer" },
    description: "Leídas, cargadas, observadas y rechazadas",
  },
} as const;

export const paginaDeImportaciones = {
  type: "object",
  required: ["importaciones", "siguiente"],
  properties: {
    importaciones: { type: "array", items: { type: "object", properties: camposDeImportacion } },
    siguiente,
  },
} as const;

export const parametroImportacion = {
  type: "object",
  required: ["importacionId"],
  properties: { importacionId: { type: "string", pattern: "^\\d{1,18}$" } },
} as const;

export const importacion = {
  type: "object",
  properties: {
    ...camposDeImportacion,
    informe: {
      ...abierto,
      description: "El informe de carga: filas rechazadas y observadas con archivo, página, fila, motivo y texto",
    },
  },
} as const;

export const consultaParaRelevar = {
  type: "object",
  required: ["fecha"],
  additionalProperties: false,
  properties: { fecha, linea: codigo },
} as const;

export const huecosParaRelevar = {
  type: "object",
  required: ["fecha", "capas", "jurisdiccion", "zonas"],
  properties: {
    fecha,
    capas: lista("REQ-RED-008: por capa y línea, los km concesionados sin segmento, con su total"),
    jurisdiccion: lista("REQ-RED-020: los km concesionados sin jurisdicción"),
    zonas: lista("REQ-RED-021: por línea, los km operativos sin zona de vía, con su total"),
  },
} as const;

export const sinDatoParaRelevar = {
  type: "object",
  required: ["fecha", "superestructura", "pasosANivel", "obrasDeArte"],
  properties: {
    fecha,
    superestructura: lista("REQ-RED-011: por línea, los km operativos con la superestructura sin dato"),
    pasosANivel: lista("REQ-RED-013: los PaN con algún atributo sin dato"),
    obrasDeArte: lista("REQ-RED-017: las OdA con algún dato por relevar"),
  },
} as const;

const deFueraDeTramo = {
  tipo: { type: "string", enum: TIPOS_FUERA_DE_TRAMO },
  id: { type: "string" },
  linea: codigo,
  ramal: codigo,
  kmDesde: { type: "number" },
  kmHasta: { type: "number", description: "El mismo que `kmDesde` si es un punto" },
  masAllaDeUnLimite: {
    type: "boolean",
    description:
      "Está más allá de un límite de la concesión que rige ese día: ahí no tiene que haber tramo (REQ-RED-007)",
  },
} as const;
/** Lo que está en km sin tramo a una fecha (T1-508): sin nombres, que se buscan con el id. */
export const fueraDeTramo = {
  type: "array",
  description:
    "Cada responsable, estación, paso a nivel, obra de arte o segmento de capa con km que ese día no son de ningún tramo. " +
    "De un responsable o un segmento van los km sin tramo, un renglón por pedazo",
  items: { type: "object", required: Object.keys(deFueraDeTramo), properties: deFueraDeTramo },
} as const;
/** Lo que se cargó recién y quedó en un km sin tramo, con el primer día en que le pasa. */
export const avisoDeCarga = {
  type: "array",
  description: "Lo cargado que queda en un km que no es de ningún tramo. Se guardó igual: es un aviso",
  items: {
    type: "object",
    required: [...Object.keys(deFueraDeTramo), "desde"],
    properties: { ...deFueraDeTramo, desde: { ...fecha, description: "El primer día en que queda sin tramo" } },
  },
} as const;
export const fueraDeTramoParaRelevar = {
  type: "object",
  required: ["fecha", "fueraDeTramo"],
  properties: { fecha, fueraDeTramo },
} as const;

export const consultaDeCalibracion = {
  type: "object",
  required: ["fecha", "umbralM"],
  additionalProperties: false,
  properties: {
    fecha,
    umbralM: { type: "number", exclusiveMinimum: 0, description: "Metros: desde cuánto una estación sale a calibrar" },
    linea: codigo,
    ramal: codigo,
  },
} as const;

export const controlDeCalibracion = {
  type: "object",
  required: ["fecha", "umbralM", "estaciones", "paraCalibrar", "sinPosicionSobreElEje"],
  properties: {
    fecha,
    umbralM: { type: "number" },
    estaciones: lista("Las estaciones del anexo 2 medidas sobre el eje"),
    paraCalibrar: lista("Las que superan el umbral, de la más lejana a la más cercana"),
    sinPosicionSobreElEje: lista("Las que tienen coordenadas pero su km no cae sobre el eje a la fecha"),
  },
} as const;

export const consultaDeSegmentos = {
  type: "object",
  required: ["fecha", "ramal"],
  additionalProperties: false,
  properties: { fecha, ramal: codigo, capa: { type: "string", enum: CAPAS } },
} as const;

export const segmentoDeCapa = {
  type: "object",
  properties: {
    segmentoId: { type: "string" },
    versionId: { type: "string", description: "La versión leída: es la que pide una corrección" },
    linea: { type: "string" },
    ramal: { type: "string" },
    capa: { type: "string", enum: CAPAS },
    via: { type: "string", enum: VIAS },
    kmDesde: { type: "number" },
    kmHasta: { type: "number" },
    valor: { ...abierto, description: "Los datos de la capa: en `clase`, la recibida, la actual y la exigida" },
    origen: {
      ...abierto,
      type: ["object", "null"],
      description: "La fila del listado de la que salió, si salió de uno",
    },
    vigenteDesde: fecha,
    vigenteHasta: { type: ["string", "null"], description: "AAAA-MM-DD; `null` si sigue vigente" },
    cambio: { ...abierto, description: "El último cambio, el que creó la versión, sin su autor" },
    respaldos: {
      type: "array",
      description:
        "El acto o el fundamento que respalda cada dato, del cambio más viejo al más nuevo: corregir un dato no le quita a " +
        "los demás el suyo. El fundamento de una decisión del RTV sale como «[reservado]» para quien no lo ve",
      items: {
        type: "object",
        properties: {
          campos: {
            type: "array",
            items: { type: "string" },
            description: "`via`, `kmDesde`, `kmHasta`, `inicio` o `valor/<dato>`",
          },
          vigenteDesde: fecha,
          acto: { type: ["string", "null"] },
          actoFecha: { type: ["string", "null"] },
          fundamento: { type: ["string", "null"] },
          retroactivo: { type: "boolean" },
        },
      },
    },
  },
} as const;

export const segmentosDelRamal = {
  type: "object",
  required: ["fecha", "ramal", "numeracion", "segmentos"],
  properties: { fecha, ramal: { type: "string" }, numeracion, segmentos: { type: "array", items: segmentoDeCapa } },
} as const;

export const consultaDePrestaciones = {
  type: "object",
  required: ["fecha", "ramal", "kmDesde", "kmHasta"],
  additionalProperties: false,
  properties: { fecha, ramal: codigo, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
} as const;

const prestacion = (valor: object, que: string) =>
  ({
    type: ["object", "null"],
    description: `${que}; \`null\` es «sin dato»`,
    properties: {
      segmentoId: { type: "string" },
      kmDesde: {
        type: "number",
        description: "Del segmento entero, que puede ser más largo que el tramo pedido, en las progresivas de la fecha",
      },
      kmHasta: { type: "number" },
      valor: { type: "object", properties: valor },
      vigenteDesde: {
        ...fecha,
        description:
          "Desde qué día rigen seguidos ese valor y esa decisión en esos km. Corregir otro km del segmento o correr el tramo " +
          "no la cambia",
      },
      vigenteHasta: {
        ...fechaONulo,
        description:
          "La baja de la versión del segmento que rige a la fecha, si la tiene. Después puede seguir el mismo valor, con otros km",
      },
      tieneDecisionDelRtv: {
        type: "boolean",
        description: "Si lo decidió un RTV; no la tiene lo que viene del pliego. Lo ven todos",
      },
      rtv: {
        type: ["object", "null"],
        description:
          "El RTV por el que el valor rige en esos km; `null` si no tiene decisión. No va si quien lee no lo ve: lo ven el " +
          "concesionario, la CNRT y el subcontratista que mantiene todo el segmento, de lo que cargó su empresa",
        properties: {
          nombre: { type: "string" },
          cargo: { type: "string" },
          fundamento: { type: ["string", "null"], description: "No va si lee la CNRT" },
          tieneFundamento: { type: "boolean", description: "Solo si lee la CNRT: hay uno cargado, sin su texto" },
        },
      },
    },
  }) as const;

export const prestacionesDelTramo = {
  type: "object",
  required: ["ramal", "kmDesde", "kmHasta", "fecha", "segmentos", "precauciones"],
  properties: {
    ramal: { type: "string" },
    kmDesde: { type: "number" },
    kmHasta: { type: "number" },
    fecha,
    segmentos: {
      type: "array",
      description:
        "De menor a mayor, cortados donde cambia alguno de los dos valores, quién lo decidió o desde cuándo. Sin los km que no son de un tramo",
      items: {
        type: "object",
        properties: {
          kmDesde: { type: "number" },
          kmHasta: { type: "number" },
          via: { type: "string", enum: VIAS, description: "En doble vía, una entrada por cada una" },
          velocidad: prestacion({ kmPorHora: { type: "number" } }, "La velocidad máxima permanente"),
          cargaPorEje: prestacion({ toneladas: { type: "number" } }, "La carga por eje permanente"),
        },
      },
    },
    precauciones: {
      type: "array",
      description: "Las que tocan el tramo y rigen en algún momento del día",
      items: {
        type: "object",
        properties: {
          renglonId: { type: "string" },
          boletin: { type: "string", description: "El número del boletín de vía" },
          kmDesde: { type: "number", description: "En las progresivas de la fecha consultada" },
          kmHasta: { type: "number" },
          tipo: { type: "string", enum: TIPOS_DE_PRECAUCION },
          velocidad: {
            type: ["number", "null"],
            description: "En km/h; 0 en el tipo B, y null si solo limita la carga por eje",
          },
          cargaPorEje: {
            type: ["number", "null"],
            description: "La carga máxima por eje, en toneladas; null si no la limita",
          },
          seccion: { type: ["string", "null"] },
          contacto: { type: ["string", "null"], description: "Solo si lee el concesionario" },
          rigeDesde: { type: "string", description: "ISO 8601 en UTC" },
          rigeHasta: { type: ["string", "null"], description: "ISO 8601 en UTC; `null` si nadie la excluyó" },
        },
      },
    },
  },
} as const;

export const consultaDeCapa = {
  type: "object",
  required: ["fecha"],
  additionalProperties: false,
  properties: { fecha, linea: codigo },
} as const;

const tramoDeLaCapa = {
  tramoId: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  kmDesde: { type: "number" },
  kmHasta: { type: "number" },
  operativo: { type: "boolean", description: "REQ-RED-005: falso si la situación a la fecha es una que no opera" },
} as const;

export const capa = {
  type: "object",
  required: ["type", "fecha", "sistema", "features", "sinGeometria"],
  properties: {
    type: { type: "string", enum: ["FeatureCollection"] },
    fecha,
    sistema: abierto,
    features: {
      type: "array",
      description: "Un tramo con geometría por `Feature`: LineString en WGS 84 `[lon, lat]`, de `kmDesde` a `kmHasta`",
      items: {
        type: "object",
        required: ["type", "geometry", "properties"],
        properties: {
          type: { type: "string", enum: ["Feature"] },
          geometry: {
            type: "object",
            required: ["type", "coordinates"],
            properties: {
              type: { type: "string", enum: ["LineString"] },
              coordinates: { type: "array", items: { type: "array", items: { type: "number" } } },
            },
          },
          properties: {
            type: "object",
            required: [...Object.keys(tramoDeLaCapa), "longitudM"],
            properties: { ...tramoDeLaCapa, longitudM: { type: "number" } },
          },
        },
      },
    },
    sinGeometria: {
      type: "array",
      description: "Los tramos del alcance sin geometría a la fecha y por qué: sin eje, sin calibrar o fuera del eje",
      items: {
        type: "object",
        required: [...Object.keys(tramoDeLaCapa), "motivo"],
        properties: {
          ...tramoDeLaCapa,
          motivo: { type: "string", enum: ["sin-eje", "sin-calibrar", "km-fuera-del-eje"] },
        },
      },
    },
  },
} as const;
