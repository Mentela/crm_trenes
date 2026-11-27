// Alta y lectura de la jurisdicción de la red (REQ-RED-020). El alta, en una sola transacción: lee la línea del ramal
// de `plataforma/red`, rechaza un segmento que se superpone con otro vigente del ramal (dos provincias para el mismo
// km), lo guarda, lo audita y publica `red-ferroviaria.jurisdiccion-registrada`. Las lecturas reciben el ejecutor del
// llamador y la fecha explícita; los km concesionados sin provincia se listan como huecos.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import { type Conexion, EVENTOS_DE_RED_FERROVIARIA, type JurisdiccionDeLaRed } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  buscarJurisdiccionSuperpuesta,
  type CodigoDeProvincia,
  type DatosDeJurisdiccion,
  type HuecoDeJurisdiccion,
  huecosDeJurisdiccion as huecos,
  jurisdiccionSuperpuesta,
  PROVINCIAS,
  validarJurisdiccion,
} from "../dominio/jurisdiccion.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

type FilaDeJurisdiccion = {
  id: string;
  linea: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  provincia: CodigoDeProvincia;
  departamento: string | null;
  municipio: string | null;
  fuente: string;
  vigente_desde: string;
  vigente_hasta: string | null;
};

const aJurisdiccion = (f: FilaDeJurisdiccion): JurisdiccionDeLaRed => ({
  jurisdiccionId: f.id,
  linea: f.linea,
  ramal: f.ramal,
  kmDesde: Number(f.km_desde),
  kmHasta: Number(f.km_hasta),
  provincia: { codigo: f.provincia, nombre: PROVINCIAS[f.provincia] ?? f.provincia },
  departamento: f.departamento,
  municipio: f.municipio,
  fuente: f.fuente,
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
});

async function leer(conexion: Conexion, donde: RawBuilder<boolean>): Promise<JurisdiccionDeLaRed[]> {
  const { rows } = await sql<FilaDeJurisdiccion>`
    select id::text as id, linea, ramal, km_desde::text as km_desde, km_hasta::text as km_hasta, provincia,
           departamento, municipio, fuente, vigente_desde::text as vigente_desde, vigente_hasta::text as vigente_hasta
      from red_ferroviaria.jurisdicciones
     where ${donde}
     order by ramal, least(km_desde, km_hasta), vigente_desde, id`.execute(conexion);
  return rows.map(aJurisdiccion);
}

const describir = (j: JurisdiccionDeLaRed) =>
  `${j.provincia.nombre} en el ramal ${j.ramal} (km ${j.kmDesde} a ${j.kmHasta}, vigente desde el ${j.vigenteDesde}` +
  `${j.vigenteHasta ? ` hasta el ${j.vigenteHasta}` : ""})`;

/**
 * Registra un segmento de jurisdicción. Rechaza uno inválido (`jurisdiccion-invalida`, 422), un ramal que no está en la
 * red (404) y uno que comparte km con otro vigente del ramal a la vez (`jurisdiccion-superpuesta`, 409; también si otra
 * alta lo gana en paralelo).
 */
export async function registrarJurisdiccion<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeJurisdiccion,
  contexto: ContextoDeEscritura,
): Promise<JurisdiccionDeLaRed> {
  const segmento = validarJurisdiccion(entrada);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx
      .selectFrom("red.ramales")
      .select("linea")
      .where("id", "=", segmento.ramal)
      .executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", segmento.ramal);

    // REQ-RED-020: cada km cae en una sola provincia.
    const superpuesta = buscarJurisdiccionSuperpuesta(
      await leer(trx, sql<boolean>`ramal = ${segmento.ramal}`),
      segmento,
    );
    if (superpuesta) throw jurisdiccionSuperpuesta(`Ese km ya está en ${describir(superpuesta)}`);

    let id: string;
    try {
      const fila = await trx
        .insertInto("red_ferroviaria.jurisdicciones")
        .values({
          linea: ramal.linea,
          ramal: segmento.ramal,
          km_desde: segmento.kmDesde.toFixed(3),
          km_hasta: segmento.kmHasta.toFixed(3),
          provincia: segmento.provincia,
          departamento: segmento.departamento,
          municipio: segmento.municipio,
          fuente: segmento.fuente,
          vigente_desde: segmento.vigenteDesde,
          vigente_hasta: segmento.vigenteHasta,
        })
        .returning(sql<string>`id::text`.as("id"))
        .executeTakeFirstOrThrow();
      id = fila.id;
    } catch (error) {
      if ((error as { code?: unknown }).code === "23P01") {
        throw jurisdiccionSuperpuesta(
          `Se superpone con otra jurisdicción del ramal ${segmento.ramal} cargada al mismo tiempo`,
        );
      }
      throw error;
    }

    const registrada: JurisdiccionDeLaRed = {
      jurisdiccionId: id,
      linea: ramal.linea,
      ...segmento,
      provincia: { codigo: segmento.provincia, nombre: PROVINCIAS[segmento.provincia] },
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.jurisdiccion/${id}`,
      despues: registrada,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.jurisdiccionRegistrada, datos: registrada });
    return registrada;
  });
}

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/** Los segmentos de jurisdicción que rigen en `fecha` (de un ramal o de toda la red), por ramal y km (REQ-RED-020). */
export function jurisdiccionesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string },
): Promise<JurisdiccionDeLaRed[]> {
  if (!esFechaCivil(consulta.fecha)) throw fechaInvalida();
  const delRamal = consulta.ramal === undefined ? sql`true` : sql`ramal = ${consulta.ramal}`;
  return leer(
    conexion,
    sql<boolean>`${delRamal} and daterange(vigente_desde, vigente_hasta) @> ${consulta.fecha}::date`,
  );
}

/**
 * Los km de la red concesionada que rige en `fecha` sin provincia cargada (REQ-RED-020), por ramal y km. Vacío cuando
 * cada km concesionado cae en una provincia.
 */
export async function huecosDeJurisdiccion(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string },
): Promise<HuecoDeJurisdiccion[]> {
  const tramos = await tramosALaFecha(conexion, consulta);
  const segmentos = await jurisdiccionesALaFecha(conexion, consulta);
  return huecos(tramos, segmentos, consulta.fecha);
}
