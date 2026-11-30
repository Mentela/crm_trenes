// Convenios con el operador de pasajeros (T1-32; REQ-SUC-028 y REQ-SUC-029). Reglas puras: los casos de uso de
// `aplicacion/convenios.ts` las aplican dentro de la transacción.
//
// - Anexo 4 de los PBCP (circular 5, consulta 98: el concesionario continúa esos contratos): el Acuerdo Marco SOFSE–BCyL
//   del 23/5/2014 y sus acuerdos específicos (Retiro–Rufino y Cabred–Rufino en San Martín; Córdoba, Salta y Chaco en
//   Belgrano; Garupá–Encarnación en Urquiza). Un suceso con un tren de pasajeros queda vinculado al convenio que
//   corresponde, y con eso se informa a la CNRT con copia al operador (T1-73) y se arma la estadística por convenio
//   (Acuerdo Marco art. 8: registros y estadísticas de cada evento dañoso hasta que prescriban las acciones).
// - Aviso de demandas y reclamos (REQ-SUC-029): quien recibe una demanda o un reclamo que involucra a la otra parte la
//   avisa en forma fehaciente, con copia de lo recibido, dentro del plazo de su convenio. Sin multa del anexo IV, pero
//   sin citarla como tercero se pierde el derecho a reembolso.
import { ErrorDeDominio } from "@crm/nucleo";
import type { Clase, Gravedad } from "./catalogos.ts";
import type { PlazoDeConvenio } from "./relojes.ts";

/** Cómo se cuenta el plazo del aviso: horas corridas o días hábiles administrativos (contrato 1.2.1.15). */
export type CalendarioDelConvenio = "corrido" | "habiles_administrativos";

export type ConvenioDePasajeros = {
  id: string;
  nombre: string;
  operador: "SOFSE";
  /** Líneas de la concesión en las que rige. */
  lineas: readonly string[];
  /** De dónde sale el plazo del aviso de demandas. */
  norma: string;
  plazoDeAviso: PlazoDeConvenio;
  calendario: CalendarioDelConvenio;
  /** Lo que el texto no dice y se interpretó; null si el convenio es explícito. */
  interpretacion: string | null;
};

const DOS_DIAS_SIN_CALIFICAR =
  "«Interpretación: validar con el asesor»: el texto dice «dos (2) días» sin decir hábiles; se cuentan corridos, como 48 h desde la recepción.";

/** Catálogo de los convenios del anexo 4 de los PBCP, en el orden en que salen en la estadística. */
export const CONVENIOS_DE_PASAJEROS: readonly ConvenioDePasajeros[] = [
  {
    id: "acuerdo-marco-sofse-2014",
    nombre: "Acuerdo Marco para la circulación de trenes de pasajeros SOFSE–BCyL (23/5/2014)",
    operador: "SOFSE",
    lineas: ["belgrano", "san-martin", "urquiza"],
    // Acuerdo Marco art. 7: «dentro de los dos (2) días de su recepción, debiendo entregarle copia de todo lo recibido».
    norma: "Acuerdo Marco SOFSE–BCyL 2014, art. 7",
    plazoDeAviso: "48_horas_corridas",
    calendario: "corrido",
    interpretacion: DOS_DIAS_SIN_CALIFICAR,
  },
  {
    id: "retiro-rufino",
    nombre: "Acuerdo específico Retiro–Rufino (2015)",
    operador: "SOFSE",
    lineas: ["san-martin"],
    // Retiro–Rufino cl. 7: «dentro del plazo máximo de CUARENTA Y OCHO (48) horas».
    norma: "Acuerdo específico Retiro–Rufino, cl. 7",
    plazoDeAviso: "48_horas_corridas",
    calendario: "corrido",
    interpretacion: null,
  },
  {
    id: "cabred-rufino",
    nombre: "Acuerdo de circulación de pasajeros Cabred–Rufino (Reg. 437, 26/2/2015)",
    operador: "SOFSE",
    lineas: ["san-martin"],
    // El texto del acuerdo no está en el pliego: rige el Acuerdo Marco art. 7.
    norma: "Acuerdo Marco SOFSE–BCyL 2014, art. 7 (el acuerdo específico no tiene texto legible)",
    plazoDeAviso: "48_horas_corridas",
    calendario: "corrido",
    interpretacion: DOS_DIAS_SIN_CALIFICAR,
  },
  {
    id: "cordoba-2014",
    nombre: "Acuerdo específico de pasajeros en Córdoba (Reg. 209, 20/5/2014)",
    operador: "SOFSE",
    lineas: ["belgrano"],
    norma: "Contrato de Córdoba 2014, art. 17",
    plazoDeAviso: "48_horas_corridas",
    calendario: "corrido",
    interpretacion: DOS_DIAS_SIN_CALIFICAR,
  },
  {
    id: "salta-2025",
    nombre: "Acuerdo específico de pasajeros regionales de Salta (Reg. 2162, 18/3/2025)",
    operador: "SOFSE",
    lineas: ["belgrano"],
    // Salta 2025 cl. 8: dos días hábiles de recibida.
    norma: "Acuerdo específico de Salta 2025, cl. 8",
    plazoDeAviso: "2_dias_habiles",
    calendario: "habiles_administrativos",
    interpretacion: null,
  },
  {
    id: "chaco-2025",
    nombre: "Acuerdo específico de pasajeros del Chaco (Reg. 2163, 18/3/2025)",
    operador: "SOFSE",
    lineas: ["belgrano"],
    // Chaco 2025 cl. 8: «dentro de un plazo máximo de DOS (2) días hábiles de recibida la misma».
    norma: "Acuerdo específico del Chaco 2025, cl. 8",
    plazoDeAviso: "2_dias_habiles",
    calendario: "habiles_administrativos",
    interpretacion: null,
  },
  {
    id: "garupa-encarnacion",
    nombre: "Acuerdo FEPASA–SOFSE–BCyL Garupá–Encarnación (CONVE-2022-76934032-APN-JG#SOFSE)",
    operador: "SOFSE",
    lineas: ["urquiza"],
    // Garupá–Encarnación cl. 10: «dentro de un plazo máximo de DOS (2) días hábiles».
    norma: "Acuerdo Garupá–Encarnación, cl. 10",
    plazoDeAviso: "2_dias_habiles",
    calendario: "habiles_administrativos",
    interpretacion: null,
  },
];

export const IDS_DE_CONVENIOS = CONVENIOS_DE_PASAJEROS.map((c) => c.id);

/** Demanda judicial o reclamo extrajudicial (Acuerdo Marco art. 7). */
export const TIPOS_DE_DEMANDA = ["demanda", "reclamo"] as const;
export type TipoDeDemanda = (typeof TIPOS_DE_DEMANDA)[number];

/** Medios fehacientes del aviso. */
export const MEDIOS_DE_AVISO = ["carta_documento", "nota_con_acuse", "correo_electronico", "gde"] as const;
export type MedioDeAviso = (typeof MEDIOS_DE_AVISO)[number];

type Error = { campo: string; mensaje: string };

const lleno = (valor: unknown): valor is string => typeof valor === "string" && valor.trim() !== "";
const esInstante = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const esHuella = (valor: unknown) => typeof valor === "string" && /^[0-9a-f]{64}$/.test(valor);

/** El convenio por su id; 422 si no está en el catálogo. */
export function convenioDe(id: string): ConvenioDePasajeros {
  const convenio = CONVENIOS_DE_PASAJEROS.find((c) => c.id === id);
  if (!convenio) {
    throw new ErrorDeDominio({
      codigo: "convenio-desconocido",
      titulo: "El convenio no está en el catálogo",
      errores: [{ campo: "convenio", mensaje: `«${id}» no es un convenio del anexo 4` }],
    });
  }
  return convenio;
}

/** REQ-SUC-028: el suceso con un tren de pasajeros se vincula a un convenio que rige en su línea. */
export function validarVinculoConConvenio(
  vinculo: { convenio: string; tren: string },
  suceso: { linea: string },
): { convenio: ConvenioDePasajeros; tren: string } {
  const convenio = convenioDe(vinculo.convenio);
  const errores: Error[] = [];
  if (!convenio.lineas.includes(suceso.linea)) {
    throw new ErrorDeDominio({
      codigo: "convenio-de-otra-linea",
      titulo: "El convenio no rige en la línea del suceso",
      errores: [{ campo: "convenio", mensaje: `${convenio.nombre} rige en ${convenio.lineas.join(", ")}` }],
    });
  }
  if (!lleno(vinculo.tren)) errores.push({ campo: "tren", mensaje: "Falta el tren de pasajeros" });
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "vinculo-invalido",
      titulo: "El vínculo con el convenio no es válido",
      errores,
    });
  }
  return { convenio, tren: vinculo.tren.trim() };
}

/** REQ-SUC-029: la demanda o el reclamo, recibido después del suceso y no en el futuro. */
export function validarDemanda(
  demanda: { tipo: TipoDeDemanda; referencia: string; recibidaEn: Date },
  contexto: { horaSuceso: Date; ahora: Date },
): void {
  const errores: Error[] = [];
  if (!TIPOS_DE_DEMANDA.includes(demanda.tipo)) errores.push({ campo: "tipo", mensaje: "Demanda o reclamo" });
  if (!lleno(demanda.referencia)) {
    errores.push({ campo: "referencia", mensaje: "Falta el número de expediente o de reclamo" });
  }
  if (!esInstante(demanda.recibidaEn)) errores.push({ campo: "recibidaEn", mensaje: "No es un instante válido" });
  else if (demanda.recibidaEn.getTime() < contexto.horaSuceso.getTime()) {
    errores.push({ campo: "recibidaEn", mensaje: "No puede ser anterior al suceso" });
  } else if (demanda.recibidaEn.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "recibidaEn", mensaje: "No puede ser futura" });
  }
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "demanda-invalida", titulo: "La demanda no es válida", errores });
  }
}

export type AvisoDeDemanda = {
  enviadoEn: Date;
  medio: MedioDeAviso;
  destinatario: string;
  /** La copia de lo recibido que va adjunta: nombre del archivo y su SHA-256. */
  copia: { nombre: string; huella: string };
  /** La constancia del envío fehaciente (número de carta documento, acuse, GDE) y su SHA-256. */
  constancia: { referencia: string; huella: string };
};

/**
 * REQ-SUC-029: el aviso cumple el reloj si salió por un medio fehaciente, con la copia de lo recibido adjunta y la
 * constancia del envío; nunca antes de recibir la demanda ni en el futuro.
 */
export function validarAvisoDeDemanda(aviso: AvisoDeDemanda, contexto: { recibidaEn: Date; ahora: Date }): void {
  const errores: Error[] = [];
  if (!esInstante(aviso.enviadoEn)) errores.push({ campo: "enviadoEn", mensaje: "No es un instante válido" });
  else if (aviso.enviadoEn.getTime() < contexto.recibidaEn.getTime()) {
    errores.push({ campo: "enviadoEn", mensaje: "No puede ser anterior a la recepción de la demanda" });
  } else if (aviso.enviadoEn.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "enviadoEn", mensaje: "No puede ser futuro" });
  }
  if (!MEDIOS_DE_AVISO.includes(aviso.medio)) errores.push({ campo: "medio", mensaje: "No es un medio fehaciente" });
  if (!lleno(aviso.destinatario)) errores.push({ campo: "destinatario", mensaje: "Falta a quién se avisó" });
  if (!lleno(aviso.copia?.nombre)) errores.push({ campo: "copia.nombre", mensaje: "Falta la copia de lo recibido" });
  if (!esHuella(aviso.copia?.huella)) errores.push({ campo: "copia.huella", mensaje: "No es un SHA-256" });
  if (!lleno(aviso.constancia?.referencia)) {
    errores.push({ campo: "constancia.referencia", mensaje: "Falta la constancia del envío" });
  }
  if (!esHuella(aviso.constancia?.huella)) errores.push({ campo: "constancia.huella", mensaje: "No es un SHA-256" });
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "aviso-de-demanda-invalido",
      titulo: "El aviso de la demanda no es válido",
      detalle: "El aviso se cumple enviado por un medio fehaciente, con copia adjunta y constancia",
      errores,
    });
  }
}

// --- Estadística por convenio (REQ-SUC-028; Acuerdo Marco art. 8) ---------------------------------------------------

/** Un suceso vinculado, con lo que suma a la estadística. */
export type FilaDeEstadistica = {
  convenio: string;
  clase: Clase;
  gravedad: Gravedad;
  victimasFatales: number;
  heridosGraves: number;
  heridosLeves: number;
  demandas: number;
  demandasAvisadas: number;
  demandasAvisadasEnPlazo: number;
};

export type SumaDeEstadistica = {
  sucesos: number;
  accidentes: number;
  incidentes: number;
  porGravedad: Record<Gravedad, number>;
  victimasFatales: number;
  heridosGraves: number;
  heridosLeves: number;
  demandas: number;
  demandasAvisadas: number;
  demandasAvisadasEnPlazo: number;
};

export type EstadisticaPorConvenio = {
  convenios: (SumaDeEstadistica & { convenio: string; nombre: string })[];
  total: SumaDeEstadistica;
};

const vacia = (): SumaDeEstadistica => ({
  sucesos: 0,
  accidentes: 0,
  incidentes: 0,
  porGravedad: { accidente_grave: 0, accidente_leve: 0, incidente_grave: 0, incidente: 0 },
  victimasFatales: 0,
  heridosGraves: 0,
  heridosLeves: 0,
  demandas: 0,
  demandasAvisadas: 0,
  demandasAvisadasEnPlazo: 0,
});

function sumar(suma: SumaDeEstadistica, f: FilaDeEstadistica): void {
  suma.sucesos += 1;
  if (f.clase === "accidente") suma.accidentes += 1;
  else suma.incidentes += 1;
  suma.porGravedad[f.gravedad] += 1;
  suma.victimasFatales += f.victimasFatales;
  suma.heridosGraves += f.heridosGraves;
  suma.heridosLeves += f.heridosLeves;
  suma.demandas += f.demandas;
  suma.demandasAvisadas += f.demandasAvisadas;
  suma.demandasAvisadasEnPlazo += f.demandasAvisadasEnPlazo;
}

/**
 * Acuerdo Marco art. 8: la estadística de los eventos dañosos con trenes de pasajeros, por convenio. Todos los
 * convenios del catálogo, en su orden, aunque no tengan sucesos: con las mismas filas sale siempre lo mismo.
 */
export function estadisticaPorConvenio(filas: readonly FilaDeEstadistica[]): EstadisticaPorConvenio {
  const porConvenio = new Map(CONVENIOS_DE_PASAJEROS.map((c) => [c.id, vacia()]));
  const total = vacia();
  for (const f of filas) {
    const suma = porConvenio.get(f.convenio);
    if (!suma) convenioDe(f.convenio);
    else sumar(suma, f);
    sumar(total, f);
  }
  return {
    convenios: CONVENIOS_DE_PASAJEROS.map((c) => ({
      convenio: c.id,
      nombre: c.nombre,
      ...(porConvenio.get(c.id) as SumaDeEstadistica),
    })),
    total,
  };
}
