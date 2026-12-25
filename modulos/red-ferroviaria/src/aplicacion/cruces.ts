// Ningún tramo concesionado cruza un límite de la concesión (REQ-RED-007; PBCP Urquiza anexo 1, p. 22; circular 5,
// C62). Lo usan el alta de un tramo, el cambio de progresivas y el alta de un límite, dentro de su transacción. La base
// lo controla también (trigger `tramo_cruza_limite`, con un candado por ramal): acá se traduce ese choque, que solo
// aparece entre dos altas en paralelo, al mismo ErrorDeDominio que el chequeo previo.
import { sql } from "@crm/db";
import type { Conexion } from "../contratos.ts";
import { buscarLimiteCruzado, type ExtensionDeLimite, tramoCruzaLimite } from "../dominio/limites.ts";
import type { ExtensionDeTramo } from "../dominio/tramos.ts";

type FilaDeLimite = { id: string; ramal: string; km: string; vigente_desde: string; vigente_hasta: string | null };

/** Los límites del ramal, rijan o no hoy, para buscar cruces con el dominio. Los dados de baja por mal cargados no cuentan. */
export async function limitesDelRamal(
  conexion: Conexion,
  ramal: string,
): Promise<(ExtensionDeLimite & { id: string })[]> {
  const { rows } = await sql<FilaDeLimite>`
    select id::text as id, ramal, km::text as km, vigente_desde::text as vigente_desde,
           vigente_hasta::text as vigente_hasta
      from red_ferroviaria.limites
     where ramal = ${ramal} and baja_cambio_id is null
     order by km, id`.execute(conexion);
  return rows.map((f) => ({
    id: f.id,
    ramal: f.ramal,
    km: Number(f.km),
    vigenteDesde: f.vigente_desde,
    vigenteHasta: f.vigente_hasta,
  }));
}

/** Rechaza (`tramo-cruza-limite`, 409) un tramo que con su extensión cruzaría un límite del ramal. */
export async function rechazarCruceDeLimite(
  conexion: Conexion,
  tramo: ExtensionDeTramo,
  que = "El tramo",
): Promise<void> {
  const limite = buscarLimiteCruzado(await limitesDelRamal(conexion, tramo.ramal), tramo);
  if (limite) {
    throw tramoCruzaLimite(
      `${que} del ramal ${tramo.ramal} (km ${tramo.kmDesde} a ${tramo.kmHasta}) cruza el límite de la concesión del ` +
        `km ${limite.km}: tiene que terminar en él`,
    );
  }
}

/** El choque que solo ve la base (trigger `tramo_cruza_limite`, entre dos altas en paralelo), como ErrorDeDominio. */
export function traducirCruceDeLimite(error: unknown): unknown {
  const e = error as { code?: unknown; constraint?: unknown; message?: unknown };
  if (e.code === "23514" && e.constraint === "tramo_cruza_limite") {
    return tramoCruzaLimite(`${String(e.message).replace(/^red_ferroviaria: /, "")} (cargado al mismo tiempo)`);
  }
  return error;
}
