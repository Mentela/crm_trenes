// Implementación en memoria del puerto `ConsultasDeRed` (ADR 0009 §2: el consumidor prueba contra una implementación de la
// interfaz escrita en sus propios tests; la base es la real). Contesta `tramo` y `velocidadesDeTramo` con lo que se le pasa y
// anota cada consulta de velocidades. Cada segmento de velocidad es de un tramo concesionado; donde no hay ninguno, no hay vía.
import { inicioDelDiaAR, sumarDias } from "@crm/plazos";
import {
  type ConsultaDeTramo,
  type ConsultasDeRed,
  FUERA_DE_LA_CONCESION,
  type PrecaucionVigente,
  SIN_DATO,
  type VelocidadesDeTramo,
} from "@crm/red-ferroviaria/contratos";

export type ViaEnMemoria = {
  linea?: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  via?: "unica" | "ascendente" | "descendente";
  /** `null` es «sin dato»: el km es de la concesión y nadie cargó su velocidad. */
  kmPorHora: number | null;
  /** Desde y hasta qué día (sin contarlo) vale; por omisión, siempre. */
  desde?: string;
  hasta?: string;
};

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
    vias: ViaEnMemoria[];
    precauciones: (PrecaucionVigente & { ramal: string })[];
    consultas: ConsultaDeTramo[];
  };

export function crearRedEnMemoria(): RedEnMemoria {
  const red: RedEnMemoria = {
    vias: [],
    precauciones: [],
    consultas: [],
    async tramo(_conexion, { ramal, km, fecha }) {
      const via = red.vias.find((v) => v.ramal === ramal && rige(v, fecha) && v.kmDesde <= km && km <= v.kmHasta);
      if (!via) return { ramal, km, fecha, dentro: false, situacion: FUERA_DE_LA_CONCESION };
      const linea = via.linea ?? "belgrano";
      const tramo = {
        tramoId: "tra_1",
        versionId: "ver_1",
        linea,
        ramal,
        kmDesde: via.kmDesde,
        kmHasta: via.kmHasta,
        origen: { tipo: "anexo-i" as const, linea, pagina: 1, fila: 1 },
        vigenteDesde: via.desde ?? "2027-03-01",
        vigenteHasta: via.hasta ?? null,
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
      const segmentos: VelocidadesDeTramo["segmentos"] = red.vias
        .filter((v) => v.ramal === ramal && rige(v, fecha) && v.kmDesde < hasta && desde < v.kmHasta)
        .map((v, i) => ({
          via: v.via ?? "unica",
          kmDesde: Math.max(v.kmDesde, desde),
          kmHasta: Math.min(v.kmHasta, hasta),
          velocidad:
            v.kmPorHora === null
              ? SIN_DATO
              : {
                  segmentoId: `seg_${i}`,
                  kmDesde: v.kmDesde,
                  kmHasta: v.kmHasta,
                  valor: { kmPorHora: v.kmPorHora },
                  vigenteDesde: v.desde ?? "2027-03-01",
                  vigenteHasta: v.hasta ?? null,
                  decisionDelRtvId: null,
                },
          cargaPorEje: SIN_DATO,
        }));
      const precauciones = red.precauciones
        .filter((p) => p.ramal === ramal && rigeEseDia(p, fecha) && Math.min(p.kmDesde, p.kmHasta) <= hasta)
        .filter((p) => desde <= Math.max(p.kmDesde, p.kmHasta))
        .map(({ ramal: _ramal, ...p }) => p);
      return { ramal, kmDesde: consulta.kmDesde, kmHasta: consulta.kmHasta, fecha, segmentos, precauciones };
    },
  };
  return red;
}

/** Como la red: las que rigen en algún momento de ese día argentino. */
const rigeEseDia = ({ rigeDesde, rigeHasta }: PrecaucionVigente, fecha: string) =>
  new Date(rigeDesde) < inicioDelDiaAR(sumarDias(fecha, 1)) &&
  (rigeHasta === null || new Date(rigeHasta) > inicioDelDiaAR(fecha));
const rige = (v: ViaEnMemoria, fecha: string) => (v.desde ?? "") <= fecha && (v.hasta === undefined || fecha < v.hasta);
