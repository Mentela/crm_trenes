// Modelo de las pantallas de consulta del parte diario, del registro semestral y del plan de respuesta (T1-40): los
// tipos de lo que devuelven las rutas de T1-36 y del plan (T1-08 a T1-10), las rutas que se piden y los textos. Lógica
// pura y sin dependencias de Node: corre en el navegador. Los catálogos del plan repiten los de
// `dominio/planDeRespuesta.ts`, que arrastra `@crm/nucleo`; `informes.test.ts` verifica que coincidan.
import type { TonoInsignia } from "@crm/ui";
import { RUTA_DE_SUCESOS } from "./modelo.ts";

// --- Fechas civiles en la hora oficial --------------------------------------------------------------------------

/** Argentina es UTC−3 todo el año: la hora oficial de la concesión (no la del navegador). */
const DESFASE_OFICIAL_MS = 3 * 60 * 60 * 1000;
const UN_DIA_MS = 24 * 60 * 60 * 1000;

/** El día `AAAA-MM-DD` de un instante en la hora oficial. */
export const diaOficial = (instante: Date) =>
  new Date(instante.getTime() - DESFASE_OFICIAL_MS).toISOString().slice(0, 10);

/** `AAAA-MM-DD` más (o menos) `dias` días civiles. */
export const sumarDias = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + dias * UN_DIA_MS).toISOString().slice(0, 10);

/** «dd/mm/aaaa» de un `AAAA-MM-DD`. */
export const diaLegible = (dia: string) => dia.split("-").reverse().join("/");

const inicioDelDia = (dia: string) => new Date(`${dia}T00:00:00.000-03:00`);
const finDelDia = (dia: string) => new Date(`${dia}T23:59:59.999-03:00`);

const conConsulta = (ruta: string, parametros: Record<string, string | number | null | undefined>) => {
  const consulta = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor !== null && valor !== undefined && valor !== "") consulta.set(clave, String(valor));
  }
  return `${ruta}?${consulta.toString()}`;
};

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// --- Parte diario (REQ-SUC-018) ---------------------------------------------------------------------------------

export type Victimas = { fatales: number; heridosGraves: number; heridosLeves: number };

/** Un suceso en el parte (`GET /api/sucesos/parte-diario`). */
export type NovedadDelParte = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: string;
  clase: string;
  categoria: string;
  subtipo: string | null;
  gravedad: string;
  interrumpe: boolean;
  victimas: Victimas;
  normalizadoEn: string | null;
  cerradoEn: string | null;
};

export type TipoDeAmpliacion =
  | "inicio_de_trabajos"
  | "normalizacion"
  | "expediente_presentado"
  | "informe_firmado"
  | "medida_cumplida"
  | "medida_verificada"
  | "cierre";

export type AmpliacionDelParte = { sucesoId: string; numero: string; tipo: TipoDeAmpliacion | string; en: string };

export type CorteDeVia = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  desde: string;
  minutos: number;
};

export type ParteDelDia = {
  dia: string;
  corte: string;
  /** El día ya terminó: el parte no cambia más. */
  completo: boolean;
  /** Falso antes de la toma de posesión: ese día no se remite a la CNRT. */
  seRemite: boolean;
  filtro: { linea: string | null };
  novedadesDelDia: NovedadDelParte[];
  novedadesAnteriores: NovedadDelParte[];
  ampliaciones: AmpliacionDelParte[];
  cortesDeVia: CorteDeVia[];
  /** Cursor de la página siguiente del mismo parte (T1-142), o null en la última. */
  siguiente?: string | null;
};

/** Las ampliaciones del parte en palabras (SO-PE-001 V.1.12). */
export const AMPLIACIONES: Record<TipoDeAmpliacion, string> = {
  inicio_de_trabajos: "Inicio de los trabajos de restitución",
  normalizacion: "Normalización de la circulación",
  expediente_presentado: "Expediente presentado",
  informe_firmado: "Informe de investigación firmado",
  medida_cumplida: "Medida cumplida",
  medida_verificada: "Medida verificada",
  cierre: "Cierre del suceso",
};

export const ampliacionDe = (tipo: string) => AMPLIACIONES[tipo as TipoDeAmpliacion] ?? tipo;

export const rutaDelParte = ({ dia, linea, despuesDe }: { dia: string; linea: string | null; despuesDe?: string }) =>
  conConsulta(`${RUTA_DE_SUCESOS}/parte-diario`, { dia, linea, despuesDe });

/** El orden de las ampliaciones de un mismo suceso a la misma hora, como el dominio. */
const ORDEN_DE_AMPLIACION = Object.keys(AMPLIACIONES);

/**
 * El parte entero (REQ-SUC-018): la API lo da por páginas de sucesos con el mismo corte (`siguiente`); se piden todas
 * y se unen. Las novedades y los cortes ya vienen en el orden del parte; las ampliaciones se vuelven a ordenar por hora.
 */
export async function parteEntero(
  leerPagina: (despuesDe: string | null) => Promise<ParteDelDia>,
): Promise<ParteDelDia> {
  const primera = await leerPagina(null);
  const paginas = [primera];
  const vistos = new Set<string>();
  for (let cursor = primera.siguiente ?? null; cursor && !vistos.has(cursor); ) {
    vistos.add(cursor);
    const pagina = await leerPagina(cursor);
    paginas.push(pagina);
    cursor = pagina.siguiente ?? null;
  }
  const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    ...primera,
    novedadesDelDia: paginas.flatMap((p) => p.novedadesDelDia),
    novedadesAnteriores: paginas.flatMap((p) => p.novedadesAnteriores),
    ampliaciones: paginas
      .flatMap((p) => p.ampliaciones)
      .sort(
        (a, b) =>
          comparar(a.en, b.en) ||
          comparar(a.numero, b.numero) ||
          ORDEN_DE_AMPLIACION.indexOf(a.tipo) - ORDEN_DE_AMPLIACION.indexOf(b.tipo),
      ),
    cortesDeVia: paginas.flatMap((p) => p.cortesDeVia),
    siguiente: null,
  };
}

/**
 * El reloj del parte del día D: el formulario SO-PE-001/01 se emite el día siguiente, así que corre durante D+1 y
 * vence al terminar ese día (SO-PE-001 V.1.5 y V.1.12; la misma regla que `diasSinParte` del dominio).
 */
export function relojDelParte(dia: string): { inicio: Date; vence: Date } {
  const siguiente = sumarDias(dia, 1);
  return { inicio: inicioDelDia(siguiente), vence: finDelDia(siguiente) };
}

export function resumenDelParte(
  parte: Pick<ParteDelDia, "novedadesDelDia" | "novedadesAnteriores" | "ampliaciones" | "cortesDeVia">,
) {
  return {
    delDia: parte.novedadesDelDia.length,
    anteriores: parte.novedadesAnteriores.length,
    cortes: parte.cortesDeVia.length,
    fatales: parte.novedadesDelDia.reduce((total, n) => total + n.victimas.fatales, 0),
  };
}

/** Dónde está el suceso en el parte: cerrado, normalizado, con la circulación interrumpida o abierto. */
export function estadoDeNovedad(n: Pick<NovedadDelParte, "interrumpe" | "normalizadoEn" | "cerradoEn">): {
  texto: string;
  tono: TonoInsignia;
} {
  if (n.cerradoEn) return { texto: "Cerrado", tono: "neutro" };
  if (n.normalizadoEn) return { texto: "Normalizado", tono: "exito" };
  if (n.interrumpe) return { texto: "Interrumpe", tono: "alerta" };
  return { texto: "Abierto", tono: "info" };
}

/** «1 fatal · 2 heridos graves»; «Sin víctimas» si no hay. */
export function victimasDe(v: Victimas): string {
  const partes = [
    v.fatales > 0 ? plural(v.fatales, "fatal", "fatales") : "",
    v.heridosGraves > 0 ? plural(v.heridosGraves, "herido grave", "heridos graves") : "",
    v.heridosLeves > 0 ? plural(v.heridosLeves, "herido leve", "heridos leves") : "",
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(" · ") : "Sin víctimas";
}

// --- Registro semestral (REQ-SUC-014) ---------------------------------------------------------------------------

export type SemestreElegible = { numero: number; desde: string; hasta: string; cerrado: boolean };
export type SemestresDelRegistro = { hoy: string; semestres: SemestreElegible[] };

export type FilaDelRegistro = {
  sucesoId: string;
  numero: string;
  fecha: string;
  lugar: { linea: string; ramal: string; km: number };
  tipologia: { registro: string; clase: string; categoria: string; subtipo: string | null; gravedad: string };
  causasPresuntas: string[] | null;
  consecuencias: {
    victimas: Victimas;
    conTerceros: boolean;
    interrumpe: boolean;
    interrupcionMinutos: number | null;
    danosViaM: number | null;
    marcas: { incendio: boolean; derrame: boolean; danoAmbiental: boolean };
  };
  medidasAdoptadas: {
    medidaId: string;
    origen: string;
    descripcion: string;
    cumplidaEn: string;
    verificadaEn: string | null;
  }[];
  informeConjunto: { documentoId: string; version: number; firmadoEn: string } | null;
};

export type RegistroDelSemestre = {
  semestre: { numero: number; desde: string; hasta: string };
  corte: string;
  filtro: { linea: string | null };
  filas: FilaDelRegistro[];
  huella: string;
  remision: { vence: string; avisoDesde: string };
};

export const RUTA_DE_SEMESTRES = `${RUTA_DE_SUCESOS}/registro-semestral/semestres`;

export const rutaDelRegistro = ({
  semestre,
  corte,
  linea,
}: {
  semestre: number;
  corte: string;
  linea: string | null;
}) => conConsulta(`${RUTA_DE_SUCESOS}/registro-semestral`, { semestre, corte, linea });

/** El último semestre cerrado, que es el que hay que remitir; si ninguno cerró, el que corre; sin semestres, null. */
export function semestrePorDefecto(semestres: readonly SemestreElegible[]): number | null {
  return (semestres.find((s) => s.cerrado) ?? semestres[0])?.numero ?? null;
}

/** El reloj de remisión del registro: corre desde el cierre del semestre (técnico 8.4.1; contrato 7.6.5.1). */
export const relojDeRemision = (semestre: { hasta: string }, remision: { vence: string }) => ({
  inicio: finDelDia(semestre.hasta),
  vence: new Date(remision.vence),
});

const metros = (m: number) => m.toLocaleString("es-AR", { maximumFractionDigits: 1 });

/** Las consecuencias de una fila del registro en palabras, una por renglón. */
export function consecuenciasDe({ consecuencias: c }: Pick<FilaDelRegistro, "consecuencias">): string[] {
  return [
    victimasDe(c.victimas),
    c.conTerceros ? "Con terceros" : "",
    c.interrumpe
      ? `Interrumpió la circulación${c.interrupcionMinutos !== null ? ` ${c.interrupcionMinutos} min` : ""}`
      : "",
    c.danosViaM ? `${metros(c.danosViaM)} m de vía dañada` : "",
    c.marcas.incendio ? "Incendio" : "",
    c.marcas.derrame ? "Derrame" : "",
    c.marcas.danoAmbiental ? "Daño ambiental" : "",
  ].filter(Boolean);
}

// --- Plan de respuesta (REQ-SUC-019 a REQ-SUC-022) --------------------------------------------------------------

const RUTA_DEL_PLAN = `${RUTA_DE_SUCESOS}/plan-de-respuesta`;
/** Lo que entra en una página de cada listado; lo demás se pide con «Ver más» (T1-155). */
export const LIMITE_DEL_PLAN = 50;

type RelojAnual = { base: string; vence: string; avisoDesde: string; estado: "en_curso" | "por_vencer" | "vencido" };

export type VersionDelPre = {
  id: string;
  linea: string;
  numero: number;
  titulo: string;
  documento: string;
  revisadaEl: string;
  motivo: string;
  responsable: string;
  vigenteDesde: string;
  comunicadaEl: string | null;
  constanciaCnrt: string | null;
  coordinaciones: { id: string; operador: string; coordinadaEl: string; constancia: string }[];
};

export type CambioSignificativo = {
  id: string;
  linea: string;
  tipo: string;
  descripcion: string;
  ocurridoEl: string;
  pendiente: boolean;
};

export type SituacionDelPlan = {
  /** De qué empresa es el plan que se muestra (la CNRT no tiene uno propio: la API elige la concesionaria). */
  empresaId: string;
  /** Empresas cuyo plan en la línea puede consultar el usuario. */
  empresas: string[];
  linea: string;
  fecha: string;
  vigente: { origen: "propio" | "anexo_1"; version: VersionDelPre | null; documentos: string[] | null };
  revision: RelojAnual & { ultimaVersion: number | null };
  revisionPendiente: boolean;
  cambiosPendientes: CambioSignificativo[];
  simulacro: RelojAnual & { ultimo: string | null };
};

export type Simulacro = {
  id: string;
  linea: string;
  ramal: string;
  km: number;
  fecha: string;
  escenario: string;
  participantes: { tipo: string; nombre: string }[];
  resultados: string;
  acciones: {
    descripcion: string;
    responsable: string;
    vence: string | null;
    estado: string;
    evidencia: { referencia: string; huella: string | null } | null;
  }[];
};

/** Una página de un listado del plan: sus filas y el cursor de la siguiente, o null si es la última. */
export type PaginaDeListado<F> = { filas: F[]; siguiente: string | null };

export type PaginaDeVersiones = { versiones: VersionDelPre[]; siguiente: string | null };

export type PaginaDeSimulacros = { simulacros: Simulacro[]; siguiente: string | null };

export type Capacitacion = {
  id: string;
  linea: string;
  fecha: string;
  contenido: string;
  instructor: string;
  asistentes: string[];
  constancia: string;
};

export type PaginaDeCapacitaciones = { capacitaciones: Capacitacion[]; siguiente: string | null };

export type SinCapacitacion = {
  anio: number;
  personal: { id: string; linea: string; legajo: string; nombre: string; categoria: string }[];
};

export const PARTICIPANTES: Record<string, string> = {
  operador: "Operador",
  organismo: "Organismo público",
  propio: "Personal propio",
};

export const CATEGORIAS_DE_PERSONAL: Record<string, string> = {
  operativo: "Operativo",
  jerarquico: "Jerárquico",
};

export const TIPOS_DE_CAMBIO: Record<string, string> = {
  infraestructura: "Infraestructura",
  operacion: "Operación",
};

export const etiquetaDe = (catalogo: Record<string, string>, clave: string) => catalogo[clave] ?? clave;

// Sin `empresa`, la situación es la que la API elige para el usuario (la suya; para la CNRT, la concesionaria). Las
// demás secciones piden siempre la empresa de esa situación, para que la cabecera y las tablas hablen del mismo plan.
export const rutaDeSituacion = (linea: string, empresa?: string | null) =>
  conConsulta(`${RUTA_DEL_PLAN}/situacion`, { linea, empresa });
// `despuesDe` es el `siguiente` de la página anterior; sin él, la primera.
export const rutaDeVersiones = (linea: string, empresa?: string, despuesDe?: string | null) =>
  conConsulta(`${RUTA_DEL_PLAN}/versiones`, { linea, empresa, limite: LIMITE_DEL_PLAN, despuesDe });
export const rutaDeSimulacros = (linea: string, empresa?: string, despuesDe?: string | null) =>
  conConsulta(`${RUTA_DEL_PLAN}/simulacros`, { linea, empresa, limite: LIMITE_DEL_PLAN, despuesDe });
export const rutaDeCapacitaciones = (linea: string, anio: number, empresa?: string, despuesDe?: string | null) =>
  conConsulta(`${RUTA_DEL_PLAN}/capacitaciones`, { linea, empresa, anio, limite: LIMITE_DEL_PLAN, despuesDe });
export const rutaDeFaltantes = (linea: string, anio: number, empresa?: string) =>
  conConsulta(`${RUTA_DEL_PLAN}/capacitaciones/faltantes`, { anio, linea, empresa });

/** Los relojes anuales del plan: corren desde la base (última revisión o simulacro, o la TdP) hasta el vencimiento. */
export const relojAnual = (reloj: Pick<RelojAnual, "base" | "vence">) => ({
  inicio: inicioDelDia(reloj.base),
  vence: new Date(reloj.vence),
});

export const accionesPendientes = (s: Pick<Simulacro, "acciones">) =>
  s.acciones.filter((a) => a.estado === "pendiente").length;

/**
 * Las filas de las páginas cargadas, sin repetir. Una puede venir dos veces si se corrigió su fecha entre una página y
 * otra: vale la última que se leyó.
 */
export const filasDe = <F extends { id: string }>(paginas: readonly PaginaDeListado<F>[]): F[] => [
  ...new Map(paginas.flatMap((p) => p.filas).map((f) => [f.id, f])).values(),
];

/** Cuántas filas de un listado se ven y si hay más. */
export const resumenDeListado = (n: number, hayMas: boolean, uno: string, varios: string) =>
  `${plural(n, uno, varios)} a la vista${hayMas ? ", lo más reciente primero; hay más." : "; no hay más."}`;

/** La API ya ordena por fecha: reacomoda la fila que se corrigió entre dos páginas (a igual fecha, como vinieron). */
export const masRecientesPrimero = <T extends { fecha: string }>(filas: readonly T[]): T[] =>
  [...filas].sort((a, b) => b.fecha.localeCompare(a.fecha));
