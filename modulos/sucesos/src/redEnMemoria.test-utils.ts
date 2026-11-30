// Implementación en memoria del puerto `ConsultasDeRed` (ADR 0009 §2: el consumidor prueba contra una implementación
// de la interfaz escrita en sus propios tests; la base es la real). Contesta con los tramos que se le pasan y anota
// cada consulta, para que el test vea con qué fecha y dentro de qué transacción la hizo el caso de uso.
import {
  type Conexion,
  type ConsultaDeUbicacion,
  type ConsultasDeRed,
  FUERA_DE_LA_CONCESION,
  type JurisdiccionDeLaUbicacion,
  type TramoDeLaUbicacion,
  type UbicacionEnLaRed,
} from "@crm/red-ferroviaria/contratos";

export type ConsultaAnotada = ConsultaDeUbicacion & { metodo: "tramo" | "jurisdiccion"; enTransaccion: boolean };

export type RedEnMemoria = ConsultasDeRed & { consultas: ConsultaAnotada[] };

const enTransaccion = (conexion: Conexion) => (conexion as { isTransaction?: boolean }).isTransaction === true;

const rige = (t: TramoDeLaUbicacion, fecha: string) =>
  t.vigenteDesde <= fecha && (t.vigenteHasta === null || fecha < t.vigenteHasta);

const contiene = (t: TramoDeLaUbicacion, km: number) =>
  km >= Math.min(t.kmDesde, t.kmHasta) && km <= Math.max(t.kmDesde, t.kmHasta);

/** Un tramo concesionado del anexo I, vigente desde la toma de posesión. */
export const tramo = (
  ramal: string,
  kmDesde: number,
  kmHasta: number,
  extra: Partial<TramoDeLaUbicacion> = {},
): TramoDeLaUbicacion => ({
  tramoId: `tra-${ramal}-${kmDesde}`,
  versionId: `ver-${ramal}-${kmDesde}`,
  linea: "belgrano",
  ramal,
  kmDesde,
  kmHasta,
  origen: { tipo: "anexo-i", linea: "belgrano", pagina: 1, fila: 1 },
  vigenteDesde: "2027-03-01",
  vigenteHasta: null,
  ...extra,
});

/** Un segmento de jurisdicción del ramal (REQ-RED-020), para los avisos a emergencias y sus contactos. */
export type JurisdiccionEnMemoria = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  provincia: { codigo: string; nombre: string };
  departamento?: string | null;
  municipio?: string | null;
};

export function crearRedEnMemoria(
  tramos: readonly TramoDeLaUbicacion[],
  jurisdicciones: readonly JurisdiccionEnMemoria[] = [],
): RedEnMemoria {
  const consultas: ConsultaAnotada[] = [];
  return {
    consultas,
    async tramo(conexion, consulta): Promise<UbicacionEnLaRed> {
      consultas.push({ ...consulta, metodo: "tramo", enTransaccion: enTransaccion(conexion) });
      const km = Math.round(consulta.km * 1000) / 1000;
      const encontrado = tramos.find((t) => t.ramal === consulta.ramal && rige(t, consulta.fecha) && contiene(t, km));
      const base = { ramal: consulta.ramal, km, fecha: consulta.fecha };
      return encontrado
        ? { ...base, dentro: true, tramo: encontrado }
        : { ...base, dentro: false, situacion: FUERA_DE_LA_CONCESION };
    },
    async jurisdiccion(conexion, consulta): Promise<JurisdiccionDeLaUbicacion | null> {
      consultas.push({ ...consulta, metodo: "jurisdiccion", enTransaccion: enTransaccion(conexion) });
      const km = Math.round(consulta.km * 1000) / 1000;
      const j = jurisdicciones.find((s) => s.ramal === consulta.ramal && km >= s.kmDesde && km <= s.kmHasta);
      if (!j) return null;
      return {
        ramal: consulta.ramal,
        km,
        fecha: consulta.fecha,
        provincia: j.provincia as JurisdiccionDeLaUbicacion["provincia"],
        departamento: j.departamento ?? null,
        municipio: j.municipio ?? null,
        segmento: {
          jurisdiccionId: `jur-${j.ramal}-${j.kmDesde}`,
          kmDesde: j.kmDesde,
          kmHasta: j.kmHasta,
          fuente: "prueba",
        },
      };
    },
  };
}
