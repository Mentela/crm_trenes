// Tres calendarios, porque el pliego usa tres (PBCG 4.5 y contrato de fideicomiso):
// - corrido: "Días" del contrato (cláusula 1.2.1.15), todos cuentan;
// - administrativo: "Días Hábiles" del contrato, hábiles administrativos (Ley 19.549, art. 1 bis inc. f);
// - bancario: "Días Hábiles" del fideicomiso (art. 1.1), hábiles bancarios en CABA.
import { plazoInvalido } from "./errores.ts";
import { diaSemana, type FechaCivil, sumarDias, validarFecha } from "./fechas.ts";
import { type CargaAnual, type DiaInhabil, feriadosNacionales, pascua, validarAnio, validarCarga } from "./feriados.ts";

export type TipoCalendario = "corrido" | "administrativo" | "bancario";

export interface Calendario {
  readonly tipo: TipoCalendario;
  esHabil(fecha: FechaCivil): boolean;
  /** Por qué el día no cuenta (sábado, domingo o el nombre del feriado); null si es hábil. */
  motivoInhabil(fecha: FechaCivil): string | null;
}

const FIN_DE_SEMANA: Record<number, string> = { 0: "Domingo", 6: "Sábado" };

/** Todos los días cuentan. */
export function calendarioCorrido(): Calendario {
  const motivoInhabil = (fecha: FechaCivil) => {
    validarFecha(fecha);
    return null;
  };
  return { tipo: "corrido", motivoInhabil, esHabil: (fecha) => motivoInhabil(fecha) === null };
}

function indexarCargas(cargas: CargaAnual[]): Map<number, CargaAnual> {
  const porAnio = new Map<number, CargaAnual>();
  for (const carga of cargas) {
    // Se valida al crear el calendario, no al primer cómputo que cae en ese año.
    validarCarga(validarAnio(carga.anio), carga);
    if (porAnio.has(carga.anio)) throw plazoInvalido("anio", `Hay dos cargas para ${carga.anio}`);
    porAnio.set(carga.anio, carga);
  }
  return porAnio;
}

/** Calendario de días hábiles: excluye fines de semana y los inhábiles que da `inhabilesDelAnio`, con caché por año. */
function calendarioHabil(
  tipo: TipoCalendario,
  inhabilesDelAnio: (anio: number, carga: CargaAnual | undefined) => DiaInhabil[],
  cargas: CargaAnual[],
): Calendario {
  const porAnio = indexarCargas(cargas);
  const cache = new Map<number, Map<FechaCivil, string>>();
  const inhabiles = (anio: number) => {
    let mapa = cache.get(anio);
    if (!mapa) {
      mapa = new Map();
      for (const dia of inhabilesDelAnio(anio, porAnio.get(anio)))
        if (!mapa.has(dia.fecha)) mapa.set(dia.fecha, dia.nombre);
      cache.set(anio, mapa);
    }
    return mapa;
  };
  const motivoInhabil = (fecha: FechaCivil) => {
    const finde = FIN_DE_SEMANA[diaSemana(fecha)];
    if (finde) return finde;
    return inhabiles(Number(fecha.slice(0, 4))).get(fecha) ?? null;
  };
  return { tipo, motivoInhabil, esHabil: (fecha) => motivoInhabil(fecha) === null };
}

/** Hábiles administrativos: lunes a viernes salvo feriados nacionales y asuetos cargados. */
export function calendarioAdministrativo(cargas: CargaAnual[] = []): Calendario {
  return calendarioHabil(
    "administrativo",
    (anio, carga) => [...feriadosNacionales(anio, carga), ...(carga?.inhabilesAdministrativos ?? [])],
    cargas,
  );
}

/**
 * Hábiles bancarios: además de los feriados nacionales, los bancos no atienden el Jueves Santo (día no
 * laborable de la Ley 27.399 al que adhieren las entidades financieras) ni el 6 de noviembre, Día del Bancario
 * (convenio colectivo bancario). Los demás días sin atención que comunique el BCRA se cargan por año.
 */
export function calendarioBancario(cargas: CargaAnual[] = []): Calendario {
  return calendarioHabil(
    "bancario",
    (anio, carga) => [
      ...feriadosNacionales(anio, carga),
      { fecha: sumarDias(pascua(anio), -3), nombre: "Jueves Santo" },
      { fecha: `${anio}-11-06`, nombre: "Día del Bancario" },
      ...(carga?.inhabilesBancarios ?? []),
    ],
    cargas,
  );
}
