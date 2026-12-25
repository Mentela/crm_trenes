// El parte y el registro emitidos llevan los sucesos de la línea que cargó cualquier empresa (T1-72; REQ-SUC-014 y
// REQ-SUC-018; técnico 8.4.1: «todos los accidentes e incidencias»; contrato 24: incompleto cuenta como no presentado).
// Con su propia base: se mira el contenido entero de cada documento. PostgreSQL y almacén reales (ADR 0006).
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDelParteEmitido, DatosDelRegistroEmitido } from "../dominio/plantillasALaCnrt.ts";
import { concesionarioDe, type Entorno, operadorDe, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const CORTE = "2027-09-10T11:00:00-03:00";
const CONCESIONARIA = "concesionaria";
const concesionario: Usuario = {
  ...concesionarioDe(CONCESIONARIA),
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const subcontratista = subcontratistaDe("contratista-norte", ["c3"]);
const operador = operadorDe("operador-sur");

let entorno: Entorno;
const suceso: Record<string, { id: string; numero: string }> = {};

async function ok(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown, estado = 201) {
  const r = await entorno.pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const accidente = (dia: string) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: `${dia}T10:00:00-03:00`,
  horaConocimiento: `${dia}T10:10:00-03:00`,
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 2 },
  conTerceros: true,
  interrumpe: true,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: true, danoAmbiental: false },
  danosViaM: 0.4,
});

/** Una medida cumplida: la única que sale en el registro. */
async function medidaCumplida(usuario: Usuario, id: string, descripcion: string) {
  const medida = await ok(usuario, "POST", `/sucesos/${id}/medidas`, {
    origen: "cnrt",
    descripcion,
    responsable: "Jefe de Vía y Obras",
    vence: "2027-09-30",
  });
  const contenido = Buffer.from(`%PDF-1.7\n${id} ${descripcion}`).toString("base64");
  await ok(usuario, "POST", `/sucesos/medidas/${medida.id}/evidencias`, {
    archivo: { tipo: "application/pdf", contenido },
    capturadaEn: "2027-07-02T09:00:00-03:00",
  });
  const cumplimiento = { cumplidaEn: "2027-07-02T10:00:00-03:00", version: 1 };
  await ok(usuario, "POST", `/sucesos/medidas/${medida.id}/cumplimiento`, cumplimiento, 200);
}

const emitido = async <T>(pedido: { tipo: string; periodo: string }) => {
  const documento = await ok(concesionario, "POST", DOCUMENTOS, { linea: "belgrano", corte: CORTE, ...pedido });
  const { rows } = await sql<{ datos: string }>`select datos from informes.emitidos where id = ${documento.id}`.execute(
    entorno.db,
  );
  return { documento, datos: JSON.parse(rows[0]?.datos ?? "null") as T };
};

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-09-10T12:00:00-03:00"), conAlmacen: true });
  for (const [nombre, usuario, dia] of [
    ["propio", concesionario, "2027-05-10"],
    ["delSubcontratista", subcontratista, "2027-05-11"],
    ["delOperador", operador, "2027-05-12"],
    ["parteDelSubcontratista", subcontratista, "2027-09-09"],
    ["parteDelOperador", operador, "2027-09-09"],
  ] as const) {
    suceso[nombre] = await ok(usuario, "POST", "/sucesos", accidente(dia));
  }
  const id = suceso.delSubcontratista?.id as string;
  await ok(subcontratista, "POST", `/sucesos/${id}/personas`, { rol: "testigo", nombre: "Juana Pérez" });
  await medidaCumplida(subcontratista, id, "Tomar declaración a Pérez, Juana");
  await medidaCumplida(subcontratista, id, "Reponer la señal");
});
afterAll(() => entorno?.cerrar());

const nombrado = (cual: string, empresa: string) => `${suceso[cual]?.numero} (${empresa})`;

describe("sucesos de todas las empresas de la línea", () => {
  it("REQ-SUC-014: el registro lleva completos los que cargaron un subcontratista y un operador, y reserva a sus personas", async () => {
    const { documento, datos } = await emitido<DatosDelRegistroEmitido>({ tipo: "registro_semestral", periodo: "1" });
    expect(documento).toMatchObject({ empresa: CONCESIONARIA, sucesos: 3 });
    // Cada empresa numera por su cuenta: los de las otras salen con quién los cargó, para no confundirlos.
    expect(datos.filas.map((f) => f.numero)).toEqual([
      suceso.propio?.numero,
      nombrado("delSubcontratista", "contratista-norte"),
      nombrado("delOperador", "operador-sur"),
    ]);
    const [, delSubcontratista] = datos.filas;
    expect(delSubcontratista?.medidas.map((m) => m.descripcion).sort()).toEqual(["Reponer la señal", "[reservado]"]);
    expect(delSubcontratista?.consecuencias).toMatchObject({
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 2 },
      conTerceros: true,
      interrumpe: true,
      danosViaM: 0.4,
      marcas: { derrame: true },
    });
    expect(JSON.stringify(datos)).not.toMatch(/Pérez|Juana/);
    expect(documento.textosReservados).toEqual([
      { numero: nombrado("delSubcontratista", "contratista-norte"), campo: "medidas" },
    ]);
  });

  it("REQ-SUC-018: el parte lleva los que cargaron un subcontratista y un operador, con sus cortes de vía", async () => {
    const { documento, datos } = await emitido<DatosDelParteEmitido>({ tipo: "parte_diario", periodo: "2027-09-09" });
    expect(documento).toMatchObject({ empresa: CONCESIONARIA, sucesos: 5 });
    const delDia = [
      nombrado("parteDelOperador", "operador-sur"),
      nombrado("parteDelSubcontratista", "contratista-norte"),
    ].sort();
    expect(datos.novedadesDelDia.map((n) => n.numero).sort()).toEqual(delDia);
    expect(datos.novedadesAnteriores).toHaveLength(3);
    expect(datos.cortesDeVia.map((c) => c.numero)).toEqual(expect.arrayContaining(delDia));
    expect(datos.cortesDeVia).toHaveLength(5);
  });
});
