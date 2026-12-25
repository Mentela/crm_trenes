// Contenido del parte diario de novedades y del registro semestral de accidentes e incidencias, sin la plantilla ni el
// envío (T1-36; REQ-SUC-014 y REQ-SUC-018; la plantilla versionada y el envío con constancia son de T1-72). Son reglas
// puras: los mismos sucesos y el mismo día (o el mismo corte) dan el mismo contenido, en cualquier orden que lleguen,
// porque solo cuenta lo que pasó hasta el corte.
import {
  crearReloj,
  evaluarReloj,
  type FechaCivil,
  fechaCivilAR,
  finDelDiaAR,
  inicioDelDiaAR,
  sumarDias,
  validarFecha,
} from "@crm/plazos";
import type { Categoria, Clase, Gravedad, Marcas, Victimas } from "./catalogos.ts";
import type { Registro } from "./clasificacion.ts";
import { sumarMeses } from "./planDeRespuesta.ts";

/** Lo que se remite a la CNRT y se alerta si falta. */
export type DocumentoRemitido = "parte_diario" | "registro_semestral";
/** Un parte vencido sin enviar; un registro por vencer o vencido. */
export type EstadoDeRemision = "sin_enviar" | "por_vencer" | "vencido";

const MINUTO_MS = 60_000;
const enIso = (fecha: Date | null) => (fecha ? fecha.toISOString() : null);
const hasta = (fecha: Date | null, corte: Date) => (fecha && fecha.getTime() <= corte.getTime() ? fecha : null);

// ---------------------------------------------------------------------------------------------------------------
// Semestres de la concesión y reloj de remisión del registro (REQ-SUC-014)

/** Contrato 7.6.5.1: el registro se remite a la CNRT con periodicidad semestral. */
export const MESES_DEL_SEMESTRE = 6;

/**
 * El contrato no fija el día de remisión (REQ-SUC-014, «Interpretación: validar con el asesor»): por omisión, 30 días
 * corridos desde el cierre del semestre, y el aviso 10 días antes. Los dos se configuran en la app.
 */
export const DIAS_PARA_REMITIR_POR_DEFECTO = 30;
export const AVISO_DE_REMISION_POR_DEFECTO_DIAS = 10;

export type Semestre = {
  /** 1, 2, 3… desde la toma de posesión. */
  numero: number;
  /** Primer y último día del semestre (`AAAA-MM-DD`, hora argentina). */
  desde: FechaCivil;
  hasta: FechaCivil;
  /** Primer y último instante del semestre. */
  inicio: Date;
  fin: Date;
};

/**
 * El semestre `numero` de la concesión, contado desde la toma de posesión (REQ-SUC-014: «semestres contados desde la
 * TdP»). Cada uno empieza el mismo día del mes que la TdP (o el último del mes, si no existe) y termina el día antes del
 * siguiente: no quedan días afuera ni repetidos.
 */
export function semestreDeLaConcesion(tomaDePosesion: Date, numero: number): Semestre {
  if (!Number.isInteger(numero) || numero < 1) throw new Error(`Número de semestre inválido: ${numero}`);
  const base = fechaCivilAR(tomaDePosesion);
  const desde = sumarMeses(base, MESES_DEL_SEMESTRE * (numero - 1));
  const ultimo = sumarDias(sumarMeses(base, MESES_DEL_SEMESTRE * numero), -1);
  return { numero, desde, hasta: ultimo, inicio: inicioDelDiaAR(desde), fin: finDelDiaAR(ultimo) };
}

/** El número del semestre que contiene la fecha, o null si es anterior a la toma de posesión. */
export function semestreDe(tomaDePosesion: Date, fecha: FechaCivil): number | null {
  validarFecha(fecha);
  const base = fechaCivilAR(tomaDePosesion);
  if (fecha < base) return null;
  const meses =
    (Number(fecha.slice(0, 4)) - Number(base.slice(0, 4))) * 12 + Number(fecha.slice(5, 7)) - Number(base.slice(5, 7));
  // La cuenta por meses deja el semestre a uno de distancia como mucho: se ajusta mirando sus límites.
  let numero = Math.max(1, Math.floor(meses / MESES_DEL_SEMESTRE) + 1);
  while (numero > 1 && semestreDeLaConcesion(tomaDePosesion, numero).desde > fecha) numero--;
  while (semestreDeLaConcesion(tomaDePosesion, numero).hasta < fecha) numero++;
  return numero;
}

/** Un semestre como se ofrece para elegir: su número, sus días y si ya terminó. */
export type SemestreElegible = { numero: number; desde: FechaCivil; hasta: FechaCivil; cerrado: boolean };

/**
 * Los semestres de la concesión desde la TdP hasta el que contiene `hoy`, el más reciente primero (REQ-SUC-014;
 * contrato 7.6.5.1: el registro se remite por semestre). El que está en curso va sin cerrar; antes de la TdP no hay.
 */
export function semestresHasta(tomaDePosesion: Date, hoy: FechaCivil): SemestreElegible[] {
  const actual = semestreDe(tomaDePosesion, hoy);
  if (actual === null) return [];
  return Array.from({ length: actual }, (_, i) => {
    const { numero, desde, hasta } = semestreDeLaConcesion(tomaDePosesion, actual - i);
    return { numero, desde, hasta, cerrado: hasta < hoy };
  });
}

export type OpcionesDeRemision = { diasParaRemitir: number; avisoDiasAntes: number };

export type RelojDeRemision = {
  /** Último instante para remitir el registro del semestre. */
  vence: Date;
  avisoDesde: Date;
  estado: "en_curso" | "por_vencer" | "vencido" | "cumplido" | "cumplido_tarde";
};

/**
 * Reloj de remisión del registro de un semestre (técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5: 100 UP por día de
 * demora): corre desde el cierre del semestre, vence a los `diasParaRemitir` días corridos y avisa `avisoDiasAntes`
 * días antes. El envío (T1-72) lo cumple.
 */
export function relojDeRemision(
  semestre: Semestre,
  opciones: OpcionesDeRemision,
  enviadoEn: Date | null,
  ahora: Date,
): RelojDeRemision {
  const { diasParaRemitir, avisoDiasAntes } = opciones;
  if (!(Number.isInteger(diasParaRemitir) && diasParaRemitir >= 1)) {
    throw new Error(`Días para remitir el registro inválidos: ${diasParaRemitir}`);
  }
  if (!(Number.isFinite(avisoDiasAntes) && avisoDiasAntes >= 0)) {
    throw new Error(`Anticipación del aviso de remisión inválida: ${avisoDiasAntes} días`);
  }
  const reloj = crearReloj({
    inicio: semestre.fin,
    plazo: { unidad: "dias_corridos", cantidad: diasParaRemitir },
    umbral: { horasAntes: avisoDiasAntes * 24 },
    cumplidoEn: enviadoEn,
  });
  const { estado, aTiempo } = evaluarReloj(reloj, ahora);
  return {
    vence: reloj.vencimiento,
    avisoDesde: reloj.avisoDesde,
    estado: estado === "cumplido" && aTiempo === false ? "cumplido_tarde" : estado,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Día sin parte enviado (REQ-SUC-018)

/**
 * Si el parte de un día se remite a la CNRT: desde el día de la toma de posesión inclusive (SO-PE-001 V.1.12; contrato
 * 7.6.5.1). Es la regla de la emisión, de la alerta y de lo que dice la pantalla.
 */
export const seRemiteElParte = (tomaDePosesion: Date, dia: FechaCivil): boolean => dia >= fechaCivilAR(tomaDePosesion);

/**
 * Los días cuyo parte venció sin envío, dentro de la ventana que mira la tarea. SO-PE-001 V.1.5 y V.1.12: el parte se
 * remite a diario a la CNRT; el formulario /01 se emite al día siguiente del que informa, así que el parte del día D
 * vence al terminar D+1 («Interpretación: validar con el asesor»). Antes de la TdP no hay parte. La ventana acota lo
 * que se mira cada vez (una corrida perdida se recupera en la siguiente) y la alerta queda una sola vez por día.
 */
export function diasSinParte(entrada: {
  tomaDePosesion: Date;
  /** Hoy en Argentina. */
  hoy: FechaCivil;
  /** Días con algún parte enviado. */
  enviados: ReadonlySet<string>;
  ventanaDias: number;
}): { dia: FechaCivil; vence: Date }[] {
  const dias: { dia: FechaCivil; vence: Date }[] = [];
  for (let atras = entrada.ventanaDias + 1; atras >= 2; atras--) {
    const dia = sumarDias(entrada.hoy, -atras);
    if (!seRemiteElParte(entrada.tomaDePosesion, dia) || entrada.enviados.has(dia)) continue;
    dias.push({ dia, vence: finDelDiaAR(sumarDias(dia, 1)) });
  }
  return dias;
}

// ---------------------------------------------------------------------------------------------------------------
// Parte diario de novedades (REQ-SUC-018)

/** Un suceso como lo lee el parte: su foto y las horas de sus hitos. */
export type SucesoDelParte = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: Date;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  interrumpe: boolean;
  victimas: Victimas;
  inicioTrabajos: Date | null;
  normalizadoEn: Date | null;
  cerradoEn: Date | null;
};

/**
 * Lo que amplía un suceso en el parte (formulario /01: «ampliaciones de novedades del día y anteriores»; SO-PE-001
 * V.1.5: «medidas preventivas»): cada hito registrado con su hora.
 */
export type TipoDeAmpliacion =
  | "inicio_de_trabajos"
  | "normalizacion"
  | "expediente_presentado"
  | "informe_firmado"
  | "medida_cumplida"
  | "medida_verificada"
  | "cierre";

/** Los hitos que no están en la fila del suceso (los del expediente, la investigación y las medidas). */
export type HitoDelSuceso = { sucesoId: string; tipo: TipoDeAmpliacion; en: Date };

export type NovedadDelParte = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: string;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  interrumpe: boolean;
  victimas: Victimas;
  /** Solo si pasó hasta el corte del parte. */
  normalizadoEn: string | null;
  cerradoEn: string | null;
};

export type AmpliacionDelParte = { sucesoId: string; numero: string; tipo: TipoDeAmpliacion; en: string };

export type CorteDeViaDelParte = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  /** La interrupción empieza con el suceso (como la normalización, T1-28). */
  desde: string;
  /** Minutos enteros de interrupción hasta el corte del parte. */
  minutos: number;
};

export type ParteDiario = {
  dia: FechaCivil;
  /** Hasta dónde mira: el fin del día o, si el día es hoy, ahora. */
  corte: string;
  /** El día ya terminó: el parte no cambia más. */
  completo: boolean;
  novedadesDelDia: NovedadDelParte[];
  novedadesAnteriores: NovedadDelParte[];
  ampliaciones: AmpliacionDelParte[];
  cortesDeVia: CorteDeViaDelParte[];
};

const porHora = (a: SucesoDelParte, b: SucesoDelParte) =>
  a.horaSuceso.getTime() - b.horaSuceso.getTime() || (a.numero < b.numero ? -1 : a.numero > b.numero ? 1 : 0);

const ORDEN_DE_AMPLIACION: readonly TipoDeAmpliacion[] = [
  "inicio_de_trabajos",
  "normalizacion",
  "expediente_presentado",
  "informe_firmado",
  "medida_cumplida",
  "medida_verificada",
  "cierre",
];

/**
 * El contenido del parte del día D (SO-001 IV.3.2.1; SO-PE-001 V.1.5, V.1.12 y V.3.9; formulario /01): los sucesos
 * ocurridos en D, los anteriores todavía abiertos al empezar D (sin cerrar; uno cerrado en D sale con su cierre como
 * ampliación), lo que amplió a unos y otros durante D y los cortes de vía vigentes al terminar D (sucesos que
 * interrumpen, sin normalizar). Solo cuenta lo que pasó hasta el corte: el fin de D, o ahora si D es hoy.
 */
export function parteDiario(entrada: {
  dia: FechaCivil;
  ahora: Date;
  sucesos: readonly SucesoDelParte[];
  hitos: readonly HitoDelSuceso[];
}): ParteDiario {
  const inicio = inicioDelDiaAR(entrada.dia);
  const finDelDia = finDelDiaAR(entrada.dia);
  const corte = entrada.ahora.getTime() < finDelDia.getTime() ? entrada.ahora : finDelDia;
  const visibles = entrada.sucesos.filter((s) => s.horaSuceso.getTime() <= corte.getTime()).sort(porHora);
  const abiertoAlEmpezar = (s: SucesoDelParte) => !s.cerradoEn || s.cerradoEn.getTime() >= inicio.getTime();
  const delDia = visibles.filter((s) => s.horaSuceso.getTime() >= inicio.getTime());
  const anteriores = visibles.filter((s) => s.horaSuceso.getTime() < inicio.getTime() && abiertoAlEmpezar(s));
  const enElParte = new Map([...delDia, ...anteriores].map((s) => [s.id, s]));

  const novedad = (s: SucesoDelParte): NovedadDelParte => ({
    sucesoId: s.id,
    numero: s.numero,
    linea: s.linea,
    ramal: s.ramal,
    km: s.km,
    horaSuceso: s.horaSuceso.toISOString(),
    clase: s.clase,
    categoria: s.categoria,
    subtipo: s.subtipo,
    gravedad: s.gravedad,
    interrumpe: s.interrumpe,
    victimas: { ...s.victimas },
    normalizadoEn: enIso(hasta(s.normalizadoEn, corte)),
    cerradoEn: enIso(hasta(s.cerradoEn, corte)),
  });

  const hitos: HitoDelSuceso[] = [...entrada.hitos];
  for (const s of enElParte.values()) {
    if (s.inicioTrabajos) hitos.push({ sucesoId: s.id, tipo: "inicio_de_trabajos", en: s.inicioTrabajos });
    if (s.normalizadoEn) hitos.push({ sucesoId: s.id, tipo: "normalizacion", en: s.normalizadoEn });
    if (s.cerradoEn) hitos.push({ sucesoId: s.id, tipo: "cierre", en: s.cerradoEn });
  }
  const ampliaciones = hitos
    .filter((h) => enElParte.has(h.sucesoId) && h.en.getTime() >= inicio.getTime() && h.en.getTime() <= corte.getTime())
    .map((h) => ({ ...h, numero: (enElParte.get(h.sucesoId) as SucesoDelParte).numero }))
    .sort(
      (a, b) =>
        a.en.getTime() - b.en.getTime() ||
        (a.numero < b.numero ? -1 : a.numero > b.numero ? 1 : 0) ||
        ORDEN_DE_AMPLIACION.indexOf(a.tipo) - ORDEN_DE_AMPLIACION.indexOf(b.tipo),
    )
    .map((h) => ({ sucesoId: h.sucesoId, numero: h.numero, tipo: h.tipo, en: h.en.toISOString() }));

  const cortesDeVia = visibles
    .filter((s) => s.interrumpe && !hasta(s.normalizadoEn, corte) && !hasta(s.cerradoEn, corte))
    .map((s) => ({
      sucesoId: s.id,
      numero: s.numero,
      linea: s.linea,
      ramal: s.ramal,
      km: s.km,
      desde: s.horaSuceso.toISOString(),
      minutos: Math.floor((corte.getTime() - s.horaSuceso.getTime()) / MINUTO_MS),
    }));

  return {
    dia: entrada.dia,
    corte: corte.toISOString(),
    completo: corte.getTime() === finDelDia.getTime(),
    novedadesDelDia: delDia.map(novedad),
    novedadesAnteriores: anteriores.map(novedad),
    ampliaciones,
    cortesDeVia,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Registro semestral de accidentes e incidencias (REQ-SUC-014)

export type FirmaDelInformeConjunto = { documentoId: string; version: number; firmante: string; firmadoEn: Date };
export type InformeConjuntoDelRegistro = { documentoId: string; version: number; firmadoEn: string };

/**
 * El informe conjunto del suceso al corte (técnico 8.3.6 y 8.4.1): la última versión del informe conjunto final que
 * firmaron el concesionario y el operador hasta el corte, o null si no hay.
 */
export function informeConjuntoAlCorte(
  firmas: readonly FirmaDelInformeConjunto[],
  corte: Date,
): InformeConjuntoDelRegistro | null {
  const porVersion = new Map<string, { documentoId: string; version: number; firmantes: Map<string, Date> }>();
  for (const f of firmas) {
    if (f.firmadoEn.getTime() > corte.getTime()) continue;
    const clave = `${f.documentoId}\u0000${f.version}`;
    const v = porVersion.get(clave) ?? { documentoId: f.documentoId, version: f.version, firmantes: new Map() };
    v.firmantes.set(f.firmante, f.firmadoEn);
    porVersion.set(clave, v);
  }
  const firmadas = [...porVersion.values()]
    .filter((v) => v.firmantes.has("concesionario") && v.firmantes.has("operador"))
    .map((v) => ({
      documentoId: v.documentoId,
      version: v.version,
      firmadoEn: new Date(Math.max(...[...v.firmantes.values()].map((d) => d.getTime()))),
    }))
    .sort((a, b) => b.firmadoEn.getTime() - a.firmadoEn.getTime() || b.version - a.version);
  const ultima = firmadas[0];
  return ultima ? { ...ultima, firmadoEn: ultima.firmadoEn.toISOString() } : null;
}

export type MedidaDelRegistro = {
  id: string;
  origen: string;
  descripcion: string;
  cumplidaEn: Date | null;
  verificadaEn: Date | null;
};

/** Lo que el caso de uso junta de un suceso para su fila del registro. */
export type DatosDelRegistro = {
  suceso: SucesoDelParte & {
    registro: Registro;
    conTerceros: boolean;
    danosViaM: number | null;
    marcas: Marcas;
  };
  normalizacion: { normalizadoEn: Date; duracionMinutos: number | null } | null;
  informe: { causas: string[]; firmadoEn: Date | null } | null;
  medidas: readonly MedidaDelRegistro[];
  firmasConjuntas: readonly FirmaDelInformeConjunto[];
};

export type FilaDelRegistro = {
  sucesoId: string;
  numero: string;
  fecha: string;
  lugar: { linea: string; ramal: string; km: number };
  tipologia: { registro: Registro; clase: Clase; categoria: Categoria; subtipo: string | null; gravedad: Gravedad };
  /** Las del informe de investigación firmado hasta el corte; null mientras no lo esté. */
  causasPresuntas: string[] | null;
  consecuencias: {
    victimas: Victimas;
    conTerceros: boolean;
    interrumpe: boolean;
    /** Minutos de interrupción de la normalización, si se normalizó hasta el corte. */
    interrupcionMinutos: number | null;
    danosViaM: number | null;
    marcas: Marcas;
  };
  /** Las medidas cumplidas hasta el corte, con su verificación si también fue hasta el corte. */
  medidasAdoptadas: {
    medidaId: string;
    origen: string;
    descripcion: string;
    cumplidaEn: string;
    verificadaEn: string | null;
  }[];
  informeConjunto: InformeConjuntoDelRegistro | null;
};

/**
 * La fila de un suceso en el registro (técnico 8.4.1; contrato 7.6.5.1): fecha, lugar, tipología, causas presuntas,
 * consecuencias, medidas adoptadas y el informe conjunto, con lo que había pasado hasta el corte.
 */
export function filaDelRegistro(datos: DatosDelRegistro, corte: Date): FilaDelRegistro {
  const { suceso: s, normalizacion, informe } = datos;
  const firmado = informe && hasta(informe.firmadoEn, corte) ? informe : null;
  const normalizado = normalizacion && hasta(normalizacion.normalizadoEn, corte) ? normalizacion : null;
  return {
    sucesoId: s.id,
    numero: s.numero,
    fecha: s.horaSuceso.toISOString(),
    lugar: { linea: s.linea, ramal: s.ramal, km: s.km },
    tipologia: {
      registro: s.registro,
      clase: s.clase,
      categoria: s.categoria,
      subtipo: s.subtipo,
      gravedad: s.gravedad,
    },
    causasPresuntas: firmado ? [...firmado.causas] : null,
    consecuencias: {
      victimas: { ...s.victimas },
      conTerceros: s.conTerceros,
      interrumpe: s.interrumpe,
      interrupcionMinutos: normalizado ? normalizado.duracionMinutos : null,
      danosViaM: s.danosViaM,
      marcas: { ...s.marcas },
    },
    medidasAdoptadas: datos.medidas
      .flatMap((m) => {
        const cumplida = hasta(m.cumplidaEn, corte);
        return cumplida ? [{ m, cumplida }] : [];
      })
      .sort((a, b) => a.cumplida.getTime() - b.cumplida.getTime() || (a.m.id < b.m.id ? -1 : 1))
      .map(({ m, cumplida }) => ({
        medidaId: m.id,
        origen: m.origen,
        descripcion: m.descripcion,
        cumplidaEn: cumplida.toISOString(),
        verificadaEn: enIso(hasta(m.verificadaEn, corte)),
      })),
    informeConjunto: informeConjuntoAlCorte(datos.firmasConjuntas, corte),
  };
}
