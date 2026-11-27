// Capa geográfica de bienes (REQ-BIE-008; circular 5, consulta 62; contrato 6.2.1): cada bien ubicado por ramal y km,
// con el tramo del anexo I en que cae y el estado de ese tramo según RED (en operación, sin operación, en traspaso,
// fuera de la concesión o sin situación registrada). Solo lectura: no audita ni publica.
//
// Autorización por recurso (contrato 7.2.10.2): el listado filtra el alcance en SQL con `filtroDeAlcance`, igual que el
// inventario (`listarBienes`), sobre la empresa, la línea y el ramal de cada versión.
import type { Usuario } from "@crm/identidad";
import type { Conexion, UbicacionEnLaRed } from "@crm/red-ferroviaria/contratos";
import { fechaArgentina } from "../dominio/bienes.ts";
import { type EstadoDeTramo, estadoDelTramo } from "../dominio/capa.ts";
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
  // Un mismo km se pregunta una sola vez por página.
  const ubicaciones = new Map<string, Promise<UbicacionEnLaRed>>();
  const ubicar = (ramal: string, km: number) => {
    const clave = `${ramal}|${km}`;
    let ubicacion = ubicaciones.get(clave);
    if (!ubicacion) {
      ubicacion = deps.consultasDeRed.tramo(deps.db as Conexion, { ramal, km, fecha });
      ubicaciones.set(clave, ubicacion);
    }
    return ubicacion;
  };
  const bienes: BienEnLaCapa[] = [];
  for (const bien of pagina.bienes) {
    // `soloUbicadosPorKm` ya garantiza ramal y km.
    const ramal = bien.ramal as string;
    const km = bien.km as number;
    const ubicacion = await ubicar(ramal, km);
    const situacion = ubicacion.dentro ? (ubicacion.situacion?.situacion ?? null) : null;
    bienes.push({
      bienId: bien.id,
      clase: bien.clase,
      tipo: bien.tipo,
      descripcion: bien.descripcion,
      linea: bien.linea,
      ramal,
      km,
      actoDeAfectacion: bien.actoDeAfectacion,
      tramo: ubicacion.dentro
        ? { tramoId: ubicacion.tramo.tramoId, kmDesde: ubicacion.tramo.kmDesde, kmHasta: ubicacion.tramo.kmHasta }
        : null,
      situacion,
      estado: estadoDelTramo({ dentro: ubicacion.dentro, situacion }),
    });
  }
  return { fecha, bienes, siguiente: pagina.siguiente };
}
