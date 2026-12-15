// Implementación en memoria del puerto `ConsultasDeRed` (ADR 0009 §2: el consumidor prueba contra una implementación
// de la interfaz escrita en sus propios tests; la base es la real). Contesta con los tramos que se le pasan y anota
// cada consulta, para que el test vea con qué fecha y dentro de qué transacción la hizo el caso de uso.
import {
  type Conexion,
  type ConsultaDeUbicacion,
  type ConsultasDeRed,
  FUERA_DE_LA_CONCESION,
  type JurisdiccionDeLaUbicacion,
  type PasoANivelCercano,
  type PasoANivelPorId,
  type TramoDeLaUbicacion,
  type UbicacionEnLaRed,
} from "@crm/red-ferroviaria/contratos";

export type ConsultaAnotada = ConsultaDeUbicacion & {
  metodo: "tramo" | "jurisdiccion" | "pasosANivelCercanos";
  enTransaccion: boolean;
  distanciaKm?: number;
};

/** Una consulta de paso a nivel por id (T1-118), con su fecha y si se hizo dentro de una transacción. */
export type ConsultaDePasoAnotada = { id: string; fecha: string; enTransaccion: boolean };

export type RedEnMemoria = ConsultasDeRed & { consultas: ConsultaAnotada[]; consultasDePaso: ConsultaDePasoAnotada[] };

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

/**
 * Un paso a nivel de la red (REQ-RED-013), para la recurrencia (T1-35) y la validación del cierre del cruce (T1-118).
 * Por omisión, de la línea Belgrano y vigente; con `vigenteHasta` (AAAA-MM-DD), dado de baja desde ese día.
 */
export type PasoEnMemoria = {
  pasoANivelId: string;
  linea?: string;
  ramal: string;
  km: number;
  denominacion: string;
  vigenteHasta?: string;
};

const vigenteEl = (p: PasoEnMemoria, fecha: string) => p.vigenteHasta === undefined || fecha < p.vigenteHasta;

export function crearRedEnMemoria(
  tramos: readonly TramoDeLaUbicacion[],
  jurisdicciones: readonly JurisdiccionEnMemoria[] = [],
  pasos: readonly PasoEnMemoria[] = [],
): RedEnMemoria {
  const consultas: ConsultaAnotada[] = [];
  const consultasDePaso: ConsultaDePasoAnotada[] = [];
  return {
    consultas,
    consultasDePaso,
    async pasoANivel(conexion, consulta): Promise<PasoANivelPorId | null> {
      consultasDePaso.push({ ...consulta, enTransaccion: enTransaccion(conexion) });
      const p = pasos.find((x) => x.pasoANivelId === consulta.id);
      if (!p) return null;
      return {
        id: p.pasoANivelId,
        linea: p.linea ?? "belgrano",
        ramal: p.ramal,
        km: p.km,
        vigente: vigenteEl(p, consulta.fecha),
      };
    },
    async tramo(conexion, consulta): Promise<UbicacionEnLaRed> {
      consultas.push({ ...consulta, metodo: "tramo", enTransaccion: enTransaccion(conexion) });
      const km = Math.round(consulta.km * 1000) / 1000;
      const encontrado = tramos.find((t) => t.ramal === consulta.ramal && rige(t, consulta.fecha) && contiene(t, km));
      const base = { ramal: consulta.ramal, km, fecha: consulta.fecha };
      return encontrado
        ? { ...base, dentro: true, tramo: encontrado }
        : { ...base, dentro: false, situacion: FUERA_DE_LA_CONCESION };
    },
    async pasosANivelCercanos(conexion, consulta): Promise<PasoANivelCercano[]> {
      consultas.push({ ...consulta, metodo: "pasosANivelCercanos", enTransaccion: enTransaccion(conexion) });
      const milesimas = (km: number) => Math.round(km * 1000);
      return pasos
        .map((p) => ({ p, distancia: Math.abs(milesimas(p.km) - milesimas(consulta.km)) }))
        .filter(
          ({ p, distancia }) =>
            p.ramal === consulta.ramal && vigenteEl(p, consulta.fecha) && distancia <= milesimas(consulta.distanciaKm),
        )
        .sort((a, b) => a.distancia - b.distancia)
        .map(({ p, distancia }) => ({
          pasoANivelId: p.pasoANivelId,
          linea: p.linea ?? "belgrano",
          ramal: p.ramal,
          km: p.km,
          distanciaKm: distancia / 1000,
          denominacion: p.denominacion,
          tipo: "vehicular",
          caracter: "publico",
          proteccion: "barrera-automatica",
          zonaUrbana: true,
        }));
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
