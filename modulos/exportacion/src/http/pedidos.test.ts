// Rutas del pedido de exportación completa (REQ-PLA-011; técnico 9.2.6; ADR 0016) con `fastify.inject`, contra
// PostgreSQL real (ADR 0006): todas exigen el rol `administracion` (T1-86); el usuario y la empresa salen del token;
// cuatro ojos por usuario (no por sesión); la aprobación publica `exportacion.pedido-aprobado` en el outbox.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMPRESA, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const PEDIDOS = "/exportacion/pedidos";
const MOTIVO = "Fin de la concesión: entrega a la CNRT";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown, token?: string) {
  const autorizacion = token ?? (usuario ? await entorno.token(usuario) : undefined);
  return entorno.app.inject({
    method: metodo,
    url,
    headers: autorizacion ? { authorization: `Bearer ${autorizacion}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function nuevoPedido(usuario: Usuario = USUARIOS.ana): Promise<string> {
  const respuesta = await pedir(usuario, "POST", PEDIDOS, { incluyeReservados: true, motivo: MOTIVO });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json().id;
}

const outboxDe = async (pedidoId: string) =>
  (
    await sql<{ tipo: string; datos: unknown }>`
      select tipo, datos from eventos.outbox where datos->>'pedidoId' = ${pedidoId}`.execute(entorno.dbDuena)
  ).rows;

describe("POST /exportacion/pedidos", () => {
  it("REQ-PLA-011: registra el pedido en `pedido` con el usuario y la empresa del token, nunca del cuerpo", async () => {
    const respuesta = await pedir(USUARIOS.ana, "POST", PEDIDOS, {
      incluyeReservados: false,
      motivo: MOTIVO,
      alcance: "completa",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const pedido = respuesta.json();
    expect(pedido).toMatchObject({ estado: "pedido", pedidoPor: USUARIOS.ana.id, incluyeReservados: false });
    const fila = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select(["empresa_id", "pedido_por"])
      .where("id", "=", pedido.id)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ empresa_id: EMPRESA, pedido_por: USUARIOS.ana.id });
    expect(await outboxDe(pedido.id)).toEqual([]);
  });

  it("REQ-PLA-011: un quién o una empresa en el cuerpo no cuentan: el pedido queda con los del token", async () => {
    const respuesta = await pedir(USUARIOS.ana, "POST", PEDIDOS, {
      incluyeReservados: true,
      motivo: MOTIVO,
      pedidoPor: USUARIOS.beto.id,
      empresaId: "otra-concesionaria",
      empresa_id: "otra-concesionaria",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json().pedidoPor).toBe(USUARIOS.ana.id);
    const fila = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select(["empresa_id", "pedido_por"])
      .where("id", "=", respuesta.json().id)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ empresa_id: EMPRESA, pedido_por: USUARIOS.ana.id });
  });

  it("REQ-PLA-011: un motivo en blanco da 422 con el campo; sin decir si incluye los reservados, 400", async () => {
    const enBlanco = await pedir(USUARIOS.ana, "POST", PEDIDOS, { incluyeReservados: true, motivo: "   " });
    expect(enBlanco.statusCode).toBe(422);
    expect(enBlanco.json()).toMatchObject({ codigo: "pedido-invalido", errores: [{ campo: "motivo" }] });
    const sinReservados = await pedir(USUARIOS.ana, "POST", PEDIDOS, { motivo: MOTIVO });
    expect(sinReservados.statusCode).toBe(400);
  });
});

describe("cada ruta exige el rol administracion", () => {
  it("REQ-PLA-011: un operador, un subcontratista, la CNRT, un concesionario sin el rol y el rol solo reciben 403 en cada ruta; sin token, 401", async () => {
    const id = await nuevoPedido();
    const rutas: [string, "GET" | "POST", string, unknown?][] = [
      ["pedir", "POST", PEDIDOS, { incluyeReservados: true, motivo: MOTIVO }],
      ["listar", "GET", `${PEDIDOS}?estado=pedido`],
      ["leer", "GET", `${PEDIDOS}/${id}`],
      ["aprobar", "POST", `${PEDIDOS}/${id}/aprobar`],
      ["rechazar", "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No" }],
    ];
    const usuarios = [
      USUARIOS.operador,
      USUARIOS.subcontratista,
      USUARIOS.cnrt,
      USUARIOS.concesionario,
      USUARIOS.soloAdministracion,
    ];
    for (const [nombre, metodo, url, cuerpo] of rutas) {
      for (const usuario of usuarios) {
        const respuesta = await pedir(usuario, metodo, url, cuerpo);
        expect(respuesta.statusCode, `${nombre} con ${usuario.id}: ${respuesta.body}`).toBe(403);
      }
      expect((await pedir(null, metodo, url, cuerpo)).statusCode, nombre).toBe(401);
    }
    const fila = await entorno.db
      .selectFrom("exportacion.pedidos")
      .select("estado")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    expect(fila.estado).toBe("pedido");
    expect(await outboxDe(id)).toEqual([]);
  });
});

describe("leer antes de aprobar", () => {
  it("REQ-PLA-011: otra persona con el rol lista los pendientes y lee el pedido completo: alcance, reservados, motivo, quién y cuándo", async () => {
    const id = await nuevoPedido();
    const listado = await pedir(USUARIOS.beto, "GET", `${PEDIDOS}?estado=pedido&limite=200`);
    expect(listado.statusCode, listado.body).toBe(200);
    expect(listado.json().pedidos.map((p: { id: string }) => p.id)).toContain(id);
    expect(listado.json().pedidos.every((p: { estado: string }) => p.estado === "pedido")).toBe(true);

    const leido = await pedir(USUARIOS.beto, "GET", `${PEDIDOS}/${id}`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json()).toMatchObject({
      id,
      alcance: "completa",
      incluyeReservados: true,
      motivo: MOTIVO,
      estado: "pedido",
      pedidoPor: USUARIOS.ana.id,
      pedidoEn: expect.any(String),
    });
    // El archivo no viaja acá: el manifiesto y la descarga son de quien pidió (T1-149).
    expect(leido.json()).not.toHaveProperty("clave");
    expect(leido.json()).not.toHaveProperty("manifiesto");
  });

  it("REQ-PLA-011: un administrador de otra empresa recibe 404 al leer, aprobar o rechazar, y no lo ve en el listado", async () => {
    const id = await nuevoPedido();
    for (const [metodo, url, cuerpo] of [
      ["GET", `${PEDIDOS}/${id}`],
      ["POST", `${PEDIDOS}/${id}/aprobar`],
      ["POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No" }],
    ] as const) {
      const respuesta = await pedir(USUARIOS.otraEmpresa, metodo, url, cuerpo);
      expect(respuesta.statusCode, `${metodo} ${url}: ${respuesta.body}`).toBe(404);
    }
    const listado = await pedir(USUARIOS.otraEmpresa, "GET", `${PEDIDOS}?limite=200`);
    expect(listado.statusCode, listado.body).toBe(200);
    expect(listado.json().pedidos.map((p: { id: string }) => p.id)).not.toContain(id);
    // El mismo 404 que un id que no existe o que no es un uuid.
    expect((await pedir(USUARIOS.beto, "GET", `${PEDIDOS}/00000000-0000-4000-8000-000000000000`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.beto, "GET", `${PEDIDOS}/no-es-un-uuid`)).statusCode).toBe(404);
  });

  it("REQ-PLA-011: un estado que no es del pedido da 400", async () => {
    expect((await pedir(USUARIOS.beto, "GET", `${PEDIDOS}?estado=borrado`)).statusCode).toBe(400);
  });
});

describe("aprobar y rechazar", () => {
  it("REQ-PLA-011: otra persona aprueba: 200, `aprobado` con quién lo resolvió y una fila en el outbox con { pedidoId }", async () => {
    const id = await nuevoPedido();
    const respuesta = await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/aprobar`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ id, estado: "aprobado", resueltoPor: USUARIOS.beto.id });
    expect(await outboxDe(id)).toEqual([{ tipo: "exportacion.pedido-aprobado", datos: { pedidoId: id } }]);

    // Ya aprobado: 409.
    const otra = await pedir(USUARIOS.carla, "POST", `${PEDIDOS}/${id}/aprobar`);
    expect(otra.statusCode, otra.body).toBe(409);
    expect(await outboxDe(id)).toHaveLength(1);
  });

  it("REQ-PLA-011: quien pidió recibe 403 al aprobar o rechazar el propio, también con otra sesión o un token nuevo", async () => {
    const id = await nuevoPedido();
    const tokens = [
      await entorno.token(USUARIOS.ana),
      // Otra sesión: un token nuevo del mismo usuario, emitido aparte.
      await entorno.token({ ...USUARIOS.ana, nombre: "Ana desde otra sesión" }),
    ];
    for (const token of tokens) {
      const aprobar = await pedir(null, "POST", `${PEDIDOS}/${id}/aprobar`, undefined, token);
      expect(aprobar.statusCode, aprobar.body).toBe(403);
      expect(aprobar.json()).toMatchObject({ codigo: "cuatro-ojos" });
      const rechazar = await pedir(null, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No" }, token);
      expect(rechazar.statusCode, rechazar.body).toBe(403);
    }
    expect(await outboxDe(id)).toEqual([]);
  });

  it("REQ-PLA-011: dos aprobaciones en paralelo por la API dejan una sola: una 200 y otra 409, con una sola fila en el outbox", async () => {
    const id = await nuevoPedido();
    const respuestas = await Promise.all([
      pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/aprobar`),
      pedir(USUARIOS.carla, "POST", `${PEDIDOS}/${id}/aprobar`),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await outboxDe(id)).toHaveLength(1);
  });

  it("REQ-PLA-011: rechazar exige motivo (400 sin el campo, 422 en blanco); con motivo queda rechazado y quien pidió lo consulta", async () => {
    const id = await nuevoPedido();
    expect((await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/rechazar`, {})).statusCode).toBe(400);
    const enBlanco = await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "  " });
    expect(enBlanco.statusCode).toBe(422);
    expect(enBlanco.json()).toMatchObject({ codigo: "motivo-obligatorio" });

    const rechazo = await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No corresponde" });
    expect(rechazo.statusCode, rechazo.body).toBe(200);
    expect(await outboxDe(id)).toEqual([]);

    const consulta = await pedir(USUARIOS.ana, "GET", `${PEDIDOS}/${id}`);
    expect(consulta.statusCode, consulta.body).toBe(200);
    expect(consulta.json()).toMatchObject({
      estado: "rechazado",
      resueltoPor: USUARIOS.beto.id,
      resueltoEn: expect.any(String),
      motivoDeResolucion: "No corresponde",
    });
  });
});
