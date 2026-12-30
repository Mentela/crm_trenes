// La velocidad máxima y la carga por eje permanentes que regían en unos km a una fecha, con la decisión del RTV, y aparte las
// precauciones de los boletines de vía (T2-01; REQ-RED-010 y REQ-RED-033; técnico anexo III y 25.3.7.9; anexo IV 5). Solo lee:
// lo usan el puerto (`consultas.ts`) y la ruta `/red/prestaciones`.
import type { Usuario } from "@crm/identidad";
import type { Conexion, SegmentoDeCapaDeLaRed } from "../contratos.ts";
import { atributosEn, SIN_DATO } from "../dominio/capas.ts";
import { kmInvalido, normalizarKm } from "../dominio/km.ts";
import {
  type CapasDePrestaciones,
  type Prestacion,
  type PrestacionesDeUnSegmento,
  porVia,
  prestacionesDe,
} from "../dominio/prestaciones.ts";
import { CAPAS_DEL_RTV, type Rtv } from "../dominio/rtv.ts";
import { situacionEnLaConcesion } from "../dominio/tramos.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { segmentosDeCapaALaFecha } from "./capas.ts";
import { type DecisionDelRtv, decisionesDeLasVersiones } from "./decisionesDelRtv.ts";
import { esDelConcesionario } from "./escrituraDelUsuario.ts";
import { exigirRamalALaVista } from "./lecturas.ts";
import { precaucionesALaFecha } from "./precauciones.ts";
import { tramosALaFecha } from "./redALaFecha.ts";

/** Los segmentos de las dos capas en la forma de `dominio/prestaciones.ts`. */
function comoPrestaciones(
  segmentos: readonly SegmentoDeCapaDeLaRed[],
  decisiones: ReadonlyMap<string, DecisionDelRtv>,
): CapasDePrestaciones {
  const deLa = <V>(capa: SegmentoDeCapaDeLaRed["capa"]) =>
    segmentos
      .filter((s) => s.capa === capa)
      .map((s) => ({
        segmentoId: s.segmentoId,
        via: s.via,
        kmDesde: s.kmDesde,
        kmHasta: s.kmHasta,
        valor: s.valor as V,
        vigenteDesde: s.vigenteDesde,
        vigenteHasta: s.vigenteHasta,
        decisionDelRtvId: decisiones.get(s.versionId)?.decisionId ?? null,
      }));
  return { velocidad: deLa("velocidad"), cargaPorEje: deLa("carga-por-eje") };
}

async function leerLasDosCapas(conexion: Conexion, { ramal, fecha }: { ramal: string; fecha: FechaCivil }) {
  // `tramosALaFecha` rechaza una fecha inválida (`ubicacion-invalida`, 400).
  const tramos = await tramosALaFecha(conexion, { fecha, ramal });
  const segmentos = await segmentosDeCapaALaFecha(conexion, { fecha, ramal, capa: CAPAS_DEL_RTV });
  const versionIds = segmentos.map((s) => s.versionId);
  return { tramos, segmentos, decisiones: await decisionesDeLasVersiones(conexion, versionIds) };
}

/** Lo de un km. En el que comparten dos segmentos vale el que empieza ahí, como en las demás consultas (`atributosEn`). */
export async function prestacionesDelKm(
  conexion: Conexion,
  consulta: { ramal: string; km: number; fecha: FechaCivil },
) {
  const [ramal, km, fecha] = [String(consulta?.ramal ?? ""), normalizarKm(consulta?.km), consulta?.fecha];
  const { tramos, segmentos, decisiones } = await leerLasDosCapas(conexion, { ramal, fecha });
  const aca = atributosEn(segmentos, { ramal, km, fecha });
  const enElKm = [aca.velocidad, aca["carga-por-eje"]].flatMap((s) => (s === SIN_DATO ? [] : s));
  const { dentro } = situacionEnLaConcesion(tramos, { ramal, km, fecha });
  return {
    ramal,
    km,
    fecha,
    permanentes: dentro ? porVia(comoPrestaciones(enElKm, decisiones)) : [],
    precauciones: await precaucionesALaFecha(conexion, { ramal, fecha, kmDesde: km, kmHasta: km }),
  };
}

/** Lo de un tramo, cortado donde cambia alguna de las dos capas. */
export async function prestacionesDelTramo(
  conexion: Conexion,
  consulta: { ramal: string; kmDesde: number; kmHasta: number; fecha: FechaCivil },
) {
  const { fecha } = consulta ?? {};
  const ramal = String(consulta?.ramal ?? "");
  const [kmDesde, kmHasta] = [normalizarKm(consulta?.kmDesde, "kmDesde"), normalizarKm(consulta?.kmHasta, "kmHasta")];
  if (kmDesde === kmHasta) throw kmInvalido("kmHasta", "kmHasta: un tramo va de un km a otro distinto");
  const { tramos, segmentos, decisiones } = await leerLasDosCapas(conexion, { ramal, fecha });
  return {
    ramal,
    kmDesde,
    kmHasta,
    fecha,
    segmentos: prestacionesDe(tramos, comoPrestaciones(segmentos, decisiones), { kmDesde, kmHasta }),
    precauciones: await precaucionesALaFecha(conexion, { ramal, fecha, kmDesde, kmHasta }),
    decisiones: [...decisiones.values()],
  };
}

export type ConsultaDePrestaciones = { fecha: FechaCivil; ramal: string; kmDesde: number; kmHasta: number };

/**
 * Las prestaciones de un tramo para un usuario, si ve el ramal (404 si no). Quién es el RTV y el contacto de una precaución
 * son datos de personas (Ley 25.326): solo para el concesionario.
 */
export async function prestacionesDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDePrestaciones,
  empresaConcesionaria: string,
) {
  await exigirRamalALaVista(conexion, usuario, consulta);
  const { decisiones, segmentos, precauciones, ...resto } = await prestacionesDelTramo(conexion, consulta);
  const veLasPersonas = esDelConcesionario(usuario, empresaConcesionaria);
  const rtvDe = (id: string | null): Rtv | null => {
    const decision = decisiones.find((d) => d.decisionId === id);
    return decision ? { nombre: decision.nombre, cargo: decision.cargo } : null;
  };
  const prestacion = <V>(p: Prestacion<V> | typeof SIN_DATO) => {
    if (p === SIN_DATO) return null;
    const { decisionDelRtvId, ...publica } = p;
    return { ...publica, ...(veLasPersonas && { rtv: rtvDe(decisionDelRtvId) }) };
  };
  return {
    ...resto,
    segmentos: segmentos.map((s: PrestacionesDeUnSegmento) => ({
      ...s,
      velocidad: prestacion(s.velocidad),
      cargaPorEje: prestacion(s.cargaPorEje),
    })),
    precauciones: precauciones.map(({ contacto, ...p }) => ({ ...p, ...(veLasPersonas && { contacto }) })),
  };
}
