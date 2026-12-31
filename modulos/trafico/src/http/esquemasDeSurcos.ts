// Esquemas JSON de las rutas de los surcos (REQ-TRA-005; T2-09): validan la entrada y alimentan el OpenAPI. Las reglas de
// negocio las aplica el dominio.
import { LINEAS_DE_LA_CONCESION } from "../dominio/catalogos.ts";
import { PATRON_DE_CODIGO, PATRON_DE_TREN } from "../dominio/circulaciones.ts";
import {
  DIAS_DE_LA_SEMANA,
  MAXIMO_DE_PUNTOS,
  MAXIMO_DE_RAMALES,
  MOTIVOS_DEL_DESCARTE,
  PATRON_DE_HORA_DEL_RECORRIDO,
  TIPOS_DE_TREN,
} from "../dominio/surcos.ts";
import { LARGO_MAXIMO_DEL_MOTIVO, LARGO_MAXIMO_DEL_RESPALDO } from "../dominio/tomaDePosesion.ts";
import { AYUDA_SIN_PERSONAS, erroresDeEscritura, erroresDeLectura, problema } from "./esquemas.ts";

const { 404: _, ...sinRecurso } = erroresDeLectura;
export const erroresAlListarSurcos = {
  400: problema("Filtro mal formado"),
  ...sinRecurso,
} as const;
export const erroresAlLeerElDiagrama = {
  ...erroresAlListarSurcos,
  422: problema("`dia-invalido`: esa fecha no existe"),
} as const;

const VELOCIDAD =
  "`surco-invalido`: datos del recorrido, del horario o de la vigencia. `surco-mas-rapido-que-la-via`: no respeta la " +
  "velocidad de la vía, con el tramo que lo impide y, si es por un cambio posterior ya cargado, desde qué día. `km-sin-velocidad`: hay km sin dato y no se aceptaron. Todas las faltas en " +
  "`errores`";
const REEMPLAZADO =
  "`surco-reemplazado`: el tren ya se dio de alta con otro tipo. `tren-no-disponible`: lo que lo impide está en ramales que quien " +
  "pide no ve, y dice solo a quién consultar (contrato 7.2.10.2)";
const RELOJ = "`reloj-desfasado`: la hora del sistema no es la de la base. No se guardó nada";
const SIN_RED = problema(`\`red-sin-conexion\`: no se pudo comparar con la velocidad de la vía; o ${RELOJ}`);

export const erroresAlCrearSurco = {
  ...erroresDeEscritura,
  403: problema("El usuario no es de la concesionaria (separación de funciones)"),
  404: problema("La línea o un ramal del recorrido están fuera del alcance del usuario"),
  409: problema(
    "`tren-con-surco`: ese tren ya tiene su surco, y dice qué hacer: cargar otra versión o, si el tipo está mal, sacarlo antes " +
      "de circulación o descartar la versión que todavía se puede aprobar. `tren-no-disponible`: lo que lo impide está en ramales " +
      "que quien pide no ve, y dice solo a quién consultar (contrato 7.2.10.2)",
  ),
  422: problema(
    `${VELOCIDAD}. \`surco-invalido\` también si el tren deja de ser de pasajeros y falta \`motivoDeLaCorreccion\``,
  ),
  503: SIN_RED,
} as const;
export const erroresAlVersionarSurco = {
  ...erroresAlCrearSurco,
  422: problema(VELOCIDAD),
  404: problema("No existe, o es de otro operador, empresa, línea o ramal"),
  409: problema(
    `Otra persona lo cambió: \`version\` no es la última que se puede ver. ${REEMPLAZADO}. ` +
      "`tren-con-surco`: ese día todavía circula con el surco anterior",
  ),
} as const;
export const erroresAlAprobarSurco = {
  ...erroresAlVersionarSurco,
  409: problema(
    `${REEMPLAZADO}. ` +
      "`version-descartada`; `version-reemplazada`: esa versión ya tiene una posterior; o `ya-aprobada`, `vigencia-ya-empezada` o `no-lleva-aprobacion`: el acto es de un horario " +
      "de pasajeros, uno por versión, y va antes de su vigencia",
  ),
  422: problema(`\`aprobacion-invalida\`: datos del acto. ${VELOCIDAD}`),
} as const;

export const erroresAlDescartarSurco = {
  ...erroresAlVersionarSurco,
  409: problema(
    `${REEMPLAZADO}. ` +
      "`version-reemplazada`, `version-descartada` o `ya-aprobada`: se descarta la última versión, una vez y sin su acto; " +
      "`no-lleva-aprobacion`: no es de pasajeros",
  ),
  422: problema(
    "`surco-invalido`: `version` no es un número, o el motivo es `sin-acto-a-tiempo` y la vigencia todavía no empezó",
  ),
  503: problema(RELOJ),
} as const;

const linea = { type: "string", enum: LINEAS_DE_LA_CONCESION } as const;
const codigo = { type: "string", pattern: PATRON_DE_CODIGO } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;
const instante = { type: "string", format: "date-time" } as const;
const hora = { type: "string", pattern: PATRON_DE_HORA_DEL_RECORRIDO } as const;
const tipo = { type: "string", enum: TIPOS_DE_TREN } as const;

const paginado = {
  linea,
  despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;

export const filtroDeSurcos = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...paginado,
    sinAprobar: {
      type: "boolean",
      enum: [true],
      description: "Solo los de pasajeros cuya última versión espera su acto de aprobación. Las descartadas no cuentan",
    },
    vencidas: {
      type: "boolean",
      enum: [true],
      description:
        "Solo los de pasajeros cuya última versión ya no se puede aprobar, porque empezó su vigencia sin el acto. Piden otra " +
        "versión o el descarte",
    },
  },
} as const;
export const filtroDelDiagrama = {
  type: "object",
  additionalProperties: false,
  properties: { ...paginado, fecha: { ...fecha, description: "Día argentino en que salen los trenes; sin él, hoy" } },
} as const;

const horario = {
  vigenteDesde: { ...fecha, description: "Día argentino, posterior a hoy, desde el que rige" },
  dias: {
    type: "array",
    maxItems: DIAS_DE_LA_SEMANA,
    items: { type: "integer", minimum: 1, maximum: 7 },
    description: "Qué días sale el tren: 1 lunes a 7 domingo. No distingue feriados",
  },
  recorrido: {
    type: "array",
    maxItems: MAXIMO_DE_PUNTOS,
    description:
      "Del origen al destino. En cada ramal van al menos dos puntos: donde entra y donde sale o termina. Hasta " +
      `${MAXIMO_DE_RAMALES} ramales`,
    items: {
      type: "object",
      required: ["ramal", "km", "hora"],
      additionalProperties: false,
      properties: {
        ramal: codigo,
        km: { type: "number", minimum: 0, maximum: 99_999, description: "La progresiva, hasta el metro" },
        hora: {
          ...hora,
          description:
            "Cuándo llega o pasa, y en el origen cuándo sale: `HH:MM`, hora argentina, con `+1` si es del día siguiente al " +
            "de la salida",
        },
        salida: {
          type: ["string", "null"],
          pattern: PATRON_DE_HORA_DEL_RECORRIDO,
          description: "Cuándo sale, si se detiene",
        },
      },
    },
  },
  aceptaKmSinVelocidad: {
    type: "boolean",
    description: "Acepta que haya km sin velocidad cargada en la red: quedan a la vista en `kmSinVelocidad`",
  },
} as const;

export const nuevoSurco = {
  type: "object",
  required: ["linea", "tren", "tipo", "operadorEmpresaId", "vigenteDesde", "dias", "recorrido"],
  additionalProperties: false,
  properties: {
    linea,
    tren: { type: "string", pattern: PATRON_DE_TREN, description: "El número del tren" },
    tipo: { ...tipo, description: "No cambia con las versiones: para corregirlo, el tren se da de alta de nuevo" },
    operadorEmpresaId: { ...codigo, description: "La empresa que corre el tren" },
    motivoDeLaCorreccion: {
      type: "string",
      maxLength: LARGO_MAXIMO_DEL_MOTIVO,
      description:
        "Por qué se corrige el tipo de un tren que ya tiene su surco. Obligatorio si el anterior es de pasajeros: con otro tipo " +
        "circula sin el acto que lo aprueba. Sin surco anterior, 422. Dato reservado (Ley 25.326): lo lee solo la concesionaria, y " +
        "la auditoría lleva su id",
    },
    ...horario,
  },
} as const;

const version = {
  type: "integer",
  minimum: 1,
  description: "La última que se vio, descartada o no: si hay otra que quien la manda puede ver, 409",
} as const;

export const nuevaVersionDeSurco = {
  type: "object",
  required: ["version", "vigenteDesde"],
  additionalProperties: false,
  properties: {
    version,
    circula: {
      type: "boolean",
      default: true,
      description: "`false`: el tren deja de circular desde `vigenteDesde`, y no lleva días ni recorrido",
    },
    ...horario,
  },
} as const;

const respaldo = (que: string) =>
  ({
    type: "string",
    maxLength: LARGO_MAXIMO_DEL_RESPALDO,
    description: `${que}. ${AYUDA_SIN_PERSONAS}`,
  }) as const;

export const nuevaAprobacion = {
  type: "object",
  required: ["version", "acto", "fechaDelActo", "acuerdoConElPrestador"],
  additionalProperties: false,
  properties: {
    version,
    acto: respaldo("El acto de la autoridad concedente que aprueba el horario: su tipo y su número"),
    fechaDelActo: { ...fecha, description: "Hasta hoy" },
    acuerdoConElPrestador: respaldo("El documento del acuerdo con el prestador del servicio: su tipo y su número"),
  },
} as const;

export const nuevoDescarte = {
  type: "object",
  required: ["version", "motivo"],
  additionalProperties: false,
  properties: {
    version,
    motivo: {
      type: "string",
      enum: MOTIVOS_DEL_DESCARTE,
      description: "`sin-acto-a-tiempo` vale recién cuando empezó la vigencia: antes, 422",
    },
  },
} as const;

// Respuestas.

const km = { type: "number" } as const;
const lugar = {
  type: ["object", "null"],
  required: ["ramal", "km"],
  additionalProperties: false,
  properties: { ramal: { type: "string" }, km },
} as const;
const textoReservado = {
  type: ["string", "null"],
  description: "`null` si no se le muestra a quien pregunta (contrato 7.2.10.2)",
} as const;

const versionDeSurco = {
  type: "object",
  required: [
    "id",
    "version",
    "vigenteDesde",
    "circula",
    "dias",
    "origen",
    "destino",
    "recorrido",
    "kmSinVelocidad",
    "faltaAprobacion",
    "aprobacion",
    "descarte",
    "rige",
    "registradaPor",
    "registradaEn",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    version: { type: "integer" },
    vigenteDesde: { type: "string", format: "date" },
    circula: { type: "boolean" },
    dias: { type: "array", items: { type: "integer" } },
    origen: lugar,
    destino: lugar,
    recorrido: {
      type: "array",
      items: {
        type: "object",
        required: ["ramal", "km", "hora", "salida"],
        additionalProperties: false,
        properties: { ramal: { type: "string" }, km, hora: { type: "string" }, salida: { type: "string" } },
      },
    },
    kmSinVelocidad: {
      type: "array",
      description:
        "Los km que se aceptaron sin poder controlar la velocidad: nadie la cargó (`sin-dato`) o no son de ningún tramo " +
        "(`sin-via`)",
      items: {
        type: "object",
        required: ["ramal", "kmDesde", "kmHasta", "porque"],
        additionalProperties: false,
        properties: {
          ramal: { type: "string" },
          kmDesde: km,
          kmHasta: km,
          porque: { type: "string", enum: ["sin-dato", "sin-via"] },
        },
      },
    },
    faltaAprobacion: { type: "boolean", description: "De pasajeros y sin su acto: no rige" },
    aprobacion: {
      type: ["object", "null"],
      required: ["acto", "fechaDelActo", "acuerdoConElPrestador", "registradaPor", "registradaEn"],
      additionalProperties: false,
      properties: {
        acto: textoReservado,
        fechaDelActo: { type: "string", format: "date" },
        acuerdoConElPrestador: textoReservado,
        registradaPor: { type: "string" },
        registradaEn: instante,
      },
    },
    descarte: {
      type: ["object", "null"],
      description: "De pasajeros: no se va a aprobar, y no rige nunca",
      required: ["motivo", "registradoPor", "registradoEn"],
      additionalProperties: false,
      properties: {
        motivo: { type: "string", enum: MOTIVOS_DEL_DESCARTE },
        registradoPor: { type: "string" },
        registradoEn: instante,
      },
    },
    rige: {
      type: ["object", "null"],
      description: "Los días en que rige, los dos incluidos; `hasta` nulo es sin fin. Nulo entero si no rige ninguno",
      required: ["desde", "hasta"],
      additionalProperties: false,
      properties: {
        desde: { type: "string", format: "date" },
        hasta: { type: ["string", "null"], format: "date" },
      },
    },
    registradaPor: { type: "string" },
    registradaEn: instante,
  },
} as const;

const enlace = (description: string) =>
  ({
    type: "object",
    description: `${description}. No está si no hay o si quien pregunta no lo puede ver`,
    required: ["id", "tipo"],
    additionalProperties: false,
    properties: { id: { type: "string" }, tipo },
  }) as const;
const enlaces = {
  reemplazaA: enlace("El surco anterior del mismo tren, con otro tipo, al que este corrige"),
  reemplazadoPor: enlace("El surco del mismo tren, con otro tipo, que quedó en lugar de este"),
} as const;

const campos = {
  id: { type: "string" },
  empresaId: { type: "string" },
  operadorEmpresaId: { type: "string" },
  linea: { type: "string" },
  tren: { type: "string" },
  tipo,
  creadoPor: { type: "string" },
  creadoEn: instante,
} as const;

export const surco = {
  type: "object",
  required: [...Object.keys(campos), "versiones"],
  additionalProperties: false,
  properties: {
    ...campos,
    ...enlaces,
    versiones: { type: "array", description: "La última primero", items: versionDeSurco },
    historial: {
      type: "array",
      description:
        "Los surcos que tuvo el tren, el último primero, con su tipo, los días en que rigió cada versión y su acto. Solo si se le " +
        "corrigió el tipo, y solo los que quien pregunta puede ver",
      items: {
        type: "object",
        required: ["id", "tipo", "creadoEn", "versiones"],
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          tipo,
          creadoEn: instante,
          motivoDeLaCorreccion: {
            type: "object",
            description: "Por qué se corrigió el tipo del anterior. No está si no se escribió",
            required: ["id", "texto"],
            additionalProperties: false,
            properties: {
              id: { type: "string" },
              texto: {
                type: ["string", "null"],
                description: "Lo lee solo la concesionaria; `null` si no se le muestra a quien pregunta (Ley 25.326)",
              },
            },
          },
          versiones: {
            type: "array",
            items: {
              type: "object",
              required: ["version", "vigenteDesde", "circula", "rige", "aprobacion"],
              additionalProperties: false,
              properties: {
                version: versionDeSurco.properties.version,
                vigenteDesde: versionDeSurco.properties.vigenteDesde,
                circula: versionDeSurco.properties.circula,
                rige: versionDeSurco.properties.rige,
                aprobacion: versionDeSurco.properties.aprobacion,
              },
            },
          },
        },
      },
    },
  },
} as const;

const surcos = {
  type: "array",
  items: {
    type: "object",
    required: [...Object.keys(campos), "version"],
    additionalProperties: false,
    properties: { ...campos, ...enlaces, version: versionDeSurco },
  },
} as const;
const siguiente = { type: ["string", "null"], description: "Para `despuesDe`; nulo en la última página" } as const;

export const paginaDeSurcos = {
  type: "object",
  required: ["surcos", "siguiente"],
  additionalProperties: false,
  properties: { surcos, siguiente },
} as const;
export const diagrama = {
  type: "object",
  required: ["fecha", "surcos", "siguiente"],
  additionalProperties: false,
  properties: { fecha: { type: "string", format: "date" }, surcos, siguiente },
} as const;
