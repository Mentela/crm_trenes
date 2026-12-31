// Gestión social de la concesión (REQ-AMB-012; contrato 19.1.1, 19.3.1 y 19.6.8, y 1.1.1.151: normas de desempeño de
// la IFC; anexo IV 5.5: 5.000 UP por infracción y 1.000 UP por día sin subsanar):
// - Reuniones con la comunidad, convenios y permisos de paso: fecha, ubicación (ramal y km), partes y documento (acta,
//   minuta, convenio o permiso) con huella. Un convenio o un permiso de paso con vencimiento avisa antes, como las
//   licencias (`vigencia` de documentos.ts).
// - Reclamos de la comunidad: recepción, ubicación, estado y respuesta fechada; sin respuesta pasado el plazo
//   configurado, alerta. El registro de reclamos sale de las normas de la IFC, que el contrato adopta sin detallar
//   («Interpretación: validar con el asesor»), como el plazo por omisión.
import type { ErrorDeCampo } from "./captura.ts";
import { AVISO_MAXIMO_DIAS, fechaValida, sumarDias, type Vigencia, vigencia } from "./documentos.ts";
import { faltaDeNumero, KM } from "./numeros.ts";

/** Contrato 19.6.8: convenios, permisos de paso, actas de reuniones y minutas. */
export const CLASES_DE_REGISTRO_SOCIAL = ["reunion", "convenio", "permiso_de_paso"] as const;
export type ClaseDeRegistroSocial = (typeof CLASES_DE_REGISTRO_SOCIAL)[number];

export const CLASES_DE_DOCUMENTO_SOCIAL = ["acta", "minuta", "convenio", "permiso"] as const;
export type ClaseDeDocumentoSocial = (typeof CLASES_DE_DOCUMENTO_SOCIAL)[number];

/** El documento que respalda cada registro: el acta o la minuta de la reunión, el convenio o el permiso firmados. */
export const DOCUMENTOS_POR_CLASE: Record<ClaseDeRegistroSocial, readonly ClaseDeDocumentoSocial[]> = {
  reunion: ["acta", "minuta"],
  convenio: ["convenio"],
  permiso_de_paso: ["permiso", "convenio"],
};

/** Solo un convenio o un permiso de paso tiene vencimiento. */
export const CLASES_CON_VENCIMIENTO: readonly ClaseDeRegistroSocial[] = ["convenio", "permiso_de_paso"];

export const ESTADOS_DE_RECLAMO = ["recibido", "en_tratamiento", "respondido", "cerrado"] as const;
export type EstadoDeReclamo = (typeof ESTADOS_DE_RECLAMO)[number];

/** Estados en los que el reclamo todavía espera su respuesta. */
export const ESTADOS_SIN_RESPUESTA: readonly EstadoDeReclamo[] = ["recibido", "en_tratamiento"];

export const CANALES_DE_RECLAMO = ["presencial", "telefono", "correo", "nota", "redes_sociales", "otro"] as const;
export type CanalDeReclamo = (typeof CANALES_DE_RECLAMO)[number];

/** Plazo de respuesta de un reclamo si la app no configura otro: 15 días corridos. Interpretación: validar con el asesor. */
export const PLAZO_DE_RESPUESTA_POR_DEFECTO_DIAS = 15;
export const PLAZO_DE_RESPUESTA_MAXIMO_DIAS = 365;

export const LARGO_MAXIMO_DE_NOMBRE = 200;
export const LARGO_MAXIMO_DE_TEXTO = 4000;
export const MAXIMO_DE_PARTES = 30;

const incluido = <T extends string>(lista: readonly T[], valor: string): valor is T =>
  (lista as readonly string[]).includes(valor);

function erroresDeTexto(valor: string, campo: string, largo: number, falta: string, errores: ErrorDeCampo[]) {
  const texto = valor.trim();
  if (texto === "") errores.push({ campo, mensaje: falta });
  else if (texto.length > largo) errores.push({ campo, mensaje: `Hasta ${largo} caracteres` });
}

function erroresDeFecha(fecha: string, campo: string, hoy: string, que: string, errores: ErrorDeCampo[]) {
  if (!fechaValida(fecha)) errores.push({ campo, mensaje: `Fecha ${que} como AAAA-MM-DD` });
  else if (fecha > hoy) errores.push({ campo, mensaje: `La fecha ${que} no puede ser futura` });
}

const erroresDeKm = (km: number, errores: ErrorDeCampo[]) => {
  const mensaje = faltaDeNumero(km, KM);
  if (mensaje) errores.push({ campo: "km", mensaje });
};

export type DatosDeRegistroSocial = {
  clase: ClaseDeRegistroSocial;
  /** `AAAA-MM-DD`: el día de la reunión o de la firma. */
  fecha: string;
  linea: string;
  ramal: string;
  km: number;
  /** Quiénes participan o firman: la comunidad, el municipio, el propietario lindero, la concesionaria. */
  partes: string[];
  asunto: string;
  /** Último día en que rige un convenio o un permiso de paso; `null` si no vence (o en una reunión). */
  venceEl: string | null;
  avisoDiasAntes: number;
};

/** Faltas de una reunión, un convenio o un permiso de paso (REQ-AMB-012), con la clase del documento si viene. */
export function erroresDeRegistroSocial(
  datos: DatosDeRegistroSocial,
  contexto: { hoy: string; documento?: string },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!incluido(CLASES_DE_REGISTRO_SOCIAL, datos.clase)) {
    errores.push({ campo: "clase", mensaje: `Una de: ${CLASES_DE_REGISTRO_SOCIAL.join(", ")}` });
  }
  erroresDeFecha(datos.fecha, "fecha", contexto.hoy, "de la reunión o la firma", errores);
  erroresDeKm(datos.km, errores);
  if (datos.partes.length === 0) errores.push({ campo: "partes", mensaje: "Al menos una parte" });
  else if (datos.partes.length > MAXIMO_DE_PARTES) {
    errores.push({ campo: "partes", mensaje: `Hasta ${MAXIMO_DE_PARTES} partes` });
  }
  datos.partes.forEach((parte, i) => {
    erroresDeTexto(parte, `partes[${i}]`, LARGO_MAXIMO_DE_NOMBRE, "Indicá la parte", errores);
  });
  const claves = datos.partes.map((p) => p.trim().toLocaleLowerCase("es")).filter((p) => p !== "");
  if (new Set(claves).size !== claves.length) errores.push({ campo: "partes", mensaje: "Sin partes repetidas" });
  erroresDeTexto(datos.asunto, "asunto", LARGO_MAXIMO_DE_TEXTO, "Indicá el asunto", errores);
  if (datos.venceEl !== null) {
    if (!CLASES_CON_VENCIMIENTO.includes(datos.clase)) {
      errores.push({ campo: "venceEl", mensaje: "Solo un convenio o un permiso de paso vence" });
    } else if (!fechaValida(datos.venceEl)) {
      errores.push({ campo: "venceEl", mensaje: "Vencimiento como AAAA-MM-DD" });
    } else if (fechaValida(datos.fecha) && datos.venceEl <= datos.fecha) {
      errores.push({ campo: "venceEl", mensaje: "El vencimiento es posterior a la firma" });
    }
  }
  if (!Number.isInteger(datos.avisoDiasAntes) || datos.avisoDiasAntes < 0 || datos.avisoDiasAntes > AVISO_MAXIMO_DIAS) {
    errores.push({ campo: "avisoDiasAntes", mensaje: `Entre 0 y ${AVISO_MAXIMO_DIAS} días` });
  }
  if (contexto.documento !== undefined && incluido(CLASES_DE_REGISTRO_SOCIAL, datos.clase)) {
    const permitidas = DOCUMENTOS_POR_CLASE[datos.clase];
    if (!incluido(permitidas, contexto.documento)) {
      errores.push({ campo: "documento.clase", mensaje: `Uno de: ${permitidas.join(", ")}` });
    }
  }
  return errores;
}

/** Vigencia a hoy de un convenio o permiso de paso con vencimiento; `null` si no vence. */
export const vigenciaDelRegistro = (
  registro: { venceEl: string | null; avisoDiasAntes: number },
  hoy: string,
): Vigencia | null =>
  registro.venceEl === null
    ? null
    : vigencia({ venceEl: registro.venceEl, avisoDiasAntes: registro.avisoDiasAntes }, hoy);

export type DatosDeReclamo = {
  /** `AAAA-MM-DD`: el día en que se recibió. */
  recibidoEl: string;
  linea: string;
  ramal: string;
  km: number;
  /** Quién reclama: una persona, un grupo de vecinos o una organización. */
  reclamante: string;
  contacto: string | null;
  canal: CanalDeReclamo;
  descripcion: string;
};

/** Faltas de un reclamo de la comunidad (REQ-AMB-012). */
export function erroresDeReclamo(datos: DatosDeReclamo, contexto: { hoy: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeFecha(datos.recibidoEl, "recibidoEl", contexto.hoy, "de recepción", errores);
  erroresDeKm(datos.km, errores);
  erroresDeTexto(datos.reclamante, "reclamante", LARGO_MAXIMO_DE_NOMBRE, "Indicá quién reclama", errores);
  if ((datos.contacto ?? "").trim().length > LARGO_MAXIMO_DE_NOMBRE) {
    errores.push({ campo: "contacto", mensaje: `Hasta ${LARGO_MAXIMO_DE_NOMBRE} caracteres` });
  }
  if (!incluido(CANALES_DE_RECLAMO, datos.canal)) {
    errores.push({ campo: "canal", mensaje: `Uno de: ${CANALES_DE_RECLAMO.join(", ")}` });
  }
  erroresDeTexto(datos.descripcion, "descripcion", LARGO_MAXIMO_DE_TEXTO, "Describí el reclamo", errores);
  return errores;
}

/** Último día para responder: la recepción más el plazo configurado, en días corridos. */
export const responderAntesDel = (recibidoEl: string, plazoDias: number): string => sumarDias(recibidoEl, plazoDias);

/** IFC, ND 1: un reclamo sin respuesta pasado su plazo genera la alerta (desde el día siguiente al último). */
export const reclamoSinRespuestaVencido = (
  reclamo: { estado: EstadoDeReclamo; responderAntesDel: string },
  hoy: string,
): boolean => ESTADOS_SIN_RESPUESTA.includes(reclamo.estado) && hoy > reclamo.responderAntesDel;

/** Faltas de la respuesta: texto y fecha, no anterior a la recepción ni futura. */
export function erroresDeRespuesta(
  respuesta: { respuesta: string; respondidoEl: string },
  contexto: { recibidoEl: string; hoy: string },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeTexto(respuesta.respuesta, "respuesta", LARGO_MAXIMO_DE_TEXTO, "Escribí la respuesta", errores);
  erroresDeFecha(respuesta.respondidoEl, "respondidoEl", contexto.hoy, "de la respuesta", errores);
  if (fechaValida(respuesta.respondidoEl) && respuesta.respondidoEl < contexto.recibidoEl) {
    errores.push({ campo: "respondidoEl", mensaje: "La respuesta no puede ser anterior a la recepción" });
  }
  return errores;
}

/**
 * Transiciones a mano del estado: «recibido» → «en tratamiento» y «respondido» → «cerrado». A «respondido» solo se llega
 * con la respuesta (`POST …/respuesta`); lo cerrado no vuelve.
 */
export function transicionDeReclamo(actual: EstadoDeReclamo, pedido: EstadoDeReclamo): boolean {
  if (actual === "recibido") return pedido === "en_tratamiento";
  if (actual === "respondido") return pedido === "cerrado";
  return false;
}
