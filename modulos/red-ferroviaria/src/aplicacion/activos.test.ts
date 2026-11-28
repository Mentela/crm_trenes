// Otros activos de la infraestructura contra una base efímera real (ADR 0006), migrada con todo el monorepo
// (REQ-RED-019): el alta puntual o lineal con su clase del técnico 26.1.1, el vínculo con su PaN o su patio y el
// tablero de la carga con las clases «pendiente de relevamiento». Los datos son de prueba y lo dicen.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activosALaFecha, registrarActivo, tableroDeLaCarga } from "./activos.ts";
import { importarObrasDeArte } from "./obrasDeArte.ts";
import { importarPasosANivel } from "./pasosANivel.ts";
import { registrarPunto } from "./puntos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;
let pasoId: string;
let patioId: string;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const ALTA = { ramal: "c", fuente: "Relevamiento de prueba", vigenteDesde: "2026-02-01" };

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "C14" });
  });
  await importarPasosANivel(
    base.db,
    {
      linea: "belgrano",
      archivo: "pan.csv",
      vigenteDesde: "2026-01-01",
      contenido: [
        "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
        "25;1;C;974,500;Ruta Nacional 9 (prueba);Salta;Vehicular;Público;Barrera automática;Sí;;",
      ].join("\n"),
    },
    ACTOR,
  );
  pasoId = (await sql<{ id: string }>`select id::text as id from red_ferroviaria.pasos_a_nivel`.execute(base.db))
    .rows[0]?.id as string;
  await importarObrasDeArte(
    base.db,
    {
      linea: "belgrano",
      archivo: "oda.csv",
      vigenteDesde: "2026-01-01",
      contenido: [
        "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
        "57;1;C;980,300;Puente metálico;Abierto;;20,00;Acero;Salta;B;B;B;B;(prueba)",
      ].join("\n"),
    },
    ACTOR,
  );
  patioId = (
    await registrarPunto(
      base.db,
      {
        ramal: "c",
        tipo: "patio",
        nombre: "Patio Güemes (prueba)",
        km: 1100,
        limitesDePatio: { kmInicio: 1099.5, kmFin: 1100.5 },
        fuente: "PBCP Belgrano anexo 1",
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    )
  ).estacionId;
});

afterAll(() => base?.cerrar());

describe("registrarActivo", () => {
  it("REQ-RED-019: un activo se registra con su clase de la taxonomía, ramal y km (puntual), vinculado a su PaN", async () => {
    const barrera = await registrarActivo(
      base.db,
      {
        ...ALTA,
        clase: "barrera-automatica",
        km: "974,500",
        descripcion: "Barrera del PaN Ruta 9",
        vinculo: { tipo: "paso-a-nivel", id: pasoId },
      },
      ACTOR,
    );
    expect(barrera).toEqual({
      activoId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      ramal: "c",
      clase: "barrera-automatica",
      categoria: "senalamiento-telecomunicaciones-y-energia",
      ubicacion: { tipo: "puntual", km: 974.5 },
      descripcion: "Barrera del PaN Ruta 9",
      fuente: "Relevamiento de prueba",
      vinculo: { tipo: "paso-a-nivel", id: pasoId },
      vigenteDesde: "2026-02-01",
    });
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.activo-registrado'
                and datos->>'activoId' = ${barrera.activoId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.activo/${barrera.activoId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-019: un activo lineal va de un km a otro; el ADV se vincula a su patio", async () => {
    await registrarActivo(
      base.db,
      { ...ALTA, clase: "drenaje", kmDesde: 990, kmHasta: 985, descripcion: "Cuneta" },
      ACTOR,
    );
    await registrarActivo(
      base.db,
      {
        ...ALTA,
        clase: "aparato-de-via",
        km: 1100.2,
        descripcion: "ADV 1 del patio",
        vinculo: { tipo: "punto", id: patioId },
      },
      ACTOR,
    );
    const activos = await activosALaFecha(base.db, { fecha: "2026-02-01", ramal: "c" });
    expect(activos.map((a) => [a.clase, a.ubicacion, a.vinculo?.tipo ?? null])).toEqual([
      ["barrera-automatica", { tipo: "puntual", km: 974.5 }, "paso-a-nivel"],
      ["drenaje", { tipo: "lineal", kmDesde: 985, kmHasta: 990 }, null],
      ["aparato-de-via", { tipo: "puntual", km: 1100.2 }, "punto"],
    ]);
    expect(await activosALaFecha(base.db, { fecha: "2026-01-31", ramal: "c" })).toEqual([]);
    expect(await activosALaFecha(base.db, { fecha: "2026-02-01", clase: "drenaje" })).toHaveLength(1);
  });

  it("REQ-RED-019: rechaza un vínculo que no existe o es de otro ramal, un activo inválido y un ramal que no está en la red", async () => {
    const vinculado = (vinculo: { tipo: "paso-a-nivel" | "activo"; id: string }, ramal = "c") =>
      registrarActivo(base.db, { ...ALTA, ramal, clase: "senal", km: 1, descripcion: "Señal", vinculo }, ACTOR);
    expect(await errorDe(vinculado({ tipo: "activo", id: "999999" }))).toMatchObject({
      codigo: "activo-invalido",
      estado: 422,
      message: "El activo 999999 no existe",
    });
    expect(await errorDe(vinculado({ tipo: "paso-a-nivel", id: pasoId }, "c14"))).toMatchObject({
      codigo: "activo-invalido",
      message: `El paso a nivel ${pasoId} es del ramal c, no de c14`,
    });
    expect(
      (await errorDe(registrarActivo(base.db, { ...ALTA, clase: "obra-de-arte", km: 1, descripcion: "x" }, ACTOR)))
        .codigo,
    ).toBe("activo-invalido");
    expect(
      (
        await errorDe(
          registrarActivo(base.db, { ...ALTA, ramal: "no-existe", clase: "senal", km: 1, descripcion: "x" }, ACTOR),
        )
      ).estado,
    ).toBe(404);
  });
});

describe("tableroDeLaCarga", () => {
  it("REQ-RED-019: una clase sin listado aparece en el tablero de la carga con cero elementos y «pendiente de relevamiento»", async () => {
    const tablero = await tableroDeLaCarga(base.db, { fecha: "2026-02-01", linea: "belgrano" });
    const porClase = Object.fromEntries(tablero.map((f) => [f.clase, f]));
    expect(porClase["obra-de-arte"]).toMatchObject({ cantidad: 1, conListado: true, pendienteDeRelevamiento: false });
    expect(porClase["paso-a-nivel"]).toMatchObject({ cantidad: 1, conListado: true, pendienteDeRelevamiento: false });
    expect(porClase["barrera-automatica"]).toMatchObject({ cantidad: 1, pendienteDeRelevamiento: false });
    expect(porClase["aparato-de-via"]).toMatchObject({ cantidad: 1, pendienteDeRelevamiento: false });
    expect(porClase.enclavamiento).toEqual({
      clase: "enclavamiento",
      nombre: "Enclavamiento",
      categoria: "senalamiento-telecomunicaciones-y-energia",
      conListado: false,
      cantidad: 0,
      pendienteDeRelevamiento: true,
    });
    expect(porClase["paso-elevado"]).toMatchObject({ cantidad: 0, pendienteDeRelevamiento: true });
    // Antes de la carga de los activos, todas las clases sin listado están pendientes.
    const antes = await tableroDeLaCarga(base.db, { fecha: "2026-01-01" });
    expect(antes.filter((f) => f.pendienteDeRelevamiento).map((f) => f.clase)).toEqual(
      antes.filter((f) => !f.conListado).map((f) => f.clase),
    );
    expect(await tableroDeLaCarga(base.db, { fecha: "2026-02-01", linea: "urquiza" })).toSatisfy((filas: unknown[]) =>
      (filas as { cantidad: number }[]).every((f) => f.cantidad === 0),
    );
    expect((await errorDe(tableroDeLaCarga(base.db, { fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
  });
});
