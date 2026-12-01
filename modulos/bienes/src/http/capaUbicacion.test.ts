// Ruta de la capa geográfica de bienes contra PostgreSQL real (ADR 0006): cuántas veces pregunta a RED para ubicar los
// bienes de una página (T1-102). Los bienes de un mismo tramo se ubican con una sola consulta; los extremos de un tramo
// y lo que cae fuera de la concesión los sigue resolviendo RED, km por km.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, type TramoDePrueba, USUARIOS } from "../entorno.test-utils.ts";

/** Un tramo de la concesión en el medio del C-3, con red fuera de la concesión a los dos lados. */
const TRAMOS: readonly TramoDePrueba[] = [
  { tramoId: "trm_c3", linea: "belgrano", ramal: "c3", kmDesde: 50, kmHasta: 100, situacion: "en-operacion" },
];

let entorno: Entorno;

async function registrar(descripcion: string, km: number) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url: "/bienes/inventario",
    headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
    payload: {
      clase: "transferido",
      linea: "belgrano",
      tipo: "via",
      ramal: "c3",
      km,
      descripcion,
      // Un bien fuera del anexo I solo se da de alta con su acto de afectación (REQ-BIE-008).
      actoDeAfectacion: { referencia: "Resolución 1/2027", fecha: "2027-02-01" },
    },
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
}

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00", { tramos: TRAMOS });
  for (const [descripcion, km] of [
    ["Antes del tramo", 10],
    ["Vía del km 60", 60],
    ["Vía del km 70", 70],
    ["Otra vía del km 70", 70],
    ["Vía del km 80,5", 80.5],
    ["En el extremo del tramo", 100],
    ["Después del tramo", 150],
    ["Otro después del tramo", 150],
  ] as const) {
    await registrar(descripcion, km);
  }
});

afterAll(() => entorno?.cerrar());

describe("capa geográfica de bienes: ubicación de una página", () => {
  it("REQ-BIE-008: los bienes de un mismo tramo se ubican con una sola consulta a RED, sin repetirla por km", async () => {
    const antes = entorno.consultas.length;
    const respuesta = await entorno.app.inject({
      method: "GET",
      url: "/bienes/capa?ramal=c3",
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);

    // El orden de la página es el de los ids; lo que importa es qué km llegó a RED y cuántas veces.
    const preguntados = entorno.consultas
      .slice(antes)
      .map((c) => c.km)
      .sort((a, b) => a - b);
    const enElTramo = preguntados.filter((km) => km > 50 && km < 100);
    expect(enElTramo).toHaveLength(1);
    expect(preguntados.filter((km) => km <= 50 || km >= 100)).toEqual([10, 100, 150]);

    const bienes: { descripcion: string; estado: string; tramo: { tramoId: string } | null }[] =
      respuesta.json().bienes;
    expect(Object.fromEntries(bienes.map((b) => [b.descripcion, [b.estado, b.tramo?.tramoId ?? null]]))).toEqual({
      "Antes del tramo": ["fuera_de_la_concesion", null],
      "Vía del km 60": ["en_operacion", "trm_c3"],
      "Vía del km 70": ["en_operacion", "trm_c3"],
      "Otra vía del km 70": ["en_operacion", "trm_c3"],
      "Vía del km 80,5": ["en_operacion", "trm_c3"],
      // La red de prueba es [50, 100): el extremo no es del tramo, y la capa no lo supone.
      "En el extremo del tramo": ["fuera_de_la_concesion", null],
      "Después del tramo": ["fuera_de_la_concesion", null],
      "Otro después del tramo": ["fuera_de_la_concesion", null],
    });
  });
});
