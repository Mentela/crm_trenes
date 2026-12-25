// Rutas de la ocupación de los inmuebles (REQ-BIE-004) contra PostgreSQL real (ADR 0006), con `fastify.inject`: zona
// y carácter obligatorios, estado libre u ocupado del inmueble, autorización a través del inmueble y por el ramal de la
// zona, y la identidad del ocupante reservada: se guarda, ninguna ruta la devuelve a ningún rol y la auditoría no
// guarda ni el valor ni su SHA-256.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, idDeTexto, prepararEntorno, textosDelRegistro, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OCUPACIONES = "/bienes/ocupaciones";

const POLIGONO = [
  { lat: -24.78, lon: -65.41 },
  { lat: -24.78, lon: -65.4 },
  { lat: -24.79, lon: -65.4 },
];

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function inmueble(cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", INVENTARIO, {
    clase: "transferido",
    linea: "belgrano",
    tipo: "inmueble",
    descripcion: "Terreno aledaño a la estación",
    ramal: "c3",
    km: 25,
    ...cambios,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string };
}

async function ocupar(cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", OCUPACIONES, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

describe("alta de una ocupación", () => {
  it("REQ-BIE-004: una ocupación se guarda con su zona (polígono) y su carácter, se audita y se publica", async () => {
    const { id: bienId } = await inmueble();
    const respuesta = await pedir(USUARIOS.concesionario, "POST", OCUPACIONES, {
      bienId,
      zona: { poligono: POLIGONO },
      caracter: "usurpacion",
      detalle: "Viviendas precarias sobre el lote",
      desde: "2026-12-01",
      empresaId: "otra-concesionaria",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const ocupacion = respuesta.json();
    expect(respuesta.headers.location).toBe(`${OCUPACIONES}/${ocupacion.id}`);
    expect(ocupacion).toEqual({
      id: expect.stringMatching(/^ocu_/),
      bienId,
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      zona: { poligono: POLIGONO, tramo: null },
      caracter: "usurpacion",
      detalle: "Viviendas precarias sobre el lote",
      desde: "2026-12-01",
      liberadaEl: null,
      version: 1,
      registradaPor: "usuario:u-concesionario",
      registradaEn: "2027-03-01T15:00:00.000Z",
      actualizadaPor: "usuario:u-concesionario",
      actualizadaEn: "2027-03-01T15:00:00.000Z",
    });
    const { rows: auditoria } = await sql<{ accion: string; despues: unknown }>`
      select accion, despues from auditoria.registro where recurso = ${`bienes.ocupacion/${ocupacion.id}`}`.execute(
      entorno.dbAdmin,
    );
    // T1-499: el detalle puede nombrar a quien ocupa; va a la tabla reservada y la auditoría lleva su id.
    expect(auditoria).toEqual([
      {
        accion: "crear",
        despues: {
          ...ocupacion,
          detalle: "[reservado]",
          textosGuardados: [{ campo: "detalle", id: idDeTexto() }],
        },
      },
    ]);
    expect(await textosDelRegistro(entorno.dbAdmin, auditoria[0]?.despues)).toEqual({
      detalle: "Viviendas precarias sobre el lote",
    });
    const { rows: eventos } = await sql<{ tipo: string; datos: Record<string, unknown> }>`
      select tipo, datos from eventos.outbox where datos->>'ocupacionId' = ${ocupacion.id}`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([
      {
        tipo: "bienes.ocupacion-registrada",
        datos: expect.objectContaining({ ocupacionId: ocupacion.id, bienId, caracter: "usurpacion", version: 1 }),
      },
    ]);
  });

  it("REQ-BIE-004: o con un tramo de ramal y km, que toma el ramal de la ocupación y tiene que ser de la línea", async () => {
    const { id: bienId } = await inmueble();
    const ocupacion = await ocupar({
      bienId,
      zona: { tramo: { ramal: "c14", kmDesde: 3.5, kmHasta: 4 } },
      caracter: "instalacion_municipal",
    });
    expect(ocupacion).toMatchObject({
      ramal: "c14",
      zona: { poligono: null, tramo: { ramal: "c14", kmDesde: 3.5, kmHasta: 4 } },
    });
    const otraLinea = await pedir(USUARIOS.concesionario, "POST", OCUPACIONES, {
      bienId,
      zona: { tramo: { ramal: "u1", kmDesde: 1, kmHasta: 2 } },
      caracter: "intrusion",
    });
    expect(otraLinea.statusCode).toBe(422);
    expect(otraLinea.json().codigo).toBe("ramal-fuera-de-la-linea");
  });

  it("REQ-BIE-004: no se guarda sin zona ni carácter, y solo sobre un inmueble", async () => {
    const { id: bienId } = await inmueble();
    const sinNada = await pedir(USUARIOS.concesionario, "POST", OCUPACIONES, { bienId, ocupante: "Alguien" });
    expect(sinNada.statusCode).toBe(422);
    expect(sinNada.json().codigo).toBe("ocupacion-invalida");
    expect(campos(sinNada)).toEqual(["zona", "caracter"]);
    const { rows } = await sql<{
      n: number;
    }>`select count(*)::int as n from bienes.ocupaciones where bien_id = ${bienId}`.execute(entorno.dbAdmin);
    expect(rows[0]?.n).toBe(0);

    const via = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, {
      clase: "transferido",
      linea: "belgrano",
      tipo: "via",
      descripcion: "Vía",
      ramal: "c3",
      km: 5,
    });
    const sobreVia = await pedir(USUARIOS.concesionario, "POST", OCUPACIONES, {
      bienId: via.json().id,
      zona: { poligono: POLIGONO },
      caracter: "intrusion",
    });
    expect(sobreVia.statusCode).toBe(422);
    expect(sobreVia.json().codigo).toBe("bien-no-inmueble");
  });
});

describe("estado de ocupación del inmueble", () => {
  it("REQ-BIE-004: cada inmueble queda libre u ocupado según sus ocupaciones y su relevamiento", async () => {
    const { id: bienId } = await inmueble();
    const estado = async () => (await pedir(USUARIOS.cnrt, "GET", `${INVENTARIO}/${bienId}/ocupacion`)).json();
    expect(await estado()).toEqual({ bienId, estado: "sin_relevar", ocupaciones: [] });

    const relevamiento = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, {
      bienId,
      existencia: "verificada",
      estadoFisico: "Bueno",
      estadoJuridico: "Sin litigios",
      fecha: "2027-02-28",
      responsable: "Equipo conjunto",
    });
    expect(relevamiento.statusCode, relevamiento.body).toBe(201);
    expect((await estado()).estado).toBe("libre");

    const ocupacion = await ocupar({ bienId, zona: { poligono: POLIGONO }, caracter: "uso_operador_pasajeros" });
    expect(await estado()).toEqual({ bienId, estado: "ocupado", ocupaciones: [ocupacion] });

    const liberada = await pedir(USUARIOS.concesionario, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      liberadaEl: "2027-03-01",
    });
    expect(liberada.statusCode, liberada.body).toBe(200);
    expect((await estado()).estado).toBe("libre");

    const via = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, {
      clase: "transferido",
      linea: "belgrano",
      tipo: "via",
      descripcion: "Vía",
      ramal: "c3",
      km: 6,
    });
    expect((await pedir(USUARIOS.cnrt, "GET", `${INVENTARIO}/${via.json().id}/ocupacion`)).statusCode).toBe(422);
  });
});

describe("edición y alcance", () => {
  it("REQ-BIE-004: mover una ocupación a un ramal fuera del alcance se rechaza; dentro del alcance, se mueve", async () => {
    const { id: bienId } = await inmueble();
    const ocupacion = await ocupar(
      { bienId, zona: { tramo: { ramal: "c3", kmDesde: 25, kmHasta: 25.2 } }, caracter: "intrusion" },
      USUARIOS.subcontratistaC3,
    );
    const afuera = await pedir(USUARIOS.subcontratistaC3, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      zona: { tramo: { ramal: "c14", kmDesde: 1, kmHasta: 2 } },
    });
    expect(afuera.statusCode).toBe(404);
    expect((await pedir(USUARIOS.concesionario, "GET", `${OCUPACIONES}/${ocupacion.id}`)).json().ramal).toBe("c3");

    const movida = await pedir(USUARIOS.concesionario, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      zona: { tramo: { ramal: "c14", kmDesde: 1, kmHasta: 2 } },
      empresaId: "otra-concesionaria",
    });
    expect(movida.statusCode, movida.body).toBe(200);
    expect(movida.json()).toMatchObject({ empresaId: "concesionaria", ramal: "c14", version: 2 });
    // Ahora está en el C-14: el subcontratista del C-3 ya no la ve.
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", `${OCUPACIONES}/${ocupacion.id}`)).statusCode).toBe(404);
    const vieja = await pedir(USUARIOS.concesionario, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      caracter: "usurpacion",
    });
    expect(vieja.statusCode).toBe(409);
    const sinCaracter = await pedir(USUARIOS.concesionario, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 2,
      caracter: null,
    });
    expect(sinCaracter.statusCode).toBe(422);
    expect(campos(sinCaracter)).toEqual(["caracter"]);
  });

  it("REQ-BIE-004: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar", async () => {
    const { id: bienId } = await inmueble();
    const ocupacion = await ocupar({ bienId, zona: { poligono: POLIGONO }, caracter: "usurpacion" });
    const ajeno = await inmueble({ descripcion: "Inmueble de la otra empresa" }, USUARIOS.otraEmpresa);
    const suya = await ocupar(
      { bienId: ajeno.id, zona: { poligono: POLIGONO }, caracter: "intrusion" },
      USUARIOS.otraEmpresa,
    );

    const listado = await pedir(USUARIOS.otraEmpresa, "GET", `${OCUPACIONES}?limite=200`);
    expect(listado.statusCode).toBe(200);
    expect((listado.json().ocupaciones as { id: string }[]).map((o) => o.id)).toEqual([suya.id]);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${OCUPACIONES}?bienId=${bienId}`)).json().ocupaciones).toEqual(
      [],
    );
    const ajenaPorId = await pedir(USUARIOS.otraEmpresa, "GET", `${OCUPACIONES}/${ocupacion.id}`);
    expect(ajenaPorId.statusCode).toBe(404);
    // El 404 es igual al de una ocupación que no existe: no nombra el inmueble.
    expect(ajenaPorId.json()).toMatchObject({ title: "Ocupacion no encontrado", detail: ocupacion.id });
    expect(ajenaPorId.body).not.toContain(bienId);
    expect(
      (
        await pedir(USUARIOS.otraEmpresa, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
          version: 1,
          caracter: "intrusion",
        })
      ).statusCode,
    ).toBe(404);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${INVENTARIO}/${bienId}/ocupacion`)).statusCode).toBe(404);
    expect(
      (
        await pedir(USUARIOS.otraEmpresa, "POST", OCUPACIONES, {
          bienId,
          zona: { poligono: POLIGONO },
          caracter: "otra",
          detalle: "x",
        })
      ).statusCode,
    ).toBe(404);
    // La CNRT lee en todo su alcance, pero no escribe.
    expect((await pedir(USUARIOS.cnrt, "GET", `${OCUPACIONES}/${ocupacion.id}`)).statusCode).toBe(200);
    expect(
      (await pedir(USUARIOS.cnrt, "POST", OCUPACIONES, { bienId, zona: { poligono: POLIGONO }, caracter: "intrusion" }))
        .statusCode,
    ).toBe(403);
  });
});

describe("identidad del ocupante (reservada)", () => {
  // Un nombre y un DNI: datos chicos que se recuperarían probando candidatos contra un SHA-256 simple.
  const IDENTIDAD = "Juan Carlos Pereyra, DNI 23456789";
  const NUEVA = "María Fernández, DNI 30111222";

  it("REQ-BIE-004: se guarda en una tabla reservada, pero ninguna ruta la devuelve a ningún rol", async () => {
    const { id: bienId } = await inmueble({ ramal: "c3", km: 30 });
    const creada = await pedir(USUARIOS.concesionario, "POST", OCUPACIONES, {
      bienId,
      zona: { tramo: { ramal: "c3", kmDesde: 30, kmHasta: 30.1 } },
      caracter: "usurpacion",
      ocupante: IDENTIDAD,
    });
    expect(creada.statusCode, creada.body).toBe(201);
    const ocupacion = creada.json();
    const editada = await pedir(USUARIOS.concesionario, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      detalle: "Casa precaria",
    });
    expect(editada.statusCode, editada.body).toBe(200);

    const { rows } = await sql<{ identidad: string }>`
      select identidad from bienes.ocupantes where ocupacion_id = ${ocupacion.id}`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ identidad: IDENTIDAD }]);
    const { rows: comentario } = await sql<{ c: string }>`
      select obj_description('bienes.ocupantes'::regclass) as c`.execute(entorno.dbAdmin);
    expect(comentario[0]?.c).toMatch(/^reservado/);

    const respuestas = [creada.body, editada.body];
    const usuarios = [USUARIOS.concesionario, USUARIOS.subcontratistaC3, USUARIOS.operador, USUARIOS.cnrt];
    const rutas = [
      OCUPACIONES,
      `${OCUPACIONES}?bienId=${bienId}`,
      `${OCUPACIONES}?limite=200&vigentes=true`,
      `${OCUPACIONES}/${ocupacion.id}`,
      `${INVENTARIO}/${bienId}/ocupacion`,
      `${INVENTARIO}/${bienId}`,
      `${INVENTARIO}/${bienId}/versiones`,
      `${INVENTARIO}?limite=200`,
      `${RELEVAMIENTOS}?limite=200`,
    ];
    for (const usuario of usuarios) {
      for (const ruta of rutas) {
        const respuesta = await pedir(usuario, "GET", ruta);
        expect(respuesta.statusCode, `${usuario.id} ${ruta}: ${respuesta.body}`).toBe(200);
        respuestas.push(respuesta.body);
      }
    }
    // Todos ven la ocupación (están dentro del alcance), pero en ninguna respuesta aparece la identidad.
    expect(respuestas.filter((cuerpo) => cuerpo.includes(ocupacion.id)).length).toBeGreaterThan(usuarios.length * 3);
    for (const cuerpo of respuestas) {
      expect(cuerpo).not.toContain("Pereyra");
      expect(cuerpo).not.toContain("23456789");
      expect(cuerpo).not.toContain("ocupante");
    }
  });

  it("REQ-BIE-004: la auditoría y el outbox guardan solo el id del registro, ni el valor ni su SHA-256", async () => {
    const { id: bienId } = await inmueble();
    const ocupacion = await ocupar({
      bienId,
      zona: { poligono: POLIGONO },
      caracter: "usurpacion",
      ocupante: IDENTIDAD,
    });
    const cambio = await pedir(USUARIOS.colega, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 1,
      ocupante: NUEVA,
    });
    expect(cambio.statusCode, cambio.body).toBe(200);
    expect(cambio.json().version).toBe(2);
    const borrado = await pedir(USUARIOS.colega, "PATCH", `${OCUPACIONES}/${ocupacion.id}`, {
      version: 2,
      ocupante: null,
    });
    expect(borrado.statusCode, borrado.body).toBe(200);
    const { rows: guardada } = await sql<{ identidad: string | null }>`
      select identidad from bienes.ocupantes where ocupacion_id = ${ocupacion.id}`.execute(entorno.dbAdmin);
    expect(guardada).toEqual([{ identidad: null }]);

    const { rows: registros } = await sql<{ recurso: string; accion: string; antes: unknown; despues: unknown }>`
      select recurso, accion, antes, despues from auditoria.registro order by secuencia`.execute(entorno.dbAdmin);
    expect(registros.filter((r) => r.recurso === `bienes.ocupante/${ocupacion.id}`)).toEqual([
      {
        recurso: `bienes.ocupante/${ocupacion.id}`,
        accion: "crear",
        antes: null,
        despues: { ocupacionId: ocupacion.id },
      },
      {
        recurso: `bienes.ocupante/${ocupacion.id}`,
        accion: "modificar",
        antes: null,
        despues: { ocupacionId: ocupacion.id },
      },
      {
        recurso: `bienes.ocupante/${ocupacion.id}`,
        accion: "modificar",
        antes: null,
        despues: { ocupacionId: ocupacion.id },
      },
    ]);
    const { rows: outbox } = await sql<{ datos: unknown }>`select datos from eventos.outbox`.execute(entorno.dbAdmin);
    const guardado = JSON.stringify([registros, outbox]);
    for (const valor of [IDENTIDAD, NUEVA]) {
      const sha256 = createHash("sha256").update(valor).digest("hex");
      expect(guardado).not.toContain(valor);
      expect(guardado).not.toContain("23456789");
      expect(guardado).not.toContain("30111222");
      expect(guardado).not.toContain(sha256);
      expect(guardado).not.toContain(Buffer.from(sha256, "hex").toString("base64"));
    }
  });
});
