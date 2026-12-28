// Lo único que otro módulo puede importar de ambiente (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la línea de base. Solo tipos y constantes: nada de implementación. La
// documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su propio
// esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { EstadoDeAccion, ResultadoDeVerificacion } from "./dominio/accionesCorrectivas.ts";
import type { OrigenDeCaptura } from "./dominio/captura.ts";
import type { TipoDePasivo } from "./dominio/catalogos.ts";
import type { Cumplimiento } from "./dominio/comunicaciones.ts";
import type {
  AlcanceDeLicencia,
  DestinoDeAsignacion,
  TipoDeDocumentoDeLegajo,
  TipoDeTercero,
} from "./dominio/documentos.ts";
import type {
  CanalDeReclamo,
  ClaseDeDocumentoSocial,
  ClaseDeRegistroSocial,
  EstadoDeReclamo,
} from "./dominio/gestionSocial.ts";
import type {
  ComponenteAfectado,
  EstadoDeIncidente,
  MagnitudDeImpacto,
  MedioDeAviso,
  OrigenDeIncidente,
} from "./dominio/incidentes.ts";
import type { AmbitoDeInspeccion, ResultadoDeInspeccion, SitioDeInspeccion } from "./dominio/inspecciones.ts";
import type { Clasificacion } from "./dominio/pasivosDetectados.ts";
import type { ClaseDeDocumentoDePedido, OrigenDeDocumento, PlazoDelPedido } from "./dominio/pedidos.ts";
import type { MedioDePresentacion } from "./dominio/presentaciones.ts";
import type { EstadoDeRemediacion } from "./dominio/remediacion.ts";
import type { EstadoDeRetiro, UnidadDeResiduo } from "./dominio/residuos.ts";
import type { ResultadoDeActo } from "./dominio/versiones.ts";

export type {
  EstadoDeAccion as EstadoDeAccionCorrectiva,
  EstadoDeDesvio,
  ResultadoDeVerificacion,
} from "./dominio/accionesCorrectivas.ts";
export type { OrigenDeCaptura } from "./dominio/captura.ts";
export type { TipoDePasivo } from "./dominio/catalogos.ts";
export type { Cumplimiento as CumplimientoDelEnvio } from "./dominio/comunicaciones.ts";
export type {
  AlcanceDeLicencia,
  DestinoDeAsignacion,
  TipoDeDocumentoDeLegajo,
  TipoDeTercero,
  Vigencia,
} from "./dominio/documentos.ts";
export type {
  CanalDeReclamo,
  ClaseDeDocumentoSocial,
  ClaseDeRegistroSocial,
  EstadoDeReclamo,
} from "./dominio/gestionSocial.ts";
export type {
  ComponenteAfectado,
  EstadoDeIncidente as EstadoDeIncidenteAmbiental,
  MagnitudDeImpacto,
  MedioDeAviso,
  OrigenDeIncidente as OrigenDeIncidenteAmbiental,
} from "./dominio/incidentes.ts";
export type { AmbitoDeInspeccion, ResultadoDeInspeccion, SitioDeInspeccion } from "./dominio/inspecciones.ts";
export type { Clasificacion as ClasificacionDePasivoDetectado } from "./dominio/pasivosDetectados.ts";
export type {
  ClaseDeDocumentoDePedido,
  OrigenDeDocumento as OrigenDeDocumentoDePedido,
  PlazoDelPedido,
  UnidadDePlazo as UnidadDePlazoDelPedido,
} from "./dominio/pedidos.ts";
export type { MedioDePresentacion } from "./dominio/presentaciones.ts";
export type { ClaseDeDocumentoDeCierre, EstadoDeRemediacion } from "./dominio/remediacion.ts";
export type { EstadoDeRetiro, UnidadDeResiduo } from "./dominio/residuos.ts";
export type { EstadoDeVersion, ResultadoDeActo } from "./dominio/versiones.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_AMBIENTE = {
  puntoDeLineaDeBaseRegistrado: { tipo: "ambiente.punto-de-linea-de-base-registrado", version: 1 },
  puntoDeLineaDeBaseActualizado: { tipo: "ambiente.punto-de-linea-de-base-actualizado", version: 1 },
  pasivoDeLineaDeBaseRegistrado: { tipo: "ambiente.pasivo-de-linea-de-base-registrado", version: 1 },
  pasivoDeLineaDeBaseActualizado: { tipo: "ambiente.pasivo-de-linea-de-base-actualizado", version: 1 },
  lineaDeBaseCongelada: { tipo: "ambiente.linea-de-base-congelada", version: 1 },
  actoDeLaAcRegistrado: { tipo: "ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado", version: 1 },
  relojDeLaLineaDeBaseAvisado: { tipo: "ambiente.reloj-de-la-linea-de-base-avisado", version: 1 },
  versionDelSgasRegistrada: { tipo: "ambiente.version-del-sgas-registrada", version: 1 },
  relojDelSgasAvisado: { tipo: "ambiente.reloj-del-sgas-avisado", version: 1 },
  lineaDeBasePresentada: { tipo: "ambiente.linea-de-base-presentada-a-la-ac", version: 1 },
  sgasPresentado: { tipo: "ambiente.sgas-presentado-a-la-ac", version: 1 },
  licenciaRegistrada: { tipo: "ambiente.licencia-ambiental-registrada", version: 2 },
  licenciaActualizada: { tipo: "ambiente.licencia-ambiental-actualizada", version: 2 },
  legajoRegistrado: { tipo: "ambiente.legajo-ambiental-registrado", version: 1 },
  legajoActualizado: { tipo: "ambiente.legajo-ambiental-actualizado", version: 1 },
  documentoDeLegajoAgregado: { tipo: "ambiente.documento-de-legajo-agregado", version: 1 },
  legajoAsignado: { tipo: "ambiente.legajo-ambiental-asignado", version: 2 },
  terceroNoHabilitadoAsignado: { tipo: "ambiente.tercero-no-habilitado-asignado", version: 2 },
  vencimientoAvisado: { tipo: "ambiente.vencimiento-de-documento-avisado", version: 1 },
  pasivoDetectadoRegistrado: { tipo: "ambiente.pasivo-detectado-registrado", version: 1 },
  pasivoDetectadoActualizado: { tipo: "ambiente.pasivo-detectado-actualizado", version: 1 },
  pasivoDetectadoClasificado: { tipo: "ambiente.pasivo-detectado-clasificado", version: 1 },
  remediacionPlanificada: { tipo: "ambiente.remediacion-de-pasivo-planificada", version: 1 },
  remediacionActualizada: { tipo: "ambiente.remediacion-de-pasivo-actualizada", version: 1 },
  pasivoRemediado: { tipo: "ambiente.pasivo-remediado", version: 1 },
  remediacionVencida: { tipo: "ambiente.remediacion-de-pasivo-vencida", version: 1 },
  inspeccionRegistrada: { tipo: "ambiente.inspeccion-ambiental-registrada", version: 1 },
  inspeccionActualizada: { tipo: "ambiente.inspeccion-ambiental-actualizada", version: 1 },
  desvioAbierto: { tipo: "ambiente.desvio-ambiental-abierto", version: 1 },
  desvioActualizado: { tipo: "ambiente.desvio-ambiental-actualizado", version: 1 },
  accionCorrectivaCreada: { tipo: "ambiente.accion-correctiva-creada", version: 1 },
  accionCorrectivaActualizada: { tipo: "ambiente.accion-correctiva-actualizada", version: 1 },
  accionCorrectivaImplementada: { tipo: "ambiente.accion-correctiva-implementada", version: 1 },
  eficaciaVerificada: { tipo: "ambiente.eficacia-de-accion-correctiva-verificada", version: 1 },
  accionCorrectivaVencida: { tipo: "ambiente.accion-correctiva-vencida", version: 1 },
  incidenteAbierto: { tipo: "ambiente.incidente-ambiental-abierto", version: 1 },
  incidenteActualizado: { tipo: "ambiente.incidente-ambiental-actualizado", version: 1 },
  impactoEvaluado: { tipo: "ambiente.impacto-de-incidente-evaluado", version: 1 },
  medidaDeContencionRegistrada: { tipo: "ambiente.medida-de-contencion-registrada", version: 1 },
  derrameAvisado: { tipo: "ambiente.derrame-avisado-a-seguridad-del-trabajo", version: 1 },
  incidenteCerrado: { tipo: "ambiente.incidente-ambiental-cerrado", version: 1 },
  retiroDeResiduoRegistrado: { tipo: "ambiente.retiro-de-residuo-registrado", version: 2 },
  retiroDeResiduoActualizado: { tipo: "ambiente.retiro-de-residuo-actualizado", version: 2 },
  retiroDeResiduoCerrado: { tipo: "ambiente.retiro-de-residuo-cerrado", version: 2 },
  registroSocialRegistrado: { tipo: "ambiente.registro-social-registrado", version: 1 },
  registroSocialActualizado: { tipo: "ambiente.registro-social-actualizado", version: 1 },
  reclamoRecibido: { tipo: "ambiente.reclamo-de-la-comunidad-recibido", version: 1 },
  reclamoActualizado: { tipo: "ambiente.reclamo-de-la-comunidad-actualizado", version: 1 },
  reclamoRespondido: { tipo: "ambiente.reclamo-de-la-comunidad-respondido", version: 1 },
  reclamoSinRespuesta: { tipo: "ambiente.reclamo-de-la-comunidad-sin-respuesta", version: 1 },
  pedidoDeInformacionRegistrado: { tipo: "ambiente.pedido-de-informacion-registrado", version: 1 },
  pedidoDeInformacionActualizado: { tipo: "ambiente.pedido-de-informacion-actualizado", version: 1 },
  documentoAgregadoAlPedido: { tipo: "ambiente.documento-agregado-al-pedido-de-informacion", version: 1 },
  pasivoComunicadoALaAc: { tipo: "ambiente.pasivo-preexistente-comunicado-a-la-ac", version: 2 },
  respuestaAPedidoEnviada: { tipo: "ambiente.respuesta-a-pedido-de-informacion-enviada", version: 2 },
} as const;

/** Lo que se publica de cada foto: su huella y cuándo se tomó, nunca el contenido. */
export type FotoPublicada = {
  fotoId: string;
  /** SHA-256 del contenido, en hexadecimal. */
  huella: string;
  /** ISO 8601 con zona horaria: la hora de captura, no la de carga. */
  tomadaEn: string;
  origenFecha: OrigenDeCaptura;
};

/** Empresa y ubicación del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). */
type Alcance = { empresaId: string; linea: string; ramal: string };

export type DatosPuntoDeLineaDeBase = Alcance & {
  puntoId: string;
  /** Kilómetro con tres decimales: la fuente de verdad de la ubicación. */
  km: number;
  descripcion: string;
  /** `AAAA-MM-DD`, anterior a la TdP. */
  relevadoEl: string;
  /** `AAAA-MM-DD`: fin de la concesión más 10 años (contrato 24.3.3). */
  conservarHasta: string;
  fotos: FotoPublicada[];
};

export type DatosPasivoDeLineaDeBase = Alcance & {
  pasivoId: string;
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  /** Obligatoria si el tipo es `otro`. */
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  conservarHasta: string;
  fotos: FotoPublicada[];
};

export type Cambios = {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión del registro después del cambio. */
  version: number;
};

export type EventoPuntoDeLineaDeBaseRegistrado = Evento<
  "ambiente.punto-de-linea-de-base-registrado",
  DatosPuntoDeLineaDeBase
>;
export type EventoPuntoDeLineaDeBaseActualizado = Evento<
  "ambiente.punto-de-linea-de-base-actualizado",
  DatosPuntoDeLineaDeBase & Cambios
>;
export type EventoPasivoDeLineaDeBaseRegistrado = Evento<
  "ambiente.pasivo-de-linea-de-base-registrado",
  DatosPasivoDeLineaDeBase
>;
export type EventoPasivoDeLineaDeBaseActualizado = Evento<
  "ambiente.pasivo-de-linea-de-base-actualizado",
  DatosPasivoDeLineaDeBase & Cambios
>;

/** Una versión congelada de la línea de base de una empresa en una línea (REQ-AMB-003). */
export type DatosLineaDeBaseCongelada = {
  versionId: string;
  empresaId: string;
  linea: string;
  /** Número correlativo de la versión en la línea, desde 1. */
  numero: number;
  /** SHA-256 del JSON canónico de puntos, pasivos y fotos. */
  huella: string;
  cantidadDePuntos: number;
  cantidadDePasivos: number;
  cantidadDeFotos: number;
  /** ISO 8601 con zona horaria. */
  congeladaEn: string;
  conservarHasta: string;
};

export type DatosActoDeLaAc = {
  actoId: string;
  versionId: string;
  empresaId: string;
  linea: string;
  numero: number;
  huella: string;
  resultado: ResultadoDeActo;
  /** `AAAA-MM-DD`: fecha del acto de la AC. */
  fecha: string;
  referencia: string;
};

export type DatosRelojDeLaLineaDeBase = {
  empresaId: string;
  linea: string;
  estado: "por_vencer" | "vencido";
  /** ISO 8601: la TdP configurada. */
  vence: string;
};

export type EventoLineaDeBaseCongelada = Evento<"ambiente.linea-de-base-congelada", DatosLineaDeBaseCongelada>;
export type EventoActoDeLaAcRegistrado = Evento<
  "ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado",
  DatosActoDeLaAc
>;
export type EventoRelojDeLaLineaDeBaseAvisado = Evento<
  "ambiente.reloj-de-la-linea-de-base-avisado",
  DatosRelojDeLaLineaDeBase
>;

// Documentos con vencimiento (REQ-AMB-004, REQ-AMB-005 y REQ-AMB-014). Ninguno lleva datos personales: ni el
// responsable del SGAS ni la razón social o el CUIT del tercero (puede ser una persona humana).

/** Una versión del SGAS (REQ-AMB-004). */
/** La presentación a la AC con fecha y constancia (contrato 19.1.2 y 19.4.1). */
export type DatosPresentacionALaAc = {
  presentacionId: string;
  /** ISO 8601 con zona horaria: cuándo se entregó a la AC. */
  presentadaEn: string;
  medio: MedioDePresentacion;
  /** La constancia de la entrega: número de nota o expediente. */
  referencia: string;
  /** Huella de lo presentado: la del contenido congelado o la del documento del SGAS. */
  huella: string;
  /** Si se presentó antes de la TdP. */
  aTiempo: boolean;
  /** Huella del acuse de recibo, si se adjuntó. */
  documentoHuella: string | null;
};

export type DatosLineaDeBasePresentada = DatosPresentacionALaAc & {
  versionId: string;
  empresaId: string;
  linea: string;
  numero: number;
};

export type DatosSgasPresentado = DatosPresentacionALaAc & {
  versionId: string;
  empresaId: string;
  numero: number;
};

export type DatosVersionDelSgas = {
  versionId: string;
  empresaId: string;
  /** Correlativo en la empresa, desde 1. */
  numero: number;
  /** `AAAA-MM-DD`: desde cuándo rige. */
  vigenteDesde: string;
  normasDeReferencia: string[];
  /** SHA-256 del documento de respaldo. */
  huella: string;
  conservarHasta: string;
};

export type DatosRelojDelSgas = {
  empresaId: string;
  estado: "por_vencer" | "vencido";
  /** ISO 8601: la TdP configurada. */
  vence: string;
};

/** Una licencia o permiso ambiental (REQ-AMB-005). Desde la versión 2, sin el objeto: puede nombrar a una persona (T1-498). */
export type DatosLicenciaAmbiental = {
  licenciaId: string;
  empresaId: string;
  linea: string;
  /** `null` si cubre toda la línea. */
  ramal: string | null;
  alcance: AlcanceDeLicencia;
  autoridad: string;
  numero: string;
  /** `AAAA-MM-DD`. */
  emitidaEl: string;
  /** `AAAA-MM-DD`: el último día en que rige. */
  venceEl: string;
  avisoDiasAntes: number;
  huella: string;
  conservarHasta: string;
};

/** Un legajo ambiental de un tercero (REQ-AMB-014). */
export type DatosLegajoAmbiental = {
  legajoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  tipo: TipoDeTercero;
  conservarHasta: string;
};

export type DatosDocumentoDeLegajo = {
  documentoId: string;
  legajoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  tipo: TipoDeDocumentoDeLegajo;
  emitidoEl: string | null;
  venceEl: string;
  huella: string;
  /** Si con este documento el tercero quedó habilitado ambientalmente. */
  habilitado: boolean;
};

/**
 * La asignación de un tercero a una obra, actividad o inmueble, con su habilitación ambiental en ese momento. Desde la
 * versión 2, sin el objeto: el nombre de una obra o de un inmueble puede ser el de una persona (T1-498).
 */
export type DatosAsignacionDeLegajo = {
  asignacionId: string;
  legajoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  destino: DestinoDeAsignacion;
  habilitado: boolean;
  faltantes: TipoDeDocumentoDeLegajo[];
  vencidos: TipoDeDocumentoDeLegajo[];
};

export type DatosVencimientoAvisado = {
  /** `registro_social`: un convenio o un permiso de paso (REQ-AMB-012). */
  clase: "licencia" | "documento_legajo" | "registro_social";
  documentoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  estado: "por_vencer" | "vencido";
  venceEl: string;
};

export type EventoVersionDelSgasRegistrada = Evento<"ambiente.version-del-sgas-registrada", DatosVersionDelSgas>;
export type EventoLineaDeBasePresentada = Evento<
  "ambiente.linea-de-base-presentada-a-la-ac",
  DatosLineaDeBasePresentada
>;
export type EventoSgasPresentado = Evento<"ambiente.sgas-presentado-a-la-ac", DatosSgasPresentado>;
export type EventoRelojDelSgasAvisado = Evento<"ambiente.reloj-del-sgas-avisado", DatosRelojDelSgas>;
export type EventoLicenciaRegistrada = Evento<"ambiente.licencia-ambiental-registrada", DatosLicenciaAmbiental>;
export type EventoLicenciaActualizada = Evento<
  "ambiente.licencia-ambiental-actualizada",
  DatosLicenciaAmbiental & Cambios
>;
export type EventoLegajoRegistrado = Evento<"ambiente.legajo-ambiental-registrado", DatosLegajoAmbiental>;
export type EventoLegajoActualizado = Evento<"ambiente.legajo-ambiental-actualizado", DatosLegajoAmbiental & Cambios>;
export type EventoDocumentoDeLegajoAgregado = Evento<"ambiente.documento-de-legajo-agregado", DatosDocumentoDeLegajo>;
export type EventoLegajoAsignado = Evento<"ambiente.legajo-ambiental-asignado", DatosAsignacionDeLegajo>;
export type EventoTerceroNoHabilitadoAsignado = Evento<
  "ambiente.tercero-no-habilitado-asignado",
  DatosAsignacionDeLegajo
>;
export type EventoVencimientoAvisado = Evento<"ambiente.vencimiento-de-documento-avisado", DatosVencimientoAvisado>;

/** Un pasivo ambiental detectado después de la TdP, con su clasificación si ya la tiene (REQ-AMB-006). */
export type DatosPasivoDetectado = Alcance & {
  pasivoDetectadoId: string;
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  descripcion: string;
  /** ISO 8601 con zona horaria. */
  detectadoEn: string;
  /** `null` mientras nadie lo clasificó. */
  clasificacion: Clasificacion | null;
  /** Solo de un «incluido en la línea de base»: el pasivo vinculado y la versión aprobada. */
  pasivoLineaBaseId: string | null;
  versionLineaBaseId: string | null;
  /** Solo de un «preexistente no conocido»: vencimiento del aviso a la AC (REQ-AMB-007), ISO 8601. */
  avisoVenceEn: string | null;
  conservarHasta: string;
};

export type DatosPasivoDetectadoClasificado = DatosPasivoDetectado & {
  clasificacion: Clasificacion;
  /** La clasificación anterior, si se reclasificó. */
  clasificacionAnterior: Clasificacion | null;
  fundamento: string;
  version: number;
};

export type EventoPasivoDetectadoRegistrado = Evento<"ambiente.pasivo-detectado-registrado", DatosPasivoDetectado>;
export type EventoPasivoDetectadoActualizado = Evento<
  "ambiente.pasivo-detectado-actualizado",
  DatosPasivoDetectado & Cambios
>;
export type EventoPasivoDetectadoClasificado = Evento<
  "ambiente.pasivo-detectado-clasificado",
  DatosPasivoDetectadoClasificado
>;

/**
 * El plan de remediación de un pasivo a cargo del concesionario (REQ-AMB-008; contrato 19.5.2 a 19.5.4). Sin el
 * responsable ni las acciones: el responsable puede ser una persona.
 */
export type DatosRemediacion = Alcance & {
  remediacionId: string;
  pasivoDetectadoId: string;
  /** `AAAA-MM-DD`: el último día comprometido para remediar. */
  fechaComprometida: string;
  requiereInforme: boolean;
  estado: EstadoDeRemediacion;
  conservarHasta: string;
};

/** Lo que se publica de cada evidencia del cierre: su huella y, de una foto, cuándo se tomó; nunca el contenido. */
export type EvidenciaPublicada = {
  evidenciaId: string;
  clase: "foto" | "informe" | "analisis";
  huella: string;
  /** Solo de una foto: ISO 8601 con zona horaria. */
  tomadaEn: string | null;
};

export type DatosPasivoRemediado = DatosRemediacion & {
  estado: "remediada";
  /** `AAAA-MM-DD`. */
  remediadoEl: string;
  evidencias: EvidenciaPublicada[];
  version: number;
};

/** La alerta de una fecha comprometida vencida sin remediar (REQ-AMB-008). */
export type DatosRemediacionVencida = Alcance & {
  remediacionId: string;
  pasivoDetectadoId: string;
  fechaComprometida: string;
};

export type EventoRemediacionPlanificada = Evento<"ambiente.remediacion-de-pasivo-planificada", DatosRemediacion>;
export type EventoRemediacionActualizada = Evento<
  "ambiente.remediacion-de-pasivo-actualizada",
  DatosRemediacion & Cambios
>;
export type EventoPasivoRemediado = Evento<"ambiente.pasivo-remediado", DatosPasivoRemediado>;
export type EventoRemediacionVencida = Evento<"ambiente.remediacion-de-pasivo-vencida", DatosRemediacionVencida>;

/** Lo que se publica de cada evidencia de una inspección o de una implementación: su huella, nunca el contenido. */
export type EvidenciaConHuella = { evidenciaId: string; huella: string };

/**
 * Una inspección o monitoreo ambiental y social (REQ-AMB-009). Sin el responsable (puede ser una persona). La de una
 * obra (`sitio` `obra`) es la que el libro de obra (módulo OBR) toma de este evento.
 */
export type DatosInspeccion = Alcance & {
  inspeccionId: string;
  km: number;
  sitio: SitioDeInspeccion;
  /** El nombre de la obra o del obrador; `null` en la traza. Reservado: no sale en una entrega externa (Ley 25.326). */
  sitioNombre: string | null;
  /** `AAAA-MM-DD`. */
  realizadaEl: string;
  ambito: AmbitoDeInspeccion;
  catalogoVersion: number;
  aspecto: string;
  resultado: ResultadoDeInspeccion;
  observaciones: string | null;
  legajoId: string | null;
  /** El desvío que abrió un «no conforme». */
  desvioId: string | null;
  evidencias: EvidenciaConHuella[];
  conservarHasta: string;
};

/** Un desvío que abrió una inspección «no conforme» (REQ-AMB-013). */
export type DatosDesvio = Alcance & {
  desvioId: string;
  inspeccionId: string;
  aspecto: string;
  /** `AAAA-MM-DD`: la fecha de la inspección. */
  detectadoEl: string;
  conservarHasta: string;
};

/** Una acción correctiva de un desvío (REQ-AMB-013). Sin el responsable ni los textos. */
export type DatosAccionCorrectiva = Alcance & {
  accionId: string;
  desvioId: string;
  /** `AAAA-MM-DD`: el plazo de implementación. */
  fechaImplementacion: string;
  estado: EstadoDeAccion;
  /** La implementación en curso: sube con cada verificación «no eficaz». */
  ronda: number;
  conservarHasta: string;
};

export type DatosAccionCorrectivaImplementada = DatosAccionCorrectiva & {
  estado: "implementada";
  implementadaEl: string;
  evidencias: EvidenciaConHuella[];
  version: number;
};

export type DatosEficaciaVerificada = DatosAccionCorrectiva & {
  verificacionId: string;
  /** La ronda verificada (la de antes de reabrir, si no fue eficaz). */
  rondaVerificada: number;
  verificadaEl: string;
  resultado: ResultadoDeVerificacion;
  version: number;
};

/** La alerta de una acción vencida sin implementar (REQ-AMB-013). */
export type DatosAccionCorrectivaVencida = Alcance & {
  accionId: string;
  desvioId: string;
  fechaImplementacion: string;
};

export type EventoInspeccionRegistrada = Evento<"ambiente.inspeccion-ambiental-registrada", DatosInspeccion>;
export type EventoInspeccionActualizada = Evento<
  "ambiente.inspeccion-ambiental-actualizada",
  DatosInspeccion & Cambios
>;
export type EventoDesvioAbierto = Evento<"ambiente.desvio-ambiental-abierto", DatosDesvio>;
export type EventoDesvioActualizado = Evento<"ambiente.desvio-ambiental-actualizado", DatosDesvio & Cambios>;
export type EventoAccionCorrectivaCreada = Evento<"ambiente.accion-correctiva-creada", DatosAccionCorrectiva>;
export type EventoAccionCorrectivaActualizada = Evento<
  "ambiente.accion-correctiva-actualizada",
  DatosAccionCorrectiva & Cambios
>;
export type EventoAccionCorrectivaImplementada = Evento<
  "ambiente.accion-correctiva-implementada",
  DatosAccionCorrectivaImplementada
>;
export type EventoEficaciaVerificada = Evento<
  "ambiente.eficacia-de-accion-correctiva-verificada",
  DatosEficaciaVerificada
>;
export type EventoAccionCorrectivaVencida = Evento<"ambiente.accion-correctiva-vencida", DatosAccionCorrectivaVencida>;

/** Un incidente ambiental abierto desde un suceso (REQ-AMB-010): el suceso de origen, la ubicación y por qué se abrió. */
export type DatosIncidenteAmbiental = Alcance & {
  incidenteId: string;
  sucesoId: string;
  sucesoNumero: string;
  km: number;
  /** ISO 8601: hora del suceso. */
  horaSuceso: string;
  origenes: OrigenDeIncidente[];
  /** Hubo derrame: va el aviso inmediato a Seguridad del Trabajo (Disposiciones de Seguridad Operativa X.3.5). */
  requiereAvisoASeguridad: boolean;
  estado: EstadoDeIncidente;
  conservarHasta: string;
};

export type DatosImpactoEvaluado = DatosIncidenteAmbiental & {
  magnitud: MagnitudDeImpacto;
  componentes: ComponenteAfectado[];
  version: number;
};

export type DatosMedidaDeContencion = DatosIncidenteAmbiental & {
  medidaId: string;
  /** `AAAA-MM-DD`. */
  aplicadaEl: string;
  evidencias: EvidenciaConHuella[];
  version: number;
};

export type DatosDerrameAvisado = DatosIncidenteAmbiental & {
  avisoId: string;
  /** ISO 8601: cuándo se avisó. */
  avisadoEn: string;
  medio: MedioDeAviso;
  /** Huella del documento de la constancia, si se adjuntó. */
  documentoHuella: string | null;
  version: number;
};

export type DatosIncidenteCerrado = DatosIncidenteAmbiental & {
  /** ISO 8601. */
  cerradoEn: string;
  /** Se cerró sin medidas, con el fundamento de que no hacían falta. */
  conFundamento: boolean;
  medidas: number;
  version: number;
};

export type EventoIncidenteAbierto = Evento<"ambiente.incidente-ambiental-abierto", DatosIncidenteAmbiental>;
export type EventoIncidenteActualizado = Evento<
  "ambiente.incidente-ambiental-actualizado",
  DatosIncidenteAmbiental & Cambios
>;
export type EventoImpactoEvaluado = Evento<"ambiente.impacto-de-incidente-evaluado", DatosImpactoEvaluado>;
export type EventoMedidaDeContencionRegistrada = Evento<
  "ambiente.medida-de-contencion-registrada",
  DatosMedidaDeContencion
>;
export type EventoDerrameAvisado = Evento<"ambiente.derrame-avisado-a-seguridad-del-trabajo", DatosDerrameAvisado>;
export type EventoIncidenteCerrado = Evento<"ambiente.incidente-ambiental-cerrado", DatosIncidenteCerrado>;

/**
 * Un retiro de residuos hasta su disposición final (REQ-AMB-011). Desde la versión 2, sin la obra, el transportista ni el
 * destino: pueden nombrar a una persona (Ley 25.326, art. 4; T1-498).
 */
export type DatosRetiroDeResiduo = Alcance & {
  retiroId: string;
  km: number;
  /** Código del catálogo de tipos de residuo. */
  tipo: string;
  /** La marca de peligroso del catálogo al registrar el retiro. */
  peligroso: boolean;
  cantidad: number;
  unidad: UnidadDeResiduo;
  /** `AAAA-MM-DD`. */
  retiradoEl: string;
  manifiesto: string | null;
  estado: EstadoDeRetiro;
  conservarHasta: string;
};

/** El cierre con la disposición final: un peligroso, siempre con la huella del certificado. */
export type DatosRetiroDeResiduoCerrado = DatosRetiroDeResiduo & {
  dispuestoEl: string;
  certificadoHuella: string | null;
};

/** Una reunión, un convenio o un permiso de paso con su documento (REQ-AMB-012). */
export type DatosRegistroSocial = Alcance & {
  registroId: string;
  clase: ClaseDeRegistroSocial;
  km: number;
  fecha: string;
  venceEl: string | null;
  avisoDiasAntes: number;
  documentoClase: ClaseDeDocumentoSocial;
  /** SHA-256 del documento. */
  huella: string;
  conservarHasta: string;
};

/** Un reclamo de la comunidad, sin los datos de quien reclama (REQ-AMB-012). */
export type DatosReclamo = Alcance & {
  reclamoId: string;
  km: number;
  recibidoEl: string;
  canal: CanalDeReclamo;
  estado: EstadoDeReclamo;
  /** Último día para responder, `AAAA-MM-DD`. */
  responderAntesDel: string;
  /** `AAAA-MM-DD` de la respuesta, si la tiene. */
  respondidoEl: string | null;
  conservarHasta: string;
};

/** La alerta del reclamo sin respuesta pasado su plazo (REQ-AMB-012). */
export type DatosReclamoSinRespuesta = Alcance & {
  reclamoId: string;
  recibidoEl: string;
  responderAntesDel: string;
};

export type EventoRetiroDeResiduoRegistrado = Evento<"ambiente.retiro-de-residuo-registrado", DatosRetiroDeResiduo>;
export type EventoRetiroDeResiduoActualizado = Evento<
  "ambiente.retiro-de-residuo-actualizado",
  DatosRetiroDeResiduo & Cambios
>;
export type EventoRetiroDeResiduoCerrado = Evento<"ambiente.retiro-de-residuo-cerrado", DatosRetiroDeResiduoCerrado>;
export type EventoRegistroSocialRegistrado = Evento<"ambiente.registro-social-registrado", DatosRegistroSocial>;
export type EventoRegistroSocialActualizado = Evento<
  "ambiente.registro-social-actualizado",
  DatosRegistroSocial & Cambios
>;
export type EventoReclamoRecibido = Evento<"ambiente.reclamo-de-la-comunidad-recibido", DatosReclamo>;
export type EventoReclamoActualizado = Evento<"ambiente.reclamo-de-la-comunidad-actualizado", DatosReclamo & Cambios>;
export type EventoReclamoRespondido = Evento<"ambiente.reclamo-de-la-comunidad-respondido", DatosReclamo>;
export type EventoReclamoSinRespuesta = Evento<
  "ambiente.reclamo-de-la-comunidad-sin-respuesta",
  DatosReclamoSinRespuesta
>;

/** Un pedido de información de la AC con su plazo (REQ-AMB-017). Línea y ramal, `null` si es de toda la empresa. */
export type DatosPedidoDeInformacion = {
  pedidoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  /** ISO 8601 con zona horaria. */
  recibidoEn: string;
  /** Nota o expediente de la AC (quién lo pide no se publica: puede ser el nombre de un funcionario). */
  referencia: string | null;
  plazo: PlazoDelPedido;
  /** ISO 8601 con zona horaria: el último instante dentro del plazo. */
  venceEn: string;
  conservarHasta: string;
};

/** Un documento del módulo vinculado a la respuesta de un pedido, con su huella (REQ-AMB-017). */
export type DatosDocumentoDePedido = {
  pedidoId: string;
  documentoId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  clase: ClaseDeDocumentoDePedido;
  origen: OrigenDeDocumento;
  /** El registro del módulo de donde sale; `null` si se subió para el pedido. */
  origenId: string | null;
  /** SHA-256 del archivo. */
  huella: string;
};

export type EventoPedidoDeInformacionRegistrado = Evento<
  "ambiente.pedido-de-informacion-registrado",
  DatosPedidoDeInformacion
>;
export type EventoPedidoDeInformacionActualizado = Evento<
  "ambiente.pedido-de-informacion-actualizado",
  DatosPedidoDeInformacion & Cambios
>;
export type EventoDocumentoAgregadoAlPedido = Evento<
  "ambiente.documento-agregado-al-pedido-de-informacion",
  DatosDocumentoDePedido
>;

// Envíos a la AC con hora y constancia (T1-79). Ni el texto enviado ni el contenido de las fotos. Desde
// la versión 2 tampoco la huella del texto ni la del conjunto: la de un texto corto se adivina probando (T1-498).

/** Lo que va en lugar de las huellas de un envío a la AC: prueba qué se envió a quien tenga la sal de la fila. */
export type HuellasDelEnvioGuardadas = {
  /** La fila de `ambiente.huellas_de_la_auditoria` (`hau_…`), la misma que nombra la auditoría. */
  id: string;
  /** SHA-256 de la sal, la huella del texto y la del conjunto (`src/dominio/compromisoDeHuellas.ts`). */
  compromiso: string;
};

/** La constancia de un envío a la AC: cuándo salió, por qué medio, con qué nota y el compromiso de lo enviado. */
type ConstanciaDeEnvio = {
  /** ISO 8601 con zona horaria: cuándo salió hacia la AC. */
  enviadaEn: string;
  medio: MedioDePresentacion;
  /** La constancia de la entrega: número de nota o expediente. */
  referencia: string;
  huellasGuardadas: HuellasDelEnvioGuardadas;
  /** `cumplido` si salió hasta el vencimiento; si no, `cumplido_tarde`. */
  cumplimiento: Cumplimiento;
};

/** La comunicación a la AC del pasivo preexistente no conocido (REQ-AMB-007; contrato 19.5.1). */
export type DatosPasivoComunicado = Alcance &
  ConstanciaDeEnvio & {
    pasivoDetectadoId: string;
    comunicacionId: string;
    /** SHA-256 de cada foto enviada, en orden. */
    fotos: string[];
    /** ISO 8601: el vencimiento del aviso (20 días hábiles desde la detección). */
    avisoVenceEn: string;
    /** Si el aviso salió tarde: la eximición del contrato 19.5.1 queda en riesgo (la decide una persona). */
    eximicionEnRiesgo: boolean;
  };

/** La respuesta a un pedido de información de la AC (REQ-AMB-017; contrato 19.6.8 y 24.1.5). */
export type DatosRespuestaAPedido = ConstanciaDeEnvio & {
  pedidoId: string;
  respuestaId: string;
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  /** Los documentos vinculados al pedido que salieron con la respuesta, con su huella. */
  documentos: { documentoId: string; huella: string }[];
  /** ISO 8601: el vencimiento del plazo que fijó la AC. */
  venceEn: string;
};

export type EventoPasivoComunicadoALaAc = Evento<
  "ambiente.pasivo-preexistente-comunicado-a-la-ac",
  DatosPasivoComunicado
>;
export type EventoRespuestaAPedidoEnviada = Evento<
  "ambiente.respuesta-a-pedido-de-informacion-enviada",
  DatosRespuestaAPedido
>;
