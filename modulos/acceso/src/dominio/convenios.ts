// Convenios de circulación (REQ-ACC-005). Contrato 7.2.5.1: la relación con cada operador se instrumenta en un
// convenio de circulación; técnico 5.4.2.1: se firma dentro de los 60 días desde que se aprueba la solicitud de acceso.
// Técnico 2.1.1.8 y 5.4.2.3: el convenio regula el acceso, los estándares de seguridad y mantenimiento, el peaje y la
// resolución de conflictos. Contrato 5.2.2 inc. 4 y 5.2.4: los convenios se firman antes de la TdP y rigen desde ella.
import { crearReloj, type EstadoReloj, evaluarReloj, fechaCivilAR, finDelDiaAR, type RelojDePlazo } from "@crm/plazos";
import { type ErrorDeCampo, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "./operadores.ts";

/** Técnico 5.4.2.1: 60 días corridos desde la aprobación de la solicitud. */
export const DIAS_PARA_FIRMAR_EL_CONVENIO = 60;

/** Técnico 2.1.1.8 y 5.4.2.3: el contenido mínimo del convenio de circulación. */
export const CLAUSULAS_OBLIGATORIAS = ["acceso", "seguridadYMantenimiento", "peaje", "resolucionDeConflictos"] as const;

export type Clausula = (typeof CLAUSULAS_OBLIGATORIAS)[number];

const NOMBRES_DE_CLAUSULA: Record<Clausula, string> = {
  acceso: "acceso a la red",
  seguridadYMantenimiento: "estándares de seguridad y mantenimiento",
  peaje: "peaje",
  resolucionDeConflictos: "resolución de conflictos",
};

export type DatosDeConvenio = {
  /** `AAAA-MM-DD` de la firma de cada parte. */
  firmadoPorOperadorEl: string;
  firmadoPorConcesionarioEl: string;
  /** Referencia y síntesis de cada cláusula obligatoria. */
  clausulas: Record<Clausula, string>;
  /** Id de la versión del convenio modelo que usa (REQ-ACC-003); el caso de uso comprueba que exista. */
  modeloVersionId: string;
};

/**
 * Reloj de la firma del convenio: corre desde la aprobación de la solicitud y vence al final del día 60 (días
 * corridos, hora argentina). Lo cumple la firma de la segunda parte: el reloj se da por cumplido al final del día de
 * esa firma, así un convenio firmado el día 60 queda a tiempo y uno del día 61, tarde.
 */
export function relojDelConvenio(aprobadaEn: Date, firmadoEl: string | null): RelojDePlazo {
  const cumplido = firmadoEl === null ? null : finDelDiaAR(firmadoEl);
  return crearReloj({
    inicio: aprobadaEn,
    plazo: { unidad: "dias_corridos", cantidad: DIAS_PARA_FIRMAR_EL_CONVENIO },
    cumplidoEn: cumplido && cumplido.getTime() < aprobadaEn.getTime() ? aprobadaEn : cumplido,
  });
}

export type PlazoDelConvenio = {
  inicio: string;
  /** `AAAA-MM-DD`: último día para firmar. */
  venceEl: string;
  estado: EstadoReloj;
  /** `AAAA-MM-DD` de la firma que lo cumplió, o `null`. */
  cumplidoEl: string | null;
  /** Solo para un reloj cumplido: si la firma fue dentro de los 60 días. */
  aTiempo: boolean | null;
};

export function estadoDelPlazo(reloj: RelojDePlazo, ahora: Date): PlazoDelConvenio {
  const evaluacion = evaluarReloj(reloj, ahora);
  return {
    inicio: reloj.inicio.toISOString(),
    venceEl: fechaCivilAR(reloj.vencimiento),
    estado: evaluacion.estado,
    cumplidoEl: reloj.cumplidoEn ? fechaCivilAR(reloj.cumplidoEn) : null,
    aTiempo: evaluacion.aTiempo,
  };
}

/** El convenio queda firmado cuando firma la segunda parte (las fechas `AAAA-MM-DD` se ordenan como texto). */
export const fechaDeFirma = (datos: Pick<DatosDeConvenio, "firmadoPorOperadorEl" | "firmadoPorConcesionarioEl">) =>
  [datos.firmadoPorOperadorEl, datos.firmadoPorConcesionarioEl].sort()[1] as string;

/** Contrato 5.2.2 inc. 4 y 5.2.4: un convenio firmado en la transición rige desde la TdP; si no, desde su firma. */
export function vigenteDesde(firmadoEl: string, tomaDePosesion: Date): string {
  const tdp = fechaCivilAR(tomaDePosesion);
  return firmadoEl < tdp ? tdp : firmadoEl;
}

/** Faltas del registro de un convenio (REQ-ACC-005), todas juntas. `hoy` es la fecha argentina del registro. */
export function erroresDeConvenio(datos: DatosDeConvenio, contexto: { aprobadaEn: Date; hoy: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const aprobadaEl = fechaCivilAR(contexto.aprobadaEn);
  for (const [campo, parte] of [
    ["firmadoPorOperadorEl", "el operador"],
    ["firmadoPorConcesionarioEl", "el concesionario"],
  ] as const) {
    const fecha = datos[campo];
    if (!fechaValida(fecha)) {
      errores.push({ campo, mensaje: `Fecha de la firma de ${parte} como AAAA-MM-DD: lo firman las dos partes` });
    } else if (fecha < aprobadaEl) {
      errores.push({ campo, mensaje: `La firma de ${parte} no es anterior a la aprobación de la solicitud` });
    } else if (fecha > contexto.hoy) {
      errores.push({ campo, mensaje: `La firma de ${parte} no es posterior a hoy` });
    }
  }
  for (const clausula of CLAUSULAS_OBLIGATORIAS) {
    const texto = datos.clausulas[clausula] ?? "";
    if (texto.trim() === "" || texto.length > LARGO_MAXIMO_DE_TEXTO) {
      errores.push({
        campo: `clausulas.${clausula}`,
        mensaje: `Cláusula de ${NOMBRES_DE_CLAUSULA[clausula]} (técnico 2.1.1.8 y 5.4.2.3)`,
      });
    }
  }
  if (datos.modeloVersionId.trim() === "" || datos.modeloVersionId.length > 100) {
    errores.push({ campo: "modeloVersionId", mensaje: "Versión del convenio modelo que usa (REQ-ACC-003)" });
  }
  return errores;
}
