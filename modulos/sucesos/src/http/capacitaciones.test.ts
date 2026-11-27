// Padrón del personal alcanzado, capacitaciones en el PRE, lista de quienes no la tienen al cierre del año y
// exportación del registro anual (REQ-SUC-022), contra PostgreSQL real (ADR 0006) con `fastify.inject`.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarRelojesDelPlan } from "../aplicacion/index.ts";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

const HOY = "2027-12-20T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const BASE = "/sucesos/plan-de-respuesta";
const PERSONAL = `${BASE}/personal`;
const CAPACITACIONES = `${BASE}/capacitaciones`;

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function padron(usuario: Usuario, personas: [string, string, "operativo" | "jerarquico"][], linea = "belgrano") {
  const creados = [];
  for (const [legajo, nombre, categoria] of personas) {
    creados.push(await crear(usuario, PERSONAL, { linea, legajo, nombre, categoria }));
  }
  return creados;
}

const crearCapacitacion = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, CAPACITACIONES, {
    linea: "belgrano",
    fecha: "2027-05-02",
    contenido: "PRE: roles, avisos y derivación",
    instructor: "Ing. Gómez",
    asistentes: ["L-1"],
    constancia: "Acta de capacitación 12/27",
    ...cambios,
  });

describe("capacitaciones en el PRE", () => {
  it("REQ-SUC-022: cada capacitación registra fecha, contenido, instructor, asistentes y constancia", async () => {
    const usuario = concesionarioDe("capacita-sa");
    await padron(usuario, [
      ["L-1", "Ana Díaz", "operativo"],
      ["L-2", "Bruno Paz", "jerarquico"],
    ]);
    const capacitacion = await crearCapacitacion(usuario, { asistentes: ["L-1", "L-2"] });
    expect(capacitacion).toMatchObject({
      empresaId: "capacita-sa",
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE: roles, avisos y derivación",
      instructor: "Ing. Gómez",
      asistentes: ["L-1", "L-2"],
      constancia: "Acta de capacitación 12/27",
      version: 1,
    });
    const leida = await pedir(usuario, "GET", `${CAPACITACIONES}/${capacitacion.id}`);
    expect(leida.statusCode, leida.body).toBe(200);
    expect(leida.json()).toEqual(capacitacion);

    // El evento no lleva legajos: solo la cantidad de asistentes.
    const [evento] = await entorno.eventos("sucesos.capacitacion-registrada", "capacitacionId", capacitacion.id);
    expect(evento).toMatchObject({ cantidadDeAsistentes: 2 });
    expect(JSON.stringify(evento)).not.toContain("L-1");

    const editada = await pedir(usuario, "PATCH", `${CAPACITACIONES}/${capacitacion.id}`, {
      version: 1,
      instructor: "Lic. Ruiz",
    });
    expect(editada.statusCode, editada.body).toBe(200);
    expect(editada.json()).toMatchObject({ instructor: "Lic. Ruiz", version: 2 });
    expect(await entorno.auditados(`sucesos.capacitacion/${capacitacion.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-capacita-sa" },
      { accion: "modificar", actor: "usuario:u-capacita-sa" },
    ]);
  });

  it("REQ-SUC-022: falta un dato o un asistente que no está en el padrón, y no se registra", async () => {
    const usuario = concesionarioDe("capacita-mal-sa");
    await padron(usuario, [["L-1", "Ana Díaz", "operativo"]]);
    const incompleta = await pedir(usuario, "POST", CAPACITACIONES, {
      linea: "belgrano",
      fecha: "2027-12-21",
      contenido: "",
      instructor: "",
      asistentes: ["L-1"],
      constancia: " ",
    });
    expect(incompleta.statusCode).toBe(422);
    expect(incompleta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "fecha",
      "contenido",
      "instructor",
      "constancia",
    ]);
    const desconocido = await pedir(usuario, "POST", CAPACITACIONES, {
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE",
      instructor: "Ing. Gómez",
      asistentes: ["L-1", "L-404"],
      constancia: "Acta",
    });
    expect(desconocido.statusCode).toBe(422);
    expect(desconocido.json().errores).toEqual([
      expect.objectContaining({ campo: "asistentes", mensaje: expect.stringContaining("L-404") }),
    ]);
  });

  it("REQ-SUC-022: al cierre del año lista al personal operativo y jerárquico sin capacitación", async () => {
    const usuario = concesionarioDe("faltan-sa");
    const [, , , dario] = await padron(usuario, [
      ["L-1", "Ana Díaz", "operativo"],
      ["L-2", "Bruno Paz", "jerarquico"],
      ["L-3", "Carla Gil", "operativo"],
      ["L-4", "Darío Sosa", "operativo"],
    ]);
    // Darío dejó la empresa: no se le exige.
    const baja = await pedir(usuario, "PATCH", `${PERSONAL}/${dario.id}`, { version: 1, activo: false });
    expect(baja.statusCode, baja.body).toBe(200);
    await crearCapacitacion(usuario, { asistentes: ["L-1"] });
    await crearCapacitacion(usuario, { fecha: "2026-11-30", asistentes: ["L-2"] });

    const faltantes = await pedir(usuario, "GET", `${CAPACITACIONES}/faltantes?anio=2027&linea=belgrano`);
    expect(faltantes.statusCode, faltantes.body).toBe(200);
    expect(faltantes.json()).toEqual({
      anio: 2027,
      personal: [
        expect.objectContaining({
          legajo: "L-2",
          nombre: "Bruno Paz",
          categoria: "jerarquico",
          empresaId: "faltan-sa",
        }),
        expect.objectContaining({ legajo: "L-3", nombre: "Carla Gil", categoria: "operativo" }),
      ],
    });

    // Al cierre del año la tarea programada deja una alerta con la cantidad (sin legajos), una sola vez.
    const enero = { ...entorno.dependencias, reloj: relojFijo("2028-01-01T06:00:00-03:00") };
    await avisarRelojesDelPlan(enero);
    await avisarRelojesDelPlan(enero);
    const alertas = (await entorno.eventos("sucesos.alerta-del-pre", "empresaId", "faltan-sa")).filter(
      (a) => a.tipo === "capacitacion",
    );
    expect(alertas).toEqual([
      expect.objectContaining({ estado: "sin_capacitacion", anio: 2027, sinCapacitacion: 2, linea: "belgrano" }),
    ]);
    expect(JSON.stringify(alertas)).not.toContain("L-2");
  });

  it("REQ-SUC-022: el registro de un año se exporta para la CNRT, en JSON o CSV", async () => {
    const usuario = concesionarioDe("exporta-sa");
    await padron(usuario, [
      ["L-1", "Ana Díaz", "operativo"],
      ["L-2", "Bruno Paz", "jerarquico"],
    ]);
    const capacitacion = await crearCapacitacion(usuario, { asistentes: ["L-1", "L-2"] });
    await crearCapacitacion(usuario, { fecha: "2026-10-01", asistentes: ["L-1"] });

    const json = await pedir(CNRT, "GET", `${CAPACITACIONES}/exportacion?anio=2027&empresa=exporta-sa`);
    expect(json.statusCode, json.body).toBe(200);
    expect(json.json()).toEqual({
      anio: 2027,
      capacitaciones: [
        expect.objectContaining({
          id: capacitacion.id,
          fecha: "2027-05-02",
          asistentes: [
            { legajo: "L-1", nombre: "Ana Díaz", categoria: "operativo" },
            { legajo: "L-2", nombre: "Bruno Paz", categoria: "jerarquico" },
          ],
        }),
      ],
    });

    const csv = await pedir(usuario, "GET", `${CAPACITACIONES}/exportacion?anio=2027&formato=csv`);
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain("capacitaciones-pre-2027.csv");
    const filas = csv.body.split("\r\n");
    expect(filas[0]).toBe(
      "capacitacion_id,empresa_id,linea,fecha,contenido,instructor,constancia,legajo,nombre,categoria",
    );
    expect(filas.filter((f) => f.startsWith(capacitacion.id))).toHaveLength(2);
    expect(csv.body).not.toContain("2026-10-01");

    // Exportar datos reservados queda en la auditoría (Ley 25.326).
    expect(await entorno.auditados("sucesos.capacitaciones-del-pre/2027")).toEqual(
      expect.arrayContaining([
        { accion: "exportar", actor: "usuario:u-cnrt" },
        { accion: "exportar", actor: "usuario:u-exporta-sa" },
      ]),
    );
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("otra empresa no ve nada ajeno y recibe 404 al leer o modificar una capacitación o el padrón", async () => {
    const duena = concesionarioDe("cap-duena-sa");
    const otra = concesionarioDe("cap-otra-sa");
    const [persona] = await padron(duena, [["L-1", "Ana Díaz", "operativo"]]);
    const capacitacion = await crearCapacitacion(duena);

    for (const url of [
      PERSONAL,
      CAPACITACIONES,
      `${CAPACITACIONES}/faltantes?anio=2027`,
      `${CAPACITACIONES}/exportacion?anio=2027`,
    ]) {
      const listado = await pedir(otra, "GET", url);
      expect(listado.statusCode, listado.body).toBe(200);
      expect(JSON.stringify(listado.json())).not.toContain("cap-duena-sa");
    }
    expect((await pedir(otra, "GET", `${CAPACITACIONES}/${capacitacion.id}`)).statusCode).toBe(404);
    expect(
      (await pedir(otra, "PATCH", `${CAPACITACIONES}/${capacitacion.id}`, { version: 1, instructor: "x" })).statusCode,
    ).toBe(404);
    expect((await pedir(otra, "PATCH", `${PERSONAL}/${persona.id}`, { version: 1, activo: false })).statusCode).toBe(
      404,
    );
    // Un asistente de otra empresa no existe en el padrón propio.
    const ajeno = await pedir(otra, "POST", CAPACITACIONES, {
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE",
      instructor: "x",
      asistentes: ["L-1"],
      constancia: "x",
    });
    expect(ajeno.statusCode).toBe(422);
  });

  it("mover una capacitación a una línea fuera del alcance se rechaza", async () => {
    const empresa = "cap-linea-sa";
    const soloBelgrano: Usuario = {
      ...concesionarioDe(empresa),
      alcance: { empresas: [empresa], lineas: ["belgrano"], ramales: "sin-restriccion" },
    };
    await padron(soloBelgrano, [["L-1", "Ana Díaz", "operativo"]]);
    const capacitacion = await crearCapacitacion(soloBelgrano);
    const fuera = await pedir(soloBelgrano, "PATCH", `${CAPACITACIONES}/${capacitacion.id}`, {
      version: 1,
      linea: "urquiza",
    });
    expect(fuera.statusCode).toBe(404);
    expect((await pedir(soloBelgrano, "GET", `${CAPACITACIONES}/${capacitacion.id}`)).json()).toMatchObject({
      linea: "belgrano",
      version: 1,
    });
    const altaFuera = await pedir(soloBelgrano, "POST", PERSONAL, {
      linea: "urquiza",
      legajo: "L-9",
      nombre: "x",
      categoria: "operativo",
    });
    expect(altaFuera.statusCode).toBe(404);
  });

  it("un legajo se carga una sola vez por empresa", async () => {
    const usuario = concesionarioDe("legajo-sa");
    await padron(usuario, [["L-1", "Ana Díaz", "operativo"]]);
    const repetido = await pedir(usuario, "POST", PERSONAL, {
      linea: "urquiza",
      legajo: "L-1",
      nombre: "Otra",
      categoria: "operativo",
    });
    expect(repetido.statusCode).toBe(409);
  });
});
