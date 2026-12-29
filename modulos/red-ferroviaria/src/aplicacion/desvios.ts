// Desvíos particulares (REQ-RED-012; técnico 5.5.1 inc. 7 y 8). La habilitación y la baja siguen el patrón de
// vigencia (REQ-RED-033) con el acto obligatorio: cada una es un cambio de `cambios` con el recurso
// `desvio-particular/<id>` (tipos `habilitacion` y `baja`). El alta, en una sola transacción: lee la línea del ramal
// del empalme, guarda el desvío y su cambio de habilitación, lo audita y publica
// `red-ferroviaria.desvio-particular-registrado`; la baja le pone `vigente_hasta` una sola vez (lo controla también la
// base), con su cambio, y publica `red-ferroviaria.desvio-particular-dado-de-baja`. La publicación de los desvíos
// habilitados es de WEB: acá está la consulta a una fecha que va a usar.
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type CambioConVigencia,
  type Conexion,
  type DatosDesvioParticularDadoDeBaja,
  type DatosDesvioParticularRegistrado,
  type DesvioParticular,
  EVENTOS_DE_RED_FERROVIARIA,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { type DatosDeDesvio, desviosHabilitadosEn, validarDesvio } from "../dominio/puntos.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { fechaInvalida } from "./puntos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

const RE_ID = /^\d{1,18}$/;
const recurso = (desvioId: string) => `desvio-particular/${desvioId}`;

/** El desvío con su baja. */
export type DesvioDadoDeBaja = DesvioParticular & Pick<DatosDesvioParticularDadoDeBaja, "baja" | "vigenteHasta">;

/** Ley 25.326: el titular puede ser una persona y la descripción, nombrarla; el evento lleva el id del desvío. */
const paraElEvento = <D extends DesvioParticular>({ titular: _titular, descripcion: _descripcion, ...desvio }: D) =>
  desvio;

/**
 * Registra un desvío particular habilitado desde `vigenteDesde` (o la fecha del acto de habilitación). Rechaza un
 * desvío inválido (`desvio-invalido`, 422), un acto de habilitación inválido o que falta (`cambio-invalido`, 422) y un
 * ramal que no está en la red (404).
 */
export async function registrarDesvioParticular<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeDesvio & DatosDelCambio,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<DesvioParticular> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const desvio = validarDesvio(entrada);
  // Técnico 5.5.1 inc. 7 y 8: el desvío rige desde su habilitación, que es un acto con su fecha.
  const habilitacion = validarCambio(entrada, { autor: contexto.actor, hoy, exigirActo: true });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", desvio.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", desvio.ramal);
    const { id: desvioId } = await trx
      .insertInto("red_ferroviaria.desvios_particulares")
      .values({
        linea: ramal.linea,
        ramal: desvio.ramal,
        km: desvio.km.toFixed(3),
        titular: desvio.titular,
        descripcion: desvio.descripcion,
        vigente_desde: habilitacion.vigenteDesde,
        vigente_hasta: null,
      })
      .returning(sql<string>`id::text`.as("id"))
      .executeTakeFirstOrThrow();
    await insertarCambio(trx, recurso(desvioId), "habilitacion", habilitacion);

    const registrado: DesvioParticular = {
      desvioId,
      linea: ramal.linea,
      ...desvio,
      vigenteDesde: habilitacion.vigenteDesde,
      vigenteHasta: null,
      habilitacion,
      baja: null,
    };
    await auditarSinTextos(trx, {
      de: "desvio",
      linea: ramal.linea,
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.${recurso(desvioId)}`,
      despues: registrado,
    });
    const datos: DatosDesvioParticularRegistrado = paraElEvento(registrado);
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.desvioParticularRegistrado, datos });
    return registrado;
  });
}

/**
 * Da de baja un desvío particular desde `vigenteDesde` (o la fecha del acto de baja). Rechaza un desvío que no existe
 * (404), un acto inválido o que falta, una baja que no es posterior a la habilitación o sobre un desvío que ya la tiene
 * (`cambio-invalido`, 422).
 */
export async function darDeBajaDesvioParticular<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { desvioId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<DesvioDadoDeBaja> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const desvioId = String(entrada?.desvioId ?? "");
  if (!RE_ID.test(desvioId)) throw noEncontrado("Desvío particular", desvioId);
  const baja = validarCambio(entrada, { autor: contexto.actor, hoy, exigirActo: true });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const [desvio] = await leer(trx, sql<boolean>`d.id = ${desvioId}::bigint`, true);
    if (!desvio) throw noEncontrado("Desvío particular", desvioId);
    if (desvio.vigenteHasta !== null) {
      throw cambioInvalido([{ campo: "desvioId", mensaje: `El desvío ya tiene su baja (${desvio.vigenteHasta})` }]);
    }
    if (baja.vigenteDesde <= desvio.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `La baja tiene que ser posterior a la habilitación del desvío (${desvio.vigenteDesde})`,
        },
      ]);
    }
    await insertarCambio(trx, recurso(desvioId), "baja", baja);
    await trx
      .updateTable("red_ferroviaria.desvios_particulares")
      .set({ vigente_hasta: baja.vigenteDesde })
      .where("id", "=", desvioId)
      .execute();
    const conBaja: DesvioDadoDeBaja = { ...desvio, vigenteHasta: baja.vigenteDesde, baja };
    await auditarSinTextos(trx, {
      de: "desvio",
      linea: desvio.linea,
      actor: contexto.actor,
      accion: "dar-de-baja-desvio-particular",
      recurso: `red-ferroviaria.${recurso(desvioId)}`,
      antes: desvio,
      despues: conBaja,
    });
    const datos: DatosDesvioParticularDadoDeBaja = paraElEvento(conBaja);
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.desvioParticularDadoDeBaja, datos });
    return conBaja;
  });
}

/**
 * «Desvíos particulares habilitados a una fecha» (REQ-RED-012): los que rigen ese día (habilitación inclusive, baja
 * exclusive), de una línea o un ramal, por ramal y km del empalme. Rechaza una fecha inválida (`ubicacion-invalida`,
 * 400).
 */
export async function desviosParticularesHabilitados(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; ramal?: string },
): Promise<DesvioParticular[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const condiciones: RawBuilder<boolean>[] = [
    sql<boolean>`daterange(d.vigente_desde, d.vigente_hasta) @> ${consulta.fecha}::date`,
  ];
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`d.linea = ${consulta.linea}`);
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`d.ramal = ${consulta.ramal}`);
  // La base filtra con su índice; el dominio fija la regla de la vigencia.
  return desviosHabilitadosEn(await leer(conexion, sql.join(condiciones, sql` and `)), consulta.fecha);
}

type FilaDeDesvio = {
  id: string;
  linea: string;
  ramal: string;
  km: string;
  titular: string;
  descripcion: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambios: {
    tipo: string;
    vigenteDesde: string;
    acto: string | null;
    actoFecha: string | null;
    fundamento: string | null;
    autor: string;
    retroactivo: boolean;
  }[];
};

/** Los desvíos que cumplen `donde` (alias `d`), con su habilitación y su baja, por ramal, km e id. */
async function leer(conexion: Conexion, donde: RawBuilder<boolean>, bloquear = false): Promise<DesvioParticular[]> {
  const { rows } = await sql<FilaDeDesvio>`
    select d.id::text as id, d.linea, d.ramal, d.km::text as km, d.titular, d.descripcion,
           d.vigente_desde::text as vigente_desde, d.vigente_hasta::text as vigente_hasta,
           (select coalesce(json_agg(json_build_object('tipo', c.tipo, 'vigenteDesde', c.vigente_desde::text,
                     'acto', c.acto, 'actoFecha', c.acto_fecha::text, 'fundamento', c.fundamento, 'autor', c.autor,
                     'retroactivo', c.retroactivo) order by c.id), '[]'::json)
              from red_ferroviaria.cambios c
             where c.recurso = 'desvio-particular/' || d.id::text) as cambios
      from red_ferroviaria.desvios_particulares d
     where ${donde}
     order by d.ramal, d.km, d.id
     ${bloquear ? sql`for update of d` : sql``}`.execute(conexion);
  return rows.map((f) => {
    const cambio = (tipo: string): CambioConVigencia | null => {
      const c = f.cambios.find((x) => x.tipo === tipo);
      if (!c) return null;
      const { tipo: _tipo, ...resto } = c;
      return resto;
    };
    return {
      desvioId: f.id,
      linea: f.linea,
      ramal: f.ramal,
      km: Number(f.km),
      titular: f.titular,
      descripcion: f.descripcion,
      vigenteDesde: f.vigente_desde,
      vigenteHasta: f.vigente_hasta,
      habilitacion: cambio("habilitacion") as CambioConVigencia,
      baja: cambio("baja"),
    };
  });
}
