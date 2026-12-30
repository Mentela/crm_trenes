// La velocidad máxima y la carga por eje permanentes que regían en unos km a una fecha, con la decisión del RTV, y aparte las
// precauciones de los boletines de vía (T2-01; REQ-RED-010 y REQ-RED-033; técnico anexo III y 25.3.7.9; anexo IV 5). Solo lee:
// lo usan el puerto (`consultas.ts`) y la ruta `/red/prestaciones`.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import type { Conexion, SegmentoDeCapaDeLaRed } from "../contratos.ts";
import { desdeCuandoRige } from "../dominio/alcancesDelRtv.ts";
import { SIN_DATO, segmentosDelKm } from "../dominio/capas.ts";
import { kmInvalido, normalizarKm } from "../dominio/km.ts";
import type { Numeraciones } from "../dominio/numeraciones.ts";
import {
  type CapasDePrestaciones,
  type Prestacion,
  type PrestacionesDeUnSegmento,
  porVia,
  prestacionesDe,
} from "../dominio/prestaciones.ts";
import { CAPAS_DEL_RTV, type CapaDelRtv } from "../dominio/rtv.ts";
import { situacionEnLaConcesion } from "../dominio/tramos.ts";
import { type FechaCivil, rigeEn } from "../dominio/vigencia.ts";
import { leerSegmentos, numeracionesDelRamal } from "./capas.ts";
import { type DecisionesDeLosSegmentos, decisionesDeLosSegmentos } from "./decisionesDelRtv.ts";
import { esDelConcesionario } from "./escrituraDelUsuario.ts";
import { exigirRamalALaVista } from "./lecturas.ts";
import { precaucionesALaFecha } from "./precauciones.ts";
import { vistaDelRtv } from "./quienVeAlRtv.ts";
import { tramosALaFecha } from "./redALaFecha.ts";

type Lectura = {
  /** Las versiones de las dos capas que regían a la fecha o antes, para saber desde cuándo rige cada valor. */
  versiones: readonly SegmentoDeCapaDeLaRed[];
  decisiones: DecisionesDeLosSegmentos;
  n: Numeraciones;
  fecha: FechaCivil;
};

/**
 * Lo que rige a la fecha en la forma de `dominio/prestaciones.ts`, cortado donde cambia quién decidió o desde cuándo. Dos
 * decisiones de la misma escritura son una: una corrección guarda un cambio por cada versión que toca.
 */
function comoPrestaciones({ versiones, decisiones, n, fecha }: Lectura): CapasDePrestaciones {
  const deLa = <V>(capa: CapaDelRtv) => {
    const suyas = versiones.filter((s) => s.capa === capa);
    const pedazosEn = (dia: FechaCivil) =>
      suyas
        .filter((s) => rigeEn(s, dia))
        .flatMap((segmento) =>
          decisiones.enElDia(segmento.versionId, dia).map(({ decision, ...pedazo }) => ({
            ...pedazo,
            segmento,
            decision,
            clave: JSON.stringify([segmento.valor, decision?.escritura ?? null]),
          })),
        );
    const cambian = [...suyas.flatMap((s) => [s.vigenteDesde, s.vigenteHasta]), ...decisiones.dias];
    const dias = [...new Set(cambian)]
      .filter((d): d is FechaCivil => d !== null && d <= fecha)
      .sort()
      .reverse();
    const leidos = new Map<FechaCivil, ReturnType<typeof pedazosEn>>();
    const eseDia = (dia: FechaCivil) => {
      const pedazos = leidos.get(dia) ?? pedazosEn(dia);
      leidos.set(dia, pedazos);
      return pedazos;
    };
    return pedazosEn(fecha)
      .flatMap((p) => desdeCuandoRige(n, p, fecha, dias, eseDia))
      .map(({ via, kmDesde, kmHasta, vigenteDesde, segmento: s, decision }) => ({
        segmentoId: s.segmentoId,
        via,
        kmDesde: s.kmDesde,
        kmHasta: s.kmHasta,
        pedazo: { kmDesde, kmHasta },
        valor: s.valor as V,
        vigenteDesde,
        vigenteHasta: s.vigenteHasta,
        decisionDelRtvId: decision?.decisionId ?? null,
      }));
  };
  return { velocidad: deLa("velocidad"), cargaPorEje: deLa("carga-por-eje") };
}

async function leerLasDosCapas(conexion: Conexion, { ramal, fecha }: { ramal: string; fecha: FechaCivil }) {
  // `tramosALaFecha` rechaza una fecha inválida (`ubicacion-invalida`, 400).
  const tramos = await tramosALaFecha(conexion, { fecha, ramal });
  const hastaLaFecha = sql<boolean>`s.ramal = ${ramal} and s.capa in (${sql.join(CAPAS_DEL_RTV)})
    and s.vigente_desde <= ${fecha}::date`;
  const versiones = await leerSegmentos(conexion, hastaLaFecha);
  const n = await numeracionesDelRamal(conexion, ramal);
  const decisiones = await decisionesDeLosSegmentos(conexion, versiones, n);
  const deLaFecha = versiones.flatMap((v) => decisiones.enElDia(v.versionId, fecha).flatMap((p) => p.decision ?? []));
  return { tramos, capas: comoPrestaciones({ versiones, decisiones, n, fecha }), decisiones: deLaFecha };
}

/** Lo de un km. En el que comparten dos segmentos va el menor de los dos, en cada vía y en cada capa (`segmentosDelKm`). */
export async function prestacionesDelKm(
  conexion: Conexion,
  consulta: { ramal: string; km: number; fecha: FechaCivil },
) {
  const [ramal, km, fecha] = [String(consulta?.ramal ?? ""), normalizarKm(consulta?.km), consulta?.fecha];
  const { tramos, capas } = await leerLasDosCapas(conexion, { ramal, fecha });
  const { dentro } = situacionEnLaConcesion(tramos, { ramal, km, fecha });
  return {
    ramal,
    km,
    fecha,
    permanentes: dentro
      ? porVia({
          velocidad: segmentosDelKm("velocidad", capas.velocidad, { km, tramos }, (s) => s.pedazo),
          cargaPorEje: segmentosDelKm("carga-por-eje", capas.cargaPorEje, { km, tramos }, (s) => s.pedazo),
        })
      : [],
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
  const { tramos, capas, decisiones } = await leerLasDosCapas(conexion, { ramal, fecha });
  return {
    ramal,
    kmDesde,
    kmHasta,
    fecha,
    segmentos: prestacionesDe(tramos, capas, { kmDesde, kmHasta }),
    precauciones: await precaucionesALaFecha(conexion, { ramal, fecha, kmDesde, kmHasta }),
    decisiones,
  };
}

export type ConsultaDePrestaciones = { fecha: FechaCivil; ramal: string; kmDesde: number; kmHasta: number };

/**
 * Las prestaciones de un tramo para un usuario, si ve el ramal (404 si no). Todos ven el valor, su fecha desde y si lo
 * decidió un RTV; quién es y su fundamento, según `quienVeAlRtv.ts`. El contacto de una precaución, que también es una
 * persona (Ley 25.326), solo el concesionario.
 */
export async function prestacionesDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  consulta: ConsultaDePrestaciones,
  { empresaConcesionaria, hoy }: { empresaConcesionaria: string; hoy: FechaCivil },
) {
  await exigirRamalALaVista(conexion, usuario, consulta);
  const { decisiones, segmentos, precauciones, ...resto } = await prestacionesDelTramo(conexion, consulta);
  const { ramal } = consulta;
  const verAlRtv = await vistaDelRtv(conexion, usuario, { ramal, hoy, empresaConcesionaria });
  const veElContacto = esDelConcesionario(usuario, empresaConcesionaria);
  const prestacion = <V>(p: Prestacion<V> | typeof SIN_DATO) => {
    if (p === SIN_DATO) return null;
    const { decisionDelRtvId, ...publica } = p;
    const decision = decisiones.find((d) => d.decisionId === decisionDelRtvId) ?? null;
    // Los km van en las progresivas de la fecha consultada, y no en las del día desde el que rige el valor.
    const rtv = verAlRtv(decision, { kmDesde: p.kmDesde, kmHasta: p.kmHasta, vigenteDesde: consulta.fecha });
    return { ...publica, tieneDecisionDelRtv: decision !== null, ...(rtv !== undefined && { rtv }) };
  };
  return {
    ...resto,
    segmentos: segmentos.map((s: PrestacionesDeUnSegmento) => ({
      ...s,
      velocidad: prestacion(s.velocidad),
      cargaPorEje: prestacion(s.cargaPorEje),
    })),
    precauciones: precauciones.map(({ contacto, ...p }) => ({ ...p, ...(veElContacto && { contacto }) })),
  };
}
