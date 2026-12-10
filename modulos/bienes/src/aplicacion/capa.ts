// Capa geográfica de bienes (REQ-BIE-008; circular 5, consulta 62; contrato 6.2.1): cada bien ubicado por ramal y km,
// con el tramo del anexo I en que cae y el estado de ese tramo según RED (en operación, sin operación, en traspaso,
// fuera de la concesión o sin situación registrada). Solo lectura: no audita ni publica.
//
// Autorización por recurso (contrato 7.2.10.2): el listado filtra el alcance en SQL con `filtroDeAlcance`, igual que el
// inventario (`listarBienes`), sobre la empresa, la línea y el ramal de cada versión.
import type { Usuario } from "@crm/identidad";
import type { Conexion, UbicacionEnLaRed } from "@crm/red-ferroviaria/contratos";
import { fechaArgentina } from "../dominio/bienes.ts";
import { type EstadoDeTramo, estadoDelTramo, tramoQueContiene } from "../dominio/capa.ts";
import { ahoraDe, type Bien, type DependenciasDeBienes, listarBienes } from "./bienes.ts";

export type FiltroDeLaCapa = {
  /** AAAA-MM-DD: los bienes y los tramos como estaban ese día. Sin fecha, hoy (hora argentina). */
  fecha?: string;
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

/** Un bien de la capa: dónde está, en qué tramo cae y en qué estado está ese tramo. */
export type BienEnLaCapa = Pick<Bien, "clase" | "tipo" | "descripcion" | "linea" | "actoDeAfectacion"> & {
  bienId: string;
  ramal: string;
  km: number;
  /** El tramo del anexo I que contiene el km a la fecha; `null` si cae fuera de la concesión. */
  tramo: { tramoId: string; kmDesde: number; kmHasta: number } | null;
  /** La situación del tramo según RED (REQ-RED-005), o `null` si no tiene o está fuera de la concesión. */
  situacion: string | null;
  estado: EstadoDeTramo;
};

/**
 * Lo que la capa toma de la ubicación de un km según RED: solo lo que es del tramo entero (el tramo y su situación,
 * REQ-RED-005). Nada propio del km (la progresiva normalizada, la zona, la clase o la velocidad en ese km), para que un
 * km resuelto por el tramo de otro km no herede datos ajenos (T1-190).
 */
export type UbicacionDelTramo = { dentro: boolean } & Pick<BienEnLaCapa, "tramo" | "situacion">;

/**
 * Ubica km de una misma fecha consultando a RED una vez por tramo (T1-102). Un km ya preguntado se reusa; uno que cae
 * por dentro de un tramo ya resuelto del mismo ramal toma ese tramo y su situación, que es del tramo entero
 * (REQ-RED-005). Los extremos y lo que queda fuera de la concesión se siguen preguntando km por km.
 */
export function crearUbicador(
  consultar: (ramal: string, km: number) => Promise<UbicacionEnLaRed>,
): (ramal: string, km: number) => Promise<UbicacionDelTramo> {
  const porKm = new Map<string, UbicacionDelTramo>();
  const tramosPorRamal = new Map<string, { kmDesde: number; kmHasta: number; ubicacion: UbicacionDelTramo }[]>();
  return async (ramal, km) => {
    const clave = `${ramal}|${km}`;
    const tramos = tramosPorRamal.get(ramal) ?? [];
    const conocida = porKm.get(clave) ?? tramoQueContiene(tramos, km)?.ubicacion;
    if (conocida) return conocida;
    const ubicacion = delTramo(await consultar(ramal, km));
    porKm.set(clave, ubicacion);
    if (ubicacion.tramo) {
      const { kmDesde, kmHasta } = ubicacion.tramo;
      tramosPorRamal.set(ramal, [...tramos, { kmDesde, kmHasta, ubicacion }]);
    }
    return ubicacion;
  };
}

/** De la respuesta de RED para un km, lo que es del tramo entero. */
function delTramo(ubicacion: UbicacionEnLaRed): UbicacionDelTramo {
  if (!ubicacion.dentro) return { dentro: false, tramo: null, situacion: null };
  const { tramoId, kmDesde, kmHasta } = ubicacion.tramo;
  return { dentro: true, tramo: { tramoId, kmDesde, kmHasta }, situacion: ubicacion.situacion?.situacion ?? null };
}

/**
 * La capa de bienes que el usuario puede ver, a la fecha pedida o a hoy: por id del bien y de a páginas. Un bien por
 * línea (vehículo, máquina vial) o un inmueble solo por coordenadas no tienen km: RED todavía no los ubica en un tramo
 * y no entran en la capa.
 */
export async function capaDeBienes(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeLaCapa = {},
): Promise<{ fecha: string; bienes: BienEnLaCapa[]; siguiente: string | null }> {
  const fecha = filtro.fecha ?? fechaArgentina(ahoraDe(deps));
  const pagina = await listarBienes(deps, usuario, { ...filtro, fecha }, { soloUbicadosPorKm: true });
  const ubicar = crearUbicador((ramal, km) => deps.consultasDeRed.tramo(deps.db as Conexion, { ramal, km, fecha }));
  const bienes: BienEnLaCapa[] = [];
  for (const bien of pagina.bienes) {
    // `soloUbicadosPorKm` ya garantiza ramal y km.
    const ramal = bien.ramal as string;
    const km = bien.km as number;
    const { dentro, tramo, situacion } = await ubicar(ramal, km);
    bienes.push({
      bienId: bien.id,
      clase: bien.clase,
      tipo: bien.tipo,
      descripcion: bien.descripcion,
      linea: bien.linea,
      ramal,
      km,
      actoDeAfectacion: bien.actoDeAfectacion,
      tramo,
      situacion,
      estado: estadoDelTramo({ dentro, situacion }),
    });
  }
  return { fecha, bienes, siguiente: pagina.siguiente };
}
