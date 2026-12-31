// Implementación en memoria del puerto `ConsultasDeRed` (ADR 0009 §2: el consumidor prueba contra una implementación de la
// interfaz escrita en sus propios tests; la base es la real). Contesta `tramo` y `velocidadesDeTramo` con lo que se le pasa y
// anota cada consulta de velocidades. Los tramos concesionados y las velocidades van por separado, como en la red: cuando un
// tramo se da de baja, su velocidad sigue sin fin, y lo que cambia es que esos km dejan de salir.
import { inicioDelDiaAR, sumarDias } from "@crm/plazos";
import {
  type ConsultaDeTramo,
  type ConsultasDeRed,
  FUERA_DE_LA_CONCESION,
  type PrecaucionVigente,
  SIN_DATO,
  type VelocidadesDeTramo,
} from "@crm/red-ferroviaria/contratos";

/** Unos km de un ramal; `desde` y `hasta`, los días en que valen (`hasta` sin contarlo): por omisión, siempre. */
type KmDeLaRed = { ramal: string; kmDesde: number; kmHasta: number; desde?: string; hasta?: string };
export type TramoEnMemoria = KmDeLaRed & { linea?: string };
/** Los km de un tramo que no están en ninguna velocidad son «sin dato». */
export type VelocidadEnMemoria = KmDeLaRed & { via?: Via; kmPorHora: number };
type Via = "unica" | "ascendente" | "descendente";

export const precaucion = (cambios: Partial<PrecaucionVigente>): PrecaucionVigente => ({
  renglonId: "ren_1",
  boletin: "BV-12",
  kmDesde: 0,
  kmHasta: 1,
  tipo: "A",
  velocidad: 20,
  cargaPorEje: null,
  seccion: null,
  rigeDesde: "2027-01-01T03:00:00.000Z",
  rigeHasta: null,
  ...cambios,
});

export type RedEnMemoria = Required<Pick<ConsultasDeRed, "tramo" | "velocidadesDeTramo">> &
  ConsultasDeRed & {
    tramos: TramoEnMemoria[];
    velocidades: VelocidadEnMemoria[];
    precauciones: (PrecaucionVigente & { ramal: string })[];
    consultas: ConsultaDeTramo[];
    /** Cuántas veces se preguntó por el tramo de un km. */
    consultasDeTramo: number;
  };

const SIEMPRE = "2027-03-01";

export function crearRedEnMemoria(): RedEnMemoria {
  const red: RedEnMemoria = {
    tramos: [],
    velocidades: [],
    precauciones: [],
    consultas: [],
    consultasDeTramo: 0,
    async tramo(_conexion, { ramal, km, fecha }) {
      red.consultasDeTramo++;
      const i = red.tramos.findIndex((t) => t.ramal === ramal && rige(t, fecha) && t.kmDesde <= km && km <= t.kmHasta);
      const suyo = red.tramos[i];
      if (!suyo) return { ramal, km, fecha, dentro: false, situacion: FUERA_DE_LA_CONCESION };
      const linea = suyo.linea ?? "belgrano";
      const tramo = {
        tramoId: `tra_${i}`,
        versionId: `ver_${i}`,
        linea,
        ramal,
        kmDesde: suyo.kmDesde,
        kmHasta: suyo.kmHasta,
        origen: { tipo: "anexo-i" as const, linea, pagina: 1, fila: 1 },
        vigenteDesde: suyo.desde ?? SIEMPRE,
        vigenteHasta: suyo.hasta ?? null,
      };
      return { ramal, km, fecha, dentro: true, tramo } as Awaited<ReturnType<ConsultasDeRed["tramo"]>>;
    },
    async jurisdiccion() {
      throw new Error("tráfico no pide la jurisdicción");
    },
    async velocidadesDeTramo(_conexion, consulta) {
      red.consultas.push(consulta);
      const { ramal, fecha } = consulta;
      const [desde, hasta] = [consulta.kmDesde, consulta.kmHasta].sort((a, b) => a - b) as [number, number];
      const precauciones = red.precauciones
        .filter((p) => p.ramal === ramal && rigeEseDia(p, fecha) && Math.min(p.kmDesde, p.kmHasta) <= hasta)
        .filter((p) => desde <= Math.max(p.kmDesde, p.kmHasta))
        .map(({ ramal: _ramal, ...p }) => p);
      const segmentos = segmentosDe(red, { ramal, fecha, desde, hasta });
      return { ramal, kmDesde: consulta.kmDesde, kmHasta: consulta.kmHasta, fecha, segmentos, precauciones };
    },
  };
  return red;
}

type Segmento = VelocidadesDeTramo["segmentos"][number];

/** Como la red: solo los km de algún tramo, cortados donde cambia la velocidad. Donde solo cambia el tramo, el pedazo sigue. */
function segmentosDe(
  red: Pick<RedEnMemoria, "tramos" | "velocidades">,
  { ramal, fecha, desde, hasta }: { ramal: string; fecha: string; desde: number; hasta: number },
): Segmento[] {
  const deEseDia = <T extends KmDeLaRed>(todos: readonly T[]) =>
    todos.map((t, i) => ({ ...t, i })).filter((t) => t.ramal === ramal && rige(t, fecha));
  const [tramos, velocidades] = [deEseDia(red.tramos), deEseDia(red.velocidades)];
  const cortes = [...new Set([desde, hasta, ...[...tramos, ...velocidades].flatMap((t) => [t.kmDesde, t.kmHasta])])]
    .filter((km) => desde <= km && km <= hasta)
    .sort((a, b) => a - b);
  const segmentos: { -readonly [K in keyof Segmento]: Segmento[K] }[] = [];
  for (const [n, a] of cortes.slice(0, -1).entries()) {
    const b = cortes[n + 1] as number;
    const cubre = (t: KmDeLaRed) => t.kmDesde <= a && b <= t.kmHasta;
    if (!tramos.some(cubre)) continue;
    const suyas = velocidades.filter(cubre);
    const vias: Via[] = suyas.some((v) => (v.via ?? "unica") !== "unica") ? ["ascendente", "descendente"] : ["unica"];
    for (const via of vias) {
      const v = suyas.find((s) => s.via === via) ?? suyas.find((s) => (s.via ?? "unica") === "unica");
      const velocidad: Segmento["velocidad"] = v
        ? {
            segmentoId: `seg_${v.i}`,
            kmDesde: v.kmDesde,
            kmHasta: v.kmHasta,
            valor: { kmPorHora: v.kmPorHora },
            vigenteDesde: v.desde ?? SIEMPRE,
            vigenteHasta: v.hasta ?? null,
            decisionDelRtvId: null,
          }
        : SIN_DATO;
      const anterior = segmentos.find((s) => s.via === via && s.kmHasta === a && idDe(s.velocidad) === idDe(velocidad));
      if (anterior) anterior.kmHasta = b;
      else segmentos.push({ via, kmDesde: a, kmHasta: b, velocidad, cargaPorEje: SIN_DATO });
    }
  }
  return segmentos;
}
const idDe = (velocidad: Segmento["velocidad"]) => (velocidad === SIN_DATO ? SIN_DATO : velocidad.segmentoId);

/** Como la red: las que rigen en algún momento de ese día argentino. */
const rigeEseDia = ({ rigeDesde, rigeHasta }: PrecaucionVigente, fecha: string) =>
  new Date(rigeDesde) < inicioDelDiaAR(sumarDias(fecha, 1)) &&
  (rigeHasta === null || new Date(rigeHasta) > inicioDelDiaAR(fecha));
const rige = (v: KmDeLaRed, fecha: string) => (v.desde ?? "") <= fecha && (v.hasta === undefined || fecha < v.hasta);
