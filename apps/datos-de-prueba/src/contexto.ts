// Lo que comparten las cargas de los módulos de la etapa 1 (T1-376): la fecha de referencia, la red que haya cargada y
// cómo se listan los registros. La red se lee por sus rutas y nunca se escribe acá: si a una línea le falta, lo que la
// necesita queda pendiente y se informa.
import { claveDelTexto } from "./ficticios.ts";
import { crearPdf } from "./pdf.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

export const LINEAS: readonly Linea[] = ["belgrano", "san-martin", "urquiza"];

export type Tramo = { linea: string; ramal: string; kmDesde: number; kmHasta: number };
export type Punto = { lat: number; lon: number };

export type Contexto = {
  /** Desde cuándo se cuentan hacia atrás las fechas. */
  referencia: Date;
  tomaDePosesion: Date;
  /** La toma de posesión, si ya fue; si no, la referencia. Lo de la transición se cuenta hacia atrás desde acá. */
  ancla: Date;
  /** `AAAA-MM-DD` del relevamiento de la línea de base: antes de la toma de posesión (contrato 19.4.1). */
  relevado: string;
  /** Los tramos concesionados que rigen hoy, por línea. Sin la red cargada, ninguno. */
  tramos: Record<Linea, readonly Tramo[]>;
  /** Los que tenían su eje calibrado el día del relevamiento, con el punto de donde empiezan. */
  conEje: Record<Linea, readonly (Tramo & { inicio: Punto })[]>;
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

/** Todas las páginas de un listado, como el concesionario, que ve todas las empresas y todas las líneas. */
export async function listar<T>(cliente: Cliente, ruta: string, lista: string): Promise<T[]> {
  const todos: T[] = [];
  let siguiente: string | null = null;
  do {
    const cursor: string = siguiente ? `&despuesDe=${encodeURIComponent(siguiente)}` : "";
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

export const contar = <T>(cosas: readonly T[], clave: (cosa: T) => string | null): Record<string, number> => {
  const cuenta: Record<string, number> = {};
  for (const cosa of cosas) {
    const c = clave(cosa);
    if (c !== null) cuenta[c] = (cuenta[c] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(cuenta).sort(([a], [b]) => a.localeCompare(b)));
};

type TramoDeLaCapa = { geometry: { coordinates: [lon: number, lat: number][] }; properties: Tramo };

export async function leerContexto(
  cliente: Cliente,
  { referencia, tomaDePosesion }: Pick<Contexto, "referencia" | "tomaDePosesion">,
): Promise<Contexto> {
  const ancla = tomaDePosesion < referencia ? tomaDePosesion : referencia;
  const contexto: Contexto = {
    referencia,
    tomaDePosesion,
    ancla,
    relevado: diaDeHace(ancla, 10),
    tramos: { belgrano: [], "san-martin": [], urquiza: [] },
    conEje: { belgrano: [], "san-martin": [], urquiza: [] },
  };
  const hoy = fechaCivil(new Date());
  for (const linea of LINEAS) {
    // Una página, la más larga que da la ruta: los datos de prueba se reparten en unos pocos tramos.
    const { tramos } = await cliente.leer<{ tramos: Tramo[] }>(
      "concesionario",
      `/red/tramos?fecha=${hoy}&linea=${linea}&limite=500`,
    );
    contexto.tramos[linea] = tramos;
    const { features } = await cliente.leer<{ features: TramoDeLaCapa[] }>(
      "concesionario",
      `/red/capa?fecha=${contexto.relevado}&linea=${linea}`,
    );
    contexto.conEje[linea] = features.flatMap(({ geometry, properties }) => {
      const [primero] = geometry.coordinates;
      return primero ? [{ ...properties, inicio: { lon: primero[0], lat: primero[1] } }] : [];
    });
  }
  return contexto;
}
