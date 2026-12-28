// Reglas puras del acta del inventario inicial cargada después de congelarlo (REQ-BIE-006; ADR 0017, opción A + D).
//
// Contrato 5.4.2 y 6.1: el Acta de TdP va acompañada del inventario «firmado por representantes de ambas Partes», sin
// decir qué tipo de firma (hallazgo C-121). ADR 0017 (A): el acta se firma fuera del sistema, como la firmen las partes,
// con la huella SHA-256 del contenido congelado impresa; el sistema guarda el PDF del acta y la «constancia de quién
// firmó según el acta» (parte, representante y cargo que figuran en el PDF). No afirma que nadie haya firmado en el
// sistema: eso lo verifica una persona mirando el PDF.
//
// ADR 0017 (D) y contrato 34.3: la huella del contenido y la del PDF se comunican por medio fehaciente (carta documento,
// nota con cargo o correo electrónico) a la CNRT, al Concedente y a BCyL, con la constancia de envío o recepción.
import { type ErrorDeCampo, fechaValida } from "./bienes.ts";
import { esParte, PARTES_DEL_ACTA, type ParteDelActa, texto } from "./lineaDeBase.ts";
import { esTextoGuardable, faltasDeLaPersona } from "./textosEnLaAuditoria.ts";

/** La constancia de quién firmó según el acta, por parte: lo que figura en el PDF, tal como lo carga una persona. */
export type ConstanciaDeParte = {
  parte: ParteDelActa;
  /** Nombre del representante que figura en el acta; el documento va aparte. */
  representante: string;
  /** Cargo o poder con que figura en el acta. */
  cargo: string;
  /** AAAA-MM-DD que figura en el acta junto a la parte: no antes del acta ni futura. */
  fecha: string;
  /** T1-499: el documento con que figura, si se carga. Dato personal: va a la tabla reservada (Ley 25.326). */
  documento?: string;
};

/**
 * La constancia como queda en el acta y en la auditoría: nombre, cargo y a quién representa y, si se cargó el documento, el
 * id con que está en `bienes.textos_de_la_auditoria`. Las cargadas antes de T1-499 no llevan el id.
 */
export type ConstanciaGuardada = Omit<ConstanciaDeParte, "documento"> & { documentoId?: string };

export type EntradaDeConstancias = {
  constancias?:
    | {
        parte?: string | null;
        representante?: string | null;
        documento?: string | null;
        cargo?: string | null;
        fecha?: string | null;
      }[]
    | null;
};

/**
 * Valida la constancia de quién firmó según el acta: una por cada parte del contrato 5.4.2 (concesionario, Concedente y
 * BCyL), con representante, cargo y fecha (no antes del acta ni futura) y, si se carga, su documento. El nombre y el cargo
 * quedan en claro en la auditoría: no llevan documento, teléfono ni correo (T1-499; Ley 25.326). Devuelve las constancias
 * válidas y todas las faltas, para juntarlas con las del PDF en un solo 422.
 */
export function validarConstancias(
  entrada: EntradaDeConstancias,
  fechaDelActa: string,
  hoy: string,
): { constancias: ConstanciaDeParte[]; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  const constancias: ConstanciaDeParte[] = [];
  const vistas = new Set<string>();
  (entrada.constancias ?? []).forEach((constancia, i) => {
    const campo = (nombre: string) => `constancias/${i}/${nombre}`;
    const parte = constancia.parte ?? "";
    if (!esParte(parte)) {
      errores.push({ campo: campo("parte"), mensaje: `Una de: ${PARTES_DEL_ACTA.join(", ")} (contrato 5.4.2)` });
    } else if (vistas.has(parte)) {
      errores.push({ campo: campo("parte"), mensaje: "Una sola constancia por parte" });
    }
    vistas.add(parte);
    const representante = texto(constancia.representante);
    if (representante === null || representante.length > 300) {
      errores.push({
        campo: campo("representante"),
        mensaje: "Nombre del representante que figura en el acta, hasta 300 caracteres; el documento va en `documento`",
      });
    }
    const documento = texto(constancia.documento);
    if (documento !== null && (documento.length > 100 || !esTextoGuardable(documento))) {
      errores.push({ campo: campo("documento"), mensaje: "Documento del representante, hasta 100 caracteres" });
    }
    const cargo = texto(constancia.cargo);
    if (cargo === null || cargo.length > 300) {
      errores.push({ campo: campo("cargo"), mensaje: "Cargo o poder que figura en el acta, hasta 300 caracteres" });
    }
    errores.push(
      ...faltasDeLaPersona({ nombre: representante, cargo }, { nombre: campo("representante"), cargo: campo("cargo") }),
    );
    const fecha = constancia.fecha ?? null;
    if (fecha === null || !fechaValida(fecha) || fecha > hoy) {
      errores.push({ campo: campo("fecha"), mensaje: "Fecha AAAA-MM-DD que figura en el acta, no futura" });
    } else if (fecha < fechaDelActa) {
      errores.push({ campo: campo("fecha"), mensaje: "La fecha que figura en el acta no puede ser anterior al acta" });
    }
    if (esParte(parte) && representante && cargo && fecha) {
      constancias.push({ parte, representante, cargo, fecha, ...(documento === null ? {} : { documento }) });
    }
  });
  for (const parte of PARTES_DEL_ACTA) {
    if (!vistas.has(parte)) {
      errores.push({ campo: `constancias/${parte}`, mensaje: "Falta la constancia de esta parte (contrato 5.4.2)" });
    }
  }
  return { constancias, errores };
}

/** Contrato 34.3: los medios fehacientes de comunicación entre las partes. */
export const MEDIOS_FEHACIENTES = ["carta_documento", "nota_con_cargo", "correo_electronico"] as const;

export type MedioFehaciente = (typeof MEDIOS_FEHACIENTES)[number];

/** ADR 0017 (D): a quién se comunica la huella del inventario y la del acta. */
export const DESTINATARIOS_DE_LA_HUELLA = ["cnrt", "concedente", "bcyl"] as const;

export type DestinatarioDeLaHuella = (typeof DESTINATARIOS_DE_LA_HUELLA)[number];

export type DatosDeLaComunicacion = {
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  /** AAAA-MM-DD del envío. */
  fechaDeEnvio: string;
};

export type EntradaDeComunicacion = {
  medio?: string | null;
  destinatarios?: (string | null)[] | null;
  fechaDeEnvio?: string | null;
};

const esMedio = (valor: string): valor is MedioFehaciente => (MEDIOS_FEHACIENTES as readonly string[]).includes(valor);
const esDestinatario = (valor: string): valor is DestinatarioDeLaHuella =>
  (DESTINATARIOS_DE_LA_HUELLA as readonly string[]).includes(valor);

/**
 * Valida la comunicación fehaciente de la huella (contrato 34.3): el medio, uno o más destinatarios sin repetir (CNRT,
 * Concedente, BCyL) y la fecha de envío (no antes del acta ni futura). Devuelve los datos y todas las faltas.
 */
export function validarComunicacion(
  entrada: EntradaDeComunicacion,
  fechaDelActa: string,
  hoy: string,
): { datos: DatosDeLaComunicacion | null; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  const medio = entrada.medio ?? "";
  if (!esMedio(medio)) {
    errores.push({ campo: "medio", mensaje: `Uno de: ${MEDIOS_FEHACIENTES.join(", ")} (contrato 34.3)` });
  }
  const destinatarios: DestinatarioDeLaHuella[] = [];
  (entrada.destinatarios ?? []).forEach((destinatario, i) => {
    const valor = destinatario ?? "";
    if (!esDestinatario(valor)) {
      errores.push({ campo: `destinatarios/${i}`, mensaje: `Uno de: ${DESTINATARIOS_DE_LA_HUELLA.join(", ")}` });
    } else if (destinatarios.includes(valor)) {
      errores.push({ campo: `destinatarios/${i}`, mensaje: "Sin repetir" });
    } else {
      destinatarios.push(valor);
    }
  });
  if ((entrada.destinatarios ?? []).length === 0) {
    errores.push({ campo: "destinatarios", mensaje: "Al menos uno: la CNRT, el Concedente o BCyL" });
  }
  const fechaDeEnvio = entrada.fechaDeEnvio ?? null;
  if (fechaDeEnvio === null || !fechaValida(fechaDeEnvio) || fechaDeEnvio > hoy) {
    errores.push({ campo: "fechaDeEnvio", mensaje: "Fecha AAAA-MM-DD del envío, no futura" });
  } else if (fechaDeEnvio < fechaDelActa) {
    errores.push({ campo: "fechaDeEnvio", mensaje: "La huella se comunica después del acta, no antes" });
  }
  if (errores.length > 0 || !esMedio(medio) || fechaDeEnvio === null) return { datos: null, errores };
  return { datos: { medio, destinatarios, fechaDeEnvio }, errores };
}

/** A quién falta comunicarle la huella, dadas las comunicaciones registradas. */
export function faltaComunicarA(
  comunicaciones: readonly { destinatarios: readonly string[] }[],
): DestinatarioDeLaHuella[] {
  const comunicados = new Set(comunicaciones.flatMap((c) => c.destinatarios));
  return DESTINATARIOS_DE_LA_HUELLA.filter((d) => !comunicados.has(d));
}
