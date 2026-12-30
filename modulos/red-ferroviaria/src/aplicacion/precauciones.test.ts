// Las precauciones de los boletines de vía por suscripción, y las dos consultas del puerto que las dan junto con la velocidad
// permanente (T2-01; REQ-RED-010; reglamento operativo art. 120; ADR 0009 y ADR 0012), contra una base efímera real y con el
// rol `crm_app`. El suscriptor corre como lo corre el worker: el de `worker.ts`, en una transacción por evento.
import path from "node:path";
import { crearDb, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Evento } from "@crm/eventos";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { crearConsultasDeRed } from "../consultas.ts";
import { suscriptorDePrecaucionesDeBoletines } from "../worker.ts";
import { registrarSegmentoDeCapa } from "./capas.ts";
import { mensajesRechazados } from "./cierreDeCruce.ts";
import { afectarTramo, desafectarTramo } from "./desafectacion.ts";
import { PRECAUCIONES_DE_BOLETINES } from "./precauciones.ts";
import { cambiarProgresivas } from "./progresivas.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-06-15T15:00:00Z");
const RTV = { nombre: "Ing. Norma Reservada", cargo: "Responsable Técnica de Vía", empresa: "concesionaria" };
const CONTACTO = "Capataz Raúl Reservado";
const HOY = "2026-06-15";

let base: BaseDePrueba;
let db: Kysely<object>;
let tramoId: string;
const consultas = crearConsultasDeRed();

beforeEach(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  db = crearDb(base.poolApp);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "uc", linea: "urquiza", nombre: "UC" });
  });
  const tramo = (kmDesde: number, kmHasta: number, fila: number) =>
    registrarTramo(
      base.db,
      {
        ...{ ramal: "uc", kmDesde, kmHasta, vigenteDesde: "2026-01-01" },
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 21, fila },
      },
      ACTOR,
    );
  ({ tramoId } = await tramo(200, 300, 1));
  await tramo(320, 400, 2);
  for (const [capa, valor, kmDesde, kmHasta, via] of [
    ["velocidad", { kmPorHora: 60 }, 200, 250, "unica"],
    ["velocidad", { kmPorHora: 40 }, 250, 290, "ascendente"],
    ["carga-por-eje", { toneladas: 20 }, 200, 270, "unica"],
  ] as const) {
    await registrarSegmentoDeCapa(
      base.db,
      { capa, valor, kmDesde, kmHasta, via, ramal: "uc", vigenteDesde: "2026-01-01", fundamento: "Informe 1" } as never,
      ACTOR,
      RELOJ,
      RTV,
    );
  }
});
afterEach(() => base?.cerrar());

const evento = (que: "incluida" | "excluida", datos: object, version = 1): Evento => ({
  id: nuevoId("evt"),
  tipo: `boletines.restriccion.${que}`,
  version,
  ocurrido: new Date("2026-06-01T12:00:00Z"),
  datos: datos as Evento["datos"],
  reservados: [],
});
const renglon = (cambios: object = {}) => ({
  renglonId: "ren_1",
  boletin: "BV 123/2026",
  linea: "urquiza",
  ramal: "uc",
  kmDesde: 240,
  kmHasta: 245,
  tipo: "A",
  velocidad: 12,
  contacto: CONTACTO,
  rigeDesde: "2026-06-01T08:00:00-03:00",
  otroCampo: "se ignora",
  ...cambios,
});
const incluir = (cambios: object = {}) => evento("incluida", renglon(cambios));
const excluir = (rigeDesde: string, renglonId = "ren_1") => evento("excluida", { renglonId, rigeDesde });

/** Corre el handler como el worker: una transacción por evento. */
async function recibir(...eventos: Evento[]) {
  const s = suscriptorDePrecaucionesDeBoletines;
  expect(s.nombre).toBe(PRECAUCIONES_DE_BOLETINES);
  for (const e of eventos) {
    expect(s.tipos).toContain(e.tipo);
    await db.transaction().execute((trx) => s.manejar(e, trx as never));
  }
}
const enElTramo = (fecha = HOY, kmDesde = 200, kmHasta = 400) =>
  consultas.velocidadesDeTramo(db, { ramal: "uc", kmDesde, kmHasta, fecha });
const ACTO = { acto: "Resolución AC 9/2026", actoFecha: "2026-06-05", fundamento: "Nueva medición" };
const correr = (tramo: string, kmDesde: number, kmHasta: number, vigenteDesde: string) =>
  cambiarProgresivas(base.db, { tramoId: tramo, kmDesde, kmHasta, vigenteDesde, ...ACTO }, ACTOR, RELOJ);
/** En qué km sale cada precaución ese día. */
const kmsEl = async (fecha: string) =>
  (await enElTramo(fecha)).precauciones.map((p) => [p.renglonId, p.kmDesde, p.kmHasta]);
const guardadas = async () => {
  const { rows } = await sql<{ precauciones: number; exclusiones: number; eventos: number; auditorias: number }>`
    select (select count(*)::int from red_ferroviaria.precauciones) as precauciones,
           (select count(*)::int from red_ferroviaria.exclusiones_de_precauciones) as exclusiones,
           (select count(*)::int from eventos.outbox where tipo like 'red-ferroviaria.precaucion-%') as eventos,
           (select count(*)::int from auditoria.registro where recurso like 'red-ferroviaria.precaucion/%') as auditorias`.execute(
    base.db,
  );
  return rows[0];
};

describe("la velocidad permanente y las precauciones", () => {
  it("REQ-RED-010: por segmento, la velocidad y la carga permanentes con su fecha y su decisión, sin inventar un hueco", async () => {
    const { segmentos, precauciones } = await enElTramo();
    const v = (kmPorHora: number) => expect.objectContaining({ valor: { kmPorHora }, vigenteDesde: "2026-01-01" });
    const t = expect.objectContaining({ valor: { toneladas: 20 }, decisionDelRtvId: expect.stringMatching(/^rtv_/) });
    expect(segmentos).toEqual([
      { via: "unica", kmDesde: 200, kmHasta: 250, velocidad: v(60), cargaPorEje: t },
      { via: "ascendente", kmDesde: 250, kmHasta: 270, velocidad: v(40), cargaPorEje: t },
      { via: "descendente", kmDesde: 250, kmHasta: 270, velocidad: "sin dato", cargaPorEje: t },
      { via: "ascendente", kmDesde: 270, kmHasta: 290, velocidad: v(40), cargaPorEje: "sin dato" },
      { via: "descendente", kmDesde: 270, kmHasta: 290, velocidad: "sin dato", cargaPorEje: "sin dato" },
      { via: "unica", kmDesde: 290, kmHasta: 300, velocidad: "sin dato", cargaPorEje: "sin dato" },
      // Entre los km 300 y 320 no hay tramo.
      { via: "unica", kmDesde: 320, kmHasta: 400, velocidad: "sin dato", cargaPorEje: "sin dato" },
    ]);
    expect(precauciones).toEqual([]);
    // En los dos sentidos da lo mismo, y lo pedido puede empezar adentro de un segmento.
    expect((await enElTramo(HOY, 260, 240)).segmentos.map((s) => [s.via, s.kmDesde, s.kmHasta])).toEqual([
      ["unica", 240, 250],
      ["ascendente", 250, 260],
      ["descendente", 250, 260],
    ]);
  });

  it("REQ-RED-010: una precaución se da aparte y no pisa la velocidad permanente", async () => {
    const antes = await enElTramo();
    await recibir(incluir());
    const { precauciones, ...permanente } = await enElTramo();
    expect({ ...permanente, precauciones: [] }).toEqual(antes);
    expect(precauciones).toEqual([
      {
        ...{ renglonId: "ren_1", boletin: "BV 123/2026", kmDesde: 240, kmHasta: 245, tipo: "A", velocidad: 12 },
        ...{ cargaPorEje: null },
        ...{ seccion: null, rigeDesde: "2026-06-01T11:00:00.000Z", rigeHasta: null },
      },
    ]);
    const enElKm = await consultas.velocidadVigente(db, { ramal: "uc", km: 245, fecha: HOY });
    expect(enElKm).toMatchObject({
      permanentes: [
        { via: "unica", velocidad: { valor: { kmPorHora: 60 } }, cargaPorEje: { valor: { toneladas: 20 } } },
      ],
      precauciones: [{ renglonId: "ren_1", velocidad: 12 }],
    });
    expect((await consultas.velocidadVigente(db, { ramal: "uc", km: 246, fecha: HOY })).precauciones).toEqual([]);
    const afuera = await consultas.velocidadVigente(db, { ramal: "uc", km: 310, fecha: HOY });
    expect(afuera).toMatchObject({ permanentes: [], precauciones: [] });
    expect(Object.isFrozen(enElKm.precauciones)).toBe(true);
  });

  it("REQ-RED-010: rige el día en que empieza y el día en que se excluye, en hora argentina, y ninguno más", async () => {
    // Empieza el 1 a las 23:30 en Argentina, que en UTC ya es el 2, y termina el 10 a las 08:00.
    await recibir(incluir({ rigeDesde: "2026-06-01T23:30:00-03:00" }), excluir("2026-06-10T08:00:00-03:00"));
    const dias = [];
    for (const fecha of ["2026-05-31", "2026-06-01", "2026-06-10", "2026-06-11"]) {
      dias.push((await enElTramo(fecha)).precauciones.length);
    }
    expect(dias).toEqual([0, 1, 1, 0]);
    expect((await enElTramo("2026-06-10")).precauciones).toMatchObject([{ rigeHasta: "2026-06-10T11:00:00.000Z" }]);
  });

  it("REQ-RED-010: la que termina a las 0 h no rige ese día, y la que se excluye antes de empezar no rige nunca", async () => {
    await recibir(incluir(), excluir("2026-06-10T00:00:00-03:00"));
    expect((await enElTramo("2026-06-09")).precauciones).toHaveLength(1);
    expect((await enElTramo("2026-06-10")).precauciones).toEqual([]);
    const otra = "ren_2";
    await recibir(incluir({ renglonId: otra, rigeDesde: "2026-06-12T08:00:00-03:00" }));
    await recibir(excluir("2026-06-12T07:00:00-03:00", otra));
    expect((await enElTramo("2026-06-12")).precauciones).toEqual([]);
  });

  it("REQ-RED-003: si el tramo se corre, la precaución sigue en la misma vía con los km nuevos", async () => {
    await recibir(
      incluir(),
      incluir({ renglonId: "ren_2", kmDesde: 300, kmHasta: 300, tipo: "B", velocidad: 0 }),
      incluir({ renglonId: "ren_3", kmDesde: 330, kmHasta: 340 }),
    );
    await correr(tramoId, 210, 310, "2026-06-10");
    expect(await kmsEl("2026-06-09")).toEqual([
      ["ren_1", 240, 245],
      ["ren_2", 300, 300],
      ["ren_3", 330, 340],
    ]);
    expect(await kmsEl(HOY)).toEqual([
      ["ren_1", 250, 255],
      ["ren_2", 310, 310],
      ["ren_3", 330, 340],
    ]);
  });

  it("REQ-RED-003: si el corrimiento se registra después y rige desde antes, la precaución sale en la vía afectada", async () => {
    // El 12 entra el boletín; el 15 se registra que desde el 10 el tramo tiene otros km.
    await recibir(incluir({ rigeDesde: "2026-06-12T08:00:00-03:00" }));
    expect(await kmsEl(HOY)).toEqual([["ren_1", 240, 245]]);
    await correr(tramoId, 210, 310, "2026-06-10");
    for (const fecha of ["2026-06-12", HOY]) expect(await kmsEl(fecha)).toEqual([["ren_1", 250, 255]]);
    const enElKm = async (km: number) =>
      (await consultas.velocidadVigente(db, { ramal: "uc", km, fecha: HOY })).precauciones.map((p) => p.velocidad);
    expect([await enElKm(242), await enElKm(252)]).toEqual([[], [12]]);
    // El boletín que llega después ya dice los km nuevos.
    await recibir(incluir({ renglonId: "ren_2", rigeDesde: "2026-06-12T08:00:00-03:00" }));
    expect(await kmsEl(HOY)).toEqual([
      ["ren_2", 240, 245],
      ["ren_1", 250, 255],
    ]);
  });

  it("REQ-RED-010: si el tramo se desafecta, vuelve como otro y se corre, sale una sola vez y en los km de hoy", async () => {
    await recibir(incluir());
    await desafectarTramo(base.db, { tramoId, vigenteDesde: "2026-06-05", ...ACTO }, ACTOR, RELOJ);
    const vuelve = { ramal: "uc", kmDesde: 200, kmHasta: 300, vigenteDesde: "2026-06-06", ...ACTO };
    const otro = await afectarTramo(base.db, vuelve, ACTOR, RELOJ);
    await correr(otro.tramoId, 205, 305, "2026-06-10");
    expect(await kmsEl("2026-06-07")).toEqual([["ren_1", 240, 245]]);
    expect(await kmsEl(HOY)).toEqual([["ren_1", 245, 250]]);
  });

  it("REQ-RED-010: las de otro ramal no salen, aunque tengan los mismos km", async () => {
    await base.db.transaction().execute((trx) => darDeAltaRamal(trx, { id: "u2", linea: "urquiza", nombre: "U2" }));
    await recibir(incluir({ ramal: "u2" }));
    expect((await enElTramo()).precauciones).toEqual([]);
    const enU2 = { ramal: "u2", kmDesde: 200, kmHasta: 400, fecha: HOY };
    expect((await consultas.velocidadesDeTramo(db, enU2)).precauciones).toMatchObject([{ renglonId: "ren_1" }]);
  });

  it("REQ-BOL-017 y REQ-RED-010: una precaución de carga por eje, sola o con la velocidad, se guarda, sale y se publica", async () => {
    await recibir(
      incluir({ velocidad: undefined, cargaPorEje: 17.5 }),
      incluir({ renglonId: "ren_2", kmDesde: 250, kmHasta: 251, cargaPorEje: 16 }),
      incluir({ renglonId: "ren_3", kmDesde: 260, kmHasta: 261 }),
      // Los mismos datos otra vez: ya estaba.
      incluir({ velocidad: null, cargaPorEje: 17.5 }),
    );
    expect(await mensajesRechazados(db)).toEqual([]);
    const esperadas = [
      { renglonId: "ren_1", velocidad: null, cargaPorEje: 17.5 },
      { renglonId: "ren_2", velocidad: 12, cargaPorEje: 16 },
      { renglonId: "ren_3", velocidad: 12, cargaPorEje: null },
    ];
    expect((await enElTramo()).precauciones).toMatchObject(esperadas);
    const { rows } = await sql<{ datos: object }>`
      select datos from eventos.outbox where tipo = 'red-ferroviaria.precaucion-incorporada' order by seq`.execute(
      base.db,
    );
    expect(rows.map((r) => r.datos)).toMatchObject(esperadas);
    // Con otra carga es otro renglón: rige el primero.
    const otra = incluir({ velocidad: null, cargaPorEje: 15 });
    await recibir(otra);
    expect(await mensajesRechazados(db, { eventoId: otra.id })).toMatchObject([{ motivo: "renglon-repetido" }]);
  });

  it("REQ-RED-010: la que cae en km sin tramo se guarda, y no sale en lo que pregunta por la vía", async () => {
    await recibir(incluir({ kmDesde: 305, kmHasta: 310 }));
    expect(await guardadas()).toMatchObject({ precauciones: 1 });
    expect((await enElTramo(HOY, 200, 300)).precauciones).toEqual([]);
    expect((await enElTramo(HOY, 320, 400)).precauciones).toEqual([]);
  });

  it("REQ-RED-010: el puerto rechaza una fecha y un km inválidos, y no dice quién es el RTV ni el contacto (Ley 25.326)", async () => {
    await recibir(incluir());
    await expect(enElTramo("2026-02-30")).rejects.toMatchObject({ codigo: "ubicacion-invalida" });
    await expect(enElTramo(HOY, 240, 240)).rejects.toMatchObject({ codigo: "km-invalido" });
    await expect(enElTramo(HOY, Number.NaN, 240)).rejects.toMatchObject({ codigo: "km-invalido" });
    const todo = JSON.stringify([
      await enElTramo(),
      await consultas.velocidadVigente(db, { ramal: "uc", km: 240, fecha: HOY }),
    ]);
    expect(todo).not.toMatch(/Reservad|contacto|"cargo"/);
  });
});

describe("el suscriptor de boletines", () => {
  it("REQ-RED-010: es idempotente por el evento y por el renglón, y no espera a que lleguen en orden", async () => {
    const [entra, sale] = [incluir(), excluir("2026-06-10T08:00:00-03:00")];
    await recibir(sale, entra);
    const una = { precauciones: 1, exclusiones: 1, eventos: 2, auditorias: 2 };
    expect(await guardadas()).toEqual(una);
    // El mismo evento otra vez, y los mismos datos en otro evento.
    await recibir(entra, sale, incluir(), excluir("2026-06-10T11:00:00Z"));
    expect(await guardadas()).toEqual(una);
    expect(await mensajesRechazados(db)).toEqual([]);
    expect((await enElTramo("2026-06-09")).precauciones).toHaveLength(1);
    expect((await enElTramo("2026-06-11")).precauciones).toEqual([]);
  });

  it("REQ-RED-010: lo que no se puede aplicar queda en el registro de rechazados, sin sus datos, y el worker sigue", async () => {
    await recibir(incluir(), excluir("2026-06-10T08:00:00-03:00"));
    const antes = await guardadas();
    const casos: [Evento, string, string[]][] = [
      [evento("incluida", renglon(), 2), "version-desconocida", ["version"]],
      [
        evento("incluida", {}),
        "no-valida",
        "renglonId boletin linea ramal kmDesde kmHasta tipo velocidad rigeDesde".split(" "),
      ],
      [incluir({ renglonId: "ren_2", velocidad: 0 }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", velocidad: 0.001 }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", velocidad: 1e9 }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", tipo: "B" }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", velocidad: undefined }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", cargaPorEje: 0 }), "no-valida", ["cargaPorEje"]],
      [incluir({ renglonId: "ren_2", tipo: "B", velocidad: null, cargaPorEje: 17 }), "no-valida", ["velocidad"]],
      [incluir({ renglonId: "ren_2", kmHasta: 1e9 }), "no-valida", ["kmHasta"]],
      [incluir({ renglonId: "ren_2", contacto: { nombre: CONTACTO } }), "no-valida", ["contacto"]],
      [incluir({ renglonId: "ren_2", rigeDesde: "2026-06-01" }), "no-valida", ["rigeDesde"]],
      // PostgreSQL no guarda el año 0 ni lo que en UTC cae en el año 10000 (ISO 8601 de cuatro cifras).
      [incluir({ renglonId: "ren_2", rigeDesde: "0000-06-01T08:00:00-03:00" }), "no-valida", ["rigeDesde"]],
      [incluir({ renglonId: "ren_2", rigeDesde: "9999-12-31T23:30:00-03:00" }), "no-valida", ["rigeDesde"]],
      [excluir("0000-06-01T08:00:00-03:00", "ren_2"), "no-valida", ["rigeDesde"]],
      [excluir("9999-12-31T23:30:00-03:00", "ren_2"), "no-valida", ["rigeDesde"]],
      [incluir({ renglonId: "ren_2", ramal: "u9" }), "ramal-inexistente", ["ramal"]],
      [incluir({ renglonId: "ren_2", linea: "belgrano" }), "ramal-inexistente", ["ramal"]],
      [incluir({ velocidad: 30 }), "renglon-repetido", ["renglonId"]],
      [excluir("2026-06-20T08:00:00-03:00"), "renglon-repetido", ["renglonId"]],
      [evento("excluida", { rigeDesde: "ayer" }), "no-valida", ["renglonId", "rigeDesde"]],
    ];
    for (const [e, motivo, campos] of casos) {
      await recibir(e, e);
      const [rechazado, ...mas] = await mensajesRechazados(db, { eventoId: e.id });
      expect([rechazado?.motivo, rechazado?.errores.map((x) => x.campo), mas]).toEqual([motivo, campos, []]);
      expect(JSON.stringify(rechazado)).not.toContain(CONTACTO);
    }
    expect(await guardadas()).toEqual(antes);
    // Lo primero que llegó de cada renglón es lo que rige.
    expect((await enElTramo("2026-06-09")).precauciones).toMatchObject([{ velocidad: 12 }]);
  });

  it("REQ-RED-010: el contacto se guarda, y no va en el evento ni en claro en la auditoría (Ley 25.326)", async () => {
    await recibir(incluir());
    const { rows } = await sql<{ contacto: string; eventos: string; auditoria: string }>`
      select (select contacto from red_ferroviaria.precauciones) as contacto,
             (select jsonb_agg(to_jsonb(o))::text from eventos.outbox o) as eventos,
             (select jsonb_agg(to_jsonb(r))::text from auditoria.registro r) as auditoria`.execute(base.db);
    expect(rows[0]?.contacto).toBe(CONTACTO);
    expect(rows[0]?.eventos).toContain('"red-ferroviaria.precaucion-incorporada"');
    expect(rows[0]?.eventos).not.toMatch(/contacto|Reservado/);
    expect(rows[0]?.auditoria).toContain('"contacto": "[reservado]"');
    expect(rows[0]?.auditoria).not.toContain(CONTACTO);
  });
});

describe("lo guardado", () => {
  it("REQ-RED-010: las precauciones de un ramal se buscan por el ramal y su fecha, con su índice", async () => {
    const { rows } = await base.pool.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where indexname = 'precauciones_por_ramal'",
    );
    expect(rows[0]?.indexdef).toMatch(/\(ramal, rige_desde\)$/);
  });

  it("REQ-RED-010: la base guarda una sola decisión por cambio, y de cada precaución solo lo que su tipo admite", async () => {
    const repetida = sql`
      insert into red_ferroviaria.decisiones_del_rtv (id, cambio_id, linea, ramal, nombre, cargo, empresa)
      select ${nuevoId("rtv")}, cambio_id, linea, ramal, 'Otro', 'RTV', empresa
        from red_ferroviaria.decisiones_del_rtv limit 1`;
    await expect(repetida.execute(db)).rejects.toMatchObject({ constraint: "decisiones_del_rtv_una_por_cambio" });
    const guardar = (tipo: string, velocidad: number | null, carga: number | null) => {
      const id = nuevoId("ren");
      return sql`
        insert into red_ferroviaria.precauciones
               (renglon_id, boletin, linea, ramal, km_desde, km_hasta, tipo, velocidad, carga_por_eje, rige_desde,
                evento_id, ultimo_tramo_id)
        values (${id}, 'BV 1', 'urquiza', 'uc', 240, 245, ${tipo}, ${velocidad}, ${carga}, now(), ${id}, 1)`.execute(
        db,
      );
    };
    for (const [tipo, velocidad, carga] of [
      ...([
        ["A", 0, null],
        ["A", 0, 17],
        ["A", null, null],
        ["A", -1, null],
        ["A", 12, 0],
      ] as const),
      ...([
        ["B", 12, null],
        ["B", null, null],
        ["B", null, 17],
        ["C", 0, null],
      ] as const),
    ]) {
      await expect(guardar(tipo, velocidad, carga), `${tipo} ${velocidad} ${carga}`).rejects.toMatchObject({
        code: "23514",
      });
    }
    for (const [tipo, velocidad, carga] of [
      ...([
        ["A", 12, null],
        ["A", null, 17],
        ["A", 12, 17],
        ["B", 0, null],
        ["B", 0, 17],
      ] as const),
    ]) {
      await guardar(tipo, velocidad, carga);
    }
  });

  it("REQ-RED-010: la base no deja cambiar ni borrar un RTV, una precaución ni una exclusión, y marca los datos de personas", async () => {
    await recibir(incluir(), excluir("2026-06-10T08:00:00-03:00"));
    await sql`
      insert into red_ferroviaria.alcances_de_decisiones_del_rtv
             (cambio_id, linea, ramal, capa, via, km_desde, km_hasta, vigente_desde, ultimo_tramo_id)
      select cambio_id, linea, ramal, 'velocidad', 'unica', 250, 251, '2026-01-01', 1
        from red_ferroviaria.decisiones_del_rtv limit 1`.execute(db);
    for (const [tabla, columna] of [
      ["decisiones_del_rtv", "nombre"],
      ["alcances_de_decisiones_del_rtv", "via"],
      ["precauciones", "boletin"],
      ["exclusiones_de_precauciones", "evento_id"],
    ]) {
      const t = `red_ferroviaria.${tabla}`;
      expect((await base.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n).toBeGreaterThan(0);
      for (const orden of [`update ${t} set ${columna} = 'otro'`, `delete from ${t}`, `truncate ${t}`]) {
        await expect(base.pool.query(orden), orden).rejects.toThrow(/no admite/);
        await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      }
    }
    const { rows } = await base.pool.query(
      `select c.relname || '.' || a.attname as columna from pg_description d
         join pg_class c on c.oid = d.objoid join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid
        where c.relname in ('decisiones_del_rtv', 'precauciones') and d.description like 'reservado%' order by 1`,
    );
    expect(rows.map((r) => r.columna)).toEqual([
      "decisiones_del_rtv.cargo",
      "decisiones_del_rtv.nombre",
      "precauciones.contacto",
    ]);
  });
});
