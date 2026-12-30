// Lo que comparten las cargas de los módulos de la etapa 1 (T1-376): la fecha de referencia, la red que haya cargada y
// cómo se listan los registros. La red se lee por sus rutas y nunca se escribe acá: si a una línea le falta, lo que la
// necesita queda pendiente y se informa.
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { claveDelTexto } from "./ficticios.ts";
import { USUARIOS } from "./montaje.ts";
import { crearPdf } from "./pdf.ts";
import type { Cliente, SucesoDeLaCarga } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

export const LINEAS: readonly Linea[] = ["belgrano", "san-martin", "urquiza"];

export type Tramo = { linea: string; ramal: string; kmDesde: number; kmHasta: number };
export type Punto = { lat: number; lon: number };

export type Contexto = {
  /** Desde cuándo se cuentan hacia atrás las fechas. */
  referencia: Date;
  /** La hora a la que se carga: la real, salvo en los tests. No es la referencia, que puede ser de hace días. */
  reloj: Reloj;
  tomaDePosesion: Date;
  /** La toma de posesión, si ya fue; si no, la referencia. Lo de la transición se cuenta hacia atrás desde acá. */
  ancla: Date;
  /** Los tramos concesionados que rigen hoy, por línea. Sin la red cargada, ninguno. */
  tramos: Record<Linea, readonly Tramo[]>;
  /** Los sucesos de la carga, por la clave de su caso. */
  sucesos: ReadonlyMap<string, SucesoDeLaCarga>;
};

/** Lo que quedó en la base de un módulo y lo que no se pudo cargar, con el motivo. */
export type CargaDeModulo = { cuenta: Record<string, number>; pendientes: string[] };

const DIA = 86_400_000;
const FECHA_CIVIL = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** `AAAA-MM-DD`, en hora argentina. */
export const fechaCivil = (instante: Date) => FECHA_CIVIL.format(instante);
/** El instante de hace tantos días. */
export const haceDias = (desde: Date, dias: number) => new Date(desde.getTime() - dias * DIA);
/** La fecha civil de hace tantos días. */
export const diaDeHace = (desde: Date, dias: number) => fechaCivil(haceDias(desde, dias));

export const pdf = (contenido: string) => ({
  tipo: "application/pdf",
  contenido: crearPdf(`${contenido}.`).toString("base64"),
});

/**
 * Todas las páginas de un listado, como el concesionario, que ve todas las empresas y todas las líneas. La página
 * siguiente se pide con `cursor` en la red y con `despuesDe` en los demás módulos: el parámetro equivocado se ignora y
 * la ruta contesta siempre la primera.
 */
export async function listar<T>(cliente: Cliente, ruta: string, lista: string): Promise<T[]> {
  const parametro = ruta.startsWith("/red/") ? "cursor" : "despuesDe";
  const todos: T[] = [];
  let siguiente: string | null = null;
  do {
    const cursor: string = siguiente ? `&${parametro}=${encodeURIComponent(siguiente)}` : "";
    const pagina: Record<string, unknown> = await cliente.leer(
      "concesionario",
      `${ruta}${ruta.includes("?") ? "&" : "?"}limite=200${cursor}`,
    );
    todos.push(...(pagina[lista] as T[]));
    siguiente = pagina.siguiente as string | null;
  } while (siguiente);
  return todos;
}

/** El registro con esa clave en alguno de sus textos: alcanza con que nadie haya editado todos. */
export const conLaClave = <T>(registros: readonly T[], clave: string, textos: (registro: T) => (string | null)[]) =>
  registros.find((r) => textos(r).some((t) => claveDelTexto(t) === clave));

/** Si lo hizo el usuario con el que carga este paquete. Lo de otro no se confirma, no se presenta ni se comunica. */
export const deEstaCarga = (autor: string | null | undefined) => autor === `usuario:${USUARIOS.concesionario.id}`;

export const contar = <T>(cosas: readonly T[], clave: (cosa: T) => string | null): Record<string, number> => {
  const cuenta: Record<string, number> = {};
  for (const cosa of cosas) {
    const c = clave(cosa);
    if (c !== null) cuenta[c] = (cuenta[c] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(cuenta).sort(([a], [b]) => a.localeCompare(b)));
};

/** La red admite progresivas descendentes: acá siempre van de menor a mayor. */
const ascendente = <T extends Tramo>(tramo: T): T => ({
  ...tramo,
  kmDesde: Math.min(tramo.kmDesde, tramo.kmHasta),
  kmHasta: Math.max(tramo.kmDesde, tramo.kmHasta),
});

/** Los tramos de la línea que en esa fecha tienen su eje calibrado, con un punto de su recorrido. */
export async function tramosConEje(
  cliente: Cliente,
  linea: Linea,
  fecha: string,
): Promise<(Tramo & { punto: Punto })[]> {
  const { features } = await cliente.leer<{
    features: { geometry: { coordinates: [lon: number, lat: number][] }; properties: Tramo }[];
  }>("concesionario", `/red/capa?fecha=${fecha}&linea=${linea}`);
  return features.flatMap(({ geometry, properties }) => {
    const [primero] = geometry.coordinates;
    return primero ? [{ ...ascendente(properties), punto: { lon: primero[0], lat: primero[1] } }] : [];
  });
}

export async function leerContexto(
  cliente: Cliente,
  {
    referencia,
    tomaDePosesion,
    sucesos = new Map(),
    reloj = relojDelSistema,
  }: Pick<Contexto, "referencia" | "tomaDePosesion"> & Partial<Pick<Contexto, "sucesos" | "reloj">>,
): Promise<Contexto> {
  const contexto: Contexto = {
    referencia,
    reloj,
    tomaDePosesion,
    ancla: tomaDePosesion < referencia ? tomaDePosesion : referencia,
    tramos: { belgrano: [], "san-martin": [], urquiza: [] },
    sucesos,
  };
  const hoy = fechaCivil(reloj.ahora());
  for (const linea of LINEAS) {
    const tramos = await listar<Tramo>(cliente, `/red/tramos?fecha=${hoy}&linea=${linea}`, "tramos");
    contexto.tramos[linea] = tramos.map(ascendente);
  }
  return contexto;
}
