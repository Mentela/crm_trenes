// La tarea diaria de avisos con una línea que falla (T1-684), contra PostgreSQL real y con la credencial de la aplicación
// (ADR 0006 y 0011): las demás avisan igual, el reintento agrega solo lo que faltó y ni el error ni el log citan la fila.
// La base rechaza la línea de verdad, con una restricción que agrega el test: su `detail` trae la fila entera.
import { inspect } from "node:util";
import { AuditoriaOcupada } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { fechaCivilAR } from "@crm/plazos";
import { beforeEach, describe, expect, it } from "vitest";
import type { TablasDeStc } from "./db/esquema.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "./entorno.test-utils.ts";
import { crearTareasDeStc } from "./worker.ts";

let entorno: Entorno;

const SISTEMAS = "/stc/sistemas-conectados";
const LINEAS = ["belgrano", "san-martin", "urquiza"];

/** Una línea con una licencia que vence el jueves 16 de marzo de 2028. */
async function crear(linea: string) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url: SISTEMAS,
    headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
    payload: {
      linea,
      tipo: "stc_bcyl",
      nombre: "STC de BCyL",
      instrumento: { tipo: "licencia", referencia: `LIC-${linea}`, vigenteDesde: "2027-01-01", venceEl: "2028-03-16" },
      rigeDesde: "2027-01-01",
    },
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
}

type LineaDelLog = Record<string, unknown> & { msg: string };

/** La tarea entera como la corre el worker, con la hora en que tenía que salir (T1-667); devuelve lo que lanzó y el log. */
async function correr(fecha: string, lineas: string[], db: Kysely<TablasDeStc> = entorno.db) {
  const log: LineaDelLog[] = [];
  const [tarea] = crearTareasDeStc({
    empresa: "concesionaria",
    lineas,
    tomaDePosesion: "2027-03-01",
    reloj: { ahora: () => new Date(`${fecha}T06:17:00-03:00`) },
  });
  const error = await tarea
    ?.manejar({
      trabajoId: "t-1",
      db: db as unknown as Kysely<object>,
      senal: new AbortController().signal,
      log: { error: (objeto, msg) => log.push({ ...objeto, msg }) },
    })
    .then(
      () => null,
      (lanzado: unknown) => lanzado,
    );
  return { error, log };
}

/** Los avisos publicados, en el orden en que salieron: tipo, línea y días que faltan. */
async function publicados() {
  const { rows } = await entorno.base.pool.query<{ tipo: string; linea: string; dias: number }>(
    `select tipo, datos->>'linea' as linea, (datos->>'restanteDias')::int as dias from eventos.outbox
      where tipo in ('stc.licencia-por-vencer', 'stc.licencia-vencida', 'stc.linea-sin-sistema') order by seq`,
  );
  return rows.map(({ tipo, linea, dias }) => [tipo, linea, dias]);
}

async function rechazar(tabla: string, linea: string): Promise<() => Promise<unknown>> {
  await entorno.base.pool.query(`alter table ${tabla} add constraint linea_rechazada check (linea <> '${linea}')`);
  return () => entorno.base.pool.query(`alter table ${tabla} drop constraint linea_rechazada`);
}

beforeEach(async () => {
  entorno = await prepararEntorno();
  return () => entorno.cerrar();
}, 60_000);

describe("la tarea diaria con una línea que falla (T1-684)", () => {
  // Contrato 7.7.2: licencias vigentes; 5.2.1 inc. 7: el sistema de cada línea. En los tres recorridos falla la primera línea.
  it.each([
    {
      recorrido: "licencia-por-vencer",
      tabla: "avisos_de_licencia",
      fecha: "2028-03-01",
      conLicencia: ["belgrano", "san-martin"],
      deLaConcesion: ["urquiza"],
      salen: [
        ["stc.licencia-por-vencer", "san-martin", 15],
        ["stc.linea-sin-sistema", "urquiza", -367],
      ],
      falta: ["stc.licencia-por-vencer", "belgrano", 15],
    },
    {
      recorrido: "licencia-vencida",
      tabla: "avisos_de_linea",
      fecha: "2028-03-17",
      conLicencia: ["belgrano", "san-martin"],
      deLaConcesion: ["urquiza"],
      salen: [
        ["stc.licencia-vencida", "san-martin", -1],
        ["stc.linea-sin-sistema", "urquiza", -383],
      ],
      falta: ["stc.licencia-vencida", "belgrano", -1],
    },
    {
      recorrido: "linea-sin-sistema",
      tabla: "avisos_de_linea",
      fecha: "2028-03-17",
      conLicencia: [],
      deLaConcesion: LINEAS,
      salen: [
        ["stc.linea-sin-sistema", "san-martin", -383],
        ["stc.linea-sin-sistema", "urquiza", -383],
      ],
      falta: ["stc.linea-sin-sistema", "belgrano", -383],
    },
  ])(
    "REQ-STC-002: $recorrido: si la base rechaza una línea, las demás avisan y el reintento agrega solo esa",
    async ({ recorrido, tabla, fecha, conLicencia, deLaConcesion, salen, falta }) => {
      for (const linea of conLicencia) await crear(linea);
      const dejarDeRechazar = await rechazar(`stc.${tabla}`, "belgrano");

      const { error, log } = await correr(fecha, deLaConcesion);
      expect(await publicados()).toEqual(salen);
      // Se lanza al terminar, para que el trabajo se reintente. Dice qué línea fue; el mensaje de la base puede citar la fila.
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(`${recorrido} de belgrano (concesionaria): DatabaseError 23514`);
      expect(log).toEqual([
        {
          msg: "no salieron los avisos de una línea: la corrida siguió con las demás",
          tarea: "stc.avisos-de-licencia",
          trabajoId: "t-1",
          aviso: recorrido,
          empresaId: "concesionaria",
          linea: "belgrano",
          falla: {
            clase: "DatabaseError",
            codigo: "23514",
            restriccion: "linea_rechazada",
            tabla,
            pila: expect.any(Array),
          },
        },
      ]);
      for (const salida of [inspect(error, { depth: null, showHidden: true }), JSON.stringify(log)]) {
        expect(salida).not.toMatch(/violates|Failing row|LIC-|av[ls]_/);
      }

      // Mientras la base la siga rechazando, nada se repite. Después sale la que faltaba, con los días de su fecha.
      expect((await correr(fecha, deLaConcesion)).error).toBeInstanceOf(Error);
      expect(await publicados()).toEqual(salen);
      await dejarDeRechazar();
      expect(await correr(fecha, deLaConcesion)).toEqual({ error: null, log: [] });
      expect(await publicados()).toEqual([...salen, falta]);
      await correr(fecha, deLaConcesion);
      expect(await publicados()).toHaveLength(3);
    },
  );

  it("REQ-STC-002: si la primera función falla entera, la segunda corre igual y el log lo dice", async () => {
    await crear("belgrano");
    let consultas = 0;
    const conUnCorte = entorno.db.withPlugin({
      transformQuery({ node }) {
        if (consultas++ === 0) throw new Error("se cortó leyendo LIC-belgrano");
        return node;
      },
      transformResult: async ({ result }) => result,
    });
    const { error, log } = await correr("2028-03-17", ["urquiza"], conUnCorte);
    expect(await publicados()).toEqual([
      ["stc.licencia-vencida", "belgrano", -1],
      ["stc.linea-sin-sistema", "urquiza", -383],
    ]);
    expect((error as Error).message).toContain("licencia-por-vencer de todas las líneas: Error");
    expect(log.map(({ aviso, linea }) => [aviso, linea])).toEqual([["licencia-por-vencer", undefined]]);
    expect(inspect([error, log], { depth: null, showHidden: true })).not.toContain("LIC-");
  });

  it("REQ-STC-002: con la auditoría ocupada fallan todas, el error sigue siendo ese y el reintento las avisa", async () => {
    await crear("belgrano");
    const otra = await entorno.base.pool.connect();
    try {
      await otra.query("begin");
      await otra.query("select secuencia from auditoria.tomar_cabeza()");
      const { error, log } = await correr("2028-03-17", ["san-martin", "urquiza"]);
      expect(error).toBeInstanceOf(AuditoriaOcupada);
      expect(log.map(({ linea, falla }) => [linea, (falla as { codigo: string }).codigo])).toEqual(
        LINEAS.map((linea) => [linea, "auditoria-ocupada"]),
      );
      expect(await publicados()).toEqual([]);
    } finally {
      await otra.query("rollback");
      otra.release();
    }
    expect((await correr("2028-03-17", ["san-martin", "urquiza"])).error).toBeNull();
    expect((await publicados()).map(([, linea]) => linea)).toEqual(LINEAS);
  }, 30_000);

  it("REQ-STC-002: con una línea rechazada y las demás con la auditoría ocupada, el error dice las dos cosas", async () => {
    await rechazar("stc.avisos_de_linea", "belgrano");
    const otra = await entorno.base.pool.connect();
    try {
      await otra.query("begin");
      await otra.query("select secuencia from auditoria.tomar_cabeza()");
      const { error } = await correr("2028-03-17", ["belgrano", "urquiza"]);
      expect(error).not.toBeInstanceOf(AuditoriaOcupada);
      expect((error as Error).message).toContain("belgrano (concesionaria): DatabaseError 23514");
      expect((error as Error).message).toContain("urquiza (concesionaria): AuditoriaOcupada auditoria-ocupada");
    } finally {
      await otra.query("rollback");
      otra.release();
    }
  }, 30_000);
});

describe("qué día es cada fecha de un aviso que sale en un reintento", () => {
  it("REQ-STC-002: `restanteDias` se cuenta desde el día en que tenía que salir; `avisadoEl` es ese día, salvo en `licencia-por-vencer`, que es el que salió", async () => {
    // La hora de la tarea es la del día en que tenía que salir, muy lejos de la real: como un reintento después de la medianoche.
    await crear("belgrano");
    const antes = fechaCivilAR(new Date());
    await correr("2028-03-01", ["urquiza"]);
    const despues = fechaCivilAR(new Date());
    const respuesta = await entorno.app.inject({
      url: `${SISTEMAS}/avisos`,
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
    });
    const { avisos } = respuesta.json() as { avisos: { tipo: string; avisadoEl: string }[] };
    const dia = Object.fromEntries(avisos.map((a) => [a.tipo, a.avisadoEl]));
    expect(dia["linea-sin-sistema"]).toBe("2028-03-01");
    expect([antes, despues]).toContain(dia["licencia-por-vencer"]);
    expect(await publicados()).toEqual([
      ["stc.licencia-por-vencer", "belgrano", 15],
      ["stc.linea-sin-sistema", "urquiza", -367],
    ]);
  });
});
