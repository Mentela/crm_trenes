// Lo único que otro módulo puede importar de sucesos (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la clasificación. Solo tipos y constantes: nada de implementación. La
// documentación de cada evento está en SPEC.md. Un módulo maestro (red ferroviaria) no importa esto: se suscribe por
// el nombre del evento y lo valida con su propio esquema (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { DatoMinimoId } from "./dominio/avisoInicial.ts";
import type { Categoria, Clase, Gravedad, Marcas, NoConformidad, Victimas } from "./dominio/catalogos.ts";
import type { Registro } from "./dominio/clasificacion.ts";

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

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_SUCESOS = {
  sucesoRegistrado: { tipo: "sucesos.suceso-registrado", version: 1 },
  sucesoActualizado: { tipo: "sucesos.suceso-actualizado", version: 1 },
  sucesoNormalizado: { tipo: "sucesos.suceso-normalizado", version: 1 },
  cruceIrregularCerrado: { tipo: "sucesos.cruce-irregular-cerrado", version: 1 },
  noConformidadRegistrada: { tipo: "sucesos.no-conformidad-registrada", version: 1 },
  arrollamientoRegistrado: { tipo: "sucesos.arrollamiento-registrado", version: 1 },
  versionDelPreRegistrada: { tipo: "sucesos.version-del-pre-registrada", version: 1 },
  versionDelPreComunicada: { tipo: "sucesos.version-del-pre-comunicada", version: 1 },
  coordinacionDelPreRegistrada: { tipo: "sucesos.coordinacion-del-pre-registrada", version: 1 },
  cambioSignificativoRegistrado: { tipo: "sucesos.cambio-significativo-registrado", version: 1 },
  simulacroRegistrado: { tipo: "sucesos.simulacro-registrado", version: 1 },
  simulacroActualizado: { tipo: "sucesos.simulacro-actualizado", version: 1 },
  personalDelPreActualizado: { tipo: "sucesos.personal-del-pre-actualizado", version: 1 },
  capacitacionRegistrada: { tipo: "sucesos.capacitacion-registrada", version: 1 },
  capacitacionActualizada: { tipo: "sucesos.capacitacion-actualizada", version: 1 },
  alertaDelPre: { tipo: "sucesos.alerta-del-pre", version: 1 },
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

/** Una versión del PRE (REQ-SUC-019 y REQ-SUC-020): cada revisión es una versión. */
export type DatosVersionDelPreRegistrada = DeLaLinea & {
  versionId: string;
  numero: number;
  /** `AAAA-MM-DD`. */
  revisadaEl: string;
  vigenteDesde: string;
  motivo: string;
  responsable: string;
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

/** Un simulacro (REQ-SUC-021), sin nombres de personas: participantes como empresas u organismos. */
export type DatosSimulacro = DeLaLinea & {
  simulacroId: string;
  ramal: string;
  km: number;
  fecha: string;
  escenario: string;
  participantes: { tipo: "operador" | "organismo" | "propio"; nombre: string }[];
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

/** Una capacitación en el PRE (REQ-SUC-022): los asistentes van como cantidad, nunca sus legajos. */
export type DatosCapacitacion = DeLaLinea & {
  capacitacionId: string;
  fecha: string;
  contenido: string;
  instructor: string;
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

/** Rutas reservadas de cada evento (`reservados` de `publicar`). */
export const RESERVADOS_DE_SUCESOS = {
  arrollamientoRegistrado: ["conductor"],
} as const;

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
