// Incidentes ambientales que nacen de los sucesos (REQ-AMB-010). Técnico 2.1.1.1 inc. 5: los incendios y derrames son
// un tipo de accidente; SO-001 III.1.3: el accidente grave puede incluir daño ambiental grave; Disposiciones de Seguridad
// Operativa X.3.5: los derrames se avisan de inmediato a Seguridad del Trabajo; contrato 8.9.3 inc. 7: los incidentes
// ambientales van al informe mensual de obra. Que el incidente nazca del evento del suceso es un diseño propio, no del
// pliego («Interpretación: validar con el asesor»).
//
// El evento lo publica el módulo de sucesos (`sucesos.suceso-registrado` y `sucesos.suceso-actualizado`, versión 1,
// documentados en `modulos/sucesos/SPEC.md`). Ambiente no importa `@crm/sucesos`: lo lee con este esquema propio, que
// tolera campos de más (ADR 0009 §3).
import type { ErrorDeCampo } from "./captura.ts";
import { type EvidenciaPropuesta, erroresDeEvidencias, LARGO_MAXIMO_DE_TEXTO } from "./inspecciones.ts";
import { fechaArgentina } from "./lineaDeBase.ts";
import { fechaValida } from "./remediacion.ts";

/** Los eventos de sucesos que pueden abrir un incidente, con la versión que este lector entiende. */
export const EVENTOS_DE_SUCESOS_QUE_ABREN = ["sucesos.suceso-registrado", "sucesos.suceso-actualizado"] as const;
export const VERSION_DEL_EVENTO_DE_SUCESOS = 1;

/**
 * Por qué se abrió el incidente: las marcas del suceso (incendio, derrame, daño ambiental) o, sin marca, su tipo
 * «incendios y derrames» (técnico 2.1.1.1 inc. 5), que no dice cuál de los dos fue.
 */
export const ORIGENES_DE_INCIDENTE = ["incendio", "derrame", "dano_ambiental", "incendio_o_derrame"] as const;
export type OrigenDeIncidente = (typeof ORIGENES_DE_INCIDENTE)[number];

export const ESTADOS_DE_INCIDENTE = ["abierto", "cerrado"] as const;
export type EstadoDeIncidente = (typeof ESTADOS_DE_INCIDENTE)[number];

/** Escala de la evaluación del impacto. El pliego no fija una: «Interpretación: validar con el asesor». */
export const MAGNITUDES_DE_IMPACTO = ["baja", "media", "alta"] as const;
export type MagnitudDeImpacto = (typeof MAGNITUDES_DE_IMPACTO)[number];

/** Componentes del ambiente que el incidente afecta. */
export const COMPONENTES_AFECTADOS = ["suelo", "agua", "aire", "flora_y_fauna", "comunidad", "patrimonio"] as const;
export type ComponenteAfectado = (typeof COMPONENTES_AFECTADOS)[number];

/** Por dónde se avisó a Seguridad del Trabajo. */
export const MEDIOS_DE_AVISO = ["telefono", "correo", "radio", "nota", "presencial"] as const;
export type MedioDeAviso = (typeof MEDIOS_DE_AVISO)[number];

export const LARGO_MAXIMO_DEL_RESPONSABLE = 200;
export const LARGO_MAXIMO_DE_LA_CONSTANCIA = 1000;

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;

/** Lo que ambiente necesita del suceso. */
export type SucesoAmbiental = {
  sucesoId: string;
  numero: string;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
  /** ISO 8601 en UTC. */
  horaSuceso: string;
  origenes: OrigenDeIncidente[];
};

type Marcas = { incendio?: unknown; derrame?: unknown; danoAmbiental?: unknown };

/**
 * REQ-AMB-010: un suceso de tipo incendio o derrame, o marcado con incendio, derrame o daño ambiental, abre un incidente.
 * Devuelve los orígenes (vacío si el suceso no tiene nada ambiental).
 */
export function origenesDelSuceso(suceso: { categoria?: unknown; marcas?: unknown }): OrigenDeIncidente[] {
  const marcas = (typeof suceso.marcas === "object" && suceso.marcas !== null ? suceso.marcas : {}) as Marcas;
  const origenes: OrigenDeIncidente[] = [];
  if (marcas.incendio === true) origenes.push("incendio");
  if (marcas.derrame === true) origenes.push("derrame");
  if (marcas.danoAmbiental === true) origenes.push("dano_ambiental");
  // Técnico 2.1.1.1 inc. 5: el tipo «incendios y derrames» abre el incidente aunque no traiga la marca.
  if (suceso.categoria === "incendio_derrame" && !marcas.incendio && !marcas.derrame) {
    origenes.push("incendio_o_derrame");
  }
  return origenes;
}

/** Disposiciones de Seguridad Operativa X.3.5: el derrame se avisa de inmediato a Seguridad del Trabajo. */
export const requiereAvisoASeguridad = (origenes: readonly string[]): boolean => origenes.includes("derrame");

/** Une los orígenes sin repetir, en el orden del catálogo: un origen nunca se pierde. */
export const unirOrigenes = (a: readonly string[], b: readonly string[]): OrigenDeIncidente[] =>
  ORIGENES_DE_INCIDENTE.filter((o) => a.includes(o) || b.includes(o));

/** El evento del suceso no tiene la forma que ambiente necesita: el handler falla y la cola lo reintenta y lo muestra. */
export class EventoDeSucesoInvalido extends Error {
  constructor(readonly errores: readonly ErrorDeCampo[]) {
    super(`Evento de sucesos inválido: ${errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; ")}`);
    this.name = "EventoDeSucesoInvalido";
  }
}

const textoNoVacio = (valor: unknown): valor is string => typeof valor === "string" && valor.trim() !== "";

/**
 * Lee la foto del suceso de `sucesos.suceso-registrado` o `sucesos.suceso-actualizado` (versión 1) con un esquema propio
 * y tolerante. Sin nada ambiental devuelve `null` sin mirar el resto; con algo ambiental exige lo que el incidente
 * necesita (`EventoDeSucesoInvalido` si falta).
 */
export function leerSucesoAmbiental(datos: unknown): SucesoAmbiental | null {
  if (typeof datos !== "object" || datos === null) return null;
  const d = datos as Record<string, unknown>;
  const origenes = origenesDelSuceso(d);
  if (origenes.length === 0) return null;

  const errores: ErrorDeCampo[] = [];
  for (const campo of ["sucesoId", "numero", "empresaId"] as const) {
    if (!textoNoVacio(d[campo])) errores.push({ campo, mensaje: "Texto no vacío" });
  }
  for (const campo of ["linea", "ramal"] as const) {
    if (typeof d[campo] !== "string" || !CODIGO.test(d[campo])) errores.push({ campo, mensaje: "Código de la red" });
  }
  if (typeof d.km !== "number" || !Number.isFinite(d.km) || d.km < 0) {
    errores.push({ campo: "km", mensaje: "Km mayor o igual a 0" });
  }
  const hora = typeof d.horaSuceso === "string" ? new Date(d.horaSuceso) : null;
  if (!hora || Number.isNaN(hora.getTime())) errores.push({ campo: "horaSuceso", mensaje: "ISO 8601" });
  if (errores.length > 0) throw new EventoDeSucesoInvalido(errores);

  return {
    sucesoId: d.sucesoId as string,
    numero: d.numero as string,
    empresaId: d.empresaId as string,
    linea: d.linea as string,
    ramal: d.ramal as string,
    km: Math.round((d.km as number) * 1000) / 1000,
    horaSuceso: (hora as Date).toISOString(),
    origenes,
  };
}

function erroresDeTexto(valor: string | null | undefined, campo: string, largo: number, falta: string) {
  const texto = (valor ?? "").trim();
  if (texto === "") return [{ campo, mensaje: falta }];
  if (texto.length > largo) return [{ campo, mensaje: `Hasta ${largo} caracteres` }];
  return [];
}

export type DatosDeEvaluacion = {
  magnitud: MagnitudDeImpacto;
  componentes: readonly ComponenteAfectado[];
  /** Qué se afectó y cuánto. */
  descripcion: string;
};

/** REQ-AMB-010: la evaluación del impacto dice su magnitud, qué componentes afecta y lo describe. */
export function erroresDeEvaluacion(datos: DatosDeEvaluacion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!(MAGNITUDES_DE_IMPACTO as readonly string[]).includes(datos.magnitud)) {
    errores.push({ campo: "magnitud", mensaje: `Una de: ${MAGNITUDES_DE_IMPACTO.join(", ")}` });
  }
  const componentes = datos.componentes;
  if (componentes.length === 0) {
    errores.push({ campo: "componentes", mensaje: "Al menos un componente afectado" });
  } else if (
    new Set(componentes).size !== componentes.length ||
    !componentes.every((c) => (COMPONENTES_AFECTADOS as readonly string[]).includes(c))
  ) {
    errores.push({ campo: "componentes", mensaje: `Sin repetir, de: ${COMPONENTES_AFECTADOS.join(", ")}` });
  }
  errores.push(...erroresDeTexto(datos.descripcion, "descripcion", LARGO_MAXIMO_DE_TEXTO, "Describí el impacto"));
  return errores;
}

export type DatosDeMedida = {
  descripcion: string;
  responsable: string;
  /** `AAAA-MM-DD`. */
  aplicadaEl: string;
  evidencias: readonly EvidenciaPropuesta[];
};

/**
 * REQ-AMB-010: cada medida de contención dice qué se hizo, quién, cuándo (desde el día del suceso y no en el futuro) y
 * lleva su evidencia: el incidente se cierra con la evidencia de las medidas.
 */
export function erroresDeMedida(datos: DatosDeMedida, contexto: { hoy: string; diaDelSuceso: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [
    ...erroresDeTexto(datos.descripcion, "descripcion", LARGO_MAXIMO_DE_TEXTO, "Describí la medida"),
    ...erroresDeTexto(datos.responsable, "responsable", LARGO_MAXIMO_DEL_RESPONSABLE, "Indicá quién la aplicó"),
  ];
  if (!fechaValida(datos.aplicadaEl)) {
    errores.push({ campo: "aplicadaEl", mensaje: "Fecha como AAAA-MM-DD" });
  } else if (datos.aplicadaEl > contexto.hoy) {
    errores.push({ campo: "aplicadaEl", mensaje: "La medida no puede ser futura" });
  } else if (datos.aplicadaEl < contexto.diaDelSuceso) {
    errores.push({ campo: "aplicadaEl", mensaje: "No puede ser anterior al suceso" });
  }
  // El orden de los campos sigue al del pedido: la evidencia, al final.
  erroresDeEvidencias(datos.evidencias, "Al menos una evidencia de la medida", errores);
  return errores;
}

export type DatosDeAviso = {
  /** ISO 8601 con zona horaria: cuándo se avisó. */
  avisadoEn: string;
  /** A quién de Seguridad del Trabajo. */
  destinatario: string;
  medio: MedioDeAviso;
  /** La constancia del aviso: número de nota, acta, registro de la llamada o del correo. */
  constancia: string;
};

const ISO_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * REQ-AMB-010 (Disposiciones de Seguridad Operativa X.3.5): el aviso del derrame a Seguridad del Trabajo queda con su
 * hora, que no es futura ni anterior al suceso, el destinatario, el medio y la constancia.
 */
export function erroresDeAviso(datos: DatosDeAviso, contexto: { ahora: Date; horaSuceso: string }): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const avisado = ISO_CON_ZONA.test(datos.avisadoEn) ? new Date(datos.avisadoEn) : null;
  if (!avisado || Number.isNaN(avisado.getTime())) {
    errores.push({ campo: "avisadoEn", mensaje: "Fecha y hora ISO 8601 con zona horaria" });
  } else if (avisado.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "avisadoEn", mensaje: "El aviso no puede ser futuro" });
  } else if (avisado.getTime() < new Date(contexto.horaSuceso).getTime()) {
    errores.push({ campo: "avisadoEn", mensaje: "No puede ser anterior al suceso" });
  }
  errores.push(
    ...erroresDeTexto(datos.destinatario, "destinatario", LARGO_MAXIMO_DEL_RESPONSABLE, "Indicá a quién se avisó"),
  );
  if (!(MEDIOS_DE_AVISO as readonly string[]).includes(datos.medio)) {
    errores.push({ campo: "medio", mensaje: `Uno de: ${MEDIOS_DE_AVISO.join(", ")}` });
  }
  errores.push(
    ...erroresDeTexto(datos.constancia, "constancia", LARGO_MAXIMO_DE_LA_CONSTANCIA, "Dejá la constancia del aviso"),
  );
  return errores;
}

export type EstadoParaCerrar = {
  evaluado: boolean;
  /** Medidas de contención registradas: cada una ya trae su evidencia. */
  medidas: number;
  fundamento: string | null | undefined;
  origenes: readonly string[];
  avisado: boolean;
};

/**
 * REQ-AMB-010: el incidente no se cierra sin la evaluación del impacto, sin la evidencia de las medidas o el fundamento
 * de que no hacían falta, ni, si hubo derrame, sin el aviso a Seguridad del Trabajo.
 */
export function erroresDeCierre(estado: EstadoParaCerrar): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!estado.evaluado) errores.push({ campo: "evaluacion", mensaje: "Falta la evaluación del impacto" });
  const fundamento = (estado.fundamento ?? "").trim();
  if (estado.medidas === 0 && fundamento === "") {
    errores.push({
      campo: "fundamento",
      mensaje: "Sin medidas de contención con evidencia, fundamentá por qué no hacían falta",
    });
  } else if (fundamento.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "fundamento", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  if (requiereAvisoASeguridad(estado.origenes) && !estado.avisado) {
    errores.push({ campo: "avisoASeguridad", mensaje: "Falta el aviso del derrame a Seguridad del Trabajo" });
  }
  return errores;
}

/** El día (hora argentina) del suceso, para las fechas de las medidas. */
export const diaDelSuceso = (horaSuceso: string | Date) => fechaArgentina(new Date(horaSuceso));
