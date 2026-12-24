// Ruta de lectura de los avisos de la comunicación del sistema de tráfico contra PostgreSQL real (ADR 0006), con
// `fastify.inject`: quién los lee, de qué empresa y líneas, en qué orden y de a páginas.
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarComunicacionesPendientes, registrarComunicacion, registrarDecision } from "../aplicacion/index.ts";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const AVISOS = "/trafico/avisos-de-comunicacion";
const LINEAS = ["belgrano", "san-martin", "urquiza"];
const transicion = { firmaDelContrato: "2026-11-02", tomaDePosesion: "2027-03-01" };

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
  await avisar("concesionaria", "2027-01-29");
  await avisar("otra", "2027-01-29");
});

afterAll(() => entorno?.cerrar());

const avisar = (empresa: string, dia: string, lineas = LINEAS) =>
  avisarComunicacionesPendientes(entorno.db, new Date(`${dia}T06:23:00-03:00`), {
    concesion: { empresa, lineas, ...transicion },
  });

const pedir = async (usuario: Usuario | null, consulta = "") =>
  entorno.app.inject({
    method: "GET",
    url: `${AVISOS}${consulta}`,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
  });

type Aviso = { id: string; empresaId: string; linea: string; resuelto: boolean };

async function leer(usuario: Usuario, consulta = ""): Promise<{ avisos: Aviso[]; siguiente: string | null }> {
  const respuesta = await pedir(usuario, consulta);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

async function decidirYComunicar(empresa: string, linea: string) {
  const usuario = concesionarioDe(empresa);
  const decision = await registrarDecision(entorno.dependencias, usuario, {
    linea,
    ...transicion,
    decision: "mantener_bcyl",
    decididaEl: "2026-12-10",
  });
  await registrarComunicacion(entorno.dependencias, usuario, decision.id, {
    version: decision.version,
    comunicadaEl: "2027-01-10",
    referencia: "NO-1",
    constancia: { tipo: "application/pdf", contenido: new TextEncoder().encode("%PDF-1.7\n% constancia\n") },
  });
}

describe("lectura de los avisos", () => {
  it("REQ-TRA-002: el concesionario lee los avisos de su empresa, con lo que falta y los días", async () => {
    const { avisos, siguiente } = await leer(USUARIOS.concesionario);
    expect(siguiente).toBeNull();
    expect(avisos.map((v) => v.linea).sort()).toEqual(LINEAS);
    expect(avisos.find((v) => v.linea === "belgrano")).toEqual({
      id: expect.stringMatching(/^avt_/),
      empresaId: "concesionaria",
      linea: "belgrano",
      decisionId: null,
      falta: "decision",
      hito: "toma-de-posesion",
      umbralDias: 30,
      vencido: false,
      venceEl: "2027-02-28",
      // «Hoy» es el 15 de enero de 2027.
      restanteDias: 44,
      emitidoEn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      resuelto: false,
    });
  });

  it("REQ-TRA-002: cada empresa lee solo los suyos, aunque su alcance llegue a otra (contrato 7.2.10.2)", async () => {
    const conAmbas: Usuario = {
      ...concesionarioDe("otra"),
      alcance: { empresas: ["otra", "concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    };
    for (const usuario of [concesionarioDe("otra"), conAmbas]) {
      const { avisos } = await leer(usuario);
      expect(avisos).toHaveLength(3);
      expect(new Set(avisos.map((v) => v.empresaId))).toEqual(new Set(["otra"]));
    }
    expect((await leer(concesionarioDe("sin-avisos"))).avisos).toEqual([]);
  });

  it("REQ-TRA-002: un usuario con una sola línea a cargo lee los de esa línea", async () => {
    expect((await leer(USUARIOS.deBelgrano)).avisos.map((v) => v.linea)).toEqual(["belgrano"]);
    expect((await leer(USUARIOS.deBelgrano, "?linea=urquiza")).avisos).toEqual([]);
    expect((await leer(USUARIOS.concesionario, "?linea=urquiza")).avisos.map((v) => v.linea)).toEqual(["urquiza"]);
  });

  it("REQ-TRA-002: ningún otro rol los lee: 403; sin token, 401", async () => {
    const conRoles = (roles: Usuario["roles"]): Usuario => ({ ...USUARIOS.concesionario, id: "u-x", roles });
    for (const usuario of [
      USUARIOS.subcontratista,
      USUARIOS.otraEmpresa,
      USUARIOS.cnrt,
      conRoles(["subcontratista"]),
      conRoles(["operador"]),
      conRoles(["concesionario", "operador"]),
    ]) {
      const respuesta = await pedir(usuario);
      expect(respuesta.statusCode, usuario.roles.join()).toBe(403);
    }
    expect((await pedir(null)).statusCode).toBe(401);
  });

  it("REQ-TRA-002: primero los que siguen sin resolver y, en cada grupo, los últimos; las páginas no repiten ni saltean", async () => {
    const usuario = concesionarioDe("paginada");
    await avisar("paginada", "2027-01-29");
    await avisar("paginada", "2027-03-01");
    await avisar("paginada", "2027-03-03");
    // Urquiza comunica: sus avisos quedan resueltos y van al final aunque sean de los últimos.
    await decidirYComunicar("paginada", "urquiza");
    const { rows } = await sql<{ id: string; linea: string }>`
      select id, linea from trafico.avisos_de_comunicacion where empresa_id = 'paginada'
       order by emitido_en desc, id desc`.execute(entorno.db);
    const esperados = [...rows.filter((r) => r.linea !== "urquiza"), ...rows.filter((r) => r.linea === "urquiza")];
    expect(esperados).toHaveLength(18);

    const leidos: Aviso[] = [];
    let siguiente: string | null = null;
    let paginas = 0;
    do {
      const pagina = await leer(usuario, `?limite=5${siguiente ? `&despuesDe=${siguiente}` : ""}`);
      leidos.push(...pagina.avisos);
      siguiente = pagina.siguiente;
      paginas++;
    } while (siguiente && paginas < 10);
    expect(paginas).toBe(4);
    expect(leidos.map((v) => v.id)).toEqual(esperados.map((r) => r.id));
    expect(leidos.map((v) => v.resuelto)).toEqual(esperados.map((r) => r.linea === "urquiza"));
  });

  it("REQ-TRA-002: si una línea comunica entre dos páginas, no se pierde ningún aviso sin resolver", async () => {
    const usuario = concesionarioDe("entre-paginas");
    await avisar("entre-paginas", "2027-01-29", ["urquiza"]);
    await avisar("entre-paginas", "2027-01-29", ["belgrano"]);
    const primera = await leer(usuario, "?limite=1");
    expect(primera.avisos.map((v) => v.linea)).toEqual(["belgrano"]);
    // Con el último de la página ya resuelto, un cursor con solo su id saltearía Urquiza.
    await decidirYComunicar("entre-paginas", "belgrano");
    const segunda = await leer(usuario, `?limite=1&despuesDe=${primera.siguiente}`);
    expect(segunda.avisos.map((v) => v.linea)).toEqual(["urquiza"]);
  });

  it("REQ-TRA-002: un filtro mal formado es un 400 y un cursor que no es de este listado, un 422", async () => {
    for (const consulta of ["?limite=0", "?limite=201", "?linea=roca"]) {
      expect((await pedir(USUARIOS.concesionario, consulta)).statusCode, consulta).toBe(400);
    }
    const id = "avt_00000000-0000-4000-8000-000000000001";
    for (const cursor of [
      "x",
      id,
      ...[`2|2027-01-29T09:23:00.000000Z|${id}`, `0|2027-02-30T09:23:00.000000Z|${id}`, `0|ayer|${id}`].map((c) =>
        Buffer.from(c).toString("base64url"),
      ),
    ]) {
      const respuesta = await pedir(USUARIOS.concesionario, `?despuesDe=${cursor}`);
      expect(respuesta.statusCode, cursor).toBe(422);
      expect(respuesta.json().codigo).toBe("cursor-invalido");
    }
  });

  it("REQ-TRA-002: el OpenAPI documenta la ruta con su respuesta y sus errores", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { get?: { summary?: string; responses: Record<string, unknown> } }>;
    };
    const ruta = paths[AVISOS]?.get;
    expect(ruta?.summary).toContain("REQ-TRA-002");
    expect(Object.keys(ruta?.responses ?? {})).toEqual(["200", "400", "401", "403", "422"]);
  });
});
