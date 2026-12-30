// Las precauciones de los boletines de vía, por suscripción a los eventos de boletines (T2-01; REQ-RED-010; reglamento
// operativo art. 120; ADR 0009 §3 y ADR 0012). La red guarda una copia de cada renglón para darla en sus consultas junto con
// la velocidad permanente, que no toca: está en `segmentos_de_capa` y la decide el RTV.
//
// - Idempotente: la plataforma corre el handler una vez por evento (ADR 0003) y, además, un renglón se guarda una sola vez.
// - La exclusión puede llegar antes que la inclusión: se guardan por separado y ninguna espera a la otra.
// - Nunca tira el worker por un mensaje: lo que no se puede aplicar va a `mensajes_rechazados`, sin sus datos. Un renglón
//   rechazado es una precaución que la red no va a dar: hay que mirarlo.
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { type Evento, publicar } from "@crm/eventos";
import {
  type Conexion,
  type DatosPrecaucionExcluida,
  type DatosPrecaucionIncorporada,
  EVENTOS_DE_RED_FERROVIARIA,
  type PrecaucionVigente,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import type { Progresivas } from "../dominio/elementosEncima.ts";
import { type Numeraciones, numeracionesConocidas, numeracionesDe } from "../dominio/numeraciones.ts";
import {
  EVENTO_RESTRICCION_EXCLUIDA,
  EVENTO_RESTRICCION_INCLUIDA,
  type ExclusionDePrecaucion,
  kmDeLaPrecaucion,
  leerExclusion,
  leerInclusion,
  type Precaucion,
  seSuperponen,
  VERSION_DE_LAS_RESTRICCIONES,
} from "../dominio/precauciones.ts";
import type { ErrorDeCampo, FechaCivil } from "../dominio/vigencia.ts";
import { bloquearCapasDelRamal } from "./capas.ts";
import { type MotivoDeRechazo, registrarRechazo } from "./cierreDeCruce.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import { tramosDelRamal, ultimoTramoDelRamal } from "./tramos.ts";

/** Nombre del suscriptor (único en el sistema; cambiarlo reprocesa los eventos ya recibidos). */
export const PRECAUCIONES_DE_BOLETINES = "red-ferroviaria.precauciones-de-boletines";
const ACTOR = `sistema:${PRECAUCIONES_DE_BOLETINES}`;

export type ResultadoDeLaPrecaucion =
  | { resultado: "guardada" }
  | { resultado: "ya-estaba" }
  | { resultado: "rechazada"; motivo: MotivoDeRechazo }
  | { resultado: "no-aplica" };

type Trx = Transaction<TablasDeRedFerroviaria>;

async function rechazar(
  trx: Trx,
  evento: Evento,
  motivo: MotivoDeRechazo,
  errores: ErrorDeCampo[],
): Promise<ResultadoDeLaPrecaucion> {
  await registrarRechazo(trx, PRECAUCIONES_DE_BOLETINES, evento, motivo, errores);
  return { resultado: "rechazada", motivo };
}

const mismosDatos = <T extends object>(a: T, b: T) =>
  (Object.keys(a) as (keyof T)[]).every((campo) => a[campo] === b[campo]);

const repetido = (trx: Trx, evento: Evento) =>
  rechazar(trx, evento, "renglon-repetido", [
    { campo: "renglonId", mensaje: "Ese renglón ya llegó con otros datos: el que rige es el primero" },
  ]);

async function incluir(trx: Trx, evento: Evento, p: Precaucion): Promise<ResultadoDeLaPrecaucion> {
  const { rows: ramales } = await sql`
    select 1 from red.ramales where id = ${p.ramal} and linea = ${p.linea}`.execute(trx);
  if (ramales.length === 0) {
    return rechazar(trx, evento, "ramal-inexistente", [{ campo: "ramal", mensaje: "La línea no tiene ese ramal" }]);
  }
  // Con el candado de `cambiarProgresivas`: el corrimiento entra entero antes, y la precaución ya dice los km nuevos, o después.
  await bloquearCapasDelRamal(trx, p.ramal);
  const { rows: nuevas } = await sql`
    insert into red_ferroviaria.precauciones
           (renglon_id, boletin, linea, ramal, km_desde, km_hasta, tipo, velocidad, carga_por_eje, seccion, contacto,
            rige_desde, evento_id, ultimo_tramo_id)
    values (${p.renglonId}, ${p.boletin}, ${p.linea}, ${p.ramal}, ${p.kmDesde.toFixed(3)}::numeric,
            ${p.kmHasta.toFixed(3)}::numeric, ${p.tipo}, ${p.velocidad}::numeric,
            ${p.cargaPorEje}::numeric, ${p.seccion}, ${p.contacto}, ${p.rigeDesde}::timestamptz, ${evento.id},
            ${ultimoTramoDelRamal(p.ramal)})
    on conflict do nothing
    returning renglon_id`.execute(trx);
  if (nuevas.length === 0) {
    const { rows } = await sql<Omit<Precaucion, "rigeDesde"> & { rigeDesde: Date }>`
      select renglon_id as "renglonId", boletin, linea, ramal, km_desde::float8 as "kmDesde", km_hasta::float8 as "kmHasta",
             tipo, velocidad::float8 as velocidad, carga_por_eje::float8 as "cargaPorEje", seccion, contacto,
             rige_desde as "rigeDesde"
        from red_ferroviaria.precauciones where renglon_id = ${p.renglonId}`.execute(trx);
    const guardada = rows[0] && { ...rows[0], rigeDesde: rows[0].rigeDesde.toISOString() };
    return guardada && mismosDatos(p, guardada) ? { resultado: "ya-estaba" } : repetido(trx, evento);
  }
  await auditarSinTextos(trx, {
    ...{ de: "precaucion", actor: ACTOR, linea: p.linea },
    accion: "incorporar",
    recurso: `red-ferroviaria.precaucion/${p.renglonId}`,
    despues: p,
  });
  // Ley 25.326: el contacto no va en el evento.
  const { contacto: _contacto, ...datos } = p;
  await publicar(trx, {
    ...EVENTOS_DE_RED_FERROVIARIA.precaucionIncorporada,
    datos: datos satisfies DatosPrecaucionIncorporada,
  });
  return { resultado: "guardada" };
}

async function excluir(trx: Trx, evento: Evento, x: ExclusionDePrecaucion): Promise<ResultadoDeLaPrecaucion> {
  const { rows: nuevas } = await sql`
    insert into red_ferroviaria.exclusiones_de_precauciones (renglon_id, rige_desde, evento_id)
    values (${x.renglonId}, ${x.rigeDesde}::timestamptz, ${evento.id})
    on conflict do nothing
    returning renglon_id`.execute(trx);
  if (nuevas.length === 0) {
    const { rows } = await sql<{ rigeDesde: Date }>`
      select rige_desde as "rigeDesde" from red_ferroviaria.exclusiones_de_precauciones
       where renglon_id = ${x.renglonId}`.execute(trx);
    return rows[0]?.rigeDesde.toISOString() === x.rigeDesde ? { resultado: "ya-estaba" } : repetido(trx, evento);
  }
  await auditar<TablasDeRedFerroviaria>(trx, {
    actor: ACTOR,
    accion: "excluir",
    recurso: `red-ferroviaria.precaucion/${x.renglonId}`,
    despues: x,
  });
  await publicar(trx, {
    ...EVENTOS_DE_RED_FERROVIARIA.precaucionExcluida,
    datos: x satisfies DatosPrecaucionExcluida,
  });
  return { resultado: "guardada" };
}

/** Lo que hace el suscriptor con los dos eventos de boletines, en la transacción que recibe. */
export async function guardarPrecaucion(trxDelWorker: unknown, evento: Evento): Promise<ResultadoDeLaPrecaucion> {
  const trx = trxDelWorker as Trx;
  const esInclusion = evento.tipo === EVENTO_RESTRICCION_INCLUIDA;
  if (!esInclusion && evento.tipo !== EVENTO_RESTRICCION_EXCLUIDA) return { resultado: "no-aplica" };
  if (evento.version !== VERSION_DE_LAS_RESTRICCIONES) {
    const mensaje = `La red lee la versión ${VERSION_DE_LAS_RESTRICCIONES}`;
    return rechazar(trx, evento, "version-desconocida", [{ campo: "version", mensaje }]);
  }
  if (esInclusion) {
    const lectura = leerInclusion(evento.datos);
    return lectura.valido ? incluir(trx, evento, lectura.leido) : rechazar(trx, evento, "no-valida", lectura.errores);
  }
  const lectura = leerExclusion(evento.datos);
  return lectura.valido ? excluir(trx, evento, lectura.leido) : rechazar(trx, evento, "no-valida", lectura.errores);
}

type PrecaucionConContacto = PrecaucionVigente & { contacto: string | null };

/**
 * Las precauciones que rigen en algún momento de `fecha` (día civil argentino) y tocan esos km, por km. Con su `contacto`,
 * que es un dato de una persona: el puerto lo saca, y las rutas lo dan solo al concesionario.
 */
export async function precaucionesALaFecha(
  conexion: Conexion,
  { ramal, fecha, ...pedido }: { ramal: string; fecha: FechaCivil } & Progresivas,
): Promise<PrecaucionConContacto[]> {
  // Argentina usa UTC−3 todo el año.
  const empiezaElDia = sql`${`${fecha}T00:00:00-03:00`}::timestamptz`;
  const { rows } = await sql<
    Omit<PrecaucionConContacto, "rigeDesde" | "rigeHasta"> & {
      rigeDesde: Date;
      rigeHasta: Date | null;
      ultimoTramo: string;
    }
  >`
    select p.renglon_id as "renglonId", p.boletin, p.km_desde::float8 as "kmDesde", p.km_hasta::float8 as "kmHasta", p.tipo,
           p.velocidad::float8 as velocidad, p.carga_por_eje::float8 as "cargaPorEje", p.seccion, p.contacto,
           p.rige_desde as "rigeDesde", x.rige_desde as "rigeHasta", p.ultimo_tramo_id::text as "ultimoTramo"
      from red_ferroviaria.precauciones p
      left join red_ferroviaria.exclusiones_de_precauciones x on x.renglon_id = p.renglon_id
     where p.ramal = ${ramal}
       and p.rige_desde < ${empiezaElDia} + interval '1 day'
       and (x.rige_desde is null or (x.rige_desde > ${empiezaElDia} and x.rige_desde > p.rige_desde))
     order by p.renglon_id`.execute(conexion);
  if (rows.length === 0) return [];
  const tramos = await tramosDelRamal(conexion, ramal);
  const n = numeracionesDe(tramos);
  const conocidas = new Map<string, Numeraciones>();
  const deLaFecha = rows.flatMap(({ ultimoTramo, ...fila }) => {
    const conocida = conocidas.get(ultimoTramo) ?? numeracionesConocidas(tramos, ultimoTramo);
    conocidas.set(ultimoTramo, conocida);
    const p = {
      ...fila,
      rigeDesde: fila.rigeDesde.toISOString(),
      rigeHasta: fila.rigeHasta?.toISOString() ?? null,
    };
    return kmDeLaPrecaucion(n, p, fecha, conocida)
      .filter((km) => seSuperponen(km, pedido))
      .map((km) => ({ ...p, ...km }));
  });
  // Por los km de esa fecha, que no son los guardados si el tramo se corrió.
  const menor = ({ kmDesde, kmHasta }: Progresivas) => Math.min(kmDesde, kmHasta);
  return deLaFecha.sort((a, b) => menor(a) - menor(b));
}
