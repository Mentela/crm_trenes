// El esquema JSON del cuerpo del alta de un suceso (`POST /sucesos`) que valida la API de sucesos de prueba del e2e, y el
// validador que lo aplica como la API real (REQ-SUC-001; SO-PE-001 V.1.1.1). Es una réplica de `nuevoSuceso` de
// `modulos/sucesos/src/http/esquemasDeSucesos.ts`: el módulo no publica ese esquema por un export (solo `contratos`,
// `http`, `web`, `worker` y `migraciones`), y `apps/web` no puede importar sus archivos internos. Para que la réplica no
// se aparte, `src/onceDatosDePrueba.test.ts` toma el esquema que registra la ruta real (`@crm/sucesos/http`, con un
// hook `onRoute`) y lo compara propiedad por propiedad con este (T1-185, revisión de la PR #185).
//
// La validación no se imita a mano: la hace Fastify con sus opciones de Ajv por omisión, las mismas de `apps/api`
// (`coerceTypes: "array"`, `removeAdditional: true`, `useDefaults: true`, `allErrors: false`), así que `required`,
// `pattern`, `maxLength`, la coerción de tipos (`km: "12.5"`) y el descarte de propiedades no declaradas son los de la
// real, y el error de validación sale normalizado como lo hace `normalizar` de `apps/api/src/app.ts`: `campo` es el
// `instancePath` o, si falta una propiedad obligatoria, su nombre (`params.missingProperty`), y el 400 lleva el título
// `TITULO_DEL_400` («Solicitud inválida», `TITULOS_4XX[400]` de la real).
//
// Lo mismo para el cuerpo de la lectura de los datos reservados (`POST /sucesos/:id/datos-reservados/lecturas`;
// REQ-SUC-024; Ley 25.326): `ESQUEMA_DE_LA_LECTURA` es la réplica de `pedidoDeLectura`
// (`modulos/sucesos/src/http/esquemasDeDatosReservados.ts`) y `validarLectura` la aplica con las mismas opciones, así
// un `motivo` numérico se convierte en texto, uno de más de 2000 caracteres da 400 y una propiedad extra se descarta,
// como en la real (T1-245). El mismo test lo compara con el esquema que registra la ruta real.
//
// Y para la verificación del alta propia que no se pudo confirmar (`POST /sucesos/altas-propias/verificacion`, T1-327):
// `ESQUEMA_DE_LA_VERIFICACION` es la réplica de `altaPorVerificar`, armada como en el módulo con las propiedades del
// alta (los mismos topes), y `validarVerificacion` la aplica (T1-366).
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { ErrorDeCampo } from "./once-datos-de-prueba.ts";

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = { type: "string", maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const textoONulo = (maxLength: number) => ({ type: ["string", "null"], maxLength }) as const;
const booleanoONulo = { type: ["boolean", "null"] } as const;

/** Los ids de los once datos (`DATOS_MINIMOS` del dominio del módulo), que admite `noAplica[].dato`. */
const DATOS = [
  "fecha_hora",
  "tren",
  "conductor",
  "origen_destino",
  "lugar",
  "via_principal",
  "magnitud",
  "danos_via",
  "clima",
  "acceso_vehicular",
  "otros_datos",
];
/** `CATEGORIAS`, `GRAVEDADES` y `NO_CONFORMIDADES` de `dominio/catalogos.ts` del módulo. */
const CATEGORIAS = [
  "colision",
  "semicolision",
  "descarrilamiento",
  "suicida",
  "incendio_derrame",
  "danos_humanos",
  "otros",
  "incidencia",
];
const GRAVEDADES = ["accidente_grave", "accidente_leve", "incidente_grave", "incidente"];
const NO_CONFORMIDADES = ["no_conformidad", "deficiencia_seguridad"];

const victimas = {
  type: "object",
  required: ["fatales", "heridosGraves", "heridosLeves"],
  additionalProperties: false,
  description: "Cantidades, nunca identidades (SO-001 III.1.3)",
  properties: {
    fatales: { type: "integer", minimum: 0, maximum: 2_147_483_647 },
    heridosGraves: { type: "integer", minimum: 0, maximum: 2_147_483_647 },
    heridosLeves: { type: "integer", minimum: 0, maximum: 2_147_483_647 },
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

// `null` vale lo mismo que ausente (T1-173): el dato queda faltante de los once (contrato 24.3.1; REQ-SUC-001).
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

/** Réplica de `nuevoSuceso` (`modulos/sucesos/src/http/esquemasDeSucesos.ts`), en el mismo orden de propiedades. */
export const ESQUEMA_DEL_ALTA = {
  type: "object",
  // La hora, el ramal y el km los exige el caso de uso, con un 422 que dice todo lo que falta (REQ-SUC-001).
  required: ["linea", "clase", "gravedad", "interrumpe"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: { type: ["string", "null"], pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 },
    km: { type: ["number", "null"], maximum: 999_999.999 },
    horaSuceso: { ...instante, type: ["string", "null"] },
    horaConocimiento: { ...instante, type: ["string", "null"], description: "Cuándo lo supo el centro de control" },
    clase: { type: "string", enum: ["accidente", "incidente"] },
    categoria: { type: ["string", "null"], enum: [...CATEGORIAS, null] },
    subtipo: textoONulo(60),
    gravedad: { type: "string", enum: GRAVEDADES },
    victimas,
    conTerceros: { type: "boolean" },
    noConformidad: { type: ["string", "null"], enum: [...NO_CONFORMIDADES, null] },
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
      maximum: 99_999_999.9,
      description: "Metros de vía dañada (dato 8)",
    },
    clima: textoONulo(200),
    accesoVehicular: booleanoONulo,
    otrosDatos: textoONulo(4000),
    noAplica,
  },
} as const;

/**
 * Réplica de `altaPorVerificar` (`modulos/sucesos/src/http/esquemasDeSucesos.ts`): el alta que se envió, con el lugar y
 * las horas obligatorios, y los milisegundos desde su primer envío.
 */
export const ESQUEMA_DE_LA_VERIFICACION = {
  type: "object",
  additionalProperties: false,
  required: ["alta", "transcurridoMs"],
  properties: {
    alta: {
      ...ESQUEMA_DEL_ALTA,
      required: [...ESQUEMA_DEL_ALTA.required, "ramal", "km", "horaSuceso", "horaConocimiento"],
      properties: {
        ...ESQUEMA_DEL_ALTA.properties,
        ramal: codigo,
        km: { type: "number", minimum: 0, maximum: 999_999.999 },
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

/**
 * `MOTIVO_MAXIMO` del dominio del módulo: el caso de uso lo aplica (422) y el esquema solo lo nombra en la descripción;
 * el esquema corta en 2000 (400).
 */
const MOTIVO_MAXIMO = 500;

/** Réplica de `pedidoDeLectura` (`modulos/sucesos/src/http/esquemasDeDatosReservados.ts`), con su misma descripción. */
export const ESQUEMA_DE_LA_LECTURA = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: {
    motivo: {
      type: "string",
      maxLength: 2000,
      description: `Para qué se leen (Ley 25.326). Obligatorio, hasta ${MOTIVO_MAXIMO} caracteres sin los espacios de los bordes; queda en la auditoría`,
    },
  },
} as const;

/** El título del 400 de validación en la API real (`TITULOS_4XX[400]` de `apps/api/src/app.ts`). */
export const TITULO_DEL_400 = "Solicitud inválida";

/** El cuerpo como lo recibe el caso de uso (coercionado y sin lo no declarado), o el error de validación (400). */
export type AltaValidada = { cuerpo: unknown } | { errores: ErrorDeCampo[] };

/** Lo mismo para la lectura de los datos reservados. */
export type LecturaValidada = { cuerpo: { motivo: string } } | { errores: ErrorDeCampo[] };

/** Lo mismo para la verificación del alta propia. */
export type VerificacionValidada = { cuerpo: { alta: unknown; transcurridoMs: number } } | { errores: ErrorDeCampo[] };

/** Un Fastify con sus opciones por omisión y una sola ruta que valida con el esquema y devuelve el cuerpo validado. */
async function crearValidador(esquema: object): Promise<FastifyInstance> {
  const app = Fastify();
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (!error.validation) return reply.status(500).send({ error: error.message });
    // Como `normalizar` de `apps/api/src/app.ts`: cada error de Ajv con su ruta (o la propiedad que falta) y su mensaje.
    const errores = error.validation.map((v) => ({
      campo: v.instancePath || String(v.params?.missingProperty ?? ""),
      mensaje: v.message ?? "valor inválido",
    }));
    return reply.status(400).send({ errores });
  });
  app.post("/", { schema: { body: esquema } }, async (request) => ({ cuerpo: request.body }));
  await app.ready();
  return app;
}

const validadores = new Map<object, Promise<FastifyInstance>>();

/** Valida el cuerpo con el esquema dado y las opciones de Ajv de Fastify; `nombre` solo aparece en un error interno. */
async function validar(esquema: object, nombre: string, cuerpo: unknown): Promise<AltaValidada> {
  let validador = validadores.get(esquema);
  if (!validador) {
    validador = crearValidador(esquema);
    validadores.set(esquema, validador);
  }
  const r = await (await validador).inject({
    method: "POST",
    url: "/",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify(cuerpo ?? null),
  });
  const respuesta = r.json() as { cuerpo?: unknown; errores?: ErrorDeCampo[]; error?: string };
  if (r.statusCode === 200) return { cuerpo: respuesta.cuerpo };
  if (r.statusCode === 400 && respuesta.errores) return { errores: respuesta.errores };
  throw new Error(`El validador ${nombre} respondió ${r.statusCode}: ${respuesta.error ?? r.body}`);
}

/** Valida el cuerpo del alta con el esquema de la API real y las opciones de Ajv de Fastify. */
export function validarAlta(cuerpo: unknown): Promise<AltaValidada> {
  return validar(ESQUEMA_DEL_ALTA, "del alta", cuerpo);
}

/** Valida el pedido de lectura de los datos reservados como la ruta real (`pedidoDeLectura`). */
export function validarLectura(cuerpo: unknown): Promise<LecturaValidada> {
  return validar(ESQUEMA_DE_LA_LECTURA, "de la lectura", cuerpo) as Promise<LecturaValidada>;
}

/** Valida el pedido de verificación del alta propia como la ruta real (`altaPorVerificar`). */
export function validarVerificacion(cuerpo: unknown): Promise<VerificacionValidada> {
  return validar(ESQUEMA_DE_LA_VERIFICACION, "de la verificación", cuerpo) as Promise<VerificacionValidada>;
}
