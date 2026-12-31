// Los surcos en la base (T2-09; REQ-TRA-005; ADR 0006 y 0011): solo se agregan, una versión no toca lo que ya regía ni se
// completa después, y un horario de pasajeros no rige sin su acto. Con `crm_app`, sin importar quién escriba.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conLaHoraDeLaBase, sinLaHoraDeLaBase } from "./horaDeLaBase.test-utils.ts";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Las 23:30 del 5 en la Argentina. */
const EN = "2027-04-06T02:30:00Z";
const TABLAS = ["surcos", "versiones_de_surco", "puntos_de_surco", "aprobaciones_de_surco", "descartes_de_surco"];
const MOTIVOS = "motivos_de_correccion_de_surco";

type Valores = Record<string, unknown>;
const insertar = (tabla: string, valores: Valores) => ({
  text: `insert into trafico.${tabla} (${Object.keys(valores).join(", ")})
         values (${Object.keys(valores).map((_, i) => `$${i + 1}`)})`,
  values: Object.values(valores),
});
const ALCANCE = { empresa_id: "concesionaria", operador_empresa_id: "op", linea: "belgrano" };
const surco = (n: number, tipo: string, cambios: Valores = {}) =>
  insertar("surcos", {
    id: `sur_${uuid(n)}`,
    ...ALCANCE,
    tren: String(n),
    tipo,
    creado_por: "usuario:ana",
    creado_en: EN,
    ...cambios,
  });
const version = (n: number, numero: number, tipo: string, cambios: Valores = {}) =>
  insertar("versiones_de_surco", {
    id: `vsu_${uuid(n * 100 + numero)}`,
    surco_id: `sur_${uuid(n)}`,
    ...ALCANCE,
    tipo,
    version: numero,
    ramales: ["c3"],
    vigente_desde: "2027-04-10",
    dias: [1, 5],
    cantidad_de_puntos: 2,
    km_sin_velocidad: "[]",
    registrada_por: "usuario:ana",
    registrada_en: EN,
    ...cambios,
  });
const punto = (n: number, numero: number, orden: number, cambios: Valores = {}) =>
  insertar("puntos_de_surco", {
    version_id: `vsu_${uuid(n * 100 + numero)}`,
    ...ALCANCE,
    orden,
    ramal: "c3",
    km: orden * 10,
    llega_minuto: orden * 60,
    sale_minuto: orden * 60,
    ...cambios,
  });
const aprobacion = (n: number, numero: number, cambios: Valores = {}) =>
  insertar("aprobaciones_de_surco", {
    version_id: `vsu_${uuid(n * 100 + numero)}`,
    ...ALCANCE,
    tipo: "pasajeros",
    acto: "Resolución 1",
    fecha_del_acto: "2027-04-05",
    acuerdo_con_el_prestador: "Nota 1",
    registrada_por: "usuario:ana",
    registrada_en: EN,
    ...cambios,
  });
const descarte = (n: number, numero: number, cambios: Valores = {}) =>
  insertar("descartes_de_surco", {
    version_id: `vsu_${uuid(n * 100 + numero)}`,
    ...ALCANCE,
    tipo: "pasajeros",
    motivo: "rechazada",
    registrado_por: "usuario:ana",
    registrado_en: EN,
    ...cambios,
  });

const motivo = (n: number, tipo: string, cambios: Valores = {}) =>
  insertar(MOTIVOS, {
    id: `mcs_${uuid(n)}`,
    surco_id: `sur_${uuid(n)}`,
    ...ALCANCE,
    tipo,
    motivo: "Lo cargó mal Ana Prueba Nombrada",
    ...cambios,
  });

async function enUna(...ordenes: ReturnType<typeof insertar>[]) {
  const cliente = await base.poolApp.connect();
  try {
    await cliente.query("begin");
    for (const orden of ordenes) await cliente.query(orden);
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
  }
}
const completa = (n: number, numero: number, tipo: string, cambios: Valores = {}) => [
  version(n, numero, tipo, cambios),
  punto(n, numero, 1),
  punto(n, numero, 2),
];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesTrafico]);
  await sinLaHoraDeLaBase(base.pool);
  await enUna(surco(1, "carga"), ...completa(1, 1, "carga"));
  await enUna(surco(2, "pasajeros"), ...completa(2, 1, "pasajeros"));
  await enUna(aprobacion(2, 1));
  await enUna(surco(4, "pasajeros"), ...completa(4, 1, "pasajeros"));
  await enUna(descarte(4, 1));
});
afterAll(() => base?.cerrar());

describe("los surcos en la base", () => {
  it("REQ-TRA-005: un registro no se cambia ni se borra, tampoco como dueña de la base", async () => {
    for (const tabla of TABLAS) {
      for (const orden of [
        `update trafico.${tabla} set empresa_id = 'otra'`,
        `delete from trafico.${tabla}`,
        `truncate trafico.${tabla} cascade`,
      ]) {
        await expect(base.pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
        await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      }
    }
  });

  it("REQ-TRA-005: un surco nace con su versión, y una versión con su recorrido completo, que después no se agranda", async () => {
    await expect(enUna(surco(3, "carga"))).rejects.toMatchObject({ code: "23514" });
    const casos: ReturnType<typeof insertar>[][] = [
      [version(1, 2, "carga")],
      [version(1, 2, "carga"), punto(1, 2, 1)],
      [version(1, 2, "carga", { cantidad_de_puntos: 1 }), punto(1, 2, 1)],
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 3)],
      // El horario va hacia adelante.
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { llega_minuto: 59, sale_minuto: 60 })],
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { llega_minuto: 121, sale_minuto: 120 })],
      // Los ramales son los del recorrido: de ellos sale quién lo ve.
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { ramal: "c4" })],
      [version(1, 2, "carga", { ramales: ["c3", "c4"] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: [8] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: [] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: null }), punto(1, 2, 1), punto(1, 2, 2)],
    ];
    for (const [i, caso] of casos.entries()) {
      await expect(enUna(...caso), String(i)).rejects.toMatchObject({ code: "23514" });
    }
    await expect(enUna(punto(1, 1, 3))).rejects.toMatchObject({ code: "23514" });
    // Lleva el alcance de su surco.
    for (const cambios of [{ operador_empresa_id: "otro" }, { linea: "urquiza" }, { tipo: "servicio" }]) {
      await expect(enUna(...completa(1, 2, "carga", cambios)), JSON.stringify(cambios)).rejects.toMatchObject({
        code: "23503",
      });
    }
  });

  it("REQ-TRA-005: una versión sigue a la anterior y rige desde un día que todavía no empezó en la Argentina", async () => {
    await expect(enUna(...completa(1, 3, "carga"))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(...completa(1, 2, "carga", { vigente_desde: "2027-04-05" }))).rejects.toMatchObject({
      code: "23514",
    });
    await enUna(...completa(1, 2, "carga", { vigente_desde: "2027-04-06" }));
    await expect(enUna(...completa(1, 2, "carga"))).rejects.toMatchObject({ code: expect.stringMatching(/^23/) });
  });

  it("REQ-TRA-005: el acto se registra antes de la vigencia, sobre la última versión de un horario de pasajeros", async () => {
    const rige = async () =>
      (
        await base.poolApp.query(
          "select version, desde::text, hasta::text from trafico.vigencias_de_surco where surco_id = $1 order by version",
          [`sur_${uuid(2)}`],
        )
      ).rows;
    await enUna(...completa(2, 2, "pasajeros", { vigente_desde: "2027-04-12" }));
    expect(await rige()).toEqual([{ version: 1, desde: "2027-04-10", hasta: null }]);
    await expect(enUna(aprobacion(2, 2, { registrada_en: "2027-04-12T03:00:00Z" }))).rejects.toMatchObject({
      code: "23514",
    });
    await expect(enUna(aprobacion(2, 2, { fecha_del_acto: "2027-04-06" }))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(aprobacion(1, 2))).rejects.toMatchObject({ code: "23503" });
    await expect(enUna(aprobacion(1, 2, { tipo: "carga" }))).rejects.toMatchObject({ code: "23514" });
    await enUna(...completa(2, 3, "pasajeros", { vigente_desde: "2027-04-14" }));
    await expect(enUna(aprobacion(2, 2))).rejects.toMatchObject({ code: "23514" });
    await enUna(aprobacion(2, 3, { registrada_en: "2027-04-14T02:59:59Z" }));
    expect(await rige()).toEqual([
      { version: 1, desde: "2027-04-10", hasta: "2027-04-13" },
      { version: 3, desde: "2027-04-14", hasta: null },
    ]);
  });

  it("REQ-TRA-005: el mismo tren se vuelve a dar de alta solo en lugar del anterior, con otro tipo, una vez y sin días en común", async () => {
    const tren = { tren: "T" };
    const deja = (n: number, numero: number, desde: string) =>
      version(n, numero, "carga", { dias: null, cantidad_de_puntos: 0, vigente_desde: desde });
    const rechaza = (codigo: string, ...ordenes: ReturnType<typeof insertar>[]) =>
      expect(enUna(...ordenes)).rejects.toMatchObject({ code: codigo });
    const otro = (n: number, tipo: string, cambios: Valores = {}, desde = "2027-04-12") => [
      surco(n, tipo, { ...tren, reemplaza_a: `sur_${uuid(10)}`, ...cambios }),
      ...completa(n, 1, tipo, { vigente_desde: desde }),
    ];
    await enUna(surco(10, "carga", tren), ...completa(10, 1, "carga"));
    await rechaza("23505", surco(11, "servicio", tren), ...completa(11, 1, "servicio"));
    // El anterior todavía circula, y después, hasta el 11.
    await rechaza("23514", ...otro(11, "servicio"));
    await enUna(deja(10, 2, "2027-04-12"));
    await rechaza("23514", ...otro(11, "servicio", {}, "2027-04-11"));
    await rechaza("23514", ...otro(11, "carga"));
    await rechaza("23514", ...otro(11, "servicio", { tren: "X" }));
    await rechaza("23514", ...otro(11, "servicio", { reemplaza_a: `sur_${uuid(11)}` }));
    await enUna(...otro(11, "servicio"));
    await rechaza("23505", ...otro(12, "zorra"));
    // El nuevo no se adelanta a los días del anterior, y el anterior no vuelve.
    await rechaza("23514", ...completa(11, 2, "servicio", { vigente_desde: "2027-04-11" }));
    await rechaza("23514", ...completa(10, 3, "carga", { vigente_desde: "2027-04-20" }));
  });

  it("REQ-TRA-005: dos altas simultáneas del mismo tren, o un alta y la vuelta del anterior, no dejan dos: la segunda espera y falla, sin que la aplicación tome ningún candado", async () => {
    const tren = { tren: "S" };
    const vuelve = completa(20, 3, "carga", { vigente_desde: "2027-04-20" });
    const nuevo = (n: number, tipo: string) => [
      surco(n, tipo, { ...tren, reemplaza_a: `sur_${uuid(20)}` }),
      ...completa(n, 1, tipo, { vigente_desde: "2027-04-12" }),
    ];
    const ESPERAN =
      "select 1 from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()";
    /** La primera queda sin confirmar hasta que la segunda la espera. */
    const aLaVez = async (primera: ReturnType<typeof insertar>[], segunda: ReturnType<typeof insertar>[]) => {
      const cliente = await base.poolApp.connect();
      try {
        await cliente.query("begin");
        for (const orden of primera) await cliente.query(orden);
        const otra = enUna(...segunda).then(
          () => "entró",
          (error: { code?: string }) => error.code,
        );
        await expect.poll(async () => (await base.pool.query(ESPERAN)).rowCount).toBe(1);
        await cliente.query("commit");
        return await otra;
      } finally {
        await cliente.query("rollback");
        cliente.release();
      }
    };
    expect(
      await aLaVez(
        [surco(20, "carga", tren), ...completa(20, 1, "carga")],
        [surco(21, "servicio", tren), ...completa(21, 1, "servicio")],
      ),
    ).toBe("23505");
    await enUna(version(20, 2, "carga", { dias: null, cantidad_de_puntos: 0, vigente_desde: "2027-04-12" }));
    expect(await aLaVez(nuevo(22, "servicio"), nuevo(23, "zorra"))).toBe("23505");
    // El 22 quedó: el 20 ya no vuelve, tampoco si lo intenta a la vez.
    await expect(enUna(...vuelve)).rejects.toMatchObject({ code: "23514" });
    await enUna(surco(30, "carga", { tren: "R" }), ...completa(30, 1, "carga"));
    await enUna(version(30, 2, "carga", { dias: null, cantidad_de_puntos: 0, vigente_desde: "2027-04-12" }));
    const enLugarDel30 = [
      surco(31, "servicio", { tren: "R", reemplaza_a: `sur_${uuid(30)}` }),
      ...completa(31, 1, "servicio", { vigente_desde: "2027-04-12" }),
    ];
    const vuelveEl30 = completa(30, 3, "carga", { vigente_desde: "2027-04-20" });
    expect(await aLaVez(vuelveEl30, enLugarDel30)).toBe("23514");
  });

  it("REQ-TRA-005: una versión descartada no se aprueba, una aprobada no se descarta, y al descartar la última se aprueba la anterior", async () => {
    await enUna(surco(40, "pasajeros"), ...completa(40, 1, "pasajeros"));
    await enUna(...completa(40, 2, "pasajeros"));
    await expect(enUna(aprobacion(40, 1))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(descarte(40, 2, { motivo: "otro" }))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(descarte(1, 1))).rejects.toMatchObject({ code: "23503" });
    await expect(enUna(descarte(1, 1, { tipo: "carga" }))).rejects.toMatchObject({ code: "23514" });
    await enUna(descarte(40, 2));
    await expect(enUna(aprobacion(40, 2))).rejects.toMatchObject({ code: "23514" });
    await enUna(aprobacion(40, 1));
    await expect(enUna(descarte(40, 1))).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-TRA-005: el surco que reemplaza a uno de pasajeros lleva su motivo; el que no reemplaza a ninguno, no; y no se cambia ni se borra", async () => {
    await enUna(surco(60, "pasajeros", { tren: "P" }), ...completa(60, 1, "pasajeros"));
    await enUna(descarte(60, 1));
    const deCarga = [surco(61, "carga", { tren: "P", reemplaza_a: `sur_${uuid(60)}` }), ...completa(61, 1, "carga")];
    await expect(enUna(...deCarga)).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(...deCarga, motivo(61, "carga", { motivo: " " }))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(...deCarga, motivo(61, "servicio"))).rejects.toMatchObject({ code: "23503" });
    await enUna(...deCarga, motivo(61, "carga"));
    await expect(enUna(motivo(61, "carga", { id: `mcs_${uuid(99)}` }))).rejects.toMatchObject({ code: "23505" });
    await expect(enUna(motivo(1, "carga"))).rejects.toMatchObject({ code: "23514" });
    for (const orden of [
      `update trafico.${MOTIVOS} set motivo = 'x'`,
      `delete from trafico.${MOTIVOS}`,
      `truncate trafico.${MOTIVOS}`,
    ]) {
      for (const pool of [base.pool, base.poolApp]) {
        await expect(pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      }
    }
  });

  it("REQ-PLA-011: la exportación sin los datos reservados no lleva el motivo, y sí que está", async () => {
    await enUna(surco(70, "carga", { tren: "E" }), ...completa(70, 1, "carga"));
    await enUna(version(70, 2, "carga", { dias: null, cantidad_de_puntos: 0 }));
    await enUna(
      surco(71, "servicio", { tren: "E", reemplaza_a: `sur_${uuid(70)}` }),
      ...completa(71, 1, "servicio"),
      motivo(71, "servicio"),
    );
    const destino = await mkdtemp(path.join(tmpdir(), "crm-trafico-"));
    try {
      const carpeta = path.join(destino, "trafico");
      await exportarEsquemaCompleto(base.db as never, { esquema: "trafico", destino: carpeta, formato: "json" });
      const exportado = await readFile(path.join(carpeta, `${MOTIVOS}.json`), "utf8");
      expect(JSON.parse(exportado)).toContainEqual(expect.objectContaining({ surco_id: `sur_${uuid(71)}` }));
      expect(exportado).not.toContain("Nombrada");
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });

  it("REQ-TRA-005: «sin acto a tiempo» no va antes de que empiece la vigencia, en el día argentino, y en un surco reemplazado no se descarta nada", async () => {
    await enUna(surco(80, "pasajeros", { tren: "V" }), ...completa(80, 1, "pasajeros"));
    await enUna(...completa(80, 2, "pasajeros"));
    const sinActo = (registrado_en: string) => descarte(80, 2, { motivo: "sin-acto-a-tiempo", registrado_en });
    await expect(enUna(sinActo("2027-04-10T02:59:59Z"))).rejects.toMatchObject({ code: "23514" });
    await enUna(sinActo("2027-04-10T03:00:00Z"));
    await enUna(
      surco(81, "carga", { tren: "V", reemplaza_a: `sur_${uuid(80)}` }),
      ...completa(81, 1, "carga"),
      motivo(81, "carga"),
    );
    await expect(enUna(descarte(80, 1))).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-TRA-005: la base rechaza una hora de registro que se aparta más de cinco minutos de la suya", async () => {
    await conLaHoraDeLaBase(base.pool, async () => {
      const en = (minutos: number) => new Date(Date.now() + minutos * 60_000).toISOString();
      const nuevo = (minutos: number) => [
        surco(50, "carga", { creado_en: en(minutos) }),
        ...completa(50, 1, "carga", { registrada_en: en(minutos), vigente_desde: "2100-01-01" }),
      ];
      for (const minutos of [-6, 6]) {
        await expect(enUna(...nuevo(minutos)), String(minutos)).rejects.toMatchObject({
          code: "23514",
          constraint: "a_la_hora_de_la_base",
        });
      }
      await enUna(...nuevo(4));
      const otra = completa(50, 2, "carga", { registrada_en: en(-6), vigente_desde: "2100-01-01" });
      await expect(enUna(...otra)).rejects.toMatchObject({ constraint: "a_la_hora_de_la_base" });
      await expect(enUna(aprobacion(2, 3, { registrada_en: en(-6) }))).rejects.toMatchObject({ code: "23514" });
      await expect(enUna(descarte(2, 2, { registrado_en: en(6) }))).rejects.toMatchObject({
        constraint: "a_la_hora_de_la_base",
      });
    });
  });

  it("cada tabla lleva su alcance con índice, por empresa y por operador (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ tabla: string; indexdef: string }>(
      "select tablename as tabla, indexdef from pg_indexes where schemaname = 'trafico'",
    );
    for (const tabla of [...TABLAS, MOTIVOS]) {
      const suyos = rows.filter((r) => r.tabla === tabla).map((r) => r.indexdef);
      expect(
        suyos.some((d) => d.includes("(empresa_id, linea")),
        tabla,
      ).toBe(true);
      expect(
        suyos.some((d) => d.includes("(operador_empresa_id, linea")),
        tabla,
      ).toBe(true);
    }
  });
});
