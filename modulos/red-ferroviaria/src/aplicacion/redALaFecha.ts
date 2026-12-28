// La red a una fecha (REQ-RED-033) y la traducción de una ubicación entre versiones de progresivas (REQ-RED-003).
// Solo lee: recibe el ejecutor del llamador (`Kysely` o la `Transaction` de un caso de uso) y la fecha explícita (ADR
// 0009 §2, sin «ahora» implícito). Anexo IV 5: cada infracción se juzga con la red del día en que ocurrió, así que la
// consulta a una fecha pasada devuelve exactamente la versión que regía ese día, con el cambio que la creó.
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import { type Conexion, FUERA_DE_LA_CONCESION, type VersionDeTramo } from "../contratos.ts";
import { normalizarKm } from "../dominio/km.ts";
import { traducirKm } from "../dominio/progresivas.ts";
import { situacionEnLaConcesion } from "../dominio/tramos.ts";
import { esFechaCivil, type FechaCivil, versionALaFecha } from "../dominio/vigencia.ts";

/** El ejecutor de la consulta: un `Kysely` o una `Transaction`, con las tablas que sea (el de `ConsultasDeRed`). */
export type { Conexion } from "../contratos.ts";

export type FilaDeVersion = {
  version_id: string;
  tramo_id: string;
  linea: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  origen_tipo: "anexo-i" | "acto-de-afectacion";
  origen_linea: string | null;
  origen_pagina: number | null;
  origen_fila: number | null;
  origen_acto: string | null;
  origen_fecha: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string | null;
  cambio_acto: string | null;
  cambio_acto_fecha: string | null;
  cambio_fundamento: string | null;
  cambio_autor: string | null;
  cambio_retroactivo: boolean | null;
};

/**
 * Las versiones de tramo que cumplen `donde` (alias `t`), con su cambio, ordenadas por ramal, km y vigencia (con
 * `limite`, solo las primeras; no se combina con `ultima`, que ya trae una). Un tramo dado de baja por mal incorporado no
 * sale a ninguna fecha: nunca fue de la concesión (T1-497).
 */
export async function leerVersiones(
  conexion: Conexion,
  donde: RawBuilder<boolean>,
  opciones: { bloquear?: boolean; ultima?: boolean; limite?: number } = {},
): Promise<VersionDeTramo[]> {
  const orden = opciones.ultima
    ? sql`order by t.vigente_desde desc limit 1`
    : sql`order by t.ramal, least(t.km_desde, t.km_hasta), t.vigente_desde, t.id`;
  const { rows } = await sql<FilaDeVersion>`
    select t.id::text as version_id, t.tramo_id::text as tramo_id, t.linea, t.ramal,
           t.km_desde::text as km_desde, t.km_hasta::text as km_hasta, t.origen_tipo, t.origen_linea,
           t.origen_pagina, t.origen_fila, t.origen_acto, t.origen_fecha::text as origen_fecha,
           t.vigente_desde::text as vigente_desde, t.vigente_hasta::text as vigente_hasta,
           c.vigente_desde::text as cambio_vigente_desde, c.acto as cambio_acto,
           c.acto_fecha::text as cambio_acto_fecha, c.fundamento as cambio_fundamento, c.autor as cambio_autor,
           c.retroactivo as cambio_retroactivo
      from red_ferroviaria.tramos t
      left join red_ferroviaria.cambios c on c.id = t.cambio_id
     where ${donde} and t.baja_cambio_id is null
     ${orden}
     ${opciones.limite === undefined ? sql`` : sql`limit ${opciones.limite}`}
     ${opciones.bloquear ? sql`for update of t` : sql``}`.execute(conexion);
  return rows.map(aVersion);
}

function aVersion(f: FilaDeVersion): VersionDeTramo {
  return {
    tramoId: f.tramo_id,
    linea: f.linea,
    ramal: f.ramal,
    kmDesde: Number(f.km_desde),
    kmHasta: Number(f.km_hasta),
    origen:
      f.origen_tipo === "anexo-i"
        ? {
            tipo: "anexo-i",
            linea: f.origen_linea as string,
            pagina: f.origen_pagina as number,
            fila: f.origen_fila as number,
          }
        : { tipo: "acto-de-afectacion", acto: f.origen_acto as string, fecha: f.origen_fecha as string },
    vigenteDesde: f.vigente_desde,
    vigenteHasta: f.vigente_hasta,
    versionId: f.version_id,
    cambio:
      f.cambio_autor === null
        ? null
        : {
            vigenteDesde: f.cambio_vigente_desde as string,
            acto: f.cambio_acto,
            actoFecha: f.cambio_acto_fecha,
            fundamento: f.cambio_fundamento,
            autor: f.cambio_autor,
            retroactivo: f.cambio_retroactivo === true,
          },
  };
}

const fechaInvalida = (campo: string) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: `${campo}: la fecha va como AAAA-MM-DD`,
    errores: [{ campo, mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/**
 * Los tramos que regían en `fecha` (de un ramal o de toda la red), cada uno en la versión de ese día y con el cambio
 * que la creó (REQ-RED-033).
 */
export function tramosALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string },
): Promise<VersionDeTramo[]> {
  if (!esFechaCivil(consulta.fecha)) throw fechaInvalida("fecha");
  const delRamal = consulta.ramal === undefined ? sql`true` : sql`t.ramal = ${consulta.ramal}`;
  return leerVersiones(
    conexion,
    sql<boolean>`${delRamal} and daterange(t.vigente_desde, t.vigente_hasta) @> ${consulta.fecha}::date`,
  );
}

/** Los tramos de cada ramal que rigen en `fecha`, leídos una sola vez por ramal: para revisar muchas filas seguidas. */
export function tramosPorRamal(conexion: Conexion, fecha: FechaCivil): (ramal: string) => Promise<VersionDeTramo[]> {
  const leidos = new Map<string, Promise<VersionDeTramo[]>>();
  return (ramal) => {
    const tramos = leidos.get(ramal) ?? tramosALaFecha(conexion, { fecha, ramal });
    leidos.set(ramal, tramos);
    return tramos;
  };
}

const RE_ID = /^\d{1,18}$/;

/** Todas las versiones de un tramo, de la primera a la última (vacío si el tramo no existe). */
export function versionesDelTramo(conexion: Conexion, consulta: { tramoId: string }): Promise<VersionDeTramo[]> {
  if (typeof consulta.tramoId !== "string" || !RE_ID.test(consulta.tramoId)) return Promise.resolve([]);
  return leerVersiones(conexion, sql<boolean>`t.tramo_id = ${consulta.tramoId}::bigint`).then((versiones) =>
    versiones.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1)),
  );
}

export type UbicacionTraducida =
  | { dentro: true; km: number; tramo: VersionDeTramo }
  | { dentro: false; situacion: typeof FUERA_DE_LA_CONCESION };

/**
 * Lee una ubicación guardada (ramal, km y la fecha en que se tomó) con la versión de progresivas que regía ese día y la
 * traduce a la versión del mismo tramo que rige en `aFecha` (REQ-RED-003). Si a su fecha no caía en un tramo
 * concesionado, o el tramo no rige en `aFecha`, queda «fuera de la concesión».
 */
export async function traducirUbicacion(
  conexion: Conexion,
  consulta: { ramal: string; km: number; fecha: FechaCivil; aFecha: FechaCivil },
): Promise<UbicacionTraducida> {
  if (!esFechaCivil(consulta.fecha)) throw fechaInvalida("fecha");
  if (!esFechaCivil(consulta.aFecha)) throw fechaInvalida("aFecha");
  const km = normalizarKm(consulta.km);
  const situacion = situacionEnLaConcesion(await tramosALaFecha(conexion, consulta), { ...consulta, km });
  if (!situacion.dentro) return situacion;
  const destino = versionALaFecha(
    await versionesDelTramo(conexion, { tramoId: situacion.tramo.tramoId }),
    consulta.aFecha,
  );
  if (!destino) return { dentro: false, situacion: FUERA_DE_LA_CONCESION };
  return { dentro: true, km: traducirKm(situacion.tramo, destino, km), tramo: destino };
}
