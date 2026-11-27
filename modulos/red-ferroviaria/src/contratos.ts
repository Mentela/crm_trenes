// Lo único que otro módulo puede importar de red ferroviaria (ADR 0001 y 0009): los eventos que publica, con su
// nombre, versión y forma, los tipos públicos de la red y el puerto de consulta `ConsultasDeRed` (ADR 0009 §2). Solo
// tipos, constantes, interfaces de puertos y funciones puras de `dominio/`; nunca la implementación, que está en
// `consultas.ts` y la inyectan las apps. La documentación de cada evento y del puerto está en SPEC.md.
import type { Evento } from "@crm/eventos";
import type { QueryExecutorProvider } from "kysely";
import type { CodigoDeProvincia } from "./dominio/jurisdiccion.ts";
import type { TipoDeLimite } from "./dominio/limites.ts";
import type { FechaCivil, FUERA_DE_LA_CONCESION, OrigenDelTramo } from "./dominio/tramos.ts";
import type { CambioConVigencia } from "./dominio/vigencia.ts";

export type { CodigoDeProvincia, HuecoDeJurisdiccion } from "./dominio/jurisdiccion.ts";
export { PROVINCIAS } from "./dominio/jurisdiccion.ts";
export type { TipoDeLimite } from "./dominio/limites.ts";
export { TIPOS_DE_LIMITE } from "./dominio/limites.ts";
export type { FechaCivil, OrigenDelTramo, SituacionEnLaConcesion } from "./dominio/tramos.ts";
export { FUERA_DE_LA_CONCESION } from "./dominio/tramos.ts";
export type { CambioConVigencia } from "./dominio/vigencia.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_RED_FERROVIARIA = {
  tramoRegistrado: { tipo: "red-ferroviaria.tramo-registrado", version: 1 },
  progresivasCambiadas: { tipo: "red-ferroviaria.progresivas-cambiadas", version: 1 },
  limiteRegistrado: { tipo: "red-ferroviaria.limite-registrado", version: 1 },
  jurisdiccionRegistrada: { tipo: "red-ferroviaria.jurisdiccion-registrada", version: 1 },
  listadoImportado: { tipo: "red-ferroviaria.listado-importado", version: 1 },
} as const;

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
 * Una importación de un listado del pliego (REQ-RED-002 y REQ-RED-004): el archivo con su huella, la cuenta de filas
 * del informe y cuántas filas cargó esta vez (0 si el archivo ya estaba cargado). El informe completo queda en el
 * módulo; los tramos concesionados que carga salen cada uno en su `red-ferroviaria.tramo-registrado`.
 */
export type DatosListadoImportado = {
  importacionId: string;
  linea: string;
  listado: "ramales";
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

/** Rutas reservadas de cada evento (`reservados` de `publicar`): la red no tiene datos personales. */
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
    | { dentro: true; tramo: TramoDeLaUbicacion }
    | { dentro: false; situacion: typeof FUERA_DE_LA_CONCESION }
  )
>;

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
}
