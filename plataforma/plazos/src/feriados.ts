// Feriados nacionales de la Ley 27.399.
//
// Los inamovibles y los móviles (Carnaval, Viernes Santo) se calculan. Los trasladables siguen la regla de la
// ley, pero el Poder Ejecutivo puede fijarlos en otra fecha y sumar hasta tres feriados puente con fines
// turísticos por año, así que cada año se contrasta con el decreto y se carga en una `CargaAnual`: lo cargado
// reemplaza al cálculo. La carga se pasa explícita (nada de estado global): el dominio queda puro.
import { plazoInvalido } from "./errores.ts";
import { diaSemana, type FechaCivil, sumarDias, validarFecha } from "./fechas.ts";

export type TipoFeriado = "inamovible" | "movil" | "trasladable" | "puente";

export type Feriado = { fecha: FechaCivil; nombre: string; tipo: TipoFeriado };

export type Trasladable = "guemes" | "san_martin" | "diversidad_cultural" | "soberania";

/** Día inhábil cargado a mano: puente turístico, asueto administrativo o día sin atención bancaria. */
export type DiaInhabil = { fecha: FechaCivil; nombre: string };

export type CargaAnual = {
  anio: number;
  /** Fecha que fijó el decreto para cada trasladable; si falta, se aplica la regla de la ley. */
  trasladables?: Partial<Record<Trasladable, FechaCivil>>;
  /** Feriados puente con fines turísticos: inhábiles para todos los calendarios. */
  puentes?: DiaInhabil[];
  /** Asuetos y días no laborables declarados para la Administración Pública Nacional. */
  inhabilesAdministrativos?: DiaInhabil[];
  /** Días sin atención bancaria que comunica el BCRA, además de los que ya calcula el calendario bancario. */
  inhabilesBancarios?: DiaInhabil[];
};

const pad = (n: number) => String(n).padStart(2, "0");

export function validarAnio(anio: number): number {
  if (!Number.isInteger(anio) || anio < 1900 || anio > 2200) throw plazoInvalido("anio", `${anio} no es un año válido`);
  return anio;
}

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher). */
export function pascua(anio: number): FechaCivil {
  validarAnio(anio);
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${anio}-${pad(mes)}-${pad(dia)}`;
}

/** Ley 27.399: los trasladables que caen martes o miércoles pasan al lunes anterior; jueves o viernes, al siguiente. */
function trasladar(fecha: FechaCivil): FechaCivil {
  switch (diaSemana(fecha)) {
    case 2:
      return sumarDias(fecha, -1);
    case 3:
      return sumarDias(fecha, -2);
    case 4:
      return sumarDias(fecha, 4);
    case 5:
      return sumarDias(fecha, 3);
    default:
      return fecha;
  }
}

/** Güemes (17 de junio): solo miércoles al lunes anterior; jueves y viernes al lunes siguiente. */
function trasladarGuemes(fecha: FechaCivil): FechaCivil {
  return diaSemana(fecha) === 2 ? fecha : trasladar(fecha);
}

/** Todas las fechas de la carga son válidas y del año que dice; si no, falla con el campo. */
export function validarCarga(anio: number, carga: CargaAnual): void {
  if (carga.anio !== anio) throw plazoInvalido("anio", `La carga es de ${carga.anio}, no de ${anio}`);
  const delAnio = (fecha: FechaCivil, campo: string) => {
    validarFecha(fecha, campo);
    if (!fecha.startsWith(`${anio}-`)) throw plazoInvalido(campo, `${fecha} no es del año ${anio}`);
  };
  for (const [clave, fecha] of Object.entries(carga.trasladables ?? {})) delAnio(fecha, `trasladables.${clave}`);
  for (const lista of ["puentes", "inhabilesAdministrativos", "inhabilesBancarios"] as const) {
    for (const dia of carga[lista] ?? []) delAnio(dia.fecha, lista);
  }
}

/** Feriados nacionales del año, ordenados por fecha. Con carga, sus trasladables y puentes mandan. */
export function feriadosNacionales(anio: number, carga?: CargaAnual): Feriado[] {
  validarAnio(anio);
  if (carga) validarCarga(anio, carga);
  const f = (mes: number, dia: number) => `${anio}-${pad(mes)}-${pad(dia)}`;
  const p = pascua(anio);
  const fijado = carga?.trasladables ?? {};
  const lista: Feriado[] = [
    { fecha: f(1, 1), nombre: "Año Nuevo", tipo: "inamovible" },
    { fecha: sumarDias(p, -48), nombre: "Carnaval", tipo: "movil" },
    { fecha: sumarDias(p, -47), nombre: "Carnaval", tipo: "movil" },
    { fecha: f(3, 24), nombre: "Día Nacional de la Memoria por la Verdad y la Justicia", tipo: "inamovible" },
    { fecha: f(4, 2), nombre: "Día del Veterano y de los Caídos en la Guerra de Malvinas", tipo: "inamovible" },
    { fecha: sumarDias(p, -2), nombre: "Viernes Santo", tipo: "movil" },
    { fecha: f(5, 1), nombre: "Día del Trabajador", tipo: "inamovible" },
    { fecha: f(5, 25), nombre: "Día de la Revolución de Mayo", tipo: "inamovible" },
    {
      fecha: fijado.guemes ?? trasladarGuemes(f(6, 17)),
      nombre: "Paso a la Inmortalidad del Gral. Martín Miguel de Güemes",
      tipo: "trasladable",
    },
    { fecha: f(6, 20), nombre: "Paso a la Inmortalidad del Gral. Manuel Belgrano", tipo: "inamovible" },
    { fecha: f(7, 9), nombre: "Día de la Independencia", tipo: "inamovible" },
    {
      fecha: fijado.san_martin ?? trasladar(f(8, 17)),
      nombre: "Paso a la Inmortalidad del Gral. José de San Martín",
      tipo: "trasladable",
    },
    {
      fecha: fijado.diversidad_cultural ?? trasladar(f(10, 12)),
      nombre: "Día del Respeto a la Diversidad Cultural",
      tipo: "trasladable",
    },
    { fecha: fijado.soberania ?? trasladar(f(11, 20)), nombre: "Día de la Soberanía Nacional", tipo: "trasladable" },
    { fecha: f(12, 8), nombre: "Inmaculada Concepción de María", tipo: "inamovible" },
    { fecha: f(12, 25), nombre: "Navidad", tipo: "inamovible" },
    ...(carga?.puentes ?? []).map((d) => ({ ...d, tipo: "puente" as const })),
  ];
  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
}
