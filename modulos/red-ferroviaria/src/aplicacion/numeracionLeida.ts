// Con qué progresivas se armó un pedido que trae km (T1-560; REQ-RED-003, REQ-RED-010 y REQ-RED-033; contrato 5.4.2 y 9.6.7).
//
// Técnico 24.1.3: desde que un tramo se corre, el mismo número es otro punto de la vía. El `versionId` de un segmento no
// alcanza para saber con cuál se armó el pedido: el que cubre entero un tramo que se invierte lo conserva, y los km pedidos
// pueden caer en otro tramo del ramal. Por eso las lecturas dicen la numeración del ramal, y el pedido la devuelve.
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import type { Conexion } from "../contratos.ts";

/** La numeración de un ramal en el que nunca se corrió un tramo. */
const SIN_CORRER = "0";

/** La numeración que leyó quien arma el pedido. Sin ella vale solo un ramal en el que nunca se corrió un tramo. */
export type ConNumeracion = { numeracion?: string };

/**
 * La numeración de cada ramal pedido, o de todos: el último cambio que le corrió un tramo o que sacó uno que se había
 * corrido, con el que sus progresivas dejan de valer. Un ramal que no está nunca se corrió. En una lectura va antes que
 * los km: si se corre un tramo en el medio, el pedido lleva la de antes y se rechaza.
 */
async function numeraciones(conexion: Conexion, ramal: string | undefined): Promise<Map<string, string>> {
  const { rows } = await sql<{ ramal: string; numeracion: string }>`
    select t.ramal, max(greatest(c.id, t.baja_cambio_id))::text as numeracion
      from red_ferroviaria.tramos t
      join red_ferroviaria.cambios c on c.id = t.cambio_id and c.tipo = 'progresivas'
     where ${ramal ?? null}::text is null or t.ramal = ${ramal ?? null}
     group by t.ramal`.execute(conexion);
  return new Map(rows.map((r) => [r.ramal, r.numeracion]));
}

export async function numeracionDelRamal(conexion: Conexion, ramal: string): Promise<string> {
  return (await numeraciones(conexion, ramal)).get(ramal) ?? SIN_CORRER;
}

/** Para una lectura que recién al final sabe de qué ramal es. */
export async function numeracionDeCadaRamal(conexion: Conexion): Promise<(ramal: string) => string> {
  const todas = await numeraciones(conexion, undefined);
  return (ramal) => todas.get(ramal) ?? SIN_CORRER;
}

/**
 * Rechaza (409) un pedido con km que se armó con otra numeración que la de ahora, o que no dice con cuál en un ramal en el
 * que se corrió un tramo. Se llama con el candado de la línea tomado (`corregir` o `cargar`): correr un tramo también lo
 * toma, así que o ya se ve, o espera a que esto termine.
 */
export async function exigirNumeracionLeida(trx: Conexion, ramal: string, { numeracion }: ConNumeracion) {
  if ((numeracion ?? SIN_CORRER) === (await numeracionDelRamal(trx, ramal))) return;
  throw new ErrorDeDominio({
    codigo: "numeracion-concurrente",
    titulo: "Las progresivas del ramal cambiaron",
    estado: 409,
    detalle:
      numeracion === undefined
        ? `En el ramal ${ramal} se corrieron tramos y el pedido no dice con qué progresivas se armó: volvé a leer los km y mandá la \`numeracion\` que viene con ellos`
        : `Las progresivas del ramal ${ramal} cambiaron desde que se armó el pedido, y el mismo km puede ser otro punto de la vía: volvé a leer los km y mandalos con la \`numeracion\` nueva`,
    errores: [{ campo: "numeracion", mensaje: "No es la numeración que rige ahora en el ramal" }],
  });
}
