// Lo único que otro módulo puede importar de red ferroviaria (ADR 0001 y 0009): los eventos que publica, con su
// nombre, versión y forma, los tipos públicos de la red y el puerto de consulta `ConsultasDeRed` (ADR 0009 §2). Solo
// tipos, constantes, interfaces de puertos y funciones puras de `dominio/`; nunca la implementación, que está en
// `consultas.ts` y la inyectan las apps. La documentación de cada evento y del puerto está en SPEC.md.
import type { Evento } from "@crm/eventos";
import type { Coordenada, Coordenadas } from "@crm/red";
import type { QueryExecutorProvider } from "kysely";
import type { CategoriaDeActivo, ClaseDeActivo, UbicacionDelActivo, Vinculo } from "./dominio/activos.ts";
import type { AutoridadVial, SenalDelPaso } from "./dominio/autoridadVial.ts";
import type { CampoSinDato, Capa, SIN_DATO, ValorDeClase, ValoresDeCapa, Via } from "./dominio/capas.ts";
import type { ClaseMeta, ObraComprometida } from "./dominio/claseDeVia.ts";
import type { CondicionLegalDePaso } from "./dominio/condicionLegal.ts";
import type { CapaDelInventario, DatoDeSegmentoCorregido } from "./dominio/correccionDeCapas.ts";
import type { CampoCorregibleDeObra } from "./dominio/datosDeObraDeArte.ts";
import type { CasoDeCorreccion } from "./dominio/datosDePaso.ts";
import type { ObraAdicionalEnCurso, ResultadoDeLaRespuesta } from "./dominio/desafectacion.ts";
import type {
  ConstanciaDeConformidad,
  DestinatarioDeLaHuella,
  ElementoDeLaRed,
  EstadoDeLaCorreccion,
  FuenteDelRelevamiento,
  MedioFehaciente,
  MotivoDeCorreccionNoAplicada,
  ParteDeLaConformidad,
  TipoDeDiscrepancia,
  TipoDeElemento,
} from "./dominio/inventarioDeInicio.ts";
import type { CodigoDeProvincia } from "./dominio/jurisdiccion.ts";
import type { TipoDeLimite } from "./dominio/limites.ts";
import type { CalificacionFechada, CampoDeObraSinDato, DatosDeObraDeArte } from "./dominio/obrasDeArte.ts";
import type {
  AtributosDelPaso,
  CampoDePasoSinDato,
  CampoFijoDePaso,
  DatosFijosDelPaso,
} from "./dominio/pasosANivel.ts";
import type { ExclusionDePrecaucion, Precaucion } from "./dominio/precauciones.ts";
import type { PrestacionesDeUnSegmento } from "./dominio/prestaciones.ts";
import type { LimitesDePatio, TipoDePunto } from "./dominio/puntos.ts";
import type { FORMATO_DEL_INVENTARIO, Omision, RedRecibida } from "./dominio/redRecibida.ts";
import type { AutorizacionDelConcedente, FuncionDeResponsable, TipoDeResponsable } from "./dominio/responsables.ts";
import type { HabilitacionDeObra, SituacionDeTramo } from "./dominio/situacion.ts";
import type { FechaCivil, FUERA_DE_LA_CONCESION, OrigenDelTramo } from "./dominio/tramos.ts";
import type { CambioConVigencia, RespaldoDeDatos } from "./dominio/vigencia.ts";

export type {
  CategoriaDeActivo,
  ClaseDeActivo,
  FilaDelTablero,
  TipoDeVinculo,
  UbicacionDelActivo,
  Vinculo,
} from "./dominio/activos.ts";
export {
  CATEGORIAS_DE_ACTIVO,
  CLASES_DE_ACTIVO,
  CLASES_REGISTRABLES,
  TAXONOMIA_DE_ACTIVOS,
  TIPOS_DE_VINCULO,
} from "./dominio/activos.ts";
export type {
  CampoDeSuperestructura,
  CampoDeSuperestructuraSinDato,
  SuperestructuraSinDato,
  SuperestructuraSinDatoPorLinea,
} from "./dominio/activosLineales.ts";
export { CAMPOS_DE_SUPERESTRUCTURA } from "./dominio/activosLineales.ts";
export type { AutoridadVial, NivelDeAutoridadVial, SenalDelPaso } from "./dominio/autoridadVial.ts";
export { NIVELES_DE_AUTORIDAD_VIAL, SENALES_DEL_PASO } from "./dominio/autoridadVial.ts";
export type {
  CampoSinDato,
  Capa,
  ClaseDeVia,
  HuecoDeCapa,
  HuecosDeCapaPorLinea,
  Intervencion,
  Regimen,
  SinDato,
  ValorDeClase,
  ValoresDeCapa,
  Via,
} from "./dominio/capas.ts";
export { CAPAS, CLASES_DE_VIA, INTERVENCIONES, REGIMENES, SIN_DATO, VIAS } from "./dominio/capas.ts";
export type {
  BrechaDeClase,
  ClaseMeta,
  CriterioDeLaMeta,
  EstadoDeLaClase,
  EstadoDelSegmento,
  ObraComprometida,
} from "./dominio/claseDeVia.ts";
export { plazoParaLaClaseExigida } from "./dominio/claseDeVia.ts";
export type { CondicionLegal, CondicionLegalDePaso } from "./dominio/condicionLegal.ts";
export { CONDICIONES_LEGALES, MULTA_PASO_NO_AUTORIZADO_UP } from "./dominio/condicionLegal.ts";
export type { EstadoDelPedido, ObraAdicionalEnCurso, ResultadoDeLaRespuesta } from "./dominio/desafectacion.ts";
export { DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE, RESULTADOS_DE_LA_RESPUESTA } from "./dominio/desafectacion.ts";
export type {
  ComunicacionDeLaHuella,
  ConstanciaDeConformidad,
  ContenidoDeLaConformidad,
  CorreccionDeLaConformidad,
  DestinatarioDeLaHuella,
  ElementoDeLaRed,
  EstadoDeLaCorreccion,
  FotoDelRelevamiento,
  FuenteDelRelevamiento,
  MedioFehaciente,
  MotivoDeCorreccionNoAplicada,
  ParteDeLaConformidad,
  TipoDeDiscrepancia,
  TipoDeElemento,
} from "./dominio/inventarioDeInicio.ts";
export {
  ATRIBUTOS_COMPARABLES,
  CAPAS_DEL_INVENTARIO,
  DESTINATARIOS_DE_LA_HUELLA,
  DESTINATARIOS_OBLIGATORIOS,
  DIAS_DEL_INFORME_INICIAL,
  ESTADOS_DE_LA_CORRECCION,
  MEDIOS_FEHACIENTES,
  MOTIVOS_DE_CORRECCION_NO_APLICADA,
  PARTES_DE_LA_CONFORMIDAD,
  TIPOS_DE_DISCREPANCIA,
  TIPOS_DE_ELEMENTO,
} from "./dominio/inventarioDeInicio.ts";
export type { CodigoDeProvincia, HuecoDeJurisdiccion } from "./dominio/jurisdiccion.ts";
export { PROVINCIAS } from "./dominio/jurisdiccion.ts";
export type { TipoDeLimite } from "./dominio/limites.ts";
export { TIPOS_DE_LIMITE } from "./dominio/limites.ts";
export type {
  AlcanceDeLaObra,
  Calificacion,
  CalificacionFechada,
  CampoDeObra,
  CampoDeObraDeArte,
  CampoDeObraSinDato,
  CodigoDeEstado,
  ComponenteDeObra,
  DatosDeObraDeArte,
  EstadoDeComponente,
  OrigenDeCalificacion,
  Tablero,
  TipoDeObraDeArte,
} from "./dominio/obrasDeArte.ts";
export {
  CALIFICACIONES,
  CAMPOS_DE_OBRA_DE_ARTE,
  CODIGOS_DE_ESTADO,
  COMPONENTES_DE_OBRA,
  ORIGENES_DE_CALIFICACION,
  TABLEROS,
  TIPOS_DE_OBRA_DE_ARTE,
} from "./dominio/obrasDeArte.ts";
export type {
  AtributosDelPaso,
  CampoDePaso,
  CampoDePasoANivel,
  CampoDePasoSinDato,
  CampoFijoDePaso,
  CaracterDePaso,
  DatosFijosDelPaso,
  ProteccionDePaso,
  TipoDePaso,
} from "./dominio/pasosANivel.ts";
export {
  CAMPOS_DE_PASO_A_NIVEL,
  CAMPOS_FIJOS_DE_PASO,
  CARACTERES_DE_PASO,
  PROTECCIONES_DE_PASO,
  TIPOS_DE_PASO,
} from "./dominio/pasosANivel.ts";
export type { TipoDePrecaucion } from "./dominio/precauciones.ts";
export type { Prestacion, PrestacionesDeUnSegmento } from "./dominio/prestaciones.ts";
export type { LimitesDePatio, TipoDePunto } from "./dominio/puntos.ts";
export { TIPOS_DE_PUNTO } from "./dominio/puntos.ts";
export type {
  AutorizacionDelConcedente,
  FuncionDeResponsable,
  TipoDeResponsable,
} from "./dominio/responsables.ts";
export {
  EMPRESA_CONCESIONARIA,
  FUNCIONES_DE_RESPONSABLE,
  TIPOS_DE_RESPONSABLE,
} from "./dominio/responsables.ts";
export type { HabilitacionDeObra, SituacionDeTramo } from "./dominio/situacion.ts";
export {
  SITUACIONES_DE_TRAMO,
  SITUACIONES_NO_OPERATIVAS,
  SITUACIONES_OPERATIVAS,
} from "./dominio/situacion.ts";
export type { FechaCivil, OrigenDelTramo, SituacionEnLaConcesion } from "./dominio/tramos.ts";
export { FUERA_DE_LA_CONCESION } from "./dominio/tramos.ts";
export type { CambioConVigencia, RespaldoDeDatos } from "./dominio/vigencia.ts";
export type { HuecoDeZona, KmSinZonaPorLinea } from "./dominio/zonas.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_RED_FERROVIARIA = {
  tramoRegistrado: { tipo: "red-ferroviaria.tramo-registrado", version: 1 },
  progresivasCambiadas: { tipo: "red-ferroviaria.progresivas-cambiadas", version: 1 },
  tramoDadoDeBaja: { tipo: "red-ferroviaria.tramo-dado-de-baja", version: 1 },
  elementoDadoDeBaja: { tipo: "red-ferroviaria.elemento-dado-de-baja", version: 1 },
  filaDelListadoIncorporada: { tipo: "red-ferroviaria.fila-del-listado-incorporada", version: 1 },
  filaDelListadoCorregida: { tipo: "red-ferroviaria.fila-del-listado-corregida", version: 1 },
  limiteRegistrado: { tipo: "red-ferroviaria.limite-registrado", version: 1 },
  limiteDadoDeBaja: { tipo: "red-ferroviaria.limite-dado-de-baja", version: 1 },
  jurisdiccionRegistrada: { tipo: "red-ferroviaria.jurisdiccion-registrada", version: 1 },
  listadoImportado: { tipo: "red-ferroviaria.listado-importado", version: 1 },
  situacionCambiada: { tipo: "red-ferroviaria.situacion-cambiada", version: 1 },
  responsableAsignado: { tipo: "red-ferroviaria.responsable-asignado", version: 1 },
  responsableDadoDeBaja: { tipo: "red-ferroviaria.responsable-dado-de-baja", version: 1 },
  responsableAnulado: { tipo: "red-ferroviaria.responsable-anulado", version: 1 },
  segmentoDeCapaRegistrado: { tipo: "red-ferroviaria.segmento-de-capa-registrado", version: 1 },
  claseDeViaCambiada: { tipo: "red-ferroviaria.clase-de-via-cambiada", version: 1 },
  anexoIIIImportado: { tipo: "red-ferroviaria.anexo-iii-importado", version: 1 },
  activosLinealesImportados: { tipo: "red-ferroviaria.activos-lineales-importados", version: 1 },
  zonaRegistrada: { tipo: "red-ferroviaria.zona-registrada", version: 1 },
  limitesDeZonaCambiados: { tipo: "red-ferroviaria.limites-de-zona-cambiados", version: 1 },
  cargaDeZonasCerrada: { tipo: "red-ferroviaria.carga-de-zonas-cerrada", version: 1 },
  puntoRegistrado: { tipo: "red-ferroviaria.punto-registrado", version: 1 },
  coordenadasDelAnexo2Importadas: { tipo: "red-ferroviaria.coordenadas-del-anexo-2-importadas", version: 1 },
  desvioParticularRegistrado: { tipo: "red-ferroviaria.desvio-particular-registrado", version: 2 },
  desvioParticularDadoDeBaja: { tipo: "red-ferroviaria.desvio-particular-dado-de-baja", version: 2 },
  pasosANivelImportados: { tipo: "red-ferroviaria.pasos-a-nivel-importados", version: 1 },
  atributosDePasoANivelCambiados: { tipo: "red-ferroviaria.atributos-de-paso-a-nivel-cambiados", version: 1 },
  datosFijosDePasoANivelCompletados: {
    tipo: "red-ferroviaria.datos-fijos-de-paso-a-nivel-completados",
    version: 1,
  },
  condicionLegalDePasoCorregida: { tipo: "red-ferroviaria.condicion-legal-de-paso-corregida", version: 1 },
  condicionLegalDePasoCambiada: { tipo: "red-ferroviaria.condicion-legal-de-paso-cambiada", version: 1 },
  accionLegalDePasoRegistrada: { tipo: "red-ferroviaria.accion-legal-de-paso-registrada", version: 2 },
  pasoANivelDadoDeBaja: { tipo: "red-ferroviaria.paso-a-nivel-dado-de-baja", version: 1 },
  autoridadVialDePasoAsignada: { tipo: "red-ferroviaria.autoridad-vial-de-paso-asignada", version: 1 },
  senalDePasoColocada: { tipo: "red-ferroviaria.senal-de-paso-colocada", version: 2 },
  obrasDeArteImportadas: { tipo: "red-ferroviaria.obras-de-arte-importadas", version: 1 },
  obraDeArteCalificada: { tipo: "red-ferroviaria.obra-de-arte-calificada", version: 2 },
  activoRegistrado: { tipo: "red-ferroviaria.activo-registrado", version: 1 },
  ejeRegistrado: { tipo: "red-ferroviaria.eje-registrado", version: 1 },
  desafectacionPedida: { tipo: "red-ferroviaria.desafectacion-pedida", version: 1 },
  desafectacionRespondida: { tipo: "red-ferroviaria.desafectacion-respondida", version: 1 },
  tramoDesafectado: { tipo: "red-ferroviaria.tramo-desafectado", version: 1 },
  inventarioDeInicioCongelado: { tipo: "red-ferroviaria.inventario-de-inicio-congelado", version: 1 },
  actaDeTdPRegistrada: { tipo: "red-ferroviaria.acta-de-tdp-registrada", version: 1 },
  actaDeTdPDescartada: { tipo: "red-ferroviaria.acta-de-tdp-descartada", version: 1 },
  discrepanciaRegistrada: { tipo: "red-ferroviaria.discrepancia-registrada", version: 2 },
  informeInicialCerrado: { tipo: "red-ferroviaria.informe-inicial-cerrado", version: 1 },
  conformidadDeCorreccionesRegistrada: {
    tipo: "red-ferroviaria.conformidad-de-correcciones-registrada",
    version: 1,
  },
  lineaRegistrada: { tipo: "red-ferroviaria.linea-registrada", version: 1 },
  ramalRegistrado: { tipo: "red-ferroviaria.ramal-registrado", version: 1 },
  nombreCorregido: { tipo: "red-ferroviaria.nombre-corregido", version: 1 },
  kmDeEstacionCorregido: { tipo: "red-ferroviaria.km-de-estacion-corregido", version: 1 },
  datosDeEstacionCorregidos: { tipo: "red-ferroviaria.datos-de-estacion-corregidos", version: 1 },
  datosDePasoANivelCorregidos: { tipo: "red-ferroviaria.datos-de-paso-a-nivel-corregidos", version: 1 },
  datosDeObraDeArteCorregidos: { tipo: "red-ferroviaria.datos-de-obra-de-arte-corregidos", version: 1 },
  segmentoDeCapaCorregido: { tipo: "red-ferroviaria.segmento-de-capa-corregido", version: 1 },
  segmentoDeCapaPartido: { tipo: "red-ferroviaria.segmento-de-capa-partido", version: 1 },
  segmentosDeCapaCorridos: { tipo: "red-ferroviaria.segmentos-de-capa-corridos", version: 1 },
  inicioDeImportacionCorregido: { tipo: "red-ferroviaria.inicio-de-importacion-corregido", version: 1 },
  precaucionIncorporada: { tipo: "red-ferroviaria.precaucion-incorporada", version: 1 },
  precaucionExcluida: { tipo: "red-ferroviaria.precaucion-excluida", version: 1 },
} as const;

/** El alta de una línea de la concesión en la carga inicial (T1-379). */
export type DatosLineaRegistrada = { codigo: string; nombre: string };

export type EventoLineaRegistrada = Evento<"red-ferroviaria.linea-registrada", DatosLineaRegistrada>;

/** El alta de un ramal en la carga inicial, sin tramos: no forma parte de la concesión hasta que tiene uno (T1-379). */
export type DatosRamalRegistrado = { id: string; linea: string; nombre: string };

export type EventoRamalRegistrado = Evento<"red-ferroviaria.ramal-registrado", DatosRamalRegistrado>;

/**
 * La corrección del nombre mal escrito de una línea, un ramal o una estación (T1-379). El código o el id no cambia. No
 * es un cambio de nombre con acto y fecha, y no toca lo ya congelado o emitido con el nombre anterior.
 */
export type DatosNombreCorregido = {
  de: "linea" | "ramal" | "estacion";
  id: string;
  linea: string;
  /** El ramal, o el de la estación; `null` si es una línea. */
  ramal: string | null;
  anterior: string;
  nombre: string;
  motivo: string;
};

export type EventoNombreCorregido = Evento<"red-ferroviaria.nombre-corregido", DatosNombreCorregido>;

/** La corrección del km de una estación, apeadero, puerto o patio desde una fecha (T1-379; REQ-RED-033). */
export type DatosKmDeEstacionCorregido = {
  estacionId: string;
  linea: string;
  ramal: string;
  kmAnterior: number;
  km: number;
  vigenteDesde: FechaCivil;
  cambio: CambioConVigencia;
};

export type EventoKmDeEstacionCorregido = Evento<
  "red-ferroviaria.km-de-estacion-corregido",
  DatosKmDeEstacionCorregido
>;

/** Un tramo concesionado de un ramal, con el origen que lo respalda y su vigencia (REQ-RED-001). */
export type TramoConcesionado = {
  tramoId: string;
  linea: string;
  ramal: string;
  /** Progresivas globales del ramal, con tres decimales; pueden ser descendentes. */
  kmDesde: number;
  kmHasta: number;
  origen: OrigenDelTramo;
  /** Desde cuándo rige (inclusive) y su baja (exclusive; `null` mientras rige). */
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

export type DatosTramoRegistrado = TramoConcesionado;

export type EventoTramoRegistrado = Evento<"red-ferroviaria.tramo-registrado", DatosTramoRegistrado>;

/**
 * Una versión de un tramo (REQ-RED-003 y REQ-RED-033): todas las de un tramo comparten `tramoId` (el id de la
 * primera) y no rigen a la vez. `cambio` es el cambio que la creó, con su acto o fundamento, autor y marca de
 * retroactivo; `null` en la primera versión, que sale del alta (su origen es el anexo I o el acto de afectación).
 */
export type VersionDeTramo = TramoConcesionado & {
  versionId: string;
  cambio: CambioConVigencia | null;
};

/** Progresivas de una versión, en los datos de `red-ferroviaria.progresivas-cambiadas`. */
export type ProgresivasDeVersion = Pick<
  VersionDeTramo,
  "versionId" | "kmDesde" | "kmHasta" | "vigenteDesde" | "vigenteHasta"
>;

export type DatosProgresivasCambiadas = {
  tramoId: string;
  linea: string;
  ramal: string;
  anterior: ProgresivasDeVersion;
  nueva: ProgresivasDeVersion;
  cambio: CambioConVigencia;
};

export type EventoProgresivasCambiadas = Evento<"red-ferroviaria.progresivas-cambiadas", DatosProgresivasCambiadas>;

/** La respuesta del Concedente a un pedido de desafectación (contrato 6.3.4). */
export type RespuestaAlPedidoDeDesafectacion = {
  resultado: ResultadoDeLaRespuesta;
  acto: string;
  actoFecha: FechaCivil;
  fundamento: string | null;
  /** Desde cuándo rige la desafectación aprobada (la fecha del acto, salvo otra); `null` si se rechazó. */
  vigenteDesde: FechaCivil | null;
  /**
   * Los tramos del pedido que la aprobación no tocó porque el Concedente ya les había dado la baja por su cuenta
   * (contrato 6.3.6 y 6.3.7). Solo viene cuando hay alguno; queda en la respuesta de la escritura, en el evento
   * `desafectacion-respondida` y en la auditoría (la lectura de los pedidos no lo reconstruye). Campo opcional: el
   * evento sigue en su versión 1.
   */
  omitidos?: TramoOmitidoEnLaAprobacion[];
};

/** Un tramo de un pedido aprobado que ya estaba dado de baja (contrato 6.3.6 y 6.3.7): el alcance no cambia. */
export type TramoOmitidoEnLaAprobacion = {
  tramoId: string;
  /** Desde cuándo rige la baja que ya tenía. */
  bajaEl: FechaCivil;
  /** El acto que le dio la baja; `null` si la baja no tiene un cambio de desafectación registrado. */
  acto: string | null;
  /** «Tramo <id> ya dado de baja el <fecha> (<acto>): la aprobación no lo toca». */
  detalle: string;
};

/**
 * Un pedido de desafectación de tramos ante el Concedente (REQ-RED-032; contrato 6.3.1 a 6.3.4): la comunicación con
 * los tramos y las razones, las obras adicionales en curso que informó quien lo pidió, el día del pedido y el último
 * día para la respuesta (30 días corridos), y la respuesta cuando llega.
 */
export type PedidoDeDesafectacion = {
  pedidoId: string;
  linea: string;
  tramoIds: string[];
  comunicacion: string;
  razones: string;
  pedidoEl: FechaCivil;
  venceEl: FechaCivil;
  obrasAdicionalesEnCurso: ObraAdicionalEnCurso[];
  respuesta: RespuestaAlPedidoDeDesafectacion | null;
};

export type DatosDesafectacionPedida = Omit<PedidoDeDesafectacion, "respuesta">;

export type EventoDesafectacionPedida = Evento<"red-ferroviaria.desafectacion-pedida", DatosDesafectacionPedida>;

export type DatosDesafectacionRespondida = {
  pedidoId: string;
  linea: string;
  tramoIds: string[];
  respuesta: RespuestaAlPedidoDeDesafectacion;
};

export type EventoDesafectacionRespondida = Evento<
  "red-ferroviaria.desafectacion-respondida",
  DatosDesafectacionRespondida
>;

/**
 * Un tramo que deja el alcance de la concesión (REQ-RED-032): su última versión con la baja desde la fecha del acto,
 * el pedido que lo originó (`null` si el Concedente desafectó por su cuenta, contrato 6.3.6 y 6.3.7) y el cambio.
 */
export type TramoDesafectado = TramoConcesionado & {
  versionId: string;
  pedidoId: string | null;
  cambio: CambioConVigencia;
};

export type DatosTramoDesafectado = TramoDesafectado;

export type EventoTramoDesafectado = Evento<"red-ferroviaria.tramo-desafectado", DatosTramoDesafectado>;

/** Los km concesionados de una línea a una fecha: los tramos del alcance que rigen ese día (REQ-RED-001 y 032). */
export type KmConcesionadosPorLinea = { linea: string; tramos: number; km: number };

/** Un límite de la concesión (REQ-RED-007): un punto ramal + km con su tipo y la fuente que lo fija. */
export type LimiteDeLaConcesion = {
  limiteId: string;
  linea: string;
  ramal: string;
  km: number;
  tipo: TipoDeLimite;
  fuente: string;
  descripcion: string | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

export type DatosLimiteRegistrado = LimiteDeLaConcesion;

export type EventoLimiteRegistrado = Evento<"red-ferroviaria.limite-registrado", DatosLimiteRegistrado>;

/**
 * La baja de un límite de la concesión que se cargó mal (REQ-RED-007; T1-433). Deja de contar a toda fecha, también
 * anterior. Lo que se movió de lado sale entero: los tramos que entran a la concesión y, a la fecha de la baja, las
 * estaciones y las obras de arte que cambian de alcance.
 */
export type DatosLimiteDadoDeBaja = {
  limite: LimiteDeLaConcesion;
  motivo: string;
  /** El límite correcto, si se cargó en la misma baja. */
  enSuLugar: LimiteDeLaConcesion | null;
  /** Filas del listado de ramales que estaban fuera de la concesión y ahora tienen su tramo. */
  tramosIncorporados: { tramoId: string; kmDesde: number; kmHasta: number; pagina: number; fila: number }[];
  /**
   * Las que siguen sin tramo: porque se superponen (REQ-RED-002) con `tramoId`, cargado antes o en esta misma baja, o porque
   * ya estaban sin tramo a propósito (T1-497). `detalle` dice por qué y cómo se incorporan esas últimas.
   */
  filasQueNoEntran: ({ kmDesde: number; kmHasta: number; pagina: number; fila: number } & (
    | { motivo: "superposicion"; tramoId: string }
    | { motivo: "fila-sin-tramo"; detalle: string }
  ))[];
  cambiosDeAlcance: {
    tipo: "estacion" | "obra-de-arte";
    id: string;
    km: number;
    alcance: "concesion" | "fuera-de-la-concesion";
  }[];
};

export type EventoLimiteDadoDeBaja = Evento<"red-ferroviaria.limite-dado-de-baja", DatosLimiteDadoDeBaja>;

/** Dónde está una fila en el listado de ramales del PBCP de su línea (anexo 1). */
type OrigenEnElListado = { linea: string; pagina: number; fila: number };

/**
 * La baja de un tramo que se incorporó por error (REQ-RED-007; T1-497). Deja de contar a toda fecha, también anterior. No
 * lleva el motivo, que es texto libre: está en la auditoría.
 */
export type DatosTramoDadoDeBaja = OrigenEnElListado & {
  tramoId: string;
  ramal: string;
  /** Los km que tenía al darlo de baja. */
  kmDesde: number;
  kmHasta: number;
  /** Desde cuándo regía. */
  vigenteDesde: FechaCivil;
  /** El tramo que entró en su lugar en la misma operación. */
  reemplazadoPor: string | null;
};
export type EventoTramoDadoDeBaja = Evento<"red-ferroviaria.tramo-dado-de-baja", DatosTramoDadoDeBaja>;

/** Lo que se da de baja por mal cargado además de un tramo o un límite (T1-514). */
export type TipoDeElementoDadoDeBaja = "estacion" | "paso-a-nivel" | "obra-de-arte" | "segmento-de-capa";

/**
 * La baja de una estación, un paso a nivel, una obra de arte o un segmento de capa que se cargó por error (REQ-RED-004 y
 * REQ-RED-007; T1-514). Deja de contar a toda fecha, también anterior: no es la de un paso que existió y se cerró
 * (`red-ferroviaria.paso-a-nivel-dado-de-baja`). No lleva el motivo, que es texto libre: está en la auditoría.
 */
export type DatosElementoDadoDeBaja = {
  tipo: TipoDeElementoDadoDeBaja;
  /** El `estacionId`, el `pasoANivelId`, el `obraDeArteId` o el `segmentoId`. */
  elementoId: string;
  linea: string;
  ramal: string;
  /** Dónde estaba al darlo de baja; los dos iguales si es un punto. */
  kmDesde: number;
  kmHasta: number;
  /** La capa del segmento; `null` en los demás. */
  capa: string | null;
  /** Desde cuándo regía. */
  vigenteDesde: FechaCivil;
};
export type EventoElementoDadoDeBaja = Evento<"red-ferroviaria.elemento-dado-de-baja", DatosElementoDadoDeBaja>;

/** Una fila cargada sin tramo que entra a la concesión, sola o en lugar de los tramos con que se superpone (T1-497). */
export type DatosFilaDelListadoIncorporada = OrigenEnElListado & {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  tramoId: string;
  /** Los tramos que se dieron de baja para que entre. */
  enLugarDe: string[];
};
export type EventoFilaDelListadoIncorporada = Evento<
  "red-ferroviaria.fila-del-listado-incorporada",
  DatosFilaDelListadoIncorporada
>;

/** Lo que dice una fila del listado de ramales (REQ-RED-004). */
export type FilaDelListadoDeRamales = {
  ramal: string;
  entre: string | null;
  kmDesde: number;
  kmHasta: number;
  /** La longitud como está impresa, aunque no coincida con los km. */
  longitudImpresa: number;
  vias: number | null;
  kmViaImpreso: number | null;
  situacion: "en-operacion" | "sin-operacion";
};

/** La corrección de una fila mal cargada (REQ-RED-004; T1-497). Tampoco lleva el motivo. */
export type DatosFilaDelListadoCorregida = OrigenEnElListado & {
  antes: FilaDelListadoDeRamales;
  ahora: FilaDelListadoDeRamales;
  /** El tramo de la fila, ya corregida; `null` si no tiene. */
  tramoId: string | null;
  /** El que tenía, si la corrección lo cambió por otro. */
  tramoDadoDeBaja: string | null;
};
export type EventoFilaDelListadoCorregida = Evento<
  "red-ferroviaria.fila-del-listado-corregida",
  DatosFilaDelListadoCorregida
>;

/**
 * Una importación de un listado del pliego (REQ-RED-002 y REQ-RED-004): el archivo con su huella, la cuenta de filas
 * del informe y cuántas filas cargó esta vez (0 si el archivo ya estaba cargado). El informe completo queda en el
 * módulo; los tramos concesionados que carga salen cada uno en su `red-ferroviaria.tramo-registrado`.
 */
export type DatosListadoImportado = {
  importacionId: string;
  linea: string;
  listado: "ramales";
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number; totales: number };
  tramosNuevos: number;
};

export type EventoListadoImportado = Evento<"red-ferroviaria.listado-importado", DatosListadoImportado>;

/** Una provincia, con su código ISO 3166-2:AR y su nombre. */
export type Provincia = { codigo: CodigoDeProvincia; nombre: string };

/** Un segmento de jurisdicción de la red (REQ-RED-020): provincia y, si están, departamento y municipio. */
export type JurisdiccionDeLaRed = {
  jurisdiccionId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  provincia: Provincia;
  departamento: string | null;
  municipio: string | null;
  fuente: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

export type DatosJurisdiccionRegistrada = JurisdiccionDeLaRed;

export type EventoJurisdiccionRegistrada = Evento<
  "red-ferroviaria.jurisdiccion-registrada",
  DatosJurisdiccionRegistrada
>;

/**
 * La situación de un tramo durante una vigencia (REQ-RED-005): la situación, su causa, el cambio que la respalda (fecha
 * desde y acto o fundamento) y, si lo volvió a poner en operación, la habilitación de la obra que lo rehabilitó.
 */
export type SituacionDelTramo = {
  situacionId: string;
  tramoId: string;
  linea: string;
  ramal: string;
  situacion: SituacionDeTramo;
  causa: string;
  habilitacion: HabilitacionDeObra | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/** Las dos situaciones, con su `causa` y el `fundamento` de su cambio como «[reservado]» (T1-422; Ley 25.326). */
export type DatosSituacionCambiada = {
  tramoId: string;
  linea: string;
  ramal: string;
  /** La situación que deja de regir, con su baja (la fecha del cambio); `null` si es la primera del tramo. */
  anterior: SituacionDelTramo | null;
  nueva: SituacionDelTramo;
};

export type EventoSituacionCambiada = Evento<"red-ferroviaria.situacion-cambiada", DatosSituacionCambiada>;

/** El instrumento que respalda a un responsable: el acto del cambio y su fecha. */
export type InstrumentoDelResponsable = { acto: string; fecha: FechaCivil | null };

/**
 * Un responsable asignado a un segmento ramal + km para una función (REQ-RED-006), con el instrumento que lo respalda,
 * la autorización del Concedente si es un subcontratista y su vigencia.
 */
export type ResponsableDeLaRed = {
  responsableId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  funcion: FuncionDeResponsable;
  empresa: string;
  tipo: TipoDeResponsable;
  instrumento: InstrumentoDelResponsable;
  autorizacion: AutorizacionDelConcedente | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/** Con el `fundamento` de su cambio como «[reservado]» (T1-422; Ley 25.326): lo que dice está en el módulo. */
export type DatosResponsableAsignado = ResponsableDeLaRed;

export type EventoResponsableAsignado = Evento<"red-ferroviaria.responsable-asignado", DatosResponsableAsignado>;

/** La asignación con su baja, el fin que tenía si la baja lo adelantó (T1-422) y el cambio que se la puso. */
export type DatosResponsableDadoDeBaja = ResponsableDeLaRed & {
  finAnterior: FechaCivil | null;
  baja: CambioConVigencia;
};

export type EventoResponsableDadoDeBaja = Evento<
  "red-ferroviaria.responsable-dado-de-baja",
  DatosResponsableDadoDeBaja
>;

/**
 * Lo que decía una asignación que se cargó por error y se anuló (REQ-RED-006; T1-422). Deja de contar a toda fecha, también
 * anterior. No lleva el motivo, que es texto libre: está en la auditoría.
 */
export type DatosResponsableAnulado = Omit<ResponsableDeLaRed, "instrumento" | "autorizacion" | "cambio">;

export type EventoResponsableAnulado = Evento<"red-ferroviaria.responsable-anulado", DatosResponsableAnulado>;

/** La fila del anexo III o del listado de activos lineales (REQ-RED-011) de la que sale un segmento. */
export type OrigenDelSegmento = {
  tipo: "anexo-iii" | "activos-lineales";
  linea: string;
  archivo: string;
  pagina: number;
  fila: number;
};

/**
 * Un segmento de una capa de atributos de la vía (REQ-RED-008) en una versión: ramal + km desde + km hasta, la vía (en
 * doble vía, la ascendente y la descendente son segmentos distintos), el valor de la capa, la fila del anexo III de la
 * que sale (si sale de ahí), su vigencia y el cambio que la respalda. Todas las versiones de un segmento comparten
 * `segmentoId` (el id de la primera).
 */
export type SegmentoDeCapaDeLaRed = {
  [C in Capa]: {
    segmentoId: string;
    versionId: string;
    linea: string;
    ramal: string;
    capa: C;
    via: Via;
    kmDesde: number;
    kmHasta: number;
    valor: ValoresDeCapa[C];
    origen: OrigenDelSegmento | null;
    vigenteDesde: FechaCivil;
    vigenteHasta: FechaCivil | null;
    /** El último cambio, el que creó la versión. */
    cambio: CambioConVigencia;
    /**
     * Qué cambio respalda cada dato que tiene la versión (`via`, `kmDesde`, `kmHasta`, `inicio`, `valor/<dato>`), del más
     * viejo al más nuevo: corregir uno no le quita a los demás su acto o su fundamento.
     */
    respaldos: RespaldoDeDatos[];
  };
}[Capa];

/**
 * Con `corrimientos`, se cargó con vigencia desde antes de correr su tramo (T1-517): los km de arriba valen hasta
 * `vigenteHasta`, y desde ahí van los de cada corrimiento. En el evento, el fundamento de una velocidad o de una carga por eje
 * es «[reservado]»: es el del RTV (T2-01; Ley 25.326).
 */
export type DatosSegmentoDeCapaRegistrado = SegmentoDeCapaDeLaRed & { corrimientos?: CorrimientoDeSegmento[] };

export type EventoSegmentoDeCapaRegistrado = Evento<
  "red-ferroviaria.segmento-de-capa-registrado",
  DatosSegmentoDeCapaRegistrado
>;

/** Un segmento de la capa de clase de vía (REQ-RED-009). */
export type SegmentoDeClaseDeLaRed = Extract<SegmentoDeCapaDeLaRed, { capa: "clase" }>;

export type DatosClaseDeViaCambiada = {
  segmentoId: string;
  linea: string;
  ramal: string;
  /** La versión que deja de regir, con su baja (la fecha del cambio). */
  anterior: SegmentoDeClaseDeLaRed;
  nueva: SegmentoDeClaseDeLaRed;
};

export type EventoClaseDeViaCambiada = Evento<"red-ferroviaria.clase-de-via-cambiada", DatosClaseDeViaCambiada>;

/**
 * La corrección de un segmento de las capas que congela el Acta de TdP, o la carga de su clase recibida (T1-444). Cada
 * dato corregido lleva lo que decía y los días en que vale el nuevo; `null` es «sin dato».
 *
 * Los km de `corregidos` van en la numeración en que se los pidió. `kmPorNumeracion` viene solo si los días corregidos tienen
 * más de una, porque en el ramal se corrió un tramo (T1-517), o si `corregidos` no dice lo mismo que quedó guardado: los dice
 * todos, cada uno con el número que tuvo esos días y en el extremo que cambió en la versión de esos días (T1-556).
 * `corrimientos` viene solo si se corrigió el inicio para atrás, pasando el día en que se corrió su tramo: los días agregados
 * van con los km de `antes`, y desde cada `vigenteDesde`, con los de `despues`.
 *
 * En el evento, `motivo` es «[reservado]» si la corrección es de velocidad o de carga por eje: es el fundamento del RTV
 * (T2-01; Ley 25.326).
 */
export type DatosSegmentoDeCapaCorregido = {
  segmentoId: string;
  linea: string;
  ramal: string;
  capa: CapaDelInventario;
  caso: CasoDeCorreccion;
  corregidos: DatoDeSegmentoCorregido[];
  kmPorNumeracion?: DatoDeSegmentoCorregido[];
  corrimientos?: CorrimientoDeSegmento[];
  acto: string | null;
  actoFecha: FechaCivil | null;
  motivo: string;
};

export type EventoSegmentoDeCapaCorregido = Evento<
  "red-ferroviaria.segmento-de-capa-corregido",
  DatosSegmentoDeCapaCorregido
>;

/**
 * Un segmento de clase de vía partido en un km (T1-468). Los km menores siguen en `segmentoId` y los mayores pasan a
 * `segmentoNuevoId`, con todas sus versiones. Ninguna clase cambia en ningún km ni en ningún día. `km` va en la numeración
 * en que se lo pidió; `cortes` viene solo si en otros días el mismo punto de la vía tenía otro número (T1-517),
 * o si el tramo se había invertido: con `invertido`, esos días `segmentoId` tiene los km mayores.
 */
export type DatosSegmentoDeCapaPartido = {
  segmentoId: string;
  segmentoNuevoId: string;
  linea: string;
  ramal: string;
  capa: "clase";
  km: number;
  cortes?: CorteDeSegmento[];
  motivo: string;
};

export type EventoSegmentoDeCapaPartido = Evento<
  "red-ferroviaria.segmento-de-capa-partido",
  DatosSegmentoDeCapaPartido
>;

/** El km del corte de una partición, los días de una numeración. */
export type CorteDeSegmento = {
  km: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  invertido?: true;
};

/** Los km de unos días de un segmento, antes y después de correrse con su tramo. */
export type CorrimientoDeSegmento = {
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  antes: { kmDesde: number; kmHasta: number };
  despues: { kmDesde: number; kmHasta: number };
};

/**
 * Las capas de la vía que se corrieron con su tramo (T1-507). Un segmento sin `corrimientos` es una parte que no se movió:
 * se partió porque cubría más que el tramo. Sin el motivo ni el autor, que quedan en la auditoría.
 */
export type DatosSegmentosDeCapaCorridos = {
  tramoId: string;
  linea: string;
  ramal: string;
  /** Desde cuándo rigen los km nuevos del tramo. */
  vigenteDesde: FechaCivil;
  segmentos: {
    segmentoId: string;
    capa: Capa;
    via: Via;
    /** El segmento del que salió, si nació al partirlo; trae toda su historia. */
    partidoDe: string | null;
    corrimientos: CorrimientoDeSegmento[];
  }[];
};

export type EventoSegmentosDeCapaCorridos = Evento<
  "red-ferroviaria.segmentos-de-capa-corridos",
  DatosSegmentosDeCapaCorridos
>;

/**
 * El inicio corregido de una vez en los segmentos de una importación del anexo III o de los activos lineales (T1-444).
 * `corridos` viene solo si el inicio nuevo es de antes de correr un tramo (T1-517): los segmentos que esos días tenían otros km.
 * En el evento, `motivo` es «[reservado]» si alguno es de velocidad o de carga por eje (T2-01; Ley 25.326).
 */
export type DatosInicioDeImportacionCorregido = {
  importacionId: string;
  linea: string;
  listado: "anexo-iii" | "activos-lineales";
  inicioAnterior: FechaCivil;
  inicio: FechaCivil;
  segmentoIds: string[];
  corridos?: { segmentoId: string; corrimientos: CorrimientoDeSegmento[] }[];
  acto: string | null;
  actoFecha: FechaCivil | null;
  motivo: string;
};

export type EventoInicioDeImportacionCorregido = Evento<
  "red-ferroviaria.inicio-de-importacion-corregido",
  DatosInicioDeImportacionCorregido
>;

/** Una importación de las tablas de clase de vía del anexo III de una línea (REQ-RED-008 y REQ-RED-009). */
export type DatosAnexoIIIImportado = {
  importacionId: string;
  linea: string;
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  /** Segmentos de todas las capas que cargó esta vez (0 si el archivo ya estaba cargado). */
  segmentosNuevos: number;
};

export type EventoAnexoIIIImportado = Evento<"red-ferroviaria.anexo-iii-importado", DatosAnexoIIIImportado>;

/** Una importación del listado de activos lineales de una línea (REQ-RED-011). */
export type DatosActivosLinealesImportados = {
  importacionId: string;
  linea: string;
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  /** Segmentos de superestructura que cargó esta vez (0 si el archivo ya estaba cargado). */
  segmentosNuevos: number;
};

export type EventoActivosLinealesImportados = Evento<
  "red-ferroviaria.activos-lineales-importados",
  DatosActivosLinealesImportados
>;

/** Un límite de una zona: el ramal y sus km (pueden ser descendentes). */
export type LimiteDeZona = { ramal: string; kmDesde: number; kmHasta: number };

/**
 * Una zona de vía para el registro de inspecciones (REQ-RED-021) en una versión de sus límites: la línea, el código y
 * el nombre (la división, por defecto), la fuente, los límites por ramal y km, su vigencia y el cambio que la respalda
 * (REQ-RED-033). Todas las versiones de una zona comparten `zonaId`.
 */
export type ZonaDeLaRed = {
  zonaId: string;
  linea: string;
  codigo: string;
  nombre: string;
  fuente: string;
  limites: LimiteDeZona[];
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

export type DatosZonaRegistrada = ZonaDeLaRed;

export type EventoZonaRegistrada = Evento<"red-ferroviaria.zona-registrada", DatosZonaRegistrada>;

export type DatosLimitesDeZonaCambiados = {
  zonaId: string;
  linea: string;
  /** La versión que deja de regir, con su baja (la fecha del cambio). */
  anterior: ZonaDeLaRed;
  nueva: ZonaDeLaRed;
};

export type EventoLimitesDeZonaCambiados = Evento<
  "red-ferroviaria.limites-de-zona-cambiados",
  DatosLimitesDeZonaCambiados
>;

/** El cierre de la carga de las zonas de una línea a una fecha: cada km operativo está en una zona (REQ-RED-021). */
export type CierreDeZonas = {
  cierreId: string;
  linea: string;
  fecha: FechaCivil;
  /** Las zonas vigentes de la línea en esa fecha. */
  zonas: number;
  /** Los km operativos de la línea en esa fecha, todos con zona. */
  kmOperativos: number;
  actor: string;
};

export type DatosCargaDeZonasCerrada = CierreDeZonas;

export type EventoCargaDeZonasCerrada = Evento<"red-ferroviaria.carga-de-zonas-cerrada", DatosCargaDeZonasCerrada>;

/** La posición de una estación del anexo 2 (REQ-RED-012): tal como la imprime y en grados decimales (WGS 84). */
export type CoordenadasDelPunto = {
  latitud: number;
  longitud: number;
  latitudOriginal: string;
  longitudOriginal: string;
  /** La fila del anexo 2 de la que sale; `null` si es de una corrección (T1-420). */
  origen: { linea: string; archivo: string; pagina: number; fila: number } | null;
};

/**
 * Una estación, apeadero, puerto o patio de la red (REQ-RED-012). El punto (ramal, nombre y km con su vigencia) es el
 * de `red.estaciones` de `plataforma/red`, con su id (`estacionId`); el módulo le suma el tipo, los límites del patio,
 * la fuente y la posición del anexo 2 (ADR 0009 §1).
 */
export type PuntoDeLaRed = {
  estacionId: string;
  linea: string;
  ramal: string;
  tipo: TipoDePunto;
  nombre: string;
  km: number;
  /** Solo un patio: los km de inicio y fin de su límite sobre la vía principal. */
  limitesDePatio: LimitesDePatio | null;
  fuente: string;
  /** La vigencia del km del punto en la red. */
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  coordenadas: CoordenadasDelPunto | null;
  /**
   * REQ-RED-007 (desde T1-12): `fuera-de-la-concesion` si el punto queda más allá de un límite de la concesión de su
   * ramal que rige en la fecha consultada (Posadas km 598,199, más allá de Garupá km 582,400). Lo traen las lecturas a
   * una fecha.
   */
  alcance?: "concesion" | "fuera-de-la-concesion";
};

/** Lo que cambió de una estación en una corrección, con los días en que vale (baja exclusive). */
type CorregidoDeEstacion<C extends string, V> = {
  campo: C;
  anterior: V;
  valor: V;
  vigenteDesde: FechaCivil;
  /** El día en que empieza el valor siguiente, si ya había uno; `null` si es el último. */
  vigenteHasta: FechaCivil | null;
};

/**
 * La corrección del tipo, los límites de patio, el km o la posición de una estación (T1-420; REQ-RED-012 y REQ-RED-033):
 * `mal-cargado` vale desde el principio de lo equivocado y `cambio`, desde un día. Si el km cambió un día se publica además
 * `red-ferroviaria.km-de-estacion-corregido`; el mal cargado (T1-651) sale solo en este, con los días en que regía. No lleva el motivo, que es un texto libre (Ley 25.326).
 */
export type DatosDeEstacionCorregidos = {
  estacionId: string;
  linea: string;
  ramal: string;
  caso: "mal-cargado" | "cambio";
  corregidos: (
    | CorregidoDeEstacion<"tipo", TipoDePunto>
    | CorregidoDeEstacion<"limitesDePatio", LimitesDePatio | null>
    | CorregidoDeEstacion<"km", number>
    /** En grados decimales (WGS 84); `null`, sin posición. */
    | CorregidoDeEstacion<"posicion", { latitud: number; longitud: number } | null>
  )[];
};

export type EventoDatosDeEstacionCorregidos = Evento<
  "red-ferroviaria.datos-de-estacion-corregidos",
  DatosDeEstacionCorregidos
>;

export type DatosPuntoRegistrado = Omit<PuntoDeLaRed, "coordenadas" | "vigenteHasta">;

export type EventoPuntoRegistrado = Evento<"red-ferroviaria.punto-registrado", DatosPuntoRegistrado>;

/** Una importación de las coordenadas del anexo 2 de una línea (REQ-RED-012 y REQ-RED-004). */
export type DatosCoordenadasDelAnexo2Importadas = {
  importacionId: string;
  linea: string;
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  /** Estaciones con posición cargada por esta importación (0 si el archivo ya estaba cargado). */
  coordenadasNuevas: number;
};

export type EventoCoordenadasDelAnexo2Importadas = Evento<
  "red-ferroviaria.coordenadas-del-anexo-2-importadas",
  DatosCoordenadasDelAnexo2Importadas
>;

/**
 * Un desvío particular (REQ-RED-012; técnico 5.5.1 inc. 7 y 8): el empalme con la red (ramal y km), el titular, la
 * habilitación (desde cuándo rige, con su acto) y la baja (exclusiva, con su acto; `null` mientras está habilitado).
 */
export type DesvioParticular = {
  desvioId: string;
  linea: string;
  ramal: string;
  km: number;
  titular: string;
  descripcion: string | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  habilitacion: CambioConVigencia;
  baja: CambioConVigencia | null;
};

/** Sin el titular ni la descripción, que pueden nombrar a una persona (T1-500; Ley 25.326): están en el módulo. */
export type DatosDesvioParticularRegistrado = Omit<DesvioParticular, "titular" | "descripcion">;

export type EventoDesvioParticularRegistrado = Evento<
  "red-ferroviaria.desvio-particular-registrado",
  DatosDesvioParticularRegistrado
>;

/** El desvío con su baja y el cambio que se la puso, sin el titular ni la descripción (T1-500). */
export type DatosDesvioParticularDadoDeBaja = DatosDesvioParticularRegistrado & {
  baja: CambioConVigencia;
  vigenteHasta: FechaCivil;
};

export type EventoDesvioParticularDadoDeBaja = Evento<
  "red-ferroviaria.desvio-particular-dado-de-baja",
  DatosDesvioParticularDadoDeBaja
>;

/** Una importación del listado de pasos a nivel de una línea (REQ-RED-013 y REQ-RED-004). */
export type DatosPasosANivelImportados = {
  importacionId: string;
  linea: string;
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  /** `referencias`: las filas de «eje de estación» de Urquiza, que no se cargan como PaN (desde T1-100). */
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number; referencias: number };
  /** PaN cargados por esta importación (0 si el archivo ya estaba cargado). */
  pasosNuevos: number;
};

export type EventoPasosANivelImportados = Evento<
  "red-ferroviaria.pasos-a-nivel-importados",
  DatosPasosANivelImportados
>;

/**
 * Una versión de la protección, la zona urbana y las señales P.1 y P.3 de un PaN (REQ-RED-013; anexo IV 5.3.3), con
 * su vigencia y el cambio que la respalda (REQ-RED-033). Cada campo es su valor o «sin dato» con el texto del anexo.
 */
export type VersionDeAtributosDePaso = AtributosDelPaso & {
  versionId: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/**
 * Un paso a nivel (REQ-RED-013): ramal y km, lo que fija el anexo (denominación, provincia por su código ISO, tipo y
 * carácter), la fila del anexo de la que sale y la versión de sus atributos que rige en la fecha consultada.
 */
export type PasoANivelDeLaRed = DatosFijosDelPaso & {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  origen: { linea: string; archivo: string; pagina: number; fila: number };
  atributos: VersionDeAtributosDePaso;
};

/** Un PaN con los campos que hay que relevar (REQ-RED-013: el listado de lo que el anexo no trae). */
export type PasoANivelSinDato = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  denominacion: PasoANivelDeLaRed["denominacion"];
  campos: CampoDePasoSinDato[];
};

/** El cambio de los atributos de un PaN: la versión que deja de regir (con su baja) y la nueva. */
export type DatosAtributosDePasoANivelCambiados = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  anterior: VersionDeAtributosDePaso;
  nueva: VersionDeAtributosDePaso;
};

export type EventoAtributosDePasoANivelCambiados = Evento<
  "red-ferroviaria.atributos-de-paso-a-nivel-cambiados",
  DatosAtributosDePasoANivelCambiados
>;

/** Un campo fijo de un PaN que estaba «sin dato» y se completó (REQ-RED-013), con lo que había impreso el anexo. */
export type DatoFijoCompletado = {
  campo: CampoFijoDePaso;
  valor: string;
  /** El texto del anexo en ese campo (vacío si no imprimió nada). */
  textoDelAnexo: string;
};

/**
 * El completado de campos fijos de un PaN que quedaron «sin dato» (REQ-RED-013): una sola vez por campo, con el
 * fundamento que lo respalda (el relevamiento o el acto); un valor ya cargado no se pisa.
 */
export type DatosFijosDePasoANivelCompletados = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  completados: DatoFijoCompletado[];
  fundamento: string;
};

export type EventoDatosFijosDePasoANivelCompletados = Evento<
  "red-ferroviaria.datos-fijos-de-paso-a-nivel-completados",
  DatosFijosDePasoANivelCompletados
>;

/** Un dato corregido de un PaN: qué decía, qué dice y los días en que vale (`vigenteHasta` exclusive). */
export type DatoDePasoCorregido = {
  campo: "km" | CampoFijoDePaso;
  /** El km va como número; los demás, como texto (la provincia, por su código ISO). */
  anterior: string | number;
  valor: string | number;
  vigenteDesde: FechaCivil;
  /** El día en que empieza el valor siguiente, si ya había uno; `null` si es el último. */
  vigenteHasta: FechaCivil | null;
};

/**
 * La corrección del km o de los datos del anexo de un PaN (T1-419; REQ-RED-013 y REQ-RED-033). Con `mal-cargado` el
 * valor anterior nunca fue cierto y el nuevo vale desde el principio; con `cambio`, vale desde `vigenteDesde`.
 */
export type DatosDePasoANivelCorregidos = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  caso: "mal-cargado" | "cambio";
  corregidos: DatoDePasoCorregido[];
  motivo: string;
};

export type EventoDatosDePasoANivelCorregidos = Evento<
  "red-ferroviaria.datos-de-paso-a-nivel-corregidos",
  DatosDePasoANivelCorregidos
>;

/**
 * Una versión de la condición legal de un cruce (REQ-RED-014): autorizado con su antecedente o no autorizado, con su
 * vigencia y el cambio que la respalda (REQ-RED-033). Sin versión en una fecha, la condición es «sin dato».
 */
export type VersionDeCondicionLegal = CondicionLegalDePaso & {
  /** El id del cambio que la respalda. */
  versionId: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/** Una acción legal iniciada por un cruce (REQ-RED-014; anexo IV 5.3.3), con fecha, tipo, constancia y autor. */
export type AccionLegalDePaso = {
  accionId: string;
  pasoANivelId: string;
  fecha: FechaCivil;
  tipo: string;
  constancia: string;
  autor: string;
};

/** Lo que identifica a un PaN en los listados de la condición legal y la autoridad vial. */
export type PasoANivelResumido = Pick<
  PasoANivelDeLaRed,
  "pasoANivelId" | "linea" | "ramal" | "km" | "denominacion" | "tipo"
>;

/** Un PaN que rige en la fecha con su condición legal de ese día o «sin dato» (REQ-RED-014). */
export type PasoANivelConCondicionLegal = PasoANivelResumido & {
  condicionLegal: VersionDeCondicionLegal | CampoSinDato;
};

/**
 * Un paso vehicular no autorizado sin acción legal iniciada hasta la fecha: la exposición del anexo IV 5.3.3, con la
 * multa en UP (REQ-RED-014).
 */
export type PasoNoAutorizadoExpuesto = PasoANivelResumido & {
  condicionLegal: VersionDeCondicionLegal;
  multaUP: number;
  articulo: string;
};

/** Una corrección de la condición legal: qué decía y qué dice desde ese día (`null` es «sin dato»), con su motivo. */
export type CorreccionDeCondicionLegal = {
  caso: "mal-cargado" | "cambio";
  anterior: CondicionLegalDePaso | null;
  nueva: CondicionLegalDePaso | null;
  vigenteDesde: FechaCivil;
  registradaEn: string;
  cambio: CambioConVigencia;
};

/**
 * Toda la historia legal de un PaN (REQ-RED-014): su condición en el tiempo, con lo corregido; las correcciones, con lo
 * que decía antes cada una; las acciones legales y, si la tiene, su baja (que conserva todo lo anterior).
 */
export type HistoriaLegalDelPaso = {
  pasoANivelId: string;
  vigenteHasta: FechaCivil | null;
  condiciones: VersionDeCondicionLegal[];
  correcciones: CorreccionDeCondicionLegal[];
  acciones: AccionLegalDePaso[];
  baja: CambioConVigencia | null;
};

/** El cambio de la condición legal de un cruce: la versión que deja de regir (con su baja, si había) y la nueva. */
export type DatosCondicionLegalDePasoCambiada = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  anterior: VersionDeCondicionLegal | null;
  nueva: VersionDeCondicionLegal;
};

export type EventoCondicionLegalDePasoCambiada = Evento<
  "red-ferroviaria.condicion-legal-de-paso-cambiada",
  DatosCondicionLegalDePasoCambiada
>;

/**
 * La corrección de una condición legal mal cargada (T1-446; REQ-RED-014 y REQ-RED-033): lo que se leía entre
 * `vigenteDesde` y `vigenteHasta` nunca fue cierto y en esos días vale `nueva`. `null` es «sin dato».
 */
export type DatosCondicionLegalDePasoCorregida = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  anterior: VersionDeCondicionLegal | null;
  nueva: VersionDeCondicionLegal | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  motivo: string;
};

export type EventoCondicionLegalDePasoCorregida = Evento<
  "red-ferroviaria.condicion-legal-de-paso-corregida",
  DatosCondicionLegalDePasoCorregida
>;

/** Sin el tipo ni la constancia, que pueden nombrar a la otra parte (T1-500; Ley 25.326): están en el módulo. */
export type DatosAccionLegalDePasoRegistrada = Omit<AccionLegalDePaso, "tipo" | "constancia"> & {
  linea: string;
  ramal: string;
};

export type EventoAccionLegalDePasoRegistrada = Evento<
  "red-ferroviaria.accion-legal-de-paso-registrada",
  DatosAccionLegalDePasoRegistrada
>;

/** La baja de un PaN: desde cuándo deja de regir y el cambio que la respalda. */
export type DatosPasoANivelDadoDeBaja = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  vigenteHasta: FechaCivil;
  baja: CambioConVigencia;
};

export type EventoPasoANivelDadoDeBaja = Evento<"red-ferroviaria.paso-a-nivel-dado-de-baja", DatosPasoANivelDadoDeBaja>;

/**
 * Una versión de la autoridad vial de un PaN (REQ-RED-015; técnico 27.10.4): nivel y nombre, con su vigencia y el
 * cambio que la respalda. Sin versión en una fecha, la autoridad es «sin dato».
 */
export type VersionDeAutoridadVial = AutoridadVial & {
  versionId: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/** Una señal P.1 o P.3 colocada por el concesionario en un PaN, con su fecha y constancia (REQ-RED-015). */
export type SenalColocada = {
  colocacionId: string;
  pasoANivelId: string;
  senal: SenalDelPaso;
  fecha: FechaCivil;
  constancia: string;
  autor: string;
};

/** Un PaN vehicular que rige en la fecha con su autoridad vial de ese día o «sin dato» (REQ-RED-015). */
export type PasoANivelConAutoridadVial = PasoANivelResumido & {
  autoridadVial: VersionDeAutoridadVial | CampoSinDato;
};

/**
 * Una autoridad vial (o «sin dato») con sus PaN vehiculares y las señales P.1 y P.3 que colocó el concesionario hasta
 * la fecha: la base del reclamo de pago del técnico 27.10.4 (REQ-RED-015).
 */
export type ReclamoPorAutoridadVial = {
  autoridadVial: AutoridadVial | CampoSinDato;
  pasos: (PasoANivelResumido & { senales: SenalColocada[] })[];
};

export type DatosAutoridadVialDePasoAsignada = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  anterior: VersionDeAutoridadVial | null;
  nueva: VersionDeAutoridadVial;
};

export type EventoAutoridadVialDePasoAsignada = Evento<
  "red-ferroviaria.autoridad-vial-de-paso-asignada",
  DatosAutoridadVialDePasoAsignada
>;

/** Sin la constancia, que puede nombrar a una persona (T1-500; Ley 25.326): está en el módulo. */
export type DatosSenalDePasoColocada = Omit<SenalColocada, "constancia"> & { linea: string; ramal: string };

export type EventoSenalDePasoColocada = Evento<"red-ferroviaria.senal-de-paso-colocada", DatosSenalDePasoColocada>;

/** Rutas reservadas de cada evento (`reservados` de `publicar`): la red no tiene datos personales. */
// ---------------------------------------------------------------------------------------------------------------------
// Obras de arte (REQ-RED-017 y REQ-RED-018) y otros activos (REQ-RED-019), desde T1-12.
// ---------------------------------------------------------------------------------------------------------------------

/** Una importación del listado de obras de arte de una línea (REQ-RED-017 y REQ-RED-004). */
export type DatosObrasDeArteImportadas = {
  importacionId: string;
  linea: string;
  /** Siempre «[reservado]» (T1-500; Ley 25.326): el nombre está en la importación. */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  vigenteDesde: FechaCivil;
  /** `referencias`: las filas de «eje de estación», que no se cargan como OdA. */
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number; referencias: number };
  /** OdA cargadas por esta importación (0 si el archivo ya estaba cargado). */
  obrasNuevas: number;
};

export type EventoObrasDeArteImportadas = Evento<
  "red-ferroviaria.obras-de-arte-importadas",
  DatosObrasDeArteImportadas
>;

/** Una calificación de una OdA (REQ-RED-018; técnico 27.9.1), con su fecha, origen, inspector y valor original. */
export type CalificacionDeObraDeArte = CalificacionFechada & {
  calificacionId: string;
  observaciones: string | null;
};

/**
 * Una obra de arte (REQ-RED-017): ramal y km, lo que fija el anexo (cada campo su valor o «sin dato» con el texto),
 * si queda dentro o fuera de la concesión (REQ-RED-007), la fila del anexo de la que sale y la calificación vigente en
 * la fecha consultada (REQ-RED-018: la última anterior a ese día), o `null` si no tiene una anterior a ese día.
 */
export type ObraDeArteDeLaRed = DatosDeObraDeArte & {
  obraDeArteId: string;
  linea: string;
  ramal: string;
  km: number;
  alcance: "concesion" | "fuera-de-la-concesion";
  vigenteDesde: FechaCivil;
  origen: { linea: string; archivo: string; pagina: number; fila: number };
  calificacion: CalificacionDeObraDeArte | null;
};

/** Una OdA con los campos que hay que relevar (REQ-RED-017: el puente sin el dato del tablero, entre otros). */
export type ObraDeArteParaRelevar = {
  obraDeArteId: string;
  linea: string;
  ramal: string;
  km: number;
  tipo: ObraDeArteDeLaRed["tipo"];
  campos: CampoDeObraSinDato[];
};

/** Una calificación nueva de una OdA, con la OdA a la que corresponde y sin el inspector (T1-500; Ley 25.326). */
export type DatosObraDeArteCalificada = Omit<CalificacionDeObraDeArte, "inspector"> & {
  obraDeArteId: string;
  linea: string;
  ramal: string;
};

export type EventoObraDeArteCalificada = Evento<"red-ferroviaria.obra-de-arte-calificada", DatosObraDeArteCalificada>;

/** Un dato corregido de una OdA: qué decía, qué dice y los días en que vale (`vigenteHasta` exclusive). */
export type DatoDeObraCorregido = {
  campo: CampoCorregibleDeObra;
  /** El km, la longitud y la luz van como número; los demás, como texto; `null` es «sin dato». */
  anterior: string | number | null;
  valor: string | number | null;
  vigenteDesde: FechaCivil;
  /** El día en que empieza el valor siguiente, si ya había uno; `null` si es el último. */
  vigenteHasta: FechaCivil | null;
};

/**
 * La corrección del km o de los datos del anexo de una OdA (T1-482; REQ-RED-017 y REQ-RED-033), con los mismos dos casos
 * que un PaN. Un `estado.general` que vale desde el principio cambia también la calificación del inventario inicial.
 */
export type DatosDeObraDeArteCorregidos = {
  obraDeArteId: string;
  linea: string;
  ramal: string;
  caso: "mal-cargado" | "cambio";
  corregidos: DatoDeObraCorregido[];
  motivo: string;
};

export type EventoDatosDeObraDeArteCorregidos = Evento<
  "red-ferroviaria.datos-de-obra-de-arte-corregidos",
  DatosDeObraDeArteCorregidos
>;

/**
 * Un activo de la infraestructura (REQ-RED-019): su clase de la taxonomía del técnico 26.1.1, su ubicación puntual o
 * lineal en el ramal y, si lo tiene, el elemento al que está vinculado (la barrera a su PaN, el ADV a su patio).
 */
export type ActivoDeLaRed = {
  activoId: string;
  linea: string;
  ramal: string;
  clase: ClaseDeActivo;
  categoria: CategoriaDeActivo;
  ubicacion: UbicacionDelActivo;
  descripcion: string;
  fuente: string;
  vinculo: Vinculo | null;
  vigenteDesde: FechaCivil;
};

export type DatosActivoRegistrado = ActivoDeLaRed;

export type EventoActivoRegistrado = Evento<"red-ferroviaria.activo-registrado", DatosActivoRegistrado>;

/**
 * El eje georreferenciado de un ramal que rige desde `vigenteDesde` (REQ-RED-024; técnico 25.2.14.2), con el km de su
 * primer y su último vértice y el cambio que lo registró. La geometría queda en `plataforma/red` (`red.ejes`).
 */
export type EjeDelRamal = {
  ejeId: string;
  linea: string;
  ramal: string;
  kmInicial: number;
  kmFinal: number;
  vigenteDesde: FechaCivil;
  cambio: CambioConVigencia;
};

export type DatosEjeRegistrado = EjeDelRamal;

export type EventoEjeRegistrado = Evento<"red-ferroviaria.eje-registrado", DatosEjeRegistrado>;

// ---------------------------------------------------------------------------------------------------------------------
// Inventario de inicio (REQ-RED-022) y discrepancias del informe inicial (REQ-RED-023), desde T1-71.
// ---------------------------------------------------------------------------------------------------------------------

/** Cuántos elementos de cada tipo congeló el inventario de inicio. */
export type CantidadesDelInventario = Record<TipoDeElemento, number>;

/**
 * La red de una línea congelada al labrar el acta de TdP (REQ-RED-022; contrato 6.1.4 a 6.1.6 y 9.6.7): la fecha de la
 * TdP, la referencia del acta, la huella SHA-256 del contenido (JSON canónico de `ContenidoDelInventarioDeInicio`, con su
 * formato), cuántos elementos tiene, quién lo registró y cuándo.
 */
export type InventarioDeInicio = {
  inventarioId: string;
  linea: string;
  fechaDeTdP: FechaCivil;
  acta: string;
  huella: string;
  cantidades: CantidadesDelInventario;
  autor: string;
  registradoEn: string;
};

/** Lo que congelaban las actas de antes de T1-611, que no decía su formato: es el 1. */
export type ContenidoAnterior = {
  formato?: undefined;
  linea: string;
  fechaDeTdP: FechaCivil;
  acta: string;
  elementos: ElementoDeLaRed[];
};

/**
 * Lo que congela el acta (T1-611): la red recibida tal como regía el día de la TdP. Los atributos que se comparan van en
 * cada elemento; lo que los describe y los respalda, en su `recibido`; las estaciones, los límites, los responsables y los
 * nombres, aparte. `textosOmitidos` dice qué texto anterior a una corrección no se congeló y por qué.
 */
export type ContenidoRecibido = RedRecibida & {
  formato: typeof FORMATO_DEL_INVENTARIO;
  linea: string;
  fechaDeTdP: FechaCivil;
  acta: string;
  textosOmitidos: Omision[];
  /** El valor al azar de su huella. Una ruta que muestre el contenido no lo lleva (Ley 25.326). */
  sal: string;
};

/** Lo que se congeló, en el formato con que se firmó su huella. */
export type ContenidoDelInventarioDeInicio = ContenidoAnterior | ContenidoRecibido;

/** El inventario con su contenido y la huella recalculada sobre lo guardado (`coincide`: no cambió). */
export type InventarioDeInicioCompleto = InventarioDeInicio & {
  contenido: ContenidoDelInventarioDeInicio;
  verificacion: { huellaRecalculada: string; coincide: boolean };
};

/** Sin el usuario que lo congeló: queda en la auditoría y no sale en el evento (T1-421). */
export type DatosInventarioDeInicioCongelado = Omit<InventarioDeInicio, "autor">;

export type EventoInventarioDeInicioCongelado = Evento<
  "red-ferroviaria.inventario-de-inicio-congelado",
  DatosInventarioDeInicioCongelado
>;

/**
 * El Acta de TdP de una línea que registró una persona y espera la confirmación de otra, o la que se descartó (T1-421).
 * Sin el usuario ni lo que figura en el PDF. La confirmación la avisa `inventario-de-inicio-congelado`.
 */
export type DatosActaDeTdP = {
  actaId: string;
  linea: string;
  fechaDelActa: FechaCivil;
  referenciaDelActa: string;
  /** SHA-256 del PDF del acta firmada. */
  huellaDelPdf: string;
};

export type EventoActaDeTdPRegistrada = Evento<"red-ferroviaria.acta-de-tdp-registrada", DatosActaDeTdP>;
export type EventoActaDeTdPDescartada = Evento<"red-ferroviaria.acta-de-tdp-descartada", DatosActaDeTdP>;

/**
 * Puerto que la red necesita y no puede importar: bienes ya depende de la red, y al revés sería un ciclo (ADR 0009 §2).
 * Lo implementa la composición con lo que exporte bienes. Da la fecha y la referencia del acta con que se congeló el
 * inventario inicial de bienes de la línea, o `null` si todavía no se congeló. Lee con la conexión que recibe: la
 * confirmación lo llama dentro de su transacción.
 */
export type LeerActaDeBienes = (
  conexion: Conexion,
  consulta: { empresa: string; linea: string },
) => Promise<{ fechaDelActa: FechaCivil; referenciaDelActa: string } | null>;

/**
 * La transacción de quien llama, con las tablas que sea. El `Kysely` suelto no compila: el candado de
 * `LeerActaConfirmadaDeLaRed` se soltaría al terminar la sentencia que lo toma.
 */
export type TransaccionDelLlamador = Conexion & { readonly isTransaction: true };

/**
 * Lectura del Acta de TdP confirmada de una línea, con la que se congeló la red (REQ-RED-022; PBCG 2.1.1.1; contrato
 * 5.4.2; ADR 0009 §2), o `null` si no hay: una pendiente o descartada no cuenta. Toma el mismo candado que la
 * confirmación, hasta el fin de la transacción: si hay una en curso en esa línea, espera y lee su resultado. Rechaza una
 * transacción que no sea READ COMMITTED. En qué orden llamarla para no trabarse con la confirmación está en SPEC.md. La
 * implementa `leerActaConfirmada` de `@crm/red-ferroviaria/consultas`, que las apps le pasan a quien la necesite.
 */
export type LeerActaConfirmadaDeLaRed = (
  trx: TransaccionDelLlamador,
  consulta: { linea: string },
) => Promise<{ fechaDelActa: FechaCivil; referenciaDelActa: string } | null>;

/** Dónde está un elemento: su tipo, su id, su clave y su ubicación por ramal y km. */
export type UbicacionDelElemento = {
  clave: string;
  tipo: TipoDeElemento;
  id: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
};

/** Un atributo de un elemento que empeoró respecto del inventario de inicio, con el día desde el que rige peor. */
export type AtributoEmpeorado = UbicacionDelElemento & {
  atributo: string;
  inicial: unknown;
  actual: unknown;
  desde: FechaCivil | null;
};

/**
 * Una corrección del informe inicial que la comparación usa como valor inicial en lugar del valor del acta de TdP
 * (contrato 6.1.4 a 6.1.6; circular 5, C125 (b)).
 */
export type CorreccionEnLaLineaDeBase = UbicacionDelElemento & {
  atributo: string;
  discrepanciaId: string;
  valorDelActa: unknown;
  valorRelevado: unknown;
  relevadoEl: FechaCivil;
};

/**
 * Una corrección del informe inicial que no entró en la línea de base y por qué: relevada después del plazo del
 * informe inicial, hecha sobre un valor que no es el vigente (el del acta o el de la última corrección aplicada), con
 * un valor que no se puede comparar o todavía sin la conformidad de BCyL o de la CNRT (ADR 0017, A + D).
 */
export type CorreccionNoAplicadaEnLaLineaDeBase = CorreccionEnLaLineaDeBase & { motivo: MotivoDeCorreccionNoAplicada };

/** La comparación del inventario de inicio con la red a una fecha (REQ-RED-022; contrato 9.6.7; circular 5, C125). */
export type ComparacionConElInventarioDeInicio = {
  linea: string;
  fecha: FechaCivil;
  inventario: Pick<InventarioDeInicio, "inventarioId" | "fechaDeTdP" | "acta" | "huella">;
  /** Los atributos peores que la línea de base: el acta de TdP con las correcciones del informe inicial encima. */
  empeorados: AtributoEmpeorado[];
  /** Las correcciones del informe inicial que reemplazaron un valor del acta en la línea de base. */
  correcciones: CorreccionEnLaLineaDeBase[];
  /** Las correcciones del informe inicial que no entraron en la línea de base, con su motivo, para el asesor. */
  correccionesNoAplicadas: CorreccionNoAplicadaEnLaLineaDeBase[];
  /** Los elementos del inventario que ya no rigen en la fecha (desafectados o dados de baja). */
  sinVigencia: UbicacionDelElemento[];
};

/**
 * Una discrepancia asentada para el informe inicial (REQ-RED-023; contrato 6.1.1, 6.1.3 y 6.1.5): una corrección de
 * un dato del pliego (el valor vigente el día del relevamiento, el de la última corrección conforme si la hay, y el
 * relevado) o una observación de estado, con la fuente del relevamiento, quién la cargó y cuándo.
 */
export type DiscrepanciaDelInformeInicial = UbicacionDelElemento & {
  discrepanciaId: string;
  linea: string;
  tipoDeDiscrepancia: TipoDeDiscrepancia;
  atributo: string | null;
  valorOriginal: unknown;
  valorNuevo: unknown;
  /**
   * En una corrección, `propuesta` hasta que se registra la conformidad de BCyL o de la CNRT (ADR 0017, A + D): solo
   * una corrección `conforme` mueve la línea de base. `null` en una observación de estado.
   */
  estadoDeLaCorreccion: EstadoDeLaCorreccion | null;
  observacion: string | null;
  relevadoEl: FechaCivil;
  fuente: FuenteDelRelevamiento;
  autor: string;
  registradoEn: string;
};

/** Las fotos van sin el nombre del archivo, que puede nombrar a una persona (T1-500; Ley 25.326). */
export type DatosDiscrepanciaRegistrada = Omit<DiscrepanciaDelInformeInicial, "fuente"> & {
  fuente: { acta: string; fotos: Omit<FuenteDelRelevamiento["fotos"][number], "nombre">[] };
};

export type EventoDiscrepanciaRegistrada = Evento<
  "red-ferroviaria.discrepancia-registrada",
  DatosDiscrepanciaRegistrada
>;

/** El cierre del informe inicial de una línea: desde entonces, una discrepancia nueva está fuera de término. */
export type CierreDelInformeInicial = {
  cierreId: string;
  linea: string;
  cerradoEl: FechaCivil;
  acta: string;
  autor: string;
  registradoEn: string;
};

export type DatosInformeInicialCerrado = CierreDelInformeInicial & { discrepancias: number };

export type EventoInformeInicialCerrado = Evento<"red-ferroviaria.informe-inicial-cerrado", DatosInformeInicialCerrado>;

/** El listado de discrepancias de una línea para el informe inicial, con el cierre si ya se registró. */
export type DiscrepanciasDelInformeInicial = {
  linea: string;
  cierre: CierreDelInformeInicial | null;
  discrepancias: DiscrepanciaDelInformeInicial[];
};

/** Un archivo en el almacén (`plataforma/archivos`): clave, versión, SHA-256 y tamaño en bytes. */
export type ArchivoDelAlmacen = { clave: string; version: string; huella: string; tamano: number };

/** El registro de la auditoría que encadena un paso (ADR 0017, D): su secuencia y su huella. */
export type RegistroEncadenado = { secuencia: number; huella: string };

/**
 * La conformidad de BCyL o de la CNRT a una o más correcciones del informe inicial (T1-210; contrato 6.1.1 y 6.1.4 a
 * 6.1.6; ADR 0017, A + D): el acta o nota firmada fuera del sistema con la huella de las correcciones impresa (su PDF
 * en el almacén), la constancia de quién dio la conformidad según el acta, la comunicación fehaciente de la huella
 * (contrato 34.3) con su constancia, quién la cargó y cuándo, y el registro que la encadena en la auditoría.
 */
export type ConformidadDeCorrecciones = {
  conformidadId: string;
  linea: string;
  /** Los ids de las correcciones que cubre, de menor a mayor. */
  discrepancias: string[];
  /** La huella SHA-256 del contenido de esas correcciones: la impresa en el acta. */
  huellaDelContenido: string;
  /** Constancia de quién dio la conformidad según el acta (nunca una firma). */
  /** `documentoId`: la fila de `textos_de_la_auditoria` con el documento del representante; `null` si no se cargó (T1-500). */
  constancia: ConstanciaDeConformidad & { documentoId: string | null };
  /** El PDF del acta o nota de conformidad. */
  acta: ArchivoDelAlmacen;
  comunicacion: {
    medio: MedioFehaciente;
    destinatarios: DestinatarioDeLaHuella[];
    fechaDeEnvio: FechaCivil;
    /** La constancia de envío o recepción. */
    constancia: ArchivoDelAlmacen;
  };
  cargadaPor: string;
  cargadaEn: string;
  registro: RegistroEncadenado;
};

export type DatosConformidadDeCorreccionesRegistrada = {
  conformidadId: string;
  linea: string;
  discrepancias: string[];
  parte: ParteDeLaConformidad;
  fechaDeLaConformidad: FechaCivil;
  huellaDelContenido: string;
  huellaDelActa: string;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  fechaDeEnvio: FechaCivil;
  huellaDeLaConstanciaDeEnvio: string;
  registro: RegistroEncadenado;
  cargadaEn: string;
  autor: string;
};

export type EventoConformidadDeCorreccionesRegistrada = Evento<
  "red-ferroviaria.conformidad-de-correcciones-registrada",
  DatosConformidadDeCorreccionesRegistrada
>;

export const RESERVADOS_DE_RED_FERROVIARIA = {} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Puerto de consulta (ADR 0009 §2). Lo implementa `crearConsultasDeRed()` de `src/consultas.ts`; las apps lo inyectan al
// registrar a cada consumidor. Crece agregando métodos o campos opcionales: quitar o cambiar uno es incompatible.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * El ejecutor de la consulta: el `Kysely` o la `Transaction` del consumidor, con las tablas que sea (el mismo tipo que
 * usa `@crm/red`). Así una validación de alta lee dentro de su propia transacción.
 */
export type Conexion = QueryExecutorProvider;

/** Un objeto de solo lectura en todos sus niveles. */
export type SoloLectura<T> = T extends object ? { readonly [K in keyof T]: SoloLectura<T[K]> } : T;

/**
 * Una precaución de un boletín de vía que la red incorporó a sus consultas (REQ-RED-010; T2-01), sin su `contacto`, que puede
 * ser el nombre de una persona (Ley 25.326). Los km van como los dijo el boletín.
 */
export type DatosPrecaucionIncorporada = Omit<Precaucion, "contacto">;
export type EventoPrecaucionIncorporada = Evento<"red-ferroviaria.precaucion-incorporada", DatosPrecaucionIncorporada>;

/** Desde cuándo la red deja de dar una precaución. Puede llegar antes que su inclusión. */
export type DatosPrecaucionExcluida = ExclusionDePrecaucion;
export type EventoPrecaucionExcluida = Evento<"red-ferroviaria.precaucion-excluida", DatosPrecaucionExcluida>;

/** Un tramo de un ramal, con la fecha explícita. Los km van en cualquier orden y no pueden ser el mismo. */
export type ConsultaDeTramo = { ramal: string; kmDesde: number; kmHasta: number; fecha: FechaCivil };

/**
 * Una precaución que rige en algún momento del día consultado (reglamento operativo art. 120): empieza y termina a una hora,
 * así que quien pregunta por un instante mira `rigeDesde` y `rigeHasta`. Los km van en las progresivas de la fecha
 * consultada; si ese día la vía no va seguida, el mismo `renglonId` sale una vez por cada parte.
 */
export type PrecaucionVigente = Omit<Precaucion, "contacto" | "linea" | "ramal"> & {
  /** ISO 8601 en UTC; `null` si nadie la excluyó. */
  rigeHasta: string | null;
};

/** Lo permanente y, aparte, lo temporal: una precaución nunca cambia el valor permanente (REQ-RED-010). */
export type VelocidadVigente = SoloLectura<{
  ramal: string;
  km: number;
  fecha: FechaCivil;
  /**
   * Uno, o uno por vía. Vacío si el km no es de ningún tramo ese día. En el km que comparten dos segmentos va el menor de los
   * dos, por vía y por capa.
   */
  permanentes: Omit<PrestacionesDeUnSegmento, "kmDesde" | "kmHasta">[];
  precauciones: PrecaucionVigente[];
}>;
export type VelocidadesDeTramo = SoloLectura<{
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  fecha: FechaCivil;
  /** Los pedazos de menor a mayor. Los km que no son de ningún tramo ese día no salen. */
  segmentos: PrestacionesDeUnSegmento[];
  precauciones: PrecaucionVigente[];
}>;

/** Una ubicación por ramal y km, con la fecha de vigencia explícita (sin «ahora» implícito). */
export type ConsultaDeUbicacion = {
  ramal: string;
  /** Progresiva global del ramal; se compara a la milésima. */
  km: number;
  /** AAAA-MM-DD: la red que regía ese día. */
  fecha: FechaCivil;
};

/** El tramo concesionado que contiene la ubicación, en la versión de progresivas que regía en la fecha consultada. */
export type TramoDeLaUbicacion = TramoConcesionado & { versionId: string };

/**
 * Respuesta de `tramo` (REQ-RED-001): la ubicación consultada (con el km normalizado) y si cae dentro de la concesión,
 * con su tramo, o queda marcada «fuera de la concesión».
 */
export type UbicacionEnLaRed = SoloLectura<
  { ramal: string; km: number; fecha: FechaCivil } & (
    | {
        dentro: true;
        tramo: TramoDeLaUbicacion;
        /** La situación del tramo que regía en la fecha (REQ-RED-005); `null` si el tramo no tiene una registrada. */
        situacion?: SituacionDelTramo | null;
        /** Quién mantiene y quién gestiona la circulación en ese km a la fecha (REQ-RED-006). */
        responsables?: ResponsablesDelKm;
        /** La clase de vía recibida, actual y exigida en ese km a la fecha (REQ-RED-009), o «sin dato». */
        clase?: AtributoDelKm<ValorDeClase>;
        /** La velocidad del sector en ese km a la fecha (REQ-RED-008), o «sin dato». */
        velocidad?: AtributoDelKm<ValoresDeCapa["velocidad"]>;
        /** La carga por eje en ese km a la fecha (REQ-RED-008), o «sin dato». */
        cargaPorEje?: AtributoDelKm<ValoresDeCapa["carga-por-eje"]>;
        /** La zona de vía en que cae el km a la fecha (REQ-RED-021); `null` si no tiene zona cargada. */
        zona?: ZonaDelKm | null;
      }
    | { dentro: false; situacion: typeof FUERA_DE_LA_CONCESION }
  )
>;

/** La zona de vía de un km (REQ-RED-021): la zona y el límite que lo contiene, con su vigencia. */
export type ZonaDelKm = {
  zonaId: string;
  linea: string;
  codigo: string;
  nombre: string;
  /** El límite de la zona que contiene el km. */
  limite: LimiteDeZona;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** El valor de una capa en un km: el segmento que rige, con sus km y su vigencia. */
export type ValorDelKm<V> = {
  segmentoId: string;
  /** La vía en la que vale: `unica` si es el mismo para las dos. Un segmento de vía única sale con una sola si en la otra vale otro. */
  via: Via;
  kmDesde: number;
  kmHasta: number;
  valor: V;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/**
 * Una capa en un km (REQ-RED-008): el segmento que rige, o uno por vía, o «sin dato» si la capa tiene un hueco ahí. Nunca se
 * completa con el valor de al lado. En el km que comparten dos segmentos va el menor de los dos en cada vía, igual que en
 * `velocidadVigente` (REQ-RED-010; T1-638).
 */
export type AtributoDelKm<V> = typeof SIN_DATO | ValorDelKm<V>[];

/**
 * El responsable de una función en un km: la asignación que rige o, si no hay, el concesionario de la línea por
 * defecto (`porDefecto: true`, sin `responsableId`, con el contrato como instrumento y la vigencia del tramo).
 */
export type ResponsableDelKm = {
  porDefecto: boolean;
  responsableId: string | null;
  empresa: string;
  tipo: TipoDeResponsable;
  instrumento: InstrumentoDelResponsable;
  autorizacion: AutorizacionDelConcedente | null;
  kmDesde: number;
  kmHasta: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Exactamente un responsable de mantenimiento y uno de circulación por km (REQ-RED-006). */
export type ResponsablesDelKm = { mantenimiento: ResponsableDelKm; circulacion: ResponsableDelKm };

/** Un ramal de una línea, la granularidad de la autorización por responsables (ADR 0009 §4). */
export type RamalAsignado = { linea: string; ramal: string };

/**
 * La consulta inversa de ADR 0009 §4, con la misma forma que la interfaz `AsignacionesDeRed` que define
 * `plataforma/identidad`: los ramales que una empresa mantiene u opera a una fecha. La implementa
 * `crearAsignacionesDeRed()` de `src/consultas.ts`; las apps la inyectan al registrar el plugin de identidad.
 */
export interface AsignacionesDeRed {
  ramalesAsignados(conexion: Conexion, consulta: { empresa: string; fecha: FechaCivil }): Promise<RamalAsignado[]>;
}

/** Respuesta de `jurisdiccion` (REQ-RED-020): la provincia del km y, si están cargados, el departamento y el municipio. */
export type JurisdiccionDeLaUbicacion = SoloLectura<{
  ramal: string;
  km: number;
  fecha: FechaCivil;
  provincia: Provincia;
  departamento: string | null;
  municipio: string | null;
  /** El segmento de jurisdicción que la contiene y su fuente. */
  segmento: { jurisdiccionId: string; kmDesde: number; kmHasta: number; fuente: string };
}>;

/** Una ubicación con la distancia de búsqueda, en km sobre las progresivas del ramal. */
export type ConsultaDeCercania = ConsultaDeUbicacion & {
  /** Mayor o igual que 0 y hasta 1.000 km; se compara a la milésima. */
  distanciaKm: number;
};

/** Cuántas ubicaciones recibe como mucho un pedido en lote del puerto: la página más grande de un listado. */
export const MAXIMO_DE_UBICACIONES_POR_CONSULTA = 200;

/**
 * Una estación (o apeadero, puerto o patio) del ramal cerca de la ubicación consultada (REQ-RED-012), con su km a la
 * fecha y su distancia sobre las progresivas. `tipo` es `null` si la estación está en la red sin sus atributos.
 */
export type EstacionCercana = {
  estacionId: string;
  nombre: string;
  ramal: string;
  km: number;
  distanciaKm: number;
  tipo: TipoDePunto | null;
  /** La posición del anexo 2 en grados decimales, si está cargada. */
  coordenadas: { latitud: number; longitud: number } | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/**
 * Un paso a nivel del ramal cerca de la ubicación consultada (REQ-RED-013; lo usa SUC para la recurrencia), con su
 * distancia sobre las progresivas y los atributos que regían en la fecha. Cada campo es su valor o «sin dato».
 */
export type PasoANivelCercano = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  distanciaKm: number;
  denominacion: PasoANivelDeLaRed["denominacion"];
  tipo: PasoANivelDeLaRed["tipo"];
  caracter: PasoANivelDeLaRed["caracter"];
  proteccion: AtributosDelPaso["proteccion"];
  zonaUrbana: AtributosDelPaso["zonaUrbana"];
};

/** Un paso a nivel por su id, con la fecha de vigencia explícita (sin «ahora» implícito). */
export type ConsultaDePasoANivel = {
  /** El `pasoANivelId` de la red (el `cruceId` que registra sucesos). */
  id: string;
  /** AAAA-MM-DD: si el PaN regía ese día. */
  fecha: FechaCivil;
};

/**
 * Un paso a nivel por su id (REQ-RED-013 y REQ-RED-014; SUC lo usa para validar el cruce antes de publicar el cierre):
 * su línea, ramal y km, y si regía en la fecha consultada. Un PaN dado de baja sigue existiendo, con `vigente: false`
 * desde el día de su baja; también antes de que el listado lo cargara.
 */
export type PasoANivelPorId = SoloLectura<{
  id: string;
  linea: string;
  ramal: string;
  km: number;
  vigente: boolean;
}>;

/**
 * Una obra de arte del ramal cerca de la ubicación consultada (REQ-RED-017), con su distancia sobre las progresivas, si
 * queda fuera de la concesión y la calificación vigente en la fecha (REQ-RED-018). Cada campo es su valor o «sin dato».
 */
export type ObraDeArteCercana = {
  obraDeArteId: string;
  linea: string;
  ramal: string;
  km: number;
  distanciaKm: number;
  tipo: ObraDeArteDeLaRed["tipo"];
  tablero: ObraDeArteDeLaRed["tablero"];
  alcance: ObraDeArteDeLaRed["alcance"];
  calificacion: Pick<CalificacionFechada, "calificacion" | "valorOriginal" | "fecha" | "origen"> | null;
};

/**
 * Lo que pide la ficha de una ubicación (REQ-RED-035): un ramal y un km, o una coordenada que se proyecta al eje (al del
 * ramal pedido o, sin ramal, al del ramal más cercano con eje vigente ese día), la fecha y la distancia de búsqueda de
 * lo que hay cerca.
 */
export type ConsultaDeFicha = {
  /** AAAA-MM-DD: la red que regía ese día. */
  fecha: FechaCivil;
  /** Mayor o igual que 0 y hasta 1.000 km, sobre las progresivas: hasta dónde buscar PaN, OdA y estaciones. */
  distanciaKm: number;
  /**
   * La toma de posesión, para la clase meta (técnico 26.2.6); si no viene, la que configuraron las apps al armar el
   * puerto. Sin ninguna de las dos, la meta queda `null`.
   */
  tomaDePosesion?: FechaCivil;
  /** Las OO y OP comprometidas que conoce quien consulta, para la clase meta (REQ-RED-009). */
  obras?: readonly ObraComprometida[];
} & (
  | { ramal: string; km: number; coordenada?: undefined }
  | {
      /** En WGS 84 (`{ wgs84: { lon, lat } }`) o en POSGAR 07 (`{ posgar07: { x, y } }`, la faja sale de x). */
      coordenada: Coordenada;
      /** Si viene, se proyecta sobre el eje de ese ramal; si no, sobre el del ramal más cercano. */
      ramal?: string;
      km?: undefined;
    }
);

/** La proyección de la coordenada consultada sobre el eje: el punto del eje y la distancia a él, en metros. */
export type ProyeccionAlEje = {
  coordenada: Coordenada;
  enEje: Coordenadas;
  /** Al centímetro. */
  desvioM: number;
};

/** La situación del tramo en la ficha: la de `SituacionDelTramo` sin el cambio (que dice quién la cargó). */
export type SituacionDeLaFicha = Omit<SituacionDelTramo, "cambio">;

/** La clase de un km en la ficha: cada segmento con la clase meta a la fecha (`null` si no se conoce la TdP). */
export type ClaseDelKm = typeof SIN_DATO | (ValorDelKm<ValorDeClase> & { meta: ClaseMeta | null })[];

/**
 * La ficha de una ubicación a una fecha (REQ-RED-035; técnico 9.2.1 inc. 2 y 25.3.7.10): qué hay y qué rige en ese
 * punto. Es exactamente lo que regía ese día (REQ-RED-033). Fuera de la concesión no tiene tramo ni responsables, pero
 * sigue diciendo lo que hay cargado y cerca. Nunca trae datos personales: ni quién cargó un cambio ni quién inspeccionó.
 */
export type FichaDeUbicacion = SoloLectura<{
  ramal: string;
  /** Normalizado a la milésima; el de la proyección si se consultó por coordenada. */
  km: number;
  fecha: FechaCivil;
  distanciaKm: number;
  /** `null` si se consultó por km. */
  proyeccion: ProyeccionAlEje | null;
  dentro: boolean;
  tramo: TramoDeLaUbicacion | null;
  /** La situación del tramo (REQ-RED-005), `null` si no tiene, o la marca «fuera de la concesión». */
  situacion: SituacionDeLaFicha | typeof FUERA_DE_LA_CONCESION | null;
  /** Mantenimiento y circulación (REQ-RED-006); `null` fuera de la concesión. */
  responsables: ResponsablesDelKm | null;
  /** Recibida, actual, exigida y meta (REQ-RED-009). */
  clase: ClaseDelKm;
  velocidad: AtributoDelKm<ValoresDeCapa["velocidad"]>;
  cargaPorEje: AtributoDelKm<ValoresDeCapa["carga-por-eje"]>;
  /** La provincia, y el departamento y el municipio si están (REQ-RED-020); `null` sin jurisdicción cargada. */
  jurisdiccion: Omit<JurisdiccionDeLaUbicacion, "ramal" | "km" | "fecha"> | null;
  zona: ZonaDelKm | null;
  /** A menos de `distanciaKm`, del más cercano al más lejano (REQ-RED-012, REQ-RED-013 y REQ-RED-017). */
  estaciones: EstacionCercana[];
  pasosANivel: PasoANivelCercano[];
  obrasDeArte: ObraDeArteCercana[];
}>;

/** Lecturas sincrónicas de los datos maestros de la red para otros módulos (ADR 0009 §2). Nunca escriben. */
export interface ConsultasDeRed {
  /**
   * El tramo concesionado que contiene la ubicación a la fecha, o la marca «fuera de la concesión» (REQ-RED-001). Una
   * fecha o un km inválidos se rechazan con `ubicacion-invalida` o `km-invalido`.
   */
  tramo(conexion: Conexion, consulta: ConsultaDeUbicacion): Promise<UbicacionEnLaRed>;
  /**
   * La provincia (y departamento y municipio, si están) en que cae la ubicación a la fecha (REQ-RED-020), o `null` si
   * ese km no tiene jurisdicción cargada.
   */
  jurisdiccion(conexion: Conexion, consulta: ConsultaDeUbicacion): Promise<JurisdiccionDeLaUbicacion | null>;
  /**
   * Las estaciones, apeaderos, puertos y patios del ramal a menos de `distanciaKm` del km a la fecha (la distancia
   * justa cuenta), del más cercano al más lejano (REQ-RED-012). Opcional en la interfaz para que las implementaciones
   * en memoria de los consumidores sigan valiendo (ADR 0009 §2: el puerto crece con métodos opcionales); la de
   * `crearConsultasDeRed()` siempre lo trae. Rechaza una fecha, un km o una distancia inválidos (`ubicacion-invalida`
   * o `km-invalido`).
   */
  estacionesCercanas?(conexion: Conexion, consulta: ConsultaDeCercania): Promise<SoloLectura<EstacionCercana[]>>;
  /**
   * Los pasos a nivel del ramal a menos de `distanciaKm` del km a la fecha (la distancia justa cuenta), del más
   * cercano al más lejano, con la protección y la zona urbana que regían ese día (REQ-RED-013; SUC los usa para la
   * recurrencia). Opcional en la interfaz por la misma razón que `estacionesCercanas`; la de `crearConsultasDeRed()`
   * siempre lo trae. Rechaza una fecha, un km o una distancia inválidos (`ubicacion-invalida` o `km-invalido`).
   */
  pasosANivelCercanos?(conexion: Conexion, consulta: ConsultaDeCercania): Promise<SoloLectura<PasoANivelCercano[]>>;
  /**
   * Los pasos a nivel cercanos de varias ubicaciones, cada una con su ramal, km, fecha y distancia: una lista por
   * ubicación, en el mismo orden, igual a la que da `pasosANivelCercanos` de a una, con una sola consulta a la base
   * (REQ-RED-013; para los listados que hoy preguntan por fila). Una lista vacía da una lista vacía. Opcional en la
   * interfaz por la misma razón que `estacionesCercanas`; la de `crearConsultasDeRed()` siempre lo trae. Si una
   * ubicación es inválida se rechaza todo el pedido con su código (`ubicacion-invalida` o `km-invalido`) y su lugar en
   * el campo del error (`ubicaciones/3/km`, desde 0); también con más de `MAXIMO_DE_UBICACIONES_POR_CONSULTA`.
   */
  pasosANivelCercanosDeVarias?(
    conexion: Conexion,
    ubicaciones: readonly ConsultaDeCercania[],
  ): Promise<SoloLectura<PasoANivelCercano[][]>>;
  /**
   * Un paso a nivel por su id: su línea, ramal y km, y si regía en la fecha (REQ-RED-013 y REQ-RED-014; SUC lo usa
   * para validar el cruce antes de publicar el cierre), o `null` si no existe (también si el id no tiene forma de id).
   * Opcional en la interfaz por la misma razón que `estacionesCercanas`; la de `crearConsultasDeRed()` siempre lo trae.
   * Rechaza una fecha inválida (`ubicacion-invalida`).
   */
  pasoANivel?(conexion: Conexion, consulta: ConsultaDePasoANivel): Promise<PasoANivelPorId | null>;
  /**
   * Las obras de arte del ramal a menos de `distanciaKm` del km a la fecha (la distancia justa cuenta), de la más
   * cercana a la más lejana, con su tablero, su alcance y la calificación vigente ese día (REQ-RED-017 y REQ-RED-018).
   * Opcional en la interfaz por la misma razón que `estacionesCercanas`; la de `crearConsultasDeRed()` siempre lo trae.
   * Rechaza una fecha, un km o una distancia inválidos (`ubicacion-invalida` o `km-invalido`).
   */
  obrasDeArteCercanas?(conexion: Conexion, consulta: ConsultaDeCercania): Promise<SoloLectura<ObraDeArteCercana[]>>;
  /**
   * La ficha de una ubicación a la fecha (REQ-RED-035 y REQ-RED-033): por ramal y km o por una coordenada que se
   * proyecta al eje. Opcional en la interfaz por la misma razón que `estacionesCercanas`; la de `crearConsultasDeRed()`
   * siempre la trae. Rechaza una fecha, un km, una distancia o una coordenada inválidos (`ubicacion-invalida` o
   * `km-invalido`), y una coordenada sin eje vigente a la fecha (`red-sin-eje` o `ramal-sin-eje`, 422).
   */
  ficha?(conexion: Conexion, consulta: ConsultaDeFicha): Promise<FichaDeUbicacion>;
  /**
   * La velocidad máxima y la carga por eje permanentes de un km a la fecha, con su fecha desde y la decisión del RTV, y
   * aparte las precauciones que lo tocan ese día (REQ-RED-010). La decisión va por su id: quién es el RTV es un dato personal
   * y no sale por un puerto (ADR 0009 §2; Ley 25.326). Opcional en la interfaz por la misma razón que `estacionesCercanas`;
   * la de `crearConsultasDeRed()` siempre la trae. Rechaza una fecha o un km inválidos (`ubicacion-invalida` o `km-invalido`).
   */
  velocidadVigente?(conexion: Conexion, consulta: ConsultaDeUbicacion): Promise<VelocidadVigente>;
  /** Lo mismo para un tramo, por segmento: los pedazos en los que ninguna de las dos cambia (REQ-RED-010). */
  velocidadesDeTramo?(conexion: Conexion, consulta: ConsultaDeTramo): Promise<VelocidadesDeTramo>;
}
