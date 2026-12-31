// Lo único que otro módulo puede importar de acceso (ADR 0001 y 0009): los eventos que publica, con su nombre, versión
// y forma, y los tipos públicos de los operadores, las solicitudes y los convenios. Solo tipos y constantes: nada de
// implementación. La documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por
// nombre con su propio esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { CausaDeVinculacion, MotivoDeRechazo } from "./dominio/catalogos.ts";
import type { Falta } from "./dominio/fiscalizacion.ts";
import type { TipoDeUnidad } from "./dominio/materialRodante.ts";
import type { Documento, ResultadoDeRespuesta } from "./dominio/versiones.ts";

export type { CausaDeVinculacion, EstadoDeSolicitud, MotivoDeRechazo } from "./dominio/catalogos.ts";
export type { EstadoDeCriterios, Factor } from "./dominio/criterios.ts";
export type { CausaDeFalta, Falta } from "./dominio/fiscalizacion.ts";
export type { TipoDeUnidad } from "./dominio/materialRodante.ts";
export type { Documento, EstadoDeVersion, ResultadoDeRespuesta } from "./dominio/versiones.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_ACCESO = {
  // v2 (T1-502; Ley 25.326): sin la razón social ni el número de inscripción, porque el operador puede ser una persona.
  // Quien los necesite los pide por la API, con su alcance.
  operadorRegistrado: { tipo: "acceso.operador-registrado", version: 2 },
  altaDeOperadorConfirmada: { tipo: "acceso.alta-de-operador-confirmada", version: 1 },
  vinculacionCambiada: { tipo: "acceso.vinculacion-cambiada", version: 1 },
  solicitudRecibida: { tipo: "acceso.solicitud-recibida", version: 1 },
  solicitudAprobada: { tipo: "acceso.solicitud-aprobada", version: 1 },
  solicitudRechazada: { tipo: "acceso.solicitud-rechazada", version: 1 },
  convenioRegistrado: { tipo: "acceso.convenio-registrado", version: 1 },
  versionCreada: { tipo: "acceso.version-creada", version: 1 },
  versionPresentada: { tipo: "acceso.version-presentada", version: 1 },
  versionAprobada: { tipo: "acceso.version-aprobada", version: 1 },
  versionRespondida: { tipo: "acceso.version-respondida", version: 1 },
  adendaRegistrada: { tipo: "acceso.adenda-registrada", version: 1 },
  criteriosCreados: { tipo: "acceso.criterios-creados", version: 1 },
  criteriosPublicados: { tipo: "acceso.criterios-publicados", version: 1 },
  aptitudDeOperador: { tipo: "acceso.operador.aptitud", version: 1 },
  condicionPorVencer: { tipo: "acceso.condicion-por-vencer", version: 1 },
  acreditacionExigida: { tipo: "acceso.acreditacion-exigida", version: 1 },
  acreditacionRetirada: { tipo: "acceso.acreditacion-retirada", version: 1 },
  evidenciaPresentada: { tipo: "acceso.evidencia-presentada", version: 1 },
  evidenciaResuelta: { tipo: "acceso.evidencia-resuelta", version: 1 },
  unidadRegistrada: { tipo: "acceso.unidad-registrada", version: 1 },
  unidadCorregida: { tipo: "acceso.unidad-corregida", version: 1 },
  ruedaMedida: { tipo: "acceso.rueda-medida", version: 1 },
  diametroMinimoFijado: { tipo: "acceso.diametro-minimo-fijado", version: 1 },
} as const;

/** Empresas y línea del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). */
type Alcance = {
  /** Empresa del usuario que registró el recurso. */
  empresaId: string;
  /** Empresa del operador: el operador ve lo suyo. */
  operadorEmpresaId: string;
  linea: string;
};

/** Marca de vinculación (contrato 7.2.3.4). */
export type MarcaDeVinculacion = {
  vinculado: boolean;
  causa: CausaDeVinculacion | null;
  /** `AAAA-MM-DD`. */
  vigenteDesde: string;
  fundamento: string;
};

export type DatosOperadorRegistrado = Alcance & {
  operadorId: string;
  inscripcion: { inscriptoEl: string; venceEl: string | null };
  vinculacion: MarcaDeVinculacion;
  esLaConcesionaria: boolean;
  /** `false` mientras el alta de la concesionaria como operador espera la confirmación de otro usuario. */
  altaConfirmada: boolean;
  conservarHasta: string;
};

export type DatosAltaDeOperadorConfirmada = Alcance & { operadorId: string; confirmadaEn: string };

export type DatosVinculacionCambiada = Alcance & {
  operadorId: string;
  anterior: Pick<MarcaDeVinculacion, "vinculado" | "causa" | "vigenteDesde">;
  vinculacion: MarcaDeVinculacion;
  /** Versión del operador después del cambio. */
  version: number;
};

export type DatosSolicitudRecibida = Alcance & {
  solicitudId: string;
  recibidaEn: string;
  /** Versión aprobada del procedimiento con la que se tramita (REQ-ACC-002), o `null` si no había ninguna. */
  procedimientoVersionId: string | null;
  conservarHasta: string;
};

export type DatosSolicitudAprobada = Alcance & {
  solicitudId: string;
  aprobadaEn: string;
  /** `AAAA-MM-DD`: último día de los 60 corridos para firmar el convenio (técnico 5.4.2.1). */
  convenioVenceEl: string;
};

export type DatosSolicitudRechazada = Alcance & {
  solicitudId: string;
  rechazadaEn: string;
  motivo: MotivoDeRechazo;
  fundamento: string;
};

export type DatosConvenioRegistrado = Alcance & {
  convenioId: string;
  solicitudId: string;
  operadorId: string;
  /** `AAAA-MM-DD` de la firma de la segunda parte. */
  firmadoEl: string;
  /** `AAAA-MM-DD`: la TdP si se firmó en la transición (contrato 5.2.4). */
  vigenteDesde: string;
  modeloVersion: string;
  /** Versión del convenio modelo que usa (REQ-ACC-003). */
  modeloVersionId: string;
  /** Si se firmó dentro de los 60 días desde la aprobación. */
  firmadoATiempo: boolean;
  conservarHasta: string;
};

/** Versión del procedimiento de solicitud o del convenio modelo: de toda la concesión, sin operador ni línea. */
type DeVersion = { versionId: string; empresaId: string; documento: Documento; numero: number };

export type DatosVersionCreada = DeVersion & { conservarHasta: string };

export type DatosVersionPresentada = DeVersion & {
  /** `AAAA-MM-DD` de la presentación ante la AR. */
  presentadaEl: string;
  /** Del modelo: último día de los 15 DH de la AR (técnico 5.4.2.3); del procedimiento, `null`. */
  silencioVenceEl: string | null;
  /** La presentada pendiente que esta reemplaza, si había. */
  reemplazaA: string[];
  /** Motivo, si corrige la fecha mal cargada de la presentada que reemplaza; si no, `null`. */
  correccion: string | null;
};

export type DatosVersionAprobada = DeVersion & {
  /** `AAAA-MM-DD` del acto de aprobación. */
  aprobadaEl: string;
  /** La aprobada anterior, que queda reemplazada. */
  reemplazaA: string | null;
};

export type DatosVersionRespondida = DeVersion & {
  /** La AR observó o rechazó la versión presentada (técnico 5.4.2.3). */
  resultado: ResultadoDeRespuesta;
  /** `AAAA-MM-DD` de la respuesta de la AR. */
  respondidaEl: string;
  /** Del modelo: si llegó dentro de los 15 DH y cortó el silencio; del procedimiento, `null`. */
  enPlazo: boolean | null;
};

export type DatosAdendaRegistrada = Alcance & {
  adendaId: string;
  convenioId: string;
  /** Versión aprobada del modelo a la que se ajusta el convenio. */
  modeloVersionId: string;
  firmadaEl: string;
  conservarHasta: string;
};

/** Versión de los criterios de asignación (contrato 7.2.3.3), sin factores ni pesos: se piden por la API. */
type DeCriterios = { criteriosId: string; empresaId: string; numero: number };

export type DatosCriteriosCreados = DeCriterios & { conservarHasta: string };

export type DatosCriteriosPublicados = DeCriterios & {
  /** Instante desde el que la ven todos los operadores, el mismo para todos. */
  publicadaEn: string;
  /** La que regía, que queda reemplazada. */
  reemplazaA: string | null;
};

/**
 * Si un operador puede circular en una línea (REQ-ACC-020). Vale para todos sus ramales. Sin ningún evento de un operador, no
 * es apto. Los motivos son códigos: ningún texto escrito a mano (Ley 25.326).
 */
export type DatosAptitudDeOperador = Alcance & {
  operadorId: string;
  /** Crece de a uno por operador: el mayor es el que vale, aunque llegue antes que otro. */
  numero: number;
  apto: boolean;
  /**
   * Instante desde el que es apto, o no lo es: el inicio del día siguiente al vencimiento, no el de la detección (anexo IV
   * 5.2). No cambia si solo cambian las faltas.
   */
  desde: string;
  /** Instante en que lo supo el sistema. */
  detectadaEn: string;
  /** Las faltas en un texto (`personal-habilitado: vencida; …`); `null` si es apto. */
  motivo: string | null;
  faltas: Falta[];
};

export type DatosCondicionPorVencer = Alcance & {
  operadorId: string;
  condicion: string;
  evidenciaId: string;
  /** `AAAA-MM-DD`, el último día que vale. */
  venceEl: string;
};

export type DatosAcreditacionExigida = {
  acreditacionId: string;
  empresaId: string;
  codigo: string;
  exigibleDesde: string;
};
export type DatosAcreditacionRetirada = {
  acreditacionId: string;
  empresaId: string;
  codigo: string;
  retiradaEn: string;
};

type DeEvidencia = Alcance & {
  evidenciaId: string;
  operadorId: string;
  /** `null`: es una condición del operador. */
  unidadId: string | null;
  condicion: string;
  venceEl: string | null;
};
export type DatosEvidenciaPresentada = DeEvidencia & { presentadaEn: string };
export type DatosEvidenciaResuelta = DeEvidencia & {
  estado: "aceptada" | "rechazada" | "revocada";
  resueltaEn: string;
};

/** Sirve para el registro y para la corrección. La tara la usa el tope transitorio del peaje de pasajeros (T2-31). */
export type DatosUnidad = Alcance & {
  unidadId: string;
  operadorId: string;
  identificacion: string;
  tipo: TipoDeUnidad;
  taraKg: number;
};
export type DatosRuedaMedida = Alcance & { unidadId: string; diametroMm: number; medidaEl: string };
export type DatosDiametroMinimoFijado = {
  diametroMinimoId: string;
  empresaId: string;
  tipo: TipoDeUnidad;
  minimoMm: number;
  rigeDesde: string;
};

export type EventoOperadorRegistrado = Evento<"acceso.operador-registrado", DatosOperadorRegistrado>;
export type EventoAltaDeOperadorConfirmada = Evento<
  "acceso.alta-de-operador-confirmada",
  DatosAltaDeOperadorConfirmada
>;
export type EventoVinculacionCambiada = Evento<"acceso.vinculacion-cambiada", DatosVinculacionCambiada>;
export type EventoSolicitudRecibida = Evento<"acceso.solicitud-recibida", DatosSolicitudRecibida>;
export type EventoSolicitudAprobada = Evento<"acceso.solicitud-aprobada", DatosSolicitudAprobada>;
export type EventoSolicitudRechazada = Evento<"acceso.solicitud-rechazada", DatosSolicitudRechazada>;
export type EventoConvenioRegistrado = Evento<"acceso.convenio-registrado", DatosConvenioRegistrado>;
export type EventoVersionCreada = Evento<"acceso.version-creada", DatosVersionCreada>;
export type EventoVersionPresentada = Evento<"acceso.version-presentada", DatosVersionPresentada>;
export type EventoVersionAprobada = Evento<"acceso.version-aprobada", DatosVersionAprobada>;
export type EventoVersionRespondida = Evento<"acceso.version-respondida", DatosVersionRespondida>;
export type EventoAdendaRegistrada = Evento<"acceso.adenda-registrada", DatosAdendaRegistrada>;
export type EventoCriteriosCreados = Evento<"acceso.criterios-creados", DatosCriteriosCreados>;
export type EventoCriteriosPublicados = Evento<"acceso.criterios-publicados", DatosCriteriosPublicados>;
export type EventoAptitudDeOperador = Evento<"acceso.operador.aptitud", DatosAptitudDeOperador>;
export type EventoCondicionPorVencer = Evento<"acceso.condicion-por-vencer", DatosCondicionPorVencer>;
export type EventoAcreditacionExigida = Evento<"acceso.acreditacion-exigida", DatosAcreditacionExigida>;
export type EventoAcreditacionRetirada = Evento<"acceso.acreditacion-retirada", DatosAcreditacionRetirada>;
export type EventoEvidenciaPresentada = Evento<"acceso.evidencia-presentada", DatosEvidenciaPresentada>;
export type EventoEvidenciaResuelta = Evento<"acceso.evidencia-resuelta", DatosEvidenciaResuelta>;
export type EventoUnidadRegistrada = Evento<"acceso.unidad-registrada", DatosUnidad>;
export type EventoUnidadCorregida = Evento<"acceso.unidad-corregida", DatosUnidad>;
export type EventoRuedaMedida = Evento<"acceso.rueda-medida", DatosRuedaMedida>;
export type EventoDiametroMinimoFijado = Evento<"acceso.diametro-minimo-fijado", DatosDiametroMinimoFijado>;
