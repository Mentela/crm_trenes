// Rutas del peaje máximo contra PostgreSQL real (ADR 0006), con `fastify.inject`: alta con el acto de adjudicación y
// el piso y el tope del PBCP, valores posteriores con su causa, valor vigente por línea, tramo y fecha, UP, autorización
// por recurso y separación de funciones, auditoría, outbox y OpenAPI.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const VALORES = "/peaje/peaje-maximo";
const VIGENTE = "/peaje/peaje-maximo/vigente";
const UP = "/peaje/unidad-de-penalizacion";

const acto = (descripcion: string, fecha: string) => ({ descripcion, fecha });

const adjudicacion = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  causa: "adjudicacion",
  valor: "0.01500",
  acto: acto("Resolución MTR 10/2027 (adjudicación)", "2027-01-10"),
  vigenteDesde: "2027-01-15",
  ...cambios,
});

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function registrar(cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", VALORES, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

const vigente = (usuario: Usuario, consulta: string) => pedir(usuario, "GET", `${VIGENTE}?${consulta}`);

// El outbox y la auditoría se inspeccionan con la dueña: crm_app solo inserta en `eventos.outbox`.
async function eventos(id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown>; version: number }>`
    select datos, version from eventos.outbox
     where tipo = 'peaje.peaje-maximo-registrado' and datos->>'valorId' = ${id} order by seq`.execute(entorno.dbDuena);
  return rows;
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string; despues: Record<string, unknown> }>`
    select accion, actor, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

describe("peaje máximo inicial de una línea", () => {
  it("REQ-PEA-001: se registra con el acto de adjudicación en US$ por TKM con 5 decimales, se audita y publica su evento", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", VALORES, adjudicacion());
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const valor = respuesta.json();
    expect(respuesta.headers.location).toBe(`${VALORES}/${valor.id}`);
    expect(valor).toEqual({
      id: expect.stringMatching(/^pmx_/),
      empresaId: "concesionaria",
      linea: "belgrano",
      causa: "adjudicacion",
      valor: "0.01500",
      componenteRecomposicion: null,
      acto: { descripcion: "Resolución MTR 10/2027 (adjudicación)", fecha: "2027-01-10" },
      vigenteDesde: "2027-01-15",
      vigenteHasta: null,
      tramo: null,
      registradoPor: "usuario:u-concesionario",
      registradoEn: expect.any(String),
    });

    const publicados = await eventos(valor.id);
    expect(publicados).toHaveLength(1);
    expect(publicados[0]?.version).toBe(1);
    expect(publicados[0]?.datos).toEqual({
      valorId: valor.id,
      empresaId: "concesionaria",
      linea: "belgrano",
      causa: "adjudicacion",
      valor: "0.01500",
      componenteRecomposicion: null,
      acto: { descripcion: "Resolución MTR 10/2027 (adjudicación)", fecha: "2027-01-10" },
      vigenteDesde: "2027-01-15",
      vigenteHasta: null,
      tramo: null,
      up: "1.500",
    });
    const auditoria = await auditados(`peaje.peaje-maximo/${valor.id}`);
    expect(auditoria).toMatchObject([{ accion: "crear", actor: "usuario:u-concesionario" }]);
    expect(auditoria[0]?.despues).toMatchObject({ valor: "0.01500", causa: "adjudicacion" });
  });

  it("REQ-PEA-001: fuera del piso o del tope del art. 7 del PBCP de la línea se rechaza con 422 y no queda nada", async () => {
    // PBCP San Martín, art. 7.1 y 7.2: 0,00708 a 0,02034 US$/TKM.
    for (const valor of ["0.00707", "0.02035"]) {
      const respuesta = await pedir(
        USUARIOS.concesionario,
        "POST",
        VALORES,
        adjudicacion({ linea: "san-martin", valor }),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "peaje-maximo-invalido" });
      expect(campos(respuesta)).toEqual(["valor"]);
    }
    const { rows } = await sql`select 1 from peaje.valores_peaje_maximo where linea = 'san-martin'`.execute(entorno.db);
    expect(rows).toEqual([]);
  });

  it("REQ-PEA-001: más de 5 decimales no es un peaje máximo (circular 3, consulta 51)", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", VALORES, adjudicacion({ valor: "0.015001" }));
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["valor"]);
  });

  it("REQ-PEA-001: el primer valor de una línea es el de la adjudicación, y la adjudicación es una sola", async () => {
    const sinAdjudicacion = await pedir(
      USUARIOS.concesionario,
      "POST",
      VALORES,
      adjudicacion({ linea: "san-martin", causa: "actualizacion_anual", valor: "0.01000" }),
    );
    expect(sinAdjudicacion.statusCode).toBe(422);
    expect(campos(sinAdjudicacion)).toEqual(["causa"]);

    const otra = await pedir(USUARIOS.concesionario, "POST", VALORES, adjudicacion({ vigenteDesde: "2027-02-01" }));
    expect(otra.statusCode).toBe(422);
    expect(campos(otra)).toEqual(["causa"]);
  });

  it("REQ-PEA-001: dos adjudicaciones de la misma línea a la vez: entra una sola", async () => {
    const cuerpo = adjudicacion({ linea: "urquiza", valor: "0.01000" });
    const respuestas = await Promise.all([1, 2, 3].map(() => pedir(USUARIOS.concesionario, "POST", VALORES, cuerpo)));
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados[0]).toBe(201);
    expect(estados.slice(1).every((estado) => estado === 422 || estado === 409)).toBe(true);
    const { rows } = await sql`select 1 from peaje.valores_peaje_maximo where linea = 'urquiza'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
  });

  it("cuerpo mal formado: 400 con el detalle por campo", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", VALORES, { linea: "belgrano", valor: 0.015 });
    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json()).toMatchObject({ codigo: "validacion" });
  });
});

describe("valores posteriores, cada uno un registro nuevo", () => {
  let anual: { id: string };

  it("REQ-PEA-001: una actualización anual es un registro nuevo con vigencia, causa y acto; el anterior queda en el historial", async () => {
    anual = await registrar(
      adjudicacion({
        causa: "actualizacion_anual",
        valor: "0.01650",
        acto: acto("Resolución CNRT 5/2028", "2028-01-05"),
        vigenteDesde: "2028-01-15",
      }),
    );
    expect(anual).toMatchObject({ causa: "actualizacion_anual", valor: "0.01650", vigenteDesde: "2028-01-15" });

    const historial = await pedir(USUARIOS.concesionario, "GET", `${VALORES}?linea=belgrano`);
    expect(historial.statusCode, historial.body).toBe(200);
    expect(historial.json().valores.map((v: { causa: string; valor: string }) => [v.causa, v.valor])).toEqual([
      ["adjudicacion", "0.01500"],
      ["actualizacion_anual", "0.01650"],
    ]);
  });

  it("REQ-PEA-001: la recomposición lleva su componente discriminado", async () => {
    const sinComponente = await pedir(
      USUARIOS.concesionario,
      "POST",
      VALORES,
      adjudicacion({ causa: "recomposicion", valor: "0.01800", vigenteDesde: "2029-03-01" }),
    );
    expect(sinComponente.statusCode).toBe(422);
    expect(campos(sinComponente)).toEqual(["componenteRecomposicion"]);

    const recomposicion = await registrar(
      adjudicacion({
        causa: "recomposicion",
        valor: "0.01800",
        componenteRecomposicion: "0.00150",
        acto: acto("Decreto 200/2029 (recomposición)", "2029-02-20"),
        vigenteDesde: "2029-03-01",
      }),
    );
    expect(recomposicion).toMatchObject({ causa: "recomposicion", componenteRecomposicion: "0.00150" });
    const [publicado] = await eventos(recomposicion.id);
    expect(publicado?.datos).toMatchObject({ componenteRecomposicion: "0.00150", up: "1.800" });
  });

  it("REQ-PEA-001: un valor que empezaría antes del último no reescribe el historial", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      VALORES,
      adjudicacion({ causa: "actualizacion_anual", valor: "0.01700", vigenteDesde: "2028-06-01" }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["vigenteDesde"]);
  });

  it("REQ-PEA-001: un incremento temporal de tramo rige en su tramo y entre sus fechas; uno superpuesto se rechaza con 409", async () => {
    const incremento = {
      ...adjudicacion({ causa: "incremento_temporal_tramo", valor: "0.02000", vigenteDesde: "2028-06-01" }),
      acto: acto("Resolución CNRT 9/2028", "2028-05-20"),
      tramo: { ramal: "c3", kmDesde: 10, kmHasta: 20 },
      vigenteHasta: "2028-12-01",
    };
    const tramo = await registrar(incremento);
    expect(tramo).toMatchObject({ tramo: { ramal: "c3", kmDesde: 10, kmHasta: 20 }, vigenteHasta: "2028-12-01" });
    expect((await eventos(tramo.id))[0]?.datos).toMatchObject({ up: null, tramo: { ramal: "c3" } });

    const superpuesto = await pedir(USUARIOS.concesionario, "POST", VALORES, {
      ...incremento,
      tramo: { ramal: "c3", kmDesde: 15, kmHasta: 25 },
      vigenteDesde: "2028-11-01",
      vigenteHasta: "2029-02-01",
    });
    expect(superpuesto.statusCode, superpuesto.body).toBe(409);
    expect(superpuesto.json()).toMatchObject({ codigo: "conflicto" });
  });

  it("REQ-PEA-001: el tramo es de un ramal de esa línea en la red", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", VALORES, {
      ...adjudicacion({ causa: "incremento_temporal_tramo", valor: "0.02000", vigenteDesde: "2030-01-01" }),
      tramo: { ramal: "u1", kmDesde: 0, kmHasta: 5 },
      vigenteHasta: "2030-06-01",
    });
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["tramo.ramal"]);
  });
});

describe("peaje máximo vigente y UP a una fecha", () => {
  it("REQ-PEA-001: para una línea y una fecha hay un único peaje máximo vigente", async () => {
    const casos = [
      ["2027-01-15", "0.01500", "adjudicacion"],
      ["2028-01-14", "0.01500", "adjudicacion"],
      ["2028-01-15", "0.01650", "actualizacion_anual"],
      ["2029-03-01", "0.01800", "recomposicion"],
      ["2050-01-01", "0.01800", "recomposicion"],
    ] as const;
    for (const [fecha, valor, causa] of casos) {
      const respuesta = await vigente(USUARIOS.concesionario, `linea=belgrano&fecha=${fecha}`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      expect(respuesta.json()).toMatchObject({ linea: "belgrano", fecha, valor: { valor, causa } });
    }
    const antes = await vigente(USUARIOS.concesionario, "linea=belgrano&fecha=2027-01-14");
    expect(antes.statusCode).toBe(404);
  });

  it("REQ-PEA-001: para un tramo con incremento vigente, el del tramo; fuera del tramo o de sus fechas, el de la línea", async () => {
    const valorEn = async (consulta: string) => (await vigente(USUARIOS.concesionario, consulta)).json().valor.valor;
    expect(await valorEn("linea=belgrano&fecha=2028-07-01&ramal=c3&km=15")).toBe("0.02000");
    expect(await valorEn("linea=belgrano&fecha=2028-07-01&ramal=c3&km=20")).toBe("0.01650");
    expect(await valorEn("linea=belgrano&fecha=2028-12-01&ramal=c3&km=15")).toBe("0.01650");
    expect(await valorEn("linea=belgrano&fecha=2028-07-01&ramal=c14&km=15")).toBe("0.01650");
    expect(await valorEn("linea=belgrano&fecha=2028-07-01")).toBe("0.01650");

    const soloRamal = await vigente(USUARIOS.concesionario, "linea=belgrano&fecha=2028-07-01&ramal=c3");
    expect(soloRamal.statusCode).toBe(422);
    expect(campos(soloRamal)).toEqual(["km"]);
  });

  it("REQ-PEA-001: la UP a una fecha es 100 veces el peaje máximo de la línea vigente ese día", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "GET", `${UP}?linea=belgrano&fecha=2028-07-01`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    // El incremento del tramo c3 no mueve la UP: es de la línea.
    expect(respuesta.json()).toMatchObject({
      linea: "belgrano",
      fecha: "2028-07-01",
      peajeMaximo: "0.01650",
      up: "1.650",
    });
    const inicial = await pedir(USUARIOS.concesionario, "GET", `${UP}?linea=belgrano&fecha=2027-06-01`);
    expect(inicial.json()).toMatchObject({ peajeMaximo: "0.01500", up: "1.500" });
    const sinPeaje = await pedir(USUARIOS.concesionario, "GET", `${UP}?linea=san-martin&fecha=2027-06-01`);
    expect(sinPeaje.statusCode).toBe(404);
  });

  it("una fecha mal formada no se consulta", async () => {
    const respuesta = await vigente(USUARIOS.concesionario, "linea=belgrano&fecha=2028-02-30");
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["fecha"]);
  });
});

describe("autorización por recurso y separación de funciones", () => {
  it("REQ-PEA-001: un usuario de otra empresa no puede registrar un valor en la línea de la concesionaria", async () => {
    const respuesta = await pedir(
      USUARIOS.otraEmpresa,
      "POST",
      VALORES,
      adjudicacion({ causa: "actualizacion_anual", valor: "0.02000", vigenteDesde: "2031-01-15" }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(404);
    const { rows } = await sql`select 1 from peaje.valores_peaje_maximo where vigente_desde = '2031-01-15'`.execute(
      entorno.db,
    );
    expect(rows).toEqual([]);
  });

  it("REQ-PEA-001: un usuario de otra empresa tampoco ve el historial ni el valor vigente de esa línea", async () => {
    const historial = await pedir(USUARIOS.otraEmpresa, "GET", `${VALORES}?linea=belgrano`);
    expect(historial.statusCode).toBe(200);
    expect(historial.json().valores).toEqual([]);
    expect((await vigente(USUARIOS.otraEmpresa, "linea=belgrano&fecha=2028-07-01")).statusCode).toBe(404);
    const soloUrquiza = await pedir(USUARIOS.soloUrquiza, "GET", `${VALORES}?linea=belgrano`);
    expect(soloUrquiza.json().valores).toEqual([]);
  });

  it("REQ-PEA-001: un operador o un subcontratista con la línea en su alcance no registra el peaje máximo: 403", async () => {
    for (const usuario of [USUARIOS.operador, USUARIOS.subcontratista]) {
      const respuesta = await pedir(
        usuario,
        "POST",
        VALORES,
        adjudicacion({ causa: "actualizacion_anual", valor: "0.02000", vigenteDesde: "2032-01-15" }),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(403);
      expect(respuesta.json()).toMatchObject({ codigo: "prohibido" });
      // Pero sí lo leen: es el tope de su peaje.
      expect((await vigente(usuario, "linea=belgrano&fecha=2028-07-01")).statusCode).toBe(200);
    }
  });

  it("la CNRT lee pero no escribe, y sin token no se entra", async () => {
    const escritura = await pedir(USUARIOS.cnrt, "POST", VALORES, adjudicacion());
    expect(escritura.statusCode).toBe(403);
    expect((await vigente(USUARIOS.cnrt, "linea=belgrano&fecha=2028-07-01")).statusCode).toBe(200);
    expect((await pedir(null, "GET", `${VALORES}?linea=belgrano`)).statusCode).toBe(401);
  });
});

describe("historial paginado y contrato", () => {
  it("el historial se pagina en orden de vigencia con un cursor estable", async () => {
    const primera = await pedir(USUARIOS.concesionario, "GET", `${VALORES}?linea=belgrano&limite=2`);
    const pagina = primera.json();
    expect(pagina.valores).toHaveLength(2);
    expect(pagina.siguiente).toBe(pagina.valores[1].id);
    const segunda = await pedir(
      USUARIOS.concesionario,
      "GET",
      `${VALORES}?linea=belgrano&limite=2&despuesDe=${pagina.siguiente}`,
    );
    const resto = segunda.json();
    expect(resto.valores.map((v: { vigenteDesde: string }) => v.vigenteDesde)).toEqual(["2028-06-01", "2029-03-01"]);
    expect(resto.siguiente).toBeNull();

    // Con el id de un valor que no puede ver, otra empresa no obtiene nada: ni la página ni si existe.
    const ajeno = await pedir(USUARIOS.otraEmpresa, "GET", `${VALORES}?despuesDe=${pagina.siguiente}`);
    expect(ajeno.json()).toEqual({ valores: [], siguiente: null });
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${VALORES}/${pagina.siguiente}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.concesionario, "GET", `${VALORES}/${pagina.siguiente}`)).json()).toMatchObject({
      id: pagina.siguiente,
    });
  });

  it("las rutas se publican en el OpenAPI con sus errores", async () => {
    const openapi = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: object }>>;
    };
    expect(Object.keys(openapi.paths)).toEqual(expect.arrayContaining([VALORES, VIGENTE, UP]));
    expect(Object.keys(openapi.paths[VALORES]?.post?.responses ?? {})).toEqual(
      expect.arrayContaining(["201", "403", "404", "409", "422"]),
    );
  });
});

// ADR 0011: la API atiende como crm_app, no como la dueña de la base. La única ruta que escribe (POST del peaje máximo)
// corre de punta a punta con esa credencial (la del entorno) y se inspecciona con la dueña: la fila del módulo, la
// auditoría y el outbox, que crm_app no puede leer.
describe("las rutas que escriben corren con la credencial de la aplicación (crm_app)", () => {
  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    const { rows: duena } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.dbDuena);
    // La dueña es el rol administrador de DATABASE_URL (`crearBaseDePrueba`).
    expect(duena).toEqual([{ rol: new URL(entorno.base.url).username }]);
  });

  it("REQ-PLA-004: registrar un valor de tramo escribe la fila, la audita y publica el evento en la misma transacción", async () => {
    // Un valor de tramo además lee `red.ramales` (la comprobación del ramal) con la credencial de la aplicación.
    const valor = await registrar({
      ...adjudicacion({ causa: "ramal_c14", valor: "0.02000", vigenteDesde: "2033-01-01" }),
      acto: acto("Resolución CNRT 1/2033 (ramal C-14)", "2032-12-20"),
      tramo: { ramal: "c14", kmDesde: 0, kmHasta: 30 },
      vigenteHasta: "2034-01-01",
    });
    const { rows: filas } = await sql<Record<string, unknown>>`
      select linea, causa, valor::text as valor, ramal, registrado_por from peaje.valores_peaje_maximo
       where id = ${valor.id}`.execute(entorno.dbDuena);
    expect(filas).toEqual([
      {
        linea: "belgrano",
        causa: "ramal_c14",
        valor: "0.02000",
        ramal: "c14",
        registrado_por: "usuario:u-concesionario",
      },
    ]);
    expect(await auditados(`peaje.peaje-maximo/${valor.id}`)).toMatchObject([
      { accion: "crear", actor: "usuario:u-concesionario" },
    ]);
    const publicados = await eventos(valor.id);
    expect(publicados).toHaveLength(1);
    expect(publicados[0]?.datos).toMatchObject({ valorId: valor.id, causa: "ramal_c14", tramo: { ramal: "c14" } });
  });
});
