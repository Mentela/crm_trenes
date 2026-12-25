// Los textos escritos a mano que llegan a la auditoría (T1-504; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato
// 24.3.3): son los motivos del pedido y del rechazo, y quedan en claro (plan/decisiones.md, 2026-12-25). La cadena no se
// corrige y sale entera en la exportación final, así que la ayuda de cada campo pide no escribir datos de personas.
// Rutas atendidas con `crm_app`, contra PostgreSQL real (ADR 0006).
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const PEDIDOS = "/exportacion/pedidos";
const AYUDA = /no escribas nombres ni datos de personas/i;

type Esquema = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  format?: string;
  properties?: Record<string, Esquema>;
  items?: Esquema;
};
type Operacion = { requestBody?: { content: Record<string, { schema: Esquema }> } };

/** Los campos de texto que una persona escribe en un cuerpo, con su camino; no los de lista cerrada o con formato. */
function textosDe(esquema: Esquema, camino: string): [string, Esquema][] {
  const propios: [string, Esquema][] =
    [esquema.type].flat().includes("string") && !esquema.enum && !esquema.format ? [[camino, esquema]] : [];
  return [
    ...propios,
    ...Object.entries(esquema.properties ?? {}).flatMap(([campo, hijo]) => textosDe(hijo, `${camino}.${campo}`)),
    ...(esquema.items ? textosDe(esquema.items, `${camino}[]`) : []),
  ];
}

async function postear(usuario: Usuario, url: string, cuerpo?: object) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
  expect(respuesta.statusCode, respuesta.body).toBeLessThan(300);
  return respuesta.json();
}

describe("los textos escritos a mano del módulo", () => {
  it("REQ-PLA-003: en el OpenAPI, cada campo de texto en claro pide no escribir nombres ni datos de personas", () => {
    const { paths } = entorno.app.swagger() as unknown as { paths: Record<string, Record<string, Operacion>> };
    const textos = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos).flatMap(([metodo, operacion]) =>
        Object.values(operacion.requestBody?.content ?? {}).flatMap(({ schema }) =>
          textosDe(schema, `${metodo} ${ruta}`),
        ),
      ),
    );
    // `alcance` no guarda lo que se escribe: solo se acepta `completa` (el test de abajo).
    const enClaro = textos.filter(([camino]) => camino !== `post ${PEDIDOS}.alcance`);
    // Un campo de texto nuevo se clasifica acá y en la tabla de SPEC.md.
    expect(enClaro.map(([camino]) => camino).sort()).toEqual([
      `post ${PEDIDOS}.motivo`,
      `post ${PEDIDOS}/{id}/rechazar.motivo`,
    ]);
    for (const [camino, esquema] of enClaro) expect.soft(esquema.description, camino).toMatch(AYUDA);
  });

  it("REQ-PLA-011: por la API, los dos motivos quedan en claro en la auditoría y ningún evento los lleva; otro alcance no se guarda", async () => {
    const motivoDelPedido = "Entrega final T1-504";
    const motivoDelRechazo = "Falta el informe conjunto T1-504";
    const rechazado = await postear(USUARIOS.ana, PEDIDOS, { incluyeReservados: false, motivo: motivoDelPedido });
    await postear(USUARIOS.beto, `${PEDIDOS}/${rechazado.id}/rechazar`, { motivo: motivoDelRechazo });
    const aprobado = await postear(USUARIOS.ana, PEDIDOS, { incluyeReservados: false, motivo: motivoDelPedido });
    await postear(USUARIOS.beto, `${PEDIDOS}/${aprobado.id}/aprobar`);

    const otroAlcance = await entorno.app.inject({
      method: "POST",
      url: PEDIDOS,
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.ana)}` },
      payload: { incluyeReservados: false, motivo: motivoDelPedido, alcance: "alcance escrito a mano" },
    });
    expect(otroAlcance.statusCode, otroAlcance.body).toBe(422);

    const registros = await sql<{ accion: string; antes: unknown; despues: Record<string, unknown> }>`
      select accion, antes, despues from auditoria.registro order by secuencia`.execute(entorno.dbDuena);
    const conMotivo = registros.rows.map(({ accion, despues }) => [accion, despues.motivo]);
    expect(conMotivo).toEqual([
      ["pedir", motivoDelPedido],
      ["rechazar", motivoDelRechazo],
      ["pedir", motivoDelPedido],
      ["aprobar", undefined],
    ]);
    expect(JSON.stringify(registros.rows)).not.toContain("escrito a mano");

    const eventos = await sql<{ tipo: string; datos: unknown }>`
      select tipo, datos from eventos.outbox`.execute(entorno.dbDuena);
    expect(eventos.rows).toEqual([{ tipo: "exportacion.pedido-aprobado", datos: { pedidoId: aprobado.id } }]);
  });
});
