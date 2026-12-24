// `ConsultasDeRed.pasosANivelCercanos` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: el puerto crece con los PaN a menos de una distancia dada (REQ-RED-013), que SUC usa para la recurrencia.
// El consumidor solo conoce la interfaz de `contratos.ts` y lee dentro de su propia transacción.
import path from "node:path";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { darDeBajaPasoANivel } from "./aplicacion/bajaDePasoANivel.ts";
import { cambiarAtributosDePasoANivel, importarPasosANivel, pasosANivelALaFecha } from "./aplicacion/pasosANivel.ts";
import { crearConsultasDeRed } from "./consultas.ts";
import {
  type Conexion,
  type ConsultaDeCercania,
  type ConsultasDeRed,
  MAXIMO_DE_UBICACIONES_POR_CONSULTA,
} from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const ACTOR = { actor: "usuario:vyo-1" };

let base: BaseDePrueba;
let circunvalacionId: string;
let rutaId: string;
const consultas: ConsultasDeRed = crearConsultasDeRed();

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
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaRamal(trx, { id: "sb", linea: "san-martin", nombre: "SB" });
    await darDeAltaRamal(trx, { id: "sm45", linea: "san-martin", nombre: "SM45" });
  });
  await importarPasosANivel(
    base.db,
    {
      linea: "san-martin",
      archivo: "prueba.csv",
      contenido: [
        "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
        "36;1;SB;128,500;Público;;Vehicular;Público;Señalización pasiva;;;",
        "36;2;SB;133,000;Circunvalación;;Vehicular;Público;Fonoluminosa;Sí;;",
        "36;3;SB;140,250;Ruta Provincial 46;;Vehicular;Público;Barrera manual;No;;",
        "36;4;SM45;130,000;Otro ramal;;;;;;;",
      ].join("\n"),
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
    relojFijo("2026-01-01T15:00:00Z"),
  );
  const [circunvalacion] = await pasosANivelALaFecha(base.db, {
    fecha: "2026-01-01",
    ramal: "sb",
    kmDesde: 133,
    kmHasta: 133,
  });
  circunvalacionId = circunvalacion?.pasoANivelId ?? "";
  const [ruta] = await pasosANivelALaFecha(base.db, {
    fecha: "2026-01-01",
    ramal: "sb",
    kmDesde: 140.25,
    kmHasta: 140.25,
  });
  rutaId = ruta?.pasoANivelId ?? "";
  // La Ruta Provincial 46 se da de baja desde el 1 de febrero (REQ-RED-014): desde esa fecha ya no rige.
  await darDeBajaPasoANivel(
    base.db,
    { pasoANivelId: rutaId, fundamento: "Cierre del cruce", vigenteDesde: "2026-02-01" },
    ACTOR,
    relojFijo("2026-02-01T15:00:00Z"),
  );
  await cambiarAtributosDePasoANivel(
    base.db,
    {
      pasoANivelId: circunvalacionId,
      proteccion: "barrera-automatica",
      fundamento: "Obra LSM 1",
      vigenteDesde: "2026-05-01",
    },
    ACTOR,
    relojFijo("2026-05-01T15:00:00Z"),
  );
});

afterAll(() => base?.cerrar());

describe("ConsultasDeRed.pasosANivelCercanos", () => {
  it("REQ-RED-013: el puerto devuelve los PaN del ramal a menos de la distancia dada, del más cercano al más lejano, con la protección de la fecha", async () => {
    const cercanos = await base.db.transaction().execute(
      (trx) =>
        // Un consumidor con sus propias tablas: el puerto lee dentro de su transacción.
        consultas.pasosANivelCercanos?.(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, {
          ramal: "sb",
          km: 132,
          fecha: "2026-03-01",
          distanciaKm: 3.5,
        }) ?? Promise.reject(new Error("falta pasosANivelCercanos")),
    );
    expect(cercanos).toEqual([
      {
        pasoANivelId: expect.stringMatching(/^\d+$/),
        linea: "san-martin",
        ramal: "sb",
        km: 133,
        distanciaKm: 1,
        denominacion: "Circunvalación",
        tipo: "vehicular",
        caracter: "publico",
        proteccion: "fonoluminosa",
        zonaUrbana: true,
      },
      expect.objectContaining({ km: 128.5, distanciaKm: 3.5, proteccion: "senalizacion-pasiva" }),
    ]);
    expect(Object.isFrozen(cercanos)).toBe(true);
    expect(Object.isFrozen(cercanos[0])).toBe(true);
  });

  it("REQ-RED-013: mira los atributos a la fecha: después del cambio, la protección nueva", async () => {
    const cercanos = await consultas.pasosANivelCercanos?.(base.db, {
      ramal: "sb",
      km: 132,
      fecha: "2026-05-01",
      distanciaKm: 1,
    });
    expect(cercanos?.map((p) => p.proteccion)).toEqual(["barrera-automatica"]);
    expect(
      await consultas.pasosANivelCercanos?.(base.db, { ramal: "sb", km: 132, fecha: "2025-12-31", distanciaKm: 50 }),
    ).toEqual([]);
  });

  it("rechaza una fecha, un km o una distancia inválidos", async () => {
    const pedir = (cambios: Record<string, unknown>) =>
      consultas.pasosANivelCercanos?.(base.db, {
        ramal: "sb",
        km: 132,
        fecha: "2026-03-01",
        distanciaKm: 1,
        ...cambios,
      }) as Promise<unknown>;
    expect((await errorDe(pedir({ fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(pedir({ km: Number.NaN }))).codigo).toBe("km-invalido");
    expect((await errorDe(pedir({ distanciaKm: 5000 }))).codigo).toBe("ubicacion-invalida");
  });
});

describe("ConsultasDeRed.pasosANivelCercanosDeVarias", () => {
  const pedir = (ubicaciones: readonly ConsultaDeCercania[], conexion: Conexion = base.db) =>
    consultas.pasosANivelCercanosDeVarias?.(conexion, ubicaciones) ??
    Promise.reject(new Error("falta pasosANivelCercanosDeVarias"));

  const enSb = { ramal: "sb", km: 132, fecha: "2026-03-01", distanciaKm: 3.5 };

  /** Las consultas a la base que hace `f` con la conexión que recibe. */
  async function contando(f: (conexion: Conexion) => Promise<unknown>) {
    let hechas = 0;
    await f(
      base.db.withPlugin({
        transformQuery: ({ node }) => node,
        // Una vez por consulta ejecutada (`transformQuery` también corre por cada subconsulta).
        transformResult: async ({ result }) => {
          hechas++;
          return result;
        },
      }),
    );
    return hechas;
  }

  it("REQ-RED-013: da los pasos de cada ubicación, en el orden pedido, lo mismo que pasosANivelCercanos de a una", async () => {
    const casos: [ConsultaDeCercania, [km: number, distanciaKm: number, proteccion: unknown][]][] = [
      // La distancia justa cuenta (128,500 a 3,500 km); un metro menos, no.
      [
        enSb,
        [
          [133, 1, "fonoluminosa"],
          [128.5, 3.5, "senalizacion-pasiva"],
        ],
      ],
      [{ ...enSb, distanciaKm: 3.499 }, [[133, 1, "fonoluminosa"]]],
      // La distancia se redondea a la milésima, igual que de a una.
      [{ ...enSb, distanciaKm: 0.9996 }, [[133, 1, "fonoluminosa"]]],
      // Otro ramal con el mismo km y la misma fecha: solo los suyos.
      [{ ...enSb, ramal: "sm45" }, [[130, 2, expect.objectContaining({ sinDato: true })]]],
      // El mismo lugar en otra fecha: la protección de ese día, y antes de la carga, nada.
      [{ ...enSb, fecha: "2026-05-01", distanciaKm: 1 }, [[133, 1, "barrera-automatica"]]],
      [{ ...enSb, fecha: "2025-12-31" }, []],
      // La Ruta Provincial 46 rige hasta el día anterior a su baja.
      [{ ...enSb, km: 140.25, fecha: "2026-01-31", distanciaKm: 0 }, [[140.25, 0, "barrera-manual"]]],
      [{ ...enSb, km: 140.25, fecha: "2026-02-01", distanciaKm: 0 }, []],
      [{ ...enSb, ramal: "no-existe" }, []],
      // Repetida: cada pedido tiene su respuesta.
      [
        enSb,
        [
          [133, 1, "fonoluminosa"],
          [128.5, 3.5, "senalizacion-pasiva"],
        ],
      ],
    ];
    const ubicaciones = casos.map(([u]) => u);
    const enLote = await base.db.transaction().execute((trx) => pedir(ubicaciones, trx));
    expect(enLote.map((pasos) => pasos.map((p) => [p.km, p.distanciaKm, p.proteccion]))).toEqual(
      casos.map(([, esperado]) => esperado),
    );
    const deAUna = [];
    for (const u of ubicaciones) deAUna.push(await consultas.pasosANivelCercanos?.(base.db, u));
    expect(enLote).toEqual(deAUna);
    expect(Object.isFrozen(enLote)).toBe(true);
    expect(Object.isFrozen(enLote[0])).toBe(true);
    expect(Object.isFrozen(enLote[0]?.[0])).toBe(true);
  });

  it("REQ-RED-013: hace una sola consulta a la base, con una ubicación o con el máximo; con la lista vacía, ninguna", async () => {
    const varias = Array.from({ length: MAXIMO_DE_UBICACIONES_POR_CONSULTA }, (_, i) => ({ ...enSb, km: 100 + i }));
    expect(await contando((c) => pedir([enSb], c))).toBe(1);
    expect(await contando(async (c) => expect(await pedir(varias, c)).toHaveLength(varias.length))).toBe(1);
    expect(await contando(async (c) => expect(await pedir([], c)).toEqual([]))).toBe(0);
  });

  it("REQ-RED-013: rechaza el lote sin consultar si una ubicación es inválida, con el código de a una y su lugar en la lista", async () => {
    const invalidas: [Record<string, unknown>, string, number, string][] = [
      [{ fecha: "ayer" }, "ubicacion-invalida", 400, "fecha"],
      [{ km: Number.NaN }, "km-invalido", 422, "km"],
      [{ distanciaKm: 5000 }, "ubicacion-invalida", 400, "distanciaKm"],
      [{ distanciaKm: -1 }, "ubicacion-invalida", 400, "distanciaKm"],
    ];
    for (const [cambios, codigo, estado, campo] of invalidas) {
      const mala = { ...enSb, ...cambios } as ConsultaDeCercania;
      const deAUna = await errorDe(consultas.pasosANivelCercanos?.(base.db, mala) as Promise<unknown>);
      expect(deAUna).toMatchObject({ codigo, estado, errores: [{ campo }] });
      const consultadas = await contando(async (c) => {
        const error = await errorDe(pedir([enSb, mala], c));
        expect(error).toMatchObject({ codigo, estado, titulo: deAUna.titulo });
        expect(error.errores).toEqual([
          { campo: `ubicaciones/1/${campo}`, mensaje: deAUna.errores?.[0]?.mensaje as string },
        ]);
      });
      expect(consultadas).toBe(0);
    }
    expect((await errorDe(pedir([undefined as never]))).codigo).toBe("km-invalido");
  });

  it("REQ-RED-013: rechaza más ubicaciones que el máximo y lo que no es una lista", async () => {
    const deMas = Array.from({ length: MAXIMO_DE_UBICACIONES_POR_CONSULTA + 1 }, () => enSb);
    for (const entrada of [deMas, undefined as never, enSb as never]) {
      const consultadas = await contando(async (c) => {
        expect(await errorDe(pedir(entrada, c))).toMatchObject({
          codigo: "ubicacion-invalida",
          estado: 400,
          errores: [{ campo: "ubicaciones" }],
        });
      });
      expect(consultadas).toBe(0);
    }
  });
});

describe("ConsultasDeRed.pasoANivel", () => {
  const pedir = (conexion: Parameters<NonNullable<ConsultasDeRed["pasoANivel"]>>[0], id: string, fecha: string) =>
    consultas.pasoANivel?.(conexion, { id, fecha }) ?? Promise.reject(new Error("falta pasoANivel"));

  it("REQ-RED-013: un PaN vigente a la fecha devuelve su id, línea, ramal y km, leído en la transacción del consumidor", async () => {
    const paso = await base.db
      .transaction()
      .execute((trx) =>
        pedir(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, circunvalacionId, "2026-03-01"),
      );
    expect(paso).toEqual({ id: circunvalacionId, linea: "san-martin", ramal: "sb", km: 133, vigente: true });
    expect(Object.isFrozen(paso)).toBe(true);
    // Solo lo que pide el contrato: ninguna columna de la base ni atributos de la versión.
    expect(Object.keys(paso ?? {}).sort()).toEqual(["id", "km", "linea", "ramal", "vigente"]);
  });

  it("REQ-RED-014: un PaN dado de baja antes de la fecha existe pero no está vigente; antes de la baja sí", async () => {
    expect(await pedir(base.db, rutaId, "2026-03-01")).toEqual({
      id: rutaId,
      linea: "san-martin",
      ramal: "sb",
      km: 140.25,
      vigente: false,
    });
    // El día de la baja ya no rige; el día anterior, sí.
    expect((await pedir(base.db, rutaId, "2026-02-01"))?.vigente).toBe(false);
    expect((await pedir(base.db, rutaId, "2026-01-31"))?.vigente).toBe(true);
    // Antes de que el listado lo cargara tampoco rige.
    expect((await pedir(base.db, circunvalacionId, "2025-12-31"))?.vigente).toBe(false);
  });

  it("REQ-RED-013: un id inexistente o que no es un id devuelve null", async () => {
    expect(await pedir(base.db, "999999", "2026-03-01")).toBeNull();
    expect(await pedir(base.db, "no-es-un-id", "2026-03-01")).toBeNull();
    expect(await pedir(base.db, "99999999999999999999", "2026-03-01")).toBeNull();
  });

  it("rechaza una fecha inválida", async () => {
    expect((await errorDe(pedir(base.db, circunvalacionId, "ayer"))).codigo).toBe("ubicacion-invalida");
  });
});
