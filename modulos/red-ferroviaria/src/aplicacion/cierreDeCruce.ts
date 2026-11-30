// Baja del cruce irregular que cierra sucesos, por suscripción al evento (REQ-RED-014; SO-PE-001 V.3.3.4).
//
// ADR 0009 §3: red ferroviaria es maestro y no importa a sucesos. El suscriptor escucha
// `sucesos.cruce-irregular-cerrado` por su nombre, lo lee con su propio esquema (`dominio/cierreDeCruce.ts`) y da de
// baja el PaN con `darDeBajaPasoANivel` (que audita y publica `red-ferroviaria.paso-a-nivel-dado-de-baja`), en la
// transacción en que el worker marca la recepción. Deja la referencia del suceso en `bajas_por_cierre_de_cruce`.
//
// - Idempotente: la plataforma corre el handler una vez por evento (ADR 0003) y, además, un suceso da de baja un cruce
//   una sola vez: el mismo cierre en otro evento no hace nada.
// - Nunca tira el worker por un mensaje: lo que no valida o no se puede aplicar va a `mensajes_rechazados` con su
//   motivo y el handler termina bien. Un error de la base sí se propaga, para que el worker reintente.
import { type Kysely, sql, type Transaction } from "@crm/db";
import type { Evento } from "@crm/eventos";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { Conexion } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  bajaPorCierre,
  type CierreDeCruce,
  EVENTO_CRUCE_IRREGULAR_CERRADO,
  leerCierreDeCruce,
  VERSION_DEL_CIERRE_DE_CRUCE,
} from "../dominio/cierreDeCruce.ts";
import type { ErrorDeCampo } from "../dominio/vigencia.ts";
import { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
import { idDePaso, pasoParaCambiar } from "./condicionLegal.ts";

/** Nombre del suscriptor (único en el sistema; cambiarlo reprocesa los eventos ya recibidos). */
export const BAJA_POR_CIERRE_DE_CRUCE = "red-ferroviaria.baja-por-cierre-de-cruce";
/** Autor de la baja y de su auditoría. */
export const ACTOR_DE_BAJA_POR_CIERRE = `sistema:${BAJA_POR_CIERRE_DE_CRUCE}`;

export type MotivoDeRechazo =
  | "no-valida"
  | "version-desconocida"
  | "sin-cruce"
  | "cruce-inexistente"
  | "cruce-de-otro-ramal"
  | "baja-rechazada";

export type ResultadoDelCierre =
  | { resultado: "dado-de-baja"; pasoANivelId: string }
  | { resultado: "ya-aplicado" }
  | { resultado: "rechazado"; motivo: MotivoDeRechazo }
  | { resultado: "no-aplica" };

export type MensajeRechazado = {
  id: string;
  suscriptor: string;
  eventoId: string;
  tipo: string;
  version: number;
  motivo: MotivoDeRechazo;
  errores: ErrorDeCampo[];
  registradoEn: string;
};

type Trx = Transaction<TablasDeRedFerroviaria>;

async function rechazar(
  trx: Trx,
  evento: Evento,
  motivo: MotivoDeRechazo,
  errores: ErrorDeCampo[],
): Promise<ResultadoDelCierre> {
  await trx
    .insertInto("red_ferroviaria.mensajes_rechazados")
    .values({
      suscriptor: BAJA_POR_CIERRE_DE_CRUCE,
      evento_id: evento.id,
      tipo: evento.tipo,
      version: evento.version,
      motivo,
      errores: JSON.stringify(errores),
    })
    .onConflict((oc) => oc.columns(["suscriptor", "evento_id"]).doNothing())
    .execute();
  return { resultado: "rechazado", motivo };
}

/** Los errores de un ErrorDeDominio por campo; sin campos, su mensaje bajo `pasoANivelId`. */
const erroresDe = (error: ErrorDeDominio): ErrorDeCampo[] =>
  error.errores?.length ? error.errores : [{ campo: "pasoANivelId", mensaje: `${error.titulo}: ${error.message}` }];

/** Da de baja el PaN del cierre, dentro de un savepoint: si la red la rechaza, no queda nada escrito. */
async function aplicar(trx: Trx, evento: Evento, cierre: CierreDeCruce & { cruceId: string }, reloj: Reloj) {
  await sql`savepoint baja_por_cierre_de_cruce`.execute(trx);
  try {
    const pasoANivelId = idDePaso({ pasoANivelId: cierre.cruceId });
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: false });
    if (paso.linea !== cierre.linea || paso.ramal !== cierre.ramal) {
      await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
      return rechazar(trx, evento, "cruce-de-otro-ramal", [
        {
          campo: "cruceId",
          mensaje: `El paso a nivel ${pasoANivelId} está en ${paso.linea}/${paso.ramal} y el suceso en ${cierre.linea}/${cierre.ramal}`,
        },
      ]);
    }
    await darDeBajaPasoANivel(
      trx,
      { pasoANivelId, ...bajaPorCierre(cierre) },
      { actor: ACTOR_DE_BAJA_POR_CIERRE },
      reloj,
    );
    await trx
      .insertInto("red_ferroviaria.bajas_por_cierre_de_cruce")
      .values({
        suceso_id: cierre.sucesoId,
        suceso_numero: cierre.numero,
        acta_de_cierre: cierre.actaDeCierre,
        cerrado_en: cierre.cerradoEn,
        paso_a_nivel_id: pasoANivelId,
        evento_id: evento.id,
      })
      .execute();
    await sql`release savepoint baja_por_cierre_de_cruce`.execute(trx);
    return { resultado: "dado-de-baja", pasoANivelId } as const;
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
    return rechazar(trx, evento, error.estado === 404 ? "cruce-inexistente" : "baja-rechazada", erroresDe(error));
  }
}

/**
 * REQ-RED-014: lo que hace el suscriptor con `sucesos.cruce-irregular-cerrado`. Con la versión 1 válida y el PaN
 * identificado, en la línea y el ramal del suceso y sin baja, lo da de baja desde el día del cierre con el suceso y el
 * acta como acto y fundamento, conserva su historia y lo saca del listado de exposición. Cualquier otro caso queda en
 * `mensajes_rechazados` (una vez por evento) y el handler termina bien.
 */
export async function bajaPorCierreDeCruce(
  conexion: Transaction<object>,
  evento: Evento,
  reloj: Reloj = relojDelSistema,
): Promise<ResultadoDelCierre> {
  if (evento.tipo !== EVENTO_CRUCE_IRREGULAR_CERRADO) return { resultado: "no-aplica" };
  const trx = conexion as unknown as Trx;
  if (evento.version !== VERSION_DEL_CIERRE_DE_CRUCE) {
    return rechazar(trx, evento, "version-desconocida", [
      { campo: "version", mensaje: `Este suscriptor lee la versión ${VERSION_DEL_CIERRE_DE_CRUCE} del evento` },
    ]);
  }
  const lectura = leerCierreDeCruce(evento.datos);
  if (!lectura.valido) return rechazar(trx, evento, "no-valida", lectura.errores);
  const { cierre } = lectura;

  // Dos eventos del mismo suceso a la vez se ordenan: el segundo ve la baja del primero y no hace nada.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.cierre-de-cruce/${cierre.sucesoId}`}, 0))`.execute(
    trx,
  );
  const aplicada = await trx
    .selectFrom("red_ferroviaria.bajas_por_cierre_de_cruce")
    .select("id")
    .where("suceso_id", "=", cierre.sucesoId)
    .executeTakeFirst();
  if (aplicada) return { resultado: "ya-aplicado" };

  if (cierre.cruceId === null) {
    return rechazar(trx, evento, "sin-cruce", [
      {
        campo: "cruceId",
        mensaje: `Sucesos no identificó el paso a nivel del cierre (${cierre.ramal}, km ${cierre.km}): hay que darlo de baja a mano`,
      },
    ]);
  }
  return aplicar(trx, evento, { ...cierre, cruceId: cierre.cruceId }, reloj);
}

/** El registro de errores de los suscriptores del módulo, del más nuevo al más viejo; con `eventoId`, el de ese evento. */
export async function mensajesRechazados(
  conexion: Conexion,
  consulta: { eventoId?: string; limite?: number } = {},
): Promise<MensajeRechazado[]> {
  let consultaSql = (conexion as unknown as Kysely<TablasDeRedFerroviaria>)
    .selectFrom("red_ferroviaria.mensajes_rechazados")
    .select([
      sql<string>`id::text`.as("id"),
      "suscriptor",
      "evento_id",
      "tipo",
      "version",
      "motivo",
      "errores",
      "registrado_en",
    ])
    .orderBy("id", "desc")
    .limit(Math.min(Math.max(consulta.limite ?? 100, 1), 500));
  if (consulta.eventoId !== undefined) consultaSql = consultaSql.where("evento_id", "=", consulta.eventoId);
  const filas = await consultaSql.execute();
  return filas.map((f) => ({
    id: f.id,
    suscriptor: f.suscriptor,
    eventoId: f.evento_id,
    tipo: f.tipo,
    version: f.version,
    motivo: f.motivo as MotivoDeRechazo,
    errores: f.errores,
    registradoEn: f.registrado_en.toISOString(),
  }));
}
