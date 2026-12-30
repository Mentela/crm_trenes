// Alta de un tramo concesionado (REQ-RED-001). En una sola transacción: lee la línea del ramal de `plataforma/red`,
// rechaza un tramo sin origen, superpuesto o que cruza un límite de la concesión, lo guarda, lo audita y publica
// `red-ferroviaria.tramo-registrado`. Si recibe la transacción de otro caso de uso la reusa (`enTransaccion`): todo
// se confirma o se revierte junto.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import { type Conexion, EVENTOS_DE_RED_FERROVIARIA, type TramoConcesionado } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  buscarSuperpuesto,
  type DatosDeTramo,
  type ExtensionDeTramo,
  type Tramo,
  tramoInvalido,
  tramoSuperpuesto,
  validarTramo,
} from "../dominio/tramos.ts";
import { rechazarCruceDeLimite, traducirCruceDeLimite } from "./cruces.ts";

/** Quién escribe: `usuario:<id>`, `sistema:<proceso>` (lo que queda en la auditoría). */
export type ContextoDeEscritura = { actor: string };

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

type FilaDeTramo = {
  id: string;
  tramo_id: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  vigente_desde: string;
  vigente_hasta: string | null;
};

/**
 * Tramos del ramal, rijan o no hoy, para buscar superposiciones con el dominio. Cada versión lleva el id de su tramo. Los
 * dados de baja por mal incorporados no cuentan (T1-497).
 */
export async function tramosDelRamal(
  trx: Conexion,
  ramal: string,
): Promise<(ExtensionDeTramo & { id: string; tramoId: string })[]> {
  const { rows } = await sql<FilaDeTramo>`
    select id::text as id, tramo_id::text as tramo_id, ramal, km_desde::text as km_desde, km_hasta::text as km_hasta,
           vigente_desde::text as vigente_desde, vigente_hasta::text as vigente_hasta
      from red_ferroviaria.tramos
     where ramal = ${ramal} and baja_cambio_id is null
     order by id`.execute(trx);
  return rows.map((fila) => ({
    id: fila.id,
    tramoId: fila.tramo_id,
    ramal: fila.ramal,
    kmDesde: Number(fila.km_desde),
    kmHasta: Number(fila.km_hasta),
    vigenteDesde: fila.vigente_desde,
    vigenteHasta: fila.vigente_hasta,
  }));
}

/**
 * La última versión de tramo registrada en el ramal: se guarda con lo que dice sus km, para saber qué progresivas se conocían
 * (`numeracionesConocidas`; técnico 24.1.3). 0 si no hay ninguna.
 */
export const ultimoTramoDelRamal = (ramal: string) => sql<string>`(
  select coalesce(max(u.id), 0) from red_ferroviaria.tramos u where u.ramal = ${ramal})`;

export const describir = (t: ExtensionDeTramo & { id: string }) =>
  `el tramo ${t.id} del ramal ${t.ramal} (km ${t.kmDesde} a ${t.kmHasta}, vigente desde el ${t.vigenteDesde}` +
  `${t.vigenteHasta ? ` hasta el ${t.vigenteHasta}` : ""})`;

/**
 * Registra un tramo concesionado de un ramal con su origen y su vigencia. Rechaza un tramo sin origen o con un origen
 * del anexo I de otra línea (`tramo-invalido`, 422), uno que se superpone con otro del mismo ramal que rige a la vez
 * (`tramo-superpuesto`, 409; también si otra alta lo gana en paralelo) y un ramal que no está en la red (404).
 */
export async function registrarTramo<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeTramo,
  contexto: ContextoDeEscritura,
): Promise<TramoConcesionado> {
  const tramo = validarTramo(entrada);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", tramo.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", tramo.ramal);
    // PBCP de cada línea, anexo 1: el listado de ramales de una línea está en el PBCP de esa línea.
    if (tramo.origen.tipo === "anexo-i" && tramo.origen.linea !== ramal.linea) {
      throw tramoInvalido([
        {
          campo: "origen.linea",
          mensaje: `El ramal ${tramo.ramal} es de la línea ${ramal.linea}: su origen es el anexo I del PBCP de esa línea`,
        },
      ]);
    }

    const superpuesto = buscarSuperpuesto(await tramosDelRamal(trx, tramo.ramal), tramo);
    if (superpuesto) throw tramoSuperpuesto(`Se superpone con ${describir(superpuesto)}`);
    // REQ-RED-007: ningún tramo concesionado cruza un límite de la concesión.
    await rechazarCruceDeLimite(trx, tramo);

    const id = await insertar(trx, ramal.linea, tramo);
    const registrado: TramoConcesionado = { tramoId: id, linea: ramal.linea, ...tramo };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.tramo/${id}`,
      despues: registrado,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.tramoRegistrado, datos: registrado });
    return registrado;
  });
}

async function insertar(trx: Transaction<Tablas>, linea: string, tramo: Tramo): Promise<string> {
  const { origen } = tramo;
  try {
    const fila = await trx
      .insertInto("red_ferroviaria.tramos")
      .values({
        linea,
        ramal: tramo.ramal,
        km_desde: tramo.kmDesde.toFixed(3),
        km_hasta: tramo.kmHasta.toFixed(3),
        origen_tipo: origen.tipo,
        origen_linea: origen.tipo === "anexo-i" ? origen.linea : null,
        origen_pagina: origen.tipo === "anexo-i" ? origen.pagina : null,
        origen_fila: origen.tipo === "anexo-i" ? origen.fila : null,
        origen_acto: origen.tipo === "acto-de-afectacion" ? origen.acto : null,
        origen_fecha: origen.tipo === "acto-de-afectacion" ? origen.fecha : null,
        vigente_desde: tramo.vigenteDesde,
        vigente_hasta: tramo.vigenteHasta,
      })
      .returning(sql<string>`id::text`.as("id"))
      .executeTakeFirstOrThrow();
    return fila.id;
  } catch (error) {
    // Otra alta del mismo ramal confirmó primero un tramo que se superpone: lo detecta la exclusión de la base.
    if ((error as { code?: unknown }).code === "23P01") {
      throw tramoSuperpuesto(`Se superpone con otro tramo del ramal ${tramo.ramal} cargado al mismo tiempo`);
    }
    throw traducirCruceDeLimite(error);
  }
}
