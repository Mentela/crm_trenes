// Esquemas JSON de la fiscalización de los operadores y su material rodante (REQ-ACC-020 y REQ-ACC-021): solo la forma. Lo que
// pide el pliego y el rango de cada número los valida el dominio, con un 422 que junta todas las faltas.
import { CAUSAS_DE_FALTA, ESTADOS_DE_EVIDENCIA } from "../dominio/fiscalizacion.ts";
import { CAUSAS_DE_FALTA_DE_LA_UNIDAD, CONDICIONES_DE_LA_UNIDAD, TIPOS_DE_UNIDAD } from "../dominio/materialRodante.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { codigo, fecha, paginado, texto } from "./esquemas.ts";

const cadena = { type: "string" } as const;
const cadenaONull = { type: ["string", "null"] } as const;
const id = { type: "string", maxLength: 100 } as const;
const tipoDeUnidad = { type: "string", enum: TIPOS_DE_UNIDAD } as const;

const objeto = <P extends object>(properties: P, opcionales: (keyof P)[] = []) => ({
  type: "object",
  required: Object.keys(properties).filter((clave) => !opcionales.includes(clave as keyof P)),
  properties,
});
const entrada = <P extends object>(properties: P, opcionales: (keyof P)[] = []) => ({
  ...objeto(properties, opcionales),
  additionalProperties: false,
});
const nullable = <E extends { type: string }>(esquema: E) => ({ ...esquema, type: [esquema.type, "null"] });
const lista = (items: object) => ({ type: "array", items });
const pagina = (clave: string, items: object) => objeto({ [clave]: lista(items), siguiente: cadenaONull });

// Entradas.

export const nuevaEvidencia = entrada(
  {
    condicion: { ...codigo, description: "Una de las que se le exigen (`GET …/aptitud` las lista)" },
    venceEl: { type: ["string", "null"], maxLength: 10, description: "AAAA-MM-DD, el último día que vale" },
    responsable: texto(AYUDA_RESERVADO, "El cargo o el área que sigue el vencimiento"),
    archivo: entrada({
      tipo: { type: "string", maxLength: 100, description: "PDF, PNG o JPEG" },
      contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
    }),
  },
  ["venceEl"],
);

export const resolucion = entrada(
  {
    resultado: { type: "string", enum: ["aceptada", "rechazada"] },
    motivo: texto(AYUDA_RESERVADO, "Obligatorio si se rechaza"),
  },
  ["motivo"],
);
export const revocacion = entrada({ motivo: texto(AYUDA_RESERVADO) });
export const lecturaDelArchivo = entrada({
  motivo: texto(AYUDA_RESERVADO, "Para qué se baja, hasta 500 caracteres"),
});
export const retiro = entrada({ motivo: texto(AYUDA_SIN_PERSONAS) });

export const nuevaAcreditacion = entrada({
  codigo,
  descripcion: texto(AYUDA_SIN_PERSONAS, "Qué tiene que acreditar cada operador"),
  exigibleDesde: fecha,
});

export const nuevaUnidad = entrada({
  operadorId: id,
  identificacion: {
    type: "string",
    maxLength: 60,
    description: "La que lleva pintada. Queda en claro en la auditoría",
  },
  tipo: tipoDeUnidad,
  taraKg: { type: "number" },
});
export const correccionDeUnidad = entrada({ tipo: tipoDeUnidad, taraKg: { type: "number" } });
export const nuevaMedicion = entrada({
  diametroMm: { type: "number", description: "El de la rueda más chica de la unidad" },
  medidaEl: fecha,
});
export const nuevoDiametroMinimo = entrada({
  tipo: tipoDeUnidad,
  minimoMm: { type: "number" },
  fundamento: texto(AYUDA_SIN_PERSONAS, "La norma de la que sale"),
  rigeDesde: fecha,
});

const filtro = (properties: object) => ({
  type: "object",
  additionalProperties: false,
  properties: { ...properties, ...paginado },
});
export const filtroDeEvidencias = filtro({
  operadorId: id,
  unidadId: id,
  estado: { type: "string", enum: ESTADOS_DE_EVIDENCIA },
});
export const filtroDeUnidades = filtro({ operadorId: id, tipo: tipoDeUnidad });
export const formacionPedida = entrada({
  unidades: {
    type: "string",
    minLength: 1,
    maxLength: 8000,
    description: "Las identificaciones de las unidades, separadas por comas; hasta 200",
  },
});

// Respuestas.

const deOperador = { operadorId: cadena, operadorEmpresaId: cadena, linea: cadena } as const;
const registro = { conservarHasta: cadena, registradoPor: cadena, registradoEn: cadena } as const;
const falta = (causas: readonly string[]) =>
  lista(objeto({ condicion: cadena, causa: { type: "string", enum: causas } }));

export const aptitud = objeto({
  ...deOperador,
  apto: { type: "boolean" },
  desde: {
    ...cadenaONull,
    description: "Desde cuándo es apto, o no lo es. Null si todavía no se registró nada del operador",
  },
  faltas: falta(CAUSAS_DE_FALTA),
  condiciones: lista(
    objeto({
      condicion: cadena,
      nombre: cadena,
      causa: { type: ["string", "null"], enum: [...CAUSAS_DE_FALTA, null] },
      porVencer: { type: "boolean" },
      evidenciaId: cadenaONull,
      venceEl: cadenaONull,
      responsable: cadenaONull,
    }),
  ),
});

export const acreditacion = objeto({
  id: cadena,
  empresaId: cadena,
  codigo: cadena,
  descripcion: cadena,
  exigibleDesde: cadena,
  retiro: nullable(objeto({ en: cadena, por: cadena, motivo: cadena })),
  ...registro,
});
export const acreditaciones = objeto({ acreditaciones: lista(acreditacion) });

export const evidencia = objeto({
  id: cadena,
  empresaId: cadena,
  ...deOperador,
  unidadId: cadenaONull,
  condicion: cadena,
  venceEl: cadenaONull,
  responsable: cadena,
  archivo: objeto({ tipo: cadena, tamano: { type: "integer" } }),
  estado: { type: "string", enum: ESTADOS_DE_EVIDENCIA },
  presentadaEn: cadena,
  resolucion: nullable(objeto({ en: cadena, por: cadena, motivo: cadenaONull })),
  revocacion: nullable(objeto({ en: cadena, por: cadena, motivo: cadena })),
  conservarHasta: cadena,
  registradoPor: cadena,
});
export const paginaDeEvidencias = pagina("evidencias", evidencia);
export const urlDelArchivo = objeto({ url: cadena, expiraEnSegundos: { type: "integer" } });

const faltasDeLaUnidad = falta(CAUSAS_DE_FALTA_DE_LA_UNIDAD);
export const unidad = objeto({
  id: cadena,
  empresaId: cadena,
  ...deOperador,
  identificacion: cadena,
  tipo: tipoDeUnidad,
  taraKg: { type: "integer" },
  version: { type: "integer" },
  ...registro,
  condiciones: lista(
    objeto({
      condicion: { type: "string", enum: Object.keys(CONDICIONES_DE_LA_UNIDAD) },
      evidenciaId: cadenaONull,
      venceEl: cadenaONull,
    }),
  ),
  compatibilidadDeStc: nullable(
    objeto({ compatible: { type: "boolean" }, identificador: cadena, version: cadena, verificadaEn: cadena }),
  ),
  rueda: nullable(objeto({ diametroMm: { type: "number" }, medidaEl: cadena })),
  minimoMm: { type: ["number", "null"] },
  habilitada: { type: "boolean" },
  faltas: faltasDeLaUnidad,
});
export const paginaDeUnidades = pagina("unidades", unidad);

export const formacion = objeto({
  operadorId: cadena,
  apta: { type: "boolean" },
  unidades: lista(objeto({ identificacion: cadena, unidadId: cadenaONull, faltas: faltasDeLaUnidad })),
});

export const diametroMinimo = objeto({
  id: cadena,
  empresaId: cadena,
  tipo: tipoDeUnidad,
  minimoMm: { type: "number" },
  fundamento: cadena,
  rigeDesde: cadena,
  ...registro,
});
export const diametrosMinimos = objeto({ minimos: lista(diametroMinimo) });
