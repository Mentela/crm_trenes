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
// - Un `ErrorDeDominio` de estado 500 o más no rechaza el mensaje: dice que ahora no se pudo (la auditoría ocupada, 503).
//   También se propaga: sin el reintento, el cruce cerrado seguiría figurando abierto (T1-645).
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
import { cambioInvalido, type ErrorDeCampo, type FechaCivil } from "../dominio/vigencia.ts";
import { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
import { condicionesALaFecha, idDePaso, pasoParaCambiar } from "./condicionLegal.ts";
import { pasosConSusDatos } from "./pasosANivel.ts";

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
  | "cruce-en-otro-km"
  | "cruce-no-irregular"
  | "baja-rechazada"
  // De las precauciones de boletines (T2-01).
  | "ramal-inexistente"
  | "renglon-repetido";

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

/** Deja un evento que un suscriptor del módulo no pudo aplicar en `mensajes_rechazados`, una sola vez, sin sus datos. */
export async function registrarRechazo(
  trx: Trx,
  suscriptor: string,
  evento: Evento,
  motivo: MotivoDeRechazo,
  errores: ErrorDeCampo[],
): Promise<void> {
  await trx
    .insertInto("red_ferroviaria.mensajes_rechazados")
    .values({
      suscriptor,
      evento_id: evento.id,
      tipo: evento.tipo,
      version: evento.version,
      motivo,
      errores: JSON.stringify(errores),
    })
    .onConflict((oc) => oc.columns(["suscriptor", "evento_id"]).doNothing())
    .execute();
}

async function rechazar(
  trx: Trx,
  evento: Evento,
  motivo: MotivoDeRechazo,
  errores: ErrorDeCampo[],
): Promise<ResultadoDelCierre> {
  await registrarRechazo(trx, BAJA_POR_CIERRE_DE_CRUCE, evento, motivo, errores);
  return { resultado: "rechazado", motivo };
}

/** Igualdad exacta de km: el maestro guarda `numeric(9, 3)`; un km del suceso con más decimales no coincide. */
const mismoKm = (kmDelPaso: number, kmDelSuceso: number) => kmDelPaso === kmDelSuceso;

/** El día del cierre en Argentina: desde ahí rige la baja y a ese día se mira la condición legal del cruce. */
const diaDelCierre = (cierre: CierreDeCruce): FechaCivil => bajaPorCierre(cierre).vigenteDesde;

/**
 * Sin `cruceId`, sucesos dice que vale el ramal y km (su SPEC.md): los PaN sin baja de esa línea y ramal en ese mismo
 * km exacto (no cercano), con la condición legal que rige el día del cierre. Solo se toma uno no autorizado, y si hay
 * exactamente uno.
 */
async function pasosEnElKm(trx: Trx, cierre: CierreDeCruce): Promise<{ id: string; condicion: string | null }[]> {
  const { rows } = await sql<{ id: string }>`
    select p.id::text as id
      from ${pasosConSusDatos(
        sql`${diaDelCierre(cierre)}`,
        sql<boolean>`b.linea = ${cierre.linea} and b.ramal = ${cierre.ramal}`,
      )} p
     where p.km = ${String(cierre.km)}::numeric
       and p.vigente_hasta is null
     order by p.id`.execute(trx);
  const ids = rows.map((p) => p.id);
  const condiciones = await condicionesALaFecha(trx, ids, diaDelCierre(cierre));
  return ids.map((id) => ({ id, condicion: condiciones.get(id)?.condicion ?? null }));
}

/** Los errores de un ErrorDeDominio por campo; sin campos, su mensaje bajo `pasoANivelId`. */
const erroresDe = (error: ErrorDeDominio): ErrorDeCampo[] =>
  error.errores?.length ? error.errores : [{ campo: "pasoANivelId", mensaje: `${error.titulo}: ${error.message}` }];

/**
 * Da de baja el PaN del cierre, dentro de un savepoint: si la red la rechaza, no queda nada escrito. El PaN tiene que
 * estar en la línea, el ramal y el km del suceso: `cruceId` es un texto que sucesos no valida contra la red, y sin este
 * control quien escribe un suceso podría dar de baja cualquier PaN del maestro.
 */
async function aplicar(trx: Trx, evento: Evento, cierre: CierreDeCruce, cruceId: string, reloj: Reloj) {
  await sql`savepoint baja_por_cierre_de_cruce`.execute(trx);
  try {
    const pasoANivelId = idDePaso({ pasoANivelId: cruceId });
    // El km es el que regía el día del cierre, el mismo que sucesos comparó antes de publicar.
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: false, fecha: diaDelCierre(cierre) });
    if (paso.linea !== cierre.linea || paso.ramal !== cierre.ramal) {
      await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
      return rechazar(trx, evento, "cruce-de-otro-ramal", [
        {
          campo: "cruceId",
          mensaje: `El paso a nivel ${pasoANivelId} está en ${paso.linea}/${paso.ramal} y el suceso en ${cierre.linea}/${cierre.ramal}`,
        },
      ]);
    }
    // Sin artículo que fije una tolerancia, la opción conservadora: el km tiene que ser el mismo (la precisión del
    // maestro, al metro); cualquier diferencia va a revisión manual. Pendiente de validar con el asesor.
    if (!mismoKm(paso.km, cierre.km)) {
      await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
      return rechazar(trx, evento, "cruce-en-otro-km", [
        {
          campo: "km",
          mensaje: `El paso a nivel ${pasoANivelId} está en el km ${paso.km} y el suceso en el km ${cierre.km}: hay que revisarlo a mano`,
        },
      ]);
    }
    // SO-PE-001 V.3.3.4: lo que se cierra es un cruce irregular (no autorizado). Un PaN autorizado, o sin condición
    // registrada el día del cierre, no se da de baja por un suceso: quien escribe sucesos no tiene permiso sobre el
    // maestro de red. Va a revisión manual. Uno que ya tiene su baja sigue de largo y lo rechaza la baja.
    if (paso.vigenteHasta === null) {
      const dia = diaDelCierre(cierre);
      const condicion = (await condicionesALaFecha(trx, [pasoANivelId], dia)).get(pasoANivelId)?.condicion;
      if (condicion !== "no-autorizado") {
        await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
        return rechazar(trx, evento, "cruce-no-irregular", [
          {
            campo: "cruceId",
            mensaje: `El paso a nivel ${pasoANivelId} está ${condicion ?? "sin dato de condición legal"} el ${dia}: la baja automática es solo para un cruce no autorizado; hay que revisarlo a mano`,
          },
        ]);
      }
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
    // SO-PE-001 V.3.3.4: el cruce ya se cerró. Solo un 4xx es un rechazo; con lo demás el evento se reintenta (ADR 0003).
    if (!(error instanceof ErrorDeDominio) || error.estado >= 500) throw error;
    await sql`rollback to savepoint baja_por_cierre_de_cruce`.execute(trx);
    return rechazar(trx, evento, error.estado === 404 ? "cruce-inexistente" : "baja-rechazada", erroresDe(error));
  }
}

/**
 * REQ-RED-014: lo que hace el suscriptor con `sucesos.cruce-irregular-cerrado`. Con la versión 1 válida y el PaN
 * identificado (por `cruceId` o, sin él, el único no autorizado sin baja en el ramal y km del suceso), en la línea, el
 * ramal y el km del suceso, sin baja y no autorizado el día del cierre (cruce irregular), lo da de baja desde el día del cierre con el suceso y el
 * acta como acto y fundamento, conserva su historia y lo saca del listado de exposición. Cualquier otro caso queda en
 * `mensajes_rechazados` (una vez por evento) y el handler termina bien. Si no se pudo por algo que pasa (la base, o un
 * `ErrorDeDominio` de 500 o más), falla sin dejar nada y el evento se reintenta.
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

  if (cierre.cruceId !== null) return aplicar(trx, evento, cierre, cierre.cruceId, reloj);

  const enElKm = await pasosEnElKm(trx, cierre);
  const candidatos = enElKm.filter((p) => p.condicion === "no-autorizado").map((p) => p.id);
  if (candidatos.length === 1) return aplicar(trx, evento, cierre, candidatos[0] as string, reloj);
  const donde = `${cierre.linea}/${cierre.ramal} km ${cierre.km}`;
  return rechazar(trx, evento, "sin-cruce", [
    {
      campo: "cruceId",
      mensaje:
        enElKm.length === 0
          ? `Sucesos no identificó el paso a nivel del cierre y no hay ninguno sin baja en ${donde}: hay que darlo de baja a mano`
          : candidatos.length === 0
            ? `Sucesos no identificó el paso a nivel del cierre y hay ${enElKm.length} sin baja en ${donde} (${enElKm.map((p) => p.id).join(", ")}), ninguno no autorizado el ${diaDelCierre(cierre)}: hay que revisarlo a mano`
            : `Sucesos no identificó el paso a nivel del cierre y hay ${candidatos.length} no autorizados sin baja en ${donde} (${candidatos.join(", ")}): hay que darlo de baja a mano`,
    },
  ]);
}

/**
 * El registro de errores de los suscriptores del módulo, del más nuevo al más viejo; con `eventoId`, el de ese evento.
 * Hasta 500 por página: con `antesDe` (el `id` del último de la página anterior) sigue con los más viejos.
 */
export async function mensajesRechazados(
  conexion: Conexion,
  consulta: { eventoId?: string; limite?: number; antesDe?: string } = {},
): Promise<MensajeRechazado[]> {
  if (consulta.antesDe !== undefined && !/^\d{1,18}$/.test(consulta.antesDe)) {
    throw cambioInvalido([{ campo: "antesDe", mensaje: "El id de un mensaje rechazado (entero positivo)" }]);
  }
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
    // Por el id numérico de la tabla: el `id` de la salida es texto y ordenaría "9" antes que "10".
    .orderBy("red_ferroviaria.mensajes_rechazados.id", "desc")
    .limit(Math.min(Math.max(consulta.limite ?? 100, 1), 500));
  if (consulta.eventoId !== undefined) consultaSql = consultaSql.where("evento_id", "=", consulta.eventoId);
  if (consulta.antesDe !== undefined)
    consultaSql = consultaSql.where("red_ferroviaria.mensajes_rechazados.id", "<", consulta.antesDe);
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
