// Las rutas que escriben, de punta a punta con la credencial de la aplicación (ADR 0011, T1-235): la API atiende como
// crm_app, no como la dueña de la base, así que un privilegio que falte (en `exportacion`, `auditoria` o `eventos`)
// solo se ve si el plugin corre con esa conexión. Cada test pide por HTTP y, con la credencial dueña (la única que lee
// `eventos.outbox`), comprueba la fila del pedido, su auditoría y su evento, escritos en una sola
// transacción: las filas llevan el mismo `xmin` (REQ-PLA-004, ADR 0003). Pedir, rechazar y descargar no publican nada
// (ADR 0016): el test comprueba que el outbox queda vacío para el pedido.
import { sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { marcarEnCurso, marcarListo } from "../aplicacion/index.ts";
import { type Entorno, instanteBaseDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const PEDIDOS = "/exportacion/pedidos";
const MOTIVO = "Fin de la concesión: entrega a la CNRT";
const HORA = 60 * 60 * 1000;

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

type Escrito = { xmin: string };

/** La fila del pedido, leída con la credencial dueña. */
async function filaDe(id: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { estado: string; resuelto_por: string | null }>(
    "select xmin::text as xmin, estado, resuelto_por from exportacion.pedidos where id = $1",
    [id],
  );
  return rows[0];
}

/** El último registro de auditoría del pedido. */
async function ultimaAuditoria(id: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { accion: string; actor: string }>(
    `select xmin::text as xmin, accion, actor from auditoria.registro where recurso = $1
      order by secuencia desc limit 1`,
    [`exportacion.pedido/${id}`],
  );
  return rows[0];
}

/** Los eventos del outbox del pedido, que crm_app no puede leer. */
async function eventosDe(id: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { tipo: string; datos: Record<string, unknown> }>(
    "select xmin::text as xmin, tipo, datos from eventos.outbox where datos->>'pedidoId' = $1 order by seq",
    [id],
  );
  return rows;
}

async function nuevoPedido(): Promise<string> {
  const respuesta = await pedir(USUARIOS.ana, "POST", PEDIDOS, { incluyeReservados: true, motivo: MOTIVO });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json().id;
}

describe("rutas que escriben, con la credencial de la aplicación", () => {
  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    // Y crm_app no lee el outbox: por eso las inspecciones van con la credencial dueña.
    await expect(sql`select 1 from eventos.outbox`.execute(entorno.dependencias.db)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-PLA-011: POST /exportacion/pedidos como crm_app escribe el pedido y lo audita en una sola transacción, sin publicar nada", async () => {
    const id = await nuevoPedido();

    const fila = await filaDe(id);
    expect(fila).toMatchObject({ estado: "pedido", resuelto_por: null });
    const auditoria = await ultimaAuditoria(id);
    expect(auditoria).toMatchObject({ accion: "pedir", actor: `usuario:${USUARIOS.ana.id}`, xmin: fila?.xmin });
    expect(await eventosDe(id)).toEqual([]);
  });

  it("REQ-PLA-004: POST /exportacion/pedidos/:id/aprobar como crm_app aprueba el pedido, lo audita y publica exportacion.pedido-aprobado en una sola transacción", async () => {
    const id = await nuevoPedido();
    const respuesta = await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/aprobar`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);

    const fila = await filaDe(id);
    expect(fila).toMatchObject({ estado: "aprobado", resuelto_por: USUARIOS.beto.id });
    const auditoria = await ultimaAuditoria(id);
    expect(auditoria).toMatchObject({ accion: "aprobar", actor: `usuario:${USUARIOS.beto.id}`, xmin: fila?.xmin });
    expect(await eventosDe(id)).toEqual([
      { xmin: fila?.xmin, tipo: "exportacion.pedido-aprobado", datos: { pedidoId: id } },
    ]);
  });

  it("REQ-PLA-011: POST /exportacion/pedidos/:id/rechazar como crm_app rechaza el pedido y lo audita en una sola transacción, sin publicar nada", async () => {
    const id = await nuevoPedido();
    const respuesta = await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/rechazar`, { motivo: "No corresponde" });
    expect(respuesta.statusCode, respuesta.body).toBe(200);

    const fila = await filaDe(id);
    expect(fila).toMatchObject({ estado: "rechazado", resuelto_por: USUARIOS.beto.id });
    const auditoria = await ultimaAuditoria(id);
    expect(auditoria).toMatchObject({ accion: "rechazar", actor: `usuario:${USUARIOS.beto.id}`, xmin: fila?.xmin });
    expect(await eventosDe(id)).toEqual([]);
  });

  describe("GET /exportacion/pedidos/:id/descarga, que audita cada descarga y puede vencer o fallar el pedido", () => {
    const CLAVE = "exportaciones/credencial.tar";
    const VERSION = "v-1";
    /** Relativo a la fecha real de la base (T1-272): se fija en `beforeAll`. */
    let AHORA: Date;
    beforeAll(async () => {
      AHORA = await instanteBaseDePrueba(entorno.db);
    });

    /** Un pedido de Ana aprobado por Beto y entregado por el worker, que vence en una hora. */
    async function pedidoListo(): Promise<string> {
      const id = await nuevoPedido();
      expect((await pedir(USUARIOS.beto, "POST", `${PEDIDOS}/${id}/aprobar`)).statusCode).toBe(200);
      entorno.reloj.fijar(AHORA);
      await marcarEnCurso(entorno.db, id, { reloj: entorno.reloj });
      await marcarListo(
        entorno.db,
        id,
        { clave: CLAVE, version: VERSION, manifiesto: { archivos: [] }, venceEl: new Date(AHORA.getTime() + HORA) },
        { reloj: entorno.reloj },
      );
      return id;
    }

    it("REQ-PLA-011: como crm_app, quien pidió descarga el archivo y la descarga queda auditada; el pedido no cambia y no se publica nada nuevo", async () => {
      const id = await pedidoListo();
      entorno.almacen.guardar(CLAVE, VERSION);
      const antes = await filaDe(id);

      const respuesta = await pedir(USUARIOS.ana, "GET", `${PEDIDOS}/${id}/descarga`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);

      expect(await filaDe(id)).toEqual(antes);
      expect(await ultimaAuditoria(id)).toMatchObject({ accion: "descargar", actor: `usuario:${USUARIOS.ana.id}` });
      expect((await eventosDe(id)).map((e) => e.tipo)).toEqual(["exportacion.pedido-aprobado"]);
    });

    it("REQ-PLA-011: como crm_app, si el almacén ya no tiene el archivo el pedido pasa a `fallido` y se audita en una sola transacción", async () => {
      const id = await pedidoListo();
      entorno.almacen.borrar(CLAVE, VERSION);

      const respuesta = await pedir(USUARIOS.ana, "GET", `${PEDIDOS}/${id}/descarga`);
      expect(respuesta.statusCode, respuesta.body).toBe(410);

      const fila = await filaDe(id);
      expect(fila).toMatchObject({ estado: "fallido" });
      const auditoria = await ultimaAuditoria(id);
      expect(auditoria).toMatchObject({ accion: "fallar", actor: `usuario:${USUARIOS.ana.id}`, xmin: fila?.xmin });
      expect((await eventosDe(id)).map((e) => e.tipo)).toEqual(["exportacion.pedido-aprobado"]);
    });

    it("REQ-PLA-011: como crm_app, un archivo vencido pasa el pedido a `vencido` y se audita en una sola transacción", async () => {
      const id = await pedidoListo();
      entorno.almacen.guardar(CLAVE, VERSION);
      entorno.reloj.fijar(new Date(AHORA.getTime() + 2 * HORA));

      const respuesta = await pedir(USUARIOS.ana, "GET", `${PEDIDOS}/${id}/descarga`);
      expect(respuesta.statusCode, respuesta.body).toBe(409);

      const fila = await filaDe(id);
      expect(fila).toMatchObject({ estado: "vencido" });
      const auditoria = await ultimaAuditoria(id);
      expect(auditoria).toMatchObject({ accion: "vencer", actor: `usuario:${USUARIOS.ana.id}`, xmin: fila?.xmin });
      expect((await eventosDe(id)).map((e) => e.tipo)).toEqual(["exportacion.pedido-aprobado"]);
    });
  });
});
