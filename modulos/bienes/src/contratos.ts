// Lo único que otro módulo puede importar de bienes (ADR 0001 y 0009): los eventos que publica, con su nombre, versión
// y forma, los tipos públicos del maestro y la interfaz de la lectura del acta. Solo tipos, constantes y funciones puras
// de `dominio/`: nada de implementación. La documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por
// nombre con su propio esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { Conexion } from "@crm/red";
import type { DestinatarioDeLaHuella, MedioFehaciente } from "./dominio/actaDelInventario.ts";
import type { Anexo } from "./dominio/anexos.ts";
import type { ActoDeAfectacion, ClaseDeBien, Coordenadas, EstadoDeBien, TipoDeBien } from "./dominio/bienes.ts";
import type {
  EstadoDePedidoDeCierre,
  HallazgoDeFotoPerdida,
  HallazgoDelCierreDeFotos,
} from "./dominio/cierreDeFotos.ts";
import type { EstadoDePdfCerrado, HallazgoDePdf } from "./dominio/cierreDePdf.ts";
import type { CalificacionDeReclamo, ParteDelActa } from "./dominio/lineaDeBase.ts";
import type { DatoDelAnexo, FotoDeObservacion } from "./dominio/observacion.ts";
import type { CaracterDeOcupacion, ZonaDeOcupacion } from "./dominio/ocupacion.ts";
import type { EstadoDePedidoDeCongelamiento } from "./dominio/pedidoDeCongelamiento.ts";
import type { ContratoOGravamen, Existencia } from "./dominio/relevamiento.ts";

export type { DestinatarioDeLaHuella, MedioFehaciente } from "./dominio/actaDelInventario.ts";
export { DESTINATARIOS_DE_LA_HUELLA, MEDIOS_FEHACIENTES } from "./dominio/actaDelInventario.ts";
export type { Anexo } from "./dominio/anexos.ts";
export { ANEXOS } from "./dominio/anexos.ts";
export type {
  ActoDeAfectacion,
  ClaseDeBien,
  Coordenadas,
  EstadoDeBien,
  TipoDeBien,
  UbicacionDelTipo,
} from "./dominio/bienes.ts";
export { CLASES_DE_BIEN, ESTADOS_DE_BIEN, TIPOS_DE_BIEN, ubicacionDelTipo } from "./dominio/bienes.ts";
export type {
  EstadoDePedidoDeCierre,
  HallazgoDeFotoPerdida,
  HallazgoDelCierreDeFotos,
} from "./dominio/cierreDeFotos.ts";
export type { EstadoDePdfCerrado, HallazgoDePdf } from "./dominio/cierreDePdf.ts";
export type { CalificacionDeReclamo, ParteDelActa } from "./dominio/lineaDeBase.ts";
export { CALIFICACIONES_DE_RECLAMO, PARTES_DEL_ACTA } from "./dominio/lineaDeBase.ts";
export type { DatoDelAnexo, FotoDeObservacion } from "./dominio/observacion.ts";
export type { CaracterDeOcupacion, EstadoDeOcupacion, ZonaDeOcupacion } from "./dominio/ocupacion.ts";
export { CARACTERES_DE_OCUPACION } from "./dominio/ocupacion.ts";
export type { EstadoDePedidoDeCongelamiento } from "./dominio/pedidoDeCongelamiento.ts";
export type { ContratoOGravamen, Existencia } from "./dominio/relevamiento.ts";
export { EXISTENCIAS } from "./dominio/relevamiento.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_BIENES = {
  bienRegistrado: { tipo: "bienes.bien-registrado", version: 1 },
  bienModificado: { tipo: "bienes.bien-modificado", version: 1 },
  anexoImportado: { tipo: "bienes.anexo-importado", version: 1 },
  // v2 (T1-499; Ley 25.326): los relevamientos, las ocupaciones y las observaciones salen sin los textos que pueden nombrar
  // a una persona. Quien los necesite los pide por la API, con su alcance.
  relevamientoRegistrado: { tipo: "bienes.relevamiento-registrado", version: 2 },
  relevamientoModificado: { tipo: "bienes.relevamiento-modificado", version: 2 },
  ocupacionRegistrada: { tipo: "bienes.ocupacion-registrada", version: 2 },
  ocupacionModificada: { tipo: "bienes.ocupacion-modificada", version: 2 },
  informeConjuntoAvisado: { tipo: "bienes.informe-conjunto-avisado", version: 1 },
  observacionRegistrada: { tipo: "bienes.observacion-registrada", version: 2 },
  observacionAmpliada: { tipo: "bienes.observacion-ampliada", version: 2 },
  informeConjuntoCerrado: { tipo: "bienes.informe-conjunto-cerrado", version: 1 },
  // v2 (T1-167; ADR 0017): sin `partes`, el congelamiento ya no dice quién firmó.
  inventarioInicialCongelado: { tipo: "bienes.inventario-inicial-congelado", version: 2 },
  actaDelInventarioCargada: { tipo: "bienes.acta-del-inventario-cargada", version: 1 },
  huellaDelInventarioComunicada: { tipo: "bienes.huella-del-inventario-comunicada", version: 1 },
  pdfDelActaConciliado: { tipo: "bienes.pdf-del-acta-conciliado", version: 1 },
  reclamoRegistrado: { tipo: "bienes.reclamo-registrado", version: 1 },
  reclamoModificado: { tipo: "bienes.reclamo-modificado", version: 1 },
  constatacionDelReclamoAdjuntada: { tipo: "bienes.constatacion-del-reclamo-adjuntada", version: 1 },
  constatacionDelReclamoConfirmada: { tipo: "bienes.constatacion-del-reclamo-confirmada", version: 1 },
  huellaDeLaConstatacionComunicada: { tipo: "bienes.huella-de-la-constatacion-comunicada", version: 1 },
  // T1-369: al congelar, un acta de constatación ya adjunta queda anterior a la TdP que pasa a regir.
  constatacionAnteriorALaTdpMarcada: { tipo: "bienes.constatacion-anterior-a-la-tdp-marcada", version: 1 },
  cierreDeFotosPedido: { tipo: "bienes.cierre-de-fotos-pedido", version: 1 },
  cierreDeFotosConfirmado: { tipo: "bienes.cierre-de-fotos-confirmado", version: 1 },
  cierreDeFotosRechazado: { tipo: "bienes.cierre-de-fotos-rechazado", version: 1 },
  cierreDeFotosRetirado: { tipo: "bienes.cierre-de-fotos-retirado", version: 1 },
  // T1-423: una foto guardada que ya no está en el almacén.
  fotoGuardadaPerdida: { tipo: "bienes.foto-guardada-perdida", version: 1 },
  // T1-534: el cierre manual de un PDF del acta que quedó pendiente, y un asentado que ya no está en el almacén.
  cierreDePdfPedido: { tipo: "bienes.cierre-de-pdf-pedido", version: 1 },
  cierreDePdfConfirmado: { tipo: "bienes.cierre-de-pdf-confirmado", version: 1 },
  cierreDePdfRechazado: { tipo: "bienes.cierre-de-pdf-rechazado", version: 1 },
  cierreDePdfRetirado: { tipo: "bienes.cierre-de-pdf-retirado", version: 1 },
  pdfAsentadoPerdido: { tipo: "bienes.pdf-asentado-perdido", version: 1 },
  // T1-476: el inventario inicial lo pide congelar una persona y lo confirma otra.
  congelamientoPedido: { tipo: "bienes.congelamiento-pedido", version: 1 },
  congelamientoConfirmado: { tipo: "bienes.congelamiento-confirmado", version: 1 },
  congelamientoRechazado: { tipo: "bienes.congelamiento-rechazado", version: 1 },
  congelamientoRetirado: { tipo: "bienes.congelamiento-retirado", version: 1 },
  /** Ya no se publica (T1-478): sigue acá para leer los guardados. */
  congelamientoSinEfecto: { tipo: "bienes.congelamiento-sin-efecto", version: 1 },
} as const;

/** Una versión de un bien del maestro (REQ-BIE-001), tal como se publica. */
export type DatosBienRegistrado = {
  bienId: string;
  /** Empresa dueña del registro: con esto autoriza quien recibe (contrato 7.2.10.2). */
  empresaId: string;
  /** Número de la versión: 1 en el alta, uno más en cada cambio. */
  version: number;
  clase: ClaseDeBien;
  linea: string;
  tipo: TipoDeBien;
  descripcion: string;
  /** Ramal y km (tres decimales); `null` en un vehículo, una máquina vial o un inmueble por coordenadas. */
  ramal: string | null;
  km: number | null;
  /** Solo en un inmueble ubicado por coordenadas (WGS84). */
  coordenadas: Coordenadas | null;
  /** El acto del Concedente que afecta el bien a la concesión fuera del anexo I (contrato 6.2.1), si lo hay. */
  actoDeAfectacion: ActoDeAfectacion | null;
  /** El tramo del anexo I que contiene el km (`ConsultasDeRed`); `null` sin km o si entró por el acto de afectación. */
  tramoId: string | null;
  /**
   * Solo en un bien de los anexos del PBCP que no se pudo ubicar (REQ-BIE-002): va por línea, sin ramal, km ni
   * coordenadas. Los demás bienes no llevan el campo.
   */
  sinUbicar?: true;
  /** REQ-BIE-007: el estado del bien en esta versión; solo está si se cargó. */
  estado?: EstadoDeBien;
  /** `usuario:<id>` de quien hizo el cambio. */
  autor: string;
  /** ISO 8601: desde cuándo rige esta versión. */
  vigenteDesde: string;
};

export type DatosBienModificado = DatosBienRegistrado & {
  /** Los campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
};

/** Qué pasó con las filas de un anexo importado (REQ-BIE-002). */
export type ResumenDeFilasDelAnexo = {
  /** Filas de datos del archivo (sin el encabezado ni las notas). */
  leidas: number;
  /** Bienes nuevos de esta importación. */
  cargadas: number;
  /** Filas que ya eran un bien de una importación anterior: no se duplican. */
  yaCargadas: number;
  /** De los bienes del archivo (nuevos o ya cargados), cuántos quedaron sin ubicar y cuántos repiten otro. */
  sinUbicar: number;
  duplicadas: number;
  /** No son bienes transferidos: las filas de totales. */
  excluidas: number;
  /** No se cargan: no se pueden leer o ya están cargadas con otros datos. */
  rechazadas: number;
};

/** Una importación de un anexo del PBCP (REQ-BIE-002), tal como se publica. */
export type DatosAnexoImportado = {
  importacionId: string;
  empresaId: string;
  linea: string;
  anexo: Anexo;
  /** Siempre «[reservado]»: lo escribe quien importa y puede nombrar a una persona (T1-499; Ley 25.326). */
  archivo: string;
  /** SHA-256 del contenido del archivo. */
  huella: string;
  filas: ResumenDeFilasDelAnexo;
  /** Los bienes que dio de alta esta importación (cada uno publicó su `bienes.bien-registrado`). */
  bienesNuevos: string[];
  autor: string;
};

/**
 * El relevamiento de un bien transferido para el informe conjunto (REQ-BIE-003), tal como se publica. Sin el responsable
 * ni el estado jurídico, que pueden nombrar a una persona (v2, T1-499; Ley 25.326).
 */
export type DatosRelevamiento = {
  relevamientoId: string;
  bienId: string;
  empresaId: string;
  /** 1 en el alta, uno más en cada cambio. */
  version: number;
  existencia: Existencia;
  estadoFisico: string | null;
  /** Solo qué son: la descripción y la referencia pueden nombrar a la otra parte (v2, T1-499). */
  contratosYGravamenes: Pick<ContratoOGravamen, "tipo">[];
  /** AAAA-MM-DD del relevamiento. */
  fecha: string | null;
  /** `usuario:<id>` de quien hizo el cambio. */
  autor: string;
};

export type DatosRelevamientoModificado = DatosRelevamiento & { cambios: string[] };

/**
 * Una ocupación de un inmueble (REQ-BIE-004), tal como se publica. Nunca lleva la identidad del ocupante (dato
 * personal, Ley 25.326) ni el detalle, que puede nombrarlo (v2, T1-499).
 */
export type DatosOcupacion = {
  ocupacionId: string;
  bienId: string;
  empresaId: string;
  linea: string;
  /** El ramal del tramo de la zona o, si la zona es un polígono, el del inmueble. */
  ramal: string | null;
  version: number;
  zona: ZonaDeOcupacion;
  caracter: CaracterDeOcupacion;
  desde: string | null;
  liberadaEl: string | null;
  autor: string;
};

/** `cambios` nombra `ocupante` cuando cambió la identidad, sin su valor. */
export type DatosOcupacionModificada = DatosOcupacion & { cambios: string[] };

/** Aviso del reloj del informe conjunto (REQ-BIE-003) para una empresa y una línea. */
export type DatosAvisoDelInformeConjunto = {
  empresaId: string;
  linea: string;
  estado: "por_vencer" | "vencido";
  /** ISO 8601: fin del día 120 desde la firma del contrato (hora argentina). */
  vence: string;
  /** Bienes transferidos vigentes de la línea que siguen sin relevar. */
  sinRelevar: number;
};

/**
 * Una observación del concesionario sobre el estado de un bien transferido (REQ-BIE-005; contrato 6.1.3 y 6.1.5), tal
 * como se publica. En `bienes.observacion-ampliada`, `fotos` son solo las que se sumaron. Desde T1-135, el alta sale
 * antes de subir las fotos (`fotos` vacío) y cada foto llega con `bienes.observacion-ampliada` cuando el almacén la
 * guarda.
 */
export type DatosObservacion = {
  observacionId: string;
  bienId: string;
  empresaId: string;
  texto: string;
  /** El dato del anexo del PBCP que la observación contradice. */
  datoDelAnexo: DatoDelAnexo;
  /** Contrato 6.1.3: si pide la desafectación del bien por no servir. */
  pideDesafectacion: boolean;
  /** Cada foto con su huella y su hora de captura; sin su autor ni el nombre del archivo (v2, T1-499). */
  fotos: Pick<FotoDeObservacion, "huella" | "capturadaEn">[];
  /** `usuario:<id>` de quien la cargó o sumó las fotos. */
  autor: string;
};

/** El cierre del informe conjunto de una empresa y una línea (REQ-BIE-003). Sin la identidad de los ocupantes. */
export type DatosInformeConjuntoCerrado = {
  informeId: string;
  empresaId: string;
  linea: string;
  /** Cuántos bienes transferidos tiene el informe. */
  bienes: number;
  /** Los bienes con alguna observación: quedan «en discrepancia» (contrato 6.1.5). */
  bienesEnDiscrepancia: string[];
  /** ISO 8601 del cierre. */
  cerradoEn: string;
  autor: string;
};

/**
 * El inventario inicial de una empresa y una línea, congelado para el Acta de TdP (REQ-BIE-006; contrato 5.4.2), tal
 * como se publica. Lo leen OBR, MAN y REG: es la línea de base de los dos primeros años (contrato 9.6.7).
 */
export type DatosInventarioInicialCongelado = {
  inventarioId: string;
  empresaId: string;
  linea: string;
  /** El informe conjunto cerrado del que sale (REQ-BIE-003). */
  informeConjuntoId: string;
  /** AAAA-MM-DD del Acta de TdP: desde ahí corren los 2 años. */
  fechaDelActa: string;
  referenciaDelActa: string;
  /** SHA-256 del JSON canónico del contenido congelado. */
  huella: string;
  bienes: number;
  /** Los bienes con observaciones: salen «en discrepancia» (contrato 6.1.5). */
  bienesEnDiscrepancia: string[];
  /** ISO 8601 del congelamiento. */
  congeladoEn: string;
  autor: string;
};

/**
 * El acta del inventario inicial firmada fuera del sistema, cargada con su PDF (REQ-BIE-006; ADR 0017, A). `partes`
 * son las que figuran en la constancia de quién firmó según el acta: lo que cargó una persona mirando el PDF.
 */
export type DatosActaDelInventarioCargada = {
  actaId: string;
  inventarioId: string;
  empresaId: string;
  linea: string;
  /** La huella del contenido congelado, la impresa en el acta. */
  huellaDelContenido: string;
  /** SHA-256 del PDF del acta. */
  huellaDelActa: string;
  partes: ParteDelActa[];
  /** ISO 8601 de la carga. */
  cargadaEn: string;
  autor: string;
};

/** La comunicación fehaciente de la huella del inventario y la del acta (REQ-BIE-006; contrato 34.3; ADR 0017, D). */
export type DatosHuellaDelInventarioComunicada = {
  comunicacionId: string;
  inventarioId: string;
  empresaId: string;
  linea: string;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  /** AAAA-MM-DD del envío. */
  fechaDeEnvio: string;
  huellaDelContenido: string;
  huellaDelActa: string;
  /** ISO 8601 del registro. */
  registradaEn: string;
  autor: string;
};

/**
 * Lo que la conciliación decidió de un PDF del acta del inventario inicial o de una comunicación cuya carga se cortó
 * (REQ-BIE-006; contrato 5.4.2; T1-400). Lo que encontró en el almacén está en la auditoría.
 */
export type DatosPdfDelActaConciliado = {
  /** La intención de la carga (`ipa_…`). */
  intencionId: string;
  inventarioId: string;
  empresaId: string;
  linea: string;
  tipo: "acta" | "constancia-de-envio";
  /** El acta (`aii_…`) o la comunicación (`chi_…`) que lo iba a nombrar: solo existe con `asentada`. */
  documentoId: string;
  estadoAnterior: "pendiente" | "fallida";
  estado: "asentada" | "huerfana" | "fallida" | "borrada-con-retencion" | "huella-distinta";
  /** SHA-256 del PDF que se quiso cargar. */
  huella: string;
  /** ISO 8601 de la corrida. */
  en: string;
  autor: string;
};

/** Un reclamo de la AC sobre un bien, con su calificación en la línea de base (REQ-BIE-007), tal como se publica. */
export type DatosReclamo = {
  reclamoId: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  version: number;
  /** AAAA-MM-DD del reclamo. */
  fecha: string;
  referencia: string;
  /** Siempre «[reservado]»: puede nombrar a quien reclama (T1-499; Ley 25.326). El texto se pide por la API. */
  descripcion: string;
  /** El estado en que la AC constató el bien, si lo dijo (escala del estado del bien). */
  estadoConstatado: EstadoDeBien | null;
  /**
   * Contrato 9.6.7: `no_sancionable` dentro de los 2 años sobre un bien sin deterioro respecto del inicio, con el estado
   * constatado por la AC; sin constatación, `pendiente_de_constatacion`.
   */
  calificacion: CalificacionDeReclamo;
  autor: string;
};

export type DatosReclamoModificado = DatosReclamo & { cambios: string[] };

/**
 * El acta de constatación de la AC adjunta a un reclamo, o su confirmación por otra persona (REQ-BIE-007; contrato
 * 9.6.7; ADR 0017, A; T1-175), con la calificación que queda. `estadoConstatado` es el que figura en el acta.
 */
export type DatosConstatacionDelReclamo = {
  reclamoId: string;
  constatacionId: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  estadoConstatado: EstadoDeBien;
  /** AAAA-MM-DD de la constatación que figura en el acta. */
  fechaDeConstatacion: string;
  /** SHA-256 del PDF del acta de constatación. */
  huellaDelActa: string;
  /** Si ya la confirmó una persona distinta de quien la cargó. */
  confirmada: boolean;
  calificacion: CalificacionDeReclamo;
  /** ISO 8601 de la carga o de la confirmación. */
  en: string;
  autor: string;
};

/**
 * El congelamiento de un inventario inicial dejó el acta de constatación de un reclamo anterior al Acta de TdP que rige: no
 * da el escudo del 9.6.7 y queda para revisión (REQ-BIE-007; contrato 9.6.7 y 5.4.2; T1-369).
 */
export type DatosConstatacionAnteriorALaTdp = {
  reclamoId: string;
  constatacionId: string;
  bienId: string;
  empresaId: string;
  /** La línea y el ramal del reclamo: la línea puede no ser la que se congeló. */
  linea: string;
  ramal: string | null;
  /** El inventario inicial que la marcó. */
  inventarioInicialId: string;
  /** AAAA-MM-DD de la constatación que figura en el acta. */
  fechaDeConstatacion: string;
  /** AAAA-MM-DD del Acta de TdP que rige para el bien con ese congelamiento; uno posterior puede cambiarla. */
  fechaDeLaTdp: string;
  /** La que queda con la marca: nunca `no_sancionable`. */
  calificacion: CalificacionDeReclamo;
  /** ISO 8601 del congelamiento. */
  en: string;
  autor: string;
};

/** La comunicación fehaciente de la huella del acta de constatación de un reclamo (contrato 34.3; ADR 0017, D). */
export type DatosHuellaDeLaConstatacionComunicada = {
  comunicacionId: string;
  reclamoId: string;
  constatacionId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  /** AAAA-MM-DD del envío. */
  fechaDeEnvio: string;
  huellaDelActa: string;
  /** ISO 8601 del registro. */
  registradaEn: string;
  autor: string;
};

/**
 * El pedido de cerrar a mano fotos perdidas de las observaciones, su confirmación o su rechazo por otra persona, o su
 * retiro por quien lo pidió (REQ-BIE-005; T1-398 y T1-417). Sin los motivos escritos: están en el pedido y en la tabla reservada.
 */
export type DatosCierreDeFotos = {
  cierreId: string;
  empresaId: string;
  /** La línea de los bienes de las fotos al pedir. */
  linea: string;
  estado: EstadoDePedidoDeCierre;
  /** Cada foto, con lo que se encontró al pedir: perdida o, desde T1-536, en el almacén sin poder asentarse. Con `confirmado`, quedaron `fallida`: no se recuperan. */
  fotos: { fotoId: string; observacionId: string; bienId: string; hallazgo: HallazgoDelCierreDeFotos }[];
  /** `usuario:<id>` de quien lo pidió. */
  pedidoPor: string;
  /** ISO 8601 del pedido, de la respuesta o del retiro. */
  en: string;
  /** `usuario:<id>` de quien lo pidió, lo confirmó, lo rechazó o lo retiró. */
  autor: string;
};

/**
 * Una foto `guardada` que ya no está en el almacén o no tiene la retención (REQ-BIE-005; T1-423): es una pérdida de
 * evidencia que alguien tiene que investigar. Su estado no cambió. Se supo al pedir o confirmar el cierre de otra foto,
 * que puede ser de otra empresa: el evento no dice quién lo hizo ni de cuál (contrato 7.2.10.2).
 */
export type DatosFotoGuardadaPerdida = {
  fotoId: string;
  observacionId: string;
  bienId: string;
  /** Empresa dueña de la foto: con esto autoriza quien recibe. */
  empresaId: string;
  linea: string;
  hallazgo: HallazgoDeFotoPerdida;
  /** ISO 8601. */
  en: string;
};

/**
 * El pedido de cerrar a mano un PDF del acta del inventario inicial o de una comunicación que quedó `pendiente`, su
 * confirmación o su rechazo por otra persona, o su retiro por quien lo pidió (REQ-BIE-006; T1-534). Sin los motivos, que
 * son texto libre reservado.
 */
export type DatosCierreDePdf = {
  cierreId: string;
  empresaId: string;
  linea: string;
  estado: EstadoDePedidoDeCierre;
  /** La intención de la carga (`ipa_…`). */
  intencionId: string;
  inventarioId: string;
  tipo: "acta" | "constancia-de-envio";
  /** Lo que se encontró en el almacén al pedir. */
  hallazgo: HallazgoDePdf;
  /** En qué estado queda la intención si se confirma; con `confirmado`, ya quedó así. */
  quedaria: EstadoDePdfCerrado;
  /** `usuario:<id>` de quien lo pidió. */
  pedidoPor: string;
  /** ISO 8601 del pedido, de la respuesta o del retiro. */
  en: string;
  /** `usuario:<id>` de quien lo pidió, lo confirmó, lo rechazó o lo retiró. */
  autor: string;
};

/**
 * Un PDF `asentada` que ya no está en el almacén o no tiene la retención (REQ-BIE-006; T1-534): es una pérdida de
 * evidencia que alguien tiene que investigar. Su estado no cambió. Se supo al pedir o confirmar el cierre de otro PDF,
 * que puede ser de otra empresa: el evento no dice quién lo hizo ni de cuál (contrato 7.2.10.2).
 */
export type DatosPdfAsentadoPerdido = {
  intencionId: string;
  inventarioId: string;
  tipo: "acta" | "constancia-de-envio";
  /** El acta (`aii_…`) o la comunicación (`chi_…`) que lo nombra. */
  documentoId: string;
  /** Empresa dueña del PDF: con esto autoriza quien recibe. */
  empresaId: string;
  linea: string;
  hallazgo: HallazgoDeFotoPerdida;
  /** ISO 8601. */
  en: string;
};

/**
 * El pedido de congelar el inventario inicial de una línea, y cómo terminó: confirmado o rechazado por otra persona, o
 * retirado por quien lo pidió (REQ-BIE-006; T1-476). Sin efecto, porque la línea se congeló en un solo paso, solo en los
 * guardados antes de T1-478. Sin el motivo, que es texto libre reservado. Confirmado, sale también
 * `bienes.inventario-inicial-congelado`.
 */
export type DatosPedidoDeCongelamiento = {
  pedidoId: string;
  empresaId: string;
  linea: string;
  estado: EstadoDePedidoDeCongelamiento;
  /** AAAA-MM-DD del Acta de TdP. */
  fechaDelActa: string;
  referenciaDelActa: string;
  /** SHA-256 de lo que se pidió congelar. */
  huella: string;
  /** `usuario:<id>` de quien lo pidió. */
  pedidoPor: string;
  /** El inventario congelado, con `confirmado` o `sin_efecto`; si no, `null`. */
  inventarioId: string | null;
  /** ISO 8601 del cambio. */
  en: string;
  /** `usuario:<id>` de quien lo pidió o lo respondió; con `sin_efecto`, de quien congeló. */
  autor: string;
};

export type EventoBienRegistrado = Evento<"bienes.bien-registrado", DatosBienRegistrado>;
export type EventoBienModificado = Evento<"bienes.bien-modificado", DatosBienModificado>;
export type EventoAnexoImportado = Evento<"bienes.anexo-importado", DatosAnexoImportado>;

export type EventoRelevamientoRegistrado = Evento<"bienes.relevamiento-registrado", DatosRelevamiento>;
export type EventoRelevamientoModificado = Evento<"bienes.relevamiento-modificado", DatosRelevamientoModificado>;
export type EventoOcupacionRegistrada = Evento<"bienes.ocupacion-registrada", DatosOcupacion>;
export type EventoOcupacionModificada = Evento<"bienes.ocupacion-modificada", DatosOcupacionModificada>;
export type EventoInformeConjuntoAvisado = Evento<"bienes.informe-conjunto-avisado", DatosAvisoDelInformeConjunto>;
export type EventoObservacionRegistrada = Evento<"bienes.observacion-registrada", DatosObservacion>;
export type EventoObservacionAmpliada = Evento<"bienes.observacion-ampliada", DatosObservacion>;
export type EventoInformeConjuntoCerrado = Evento<"bienes.informe-conjunto-cerrado", DatosInformeConjuntoCerrado>;
export type EventoInventarioInicialCongelado = Evento<
  "bienes.inventario-inicial-congelado",
  DatosInventarioInicialCongelado
>;
export type EventoActaDelInventarioCargada = Evento<
  "bienes.acta-del-inventario-cargada",
  DatosActaDelInventarioCargada
>;
export type EventoHuellaDelInventarioComunicada = Evento<
  "bienes.huella-del-inventario-comunicada",
  DatosHuellaDelInventarioComunicada
>;
export type EventoPdfDelActaConciliado = Evento<"bienes.pdf-del-acta-conciliado", DatosPdfDelActaConciliado>;
export type EventoReclamoRegistrado = Evento<"bienes.reclamo-registrado", DatosReclamo>;
export type EventoReclamoModificado = Evento<"bienes.reclamo-modificado", DatosReclamoModificado>;
export type EventoConstatacionDelReclamoAdjuntada = Evento<
  "bienes.constatacion-del-reclamo-adjuntada",
  DatosConstatacionDelReclamo
>;
export type EventoConstatacionDelReclamoConfirmada = Evento<
  "bienes.constatacion-del-reclamo-confirmada",
  DatosConstatacionDelReclamo
>;
export type EventoHuellaDeLaConstatacionComunicada = Evento<
  "bienes.huella-de-la-constatacion-comunicada",
  DatosHuellaDeLaConstatacionComunicada
>;
export type EventoConstatacionAnteriorALaTdpMarcada = Evento<
  "bienes.constatacion-anterior-a-la-tdp-marcada",
  DatosConstatacionAnteriorALaTdp
>;
export type EventoCierreDeFotosPedido = Evento<"bienes.cierre-de-fotos-pedido", DatosCierreDeFotos>;
export type EventoCierreDeFotosConfirmado = Evento<"bienes.cierre-de-fotos-confirmado", DatosCierreDeFotos>;
export type EventoCierreDeFotosRechazado = Evento<"bienes.cierre-de-fotos-rechazado", DatosCierreDeFotos>;
export type EventoCierreDeFotosRetirado = Evento<"bienes.cierre-de-fotos-retirado", DatosCierreDeFotos>;
export type EventoFotoGuardadaPerdida = Evento<"bienes.foto-guardada-perdida", DatosFotoGuardadaPerdida>;
export type EventoCierreDePdfPedido = Evento<"bienes.cierre-de-pdf-pedido", DatosCierreDePdf>;
export type EventoCierreDePdfConfirmado = Evento<"bienes.cierre-de-pdf-confirmado", DatosCierreDePdf>;
export type EventoCierreDePdfRechazado = Evento<"bienes.cierre-de-pdf-rechazado", DatosCierreDePdf>;
export type EventoCierreDePdfRetirado = Evento<"bienes.cierre-de-pdf-retirado", DatosCierreDePdf>;
export type EventoPdfAsentadoPerdido = Evento<"bienes.pdf-asentado-perdido", DatosPdfAsentadoPerdido>;
export type EventoCongelamientoPedido = Evento<"bienes.congelamiento-pedido", DatosPedidoDeCongelamiento>;
export type EventoCongelamientoConfirmado = Evento<"bienes.congelamiento-confirmado", DatosPedidoDeCongelamiento>;
export type EventoCongelamientoRechazado = Evento<"bienes.congelamiento-rechazado", DatosPedidoDeCongelamiento>;
export type EventoCongelamientoRetirado = Evento<"bienes.congelamiento-retirado", DatosPedidoDeCongelamiento>;
export type EventoCongelamientoSinEfecto = Evento<"bienes.congelamiento-sin-efecto", DatosPedidoDeCongelamiento>;

/**
 * Lectura del Acta de TdP con que se congeló el inventario inicial de una línea de una empresa (REQ-BIE-006; contrato
 * 5.4.2; ADR 0009 §2), o `null` si todavía no se congeló. Lee con la conexión o la transacción que recibe. La implementa
 * `leerActaDelInventarioInicial` de `@crm/bienes/consultas`, que las apps le pasan a quien la necesite.
 */
export type LeerActaDelInventarioInicial = (
  conexion: Conexion,
  consulta: { empresa: string; linea: string },
) => Promise<{ /** AAAA-MM-DD. */ fechaDelActa: string; referenciaDelActa: string } | null>;

/**
 * Rutas reservadas de cada evento (`reservados` de `publicar`): ninguna, porque desde T1-499 ningún evento lleva un dato
 * que nombre a una persona, salvo el id de usuario de quien hizo el cambio. Los textos en claro (la descripción de un
 * bien, el estado físico, una observación) piden en su campo no escribir datos de personas.
 */
export const RESERVADOS_DE_BIENES = {} as const;
