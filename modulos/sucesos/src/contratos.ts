// Lo único que otro módulo puede importar de sucesos (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la clasificación. Solo tipos y constantes: nada de implementación. La
// documentación de cada evento está en SPEC.md. Un módulo maestro (red ferroviaria) no importa esto: se suscribe por
// el nombre del evento y lo valida con su propio esquema (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import { eventoExterno } from "@crm/eventos/definicion";
import type { Cargo } from "@crm/identidad";
import type { DatoMinimoId } from "./dominio/avisoInicial.ts";
import type { Canal } from "./dominio/avisos.ts";
import type { Categoria, Clase, Gravedad, Marcas, NoConformidad, Victimas } from "./dominio/catalogos.ts";
import type { Registro } from "./dominio/clasificacion.ts";
import type {
  CanalDeComunicacion,
  PapelDelDestino,
  TipoDeComunicacionConConstancia,
} from "./dominio/comunicaciones.ts";
import type { AreaDeLaPlanilla } from "./dominio/danos.ts";
import type { Ambito, Destino, TipoDeAviso } from "./dominio/derivacion.ts";
import type { EstadoDeRecurso, TipoDeContacto, TipoDeRecurso } from "./dominio/emergencias.ts";
import type { Firmante, TipoDeDocumento } from "./dominio/expediente.ts";
import type { EstadoDeMedida, OrigenDeMedida } from "./dominio/investigacion.ts";
import type { CausaDeAnulacion } from "./dominio/remisionALaCnrt.ts";
import type { DecisionSobreElEnvio } from "./dominio/validacionDeEnvio.ts";

export type { DatoMinimoId } from "./dominio/avisoInicial.ts";
export type {
  Categoria,
  Clase,
  Gravedad,
  Marcas,
  NoConformidad,
  TipoDeAccidente,
  Victimas,
} from "./dominio/catalogos.ts";
export type { Registro } from "./dominio/clasificacion.ts";
export type { AreaDeLaPlanilla } from "./dominio/danos.ts";
export type { Firmante, TipoDeDocumento } from "./dominio/expediente.ts";
export type { EstadoDeMedida, OrigenDeMedida } from "./dominio/investigacion.ts";

/**
 * Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. A un sistema
 * externo sale solo lo que se define con `eventoExterno` (T1-551): los demás son internos, y en duda también. Los motivos
 * están en SPEC.md, «Cuáles salen a un sistema externo».
 */
export const EVENTOS_DE_SUCESOS = {
  sucesoRegistrado: { tipo: "sucesos.suceso-registrado", version: 1 },
  sucesoActualizado: { tipo: "sucesos.suceso-actualizado", version: 1 },
  sucesoNormalizado: { tipo: "sucesos.suceso-normalizado", version: 1 },
  cruceIrregularCerrado: { tipo: "sucesos.cruce-irregular-cerrado", version: 1 },
  noConformidadRegistrada: { tipo: "sucesos.no-conformidad-registrada", version: 1 },
  arrollamientoRegistrado: { tipo: "sucesos.arrollamiento-registrado", version: 1 },
  versionDelPreRegistrada: { tipo: "sucesos.version-del-pre-registrada", version: 2 },
  versionDelPreComunicada: { tipo: "sucesos.version-del-pre-comunicada", version: 1 },
  coordinacionDelPreRegistrada: { tipo: "sucesos.coordinacion-del-pre-registrada", version: 1 },
  cambioSignificativoRegistrado: { tipo: "sucesos.cambio-significativo-registrado", version: 1 },
  simulacroRegistrado: { tipo: "sucesos.simulacro-registrado", version: 2 },
  simulacroActualizado: { tipo: "sucesos.simulacro-actualizado", version: 2 },
  personalDelPreActualizado: { tipo: "sucesos.personal-del-pre-actualizado", version: 1 },
  capacitacionRegistrada: { tipo: "sucesos.capacitacion-registrada", version: 2 },
  capacitacionActualizada: { tipo: "sucesos.capacitacion-actualizada", version: 2 },
  alertaDelPre: { tipo: "sucesos.alerta-del-pre", version: 1 },
  expedienteAbierto: { tipo: "sucesos.expediente-abierto", version: 1 },
  expedienteActualizado: { tipo: "sucesos.expediente-actualizado", version: 1 },
  expedientePresentado: { tipo: "sucesos.expediente-presentado", version: 1 },
  documentoRegistrado: { tipo: "sucesos.documento-registrado", version: 1 },
  documentoCorregido: { tipo: "sucesos.documento-corregido", version: 1 },
  documentoFirmado: { tipo: "sucesos.documento-firmado", version: 1 },
  evidenciaRegistrada: { tipo: "sucesos.evidencia-registrada", version: 1 },
  personaRegistrada: { tipo: "sucesos.persona-registrada", version: 1 },
  pedidoDeInformeNotificado: { tipo: "sucesos.pedido-de-informe-notificado", version: 1 },
  descargoRecibido: { tipo: "sucesos.descargo-recibido", version: 1 },
  ordenDePasoANivelEmitida: { tipo: "sucesos.orden-de-paso-a-nivel-emitida", version: 1 },
  avisoRegistrado: { tipo: "sucesos.aviso-registrado", version: 1 },
  difusionValidada: { tipo: "sucesos.difusion-validada", version: 1 },
  hechoRelevanteDescartado: { tipo: "sucesos.hecho-relevante-descartado", version: 1 },
  alertaDeReloj: { tipo: "sucesos.alerta-de-reloj", version: 1 },
  contactoDeEmergenciaRegistrado: { tipo: "sucesos.contacto-de-emergencia-registrado", version: 1 },
  contactoDeEmergenciaActualizado: { tipo: "sucesos.contacto-de-emergencia-actualizado", version: 1 },
  recursoDeAuxilioRegistrado: { tipo: "sucesos.recurso-de-auxilio-registrado", version: 2 },
  recursoDeAuxilioActualizado: { tipo: "sucesos.recurso-de-auxilio-actualizado", version: 2 },
  informeDeInvestigacionFirmado: { tipo: "sucesos.informe-de-investigacion-firmado", version: 2 },
  medidaRegistrada: { tipo: "sucesos.medida-registrada", version: 2 },
  medidaActualizada: { tipo: "sucesos.medida-actualizada", version: 1 },
  alertaDeMedida: { tipo: "sucesos.alerta-de-medida", version: 1 },
  sucesoCerrado: { tipo: "sucesos.suceso-cerrado", version: 1 },
  planillaDeCostosFirmada: { tipo: "sucesos.planilla-de-costos-firmada", version: 1 },
  convenioDePasajerosVinculado: { tipo: "sucesos.convenio-de-pasajeros-vinculado", version: 1 },
  demandaRegistrada: { tipo: "sucesos.demanda-registrada", version: 1 },
  demandaAvisada: { tipo: "sucesos.demanda-avisada", version: 1 },
  alertaDeRemision: { tipo: "sucesos.alerta-de-remision", version: 1 },
  comunicacionEnviada: { tipo: "sucesos.comunicacion-enviada", version: 2 },
  constanciaDeComunicacionAsociada: { tipo: "sucesos.constancia-de-comunicacion-asociada", version: 1 },
  comunicacionValidada: { tipo: "sucesos.comunicacion-validada", version: 1 },
  estadoDeSituacionEmitido: { tipo: "sucesos.estado-de-situacion-emitido", version: 1 },
  documentoParaLaCnrtEmitido: { tipo: "sucesos.documento-para-la-cnrt-emitido", version: 1 },
  // Contrato 7.6.5.1: el registro del envío es lo que le abre el documento a la CNRT. La emisión, antes, es interna.
  documentoEnviadoALaCnrt: eventoExterno({
    tipo: "sucesos.documento-enviado-a-la-cnrt",
    version: 1,
    motivo:
      "Contrato 7.6.5.1 y técnico 8.4.1: el concesionario registró que ya le mandó el documento a la CNRT, que desde ese " +
      "momento lo ve en el sistema con los mismos datos que lleva el evento",
  }),
  envioALaCnrtValidado: { tipo: "sucesos.envio-a-la-cnrt-validado", version: 1 },
  envioALaCnrtAnulado: { tipo: "sucesos.envio-a-la-cnrt-anulado", version: 1 },
} as const;

/**
 * Estado del suceso. «registrado»: dado de alta, con datos de los once que pueden faltar; «informado»: sin datos
 * faltantes o con «no aplica» fundado (REQ-SUC-001); después, normalizado, en investigación y cerrado.
 */
export type EstadoDelSuceso = "registrado" | "informado" | "normalizado" | "en_investigacion" | "cerrado";

/** Ubicación y alcance del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). */
type Recurso = {
  sucesoId: string;
  /** Número visible del suceso (para el boletín y el parte). */
  numero: string;
  empresaId: string;
  linea: string;
  ramal: string;
  /** Kilómetro con tres decimales: la fuente de verdad de la ubicación. */
  km: number;
};

/** Lo que publican el alta y cada cambio: la foto completa del suceso, sin datos personales. */
export type FotoDelSuceso = Recurso & {
  /** La ubicación cae fuera de la concesión a la fecha del suceso (REQ-RED-001, según red ferroviaria). */
  fueraDeLaConcesion: boolean;
  estado: EstadoDelSuceso;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  registro: Registro;
  /** ISO 8601 con zona horaria. */
  horaSuceso: string;
  horaConocimiento: string;
  conTerceros: boolean;
  /** Cantidades, nunca identidades (Ley 25.326). */
  victimas: Victimas;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  /** Incendio, derrame y daño ambiental. */
  marcas: Marcas;
  datosFaltantes: DatoMinimoId[];
  motivosDeHechoRelevante: string[];
};

export type DatosSucesoRegistrado = FotoDelSuceso;

export type DatosSucesoActualizado = FotoDelSuceso & {
  /** Campos del suceso que cambiaron (de la foto o de los once datos del aviso), sin sus valores. */
  cambios: string[];
};

export type DatosSucesoNormalizado = Recurso & {
  /** ISO 8601: cuando se restableció la circulación. */
  normalizadoEn: string;
  /** Inicio y fin reales de la interrupción, si la hubo. */
  interrupcion: { inicio: string; fin: string } | null;
  /**
   * Número del boletín de precaución de velocidad emitido por los daños en la vía (anexo IV 5.2), o null si no hizo
   * falta. La constancia fundada de que no hacía falta no viaja (texto libre): queda en la normalización.
   */
  boletinDePrecaucion: string | null;
};

export type DatosCruceIrregularCerrado = Recurso & {
  /** Id del cruce en red ferroviaria, si estaba relevado; si no, vale el ramal y km. */
  cruceId: string | null;
  /** ISO 8601: cierre del cruce por Vía y Obras (SO-PE-001 V.3.3.4). */
  cerradoEn: string;
  /** Referencia del acta del escribano que dejó constancia del cierre, si ya está. */
  actaDeCierre: string | null;
};

export type DatosNoConformidadRegistrada = Omit<Recurso, "numero"> & {
  tipo: NoConformidad;
  gravedad: Extract<Gravedad, "incidente_grave" | "incidente">;
  categoria: "incidencia";
  subtipo: string | null;
  /** ISO 8601. */
  detectadaEn: string;
};

export type DatosArrollamientoRegistrado = Recurso & {
  horaSuceso: string;
  /** Reservado: lo reciben los handlers internos (personal), nunca una entrega externa. */
  conductor: { legajo: string };
};

/** Empresa y línea de un registro del plan de respuesta (de toda la línea, sin ramal). */
type DeLaLinea = { empresaId: string; linea: string };

/**
 * Una versión del PRE (REQ-SUC-019 y REQ-SUC-020): cada revisión es una versión. La 2 del evento dejó de llevar `motivo`, que
 * es texto libre (Ley 25.326; T1-456).
 */
export type DatosVersionDelPreRegistrada = DeLaLinea & {
  versionId: string;
  numero: number;
  /** `AAAA-MM-DD`. */
  revisadaEl: string;
  vigenteDesde: string;
  /** Solo si es un cargo del catálogo de `@crm/identidad`, como en `sucesos.medida-registrada`. */
  responsable?: string;
  /** Ids de los cambios significativos que esta revisión atiende. */
  cambiosAtendidos: string[];
};

export type DatosVersionDelPreComunicada = DeLaLinea & {
  versionId: string;
  numero: number;
  /** `AAAA-MM-DD`: comunicación a la CNRT (contrato 7.6.2.1). */
  comunicadaEl: string;
  vigenteDesde: string;
};

export type DatosCoordinacionDelPreRegistrada = DeLaLinea & {
  versionId: string;
  coordinacionId: string;
  operador: string;
  coordinadaEl: string;
};

export type DatosCambioSignificativoRegistrado = DeLaLinea & {
  cambioId: string;
  tipo: "infraestructura" | "operacion";
  ocurridoEl: string;
};

/**
 * Un simulacro (REQ-SUC-021). La versión 2 dejó de llevar el escenario y el nombre de cada participante: se escriben a mano y
 * pueden nombrar a una persona (Ley 25.326; T1-456).
 */
export type DatosSimulacro = DeLaLinea & {
  simulacroId: string;
  ramal: string;
  km: number;
  fecha: string;
  participantes: { tipo: "operador" | "organismo" | "propio" }[];
  accionesPendientes: number;
  version: number;
};

export type DatosSimulacroActualizado = DatosSimulacro & { cambios: string[] };

/** Alta o cambio del padrón de personal alcanzado, sin legajo ni nombre (Ley 25.326). */
export type DatosPersonalDelPreActualizado = DeLaLinea & {
  personalId: string;
  categoria: "operativo" | "jerarquico";
  activo: boolean;
  version: number;
};

/**
 * Una capacitación en el PRE (REQ-SUC-022): los asistentes van como cantidad, nunca sus legajos. La versión 2 dejó de llevar
 * el contenido, que es texto libre (Ley 25.326; T1-456).
 */
export type DatosCapacitacion = DeLaLinea & {
  capacitacionId: string;
  fecha: string;
  /** Solo si es un cargo del catálogo de `@crm/identidad`, como en `sucesos.medida-registrada`. */
  instructor?: string;
  cantidadDeAsistentes: number;
  version: number;
};

export type DatosCapacitacionActualizada = DatosCapacitacion & { cambios: string[] };

/** Aviso de un reloj del PRE: revisión o simulacro por vencer o vencido, o personal sin capacitación al cierre del año. */
export type DatosAlertaDelPre = DeLaLinea & {
  tipo: "revision" | "simulacro" | "capacitacion";
  estado: "por_vencer" | "vencido" | "sin_capacitacion";
  /** ISO 8601: vencimiento del reloj (revisión y simulacro). */
  vence: string | null;
  /** Año calendario cerrado (capacitación). */
  anio: number | null;
  /** Cantidad de personas sin capacitación (capacitación). */
  sinCapacitacion: number | null;
};

/** Los datos del expediente que deciden qué documentos exige (REQ-SUC-008 y REQ-SUC-011). */
export type DatosExpediente = Recurso & {
  expedienteId: string;
  conOperador: boolean;
  conDanos: boolean;
  pasoANivel: "regular" | "cruce_irregular" | null;
  /** Empresa operadora del tren: solo un usuario suyo firma por el operador (SO-PE-001 V.5). */
  empresaOperadora: string | null;
  version: number;
};

export type DatosExpedienteActualizado = DatosExpediente & { cambios: string[] };

/** La presentación a Seguridad Operacional (técnico 8.3.2 y 8.3.3): cumple el reloj de 5 días hábiles. */
export type DatosExpedientePresentado = Recurso & {
  expedienteId: string;
  presentadoEn: string;
  /** Vencimiento del reloj del expediente, si corre para el suceso. */
  vence: string | null;
  enPlazo: boolean;
};

/**
 * Un documento del expediente o una versión nueva: nunca su contenido, su motivo ni su huella (un documento reservado
 * tiene datos personales y la huella de un contenido chico se recupera probando candidatos).
 */
export type DatosDocumento = Recurso & {
  documentoId: string;
  tipo: TipoDeDocumento;
  reservado: boolean;
  versionId: string;
  /** Número de la versión: 1 en el alta, 2, 3… en cada corrección. */
  version: number;
};

/**
 * Una firma de la versión vigente de un documento: el firmante del formulario, el cargo funcional que lo firma y quién
 * lo ocupaba al firmar (ADR 0013). Los tres últimos se sumaron en T1-91 sin cambiar la versión: solo agregan campos.
 */
export type DatosDocumentoFirmado = DatosDocumento & {
  firmaId: string;
  firmante: Firmante;
  /** Cargo de `@crm/identidad` (`responsable_concesionario` y `responsable_operador` para el acta conjunta). */
  cargo: Cargo;
  /** El cargo como lo ocupaba quien firmó: `cargo`, `cargo@linea` o `cargo@linea/ramal`. */
  cargoOcupado: string;
  /** Quién lo ocupaba: el actor que firmó (`usuario:<id>`). */
  firmadoPor: string;
};

/**
 * Una evidencia del suceso preservada en el almacén (técnico 8.3.4; REQ-SUC-010): su id, la huella SHA-256 del archivo
 * y sus horas. Nunca el archivo, su nombre ni su descripción.
 */
export type DatosEvidenciaRegistrada = Recurso & {
  evidenciaId: string;
  huella: string;
  tipo: string;
  /** ISO 8601: captura (dispositivo o declarada) y carga. */
  capturadaEn: string;
  cargadaEn: string;
};

/**
 * Una persona del suceso registrada (testigo, víctima, conductor de un vehículo, quien socorrió o personal; REQ-SUC-024):
 * solo su id y su rol. Nunca el nombre, el documento, el domicilio, el contacto ni las lesiones (Ley 25.326).
 */
export type DatosPersonaRegistrada = Recurso & {
  personaId: string;
  rol: "testigo" | "victima" | "conductor_vehiculo" | "socorrista" | "personal";
};

/**
 * Un pedido de informe notificado a un agente (SO-PE-001/06; REQ-SUC-007): abre su reloj de 48 h. Solo ids y horas:
 * nunca el agente, lo que se le pregunta ni la huella (Ley 25.326).
 */
export type DatosPedidoDeInformeNotificado = Recurso & {
  pedidoId: string;
  /** ISO 8601: notificación al agente, inicio del reloj. */
  notificadoEn: string;
  /** ISO 8601: 48 h después. */
  vence: string;
};

/** El descargo firmado del agente (SO-PE-001/07): cumple el reloj de su pedido. Sin su contenido ni su huella. */
export type DatosDescargoRecibido = Recurso & {
  pedidoId: string;
  descargoId: string;
  /** ISO 8601. */
  recibidoEn: string;
  vence: string;
  enPlazo: boolean;
};

/**
 * Orden que abre mantenimiento después de un accidente en un paso a nivel o un cruce irregular (SO-PE-001 V.3.3.2 a
 * V.3.3.4; REQ-SUC-032): el relevamiento (Infraestructura) y, en un cruce irregular, el cierre (Vía y Obras).
 */
export type DatosOrdenDePasoANivelEmitida = Recurso & {
  ordenId: string;
  orden: "relevamiento" | "cierre";
  area: "infraestructura" | "via_y_obras";
  /** null si solo lo dice el subtipo del suceso (paso a nivel) y el expediente todavía no lo registró. */
  pasoANivel: "regular" | "cruce_irregular" | null;
  /** ISO 8601. */
  horaSuceso: string;
  norma: string;
};

/** Rutas reservadas de cada evento (`reservados` de `publicar`). */
export const RESERVADOS_DE_SUCESOS = {
  arrollamientoRegistrado: ["conductor"],
  convenioDePasajerosVinculado: ["tren"],
} as const;

/**
 * Cómo se lee la tabla `cambios_del_suceso` de una exportación (T1-496; contrato 7.6.4.2; Ley 25.326): va en `notas` del
 * manifiesto. Quien recibe el paquete no tiene que leer que no hubo cambios donde no se sabe, ni tomar por una corrección de la
 * carga el cambio de algo ya informado: el parte diario y el registro semestral llevan datos del suceso y su envío no cuelga
 * de él (contrato 24.3.3). Habla solo de esa tabla: la auditoría, que va en la completa, no
 * lleva esos valores desde T1-567, sino el campo y el id de su fila; los registros de antes, sí.
 */
export const NOTA_DE_LOS_CAMBIOS_DEL_SUCESO =
  "cambios_del_suceso lista cada dato del suceso que cambió desde el alta, con la hora del cambio. La lista " +
  "no dice si lo que decía antes ya se había informado. Las horas de las comunicaciones y los avisos del suceso están en " +
  "comunicaciones_del_suceso y avisos_del_suceso, y la fila del campo estado dice cuándo el suceso pasó a informado; pero el " +
  "suceso pudo haberse informado antes por otros envíos, como el parte diario y el registro semestral a la CNRT, que llevan " +
  "datos suyos y no figuran en el expediente de un suceso. Los cambios se guardan desde que existe esa tabla: una " +
  "lista vacía no prueba que no haya habido cambios antes. Una fila con con_valores en false dice que el dato se cargó, se " +
  "modificó o se volvió a cargar, y no muestra qué decía ni qué dice, porque es reservado o lo escribe una persona. En " +
  "esta tabla, los valores de tren, locomotora, origen, destino, clima y magnitud.vagones salen solo con los datos reservados, en " +
  "valor_anterior_reservado y valor_nuevo_reservado, donde un valor nulo quiere decir que no había dato.";

export type EventoSucesoRegistrado = Evento<"sucesos.suceso-registrado", DatosSucesoRegistrado>;
export type EventoSucesoActualizado = Evento<"sucesos.suceso-actualizado", DatosSucesoActualizado>;
export type EventoSucesoNormalizado = Evento<"sucesos.suceso-normalizado", DatosSucesoNormalizado>;
export type EventoCruceIrregularCerrado = Evento<"sucesos.cruce-irregular-cerrado", DatosCruceIrregularCerrado>;
export type EventoNoConformidadRegistrada = Evento<"sucesos.no-conformidad-registrada", DatosNoConformidadRegistrada>;
export type EventoArrollamientoRegistrado = Evento<"sucesos.arrollamiento-registrado", DatosArrollamientoRegistrado>;
export type EventoVersionDelPreRegistrada = Evento<"sucesos.version-del-pre-registrada", DatosVersionDelPreRegistrada>;
export type EventoVersionDelPreComunicada = Evento<"sucesos.version-del-pre-comunicada", DatosVersionDelPreComunicada>;
export type EventoCoordinacionDelPreRegistrada = Evento<
  "sucesos.coordinacion-del-pre-registrada",
  DatosCoordinacionDelPreRegistrada
>;
export type EventoCambioSignificativoRegistrado = Evento<
  "sucesos.cambio-significativo-registrado",
  DatosCambioSignificativoRegistrado
>;
export type EventoSimulacroRegistrado = Evento<"sucesos.simulacro-registrado", DatosSimulacro>;
export type EventoSimulacroActualizado = Evento<"sucesos.simulacro-actualizado", DatosSimulacroActualizado>;
export type EventoPersonalDelPreActualizado = Evento<
  "sucesos.personal-del-pre-actualizado",
  DatosPersonalDelPreActualizado
>;
export type EventoCapacitacionRegistrada = Evento<"sucesos.capacitacion-registrada", DatosCapacitacion>;
export type EventoCapacitacionActualizada = Evento<"sucesos.capacitacion-actualizada", DatosCapacitacionActualizada>;
export type EventoAlertaDelPre = Evento<"sucesos.alerta-del-pre", DatosAlertaDelPre>;
export type EventoExpedienteAbierto = Evento<"sucesos.expediente-abierto", DatosExpediente>;
export type EventoExpedienteActualizado = Evento<"sucesos.expediente-actualizado", DatosExpedienteActualizado>;
export type EventoExpedientePresentado = Evento<"sucesos.expediente-presentado", DatosExpedientePresentado>;
export type EventoDocumentoRegistrado = Evento<"sucesos.documento-registrado", DatosDocumento>;
export type EventoDocumentoCorregido = Evento<"sucesos.documento-corregido", DatosDocumento>;
export type EventoDocumentoFirmado = Evento<"sucesos.documento-firmado", DatosDocumentoFirmado>;
export type EventoEvidenciaRegistrada = Evento<"sucesos.evidencia-registrada", DatosEvidenciaRegistrada>;
export type EventoPersonaRegistrada = Evento<"sucesos.persona-registrada", DatosPersonaRegistrada>;
export type EventoPedidoDeInformeNotificado = Evento<
  "sucesos.pedido-de-informe-notificado",
  DatosPedidoDeInformeNotificado
>;
export type EventoDescargoRecibido = Evento<"sucesos.descargo-recibido", DatosDescargoRecibido>;
export type EventoOrdenDePasoANivelEmitida = Evento<
  "sucesos.orden-de-paso-a-nivel-emitida",
  DatosOrdenDePasoANivelEmitida
>;

/**
 * `sucesos.aviso-registrado`: un aviso del suceso enviado, con su hora y canal (REQ-SUC-003; SO-PE-001 V.1.3 y V.2). Lo
 * usa el boletín de novedades (BOL). Sin el destinatario, el texto ni su huella (SO-001 IV.3.1.3, REQ-SUC-025).
 */
export type DatosAvisoRegistrado = Recurso & {
  avisoId: string;
  tipo: TipoDeAviso;
  /** Destino de la derivación (`DESTINOS` de `src/dominio/derivacion.ts`). */
  destino: Destino;
  ambito: Ambito;
  canal: Canal;
  enviadoEn: string;
  obligatorio: boolean;
  /** Si citó la validación de Seguridad Operacional (destino externo que no es autoridad). */
  validado: boolean;
};

/** `sucesos.difusion-validada`: Seguridad Operacional validó un texto para un destino externo (REQ-SUC-025). */
export type DatosDifusionValidada = Recurso & {
  validacionId: string;
  destino: Destino;
  validadaEn: string;
};

/** `sucesos.hecho-relevante-descartado`: se descartó con fundamento (sin el fundamento, que puede nombrar a una persona). */
export type DatosHechoRelevanteDescartado = Recurso & {
  descartadoEn: string;
  motivos: string[];
};

/** `sucesos.alerta-de-reloj`: un reloj de 24 h por vencer (la hora 18) o vencido, una sola vez por reloj y estado. */
export type DatosAlertaDeReloj = Recurso & {
  relojId: string;
  tipo: "restitucion" | "restablecimiento" | "hecho_relevante";
  estado: "por_vencer" | "vencido";
  vence: string;
};

/** Contacto de emergencia del ramal (REQ-SUC-023): institucional; sin el teléfono. */
export type DatosContactoDeEmergencia = {
  contactoId: string;
  empresaId: string;
  linea: string;
  ramal: string;
  tipo: TipoDeContacto;
  provincia: string | null;
  departamento: string | null;
  municipio: string | null;
  activo: boolean;
  version: number;
};

/** Recurso de auxilio del ramal (REQ-SUC-023) con el km de su base y su estado. La versión 2 dejó de llevar `base` (T1-456). */
export type DatosRecursoDeAuxilio = {
  recursoId: string;
  empresaId: string;
  linea: string;
  ramal: string;
  tipo: TipoDeRecurso;
  baseKm: number;
  estado: EstadoDeRecurso;
  version: number;
};

export type EventoAvisoRegistrado = Evento<"sucesos.aviso-registrado", DatosAvisoRegistrado>;
export type EventoDifusionValidada = Evento<"sucesos.difusion-validada", DatosDifusionValidada>;
export type EventoHechoRelevanteDescartado = Evento<
  "sucesos.hecho-relevante-descartado",
  DatosHechoRelevanteDescartado
>;
export type EventoAlertaDeReloj = Evento<"sucesos.alerta-de-reloj", DatosAlertaDeReloj>;

/**
 * `sucesos.informe-de-investigacion-firmado` (REQ-SUC-009): la investigación interna concluyó en su informe. Sin los
 * textos (causas, conclusiones), que pueden nombrar personas, ni su huella: solo cantidades. La versión 2 dejó de llevar
 * `huella` (T1-471; Ley 25.326): está en el informe, por `informeId`.
 */
export type DatosInformeDeInvestigacionFirmado = Recurso & {
  informeId: string;
  firmadoEn: string;
  causas: number;
  /** Ids de las medidas de su cronograma; vacío si se firmó con el fundamento de que no hacen falta. */
  medidas: string[];
};

/**
 * `sucesos.medida-registrada` (REQ-SUC-013): una medida correctiva con su origen, responsable y vencimiento. La versión 2 dejó
 * de llevar `autoridad`, que se escribe a mano y puede nombrar a un juez (Ley 25.326; T1-456): está en la medida.
 */
export type DatosMedidaRegistrada = Recurso & {
  medidaId: string;
  origen: OrigenDeMedida;
  /**
   * Solo si es un cargo del catálogo de `@crm/identidad` (código o nombre exacto; `responsableParaEventos`, T1-129):
   * nunca el nombre de una persona (Ley 25.326). Si no lo es, el evento no trae el campo.
   */
  responsable?: string;
  /** `AAAA-MM-DD`. */
  vence: string;
  informeId: string | null;
};

/** `sucesos.medida-actualizada` (REQ-SUC-013): la medida se cumplió (con evidencia) o se verificó su eficacia. */
export type DatosMedidaActualizada = Recurso & {
  medidaId: string;
  estado: EstadoDeMedida;
  cumplidaEn: string | null;
  verificadaEn: string | null;
};

/** `sucesos.alerta-de-medida` (REQ-SUC-013): una medida vencida sin cumplir, una sola vez por medida. */
export type DatosAlertaDeMedida = Recurso & {
  medidaId: string;
  origen: OrigenDeMedida;
  /** Como en `sucesos.medida-registrada`: solo si es un cargo del catálogo (T1-129). */
  responsable?: string;
  /** `AAAA-MM-DD`. */
  vence: string;
  avisadaEn: string;
};

/** `sucesos.suceso-cerrado` (REQ-SUC-009; técnico 8.3): el suceso se cerró con su investigación concluida. */
export type DatosSucesoCerrado = Recurso & {
  cerradoEn: string;
  informeId: string;
};

export type EventoInformeDeInvestigacionFirmado = Evento<
  "sucesos.informe-de-investigacion-firmado",
  DatosInformeDeInvestigacionFirmado
>;
export type EventoMedidaRegistrada = Evento<"sucesos.medida-registrada", DatosMedidaRegistrada>;
export type EventoMedidaActualizada = Evento<"sucesos.medida-actualizada", DatosMedidaActualizada>;
export type EventoAlertaDeMedida = Evento<"sucesos.alerta-de-medida", DatosAlertaDeMedida>;
export type EventoSucesoCerrado = Evento<"sucesos.suceso-cerrado", DatosSucesoCerrado>;

/** Un renglón de la planilla /04 en el evento de costos: importes en pesos, texto con dos decimales. */
export type CostoFirmado = {
  costoId: string;
  area: AreaDeLaPlanilla;
  rubro: string;
  cantidad: number;
  unidad: string;
  precioUnitario: string;
  total: string;
};

/**
 * `sucesos.planilla-de-costos-firmada` (REQ-SUC-027; contrato 9.3.3 y SO-PE-001/04): los costos del daño por terceros,
 * firmados, para el ERP y el reclamo al tercero o a la aseguradora. Sin datos personales.
 */
export type DatosPlanillaDeCostosFirmada = Recurso & {
  danoId: string;
  firmadoEn: string;
  /** Inicio y fin de los trabajos (ISO 8601). */
  inicio: string;
  fin: string;
  /** SHA-256 de lo firmado. */
  huella: string;
  moneda: "ARS";
  total: string;
  porArea: { area: AreaDeLaPlanilla; total: string }[];
  costos: CostoFirmado[];
};

export type EventoPlanillaDeCostosFirmada = Evento<"sucesos.planilla-de-costos-firmada", DatosPlanillaDeCostosFirmada>;

/**
 * `sucesos.convenio-de-pasajeros-vinculado` (REQ-SUC-028; anexo 4 de los PBCP): el suceso con un tren de pasajeros
 * quedó vinculado a su convenio. Lo usa el informe a la CNRT con copia al operador (T1-73).
 */
export type DatosConvenioDePasajerosVinculado = Recurso & {
  vinculoId: string;
  /** Id del convenio en el catálogo (`dominio/convenios.ts`). */
  convenio: string;
  operador: "SOFSE";
  tren: string;
  plazoDeAviso: "48_horas_corridas" | "2_dias_habiles";
};

/** `sucesos.demanda-registrada` (REQ-SUC-029): una demanda o reclamo abrió el reloj del aviso al operador. */
export type DatosDemandaRegistrada = Recurso & {
  demandaId: string;
  convenio: string;
  tipo: "demanda" | "reclamo";
  /** ISO 8601. */
  recibidaEn: string;
  plazo: "48_horas_corridas" | "2_dias_habiles";
  vence: string;
};

/** `sucesos.demanda-avisada` (REQ-SUC-029): el aviso fehaciente al operador, con copia adjunta y constancia. */
export type DatosDemandaAvisada = Recurso & {
  demandaId: string;
  convenio: string;
  /** ISO 8601. */
  enviadoEn: string;
  medio: "carta_documento" | "nota_con_acuse" | "correo_electronico" | "gde";
  /** SHA-256 de la copia de lo recibido y de la constancia del envío. */
  copiaHuella: string;
  constanciaHuella: string;
  vence: string;
  enPlazo: boolean;
};

export type EventoConvenioDePasajerosVinculado = Evento<
  "sucesos.convenio-de-pasajeros-vinculado",
  DatosConvenioDePasajerosVinculado
>;
export type EventoDemandaRegistrada = Evento<"sucesos.demanda-registrada", DatosDemandaRegistrada>;
export type EventoDemandaAvisada = Evento<"sucesos.demanda-avisada", DatosDemandaAvisada>;

/**
 * `sucesos.alerta-de-remision` (REQ-SUC-018 y REQ-SUC-014): el parte de un día venció sin enviarse, o el registro de un
 * semestre está por vencer o vencido sin remitir a la CNRT. Una sola vez por empresa, línea, documento, período y
 * estado, y otra vez si se anula el envío del período (T1-452).
 */
export type DatosAlertaDeRemision = {
  empresaId: string;
  linea: string;
  documento: "parte_diario" | "registro_semestral";
  /** El día del parte (`AAAA-MM-DD`) o el número del semestre de la concesión, como texto. */
  periodo: string;
  estado: "sin_enviar" | "por_vencer" | "vencido";
  /** ISO 8601: último instante para remitirlo. */
  vence: string;
  avisadaEn: string;
  /** Solo si el período se quedó sin envío porque se anuló: la última anulación. */
  anulacionId?: string;
};

export type EventoAlertaDeRemision = Evento<"sucesos.alerta-de-remision", DatosAlertaDeRemision>;

/**
 * `sucesos.comunicacion-enviada` (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028): la comunicación con constancia salió
 * a todos sus destinos (hecho relevante al Concedente y a la CNRT; arrollamiento al registro de la CNRT y a la ART;
 * informe a la CNRT con copia al operador de pasajeros). Sin los destinatarios, el texto ni su huella. La versión 2 dejó
 * de llevar `huella` (T1-471; Ley 25.326): la constancia está en cada comunicación, por `comunicacionId`.
 */
export type DatosComunicacionEnviada = Recurso & {
  tipo: TipoDeComunicacionConConstancia;
  comunicaciones: { comunicacionId: string; destino: Destino; papel: PapelDelDestino }[];
  canal: CanalDeComunicacion;
  /** ISO 8601. */
  enviadaEn: string;
  /** Vencimiento del reloj que cumple (hecho relevante) y si salió a tiempo; null sin reloj. */
  vence: string | null;
  /**
   * A qué hora quedó cumplido el reloj (T1-172): la del envío, o la del registro si se registró retroactivo sin
   * constancia. `enPlazo` compara esta hora con `vence`. Null sin reloj.
   */
  cumplidoEn: string | null;
  enPlazo: boolean | null;
  /**
   * Retroactivo con la evidencia de cada destino, si la hora declarada cae en plazo y la del registro no (vencimiento
   * inclusivo; T1-172, revisión de la PR #384): la hora declarada, a validar por otro usuario; `cumplidoEn` y `enPlazo`
   * van null. Null en los demás (con el registro en plazo, o la declarada también fuera, cumple a la hora del registro).
   */
  aValidarEn: string | null;
};

export type EventoComunicacionEnviada = Evento<"sucesos.comunicacion-enviada", DatosComunicacionEnviada>;

/**
 * `sucesos.constancia-de-comunicacion-asociada` (T1-172; REQ-SUC-006; contrato 24.3.1): se asoció después una evidencia
 * del suceso como constancia de un envío. Si con ella cada destino de un hecho relevante registrado retroactivo tiene
 * su constancia y la hora declarada cae en plazo y la del registro no (vencimiento inclusivo), el reloj queda a validar
 * por otro usuario (`aValidarEn`); `cumplimientoMovido` queda en false desde la
 * revisión de la PR #384 (la constancia ya no mueve sola el cumplimiento). Sin destinatarios ni texto.
 */
export type DatosConstanciaDeComunicacionAsociada = Recurso & {
  comunicacionId: string;
  tipo: string;
  destino: string | null;
  evidenciaId: string;
  /** El cumplimiento vigente del reloj del hecho relevante y si está en plazo; null si la comunicación no tiene reloj. */
  cumplidoEn: string | null;
  enPlazo: boolean | null;
  cumplimientoMovido: boolean;
  /** La hora declarada del envío si el reloj quedó a validar por otro usuario; `cumplidoEn` y `enPlazo` van null. */
  aValidarEn: string | null;
};

export type EventoConstanciaDeComunicacionAsociada = Evento<
  "sucesos.constancia-de-comunicacion-asociada",
  DatosConstanciaDeComunicacionAsociada
>;

/**
 * `sucesos.comunicacion-validada` (T1-358; REQ-SUC-006; contrato 24.3.1): otro usuario, con el cargo de Jefe de UP,
 * aprobó o rechazó la hora declarada de un envío retroactivo «a validar» a un destino. Aprobado cada
 * destino, el reloj cumple (`cumplidoEn`) a la hora declarada; con uno rechazado, a la del registro y fuera de plazo,
 * sin esperar al otro; si no, sigue a validar (`aValidarEn`). Sin el fundamento
 * (reservado: está solo en `validaciones_de_comunicacion`) ni quién decidió (en esa tabla y en la auditoría).
 */
export type DatosComunicacionValidada = Recurso & {
  comunicacionId: string;
  tipo: string;
  destino: string;
  decision: DecisionSobreElEnvio;
  /** ISO 8601. */
  decididaEn: string;
  vence: string;
  /** Null mientras falte decidir el envío a otro destino y ninguno se haya rechazado. */
  cumplidoEn: string | null;
  enPlazo: boolean | null;
  aValidarEn: string | null;
};

export type EventoComunicacionValidada = Evento<"sucesos.comunicacion-validada", DatosComunicacionValidada>;

/**
 * `sucesos.estado-de-situacion-emitido` (T1-144; REQ-SUC-034; SO-001 IV.4.8): se emitió un estado de situación nuevo de
 * una línea a una fecha de corte. Una sola vez por informe: emitir otra vez el mismo corte con el mismo contenido no
 * lo publica. Es de toda la línea: sin ramal ni suceso.
 */
export type DatosEstadoDeSituacionEmitido = {
  informeId: string;
  empresaId: string;
  linea: string;
  /** ISO 8601. */
  corte: string;
  plantilla: string;
  version: number;
  /** SHA-256 del PDF y del JSON canónico de los datos. */
  huella: string;
  huellaDatos: string;
  /** ISO 8601. */
  emitidoEn: string;
};

export type EventoEstadoDeSituacionEmitido = Evento<
  "sucesos.estado-de-situacion-emitido",
  DatosEstadoDeSituacionEmitido
>;

/** Un parte diario o un registro semestral de la línea entera de una empresa: sin ramal ni suceso. */
type DocumentoDeLaCnrt = {
  documentoId: string;
  empresaId: string;
  linea: string;
  documento: "parte_diario" | "registro_semestral";
  /** El día del parte (`AAAA-MM-DD`) o el número del semestre de la concesión, como texto. */
  periodo: string;
};

/** Cómo quedó la remisión del período con todos sus envíos. Las horas, ISO 8601. */
export type RemisionALaCnrt = {
  vence: string;
  estado: "pendiente" | "vencida" | "a_validar" | "cumplida" | "cumplida_tarde";
  cumplidaEn: string | null;
  /** La hora declarada en plazo que otra persona tiene que validar; mientras tanto `cumplidaEn` va null. */
  aValidarEn: string | null;
};

/**
 * `sucesos.documento-para-la-cnrt-emitido` (T1-72; REQ-SUC-014, REQ-SUC-015 y REQ-SUC-018): se emitió un parte diario o un
 * registro semestral. Una sola vez por período, versión de plantilla y corte. Emitir no es enviar.
 */
export type DatosDocumentoParaLaCnrtEmitido = DocumentoDeLaCnrt & {
  plantilla: string;
  version: number;
  corte: string;
  /** SHA-256 del PDF. */
  huella: string;
  /** Cuántos sucesos lleva. */
  sucesos: number;
  emitidoEn: string;
};

export type EventoDocumentoParaLaCnrtEmitido = Evento<
  "sucesos.documento-para-la-cnrt-emitido",
  DatosDocumentoParaLaCnrtEmitido
>;

/**
 * `sucesos.documento-enviado-a-la-cnrt` (T1-72; técnico 8.4.1; SO-PE-001 V.1.12): una persona registró que mandó el
 * documento. Sin a quién, la constancia ni quién lo registró (Ley 25.326). Sale a los sistemas externos suscriptos: un campo
 * nuevo tiene que ser algo que la CNRT ya lea, y sube la versión (T1-551).
 */
export type DatosDocumentoEnviadoALaCnrt = DocumentoDeLaCnrt & {
  envioId: string;
  huella: string;
  canal: CanalDeComunicacion;
  /** La hora declarada del envío y la de su registro. */
  enviadoEn: string;
  registradoEn: string;
  remision: RemisionALaCnrt;
};

export type EventoDocumentoEnviadoALaCnrt = Evento<"sucesos.documento-enviado-a-la-cnrt", DatosDocumentoEnviadoALaCnrt>;

/**
 * `sucesos.envio-a-la-cnrt-validado` (T1-72): otra persona, con el cargo de Jefe de UP, aprobó o rechazó la hora declarada
 * de un envío cargado después del plazo. Sin el fundamento ni quién decidió (reservados).
 */
export type DatosEnvioALaCnrtValidado = DocumentoDeLaCnrt & {
  envioId: string;
  decision: DecisionSobreElEnvio;
  decididaEn: string;
  /** Solo si es la validación que se admite tras un rechazo del período (T1-474): el id de ese rechazo. */
  rechazoAnteriorId?: string;
  remision: RemisionALaCnrt;
};

export type EventoEnvioALaCnrtValidado = Evento<"sucesos.envio-a-la-cnrt-validado", DatosEnvioALaCnrtValidado>;

/**
 * `sucesos.envio-a-la-cnrt-anulado` (T1-452): un envío registrado no valía (cargado por error, o rebotó) y ya no cumple la
 * remisión de su período. El envío queda. Sin el motivo ni quién lo anuló (reservados).
 */
export type DatosEnvioALaCnrtAnulado = DocumentoDeLaCnrt & {
  envioId: string;
  anulacionId: string;
  anuladoEn: string;
  /** Desde T1-474; los publicados antes no la llevan. */
  causa?: CausaDeAnulacion;
  remision: RemisionALaCnrt;
};

export type EventoEnvioALaCnrtAnulado = Evento<"sucesos.envio-a-la-cnrt-anulado", DatosEnvioALaCnrtAnulado>;
