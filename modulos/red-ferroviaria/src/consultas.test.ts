// El puerto `ConsultasDeRed` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el monorepo. El
// dueño prueba su implementación contra la base; el consumidor de este test es un caso de uso de otro módulo de mentira,
// tipado con sus propias tablas, que solo conoce la interfaz de `contratos.ts` y lee dentro de su transacción.
import path from "node:path";
import type { Kysely, Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarSegmentoDeCapa } from "./aplicacion/capas.ts";
import { registrarJurisdiccion } from "./aplicacion/jurisdicciones.ts";
import { registrarLimite } from "./aplicacion/limites.ts";
import { cambiarProgresivas } from "./aplicacion/progresivas.ts";
import { asignarResponsable } from "./aplicacion/responsables.ts";
import { cambiarSituacion } from "./aplicacion/situacion.ts";
import { registrarTramo } from "./aplicacion/tramos.ts";
import { cambiarLimitesDeZona, registrarZona } from "./aplicacion/zonas.ts";
import { crearAsignacionesDeRed, crearConsultasDeRed } from "./consultas.ts";
import { type ConsultasDeRed, FUERA_DE_LA_CONCESION, SIN_DATO } from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;
let tramoId: string;
const consultas = crearConsultasDeRed();

/** El concesionario, responsable por defecto de los km de la troncal sin otra asignación (REQ-RED-006). */
const POR_DEFECTO = {
  porDefecto: true,
  responsableId: null,
  empresa: "concesionaria",
  tipo: "concesionario",
  instrumento: { acto: "Contrato de concesión, art. 21", fecha: null },
  autorizacion: null,
  kmDesde: 300,
  kmHasta: 582.4,
  vigenteDesde: "2026-01-01",
  vigenteHasta: null,
};

/** Las tablas de un consumidor, que no tienen nada que ver con las de la red. */
type TablasDelConsumidor = { "consumidor.sucesos": { id: string } };

/**
 * Un caso de uso de otro módulo: valida la ubicación con el puerto dentro de su propia transacción y guarda la marca
 * que recibe. Solo conoce la interfaz.
 */
async function altaDelConsumidor(
  puerto: ConsultasDeRed,
  trx: Transaction<TablasDelConsumidor>,
  ubicacion: { ramal: string; km: number; fecha: string },
) {
  const [lugar, provincia] = await Promise.all([puerto.tramo(trx, ubicacion), puerto.jurisdiccion(trx, ubicacion)]);
  return {
    marca: lugar.dentro ? `tramo ${lugar.tramo.tramoId}` : lugar.situacion,
    provincia: provincia?.provincia.nombre ?? null,
  };
}

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
  });
  // PBCP Urquiza anexo 1, p. 22: la troncal llega hasta Garupá km 582,400; lo que sigue hasta Posadas queda afuera.
  ({ tramoId } = await registrarTramo(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 300,
      kmHasta: 582.4,
      origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 3 },
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  ));
  await registrarLimite(
    base.db,
    {
      ramal: "u-troncal",
      km: 582.4,
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      descripcion: "Garupá",
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
  for (const [kmDesde, kmHasta, provincia, municipio] of [
    [300, 450, "AR-W", null],
    [450, 600, "AR-N", "Garupá"],
  ] as const) {
    await registrarJurisdiccion(
      base.db,
      {
        ramal: "u-troncal",
        kmDesde,
        kmHasta,
        provincia,
        municipio,
        fuente: "PBCP Urquiza anexo 1",
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
  }
});

afterAll(() => base?.cerrar());

describe("ConsultasDeRed.tramo", () => {
  it("REQ-RED-001: devuelve el tramo concesionado que contiene la ubicación a la fecha, como objeto plano de solo lectura", async () => {
    const lugar = await consultas.tramo(base.db, { ramal: "u-troncal", km: 500.0004, fecha: "2026-06-01" });
    expect(lugar).toEqual({
      ramal: "u-troncal",
      km: 500,
      fecha: "2026-06-01",
      dentro: true,
      tramo: {
        tramoId,
        versionId: tramoId,
        linea: "urquiza",
        ramal: "u-troncal",
        kmDesde: 300,
        kmHasta: 582.4,
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 3 },
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      // REQ-RED-005 y REQ-RED-006 (T1-06): sin situación registrada y con el concesionario por defecto.
      situacion: null,
      responsables: { mantenimiento: POR_DEFECTO, circulacion: POR_DEFECTO },
      // REQ-RED-008 y REQ-RED-009 (T1-07): sin segmentos cargados en ese km, cada capa queda «sin dato».
      clase: SIN_DATO,
      velocidad: SIN_DATO,
      cargaPorEje: SIN_DATO,
      // REQ-RED-021 (T1-08): sin zona cargada en ese km.
      zona: null,
    });
    expect(Object.isFrozen(lugar)).toBe(true);
    expect(lugar.dentro && Object.isFrozen(lugar.tramo.origen)).toBe(true);
  });

  it("REQ-RED-001: una ubicación fuera de la concesión llega marcada al consumidor, que lee dentro de su transacción", async () => {
    const consumidor = base.db as unknown as Kysely<TablasDelConsumidor>;
    const resultados = await consumidor.transaction().execute(async (trx) => ({
      // Más allá de Garupá: Posadas km 598,199 (PBCP Urquiza anexo 1, p. 45).
      posadas: await altaDelConsumidor(consultas, trx, { ramal: "u-troncal", km: 598.199, fecha: "2026-06-01" }),
      garupa: await altaDelConsumidor(consultas, trx, { ramal: "u-troncal", km: 582.4, fecha: "2026-06-01" }),
      antesDeLaConcesion: await altaDelConsumidor(consultas, trx, { ramal: "u-troncal", km: 400, fecha: "2025-12-31" }),
      otroRamal: await altaDelConsumidor(consultas, trx, { ramal: "no-existe", km: 400, fecha: "2026-06-01" }),
    }));
    expect(resultados).toEqual({
      posadas: { marca: FUERA_DE_LA_CONCESION, provincia: "Misiones" },
      garupa: { marca: `tramo ${tramoId}`, provincia: "Misiones" },
      antesDeLaConcesion: { marca: FUERA_DE_LA_CONCESION, provincia: null },
      otroRamal: { marca: FUERA_DE_LA_CONCESION, provincia: null },
    });
  });

  it("REQ-RED-001: lee la versión de progresivas que regía en la fecha consultada", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "u-concordia", linea: "urquiza", nombre: "Concordia" });
    });
    const { tramoId: id } = await registrarTramo(
      base.db,
      {
        ramal: "u-concordia",
        kmDesde: 0,
        kmHasta: 10,
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 9 },
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
    await cambiarProgresivas(
      base.db,
      { tramoId: id, kmDesde: 5, kmHasta: 15, acto: "Nota AC 3/2027", actoFecha: "2027-03-01" },
      ACTOR,
      relojFijo("2027-03-01T15:00:00Z"),
    );
    const antes = await consultas.tramo(base.db, { ramal: "u-concordia", km: 2, fecha: "2027-02-28" });
    const despues = await consultas.tramo(base.db, { ramal: "u-concordia", km: 2, fecha: "2027-03-01" });
    expect(antes.dentro && antes.tramo.kmDesde).toBe(0);
    expect(despues).toMatchObject({ dentro: false, situacion: FUERA_DE_LA_CONCESION });
  });

  it("rechaza una fecha implícita o mal escrita y un km que no es un km", async () => {
    expect((await errorDe(consultas.tramo(base.db, { ramal: "u-troncal", km: 1, fecha: "" }))).codigo).toBe(
      "ubicacion-invalida",
    );
    expect(
      (await errorDe(consultas.tramo(base.db, { ramal: "u-troncal", km: Number.NaN, fecha: "2026-06-01" }))).codigo,
    ).toBe("km-invalido");
    expect(
      (await errorDe(consultas.jurisdiccion(base.db, { ramal: "u-troncal", km: 1, fecha: "1/6/2026" }))).codigo,
    ).toBe("ubicacion-invalida");
  });
});

describe("ConsultasDeRed.jurisdiccion", () => {
  it("REQ-RED-020: devuelve la provincia del km y el municipio si está cargado", async () => {
    const enGarupa = await consultas.jurisdiccion(base.db, { ramal: "u-troncal", km: 582.4, fecha: "2026-06-01" });
    expect(enGarupa).toEqual({
      ramal: "u-troncal",
      km: 582.4,
      fecha: "2026-06-01",
      provincia: { codigo: "AR-N", nombre: "Misiones" },
      departamento: null,
      municipio: "Garupá",
      segmento: {
        jurisdiccionId: expect.stringMatching(/^\d+$/),
        kmDesde: 450,
        kmHasta: 600,
        fuente: "PBCP Urquiza anexo 1",
      },
    });
    expect(Object.isFrozen(enGarupa?.provincia)).toBe(true);
    const enCorrientes = await consultas.jurisdiccion(base.db, {
      ramal: "u-troncal",
      km: 449.999,
      fecha: "2026-06-01",
    });
    expect(enCorrientes).toMatchObject({ provincia: { codigo: "AR-W", nombre: "Corrientes" }, municipio: null });
    // El km que comparten los dos segmentos cae en uno solo: el que empieza ahí.
    expect(
      (await consultas.jurisdiccion(base.db, { ramal: "u-troncal", km: 450, fecha: "2026-06-01" }))?.provincia.codigo,
    ).toBe("AR-N");
  });

  it("REQ-RED-020: devuelve null para un km sin jurisdicción cargada", async () => {
    expect(await consultas.jurisdiccion(base.db, { ramal: "u-troncal", km: 100, fecha: "2026-06-01" })).toBeNull();
  });
});

describe("ConsultasDeRed.tramo: situación y responsables", () => {
  it("REQ-RED-005: el puerto devuelve la situación del tramo que regía en la fecha consultada", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "u-federico", linea: "urquiza", nombre: "Federico Lacroze" });
    });
    const { tramoId: id } = await registrarTramo(
      base.db,
      {
        ramal: "u-federico",
        kmDesde: 0,
        kmHasta: 30,
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 21, fila: 1 },
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
    const reloj = relojFijo("2027-03-10T15:00:00Z");
    const comun = { tramoId: id, acto: "Nota AC 1/2027", fundamento: "Carga inicial" };
    await cambiarSituacion(
      base.db,
      { ...comun, situacion: "en-operacion", causa: "Anexo I", actoFecha: "2027-01-01" },
      ACTOR,
      reloj,
    );
    await cambiarSituacion(
      base.db,
      { ...comun, situacion: "clausurado-transitorio", causa: "Intrusiones", actoFecha: "2027-02-01" },
      ACTOR,
      reloj,
    );
    const situacionEl = async (fecha: string) => {
      const lugar = await consultas.tramo(base.db, { ramal: "u-federico", km: 10, fecha });
      return lugar.dentro ? (lugar.situacion?.situacion ?? null) : lugar.situacion;
    };
    expect(await situacionEl("2026-06-01")).toBeNull();
    expect(await situacionEl("2027-01-31")).toBe("en-operacion");
    expect(await situacionEl("2027-02-01")).toBe("clausurado-transitorio");
  });

  it("REQ-RED-006: la consulta por ramal y km devuelve el responsable de mantenimiento y el de circulación", async () => {
    await asignarResponsable(
      base.db,
      {
        ramal: "u-troncal",
        kmDesde: 450,
        kmHasta: 582.4,
        funcion: "mantenimiento",
        empresa: "via-litoral",
        tipo: "subcontratista",
        acto: "Contrato de subcontratación 3/2027",
        actoFecha: "2027-03-10",
        autorizacion: { acto: "Resolución MT 12/2027", fecha: "2027-03-01" },
      },
      ACTOR,
      relojFijo("2027-03-10T15:00:00Z"),
    );
    const lugar = await consultas.tramo(base.db, { ramal: "u-troncal", km: 500, fecha: "2027-06-01" });
    expect(lugar).toMatchObject({
      dentro: true,
      responsables: {
        mantenimiento: { porDefecto: false, empresa: "via-litoral", tipo: "subcontratista", kmDesde: 450 },
        circulacion: POR_DEFECTO,
      },
    });
    expect(lugar.dentro && Object.isFrozen(lugar.responsables?.mantenimiento)).toBe(true);
    const otroConcesionario = crearConsultasDeRed({ empresaConcesionaria: "nuevo-concesionario" });
    const enCorrientes = await otroConcesionario.tramo(base.db, { ramal: "u-troncal", km: 400, fecha: "2027-06-01" });
    expect(enCorrientes.dentro && enCorrientes.responsables?.mantenimiento.empresa).toBe("nuevo-concesionario");
  });

  it("REQ-RED-006: crearAsignacionesDeRed da ramalesAsignados(conexion, { empresa, fecha }) con la firma de ADR 0009 §4", async () => {
    const asignaciones = crearAsignacionesDeRed();
    const consumidor = base.db as unknown as Kysely<TablasDelConsumidor>;
    const ramales = await consumidor
      .transaction()
      .execute((trx) => asignaciones.ramalesAsignados(trx, { empresa: "via-litoral", fecha: "2027-06-01" }));
    expect(ramales).toEqual([{ linea: "urquiza", ramal: "u-troncal" }]);
    expect(await asignaciones.ramalesAsignados(base.db, { empresa: "via-litoral", fecha: "2027-03-09" })).toEqual([]);
  });
});

describe("ConsultasDeRed.tramo: clase, velocidad y carga por eje", () => {
  it("REQ-RED-008: el puerto devuelve la clase, la velocidad y la carga por eje del km a la fecha, o «sin dato»", async () => {
    const reloj = relojFijo("2026-06-01T15:00:00Z");
    const segmento = (capa: "clase" | "velocidad", kmDesde: number, kmHasta: number, valor: object) =>
      registrarSegmentoDeCapa(
        base.db,
        {
          capa,
          ramal: "u-troncal",
          kmDesde,
          kmHasta,
          valor: valor as never,
          vigenteDesde: "2026-06-01",
          acto: "Técnico anexo III",
          actoFecha: "2026-05-01",
        },
        ACTOR,
        reloj,
      );
    const clase = await segmento("clase", 300, 400, { recibida: "II", actual: "III", exigida: "IV" });
    await segmento("velocidad", 300, 350, { kmPorHora: 45 });

    const lugar = await consultas.tramo(base.db, { ramal: "u-troncal", km: 320, fecha: "2026-06-01" });
    if (!lugar.dentro) throw new Error("el km está dentro de la concesión");
    expect(lugar.clase).toEqual([
      {
        segmentoId: clase.segmentoId,
        via: "unica",
        kmDesde: 300,
        kmHasta: 400,
        valor: { recibida: "II", actual: "III", exigida: "IV" },
        vigenteDesde: "2026-06-01",
        vigenteHasta: null,
      },
    ]);
    expect(lugar.velocidad).toMatchObject([{ valor: { kmPorHora: 45 } }]);
    expect(lugar.cargaPorEje).toBe(SIN_DATO);
    expect(Object.isFrozen(lugar.clase)).toBe(true);

    // En el km 360 la velocidad tiene un hueco; el día anterior no regía nada.
    const hueco = await consultas.tramo(base.db, { ramal: "u-troncal", km: 360, fecha: "2026-06-01" });
    expect(hueco.dentro && hueco.velocidad).toBe(SIN_DATO);
    const antes = await consultas.tramo(base.db, { ramal: "u-troncal", km: 320, fecha: "2026-05-31" });
    expect(antes.dentro && antes.clase).toBe(SIN_DATO);
  });
});

describe("ConsultasDeRed.tramo: zona de vía", () => {
  it("REQ-RED-021: el puerto devuelve la zona del km a la fecha, en la versión de los límites que regía ese día", async () => {
    const zona = await registrarZona(
      base.db,
      {
        linea: "urquiza",
        codigo: "division-5",
        nombre: "División 5",
        fuente: "PBCP Urquiza, divisiones",
        limites: [{ ramal: "u-troncal", kmDesde: 300, kmHasta: 420 }],
        vigenteDesde: "2026-06-01",
      },
      ACTOR,
      relojFijo("2026-06-01T15:00:00Z"),
    );
    await cambiarLimitesDeZona(
      base.db,
      {
        zonaId: zona.zonaId,
        limites: [{ ramal: "u-troncal", kmDesde: 300, kmHasta: 400 }],
        acto: "Resolución AC 9/2026",
        actoFecha: "2026-08-01",
      },
      ACTOR,
      relojFijo("2026-08-01T15:00:00Z"),
    );
    const antes = await consultas.tramo(base.db, { ramal: "u-troncal", km: 410, fecha: "2026-07-01" });
    expect(antes.dentro && antes.zona).toEqual({
      zonaId: zona.zonaId,
      linea: "urquiza",
      codigo: "division-5",
      nombre: "División 5",
      limite: { ramal: "u-troncal", kmDesde: 300, kmHasta: 420 },
      vigenteDesde: "2026-06-01",
      vigenteHasta: "2026-08-01",
    });
    expect(antes.dentro && Object.isFrozen(antes.zona)).toBe(true);
    const despues = await consultas.tramo(base.db, { ramal: "u-troncal", km: 410, fecha: "2026-08-01" });
    expect(despues.dentro && despues.zona).toBeNull();
  });
});

describe("REQ-RED-035: la ficha de una ubicación empieza por el puerto", () => {
  it("REQ-RED-035: dados ramal, km y fecha, el puerto dice el tramo, si está dentro de la concesión y la provincia", async () => {
    const ubicacion = { ramal: "u-troncal", km: 582.4, fecha: "2026-06-01" };
    const [lugar, jurisdiccion] = await Promise.all([
      consultas.tramo(base.db, ubicacion),
      consultas.jurisdiccion(base.db, ubicacion),
    ]);
    expect(lugar).toMatchObject({ dentro: true, tramo: { tramoId } });
    expect(jurisdiccion?.provincia.codigo).toBe("AR-N");
  });

  it("REQ-RED-035: el puerto solo lee: ninguna consulta escribe en la base", async () => {
    const contar = async () => {
      const { rows } = await base.pool.query(
        `select (select count(*) from eventos.outbox) + (select count(*) from auditoria.registro)
              + (select count(*) from red_ferroviaria.tramos) + (select count(*) from red_ferroviaria.jurisdicciones)
              + (select count(*) from red_ferroviaria.limites) + (select count(*) from red_ferroviaria.situaciones)
              + (select count(*) from red_ferroviaria.responsables) as total`,
      );
      return rows[0].total as string;
    };
    const antes = await contar();
    await consultas.tramo(base.db, { ramal: "u-troncal", km: 400, fecha: "2026-06-01" });
    await consultas.jurisdiccion(base.db, { ramal: "u-troncal", km: 400, fecha: "2026-06-01" });
    expect(await contar()).toBe(antes);
  });
});
