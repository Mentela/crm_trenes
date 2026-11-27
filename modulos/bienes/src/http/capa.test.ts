// Ruta de la capa geográfica de bienes contra PostgreSQL real (ADR 0006), con `fastify.inject`: cada bien ubicado por
// ramal y km con el estado de su tramo según `ConsultasDeRed` (en memoria, con la situación de cada tramo), el alcance
// filtrado en SQL y la paginación.
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, type TramoDePrueba, USUARIOS } from "../entorno.test-utils.ts";

const TRAMOS_CON_SITUACION: readonly TramoDePrueba[] = [
  { tramoId: "trm_c3", linea: "belgrano", ramal: "c3", kmDesde: 0, kmHasta: 100, situacion: "en-operacion" },
  { tramoId: "trm_c3b", linea: "belgrano", ramal: "c3", kmDesde: 100, kmHasta: 200, situacion: "en-traspaso" },
  {
    tramoId: "trm_c14",
    linea: "belgrano",
    ramal: "c14",
    kmDesde: 0,
    kmHasta: 500,
    situacion: "clausurado-transitorio",
  },
  { tramoId: "trm_u1", linea: "urquiza", ramal: "u1", kmDesde: 0, kmHasta: 50, situacion: null },
];

let entorno: Entorno;
const ids: Record<string, string> = {};

const CAPA = "/bienes/capa";

async function pedir(usuario: Usuario | null, url: string, metodo: "GET" | "POST" = "GET", cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function registrar(nombre: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "/bienes/inventario", "POST", {
    clase: "transferido",
    linea: "belgrano",
    descripcion: nombre,
    ...cuerpo,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  ids[nombre] = respuesta.json().id;
}

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00", { tramos: TRAMOS_CON_SITUACION });
  await registrar("Vía del km 10", { tipo: "via", ramal: "c3", km: 10 });
  await registrar("Puente del km 150", { tipo: "obra_de_arte", ramal: "c3", km: 150.25 });
  await registrar("Vía del C-14", { tipo: "via", ramal: "c14", km: 20 });
  await registrar("Estación del U-1", { tipo: "estacion", linea: "urquiza", ramal: "u1", km: 5 });
  await registrar("Galpón afectado", {
    tipo: "instalacion",
    ramal: "c3",
    km: 250,
    actoDeAfectacion: { referencia: "Resolución 12/2027 del Ministerio", fecha: "2027-02-01" },
  });
  await registrar("Camión", { tipo: "vehiculo" });
  await registrar("Casa por coordenadas", { tipo: "inmueble", coordenadas: { lat: -26.8, lon: -65.2 } });
  await registrar("Vía ajena", { tipo: "via", ramal: "c3", km: 30 }, USUARIOS.otraEmpresa);
});

afterAll(() => entorno?.cerrar());

type ItemDeLaCapa = { bienId: string; descripcion: string; estado: string };

const porDescripcion = (respuesta: { json(): { bienes: ItemDeLaCapa[] } }) =>
  Object.fromEntries(respuesta.json().bienes.map((b) => [b.descripcion, b.estado]));

describe("capa geográfica de bienes", () => {
  it("REQ-BIE-008: muestra cada bien ubicado por km con su tramo y su estado: en operación, sin operación, fuera de la concesión o en traspaso", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, CAPA);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const cuerpo = respuesta.json();
    expect(cuerpo.fecha).toBe("2027-03-01");
    expect(cuerpo.siguiente).toBeNull();
    expect(porDescripcion(respuesta)).toEqual({
      "Vía del km 10": "en_operacion",
      "Puente del km 150": "en_traspaso",
      "Vía del C-14": "sin_operacion",
      "Estación del U-1": "sin_situacion",
      "Galpón afectado": "fuera_de_la_concesion",
    });
    const puente = cuerpo.bienes.find((b: ItemDeLaCapa) => b.descripcion === "Puente del km 150");
    expect(puente).toEqual({
      bienId: ids["Puente del km 150"],
      clase: "transferido",
      tipo: "obra_de_arte",
      descripcion: "Puente del km 150",
      linea: "belgrano",
      ramal: "c3",
      km: 150.25,
      actoDeAfectacion: null,
      tramo: { tramoId: "trm_c3b", kmDesde: 100, kmHasta: 200 },
      situacion: "en-traspaso",
      estado: "en_traspaso",
    });
    const galpon = cuerpo.bienes.find((b: ItemDeLaCapa) => b.descripcion === "Galpón afectado");
    expect(galpon).toMatchObject({
      tramo: null,
      situacion: null,
      actoDeAfectacion: { referencia: "Resolución 12/2027 del Ministerio", fecha: "2027-02-01" },
    });
  });

  it("REQ-BIE-008: pregunta a RED por cada km con la fecha argentina de la consulta", async () => {
    const antes = entorno.consultas.length;
    const respuesta = await pedir(USUARIOS.concesionario, `${CAPA}?ramal=c14`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(entorno.consultas.slice(antes)).toEqual([
      { ramal: "c14", km: 20, fecha: "2027-03-01", enTransaccion: false },
    ]);
  });

  it("REQ-BIE-008: la ruta filtra el alcance en SQL: un usuario de otra empresa no ve bienes ajenos", async () => {
    const ajena = await pedir(USUARIOS.otraEmpresa, CAPA);
    expect(ajena.statusCode, ajena.body).toBe(200);
    expect(ajena.json().bienes.map((b: ItemDeLaCapa) => b.bienId)).toEqual([ids["Vía ajena"]]);

    const propia = await pedir(USUARIOS.concesionario, CAPA);
    expect(propia.json().bienes.map((b: ItemDeLaCapa) => b.bienId)).not.toContain(ids["Vía ajena"]);

    const subcontratista = await pedir(USUARIOS.subcontratistaC3, CAPA);
    expect(Object.keys(porDescripcion(subcontratista)).sort()).toEqual([
      "Galpón afectado",
      "Puente del km 150",
      "Vía del km 10",
    ]);
  });

  it("REQ-BIE-008: deja afuera los bienes sin km (por línea o solo por coordenadas): RED no los ubica en un tramo", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, CAPA);
    const descripciones = respuesta.json().bienes.map((b: ItemDeLaCapa) => b.descripcion);
    expect(descripciones).not.toContain("Camión");
    expect(descripciones).not.toContain("Casa por coordenadas");
  });

  it("filtra por línea y ramal y pagina por id del bien", async () => {
    const urquiza = await pedir(USUARIOS.concesionario, `${CAPA}?linea=urquiza`);
    expect(Object.keys(porDescripcion(urquiza))).toEqual(["Estación del U-1"]);

    const primera = await pedir(USUARIOS.concesionario, `${CAPA}?linea=belgrano&limite=2`);
    expect(primera.json().bienes).toHaveLength(2);
    expect(primera.json().siguiente).toBe(primera.json().bienes[1].bienId);
    const segunda = await pedir(
      USUARIOS.concesionario,
      `${CAPA}?linea=belgrano&limite=2&despuesDe=${primera.json().siguiente}`,
    );
    const vistos = [...primera.json().bienes, ...segunda.json().bienes].map((b: ItemDeLaCapa) => b.bienId);
    expect(new Set(vistos).size).toBe(vistos.length);
    expect(segunda.json().bienes.length).toBe(2);
  });

  it("REQ-BIE-008: a una fecha, los bienes como estaban ese día y los tramos de RED a esa fecha", async () => {
    const antes = entorno.consultas.length;
    const ayer = await pedir(USUARIOS.concesionario, `${CAPA}?fecha=2027-02-28`);
    expect(ayer.statusCode, ayer.body).toBe(200);
    expect(ayer.json()).toEqual({ fecha: "2027-02-28", bienes: [], siguiente: null });
    expect(entorno.consultas.length).toBe(antes);

    const hoy = await pedir(USUARIOS.concesionario, `${CAPA}?fecha=2027-03-01&ramal=u1`);
    expect(Object.keys(porDescripcion(hoy))).toEqual(["Estación del U-1"]);
    expect(entorno.consultas.at(-1)).toMatchObject({ ramal: "u1", fecha: "2027-03-01" });
  });

  it("rechaza una fecha inválida, pide sesión y está en el OpenAPI", async () => {
    const invalida = await pedir(USUARIOS.concesionario, `${CAPA}?fecha=2027-02-30`);
    expect(invalida.statusCode).toBe(422);
    expect(invalida.json()).toMatchObject({ codigo: "fecha-invalida" });

    expect((await pedir(null, CAPA)).statusCode).toBe(401);

    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(documento.paths[CAPA]?.get).toBeDefined();
  });

  it("la CNRT la lee (solo lectura)", async () => {
    const respuesta = await pedir(USUARIOS.cnrt, CAPA);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json().bienes.length).toBeGreaterThan(0);
  });
});
