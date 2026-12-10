// Las rutas que escriben, de punta a punta con la credencial de la aplicación (ADR 0011, T1-237): la API atiende como
// crm_app, no como la dueña de la base, así que un privilegio que falte (en `stc`, `auditoria` o `eventos`) solo se ve
// si el plugin corre con esa conexión. Cada test pide por HTTP, y con la credencial dueña (la única que lee
// `eventos.outbox`) comprueba la fila del módulo, su auditoría y su evento, escritos en una sola transacción: las tres
// filas llevan el mismo `xmin` (REQ-PLA-004, ADR 0003).
import { sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const SISTEMAS = "/stc/sistemas-conectados";

async function pedir(usuario: Usuario, metodo: "POST" | "PATCH", url: string, cuerpo: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload: cuerpo,
  });
}

type Escrito = { xmin: string };

/** La fila del módulo, leída con la credencial dueña. */
async function filaDe(tabla: "sistemas_conectados" | "renovaciones", id: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { version: number; referencia?: string }>(
    `select xmin::text as xmin, * from stc.${tabla} where id = $1`,
    [id],
  );
  return rows;
}

/** El último registro de auditoría del recurso. */
async function ultimaAuditoria(recurso: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { accion: string; actor: string }>(
    `select xmin::text as xmin, accion, actor from auditoria.registro where recurso = $1
      order by secuencia desc limit 1`,
    [recurso],
  );
  return rows[0];
}

/** Los eventos del outbox de un tipo y un id, que crm_app no puede leer. */
async function eventosDe(tipo: string, campo: string, id: string) {
  const { rows } = await entorno.base.pool.query<Escrito & { datos: Record<string, unknown> }>(
    "select xmin::text as xmin, datos from eventos.outbox where tipo = $1 and datos->>$2 = $3 order by seq",
    [tipo, campo, id],
  );
  return rows;
}

const L1 = { tipo: "licencia", referencia: "LIC-APP-1", vigenteDesde: "2027-01-01", venceEl: "2028-12-31" };
const L2 = { tipo: "licencia", referencia: "LIC-APP-2", vigenteDesde: "2029-01-01", venceEl: "2030-12-31" };

describe("rutas que escriben, con la credencial de la aplicación", () => {
  let sistema: { id: string; version: number };
  let renovacion: { id: string; version: number };

  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    // Y crm_app no lee el outbox: por eso las inspecciones van con la credencial dueña.
    await expect(sql`select 1 from eventos.outbox`.execute(entorno.dependencias.db)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-PLA-004: POST /stc/sistemas-conectados como crm_app escribe el sistema, lo audita y publica stc.sistema-conectado-registrado en una sola transacción", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, {
      linea: "belgrano",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL",
      instrumento: L1,
      rigeDesde: "2027-03-01",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    sistema = respuesta.json();

    const [fila] = await filaDe("sistemas_conectados", sistema.id);
    expect(fila).toMatchObject({ empresa_id: "concesionaria", linea: "belgrano", version: 1 });
    const auditoria = await ultimaAuditoria(`stc.sistema-conectado/${sistema.id}`);
    expect(auditoria).toMatchObject({ accion: "crear", actor: "usuario:u-concesionario", xmin: fila?.xmin });
    const eventos = await eventosDe("stc.sistema-conectado-registrado", "sistemaId", sistema.id);
    expect(eventos).toEqual([expect.objectContaining({ xmin: fila?.xmin })]);
  });

  it("REQ-PLA-004: PATCH /stc/sistemas-conectados/:id como crm_app cambia el sistema, lo audita y publica stc.sistema-conectado-actualizado en una sola transacción", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${sistema.id}`, {
      version: 1,
      nombre: "STC de BCyL (BS 38)",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);

    const [fila] = await filaDe("sistemas_conectados", sistema.id);
    expect(fila).toMatchObject({ nombre: "STC de BCyL (BS 38)", version: 2 });
    const auditoria = await ultimaAuditoria(`stc.sistema-conectado/${sistema.id}`);
    expect(auditoria).toMatchObject({ accion: "modificar", actor: "usuario:u-concesionario", xmin: fila?.xmin });
    const eventos = await eventosDe("stc.sistema-conectado-actualizado", "sistemaId", sistema.id);
    expect(eventos).toEqual([expect.objectContaining({ xmin: fila?.xmin })]);
  });

  it("REQ-PLA-004: POST /stc/sistemas-conectados/:id/renovaciones como crm_app carga la renovación, la audita y publica stc.renovacion-registrada en una sola transacción", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${sistema.id}/renovaciones`, L2);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    renovacion = respuesta.json();

    const [fila] = await filaDe("renovaciones", renovacion.id);
    expect(fila).toMatchObject({ sistema_id: sistema.id, referencia: "LIC-APP-2", version: 1 });
    const auditoria = await ultimaAuditoria(`stc.renovacion/${renovacion.id}`);
    expect(auditoria).toMatchObject({ accion: "crear", actor: "usuario:u-concesionario", xmin: fila?.xmin });
    const eventos = await eventosDe("stc.renovacion-registrada", "renovacionId", renovacion.id);
    expect(eventos).toEqual([expect.objectContaining({ xmin: fila?.xmin })]);
  });

  it("REQ-PLA-004: PATCH /stc/sistemas-conectados/:id/renovaciones/:renovacionId como crm_app corrige la renovación, la audita y publica stc.renovacion-actualizada en una sola transacción", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "PATCH",
      `${SISTEMAS}/${sistema.id}/renovaciones/${renovacion.id}`,
      { version: 1, referencia: "LIC-APP-2-BIS" },
    );
    expect(respuesta.statusCode, respuesta.body).toBe(200);

    const [fila] = await filaDe("renovaciones", renovacion.id);
    expect(fila).toMatchObject({ referencia: "LIC-APP-2-BIS", version: 2 });
    const auditoria = await ultimaAuditoria(`stc.renovacion/${renovacion.id}`);
    expect(auditoria).toMatchObject({ accion: "modificar", actor: "usuario:u-concesionario", xmin: fila?.xmin });
    const eventos = await eventosDe("stc.renovacion-actualizada", "renovacionId", renovacion.id);
    expect(eventos).toEqual([expect.objectContaining({ xmin: fila?.xmin })]);
  });
});
