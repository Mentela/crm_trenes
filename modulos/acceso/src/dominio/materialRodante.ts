// Material rodante de los operadores (REQ-ACC-021; técnico 5.4.3.1, 5.6.3 inc. 4 y 6, y 27.8.2): qué le falta a una unidad
// para circular, y por lo tanto a la formación que la lleva. Funciones puras, con la fecha inyectada.
import { type CausaDeFalta, type EvidenciaEvaluada, type Situacion, situacionDe } from "./fiscalizacion.ts";
import type { ErrorDeCampo } from "./operadores.ts";

export const TIPOS_DE_UNIDAD = ["locomotora", "vagon", "coche", "otro"] as const;
export type TipoDeUnidad = (typeof TIPOS_DE_UNIDAD)[number];

/** Lo que se acredita de cada unidad con una evidencia. */
export const CONDICIONES_DE_LA_UNIDAD = {
  habilitacion: "Habilitación según el marco regulatorio",
  "certificacion-tecnica": "Certificación técnica de un profesional matriculado",
  "equipo-compatible": "Comunicación, posicionamiento y registrador de eventos compatibles con los del concesionario",
} as const;
export type CondicionDeLaUnidad = keyof typeof CONDICIONES_DE_LA_UNIDAD;

export const CAUSAS_DE_FALTA_DE_LA_UNIDAD = [
  "sin-evidencia",
  "vencida",
  "revocada",
  "incompatible",
  "sin-medicion",
  "sin-minimo-configurado",
  "bajo-el-minimo",
  "sin-registrar",
] as const satisfies readonly (Exclude<CausaDeFalta, "sin-confirmar"> | string)[];

export type FaltaDeLaUnidad = {
  condicion: CondicionDeLaUnidad | "rueda" | "unidad";
  causa: (typeof CAUSAS_DE_FALTA_DE_LA_UNIDAD)[number];
};

export type UnidadEvaluada<E> = { faltas: FaltaDeLaUnidad[]; condiciones: Record<CondicionDeLaUnidad, Situacion<E>> };

/**
 * Técnico 5.4.3.1, 5.6.3 inc. 4 y 6, y 27.8.2. La compatibilidad es la última que informó STC; mientras no informe ninguna,
 * la que el concesionario aceptó a mano. Si el concesionario la revocó después de esa verificación, falta hasta que STC verifique
 * de nuevo: es más nuevo que lo que dijo STC. Sin un mínimo de rueda configurado para el tipo no se puede decir que cumple.
 * Interpretación: validar con el asesor. El técnico 5.6.3 inc. 6 pide el equipo al material rodante sin distinguir: se le
 * exige a toda unidad, también a la remolcada.
 */
export function evaluarUnidad<E extends EvidenciaEvaluada>(
  unidad: {
    evidencias: readonly E[];
    /** Lo último que dijo STC y de cuándo es; `null`, todavía nada. */
    stc: { compatible: boolean; en: Date } | null;
    diametroMm: number | null;
    minimoMm: number | null;
  },
  hoy: string,
): UnidadEvaluada<E> {
  const de = (condicion: CondicionDeLaUnidad) =>
    situacionDe(
      unidad.evidencias.filter((e) => e.condicion === condicion),
      hoy,
    );
  const condiciones = {
    habilitacion: de("habilitacion"),
    "certificacion-tecnica": de("certificacion-tecnica"),
    "equipo-compatible": de("equipo-compatible"),
  };
  const faltas: FaltaDeLaUnidad[] = [];
  for (const condicion of Object.keys(condiciones) as CondicionDeLaUnidad[]) {
    if (condicion === "equipo-compatible" && unidad.stc !== null) {
      const { compatible, en } = unidad.stc;
      const revocada = unidad.evidencias.some(
        (e) => e.condicion === condicion && e.revocadaEn !== null && e.revocadaEn >= en,
      );
      if (!compatible) faltas.push({ condicion, causa: "incompatible" });
      else if (revocada) faltas.push({ condicion, causa: "revocada" });
      continue;
    }
    const { causa } = condiciones[condicion];
    if (causa) faltas.push({ condicion, causa });
  }
  if (unidad.diametroMm === null) faltas.push({ condicion: "rueda", causa: "sin-medicion" });
  else if (unidad.minimoMm === null) faltas.push({ condicion: "rueda", causa: "sin-minimo-configurado" });
  else if (unidad.diametroMm < unidad.minimoMm) faltas.push({ condicion: "rueda", causa: "bajo-el-minimo" });
  return { faltas, condiciones };
}

/** Una formación es apta solo si todas sus unidades están registradas y a ninguna le falta nada (REQ-ACC-021). */
export const formacionApta = (unidades: readonly { faltas: readonly FaltaDeLaUnidad[] }[]) =>
  unidades.length > 0 && unidades.every(({ faltas }) => faltas.length === 0);

/** Con la que se cruzan la unidad y lo que informa STC: sin espacios alrededor y en mayúsculas. */
export const normalizarIdentificacion = (texto: string) => texto.trim().toUpperCase();

/** El máximo de una columna `integer`. */
const TARA_MAXIMA_KG = 2_147_483_647;
/** El máximo de una columna `numeric(5, 1)`. */
const DIAMETRO_MAXIMO_MM = 9999.9;

export const errorDeTara = (kg: number): ErrorDeCampo[] =>
  Number.isInteger(kg) && kg > 0 && kg <= TARA_MAXIMA_KG
    ? []
    : [{ campo: "taraKg", mensaje: `Kilos enteros, de 1 a ${TARA_MAXIMA_KG}` }];

export const errorDeDiametro = (mm: number, campo: string): ErrorDeCampo[] =>
  mm > 0 && mm <= DIAMETRO_MAXIMO_MM && Math.round(mm * 10) / 10 === mm
    ? []
    : [{ campo, mensaje: `Milímetros, mayor que 0 y hasta ${DIAMETRO_MAXIMO_MM}, con un decimal como máximo` }];

export const errorDeIdentificacion = (texto: string): ErrorDeCampo[] =>
  /^[A-Z0-9][A-Z0-9 ./-]*$/.test(texto) && texto.length <= 40
    ? []
    : [{ campo: "identificacion", mensaje: "Hasta 40 letras sin acento, números, espacios, puntos, barras o guiones" }];

/** Lo que acceso lee de `stc.terminal.compatibilidad`. STC puede mandar más campos. */
export type CompatibilidadDeStc = {
  operadorEmpresaId: string;
  locomotora: string;
  identificador: string;
  version: string;
  compatible: boolean;
  verificadaEn: Date;
};

/** Lo que se le admite al reloj de STC de adelanto respecto del nuestro. Más que eso es una fecha futura. */
export const ADELANTO_TOLERADO_MS = 5 * 60 * 1000;

export const EVENTO_COMPATIBILIDAD_DE_STC = "stc.terminal.compatibilidad";

/** Lector tolerante (ADR 0009 §3). Devuelve los campos que no sirven, sin su valor. */
export function leerCompatibilidadDeStc(
  datos: Record<string, unknown>,
): { leida: CompatibilidadDeStc } | { invalidos: string[] } {
  const texto = (campo: string) => {
    const valor = datos[campo];
    return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
  };
  const instante = texto("ultimaVerificacion");
  const verificadaEn =
    instante !== null && /^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/.test(instante) && new Date(instante);
  const [operadorEmpresaId, locomotora, identificador, version] = [
    "operador",
    "locomotora",
    "identificador",
    "version",
  ].map(texto);
  const { compatible } = datos;
  if (
    operadorEmpresaId &&
    locomotora &&
    identificador &&
    version &&
    typeof compatible === "boolean" &&
    verificadaEn &&
    !Number.isNaN(verificadaEn.getTime())
  ) {
    return {
      leida: {
        operadorEmpresaId,
        locomotora: normalizarIdentificacion(locomotora),
        identificador,
        version,
        compatible,
        verificadaEn,
      },
    };
  }
  return {
    invalidos: [
      ...(operadorEmpresaId ? [] : ["operador"]),
      ...(locomotora ? [] : ["locomotora"]),
      ...(identificador ? [] : ["identificador"]),
      ...(version ? [] : ["version"]),
      ...(typeof compatible === "boolean" ? [] : ["compatible"]),
      ...(verificadaEn && !Number.isNaN(verificadaEn.getTime()) ? [] : ["ultimaVerificacion"]),
    ],
  };
}
