// Esquemas JSON de las rutas del suceso (T1-22): validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica
// `apps/api`. Las respuestas declaran todas sus propiedades: lo que no está acá no sale (el conductor y el jefe de tren
// entran, pero nunca salen: son datos reservados, Ley 25.326).
import { DATOS_MINIMOS } from "../dominio/avisoInicial.ts";
import { CATEGORIAS, GRAVEDADES, NO_CONFORMIDADES } from "../dominio/catalogos.ts";
import { INVESTIGACIONES } from "../dominio/situacionDeInvestigacion.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeSucesos = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeSucesos = {
  400: problema("Entrada mal formada (por ejemplo, con `empresaId`: la empresa sale del usuario)"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("No existe, o la línea o el ramal están fuera del alcance del usuario"),
  409: problema(
    "Otra persona lo cambió (versión vieja) o ya fue informado. En la edición, también `arrollamiento-registrado` " +
      "(con el arrollamiento registrado no se reclasifica a otra cosa) y `suceso-con-bienes-afectados` (con bienes " +
      "afectados cargados no cambian la línea ni la fecha civil)",
  ),
  422: problema("Faltan la hora, el ramal o el km, la clasificación no es válida o faltan datos de los once"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = { type: "string", maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const textoONulo = (maxLength: number) => ({ type: ["string", "null"], maxLength }) as const;
const booleanoONulo = { type: ["boolean", "null"] } as const;
const DATOS = DATOS_MINIMOS.map((d) => d.id);
/**
 * Los estados que asigna alguna ruta. `en_investigacion` sigue en `contratos.ts` y en la restricción de la base, pero no
 * se ofrece: la investigación es un dato aparte (T1-384; contrato 7.6.4.1).
 */
const ESTADOS = ["registrado", "informado", "normalizado", "cerrado"] as const;

/** La investigación del suceso, en las respuestas y en los filtros del listado y del tablero (T1-384). */
export const investigacion = {
  type: "string",
  enum: INVESTIGACIONES,
  description:
    "Aparte del `estado`, y no lo cambia. `en_curso` desde que se abre el informe de investigación interna (contrato " +
    "7.6.4.1). `concluida`: sin operador, con el informe interno firmado (7.6.4.3); con operador, con el informe " +
    "conjunto firmado por las dos partes y presentado a la Autoridad de Control (técnico 8.3.6). Sin expediente " +
    "todavía no consta si hubo un operador: no concluye",
} as const;
export const filtroDeInvestigacion = {
  type: "string",
  enum: INVESTIGACIONES,
  description: "Solo los sucesos con esa investigación",
} as const;

/**
 * Topes de las columnas de `sucesos.sucesos` (0002-suceso.sql): un valor que no entra tiene que ser un 400 del esquema y
 * no un 500 de PostgreSQL («numeric field overflow», «integer out of range») al guardarlo o al compararlo.
 */
const KM_MAXIMO = 999_999.999; // numeric(9, 3)
const CANTIDAD_MAXIMA = 2_147_483_647; // integer
const DANOS_VIA_M_MAXIMO = 99_999_999.9; // numeric(9, 1)

const victimas = {
  type: "object",
  required: ["fatales", "heridosGraves", "heridosLeves"],
  additionalProperties: false,
  description: "Cantidades, nunca identidades (SO-001 III.1.3)",
  properties: {
    fatales: { type: "integer", minimum: 0, maximum: CANTIDAD_MAXIMA },
    heridosGraves: { type: "integer", minimum: 0, maximum: CANTIDAD_MAXIMA },
    heridosLeves: { type: "integer", minimum: 0, maximum: CANTIDAD_MAXIMA },
  },
} as const;

const marcas = {
  type: "object",
  required: ["incendio", "derrame", "danoAmbiental"],
  additionalProperties: false,
  properties: {
    incendio: { type: "boolean" },
    derrame: { type: "boolean" },
    danoAmbiental: { type: "boolean" },
  },
} as const;

const magnitud = {
  type: ["object", "null"],
  required: ["vagones", "detalle"],
  additionalProperties: false,
  description: "Dato 7: vagones afectados y su posición, o un detalle",
  properties: {
    vagones: {
      type: "array",
      maxItems: 200,
      items: {
        type: "object",
        required: ["numero", "posicion", "estado"],
        additionalProperties: false,
        properties: {
          numero: { type: "string", maxLength: 40 },
          posicion: { type: ["integer", "null"], minimum: 1 },
          estado: { type: "string", maxLength: 200 },
        },
      },
    },
    detalle: { type: "string", maxLength: 4000 },
  },
} as const;

// `null` vale lo mismo que ausente (T1-173): la pantalla del aviso nuevo lo manda con el campo vacío, y el dato queda
// faltante de los once hasta completarlo o marcarlo «no aplica» con fundamento (contrato 24.3.1; REQ-SUC-001).
// `""`, `0` y `false` también valen `null` (T1-178): el ajv de `apps/api` coerciona tipos (`coerceTypes: "array"`) y,
// como el tipo admite `null`, los convierte antes de que llegue el caso de uso. Con `"array"` también desenvuelve un
// arreglo de un elemento, así que `[""]`, `[0]` y `[false]` valen `null` igual (`[null]` y `[]` siguen dando 400). Se acepta a propósito y queda escrito
// en la descripción de las rutas del alta y la edición (`PERSONAS_VACIAS`, sale en el OpenAPI): rechazarlos con 400 cambiaría
// lo que fija la API de prueba del e2e de `apps/web` (réplica de este esquema). No se guarda persona (Ley 25.326) y
// el dato queda faltante, como con `null`. La `description` de abajo no se toca: la réplica la compara textual.
export const PERSONAS_VACIAS =
  '`""`, `0` y `false` en `conductor` o `jefeTren` valen `null`, y también `[""]`, `[0]` y `[false]` (los convierte ' +
  "la validación): no se guarda persona " +
  "(Ley 25.326); en el alta el dato queda faltante y en la edición no borra la persona cargada.";

/** Qué hace la edición con cada dato de la persona (T1-485; Ley 25.326, art. 4; contrato 24.3.3). */
export const DATOS_DE_LA_PERSONA_EN_LA_EDICION =
  "Dentro de `conductor` o `jefeTren`, el `nombre` o el `legajo` que no viene se conserva, y `null` o un texto vacío lo " +
  "borra; si no queda ninguno de los dos, 422. Mandar un dato igual al guardado cuenta como una corrección: sube la " +
  "versión y queda auditado, así la respuesta no dice si era ese. Lo que se corrige o se borra queda guardado y no se puede cambiar: sale " +
  "solo en el expediente y en la exportación completa, si llevan los datos reservados. Con el arrollamiento registrado, " +
  "un pedido que trae el `legajo` del conductor es 409, aunque sea el mismo: se corrige solo el `nombre`.";

const persona = {
  type: ["object", "null"],
  additionalProperties: false,
  description:
    "Dato reservado (Ley 25.326): se guarda aparte y no sale en la respuesta ni en los eventos. `null` equivale a " +
    "no mandarlo: no se guarda nada y, en el alta, el dato queda faltante",
  properties: { nombre: textoONulo(200), legajo: textoONulo(40) },
} as const;

const noAplica = {
  type: "array",
  maxItems: 11,
  description: "Datos de los once que no aplican, cada uno con su fundamento (REQ-SUC-001)",
  items: {
    type: "object",
    required: ["dato", "fundamento"],
    additionalProperties: false,
    properties: { dato: { type: "string", enum: DATOS }, fundamento: { type: "string", maxLength: 2000 } },
  },
} as const;

const datosDeSuceso = {
  linea: codigo,
  ramal: { type: ["string", "null"], pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 },
  km: { type: ["number", "null"], maximum: KM_MAXIMO },
  horaSuceso: { ...instante, type: ["string", "null"] },
  horaConocimiento: { ...instante, type: ["string", "null"], description: "Cuándo lo supo el centro de control" },
  clase: { type: "string", enum: ["accidente", "incidente"] },
  categoria: { type: ["string", "null"], enum: [...CATEGORIAS.map((c) => c.id), null] },
  subtipo: textoONulo(60),
  gravedad: { type: "string", enum: GRAVEDADES.map((g) => g.id) },
  victimas,
  conTerceros: { type: "boolean" },
  noConformidad: { type: ["string", "null"], enum: [...Object.keys(NO_CONFORMIDADES), null] },
  interrumpe: { type: "boolean", description: "Interrumpe la circulación" },
  afectaViaPrincipal: booleanoONulo,
  marcas,
  tren: textoONulo(60),
  locomotora: textoONulo(60),
  conductor: persona,
  jefeTren: persona,
  origen: textoONulo(200),
  destino: textoONulo(200),
  magnitud,
  danosViaM: {
    type: ["number", "null"],
    minimum: 0,
    maximum: DANOS_VIA_M_MAXIMO,
    description: "Metros de vía dañada (dato 8)",
  },
  clima: textoONulo(200),
  accesoVehicular: booleanoONulo,
  otrosDatos: textoONulo(4000),
  noAplica,
} as const;

export const nuevoSuceso = {
  type: "object",
  // La hora, el ramal y el km los exige el caso de uso, con un 422 que dice todo lo que falta (REQ-SUC-001).
  required: ["linea", "clase", "gravedad", "interrumpe"],
  additionalProperties: false,
  properties: datosDeSuceso,
} as const;

const version = { type: "integer", minimum: 1, description: "Versión que se editó (409 si cambió)" } as const;

export const cambiosDeSuceso = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { ...datosDeSuceso, version },
} as const;

export const pedidoDeInforme = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  properties: { version },
} as const;

const tiposDeRespuesta = {
  textoONulo: { type: ["string", "null"] },
} as const;

export const suceso = {
  type: "object",
  properties: {
    id: { type: "string" },
    numero: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    fueraDeLaConcesion: { type: "boolean", description: "La ubicación cae fuera de la concesión (REQ-RED-001)" },
    tramoId: tiposDeRespuesta.textoONulo,
    estado: { type: "string", enum: ESTADOS },
    investigacion,
    clase: { type: "string" },
    categoria: { type: "string" },
    subtipo: tiposDeRespuesta.textoONulo,
    gravedad: { type: "string" },
    registro: { type: "string", enum: ["accidentes", "incidencias", "sgso"] },
    noConformidad: tiposDeRespuesta.textoONulo,
    horaSuceso: { type: "string" },
    horaConocimiento: { type: "string" },
    conTerceros: { type: "boolean" },
    victimas: {
      type: "object",
      properties: {
        fatales: { type: "integer" },
        heridosGraves: { type: "integer" },
        heridosLeves: { type: "integer" },
      },
    },
    interrumpe: { type: "boolean" },
    afectaViaPrincipal: booleanoONulo,
    marcas: {
      type: "object",
      properties: { incendio: { type: "boolean" }, derrame: { type: "boolean" }, danoAmbiental: { type: "boolean" } },
    },
    tren: tiposDeRespuesta.textoONulo,
    locomotora: tiposDeRespuesta.textoONulo,
    origen: tiposDeRespuesta.textoONulo,
    destino: tiposDeRespuesta.textoONulo,
    magnitud: {
      type: ["object", "null"],
      properties: {
        vagones: {
          type: "array",
          items: {
            type: "object",
            properties: {
              numero: { type: "string" },
              posicion: { type: ["integer", "null"] },
              estado: { type: "string" },
            },
          },
        },
        detalle: { type: "string" },
      },
    },
    danosViaM: { type: ["number", "null"] },
    clima: tiposDeRespuesta.textoONulo,
    accesoVehicular: booleanoONulo,
    otrosDatos: tiposDeRespuesta.textoONulo,
    noAplica: {
      type: "array",
      items: { type: "object", properties: { dato: { type: "string" }, fundamento: { type: "string" } } },
    },
    datosFaltantes: { type: "array", items: { type: "string" }, description: "Ids de los once que faltan" },
    motivosDeHechoRelevante: { type: "array", items: { type: "string" } },
    inicioTrabajos: { ...tiposDeRespuesta.textoONulo, description: "Inicio de los trabajos de restitución (8.3.1)" },
    normalizadoEn: { ...tiposDeRespuesta.textoONulo, description: "Hora real de la normalización (7.6.4.1)" },
    conservarHasta: { type: "string" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
    actualizadoEn: { type: "string" },
  },
} as const;

export const sucesoConRelojes = {
  type: "object",
  properties: {
    ...suceso.properties,
    relojes: {
      type: "array",
      description: "Relojes del suceso (técnico 8.3; contrato 7.6.4 y 24.3.1)",
      items: {
        type: "object",
        properties: {
          clave: { type: "string" },
          tipo: { type: "string" },
          inicio: { type: "string" },
          vence: { type: "string" },
          cumplidoEn: {
            ...tiposDeRespuesta.textoONulo,
            description:
              "Cumplimiento comprobado. Con `aValidarEn`, es la hora del registro del envío, no la de la comunicación",
          },
          descartadoEn: tiposDeRespuesta.textoONulo,
          aValidarEn: {
            type: "string",
            description:
              "Hecho relevante (contrato 24.3.1): la hora declarada de un envío retroactivo con constancia, a validar por otro usuario. Con ella el reloj no está cumplido ni vencido; ausente en los demás",
          },
        },
      },
    },
  },
} as const;

export const filtroDeSucesos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    estado: { type: "string", enum: ESTADOS },
    investigacion: filtroDeInvestigacion,
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

/**
 * La verificación del alta que no se pudo confirmar (T1-327): el cuerpo del alta que se envió, con el lugar y las horas
 * obligatorios, y cuántos milisegundos pasaron desde su primer envío según el reloj monotónico de la pantalla.
 */
export const altaPorVerificar = {
  type: "object",
  additionalProperties: false,
  required: ["alta", "transcurridoMs"],
  properties: {
    alta: {
      ...nuevoSuceso,
      required: [...nuevoSuceso.required, "ramal", "km", "horaSuceso", "horaConocimiento"],
      properties: {
        ...datosDeSuceso,
        ramal: codigo,
        km: { type: "number", minimum: 0, maximum: KM_MAXIMO },
        // Con formato: la consulta compara instantes en la base y un texto que no lo es tiene que ser un 400, no un 500.
        horaSuceso: { ...instante, format: "date-time" },
        horaConocimiento: { ...instante, format: "date-time" },
      },
    },
    transcurridoMs: {
      type: "integer",
      minimum: 0,
      maximum: 24 * 60 * 60_000,
      description: "Milisegundos desde el primer envío de esta alta (`performance.now()` de la pantalla), hasta 24 h",
    },
  },
} as const;

export const erroresDeLaVerificacion = {
  ...erroresDeLecturaDeSucesos,
  403: problema("Ningún rol permite registrar sucesos"),
} as const;

export const altasPropias = {
  type: "object",
  properties: { sucesos: { type: "array", items: suceso, maxItems: 5 } },
} as const;

export const paginaDeSucesos = {
  type: "object",
  properties: { sucesos: { type: "array", items: suceso }, siguiente: { type: ["string", "null"] } },
} as const;
