// Lo único que otro módulo puede importar de sucesos (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la clasificación. Solo tipos y constantes: nada de implementación. La
// documentación de cada evento está en SPEC.md. Un módulo maestro (red ferroviaria) no importa esto: se suscribe por
// el nombre del evento y lo valida con su propio esquema (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { DatoMinimoId } from "./dominio/avisoInicial.ts";
import type { Categoria, Clase, Gravedad, NoConformidad, Victimas } from "./dominio/catalogos.ts";
import type { Registro } from "./dominio/clasificacion.ts";

export type { DatoMinimoId } from "./dominio/avisoInicial.ts";
export type { Categoria, Clase, Gravedad, NoConformidad, TipoDeAccidente, Victimas } from "./dominio/catalogos.ts";
export type { Registro } from "./dominio/clasificacion.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_SUCESOS = {
  sucesoRegistrado: { tipo: "sucesos.suceso-registrado", version: 1 },
  sucesoActualizado: { tipo: "sucesos.suceso-actualizado", version: 1 },
  sucesoNormalizado: { tipo: "sucesos.suceso-normalizado", version: 1 },
  cruceIrregularCerrado: { tipo: "sucesos.cruce-irregular-cerrado", version: 1 },
  noConformidadRegistrada: { tipo: "sucesos.no-conformidad-registrada", version: 1 },
  arrollamientoRegistrado: { tipo: "sucesos.arrollamiento-registrado", version: 1 },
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
  datosFaltantes: DatoMinimoId[];
  motivosDeHechoRelevante: string[];
};

export type DatosSucesoRegistrado = FotoDelSuceso;

export type DatosSucesoActualizado = FotoDelSuceso & {
  /** Campos de la foto que cambiaron respecto de la anterior. */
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
