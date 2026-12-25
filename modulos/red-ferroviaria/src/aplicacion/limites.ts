// Alta y lectura de los límites de la concesión (REQ-RED-007). El alta, en una sola transacción: lee la línea del
// ramal de `plataforma/red`, rechaza un límite que dejaría un tramo concesionado vigente cruzándolo, lo guarda, lo
// audita y publica `red-ferroviaria.limite-registrado`. La lectura recibe el ejecutor del llamador y la fecha explícita.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import { type Conexion, EVENTOS_DE_RED_FERROVIARIA, type LimiteDeLaConcesion } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { limiteDadoDeBaja } from "../dominio/bajaDeLimite.ts";
import {
  cruzaElLimite,
  type DatosDeLimite,
  type ExtensionDeLimite,
  type TipoDeLimite,
  tramoCruzaLimite,
  validarLimite,
} from "../dominio/limites.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import { traducirCruceDeLimite } from "./cruces.ts";
import { type ContextoDeEscritura, describir, tramosDelRamal } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

type FilaDeLimite = {
  id: string;
  linea: string;
  ramal: string;
  km: string;
  tipo: TipoDeLimite;
  fuente: string;
  descripcion: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
};

const aLimite = (f: FilaDeLimite): LimiteDeLaConcesion => ({
  limiteId: f.id,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  tipo: f.tipo,
  fuente: f.fuente,
  descripcion: f.descripcion,
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
});

/**
 * Registra un límite de la concesión. Rechaza un límite inválido (`limite-invalido`, 422), un ramal que no está en la
 * red (404), un límite que queda dentro de un tramo concesionado que rige a la vez (`tramo-cruza-limite`, 409) y un
 * segundo límite en el mismo punto a la vez (`limite-repetido`, 409). En un punto donde se dio de baja uno mal cargado
 * responde 409 `limite-dado-de-baja` hasta que se pida `volverACargar`: repetir la carga no lo resucita sin que nadie lo
 * note (T1-433). Pedido, queda auditado en el límite dado de baja. `reemplaza` es el límite que da de baja la misma
 * transacción: cargar el correcto en su lugar no es volver a cargarlo.
 */
export async function registrarLimite<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeLimite,
  contexto: ContextoDeEscritura,
  { volverACargar = false, reemplaza }: { volverACargar?: boolean; reemplaza?: string } = {},
): Promise<LimiteDeLaConcesion> {
  const limite = validarLimite(entrada);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", limite.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", limite.ramal);

    const ultimoDadoDeBaja = await dadoDeBajaEnEsePunto(trx, limite);
    const dadoDeBaja = ultimoDadoDeBaja === reemplaza ? undefined : ultimoDadoDeBaja;
    if (dadoDeBaja && !volverACargar) throw limiteDadoDeBaja(dadoDeBaja, limite);

    // REQ-RED-007: ningún tramo concesionado cruza un límite (también lo controla la base, con candado por ramal).
    const cruzado = (await tramosDelRamal(trx, limite.ramal)).find((t) => cruzaElLimite(t, limite));
    if (cruzado) {
      throw tramoCruzaLimite(`El km ${limite.km} queda dentro de ${describir(cruzado)}: un tramo no cruza un límite`);
    }

    let id: string;
    try {
      const fila = await trx
        .insertInto("red_ferroviaria.limites")
        .values({
          linea: ramal.linea,
          ramal: limite.ramal,
          km: limite.km.toFixed(3),
          tipo: limite.tipo,
          fuente: limite.fuente,
          descripcion: limite.descripcion,
          vigente_desde: limite.vigenteDesde,
          vigente_hasta: limite.vigenteHasta,
        })
        .returning(sql<string>`id::text`.as("id"))
        .executeTakeFirstOrThrow();
      id = fila.id;
    } catch (error) {
      if ((error as { code?: unknown }).code === "23P01") {
        throw new ErrorDeDominio({
          codigo: "limite-repetido",
          titulo: "Ya hay un límite en ese punto",
          estado: 409,
          detalle: `El ramal ${limite.ramal} ya tiene un límite en el km ${limite.km} que rige a la vez`,
        });
      }
      throw traducirCruceDeLimite(error);
    }

    const registrado: LimiteDeLaConcesion = { limiteId: id, linea: ramal.linea, ...limite };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.limite/${id}`,
      despues: registrado,
    });
    if (dadoDeBaja) {
      await auditar<Tablas>(trx, {
        actor: contexto.actor,
        accion: "volver-a-cargar-limite-dado-de-baja",
        recurso: `red-ferroviaria.limite/${dadoDeBaja}`,
        despues: registrado,
      });
    }
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.limiteRegistrado, datos: registrado });
    return registrado;
  });
}

/**
 * El último límite que se dio de baja en el punto del que se carga, si ahí no hay ninguno que valga a la vez que él. Uno que
 * vale en otras fechas no cuenta: el dado de baja volvería sin aviso.
 */
async function dadoDeBajaEnEsePunto(
  trx: Conexion,
  { ramal, km, vigenteDesde, vigenteHasta }: ExtensionDeLimite,
): Promise<string | undefined> {
  const { rows } = await sql<{ id: string }>`
    select l.id::text as id from red_ferroviaria.limites l
     where l.ramal = ${ramal} and l.km = ${km.toFixed(3)}::numeric and l.baja_cambio_id is not null
       and not exists (select 1 from red_ferroviaria.limites v
                        where v.ramal = l.ramal and v.km = l.km and v.baja_cambio_id is null
                          and daterange(v.vigente_desde, v.vigente_hasta)
                            && daterange(${vigenteDesde}::date, ${vigenteHasta}::date))
     order by l.baja_cambio_id desc limit 1`.execute(trx);
  return rows[0]?.id;
}

/** Los límites cargados en un punto, también los dados de baja, con su marca. */
export async function limitesEnElPunto(
  trx: Conexion,
  { ramal, km }: { ramal: string; km: number },
): Promise<{ limite: LimiteDeLaConcesion; dadoDeBaja: boolean }[]> {
  const { rows } = await sql<FilaDeLimite & { dado_de_baja: boolean }>`
    select id::text as id, linea, ramal, km::text as km, tipo, fuente, descripcion,
           vigente_desde::text as vigente_desde, vigente_hasta::text as vigente_hasta,
           baja_cambio_id is not null as dado_de_baja
      from red_ferroviaria.limites
     where ramal = ${ramal} and km = ${km.toFixed(3)}::numeric
     order by vigente_desde, id`.execute(trx);
  return rows.map((f) => ({ limite: aLimite(f), dadoDeBaja: f.dado_de_baja }));
}

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/**
 * Los límites que rigen en `fecha` (de un ramal o de toda la red), por ramal y km (REQ-RED-007). Uno dado de baja por mal
 * cargado no sale a ninguna fecha, tampoco anterior a la baja (T1-433).
 */
export async function limitesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string },
): Promise<LimiteDeLaConcesion[]> {
  if (!esFechaCivil(consulta.fecha)) throw fechaInvalida();
  const delRamal = consulta.ramal === undefined ? sql`true` : sql`ramal = ${consulta.ramal}`;
  const { rows } = await sql<FilaDeLimite>`
    select id::text as id, linea, ramal, km::text as km, tipo, fuente, descripcion,
           vigente_desde::text as vigente_desde, vigente_hasta::text as vigente_hasta
      from red_ferroviaria.limites
     where ${delRamal} and baja_cambio_id is null and daterange(vigente_desde, vigente_hasta) @> ${consulta.fecha}::date
     order by ramal, km, id`.execute(conexion);
  return rows.map(aLimite);
}
