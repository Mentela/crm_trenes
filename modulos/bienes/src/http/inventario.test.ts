// Rutas del maestro de bienes contra PostgreSQL real (ADR 0006), con `fastify.inject`: alta con las cinco clases y la
// ubicación según el tipo, versiones con autor y fecha, inventario reconstruido a una fecha pasada, alcance del anexo I
// por `ConsultasDeRed` (en memoria), autorización por recurso, auditoría, outbox y OpenAPI.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  // 2027-03-01 a las 12 h en la Argentina.
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const DIA = 24 * 60 * 60 * 1000;

const via = (cambios: Record<string, unknown> = {}) => ({
  clase: "transferido",
  linea: "belgrano",
  tipo: "via",
  descripcion: "Vía principal del km 10 al 11",
  ramal: "c3",
  km: 10.5,
  ...cambios,
});

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function registrar(cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", INVENTARIO, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function editar(id: string, cambios: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "PATCH", `${INVENTARIO}/${id}`, cambios);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(id: string) {
  const { rows } = await sql<{ tipo: string; datos: Record<string, unknown>; version: number }>`
    select tipo, datos, version from eventos.outbox
     where tipo like 'bienes.%' and datos->>'bienId' = ${id} order by seq`.execute(entorno.dbAdmin);
  return rows;
}

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: Record<string, unknown> }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${`bienes.bien/${id}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

const ids = (respuesta: { json(): { bienes: { id: string }[] } }) => respuesta.json().bienes.map((b) => b.id);

describe("alta de un bien en el maestro", () => {
  it("REQ-BIE-001: se registra con clase, línea, tipo y ubicación, como versión 1 con autor y fecha; se audita y publica", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via());
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const bien = respuesta.json();
    expect(respuesta.headers.location).toBe(`${INVENTARIO}/${bien.id}`);
    expect(bien).toEqual({
      id: expect.stringMatching(/^bie_/),
      empresaId: "concesionaria",
      version: 1,
      clase: "transferido",
      linea: "belgrano",
      tipo: "via",
      descripcion: "Vía principal del km 10 al 11",
      ramal: "c3",
      km: 10.5,
      coordenadas: null,
      actoDeAfectacion: null,
      tramoId: "trm_c3",
      autor: "usuario:u-concesionario",
      vigenteDesde: "2027-03-01T15:00:00.000Z",
      vigenteHasta: null,
    });
    expect(await auditados(bien.id)).toEqual([
      expect.objectContaining({ accion: "crear", actor: "usuario:u-concesionario", despues: bien }),
    ]);
    expect(await eventos(bien.id)).toEqual([
      {
        tipo: "bienes.bien-registrado",
        version: 1,
        datos: {
          bienId: bien.id,
          empresaId: "concesionaria",
          version: 1,
          clase: "transferido",
          linea: "belgrano",
          tipo: "via",
          descripcion: "Vía principal del km 10 al 11",
          ramal: "c3",
          km: 10.5,
          coordenadas: null,
          actoDeAfectacion: null,
          tramoId: "trm_c3",
          autor: "usuario:u-concesionario",
          vigenteDesde: "2027-03-01T15:00:00.000Z",
        },
      },
    ]);
  });

  it("REQ-BIE-001: acepta las cinco clases del contrato 1.1.1.20", async () => {
    for (const clase of ["transferido", "instrumental", "material", "incorporado", "resultante_de_obra"]) {
      expect((await registrar(via({ clase, descripcion: `Un bien ${clase}` }))).clase).toBe(clase);
    }
  });

  it("REQ-BIE-001: rechaza un bien sin clase, línea, tipo ni ubicación, con todas las faltas juntas", async () => {
    const sinNada = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, { descripcion: "Algo" });
    expect(sinNada.statusCode).toBe(422);
    expect(sinNada.json()).toMatchObject({ codigo: "bien-invalido" });
    expect(campos(sinNada)).toEqual(["clase", "linea", "tipo"]);

    const sinUbicacion = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via({ ramal: null, km: null }));
    expect(sinUbicacion.statusCode).toBe(422);
    expect(campos(sinUbicacion)).toEqual(["ramal", "km"]);

    const claseInexistente = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via({ clase: "prestado" }));
    expect(claseInexistente.statusCode).toBe(400);
  });

  it("REQ-BIE-001: un inmueble va por coordenadas o por ramal y km; un vehículo o una máquina vial, por línea", async () => {
    const inmueble = await registrar({
      clase: "transferido",
      linea: "belgrano",
      tipo: "inmueble",
      descripcion: "Galpón de la estación Tucumán",
      coordenadas: { lat: -26.82, lon: -65.2 },
    });
    expect(inmueble).toMatchObject({ ramal: null, km: null, coordenadas: { lat: -26.82, lon: -65.2 }, tramoId: null });

    const vehiculo = await registrar({
      clase: "transferido",
      linea: "belgrano",
      tipo: "maquina_vial",
      descripcion: "Retroexcavadora, patente AB123CD",
    });
    expect(vehiculo).toMatchObject({ ramal: null, km: null, coordenadas: null, tramoId: null });

    const conRamal = await pedir(
      USUARIOS.concesionario,
      "POST",
      INVENTARIO,
      via({ tipo: "vehiculo", descripcion: "Camioneta" }),
    );
    expect(conRamal.statusCode).toBe(422);
    expect(campos(conRamal)).toEqual(["ramal", "km"]);
  });

  it("REQ-BIE-001: la línea tiene que existir en la red y el ramal ser de esa línea", async () => {
    const otraLinea = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via({ ramal: "u1" }));
    expect(otraLinea.statusCode).toBe(422);
    expect(otraLinea.json()).toMatchObject({ codigo: "ramal-fuera-de-la-linea" });
    const sinLinea = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via({ linea: "san-martin" }));
    expect(sinLinea.statusCode).toBe(422);
    expect(sinLinea.json()).toMatchObject({ codigo: "linea-inexistente" });
  });
});

describe("alcance territorial del anexo I", () => {
  it("REQ-BIE-008: un bien en un km fuera de los tramos del anexo I se rechaza, según RED a la fecha y en la transacción", async () => {
    const antes = entorno.consultas.length;
    const respuesta = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, via({ km: 150 }));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "fuera-del-anexo-i" });
    expect(campos(respuesta)).toEqual(["km"]);
    expect(entorno.consultas.slice(antes)).toEqual([
      { ramal: "c3", km: 150, fecha: "2027-03-01", enTransaccion: true },
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.versiones_bien where km = 150`.execute(entorno.dbAdmin);
    expect(rows[0]?.n).toBe(0);
  });

  it("REQ-BIE-008: con el acto de afectación del Concedente registrado entra, sin tramo del anexo I", async () => {
    const acto = { referencia: "Resolución MTR 12/2027", fecha: "2027-02-15" };
    const bien = await registrar(via({ km: 150, actoDeAfectacion: acto }));
    expect(bien).toMatchObject({ km: 150, actoDeAfectacion: acto, tramoId: null });
  });

  it("REQ-BIE-008: mover un bien a un km fuera del anexo I también se rechaza, y la versión vigente no cambia", async () => {
    const bien = await registrar(via({ descripcion: "Alcantarilla" }));
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${bien.id}`, {
      version: 1,
      km: 120,
    });
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "fuera-del-anexo-i" });
    expect((await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${bien.id}`)).json()).toEqual(bien);
  });
});

describe("versiones e inventario a una fecha", () => {
  it("REQ-BIE-001: cada cambio crea una versión nueva y conserva la anterior con su autor y su fecha", async () => {
    entorno.reloj.avanzar(DIA); // 2027-03-02
    const bien = await registrar(via({ descripcion: "Puente sobre el río Salí", tipo: "obra_de_arte", km: 20 }));
    entorno.reloj.avanzar(3 * DIA); // 2027-03-05
    const editado = await editar(
      bien.id,
      { version: 1, descripcion: "Puente ferroviario sobre el río Salí", km: 20.25 },
      USUARIOS.colega,
    );
    expect(editado).toMatchObject({
      id: bien.id,
      version: 2,
      descripcion: "Puente ferroviario sobre el río Salí",
      km: 20.25,
      autor: "usuario:u-colega",
      vigenteDesde: "2027-03-05T15:00:00.000Z",
      vigenteHasta: null,
    });

    const versiones = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${bien.id}/versiones`);
    expect(versiones.statusCode).toBe(200);
    expect(versiones.json().versiones).toEqual([{ ...bien, vigenteHasta: "2027-03-05T15:00:00.000Z" }, editado]);

    expect(await auditados(bien.id)).toEqual([
      expect.objectContaining({ accion: "crear" }),
      expect.objectContaining({
        accion: "modificar",
        actor: "usuario:u-colega",
        antes: bien,
        despues: editado,
      }),
    ]);
    expect((await eventos(bien.id)).at(-1)).toMatchObject({
      tipo: "bienes.bien-modificado",
      version: 1,
      datos: { bienId: bien.id, version: 2, km: 20.25, cambios: ["descripcion", "km"], autor: "usuario:u-colega" },
    });
  });

  it("REQ-BIE-001: el inventario se reconstruye tal como estaba en cualquier fecha pasada", async () => {
    entorno.reloj.avanzar(DIA); // 2027-03-06
    const viejo = await registrar(via({ descripcion: "Paso a nivel km 30", tipo: "instalacion", km: 30 }));
    entorno.reloj.avanzar(2 * DIA); // 2027-03-08
    const editado = await editar(viejo.id, { version: 1, clase: "incorporado", km: 31 });
    entorno.reloj.avanzar(2 * DIA); // 2027-03-10
    const nuevo = await registrar(via({ descripcion: "Señal km 40", tipo: "instalacion", km: 40 }));

    const al = async (fecha?: string) => {
      const respuesta = await pedir(
        USUARIOS.concesionario,
        "GET",
        `${INVENTARIO}?limite=200${fecha ? `&fecha=${fecha}` : ""}`,
      );
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      return respuesta.json() as { fecha: string | null; bienes: { id: string; version: number; km: number }[] };
    };
    const de = (inventario: Awaited<ReturnType<typeof al>>, id: string) => inventario.bienes.find((b) => b.id === id);

    // Antes del alta no estaba; el mismo día del alta, la versión 1; después del cambio, la 2; hoy, los dos.
    expect(de(await al("2027-03-05"), viejo.id)).toBeUndefined();
    const el7 = await al("2027-03-07");
    expect(el7.fecha).toBe("2027-03-07");
    expect(de(el7, viejo.id)).toEqual({ ...viejo, vigenteHasta: editado.vigenteDesde });
    expect(de(el7, nuevo.id)).toBeUndefined();
    expect(de(await al("2027-03-08"), viejo.id)).toEqual(editado);
    const hoy = await al();
    expect(hoy.fecha).toBeNull();
    expect(de(hoy, viejo.id)).toEqual(editado);
    expect(de(hoy, nuevo.id)).toEqual(nuevo);

    // Un bien por id a una fecha: la versión que regía; antes de existir, 404.
    const a = (fecha: string) => pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${viejo.id}?fecha=${fecha}`);
    expect((await a("2027-03-07")).json()).toEqual({ ...viejo, vigenteHasta: editado.vigenteDesde });
    expect((await a("2027-03-09")).json()).toEqual(editado);
    expect((await a("2027-03-05")).statusCode).toBe(404);
    expect((await a("2027-02-30")).statusCode).toBe(422);
  });

  it("REQ-BIE-001: una edición con una versión vieja da 409 y no crea versión; sin cambios no crea versión", async () => {
    const bien = await registrar(via({ descripcion: "Muro de contención" }));
    await editar(bien.id, { version: 1, descripcion: "Muro de contención de hormigón" });
    const vieja = await pedir(USUARIOS.colega, "PATCH", `${INVENTARIO}/${bien.id}`, {
      version: 1,
      descripcion: "Otra cosa",
    });
    expect(vieja.statusCode).toBe(409);
    const igual = await editar(bien.id, { version: 2, descripcion: "Muro de contención de hormigón" });
    expect(igual.version).toBe(2);
    const versiones = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${bien.id}/versiones`);
    expect(versiones.json().versiones).toHaveLength(2);
  });

  it("REQ-BIE-001: un cambio de tipo exige la ubicación del tipo nuevo", async () => {
    const bien = await registrar(via({ descripcion: "Zorra de vía", tipo: "material" }));
    const sinQuitarRamal = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${bien.id}`, {
      version: 1,
      tipo: "vehiculo",
    });
    expect(sinQuitarRamal.statusCode).toBe(422);
    expect(campos(sinQuitarRamal)).toEqual(["ramal", "km"]);
    const porLinea = await editar(bien.id, { version: 1, tipo: "vehiculo", ramal: null, km: null });
    expect(porLinea).toMatchObject({ tipo: "vehiculo", ramal: null, km: null, tramoId: null, version: 2 });
  });
});

describe("autorización por recurso", () => {
  let propio: { id: string };
  let ajeno: { id: string };

  beforeAll(async () => {
    propio = await registrar(via({ descripcion: "Bien de la concesionaria" }));
    ajeno = await registrar(via({ descripcion: "Bien de otra empresa" }), USUARIOS.otraEmpresa);
  });

  it("REQ-BIE-001: el alta toma la empresa del usuario autenticado, nunca la del cuerpo", async () => {
    const bien = await registrar(via({ empresaId: "otra-concesionaria", descripcion: "Con empresa en el cuerpo" }));
    expect(bien.empresaId).toBe("concesionaria");
    expect(ajeno).toMatchObject({ empresaId: "otra-concesionaria" });
  });

  it("REQ-BIE-001: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar", async () => {
    const suyos = await pedir(USUARIOS.otraEmpresa, "GET", `${INVENTARIO}?limite=200`);
    expect(ids(suyos)).toEqual([ajeno.id]);
    const aLaFecha = await pedir(USUARIOS.otraEmpresa, "GET", `${INVENTARIO}?limite=200&fecha=2027-12-31`);
    expect(ids(aLaFecha)).toEqual([ajeno.id]);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${INVENTARIO}/${propio.id}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${INVENTARIO}/${propio.id}/versiones`)).statusCode).toBe(404);
    const modificar = await pedir(USUARIOS.otraEmpresa, "PATCH", `${INVENTARIO}/${propio.id}`, {
      version: 1,
      descripcion: "Ajeno",
    });
    expect(modificar.statusCode).toBe(404);
    const concesionaria = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}?limite=200`);
    expect(ids(concesionaria)).toContain(propio.id);
    expect(ids(concesionaria)).not.toContain(ajeno.id);
    expect((await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${ajeno.id}`)).statusCode).toBe(404);
  });

  it("REQ-BIE-001: el alta rechaza una línea o un ramal fuera del alcance del usuario", async () => {
    const lineaAjena = await pedir(USUARIOS.soloUrquiza, "POST", INVENTARIO, via());
    expect(lineaAjena.statusCode).toBe(404);
    const ramalAjeno = await pedir(USUARIOS.subcontratistaC3, "POST", INVENTARIO, via({ ramal: "c14" }));
    expect(ramalAjeno.statusCode).toBe(404);
    // Un vehículo de toda la línea no es de un solo ramal: quien está restringido a ramales no lo da de alta.
    const porLinea = await pedir(USUARIOS.subcontratistaC3, "POST", INVENTARIO, {
      clase: "transferido",
      linea: "belgrano",
      tipo: "vehiculo",
      descripcion: "Camioneta",
    });
    expect(porLinea.statusCode).toBe(404);
    expect((await registrar(via({ descripcion: "Del subcontratista" }), USUARIOS.subcontratistaC3)).ramal).toBe("c3");
  });

  it("REQ-BIE-001: mover un bien a un ramal fuera del alcance se rechaza; la empresa no cambia nunca", async () => {
    const bien = await registrar(via({ descripcion: "Bien del C-3" }), USUARIOS.subcontratistaC3);
    const mover = await pedir(USUARIOS.subcontratistaC3, "PATCH", `${INVENTARIO}/${bien.id}`, {
      version: 1,
      ramal: "c14",
    });
    expect(mover.statusCode).toBe(404);
    const conEmpresa = await editar(bien.id, { version: 1, empresaId: "otra-concesionaria", km: 11 });
    expect(conEmpresa).toMatchObject({ empresaId: "concesionaria", version: 2, km: 11 });
    // Un usuario con todo Belgrano sí lo mueve, y el subcontratista del C-3 deja de verlo.
    const movido = await editar(bien.id, { version: 2, ramal: "c14", km: 11 });
    expect(movido).toMatchObject({ ramal: "c14", tramoId: "trm_c14" });
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", `${INVENTARIO}/${bien.id}`)).statusCode).toBe(404);
    const delC3 = await pedir(USUARIOS.subcontratistaC3, "GET", `${INVENTARIO}?limite=200`);
    expect(ids(delC3)).not.toContain(bien.id);
  });

  it("REQ-BIE-001: la CNRT lee el inventario pero no escribe; sin token, 401", async () => {
    expect((await pedir(USUARIOS.cnrt, "GET", `${INVENTARIO}/${propio.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "POST", INVENTARIO, via())).statusCode).toBe(403);
    const editarCnrt = await pedir(USUARIOS.cnrt, "PATCH", `${INVENTARIO}/${propio.id}`, { version: 1, km: 12 });
    expect(editarCnrt.statusCode).toBe(403);
    expect((await pedir(null, "GET", INVENTARIO)).statusCode).toBe(401);
  });

  it("el listado pagina por id y filtra por línea, ramal, clase y tipo", async () => {
    const primera = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}?limite=2`);
    const pagina = primera.json();
    expect(pagina.bienes).toHaveLength(2);
    expect(pagina.siguiente).toBe(pagina.bienes[1].id);
    const segunda = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}?limite=2&despuesDe=${pagina.siguiente}`);
    expect(segunda.json().bienes[0].id > pagina.siguiente).toBe(true);
    const filtrado = await pedir(
      USUARIOS.concesionario,
      "GET",
      `${INVENTARIO}?limite=200&linea=belgrano&ramal=c3&clase=material&tipo=via`,
    );
    const bienes = filtrado.json().bienes as { ramal: string; clase: string; tipo: string }[];
    expect(bienes.length).toBeGreaterThan(0);
    expect(bienes.every((b) => b.ramal === "c3" && b.clase === "material" && b.tipo === "via")).toBe(true);
  });
});

describe("contrato OpenAPI", () => {
  it("documenta las rutas del maestro con sus errores", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
    };
    expect(Object.keys(documento.paths["/bienes/inventario"] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths["/bienes/inventario/{id}"] ?? {})).toEqual(["get", "patch"]);
    expect(Object.keys(documento.paths["/bienes/inventario/{id}/versiones"] ?? {})).toEqual(["get"]);
    expect(Object.keys(documento.paths["/bienes/inventario"]?.post?.responses ?? {})).toEqual([
      "201",
      "400",
      "401",
      "403",
      "404",
      "409",
      "422",
    ]);
  });
});
