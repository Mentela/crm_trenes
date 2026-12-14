// Descarga del archivo de la exportación completa (T1-149; REQ-PLA-011; técnico 9.2.6; ADR 0016) con
// `fastify.inject`, contra PostgreSQL real (ADR 0006), el reloj inyectado y un almacén falso que registra las llamadas.
// Orden de los controles: rol, empresa y quien lo pidió, sin escribir nada; recién después el vencimiento (409), el
// estado y el archivo en el almacén (410). Cada descarga queda auditada. REQ-PLA-011 sigue en curso (lo cierra T1-61).
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aprobarPedido, marcarEnCurso, marcarListo, pedirExportacion, vencerPedidos } from "../aplicacion/index.ts";
import { EMPRESA, type Entorno, instanteBaseDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
  BASE = await instanteBaseDePrueba(entorno.db);
});

afterAll(() => entorno?.cerrar());

/** Relativo a la fecha real de la base (T1-272): se fija en `beforeAll`. */
let BASE: Date;
const HORA = 60 * 60 * 1000;
const CLAVE = "exportaciones/concesion.tar";
const VERSION = "v-7";
const MANIFIESTO = { archivos: [{ nombre: "sucesos.csv", sha256: "abc" }] };

beforeEach(() => {
  entorno.reloj.fijar(BASE);
  entorno.almacen.reiniciar();
});

/** Un pedido de Ana aprobado por Beto, en el estado pedido; `listo` vence en una hora y su archivo está en el almacén. */
async function pedidoEn(estado: "aprobado" | "en-curso" | "listo"): Promise<string> {
  const { id } = await pedirExportacion(entorno.dependencias, USUARIOS.ana, {
    incluyeReservados: true,
    motivo: "Fin de la concesión",
  });
  await aprobarPedido(entorno.dependencias, USUARIOS.beto, id);
  if (estado === "aprobado") return id;
  await marcarEnCurso(entorno.db, id, { reloj: entorno.reloj });
  if (estado === "en-curso") return id;
  await marcarListo(
    entorno.db,
    id,
    { clave: CLAVE, version: VERSION, manifiesto: MANIFIESTO, venceEl: new Date(BASE.getTime() + HORA) },
    { reloj: entorno.reloj },
  );
  entorno.almacen.guardar(CLAVE, VERSION);
  return id;
}

async function descargar(usuario: Usuario, id: string) {
  return entorno.app.inject({
    method: "GET",
    url: `/exportacion/pedidos/${id}/descarga`,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
  });
}

const fila = (id: string) =>
  entorno.db.selectFrom("exportacion.pedidos").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

async function auditoriaDe(id: string) {
  const { rows } = await sql<{ actor: string; accion: string; antes: unknown; despues: unknown }>`
    select actor, accion, antes, despues from auditoria.registro
     where recurso = ${`exportacion.pedido/${id}`} order by secuencia`.execute(entorno.db);
  return rows;
}

const llamadasA = (metodo: "existe" | "urlFirmada") => entorno.almacen.llamadas.filter((l) => l.metodo === metodo);

describe("GET /exportacion/pedidos/:id/descarga", () => {
  it("REQ-PLA-011: quien pidió un pedido listo recibe una URL firmada de 5 minutos, y la descarga queda auditada con quién lo aprobó", async () => {
    const id = await pedidoEn("listo");
    const respuesta = await descargar(USUARIOS.ana, id);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toEqual({
      url: expect.stringContaining("https://almacen.prueba/"),
      venceEn: new Date(BASE.getTime() + 300_000).toISOString(),
    });
    expect(entorno.almacen.llamadas).toEqual([
      { metodo: "existe", clave: CLAVE, version: VERSION },
      { metodo: "urlFirmada", clave: CLAVE, version: VERSION, segundos: 300 },
    ]);
    expect((await auditoriaDe(id)).at(-1)).toEqual({
      actor: `usuario:${USUARIOS.ana.id}`,
      accion: "descargar",
      antes: null,
      despues: {
        pedidoId: id,
        empresaId: EMPRESA,
        descargadoPor: USUARIOS.ana.id,
        aprobadoPor: USUARIOS.beto.id,
        clave: CLAVE,
        version: VERSION,
        urlVenceEn: new Date(BASE.getTime() + 300_000).toISOString(),
      },
    });
    expect((await fila(id)).estado).toBe("listo");
  });

  it("REQ-PLA-011: cada descarga se audita por separado", async () => {
    const id = await pedidoEn("listo");
    expect((await descargar(USUARIOS.ana, id)).statusCode).toBe(200);
    expect((await descargar(USUARIOS.ana, id)).statusCode).toBe(200);
    expect((await auditoriaDe(id)).filter((r) => r.accion === "descargar")).toHaveLength(2);
  });

  it("REQ-PLA-011: otro administrador de la misma empresa (incluido quien aprobó) y otra empresa reciben 404; sin el rol, 403; nada se escribe ni se llama al almacén", async () => {
    const id = await pedidoEn("listo");
    const auditoria = await auditoriaDe(id);
    for (const [usuario, estado] of [
      [USUARIOS.beto, 404],
      [USUARIOS.carla, 404],
      [USUARIOS.otraEmpresa, 404],
      [USUARIOS.concesionario, 403],
      [USUARIOS.soloAdministracion, 403],
    ] as const) {
      const respuesta = await descargar(usuario, id);
      expect(respuesta.statusCode, usuario.id).toBe(estado);
    }
    expect(entorno.almacen.llamadas).toEqual([]);
    expect(await auditoriaDe(id)).toEqual(auditoria);
    expect((await fila(id)).estado).toBe("listo");
  });

  it("REQ-PLA-011: un id que no existe o no es uuid da 404", async () => {
    expect((await descargar(USUARIOS.ana, "00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await descargar(USUARIOS.ana, "no-es-un-uuid")).statusCode).toBe(404);
    expect(entorno.almacen.llamadas).toEqual([]);
  });

  it("REQ-PLA-011: un pedido que todavía no está listo da 409 `pedido-no-listo` sin llamar al almacén", async () => {
    for (const estado of ["aprobado", "en-curso"] as const) {
      const id = await pedidoEn(estado);
      const respuesta = await descargar(USUARIOS.ana, id);
      expect(respuesta.statusCode, estado).toBe(409);
      expect(respuesta.json()).toMatchObject({ codigo: "pedido-no-listo" });
      expect((await fila(id)).estado).toBe(estado);
    }
    expect(entorno.almacen.llamadas).toEqual([]);
  });
});

describe("orden de los controles con un pedido listo ya vencido", () => {
  it("REQ-PLA-011: otra empresa, otro de la misma empresa y quien no tiene el rol no escriben nada; quien lo pidió recibe 409 `pedido-vencido` y el pedido pasa a vencido", async () => {
    const id = await pedidoEn("listo");
    const auditoria = await auditoriaDe(id);
    entorno.reloj.fijar(new Date(BASE.getTime() + HORA));

    const otraEmpresa = await descargar(USUARIOS.otraEmpresa, id);
    expect(otraEmpresa.statusCode).toBe(404);
    const otroDeLaEmpresa = await descargar(USUARIOS.carla, id);
    expect(otroDeLaEmpresa.statusCode).toBe(404);
    const quienAprobo = await descargar(USUARIOS.beto, id);
    expect(quienAprobo.statusCode).toBe(404);
    const sinRol = await descargar(USUARIOS.concesionario, id);
    expect(sinRol.statusCode).toBe(403);
    expect((await fila(id)).estado).toBe("listo");
    expect(await auditoriaDe(id)).toEqual(auditoria);

    const quienPidio = await descargar(USUARIOS.ana, id);
    expect(quienPidio.statusCode, quienPidio.body).toBe(409);
    expect(quienPidio.json()).toMatchObject({ codigo: "pedido-vencido" });
    expect(await fila(id)).toMatchObject({ estado: "vencido", vencido_en: new Date(BASE.getTime() + HORA) });
    const nuevos = (await auditoriaDe(id)).slice(auditoria.length);
    expect(nuevos).toEqual([
      expect.objectContaining({ actor: `usuario:${USUARIOS.ana.id}`, accion: "vencer", antes: { estado: "listo" } }),
    ]);
    expect(entorno.almacen.llamadas).toEqual([]);

    // Ya vencido: sigue dando 409 y no audita otra transición.
    expect((await descargar(USUARIOS.ana, id)).json()).toMatchObject({ codigo: "pedido-vencido" });
    expect((await auditoriaDe(id)).slice(auditoria.length)).toHaveLength(1);
  });

  it("REQ-PLA-011: la descarga y `exportacion.vencer-pedidos` a la vez sobre el mismo pedido vencido dejan una sola transición y un solo registro de auditoría", async () => {
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const id = await pedidoEn("listo");
      const vencido = new Date(BASE.getTime() + HORA);
      entorno.reloj.fijar(vencido);
      const [respuesta] = await Promise.all([
        descargar(USUARIOS.ana, id),
        vencerPedidos(entorno.db, { reloj: relojFijo(vencido) }),
      ]);
      expect(respuesta?.statusCode, respuesta?.body).toBe(409);
      expect(respuesta?.json()).toMatchObject({ codigo: "pedido-vencido" });
      expect((await fila(id)).estado).toBe("vencido");
      expect((await auditoriaDe(id)).filter((r) => r.accion === "vencer")).toHaveLength(1);
      expect(entorno.almacen.llamadas).toEqual([]);
      entorno.reloj.fijar(BASE);
    }
  });

  it("REQ-PLA-011: un pedido ya vencido por la tarea da 409 `pedido-vencido` a quien lo pidió", async () => {
    const id = await pedidoEn("listo");
    const auditoria = await auditoriaDe(id);
    await vencerPedidos(entorno.db, { reloj: relojFijo(new Date(BASE.getTime() + HORA)) });
    entorno.reloj.fijar(new Date(BASE.getTime() + HORA));
    expect((await descargar(USUARIOS.ana, id)).json()).toMatchObject({ codigo: "pedido-vencido" });
    expect((await auditoriaDe(id)).slice(auditoria.length)).toHaveLength(1);
  });
});

describe("archivo no disponible", () => {
  it("REQ-PLA-011: listo, sin vencer y sin el archivo: 410 `archivo-no-disponible`, el pedido queda fallido con ese motivo y una auditoría de la transición, sin firmar la URL", async () => {
    const id = await pedidoEn("listo");
    entorno.almacen.borrar(CLAVE, VERSION);
    const respuesta = await descargar(USUARIOS.ana, id);
    expect(respuesta.statusCode, respuesta.body).toBe(410);
    expect(respuesta.json()).toMatchObject({ codigo: "archivo-no-disponible" });
    expect(await fila(id)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "archivo-no-disponible",
      fallido_en: BASE,
      clave: CLAVE,
      version: VERSION,
      manifiesto: MANIFIESTO,
    });
    const auditoria = await auditoriaDe(id);
    expect(auditoria.filter((r) => r.accion === "fallar")).toEqual([
      {
        actor: `usuario:${USUARIOS.ana.id}`,
        accion: "fallar",
        antes: { estado: "listo" },
        despues: { pedidoId: id, empresaId: EMPRESA, estado: "fallido", motivoDeFalla: "archivo-no-disponible" },
      },
    ]);
    expect(auditoria.some((r) => r.accion === "descargar")).toBe(false);
    expect(llamadasA("urlFirmada")).toEqual([]);

    // Después, la misma respuesta sin otra auditoría.
    expect((await descargar(USUARIOS.ana, id)).statusCode).toBe(410);
    expect((await auditoriaDe(id)).filter((r) => r.accion === "fallar")).toHaveLength(1);
  });

  it("REQ-PLA-011: un pedido vencido sin archivo sigue dando 409 `pedido-vencido` y queda vencido: el vencimiento se mira antes", async () => {
    const id = await pedidoEn("listo");
    entorno.almacen.borrar(CLAVE, VERSION);
    entorno.reloj.fijar(new Date(BASE.getTime() + 2 * HORA));
    const respuesta = await descargar(USUARIOS.ana, id);
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.json()).toMatchObject({ codigo: "pedido-vencido" });
    expect((await fila(id)).estado).toBe("vencido");
    expect(entorno.almacen.llamadas).toEqual([]);
  });

  it("REQ-PLA-011: si el almacén lanza al consultar el archivo, 5xx: el pedido sigue listo y no hay auditoría de transición ni de descarga", async () => {
    const id = await pedidoEn("listo");
    const auditoria = await auditoriaDe(id);
    entorno.almacen.fallar = new Error("AccessDenied: sin permiso sobre el bucket");
    const respuesta = await descargar(USUARIOS.ana, id);
    expect(respuesta.statusCode).toBeGreaterThanOrEqual(500);
    expect(respuesta.json()).toMatchObject({ codigo: "almacen-no-disponible" });
    expect(respuesta.body).not.toContain("AccessDenied");
    expect((await fila(id)).estado).toBe("listo");
    expect(await auditoriaDe(id)).toEqual(auditoria);
    expect(llamadasA("urlFirmada")).toEqual([]);
  });

  it("REQ-PLA-011: dos descargas a la vez del mismo pedido sin archivo: una sola transición y una sola auditoría; cada una 409 o 410, ninguna 500", async () => {
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const id = await pedidoEn("listo");
      entorno.almacen.borrar(CLAVE, VERSION);
      const respuestas = await Promise.all([descargar(USUARIOS.ana, id), descargar(USUARIOS.ana, id)]);
      for (const respuesta of respuestas) expect([409, 410], respuesta.body).toContain(respuesta.statusCode);
      expect((await fila(id)).estado).toBe("fallido");
      expect((await auditoriaDe(id)).filter((r) => r.accion === "fallar")).toHaveLength(1);
    }
  });

  it("REQ-PLA-011: una descarga sin archivo contra `exportacion.vencer-pedidos` con el pedido recién vencido: una sola transición y una sola auditoría; 409 o 410, nunca 500", async () => {
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const id = await pedidoEn("listo");
      entorno.almacen.borrar(CLAVE, VERSION);
      // La descarga ve el pedido todavía vigente (su reloj, un instante antes); la tarea, ya vencido.
      entorno.reloj.fijar(new Date(BASE.getTime() + HORA - 1));
      const [respuesta] = await Promise.all([
        descargar(USUARIOS.ana, id),
        vencerPedidos(entorno.db, { reloj: relojFijo(new Date(BASE.getTime() + HORA)) }),
      ]);
      expect([409, 410], respuesta?.body).toContain(respuesta?.statusCode);
      const estado = (await fila(id)).estado;
      expect(["fallido", "vencido"]).toContain(estado);
      const transiciones = (await auditoriaDe(id)).filter((r) => r.accion === "fallar" || r.accion === "vencer");
      expect(transiciones).toHaveLength(1);
      expect(respuesta?.json()).toMatchObject({
        codigo: estado === "vencido" ? "pedido-vencido" : "archivo-no-disponible",
      });
      entorno.reloj.fijar(BASE);
    }
  });
});

describe("el manifiesto, solo para quien pidió", () => {
  it("REQ-PLA-011: en la consulta del pedido listo, quien lo pidió ve el manifiesto y quien lo aprobó no; antes de listo, nadie", async () => {
    const leer = async (usuario: Usuario, id: string) =>
      (
        await entorno.app.inject({
          method: "GET",
          url: `/exportacion/pedidos/${id}`,
          headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
        })
      ).json();
    const id = await pedidoEn("listo");
    expect(await leer(USUARIOS.ana, id)).toMatchObject({ estado: "listo", manifiesto: MANIFIESTO });
    expect(await leer(USUARIOS.beto, id)).not.toHaveProperty("manifiesto");
    const enCurso = await pedidoEn("en-curso");
    expect(await leer(USUARIOS.ana, enCurso)).not.toHaveProperty("manifiesto");
    // La clave y la versión no salen nunca en la consulta.
    expect(await leer(USUARIOS.ana, id)).not.toHaveProperty("clave");
  });
});
