// Capas de atributos y clase de vía contra una base efímera real (ADR 0006), migrada con todo el monorepo: el alta de
// un segmento registra su cambio, audita y publica en la misma transacción; dos segmentos de la misma capa no se
// superponen; la consulta por ramal y km da el valor de cada capa o «sin dato»; los huecos salen por capa y línea; la
// clase exigida no cambia sin un acto de la AC y la brecha sale en km por línea (REQ-RED-008 y REQ-RED-009).
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SIN_DATO } from "../dominio/capas.ts";
import {
  atributosALaFecha,
  brechaDeClaseDeVia,
  cambiarClaseDeVia,
  huecosDeCapasALaFecha,
  registrarSegmentoDeCapa,
  segmentosDeCapaALaFecha,
  versionesDelSegmento,
} from "./capas.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
/** Hoy es el 10 de marzo de 2027 en Argentina. */
const RELOJ = relojFijo("2027-03-10T15:00:00Z");
const DESDE = "2027-03-10";

let base: BaseDePrueba;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const velocidad = (ramal: string, kmDesde: number, kmHasta: number, kmPorHora: number, vigenteDesde = DESDE) =>
  registrarSegmentoDeCapa(
    base.db,
    {
      capa: "velocidad",
      ramal,
      kmDesde,
      kmHasta,
      valor: { kmPorHora },
      vigenteDesde,
      fundamento: "Relevamiento de velocidades",
    },
    ACTOR,
    RELOJ,
  );

const clase = (
  ramal: string,
  kmDesde: number,
  kmHasta: number,
  valor: { recibida: null | string; actual: null | string; exigida: null | string },
) =>
  registrarSegmentoDeCapa(
    base.db,
    {
      capa: "clase",
      ramal,
      kmDesde,
      kmHasta,
      valor: valor as never,
      vigenteDesde: DESDE,
      acto: "Resolución AC 3/2027",
      actoFecha: "2027-03-01",
    },
    ACTOR,
    RELOJ,
  );

const tramo = (linea: string, ramal: string, kmDesde: number, kmHasta: number) =>
  registrarTramo(
    base.db,
    { ramal, kmDesde, kmHasta, origen: { tipo: "anexo-i", linea, pagina: 22, fila: 1 }, vigenteDesde: "2026-07-01" },
    ACTOR,
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const ramal of ["c", "cc", "f1", "h", "x"])
      await darDeAltaRamal(trx, { id: ramal, linea: "belgrano", nombre: `Ramal ${ramal}` });
    await darDeAltaRamal(trx, { id: "uc", linea: "urquiza", nombre: "Troncal UC" });
  });
});

afterAll(() => base?.cerrar());

describe("registrarSegmentoDeCapa", () => {
  it("REQ-RED-008: guarda el segmento de la capa con su cambio, lo audita y publica el evento en la misma transacción", async () => {
    const segmento = await velocidad("c", 0, 10, 30);
    expect(segmento).toMatchObject({
      linea: "belgrano",
      ramal: "c",
      capa: "velocidad",
      via: "unica",
      kmDesde: 0,
      kmHasta: 10,
      valor: { kmPorHora: 30 },
      origen: null,
      vigenteDesde: DESDE,
      vigenteHasta: null,
      cambio: { fundamento: "Relevamiento de velocidades", autor: "usuario:vyo-1", retroactivo: false },
    });
    expect(segmento.segmentoId).toBe(segmento.versionId);

    const auditoria = await sql<{ accion: string }>`
      select accion from auditoria.registro where recurso = ${`red-ferroviaria.segmento-de-capa/${segmento.segmentoId}`}`.execute(
      base.db,
    );
    expect(auditoria.rows).toEqual([{ accion: "crear" }]);
    const eventos = await sql<{ datos: { segmentoId: string } }>`
      select datos from eventos.outbox where tipo = 'red-ferroviaria.segmento-de-capa-registrado'`.execute(base.db);
    expect(eventos.rows.map((e) => e.datos.segmentoId)).toContain(segmento.segmentoId);
  });

  it("REQ-RED-008: dos segmentos vigentes de la misma capa no se superponen en un ramal; otra capa en los mismos km sí", async () => {
    await velocidad("cc", 0, 10, 30);
    const error = await errorDe(velocidad("cc", 5, 15, 45));
    expect(error.codigo).toBe("segmento-superpuesto");
    expect(error.estado).toBe(409);
    // Cada capa es independiente: otra partición en los mismos km vale.
    await registrarSegmentoDeCapa(
      base.db,
      {
        capa: "carga-por-eje",
        ramal: "cc",
        kmDesde: 3,
        kmHasta: 7,
        valor: { toneladas: 20 },
        vigenteDesde: DESDE,
        fundamento: "Anexo III",
      },
      ACTOR,
      RELOJ,
    );
    // El contiguo vale.
    await velocidad("cc", 10, 15, 45);
  });

  it("REQ-RED-008: dos altas superpuestas en paralelo: una sola entra", async () => {
    const resultados = await Promise.allSettled([velocidad("h", 0, 10, 30), velocidad("h", 5, 15, 30)]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rechazo.reason).toMatchObject({ codigo: "segmento-superpuesto" });
  });

  it("REQ-RED-009: un segmento de clase con exigida pide el acto de la AC; rechaza el ramal que no existe", async () => {
    const sinActo = await errorDe(
      registrarSegmentoDeCapa(
        base.db,
        {
          capa: "clase",
          ramal: "x",
          kmDesde: 0,
          kmHasta: 10,
          valor: { recibida: null, actual: "II", exigida: "III" },
          vigenteDesde: DESDE,
          fundamento: "Lo dice el relevamiento",
        },
        ACTOR,
        RELOJ,
      ),
    );
    expect(sinActo.codigo).toBe("cambio-invalido");
    expect(sinActo.errores?.map((e) => e.campo)).toEqual(["acto", "actoFecha"]);
    expect((await errorDe(velocidad("no-existe", 0, 1, 30))).estado).toBe(404);
  });
});

describe("atributosALaFecha y huecosDeCapasALaFecha", () => {
  it("REQ-RED-008: la consulta por ramal y km devuelve el valor de cada capa o «sin dato»", async () => {
    await velocidad("f1", 163.931, 100, 40);
    await clase("f1", 163.931, 0.211, { recibida: null, actual: "III", exigida: "III" });
    const { atributos } = await atributosALaFecha(base.db, { ramal: "f1", km: "120,5", fecha: "2027-04-01" });
    expect(atributos.velocidad).toMatchObject([{ valor: { kmPorHora: 40 }, kmDesde: 163.931, kmHasta: 100 }]);
    expect(atributos.clase).toMatchObject([{ valor: { recibida: null, actual: "III", exigida: "III" } }]);
    expect(atributos.intervencion).toBe(SIN_DATO);
    expect(atributos.regimen).toBe(SIN_DATO);
    const antes = await atributosALaFecha(base.db, { ramal: "f1", km: 120.5, fecha: "2027-03-09" });
    expect(antes.atributos.velocidad).toBe(SIN_DATO);
    expect((await atributosALaFecha(base.db, { ramal: "f1", km: 50, fecha: "2027-04-01" })).atributos.velocidad).toBe(
      SIN_DATO,
    );
    expect((await errorDe(atributosALaFecha(base.db, { ramal: "f1", km: 50, fecha: "ayer" }))).codigo).toBe(
      "ubicacion-invalida",
    );
  });

  it("REQ-RED-008: el listado de huecos sale por capa y por línea con sus km", async () => {
    await tramo("belgrano", "f1", 163.931, 0.211);
    await tramo("urquiza", "uc", 0, 50);
    const huecos = await huecosDeCapasALaFecha(base.db, {
      fecha: "2027-04-01",
      linea: "belgrano",
      capas: ["velocidad", "clase"],
    });
    expect(huecos).toEqual([
      {
        capa: "velocidad",
        linea: "belgrano",
        km: 99.789,
        huecos: [{ tramoId: expect.any(String), ramal: "f1", kmDesde: 0.211, kmHasta: 100, longitud: 99.789 }],
      },
      { capa: "clase", linea: "belgrano", km: 0, huecos: [] },
    ]);
    const todas = await huecosDeCapasALaFecha(base.db, { fecha: "2027-04-01" });
    expect(todas.filter((h) => h.linea === "urquiza").map((h) => [h.capa, h.km])).toEqual([
      ["clase", 50],
      ["velocidad", 50],
      ["carga-por-eje", 50],
      ["superestructura", 50],
      ["intervencion", 50],
      ["regimen", 50],
    ]);
  });
});

describe("cambiarClaseDeVia", () => {
  it("REQ-RED-009: cada segmento guarda la recibida, la actual y la exigida; la recibida se carga con su fundamento", async () => {
    const segmento = await clase("x", 0, 10, { recibida: null, actual: "II", exigida: "III" });
    const nueva = await cambiarClaseDeVia(
      base.db,
      {
        segmentoId: segmento.segmentoId,
        recibida: "II",
        fundamento: "Inventario inicial, acta de TdP",
        vigenteDesde: "2027-03-11",
      },
      ACTOR,
      RELOJ,
    );
    expect(nueva).toMatchObject({
      segmentoId: segmento.segmentoId,
      valor: { recibida: "II", actual: "II", exigida: "III" },
      vigenteDesde: "2027-03-11",
    });
    expect(nueva.versionId).not.toBe(segmento.versionId);
    const versiones = await versionesDelSegmento(base.db, { segmentoId: segmento.segmentoId });
    expect(versiones.map((v) => [v.vigenteDesde, v.vigenteHasta, v.valor])).toEqual([
      ["2027-03-10", "2027-03-11", { recibida: null, actual: "II", exigida: "III" }],
      ["2027-03-11", null, { recibida: "II", actual: "II", exigida: "III" }],
    ]);
    // Un cambio que rige desde el inicio de la versión vigente (o antes) se rechaza.
    const antes = await errorDe(
      cambiarClaseDeVia(
        base.db,
        { segmentoId: segmento.segmentoId, actual: "III", fundamento: "x", vigenteDesde: "2027-03-11" },
        ACTOR,
        RELOJ,
      ),
    );
    expect(antes.codigo).toBe("cambio-invalido");
  });

  it("REQ-RED-009: la clase exigida no se edita sin un acto de la AC (dominio y base)", async () => {
    const segmento = await clase("x", 20, 30, { recibida: "II", actual: "II", exigida: "III" });
    const sinActo = await errorDe(
      cambiarClaseDeVia(
        base.db,
        { segmentoId: segmento.segmentoId, exigida: "II", fundamento: "Error de tipeo", vigenteDesde: "2027-03-11" },
        ACTOR,
        RELOJ,
      ),
    );
    expect(sinActo.codigo).toBe("cambio-invalido");
    expect(sinActo.errores?.map((e) => e.campo)).toEqual(["acto", "actoFecha"]);
    // La base tampoco deja una versión con otra exigida si su cambio no tiene acto.
    const cambio = await sql<{ id: string }>`
      insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, autor, retroactivo)
      values ('segmento/1', 'clase', '2027-04-01', 'a mano', 'usuario:x', false) returning id::text as id`.execute(
      base.db,
    );
    await expect(
      sql`insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, km_desde, km_hasta, valor,
            cambio_id, vigente_desde)
          values (${segmento.segmentoId}::bigint, 'belgrano', 'x', 'clase', 20, 30,
                  '{"recibida": "II", "actual": "II", "exigida": "I"}'::jsonb, ${cambio.rows[0]?.id}::bigint, '2030-01-01')`.execute(
        base.db,
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: "clase_exigida_sin_acto" });

    const conActo = await cambiarClaseDeVia(
      base.db,
      {
        segmentoId: segmento.segmentoId,
        exigida: "II",
        acto: "Resolución AC 12/2027",
        actoFecha: "2027-03-05",
        vigenteDesde: "2027-03-11",
      },
      ACTOR,
      RELOJ,
    );
    expect(conActo).toMatchObject({ valor: { exigida: "II" }, cambio: { acto: "Resolución AC 12/2027" } });
    const eventos = await sql<{ datos: { anterior: { vigenteHasta: string }; nueva: { versionId: string } } }>`
      select datos from eventos.outbox where tipo = 'red-ferroviaria.clase-de-via-cambiada'`.execute(base.db);
    expect(eventos.rows.at(-1)?.datos).toMatchObject({
      anterior: { vigenteHasta: "2027-03-11" },
      nueva: { versionId: conActo.versionId },
    });
  });

  it("REQ-RED-009: solo cambia segmentos de clase que existen", async () => {
    const otro = await velocidad("x", 40, 50, 30);
    expect(
      (
        await errorDe(
          cambiarClaseDeVia(base.db, { segmentoId: otro.segmentoId, actual: "I", fundamento: "x" }, ACTOR, RELOJ),
        )
      ).codigo,
    ).toBe("cambio-invalido");
    expect(
      (await errorDe(cambiarClaseDeVia(base.db, { segmentoId: "999999", actual: "I", fundamento: "x" }, ACTOR, RELOJ)))
        .estado,
    ).toBe(404);
  });
});

describe("brechaDeClaseDeVia", () => {
  it("REQ-RED-009: dada una fecha devuelve la meta de cada segmento y la brecha en km por línea", async () => {
    await clase("uc", 0, 30, { recibida: "II", actual: "II", exigida: "III" });
    await clase("uc", 30, 45, { recibida: "III", actual: "III", exigida: "III" });
    await clase("uc", 45, 50, { recibida: null, actual: null, exigida: "IV" });
    const tomaDePosesion = "2026-07-01";
    const [antes] = await brechaDeClaseDeVia(base.db, { fecha: "2028-06-30", tomaDePosesion, linea: "urquiza" });
    expect(antes).toMatchObject({ linea: "urquiza", kmCumplidos: 45, kmConBrecha: 0, kmSinDato: 5 });
    const [despues] = await brechaDeClaseDeVia(base.db, { fecha: "2028-07-01", tomaDePosesion, linea: "urquiza" });
    expect(despues).toMatchObject({ linea: "urquiza", kmCumplidos: 15, kmConBrecha: 30, kmSinDato: 5 });
    // Con una obra obligatoria comprometida y sin habilitar en los km 0 a 30, ahí sigue rigiendo la recibida.
    const [conObra] = await brechaDeClaseDeVia(base.db, {
      fecha: "2028-07-01",
      tomaDePosesion,
      linea: "urquiza",
      obras: [
        {
          obra: "LGU 3",
          tipo: "OO",
          ramal: "uc",
          kmDesde: 0,
          kmHasta: 30,
          comprometidaDesde: "2026-07-01",
          habilitadaEl: null,
        },
      ],
    });
    expect(conObra).toMatchObject({ kmCumplidos: 45, kmConBrecha: 0, kmSinDato: 5 });
    expect(conObra?.segmentos[0]).toMatchObject({ criterio: "recibida-por-obra-pendiente", obra: "LGU 3", meta: "II" });
  });

  it("REQ-RED-009: rechaza fechas inválidas", async () => {
    expect((await errorDe(brechaDeClaseDeVia(base.db, { fecha: "2028-07-01", tomaDePosesion: "mañana" }))).codigo).toBe(
      "ubicacion-invalida",
    );
  });
});

describe("segmentosDeCapaALaFecha", () => {
  it("REQ-RED-008: lista los segmentos que rigen a la fecha, por capa y ramal", async () => {
    const segmentos = await segmentosDeCapaALaFecha(base.db, { fecha: "2027-04-01", ramal: "cc", capa: "velocidad" });
    expect(segmentos.map((s) => [s.kmDesde, s.kmHasta])).toEqual([
      [0, 10],
      [10, 15],
    ]);
  });
});
