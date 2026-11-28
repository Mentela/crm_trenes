// Zonas de vía contra una base efímera real (ADR 0006), migrada con todo el monorepo: cada km de la red operativa
// pertenece a exactamente una zona vigente; cambiar los límites deja la versión anterior con su fecha; un km operativo
// sin zona impide cerrar la carga y sale listado (REQ-RED-021; anexo IV 5.3.1).
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosDeZona } from "../dominio/zonas.ts";
import { cambiarSituacion } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";
import {
  cambiarLimitesDeZona,
  cerrarCargaDeZonas,
  kmSinZonaALaFecha,
  registrarZona,
  versionesDeZona,
  zonasALaFecha,
} from "./zonas.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2026-01-01T15:00:00Z");
const DIVISIONES = "PBCP San Martín anexo 1, p. 21–22 (divisiones)";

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

const zona = (cambios: Partial<DatosDeZona> = {}): DatosDeZona => ({
  linea: "san-martin",
  codigo: "division-31",
  nombre: "División 31",
  fuente: DIVISIONES,
  limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 60 }],
  vigenteDesde: "2026-01-01",
  ...cambios,
});

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const ramal of ["sm", "sb"]) await darDeAltaRamal(trx, { id: ramal, linea: "san-martin", nombre: ramal });
    await darDeAltaRamal(trx, { id: "uc", linea: "urquiza", nombre: "uc" });
  });
  const tramo = (ramal: string, kmDesde: number, kmHasta: number, fila: number) =>
    registrarTramo(
      base.db,
      {
        ramal,
        kmDesde,
        kmHasta,
        origen: { tipo: "anexo-i", linea: "san-martin", pagina: 24, fila },
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
  await tramo("sm", 0, 100, 1);
  // Suipacha – Bragado sin operación: no es red operativa y no necesita zona para cerrar la carga.
  const { tramoId } = await tramo("sb", 127, 210, 2);
  await cambiarSituacion(
    base.db,
    {
      tramoId,
      situacion: "sin-operacion",
      causa: "Anexo I: sin operación",
      acto: "Acta de toma de posesión",
      actoFecha: "2026-01-01",
    },
    ACTOR,
    RELOJ,
  );
});

afterAll(() => base?.cerrar());

describe("registrarZona", () => {
  it("REQ-RED-021: registra la división como zona con sus límites, la audita y publica el evento", async () => {
    const registrada = await registrarZona(base.db, zona(), ACTOR, RELOJ);
    expect(registrada).toEqual({
      zonaId: expect.stringMatching(/^\d+$/),
      linea: "san-martin",
      codigo: "division-31",
      nombre: "División 31",
      fuente: DIVISIONES,
      limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 60 }],
      vigenteDesde: "2026-01-01",
      vigenteHasta: null,
      cambio: {
        vigenteDesde: "2026-01-01",
        acto: null,
        actoFecha: null,
        fundamento: DIVISIONES,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    });
    expect(await zonasALaFecha(base.db, { fecha: "2026-03-01", linea: "san-martin" })).toEqual([registrada]);
    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.zona-registrada'
                and datos->>'zonaId' = ${registrada.zonaId}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.zona/${registrada.zonaId}`}) as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-021: un km no pertenece a dos zonas: rechaza límites superpuestos, la zona repetida y un ramal ajeno", async () => {
    const superpuesta = await errorDe(
      registrarZona(
        base.db,
        zona({ codigo: "division-32", limites: [{ ramal: "sm", kmDesde: 80, kmHasta: 50 }] }),
        ACTOR,
        RELOJ,
      ),
    );
    expect(superpuesta.codigo).toBe("zona-superpuesta");
    expect(superpuesta.estado).toBe(409);
    expect((await errorDe(registrarZona(base.db, zona(), ACTOR, RELOJ))).codigo).toBe("zona-repetida");
    const ajeno = await errorDe(
      registrarZona(
        base.db,
        zona({ codigo: "division-33", limites: [{ ramal: "uc", kmDesde: 0, kmHasta: 5 }] }),
        ACTOR,
        RELOJ,
      ),
    );
    expect(ajeno.codigo).toBe("zona-invalida");
    expect(
      (
        await errorDe(
          registrarZona(
            base.db,
            zona({ codigo: "x", limites: [{ ramal: "no", kmDesde: 0, kmHasta: 1 }] }),
            ACTOR,
            RELOJ,
          ),
        )
      ).codigo,
    ).toBe("no-encontrado");
    const { rows } = await sql<{ zonas: number }>`
      select count(*)::int as zonas from red_ferroviaria.zonas`.execute(base.db);
    expect(rows[0]?.zonas).toBe(1);
  });

  it("REQ-RED-021: dos altas en paralelo que comparten km dejan una sola zona", async () => {
    const resultados = await Promise.allSettled(
      ["division-40", "division-41"].map((codigo) =>
        registrarZona(base.db, zona({ codigo, limites: [{ ramal: "sb", kmDesde: 127, kmHasta: 150 }] }), ACTOR, RELOJ),
      ),
    );
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((rechazo.reason as ErrorDeDominio).codigo).toBe("zona-superpuesta");
  });
});

describe("cerrarCargaDeZonas", () => {
  it("REQ-RED-021: un km operativo sin zona impide cerrar la carga y sale listado", async () => {
    expect(await kmSinZonaALaFecha(base.db, { fecha: "2026-03-01", linea: "san-martin" })).toEqual([
      {
        linea: "san-martin",
        km: 40,
        huecos: [{ tramoId: expect.any(String), ramal: "sm", kmDesde: 60, kmHasta: 100, longitud: 40 }],
      },
    ]);
    const error = await errorDe(cerrarCargaDeZonas(base.db, { linea: "san-martin", fecha: "2026-03-01" }, ACTOR));
    expect(error.codigo).toBe("zonas-incompletas");
    expect(error.errores).toEqual([{ campo: "sm", mensaje: "km 60,000 a 100,000 sin zona" }]);
    const { rows } = await sql<{ cierres: number }>`
      select count(*)::int as cierres from red_ferroviaria.cierres_de_zonas`.execute(base.db);
    expect(rows[0]?.cierres).toBe(0);
  });

  it("REQ-RED-021: con cada km operativo en una zona la carga se cierra; los km sin operación no la frenan", async () => {
    await registrarZona(
      base.db,
      zona({ codigo: "division-32", nombre: "División 32", limites: [{ ramal: "sm", kmDesde: 60, kmHasta: 100 }] }),
      ACTOR,
      RELOJ,
    );
    expect(await kmSinZonaALaFecha(base.db, { fecha: "2026-03-01", linea: "san-martin" })).toEqual([
      { linea: "san-martin", km: 0, huecos: [] },
    ]);
    const cierre = await cerrarCargaDeZonas(base.db, { linea: "san-martin", fecha: "2026-03-01" }, ACTOR);
    expect(cierre).toEqual({
      cierreId: expect.stringMatching(/^\d+$/),
      linea: "san-martin",
      fecha: "2026-03-01",
      zonas: 3,
      kmOperativos: 100,
      actor: "usuario:vyo-1",
    });
    const { rows } = await sql<{ eventos: number }>`
      select count(*)::int as eventos from eventos.outbox
       where tipo = 'red-ferroviaria.carga-de-zonas-cerrada' and datos->>'cierreId' = ${cierre.cierreId}`.execute(
      base.db,
    );
    expect(rows[0]?.eventos).toBe(1);
    expect((await errorDe(cerrarCargaDeZonas(base.db, { linea: "san-martin", fecha: "1/3" }, ACTOR))).codigo).toBe(
      "ubicacion-invalida",
    );
    expect((await errorDe(cerrarCargaDeZonas(base.db, { linea: "mitre", fecha: "2026-03-01" }, ACTOR))).codigo).toBe(
      "no-encontrado",
    );
  });
});

describe("cambiarLimitesDeZona", () => {
  it("REQ-RED-021: cambiar los límites deja la versión anterior con su fecha y la red a cada fecha la que regía", async () => {
    const [division31] = await zonasALaFecha(base.db, { fecha: "2026-03-01", linea: "san-martin" });
    if (division31?.codigo !== "division-31") throw new Error("se esperaba la división 31");
    const [division32] = (await zonasALaFecha(base.db, { fecha: "2026-03-01", linea: "san-martin" })).filter(
      (z) => z.codigo === "division-32",
    );
    // La división 32 cede del km 60 al 70 a la 31, con la resolución que lo ordena.
    const acto = { acto: "Resolución AC 7/2026", actoFecha: "2026-05-01", vigenteDesde: "2026-05-01" };
    await cambiarLimitesDeZona(
      base.db,
      { zonaId: division32?.zonaId as string, limites: [{ ramal: "sm", kmDesde: 70, kmHasta: 100 }], ...acto },
      ACTOR,
      relojFijo("2026-05-01T15:00:00Z"),
    );
    const nueva = await cambiarLimitesDeZona(
      base.db,
      { zonaId: division31.zonaId, limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 70 }], ...acto },
      ACTOR,
      relojFijo("2026-05-01T15:00:00Z"),
    );
    expect(nueva).toMatchObject({
      limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 70 }],
      vigenteDesde: "2026-05-01",
      vigenteHasta: null,
      cambio: { acto: "Resolución AC 7/2026", actoFecha: "2026-05-01" },
    });
    const historia = await versionesDeZona(base.db, { zonaId: division31.zonaId });
    expect(historia.map((v) => [v.vigenteDesde, v.vigenteHasta, v.limites])).toEqual([
      ["2026-01-01", "2026-05-01", [{ ramal: "sm", kmDesde: 0, kmHasta: 60 }]],
      ["2026-05-01", null, [{ ramal: "sm", kmDesde: 0, kmHasta: 70 }]],
    ]);
    const antes = await zonasALaFecha(base.db, { fecha: "2026-04-30", linea: "san-martin" });
    expect(antes.find((z) => z.codigo === "division-31")?.limites).toEqual([{ ramal: "sm", kmDesde: 0, kmHasta: 60 }]);
    const { rows } = await sql<{ anterior: { vigenteHasta: string } }>`
      select datos->'anterior' as anterior from eventos.outbox
       where tipo = 'red-ferroviaria.limites-de-zona-cambiados' and datos->>'zonaId' = ${division31.zonaId}`.execute(
      base.db,
    );
    expect(rows.map((r) => r.anterior.vigenteHasta)).toEqual(["2026-05-01"]);
  });

  it("REQ-RED-021: rechaza el cambio que invade otra zona, el que rige antes que la versión vigente y el sin acto ni fundamento", async () => {
    const [division31] = (await zonasALaFecha(base.db, { fecha: "2026-06-01", linea: "san-martin" })).filter(
      (z) => z.codigo === "division-31",
    );
    const zonaId = division31?.zonaId as string;
    const reloj = relojFijo("2026-06-01T15:00:00Z");
    const invade = await errorDe(
      cambiarLimitesDeZona(
        base.db,
        {
          zonaId,
          limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 80 }],
          fundamento: "Relevamiento",
          vigenteDesde: "2026-06-01",
        },
        ACTOR,
        reloj,
      ),
    );
    expect(invade.codigo).toBe("zona-superpuesta");
    const antes = await errorDe(
      cambiarLimitesDeZona(
        base.db,
        {
          zonaId,
          limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 65 }],
          fundamento: "Relevamiento",
          vigenteDesde: "2026-04-01",
        },
        ACTOR,
        reloj,
      ),
    );
    expect(antes.codigo).toBe("cambio-invalido");
    const sinRespaldo = await errorDe(
      cambiarLimitesDeZona(
        base.db,
        { zonaId, limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 65 }], vigenteDesde: "2026-06-01" },
        ACTOR,
        reloj,
      ),
    );
    expect(sinRespaldo.codigo).toBe("cambio-invalido");
    expect(
      (
        await errorDe(
          cambiarLimitesDeZona(
            base.db,
            {
              zonaId: "999999",
              limites: [{ ramal: "sm", kmDesde: 0, kmHasta: 1 }],
              fundamento: "x",
              vigenteDesde: "2026-06-01",
            },
            ACTOR,
            reloj,
          ),
        )
      ).codigo,
    ).toBe("no-encontrado");
    expect(await versionesDeZona(base.db, { zonaId })).toHaveLength(2);
  });
});
