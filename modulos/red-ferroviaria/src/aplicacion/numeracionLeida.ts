// Con qué progresivas se armó un pedido que trae km (T1-560; REQ-RED-003, REQ-RED-010 y REQ-RED-033; contrato 5.4.2 y 9.6.7).
//
// Técnico 24.1.3: desde que un tramo se corre, el mismo número es otro punto de la vía. El `versionId` de un segmento no
// alcanza para saber con cuál se armó el pedido: el que cubre entero un tramo que se invierte lo conserva, y los km pedidos
// pueden caer en otro tramo del ramal. Por eso cada lectura dice la numeración de los km que devuelve, que es la de su fecha,
// y el pedido la manda. La escritura la compara con la del día en cuyas progresivas va a tomar los km.
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import type { Conexion } from "../contratos.ts";
import type { CasoPedido } from "../dominio/datosDePaso.ts";
import { type Dias, diaDeLectura } from "../dominio/numeraciones.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { numeracionesDelRamal } from "./capas.ts";

/** La numeración de un ramal en el que nunca se corrió un tramo. */
const SIN_CORRER = "0";

/** La numeración que leyó quien arma el pedido. Sin ella vale solo un ramal en el que nunca se corrió un tramo. */
export type ConNumeracion = { numeracion?: string };

/** Lo que se corrió en un ramal. */
type Corrimientos = {
  /** El último cambio que le corrió un tramo o que sacó uno que se había corrido, rija desde cuando rija. */
  ultimo: string;
  /** Los días desde los que rige cada corrimiento, sin los de un tramo que se sacó. */
  desde: FechaCivil[];
};

/**
 * La numeración de un día: el último cambio registrado y, si ese día ya regía algún corrimiento, desde cuándo rige el último
 * de ellos. Lo primero cambia con todo lo que se registre después de leer, también con fecha anterior; lo segundo separa los
 * días que tienen otras progresivas. Con el mismo último cambio, dos días sin un corrimiento en el medio dicen lo mismo.
 */
function numeracionDel(dia: FechaCivil, corrimientos: Corrimientos | undefined): string {
  if (!corrimientos) return SIN_CORRER;
  const { ultimo, desde } = corrimientos;
  const rige = desde.filter((d) => d <= dia).sort();
  return [ultimo, ...rige.slice(-1)].join(".");
}

/** Lo que se corrió en el ramal pedido, o en todos. Un ramal que no está nunca se corrió. */
async function corrimientosDe(conexion: Conexion, ramal: string | undefined): Promise<Map<string, Corrimientos>> {
  const { rows } = await sql<{ ramal: string } & Corrimientos>`
    select t.ramal, max(greatest(c.id, t.baja_cambio_id))::text as ultimo,
           coalesce(array_agg(distinct t.vigente_desde::text) filter (where t.baja_cambio_id is null), '{}') as desde
      from red_ferroviaria.tramos t
      join red_ferroviaria.cambios c on c.id = t.cambio_id and c.tipo = 'progresivas'
     where ${ramal ?? null}::text is null or t.ramal = ${ramal ?? null}
     group by t.ramal`.execute(conexion);
  return new Map(rows.map((r) => [r.ramal, r]));
}

/**
 * La numeración de los km de un ramal a una fecha. En una lectura va antes que los km: si se corre un tramo en el medio, el
 * pedido lleva la de antes y se rechaza.
 */
export async function numeracionDelRamal(conexion: Conexion, ramal: string, dia: FechaCivil): Promise<string> {
  return numeracionDel(dia, (await corrimientosDe(conexion, ramal)).get(ramal));
}

/** Para una lectura que recién al final sabe de qué ramal es. */
export async function numeracionDeCadaRamal(conexion: Conexion): Promise<(ramal: string, dia: FechaCivil) => string> {
  const todos = await corrimientosDe(conexion, undefined);
  return (ramal, dia) => numeracionDel(dia, todos.get(ramal));
}

/**
 * El día en cuyas progresivas se leen y se corrigen los km de una versión, sin otra fecha en el pedido (`diaDeLectura`): hoy
 * si rige; si ya terminó, sus últimos días; si todavía no empezó, el primero.
 */
export const diaDeLosKm = async (conexion: Conexion, ramal: string, version: Dias, hoy: FechaCivil) =>
  diaDeLectura(await numeracionesDelRamal(conexion, ramal), version, hoy);

/**
 * Rechaza (409) un pedido con km que no se leyeron en la numeración de `dia`, el día en cuyas progresivas los toma la
 * escritura; que se armó antes del último corrimiento registrado; o que no dice con cuál se armó en un ramal en el que se
 * corrió un tramo. Leer a la fecha `dia` siempre da la que sirve, y el error la dice. Se llama con el candado de la línea
 * tomado (`corregir` o `cargar`): correr un tramo también lo toma, así que o ya se ve, o espera a que esto termine.
 */
export async function exigirNumeracionLeida(
  trx: Conexion,
  ramal: string,
  { numeracion }: ConNumeracion,
  dia: FechaCivil,
): Promise<void> {
  const pide = await numeracionDelRamal(trx, ramal, dia);
  if ((numeracion ?? SIN_CORRER) === pide) return;
  const deOtroDia = numeracion?.split(".")[0] === pide.split(".")[0];
  const porque =
    numeracion === undefined
      ? `En el ramal ${ramal} se corrieron tramos y el pedido no dice con qué progresivas se armó`
      : deOtroDia
        ? `Los km del pedido se leyeron a una fecha en que el ramal ${ramal} tenía otras progresivas que el ${dia}, y el mismo km puede ser otro punto de la vía`
        : `Las progresivas del ramal ${ramal} cambiaron desde que se armó el pedido, y el mismo km puede ser otro punto de la vía`;
  throw new ErrorDeDominio({
    codigo: "numeracion-concurrente",
    titulo: deOtroDia ? "Los km se leyeron con las progresivas de otra fecha" : "Las progresivas del ramal cambiaron",
    estado: 409,
    detalle:
      `${porque}. Este pedido se toma con las progresivas del ${dia}: volvé a leer los km con esa fecha ` +
      `(\`fecha=${dia}\`) y mandalos con la \`numeracion\` que viene con ellos`,
    errores: [{ campo: "numeracion", mensaje: `No es la de las progresivas del ramal al ${dia}` }],
  });
}

/**
 * Lo mismo para el km de un paso a nivel o de una obra de arte, con los días en que rige el que se corrige: con «cambio», la
 * de su fecha; mal cargado, la de `diaDeLosKm`, como en un segmento.
 */
export async function exigirNumeracionDelDato(
  trx: Conexion,
  ramal: string,
  entrada: ConNumeracion,
  { caso, fecha, rige }: CasoPedido & { rige: Dias },
  hoy: FechaCivil,
): Promise<void> {
  const suyo = caso === "cambio" ? fecha : null;
  await exigirNumeracionLeida(trx, ramal, entrada, suyo ?? (await diaDeLosKm(trx, ramal, rige, hoy)));
}
