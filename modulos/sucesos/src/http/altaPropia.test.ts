// Verificación del alta propia (T1-327): cuando el alta del aviso falla sin respuesta (5xx o sin red), la pantalla busca
// si quedó registrada antes de reenviarla. Contra PostgreSQL real (ADR 0006) con `fastify.inject`; cada escenario usa
// su propia empresa. Autoriza como el resto del módulo: permiso de alta, la empresa y el alcance de quien lo cargó.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-06-15T12:00:00-03:00") });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

/** Lo mínimo para el alta en Belgrano C3. */
const aviso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-05-02T14:00:00-03:00",
  horaConocimiento: "2027-05-02T14:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

/** La consulta de la verificación con el ramal, el km y las dos horas del aviso que se mandó. */
const verificacion = (cambios: Record<string, string | number> = {}) => {
  const { ramal, km, horaSuceso, horaConocimiento } = { ...aviso(), ...cambios };
  const consulta = new URLSearchParams({
    ramal: String(ramal),
    km: String(km),
    horaSuceso: String(horaSuceso),
    horaConocimiento: String(horaConocimiento),
  });
  return `/sucesos/altas-propias?${consulta}`;
};

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const idsDe = async (usuario: Usuario, url: string) => {
  const respuesta = await pedir(usuario, "GET", url);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json().sucesos.map((s: { id: string }) => s.id);
};

describe("verificación del alta propia (T1-327)", () => {
  it("REQ-SUC-001: encuentra el alta de quien la cargó por ramal, km y las dos horas, con su número y versión", async () => {
    const usuario = concesionarioDe("emp-verif-1");
    const creado = await alta(usuario, aviso());
    const respuesta = await pedir(usuario, "GET", verificacion());
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json().sucesos).toEqual([
      expect.objectContaining({ id: creado.id, numero: creado.numero, version: 1, estado: "registrado" }),
    ]);
    expect(await idsDe(usuario, verificacion({ km: 210.6 }))).toEqual([]);
    expect(await idsDe(usuario, verificacion({ horaSuceso: "2027-05-02T14:01:00-03:00" }))).toEqual([]);
    expect(await idsDe(usuario, verificacion({ horaConocimiento: "2027-05-02T14:11:00-03:00" }))).toEqual([]);
    expect(await idsDe(usuario, verificacion({ ramal: "c14" }))).toEqual([]);
  });

  it("REQ-SUC-001: la misma hora escrita con otra zona es el mismo instante y encuentra el alta", async () => {
    const usuario = concesionarioDe("emp-verif-zona");
    const creado = await alta(usuario, aviso({ km: 12 }));
    const ids = await idsDe(
      usuario,
      verificacion({ km: 12, horaSuceso: "2027-05-02T17:00:00Z", horaConocimiento: "2027-05-02T17:10:00Z" }),
    );
    expect(ids).toEqual([creado.id]);
  });

  it("REQ-SUC-001: otro usuario de la misma empresa no encuentra el alta ajena", async () => {
    const duenio = concesionarioDe("emp-verif-2");
    await alta(duenio, aviso());
    const otro: Usuario = { ...concesionarioDe("emp-verif-2"), id: "u-otro-emp-verif-2" };
    expect(await idsDe(otro, verificacion())).toEqual([]);
  });

  it("REQ-SUC-001: el mismo usuario desde otra empresa no encuentra el alta de la primera", async () => {
    const duenio = concesionarioDe("emp-verif-3");
    await alta(duenio, aviso());
    const desdeOtraEmpresa: Usuario = {
      ...concesionarioDe("emp-verif-3-bis"),
      id: duenio.id,
      alcance: { ...duenio.alcance, empresas: ["emp-verif-3-bis"] },
    };
    expect(await idsDe(desdeOtraEmpresa, verificacion())).toEqual([]);
  });

  it("REQ-SUC-001: fuera del `filtroDeAlcance` (el ramal ya no es suyo) no encuentra el alta", async () => {
    const enC14 = subcontratistaDe("emp-verif-4", ["c14"]);
    const creado = await alta(enC14, aviso({ ramal: "c14", km: 20 }));
    expect(await idsDe(enC14, verificacion({ ramal: "c14", km: 20 }))).toEqual([creado.id]);
    const sinC14: Usuario = { ...enC14, alcance: { ...enC14.alcance, ramales: ["c3"] } };
    expect(await idsDe(sinC14, verificacion({ ramal: "c14", km: 20 }))).toEqual([]);
  });

  it("REQ-SUC-001: exige el permiso de alta de sucesos y la consulta completa", async () => {
    expect((await pedir(CNRT, "GET", verificacion())).statusCode).toBe(403);
    const usuario = concesionarioDe("emp-verif-5");
    expect((await pedir(usuario, "GET", "/sucesos/altas-propias?ramal=c3&km=1")).statusCode).toBe(400);
    expect((await pedir(usuario, "GET", verificacion({ horaSuceso: "ayer a la tarde" }))).statusCode).toBe(400);
  });

  it("publica la ruta con su esquema, sus errores RFC 9457 y su resumen en el OpenAPI", () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown>; summary: string }>>;
    };
    const operacion = documento.paths["/sucesos/altas-propias"]?.get;
    expect(operacion?.summary).toBeTruthy();
    expect(Object.keys(operacion?.responses ?? {})).toEqual(expect.arrayContaining(["200", "400", "401", "403"]));
  });
});
