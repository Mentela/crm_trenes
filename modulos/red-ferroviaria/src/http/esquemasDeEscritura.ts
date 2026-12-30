// Esquemas JSON de las rutas que escriben en la red (T1-379): la forma de la entrada (400) y lo que publica el OpenAPI.
// Las reglas del pliego las aplica el dominio (422). El `motivo` no va como obligatorio en el esquema a propósito: si
// falta responde 422 `motivo-obligatorio`, con lo que tiene que hacer quien corrige, y no un 400 genérico.
import AjvCompiler from "@fastify/ajv-compiler";
import { TIPOS_DE_LIMITE } from "../contratos.ts";
import { CLASES_DE_VIA, VIAS } from "../dominio/capas.ts";
import { CONDICIONES_CORREGIBLES } from "../dominio/condicionLegal.ts";
import { CAMPOS_CORREGIBLES_DE_OBRA } from "../dominio/datosDeObraDeArte.ts";
import { CASOS_DE_CORRECCION } from "../dominio/datosDePaso.ts";
import { CAPAS_DEL_INVENTARIO } from "../dominio/inventarioDeInicio.ts";
import { TABLEROS, TIPOS_DE_OBRA_DE_ARTE } from "../dominio/obrasDeArte.ts";
import { CARACTERES_DE_PASO, PROTECCIONES_DE_PASO, TIPOS_DE_PASO } from "../dominio/pasosANivel.ts";
import { TIPOS_DE_PUNTO } from "../dominio/puntos.ts";
import { FUNCIONES_DE_RESPONSABLE, TIPOS_DE_RESPONSABLE } from "../dominio/responsables.ts";
import { SITUACIONES_DE_TRAMO } from "../dominio/situacion.ts";
import { AYUDA_SIN_PERSONAS, AYUDA_SOLO_EL_NOMBRE } from "../dominio/textosEnLaAuditoria.ts";
import { avisoDeCarga, esquemaDeProblema, segmentoDeCapa } from "./esquemas.ts";

/**
 * Valida el cuerpo de las rutas que escriben sin convertir tipos. Por omisión Fastify convierte: un `km: null` se
 * guardaría como 0 y un `zonaUrbana: null` como «no», con motivo y auditoría, en el inventario de la concesión.
 */
export const validarSinConvertirTipos = AjvCompiler()({}, { customOptions: { coerceTypes: false } });

export const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeEscritura = {
  400: problema("Entrada mal formada: falta un campo o tiene otra forma"),
  401: problema("Sin token o token inválido"),
  403: problema("No es del concesionario, o su alcance no cubre la línea o el ramal"),
  404: problema("La línea, el ramal o el elemento no está en la red"),
  409: problema(
    "Ya está cargado o se superpone; los km del pedido se leyeron con otras progresivas (`numeracion-concurrente`); en la " +
      "carga inicial, también si la línea ya tiene su Acta de TdP",
  ),
  422: problema("No cumple una regla del pliego; en una corrección, también si falta el motivo"),
} as const;

export const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
// Sin ceros adelante: «003» es el tramo 3, y su historia no puede quedar en `tramo/003` (REQ-RED-033).
export const id = { type: "string", pattern: "^[1-9]\\d{0,17}$" } as const;
export const fecha = {
  type: "string",
  pattern: "^(19|20|21)\\d{2}-\\d{2}-\\d{2}$",
  description: "AAAA-MM-DD",
} as const;
const texto = (maxLength: number, description?: string) =>
  ({ type: "string", minLength: 1, maxLength, ...(description ? { description } : {}) }) as const;
const nombre = texto(200);
const km = { type: "number", description: "Progresiva global del ramal, a la milésima" } as const;
/** La que vino con los km leídos (T1-560; REQ-RED-003 y REQ-RED-010). */
const numeracion = {
  type: "string",
  pattern: "^\\d{1,18}(\\.\\d{4}-\\d{2}-\\d{2})?$",
  description:
    "La `numeracion` que vino con los km leídos (`GET /red/segmentos-de-capa`, `/red/ficha` o `/red/tramos/:tramoId`). " +
    "Obligatoria si trae km y alguna vez se corrió un tramo del ramal. Es la de una lectura a la fecha en cuyas progresivas " +
    "se toman los km, que dice la descripción de la ruta: si falta, si es la de una fecha con otras progresivas o si después " +
    "se corrió un tramo del ramal, 409 `numeracion-concurrente`, que dice a qué fecha leer",
} as const;
/** Un texto que queda en claro en la auditoría (Ley 25.326, art. 4; T1-500): lo que es y qué no escribir en él. */
const enClaro = (description: string) => `${description}. ${AYUDA_SIN_PERSONAS}`;
const acto = texto(500, enClaro("El acto, convenio o resolución que lo respalda"));
const motivo = {
  type: "string",
  maxLength: 1000,
  description: enClaro("Por qué se corrige. Obligatorio: sin motivo responde 422"),
} as const;
const fundamento = {
  type: ["string", "null"],
  maxLength: 1000,
  description: enClaro("En qué se apoya"),
} as const;
const fechaONulo = { type: ["string", "null"], description: "AAAA-MM-DD; `null` si sigue vigente" } as const;
const abierto = { type: "object", additionalProperties: true } as const;

export const objeto = <P extends Record<string, unknown>>(required: (keyof P & string)[], properties: P) => ({
  type: "object",
  required,
  additionalProperties: false,
  properties,
});

export const respuesta = (description: string, properties: Record<string, unknown>) => ({
  description,
  type: "object",
  properties,
});

// ---------------------------------------------------------------------------------------------------------------
// Carga inicial

export const altaDeLinea = objeto(["codigo", "nombre"], { codigo, nombre });
export const linea = respuesta("La línea cargada", { codigo, nombre });

export const altaDeRamal = objeto(["id", "linea", "nombre"], { id: codigo, linea: codigo, nombre });
export const ramal = respuesta("El ramal cargado, sin tramos", { id: codigo, linea: codigo, nombre });

export const importacion = objeto(["linea", "archivo", "contenido", "vigenteDesde"], {
  linea: codigo,
  archivo: texto(
    200,
    "De qué archivo sale; queda en el informe y en el origen de cada fila. En la auditoría va reservado: puede nombrar a una persona",
  ),
  contenido: {
    type: "string",
    description: enClaro("El texto de la planilla, separado por «;», con página y fila del PDF: solo lo que imprime"),
  },
  vigenteDesde: fecha,
});
const deLaImportacion = {
  importacionId: id,
  huella: { type: "string", description: "SHA-256 del contenido" },
  informe: abierto,
  nuevos: { type: "integer", description: "Elementos cargados esta vez; 0 si el archivo ya estaba cargado" },
};
const CON_INFORME = "La importación con su informe: cada fila rechazada u observada, con su motivo";
export const importacionCargada = respuesta(CON_INFORME, deLaImportacion);
/** La de un listado de puntos: además, los que quedaron en un km sin tramo (T1-508). */
export const importacionDePuntosCargada = respuesta(`${CON_INFORME}. Y el aviso de lo que quedó en un km sin tramo`, {
  ...deLaImportacion,
  fueraDeTramo: avisoDeCarga,
});

const limitesDePatio = {
  type: ["object", "null"],
  required: ["kmInicio", "kmFin"],
  additionalProperties: false,
  properties: { kmInicio: km, kmFin: km },
  description: "Solo los patios, y siempre",
} as const;
const estacion = {
  tipo: { type: "string", enum: TIPOS_DE_PUNTO },
  nombre,
  ramal: codigo,
  km,
  fuente: texto(200, enClaro("De dónde sale (por ejemplo «PBCP Urquiza anexo 1, p. 27»)")),
  vigenteDesde: fecha,
  limitesDePatio,
};
export const altaDeEstaciones = objeto(["linea", "estaciones"], {
  linea: codigo,
  estaciones: {
    type: "array",
    minItems: 1,
    maxItems: 500,
    items: objeto(["tipo", "nombre", "ramal", "km", "fuente", "vigenteDesde"], estacion),
  },
});
export const estaciones = respuesta("Las estaciones cargadas, en el orden en que vinieron", {
  estaciones: { type: "array", items: { type: "object", properties: { estacionId: id, linea: codigo, ...estacion } } },
  fueraDeTramo: avisoDeCarga,
});

const limite = {
  ramal: codigo,
  km,
  tipo: { type: "string", enum: TIPOS_DE_LIMITE },
  fuente: texto(500, enClaro("De dónde sale")),
  descripcion: { type: ["string", "null"], maxLength: 500, description: enClaro("Qué hay en el límite") },
};
export const altaDeLimite = objeto(["ramal", "km", "tipo", "fuente", "vigenteDesde"], {
  ...limite,
  vigenteDesde: fecha,
  vigenteHasta: { ...fecha, type: ["string", "null"] },
  volverACargar: {
    type: "boolean",
    description: "Solo donde se dio de baja uno por mal cargado: sin esto responde 409",
  },
});
const datosDelLimite = { limiteId: id, linea: codigo, ...limite, vigenteDesde: fecha, vigenteHasta: fechaONulo };
export const limiteCargado = respuesta("El límite cargado", datosDelLimite);

export const bajaDeLimite = objeto(["ramal", "km", "vigenteDesde"], {
  ramal: codigo,
  km,
  vigenteDesde: { ...fecha, description: "Desde cuándo rige el límite mal cargado, como se cargó (AAAA-MM-DD)" },
  enSuLugar: {
    ...objeto(["km", "tipo", "fuente", "vigenteDesde"], {
      km,
      tipo: limite.tipo,
      fuente: limite.fuente,
      descripcion: limite.descripcion,
      vigenteDesde: fecha,
      vigenteHasta: { ...fecha, type: ["string", "null"] },
      volverACargar: {
        type: "boolean",
        description: "Solo si en ese otro km se había dado de baja uno por mal cargado: sin esto responde 409",
      },
    }),
    description: "El límite correcto del mismo ramal, si el error es el km o algún otro dato",
  },
  incorporarTramos: {
    type: "boolean",
    description:
      "Que entren a la concesión los tramos que ese límite dejaba afuera, menos los que se superponen, que quedan " +
      "anotados sin entrar. Sin esto, el 409 los lista; mandado de entrada, no hay aviso",
  },
  motivo,
});
export const limiteDadoDeBaja = respuesta("El límite dado de baja y todo lo que cambió de lado", {
  limite: { type: "object", properties: datosDelLimite },
  motivo: { type: "string" },
  enSuLugar: { type: ["object", "null"], properties: datosDelLimite },
  tramosIncorporados: {
    type: "array",
    items: {
      type: "object",
      properties: { tramoId: id, kmDesde: km, kmHasta: km, pagina: { type: "integer" }, fila: { type: "integer" } },
    },
  },
  filasQueNoEntran: {
    type: "array",
    description:
      "Las filas del listado que no entran: porque se superponen con el tramo `tramoId`, cargado antes o en esta misma baja " +
      "(`superposicion`), o porque ya estaban sin tramo a propósito (`fila-sin-tramo`), con el porqué y cómo se incorporan en `detalle`",
    items: {
      type: "object",
      properties: {
        kmDesde: km,
        kmHasta: km,
        pagina: { type: "integer" },
        fila: { type: "integer" },
        motivo: { type: "string", enum: ["superposicion", "fila-sin-tramo"] },
        tramoId: id,
        detalle: { type: "string" },
      },
    },
  },
  cambiosDeAlcance: {
    type: "array",
    description: "Las estaciones y las obras de arte que hoy quedan de otro lado",
    items: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["estacion", "obra-de-arte"] },
        id,
        km,
        alcance: { type: "string", enum: ["concesion", "fuera-de-la-concesion"] },
      },
    },
  },
});

const pagina = {
  type: "integer",
  minimum: 1,
  maximum: 9999,
  description: "La página del PDF, como en la planilla",
} as const;
const numeroDeFila = { type: "integer", minimum: 1, maximum: 9999, description: "La fila de la página" } as const;
const origenDeFila = { linea: codigo, pagina, fila: numeroDeFila };
const motivoDeCarga = {
  ...motivo,
  description: enClaro("Por qué. Obligatorio: sin motivo responde 422"),
} as const;
const limiteDelPedido = {
  ...bajaDeLimite.properties.enSuLugar,
  description:
    "Un límite del mismo ramal que se carga en el mismo pedido, con las reglas de `limites`. Hace falta cuando el tramo " +
    "que sale lo cruzaba y hay estaciones u obras de arte más allá: quedan fuera de la concesión y no frenan. En una " +
    "corrección que cambia el ramal, va en el ramal que la fila tenía",
};
const descartarCambios = {
  type: "boolean",
  description:
    "Solo si al tramo que sale se le cambiaron las progresivas o la situación después de cargarlo: sin esto responde 409. " +
    "Esos cambios dejan de valer con él",
} as const;
const limiteDeLaRespuesta = { type: ["object", "null"], properties: datosDelLimite } as const;
const idONulo = { ...id, type: ["string", "null"] } as const;

export const bajaDeTramo = objeto(["tramoId"], {
  tramoId: id,
  limite: limiteDelPedido,
  descartarCambios,
  motivo: motivoDeCarga,
});
export const tramoDadoDeBaja = respuesta("El tramo dado de baja", {
  tramoId: id,
  ...origenDeFila,
  ramal: codigo,
  kmDesde: km,
  kmHasta: km,
  vigenteDesde: fecha,
  reemplazadoPor: idONulo,
  limite: limiteDeLaRespuesta,
  motivo: { type: "string" },
});

export const incorporacionDeFila = objeto(["linea", "pagina", "fila"], {
  ...origenDeFila,
  enLugarDe: {
    type: "array",
    maxItems: 50,
    items: id,
    description: "Los tramos con que se superpone, que se dan de baja para que entre esta: todos y solo esos",
  },
  descartarCambios,
  motivo: motivoDeCarga,
});
export const filaIncorporada = respuesta("La fila con su tramo", {
  ...origenDeFila,
  ramal: codigo,
  kmDesde: km,
  kmHasta: km,
  tramoId: id,
  tramosDadosDeBaja: { type: "array", items: id },
  motivo: { type: "string" },
});

// Dar de baja un elemento mal cargado (T1-514)
const motivoDeBaja = {
  ...motivo,
  description:
    "Por qué se da de baja. Obligatorio: sin motivo responde 422. No escribas nombres ni datos de personas: queda guardado " +
    "y no se puede borrar",
} as const;
export const bajaDeEstacion = objeto(["estacionId"], { estacionId: id, motivo: motivoDeBaja });
export const bajaDePasoANivel = objeto(["pasoANivelId"], { pasoANivelId: id, motivo: motivoDeBaja });
export const bajaDeObraDeArte = objeto(["obraDeArteId"], { obraDeArteId: id, motivo: motivoDeBaja });
export const bajaDeSegmentoDeCapa = objeto(["segmentoId"], {
  segmentoId: id,
  acto: texto(
    500,
    `${AYUDA_SIN_PERSONAS}. ` +
      "El acto de la AC, solo si el segmento tiene la Clase de Vía exigida. Si se cargó distinto del anexo III, el que " +
      "aprobó el pliego, con la página y la fila del anexo",
  ),
  actoFecha: fecha,
  motivo: motivoDeBaja,
});
export const elementoDadoDeBaja = respuesta("El elemento dado de baja", {
  tipo: { type: "string", enum: ["estacion", "paso-a-nivel", "obra-de-arte", "segmento-de-capa"] },
  elementoId: id,
  linea: codigo,
  ramal: codigo,
  kmDesde: km,
  kmHasta: km,
  capa: { type: ["string", "null"], description: "La capa del segmento; `null` en los demás" },
  vigenteDesde: fecha,
  pagina: { type: ["integer", "null"] },
  fila: { type: ["integer", "null"] },
  motivo: { type: "string" },
});

const longitud = { type: "number", minimum: 0, maximum: 99_999, description: "Como está impresa, en km" } as const;
const kmDeTramo = { ...km, minimum: -99_999, maximum: 99_999 } as const;
const datosDeFila = {
  ramal: codigo,
  entre: { type: ["string", "null"], maxLength: 200, description: enClaro("Entre qué estaciones, como está impreso") },
  kmDesde: kmDeTramo,
  kmHasta: kmDeTramo,
  longitudImpresa: longitud,
  vias: { type: ["integer", "null"], minimum: 1, maximum: 9 },
  kmViaImpreso: { ...longitud, type: ["number", "null"] },
  situacion: { type: "string", enum: ["en-operacion", "sin-operacion"] },
};
export const correccionDeFila = objeto(["linea", "pagina", "fila", "corregida"], {
  ...origenDeFila,
  corregida: {
    ...objeto([], datosDeFila),
    minProperties: 1,
    description: "Solo los datos que estaban mal; los demás quedan como están",
  },
  limite: limiteDelPedido,
  descartarCambios,
  motivo: motivoDeCarga,
});
export const filaCorregida = respuesta("La fila como estaba y como quedó, con su tramo", {
  ...origenDeFila,
  antes: { type: "object", properties: datosDeFila },
  ahora: { type: "object", properties: datosDeFila },
  tramoId: { ...idONulo, description: "El tramo de la fila; `null` si no tiene" },
  tramoDadoDeBaja: { ...idONulo, description: "El que tenía, si la corrección lo cambió por otro" },
  limite: limiteDeLaRespuesta,
  motivo: { type: "string" },
});

const extremosDelEje = { kmInicial: km, kmFinal: km };
export const altaDeEje = objeto(["ramal", "vertices", "kmInicial", "kmFinal"], {
  ramal: codigo,
  vertices: {
    type: "array",
    minItems: 2,
    maxItems: 20000,
    items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number" } },
    description: "Del primero al último, `[lon, lat]` en WGS 84",
  },
  ...extremosDelEje,
  vigenteDesde: fecha,
  acto,
  actoFecha: fecha,
  fundamento,
});
export const eje = respuesta("El eje cargado", {
  ejeId: id,
  linea: codigo,
  ramal: codigo,
  ...extremosDelEje,
  vigenteDesde: fecha,
});

const situacion = {
  tramoId: id,
  situacion: { type: "string", enum: SITUACIONES_DE_TRAMO },
  causa: texto(500, enClaro("Por qué pasa a esa situación")),
};
const actoConFecha = { acto, fecha };
export const altaDeSituacion = objeto(["tramoId", "situacion", "causa", "acto", "actoFecha"], {
  ...situacion,
  acto,
  actoFecha: fecha,
  vigenteDesde: fecha,
  fundamento,
  habilitacion: {
    ...objeto(["obra", "acto", "fecha"], { obra: texto(500, enClaro("Qué obra")), ...actoConFecha }),
    type: ["object", "null"],
    description: "La obra que rehabilita un tramo no operativo",
  },
});
export const situacionCargada = respuesta("La situación que pasa a regir", {
  situacionId: id,
  linea: codigo,
  ramal: codigo,
  ...situacion,
  habilitacion: { ...abierto, type: ["object", "null"] },
  vigenteDesde: fecha,
  vigenteHasta: fechaONulo,
});

const responsable = {
  ramal: codigo,
  kmDesde: km,
  kmHasta: km,
  funcion: { type: "string", enum: FUNCIONES_DE_RESPONSABLE },
  empresa: codigo,
  tipo: { type: "string", enum: TIPOS_DE_RESPONSABLE },
};
export const altaDeResponsable = objeto(
  ["ramal", "kmDesde", "kmHasta", "funcion", "empresa", "tipo", "acto", "actoFecha"],
  {
    ...responsable,
    numeracion,
    acto,
    actoFecha: fecha,
    vigenteDesde: fecha,
    vigenteHasta: { ...fecha, type: ["string", "null"] },
    fundamento,
    autorizacion: {
      ...objeto(["acto", "fecha"], actoConFecha),
      type: ["object", "null"],
      description: "La autorización del Concedente, obligatoria para un subcontratista (contrato 21.1.1)",
    },
  },
);
export const responsableCargado = respuesta("El responsable asignado", {
  responsableId: id,
  linea: codigo,
  ...responsable,
  instrumento: abierto,
  autorizacion: { ...abierto, type: ["object", "null"] },
  vigenteDesde: fecha,
  vigenteHasta: fechaONulo,
});

// ---------------------------------------------------------------------------------------------------------------
// Lo que cambia durante toda la concesión (T1-422)

const { fundamento: _delEje, ...delEje } = altaDeEje.properties;
export const cambioDeEje = objeto(["ramal", "vertices", "kmInicial", "kmFinal"], { ...delEje, numeracion, motivo });
const { fundamento: _deLaSituacion, ...deLaSituacion } = altaDeSituacion.properties;
export const cambioDeSituacion = objeto(["tramoId", "situacion", "causa", "acto", "actoFecha"], {
  ...deLaSituacion,
  motivo,
});
const { fundamento: _delResponsable, ...delResponsable } = altaDeResponsable.properties;
export const asignacionDeResponsable = objeto(
  ["ramal", "kmDesde", "kmHasta", "funcion", "empresa", "tipo", "acto", "actoFecha"],
  { ...delResponsable, motivo },
);
export const bajaDeResponsable = objeto(["responsableId"], {
  responsableId: id,
  vigenteDesde: { ...fecha, description: "AAAA-MM-DD: el primer día en que ya no rige; si falta, la fecha del acto" },
  acto,
  actoFecha: fecha,
  motivo,
});
export const responsableDadoDeBaja = respuesta("La asignación con su fin", {
  ...responsableCargado.properties,
  finAnterior: { type: ["string", "null"], description: "El fin que tenía, si la baja lo adelantó; si no, `null`" },
});
export const anulacionDeResponsable = objeto(["responsableId"], { responsableId: id, motivo });
export const responsableAnulado = respuesta("Lo que decía la asignación anulada", responsableCargado.properties);
/** Los textos quedan en el módulo; la auditoría y el evento no los llevan (T1-500; Ley 25.326). */
export const accionLegalDePaso = objeto(["pasoANivelId", "fecha", "tipo", "constancia"], {
  pasoANivelId: id,
  fecha,
  tipo: texto(200, enClaro("Qué acción es")),
  constancia: texto(500, enClaro("Dónde consta: el expediente o la presentación, con su número")),
});
export const accionLegalRegistrada = respuesta("La acción legal registrada, sin sus textos", {
  accionId: id,
  pasoANivelId: id,
  fecha,
});

// ---------------------------------------------------------------------------------------------------------------

const datosDeCapa = {
  type: "object",
  minProperties: 1,
  maxProperties: 20,
  additionalProperties: {
    anyOf: [
      { type: "string", maxLength: 500 },
      { type: "number" },
      { type: "null" },
      {
        ...objeto(["sinDato", "texto"], { sinDato: { const: true }, texto: { type: "string", maxLength: 500 } }),
        description: "Un campo de la superestructura que no se sabe, con el texto original",
      },
    ],
  },
  description:
    "Según la capa: `clase`, `recibida`, `actual` y `exigida` (I a IV o `null`); `velocidad`, `kmPorHora`; " +
    "`carga-por-eje`, `toneladas`; `superestructura`, los campos que imprime el listado de activos lineales de la línea",
} as const;
const claseDeVia = { type: "string", enum: CLASES_DE_VIA } as const;
const capaDelInventario = { type: "string", enum: CAPAS_DEL_INVENTARIO } as const;
const rtv = {
  ...objeto(["nombre", "cargo"], {
    nombre: { type: "string", maxLength: 200, description: `${AYUDA_SOLO_EL_NOMBRE}. Queda reservado (Ley 25.326)` },
    cargo: { type: "string", maxLength: 200, description: `Queda reservado. ${enClaro("Solo el cargo")}` },
  }),
  description:
    "El Responsable Técnico de Vía que decide la velocidad máxima o la carga por eje. Obligatorio con esas dos capas y solo " +
    "con ellas: si no, 422",
} as const;
const via = { type: "string", enum: VIAS, description: "Sin ella, la única, que ocupa las dos" } as const;
export const altaDeSegmento = objeto(["ramal", "capa", "kmDesde", "kmHasta", "valor", "vigenteDesde"], {
  ramal: codigo,
  capa: capaDelInventario,
  via,
  kmDesde: { ...km, description: "En las progresivas que rigen en `vigenteDesde`" },
  kmHasta: { ...km, description: "En las progresivas que rigen en `vigenteDesde`" },
  numeracion,
  valor: datosDeCapa,
  vigenteDesde: fecha,
  acto,
  actoFecha: fecha,
  fundamento: {
    ...fundamento,
    description: enClaro("En qué se apoya. Obligatorio en la velocidad y la carga por eje"),
  },
  rtv,
});
export const segmentoCargado = {
  description:
    "El segmento cargado. Si el tramo se corrió después de `vigenteDesde`, son los km y los días de antes de correrlo: " +
    "`vigenteHasta` es el día desde el que está en los km nuevos",
  ...segmentoDeCapa,
};

const versionId = { ...id, description: "La versión que se leyó con `GET /red/segmentos-de-capa`" } as const;
export const altaDeClaseRecibida = objeto(["versionId", "recibida"], {
  versionId,
  recibida: claseDeVia,
  fundamento: { ...fundamento, description: enClaro("De qué relevamiento o acta sale. Obligatorio: sin él, 422") },
});

// ---------------------------------------------------------------------------------------------------------------
// Correcciones

const nombreDe = { type: "string", enum: ["linea", "ramal", "estacion"] } as const;
export const correccionDeNombre = objeto(["de", "id", "nombre"], {
  de: nombreDe,
  id: { ...codigo, description: "Código de la línea, o id del ramal o de la estación: no cambia" },
  nombre,
  motivo,
});
export const nombreCorregido = respuesta("El nombre corregido y el anterior", {
  de: nombreDe,
  id: codigo,
  linea: codigo,
  ramal: { type: ["string", "null"] },
  anterior: { type: "string" },
  nombre: { type: "string" },
  motivo: { type: "string" },
});

export const correccionDeKm = objeto(["estacionId", "km", "vigenteDesde"], {
  estacionId: id,
  km,
  numeracion,
  vigenteDesde: fecha,
  motivo,
});
export const kmCorregido = respuesta("El km nuevo y el que regía hasta ese día", {
  estacionId: id,
  linea: codigo,
  ramal: codigo,
  kmAnterior: km,
  km,
  vigenteDesde: fecha,
});

export const correccionDeKmMalCargado = objeto(["estacionId", "km"], {
  estacionId: id,
  km: { ...km, description: `El correcto. ${km.description}` },
  enFecha: { ...fecha, description: "Un día en que regía el km equivocado (AAAA-MM-DD). Sin ella, el último" },
  vigenteDesde: {
    ...fecha,
    description:
      "No va, 422: el km correcto vale desde el principio. Si cambió un día, `/red/correcciones/km-de-estaciones`",
  },
  numeracion,
  motivo,
});
export const kmMalCargadoCorregido = respuesta("El km correcto, el que estaba mal y los días en que vale", {
  estacionId: id,
  linea: codigo,
  ramal: codigo,
  kmAnterior: km,
  km,
  vigenteDesde: fecha,
  vigenteHasta: { type: ["string", "null"], description: "Si ya había un km posterior, el día en que empieza" },
  motivo: { type: "string" },
});

export const correccionDeProgresivas = objeto(["tramoId", "kmDesde", "kmHasta", "acto", "actoFecha"], {
  tramoId: id,
  kmDesde: km,
  kmHasta: km,
  numeracion,
  acto,
  actoFecha: fecha,
  vigenteDesde: fecha,
  motivo,
});

const atributosDePaso = {
  proteccion: { type: "string", enum: PROTECCIONES_DE_PASO },
  zonaUrbana: { type: "boolean" },
  senalP1: { type: "boolean" },
  senalP3: { type: "boolean" },
};
export const correccionDePaso = objeto(["pasoANivelId", "vigenteDesde"], {
  pasoANivelId: id,
  ...atributosDePaso,
  vigenteDesde: fecha,
  motivo,
});
export const pasoCorregido = respuesta("La versión nueva: cada atributo con su valor o «sin dato» y su texto", {
  pasoANivelId: id,
  versionId: id,
  proteccion: {},
  zonaUrbana: {},
  senalP1: {},
  senalP3: {},
  vigenteDesde: fecha,
  vigenteHasta: fechaONulo,
});

const datosDelAnexo = {
  // Identifica al paso y queda en claro en la auditoría: por eso la ayuda es la suya (Ley 25.326, art. 4; T1-500).
  denominacion: texto(
    200,
    "La calle, la ruta o el lugar del cruce; en uno particular, no el nombre del propietario: queda en la auditoría, que no se corrige",
  ),
  provincia: texto(60, "Nombre o código ISO 3166-2:AR"),
  tipo: { type: "string", enum: TIPOS_DE_PASO },
  caracter: { type: "string", enum: CARACTERES_DE_PASO },
};
export const completadoDePaso = objeto(["pasoANivelId"], { pasoANivelId: id, ...datosDelAnexo, motivo });
export const datosCompletados = respuesta("Los datos completados, con lo que imprimía el anexo", {
  pasoANivelId: id,
  linea: codigo,
  ramal: codigo,
  km,
  completados: { type: "array", items: abierto },
  fundamento: { type: "string" },
});

const caso = {
  type: "string",
  enum: CASOS_DE_CORRECCION,
  description: "`mal-cargado`: nunca fue ese valor. `cambio`: era ese valor hasta un día",
} as const;
const desdeCuandoCambio = {
  ...fecha,
  description: "Con `cambio`, y obligatoria: el día desde el que vale (AAAA-MM-DD)",
} as const;
const enQueFecha = {
  ...fecha,
  description: "Solo con `mal-cargado`: un día en que regía el valor equivocado (AAAA-MM-DD). Sin ella, el último",
} as const;
export const correccionDeDatosDePaso = objeto(["pasoANivelId", "caso"], {
  pasoANivelId: id,
  caso,
  vigenteDesde: desdeCuandoCambio,
  enFecha: enQueFecha,
  km,
  numeracion,
  ...datosDelAnexo,
  motivo,
});
const enGrados = (eje: string, ejemplo: string) =>
  texto(40, enClaro(`La ${eje} en grados, minutos y segundos, como en el anexo 2 (${ejemplo})`));
export const correccionDeDatosDeEstacion = objeto(["estacionId", "caso"], {
  estacionId: id,
  caso,
  vigenteDesde: desdeCuandoCambio,
  enFecha: enQueFecha,
  tipo: { type: "string", enum: TIPOS_DE_PUNTO },
  limitesDePatio: {
    ...limitesDePatio,
    type: "object",
    description: "Solo un patio, con los dos: los que no se mueven también van",
  },
  km: { ...km, description: `${km.description}. Solo con \`cambio\`` },
  numeracion,
  posicion: {
    ...objeto(["latitud", "longitud"], {
      latitud: enGrados("latitud", `32°01'55"S`),
      longitud: enGrados("longitud", `60°18'30"O`),
    }),
    type: ["object", "null"],
    description: "`null` la saca, solo con `mal-cargado`",
  },
  motivo,
});
const deLaEstacion = {
  type: ["object", "string", "number", "null"],
  additionalProperties: true,
  description:
    "Según el campo: el tipo; los límites de patio, `null` si no es un patio; el km; o la posición en grados decimales, " +
    "`null` si no tiene",
} as const;
export const datosDeEstacionCorregidos = respuesta("Cada dato corregido, con lo que decía y los días en que vale", {
  estacionId: id,
  linea: codigo,
  ramal: codigo,
  caso,
  corregidos: {
    type: "array",
    items: {
      type: "object",
      properties: {
        campo: { type: "string", enum: ["tipo", "limitesDePatio", "posicion", "km"] },
        anterior: deLaEstacion,
        valor: deLaEstacion,
        vigenteDesde: fecha,
        vigenteHasta: {
          type: ["string", "null"],
          description: "Si ya había un valor posterior, el día en que empieza",
        },
      },
    },
  },
  motivo,
});
const valorDeUnDato = { type: ["string", "number"] } as const;
export const datosDePasoCorregidos = respuesta(
  "Cada dato corregido, con lo que decía y los días en que vale el nuevo",
  {
    pasoANivelId: id,
    linea: codigo,
    ramal: codigo,
    caso,
    corregidos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          campo: { type: "string" },
          anterior: valorDeUnDato,
          valor: valorDeUnDato,
          vigenteDesde: fecha,
          vigenteHasta: {
            type: ["string", "null"],
            description: "Si ya había un valor posterior, el día en que empieza",
          },
        },
      },
    },
    motivo: { type: "string" },
  },
);

const oSinDato = (esquema: Record<string, unknown>, description: string) => ({
  ...esquema,
  type: [esquema.type, "null"],
  ...(Array.isArray(esquema.enum) ? { enum: [...esquema.enum, null] } : {}),
  description: `${description}. \`null\` es «sin dato», solo con \`mal-cargado\``,
});
const metros = { type: "number", exclusiveMinimum: 0, maximum: 999_999 };
const estadoDeObra = (de: string) =>
  oSinDato(
    { type: "string", minLength: 1, maxLength: 60 },
    `Estado ${de}, con los códigos del anexo (B, R, M, MB, EA…)`,
  );

export const correccionDeDatosDeObra = objeto(["obraDeArteId", "caso"], {
  obraDeArteId: id,
  caso,
  vigenteDesde: desdeCuandoCambio,
  enFecha: enQueFecha,
  km,
  numeracion,
  tipo: oSinDato({ type: "string", enum: TIPOS_DE_OBRA_DE_ARTE }, "La clase de obra de arte"),
  tablero: oSinDato({ type: "string", enum: TABLEROS }, "Solo en las clases que tienen tablero"),
  longitud: oSinDato(metros, "Metros"),
  luz: oSinDato(metros, "Metros"),
  material: oSinDato({ type: "string", minLength: 1, maxLength: 200 }, enClaro("El material")),
  provincia: oSinDato({ type: "string", minLength: 1, maxLength: 100 }, "Por su nombre o su código ISO 3166-2:AR"),
  estados: {
    ...objeto([], {
      tramo: estadoDeObra("del tramo"),
      pilares: estadoDeObra("de los pilares"),
      alasYEstribos: estadoDeObra("de las alas y los estribos"),
      general: estadoDeObra("general"),
    }),
    description: "Solo los que se corrigen",
  },
  observaciones: {
    type: ["string", "null"],
    minLength: 1,
    maxLength: 1000,
    description: enClaro("Lo que se ve en la obra. `null` las saca, solo con `mal-cargado`"),
  },
  motivo,
});
const datoDeObra = { type: ["string", "number", "null"], description: "`null` es «sin dato»" } as const;
export const datosDeObraCorregidos = respuesta(
  "Cada dato corregido, con lo que decía y los días en que vale el nuevo",
  {
    obraDeArteId: id,
    linea: codigo,
    ramal: codigo,
    caso,
    corregidos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          campo: { type: "string", enum: CAMPOS_CORREGIBLES_DE_OBRA },
          anterior: datoDeObra,
          valor: datoDeObra,
          vigenteDesde: fecha,
          vigenteHasta: {
            type: ["string", "null"],
            description: "Si ya había un valor posterior, el día en que empieza",
          },
        },
      },
    },
    motivo: { type: "string" },
  },
);

const condicionLegal = {
  condicion: {
    type: "string",
    enum: CONDICIONES_CORREGIBLES,
    description: "`sin-dato`, solo con `mal-cargado`: la condición que figura nunca se supo",
  },
  antecedente: {
    type: ["string", "null"],
    maxLength: 500,
    description: enClaro(
      "El acto, expediente o convenio que lo habilita, sin su carátula; obligatorio si está autorizado (técnico 25.3.10.4)",
    ),
  },
} as const;
export const correccionDeCondicionLegal = objeto(["pasoANivelId", "condicion"], {
  pasoANivelId: id,
  caso: { ...caso, description: `${caso.description} Sin él, \`cambio\`` },
  ...condicionLegal,
  vigenteDesde: desdeCuandoCambio,
  enFecha: enQueFecha,
  motivo,
});
export const condicionLegalCorregida = respuesta("La condición legal y los días en que vale", {
  pasoANivelId: id,
  versionId: id,
  ...condicionLegal,
  vigenteDesde: fecha,
  vigenteHasta: fechaONulo,
});

const kmDeSegmento = {
  ...km,
  description:
    "Como se lee hoy; si la versión ya terminó, como se leía su último día. Con `cambio`, en las progresivas de `vigenteDesde`",
} as const;
const actoDeCapa = {
  ...acto,
  description: enClaro("El acto de la AC, o el que autoriza subir la velocidad o la carga por eje"),
} as const;
export const correccionDeSegmento = objeto(["versionId", "caso"], {
  versionId,
  caso,
  vigenteDesde: { ...fecha, description: "Con `cambio`, y obligatoria: el día desde el que vale (AAAA-MM-DD)" },
  via: { ...via, description: "Solo si se corrige la vía" },
  kmDesde: kmDeSegmento,
  kmHasta: kmDeSegmento,
  numeracion,
  valor: { ...datosDeCapa, description: `Solo los datos que se corrigen. ${datosDeCapa.description}` },
  inicio: {
    ...fecha,
    description: "Con `mal-cargado` y sin otros datos: el día desde el que rige de verdad el segmento (AAAA-MM-DD)",
  },
  acto: actoDeCapa,
  actoFecha: fecha,
  motivo,
  rtv,
});
const datoDeSegmento = { type: ["string", "number", "object", "null"], additionalProperties: true } as const;
const datosCorregidos = {
  type: "array",
  items: {
    type: "object",
    properties: {
      campo: { type: "string", description: "`via`, `kmDesde`, `kmHasta`, `inicio` o `valor/<dato>`" },
      anterior: datoDeSegmento,
      valor: datoDeSegmento,
      vigenteDesde: fecha,
      vigenteHasta: fechaONulo,
    },
  },
} as const;
const deUnosDias = { type: "object", properties: { kmDesde: km, kmHasta: km } } as const;
const corrimientos = {
  type: "array",
  items: {
    type: "object",
    properties: { vigenteDesde: fecha, vigenteHasta: fechaONulo, antes: deUnosDias, despues: deUnosDias },
  },
} as const;
export const segmentoCorregido = respuesta(
  "Cada dato corregido, con lo que decía y los días en que vale el nuevo, y las versiones con que queda el segmento",
  {
    segmentoId: id,
    linea: codigo,
    ramal: codigo,
    capa: capaDelInventario,
    caso,
    corregidos: { ...datosCorregidos, description: "Los km, en las progresivas en que se pidieron" },
    kmPorNumeracion: {
      ...datosCorregidos,
      description:
        "Solo si los días corregidos tienen más de una numeración, porque se corrió un tramo, o si `corregidos` no " +
        "dice lo mismo que quedó guardado: los km de todos, con el número de cada uno y en el extremo que cambió esos días",
    },
    corrimientos: {
      ...corrimientos,
      description:
        "Solo si el inicio se corrigió para atrás, pasando el día en que se corrió su tramo: desde qué día va en otros km",
    },
    acto: { type: ["string", "null"] },
    actoFecha: fechaONulo,
    motivo: { type: "string" },
    versiones: { type: "array", items: segmentoDeCapa },
  },
);

export const particionDeSegmento = objeto(["versionId", "km"], {
  versionId,
  km: {
    ...km,
    description:
      "El km del corte: adentro del segmento, sin los bordes. Como se lee hoy; si la versión ya terminó, como se leía su " +
      "último día",
  },
  numeracion,
  motivo,
});
export const segmentoPartido = respuesta("La partición y las dos partes, cada una con todas sus versiones", {
  segmentoId: { ...id, description: "El segmento que se partió: queda con los km menores, en las progresivas de `km`" },
  segmentoNuevoId: { ...id, description: "El segmento nuevo, con los km mayores" },
  linea: codigo,
  ramal: codigo,
  capa: capaDelInventario,
  km,
  cortes: {
    type: "array",
    description:
      "Solo si el tramo se corrió y en otros días ese punto de la vía tenía otro km, o el tramo iba al revés: el km del corte " +
      "de cada día. Con `invertido`, esos días `segmentoId` tiene los km mayores",
    items: {
      type: "object",
      properties: { km, vigenteDesde: fecha, vigenteHasta: fechaONulo, invertido: { type: "boolean" } },
    },
  },
  motivo: { type: "string" },
  partes: {
    type: "array",
    items: {
      type: "object",
      properties: { segmentoId: id, versiones: { type: "array", items: segmentoDeCapa } },
    },
  },
});

export const correccionDeInicioDeImportacion = objeto(["importacionId", "inicioAnterior", "inicio"], {
  importacionId: { ...id, description: "La importación, como sale en `GET /red/importaciones`" },
  inicioAnterior: {
    ...fecha,
    description: "El día que quedó mal: se corrigen los segmentos de la importación que hoy empiezan ahí",
  },
  inicio: { ...fecha, description: "El día desde el que rigen de verdad (AAAA-MM-DD)" },
  acto: {
    ...actoDeCapa,
    description: enClaro("El acto de la AC si alguno trae la clase exigida, o el que autoriza una suba"),
  },
  actoFecha: fecha,
  motivo,
  rtv: {
    ...rtv,
    description: "El RTV, obligatorio si alguno es de velocidad o de carga por eje, y solo entonces (422)",
  },
});
export const inicioDeImportacionCorregido = respuesta("Lo corregido y cuántos segmentos cambiaron de inicio", {
  importacionId: id,
  linea: codigo,
  listado: { type: "string", enum: ["anexo-iii", "activos-lineales"] },
  inicioAnterior: fecha,
  inicio: fecha,
  segmentos: { type: "integer" },
  corridos: {
    type: "array",
    description: "Solo si el inicio nuevo es de antes de correr un tramo: los segmentos que esos días tenían otros km",
    items: { type: "object", properties: { segmentoId: id, corrimientos } },
  },
  acto: { type: ["string", "null"] },
  actoFecha: fechaONulo,
  motivo: { type: "string" },
});
