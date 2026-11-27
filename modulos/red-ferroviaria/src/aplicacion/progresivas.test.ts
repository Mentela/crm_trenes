// Cambio de progresivas de un tramo y la red a una fecha contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: el caso de uso pone la baja a la versión vigente, crea la nueva con su cambio, audita y publica en la misma
// transacción; las consultas devuelven lo que regía cada día. Corre con el rol administrador de la base de prueba
// (ver tramos.test.ts).
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { VersionDeTramo } from "../contratos.ts";
import type { DatosDeCambioDeProgresivas } from "../dominio/progresivas.ts";
import type { DatosDeTramo } from "../dominio/tramos.ts";
import { cambiarProgresivas } from "./progresivas.ts";
import { traducirUbicacion, tramosALaFecha, versionesDelTramo } from "./redALaFecha.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
/** Hoy es el 10 de marzo de 2027 en Argentina. */
const RELOJ = relojFijo("2027-03-10T15:00:00Z");
const ACTO = { acto: "Nota AC 12/2027", actoFecha: "2027-03-01" };

let base: BaseDePrueba;

const alta = (ramal: string, kmDesde: number, kmHasta: number, cambios: Partial<DatosDeTramo> = {}) =>
  registrarTramo(
    base.db,
    {
      ramal,
      kmDesde,
      kmHasta,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 7 },
      vigenteDesde: "2026-01-01",
      ...cambios,
    },
    ACTOR,
  );

const cambiar = (tramoId: string, datos: Partial<DatosDeCambioDeProgresivas>) =>
  cambiarProgresivas(base.db, { tramoId, kmDesde: 0, kmHasta: 1, ...ACTO, ...datos }, ACTOR, RELOJ);

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

async function contar(tramoId: string) {
  const { rows } = await sql<{ versiones: number; cambios: number; eventos: number; auditorias: number }>`
    select (select count(*)::int from red_ferroviaria.tramos where tramo_id = ${tramoId}::bigint) as versiones,
           (select count(*)::int from red_ferroviaria.cambios where recurso = ${`tramo/${tramoId}`}) as cambios,
           (select count(*)::int from eventos.outbox
             where tipo = 'red-ferroviaria.progresivas-cambiadas' and datos->>'tramoId' = ${tramoId}) as eventos,
           (select count(*)::int from auditoria.registro
             where recurso = ${`red-ferroviaria.tramo/${tramoId}`} and accion = 'cambiar-progresivas') as auditorias`.execute(
    base.db,
  );
  return rows[0];
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    for (const id of ["c", "c3", "c6", "c12", "f1", "a", "b"]) {
      await darDeAltaRamal(trx, { id, linea: "belgrano", nombre: `Ramal ${id}` });
    }
  });
});

afterAll(() => base?.cerrar());

describe("cambiarProgresivas", () => {
  it("REQ-RED-003: un cambio de progresivas sin el acto que lo ordena o sin su fecha se rechaza y no deja nada escrito", async () => {
    const tramo = await alta("c", 0, 100);
    const sinActo = await errorDe(
      cambiarProgresivas(
        base.db,
        { tramoId: tramo.tramoId, kmDesde: 1000, kmHasta: 1100, vigenteDesde: "2027-04-01" } as never,
        ACTOR,
        RELOJ,
      ),
    );
    expect(sinActo).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(sinActo.errores?.map((e) => e.campo)).toEqual(["acto", "actoFecha"]);
    const sinFecha = await errorDe(
      cambiar(tramo.tramoId, { kmDesde: 1000, kmHasta: 1100, actoFecha: undefined, vigenteDesde: "2027-04-01" }),
    );
    expect(sinFecha.errores?.map((e) => e.campo)).toEqual(["actoFecha"]);
    expect(await contar(tramo.tramoId)).toEqual({ versiones: 1, cambios: 0, eventos: 0, auditorias: 0 });
  });

  it("REQ-RED-003: conserva la versión anterior con su baja, crea la nueva con su acto, la audita y publica el evento", async () => {
    const tramo = await alta("c3", 310.5, 280.25);
    const nueva = await cambiar(tramo.tramoId, {
      kmDesde: "1.310,500",
      kmHasta: "1.280,250",
      vigenteDesde: "2027-04-01",
    });

    const cambio = {
      vigenteDesde: "2027-04-01",
      acto: "Nota AC 12/2027",
      actoFecha: "2027-03-01",
      fundamento: null,
      autor: "usuario:vyo-1",
      retroactivo: false,
    };
    expect(nueva).toEqual({
      ...tramo,
      versionId: expect.stringMatching(/^\d+$/),
      kmDesde: 1310.5,
      kmHasta: 1280.25,
      vigenteDesde: "2027-04-01",
      vigenteHasta: null,
      cambio,
    });
    expect(nueva.versionId).not.toBe(tramo.tramoId);
    const anterior: VersionDeTramo = { ...tramo, versionId: tramo.tramoId, vigenteHasta: "2027-04-01", cambio: null };
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([anterior, nueva]);

    const { rows } = await sql`
      select km_desde, km_hasta, vigente_desde::text as vigente_desde, vigente_hasta::text as vigente_hasta
        from red_ferroviaria.tramos where tramo_id = ${tramo.tramoId}::bigint order by vigente_desde`.execute(base.db);
    expect(rows).toEqual([
      { km_desde: "310.500", km_hasta: "280.250", vigente_desde: "2026-01-01", vigente_hasta: "2027-04-01" },
      { km_desde: "1310.500", km_hasta: "1280.250", vigente_desde: "2027-04-01", vigente_hasta: null },
    ]);
    const cambios = await sql`
      select tipo, vigente_desde::text as vigente_desde, acto, acto_fecha::text as acto_fecha, fundamento, autor, retroactivo
        from red_ferroviaria.cambios where recurso = ${`tramo/${tramo.tramoId}`}`.execute(base.db);
    expect(cambios.rows).toEqual([
      {
        tipo: "progresivas",
        vigente_desde: "2027-04-01",
        acto: "Nota AC 12/2027",
        acto_fecha: "2027-03-01",
        fundamento: null,
        autor: "usuario:vyo-1",
        retroactivo: false,
      },
    ]);
    const auditoria = await sql<{ actor: string; antes: unknown; despues: unknown }>`
      select actor, antes, despues from auditoria.registro
       where recurso = ${`red-ferroviaria.tramo/${tramo.tramoId}`} and accion = 'cambiar-progresivas'`.execute(base.db);
    expect(auditoria.rows).toEqual([
      { actor: "usuario:vyo-1", antes: { ...anterior, vigenteHasta: null }, despues: nueva },
    ]);
    const eventos = await sql<{ version: number; datos: unknown }>`
      select version, datos from eventos.outbox
       where tipo = 'red-ferroviaria.progresivas-cambiadas' and datos->>'tramoId' = ${tramo.tramoId}`.execute(base.db);
    expect(eventos.rows).toEqual([
      {
        version: 1,
        datos: {
          tramoId: tramo.tramoId,
          linea: "belgrano",
          ramal: "c3",
          anterior: {
            versionId: tramo.tramoId,
            kmDesde: 310.5,
            kmHasta: 280.25,
            vigenteDesde: "2026-01-01",
            vigenteHasta: "2027-04-01",
          },
          nueva: {
            versionId: nueva.versionId,
            kmDesde: 1310.5,
            kmHasta: 1280.25,
            vigenteDesde: "2027-04-01",
            vigenteHasta: null,
          },
          cambio,
        },
      },
    ]);
  });

  it("REQ-RED-003: una ubicación guardada antes del cambio se sigue leyendo con su versión y se traduce a la nueva", async () => {
    const tramo = await alta("c6", 0, 100);
    const nueva = await cambiar(tramo.tramoId, { kmDesde: 1000, kmHasta: 1100, vigenteDesde: "2027-04-01" });

    // Un suceso guardado el 1 de junio de 2026 en el km 37,125.
    const guardada = { ramal: "c6", km: 37.125, fecha: "2026-06-01" };
    expect(await traducirUbicacion(base.db, { ...guardada, aFecha: "2026-06-01" })).toMatchObject({
      dentro: true,
      km: 37.125,
      tramo: { versionId: tramo.tramoId, kmDesde: 0, kmHasta: 100 },
    });
    expect(await traducirUbicacion(base.db, { ...guardada, aFecha: "2027-05-01" })).toEqual({
      dentro: true,
      km: 1037.125,
      tramo: nueva,
    });
    // Con las progresivas nuevas, el km 37,125 ya no es de ese tramo.
    expect(await traducirUbicacion(base.db, { ...guardada, fecha: "2027-05-01", aFecha: "2027-05-01" })).toEqual({
      dentro: false,
      situacion: "fuera de la concesión",
    });
    // Y una ubicación de después se puede llevar a la versión vieja para leerla con los documentos de entonces.
    expect(
      await traducirUbicacion(base.db, { ramal: "c6", km: 1100, fecha: "2027-05-01", aFecha: "2026-06-01" }),
    ).toMatchObject({ dentro: true, km: 100 });
  });

  it("REQ-RED-033: un cambio retroactivo exige fundamento y queda marcado como tal, en la base y en la auditoría", async () => {
    const tramo = await alta("c12", 0, 50);
    const sinFundamento = await errorDe(
      cambiar(tramo.tramoId, { kmDesde: 0, kmHasta: 50.5, vigenteDesde: "2027-01-01" }),
    );
    expect(sinFundamento).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(sinFundamento.errores?.map((e) => e.campo)).toEqual(["fundamento"]);
    expect(await contar(tramo.tramoId)).toEqual({ versiones: 1, cambios: 0, eventos: 0, auditorias: 0 });

    const nueva = await cambiar(tramo.tramoId, {
      kmDesde: 0,
      kmHasta: 50.5,
      vigenteDesde: "2027-01-01",
      fundamento: "La AC remidió el tramo; rige desde enero",
    });
    expect(nueva.cambio).toMatchObject({ retroactivo: true, fundamento: "La AC remidió el tramo; rige desde enero" });
    const { rows } = await sql`
      select retroactivo, fundamento from red_ferroviaria.cambios where recurso = ${`tramo/${tramo.tramoId}`}`.execute(
      base.db,
    );
    expect(rows).toEqual([{ retroactivo: true, fundamento: "La AC remidió el tramo; rige desde enero" }]);
    const auditoria = await sql<{ despues: VersionDeTramo }>`
      select despues from auditoria.registro
       where recurso = ${`red-ferroviaria.tramo/${tramo.tramoId}`} and accion = 'cambiar-progresivas'`.execute(base.db);
    expect(auditoria.rows[0]?.despues.cambio).toMatchObject({ retroactivo: true, autor: "usuario:vyo-1" });
    expect(await contar(tramo.tramoId)).toEqual({ versiones: 2, cambios: 1, eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-033: la consulta de un tramo a una fecha pasada devuelve exactamente lo que regía ese día, con dos cambios sucesivos", async () => {
    const v1 = await alta("f1", 200, 150);
    const v2 = await cambiar(v1.tramoId, { kmDesde: 210, kmHasta: 160, vigenteDesde: "2027-04-01" });
    const v3 = await cambiar(v1.tramoId, {
      kmDesde: 210,
      kmHasta: 159.5,
      acto: "Nota AC 30/2027",
      actoFecha: "2027-03-05",
      vigenteDesde: "2027-06-01",
    });
    const primera: VersionDeTramo = { ...v1, versionId: v1.tramoId, vigenteHasta: "2027-04-01", cambio: null };
    const segunda: VersionDeTramo = { ...v2, vigenteHasta: "2027-06-01" };

    const aLaFecha = (fecha: string) => tramosALaFecha(base.db, { ramal: "f1", fecha });
    expect(await aLaFecha("2025-12-31")).toEqual([]);
    expect(await aLaFecha("2026-01-01")).toEqual([primera]);
    expect(await aLaFecha("2027-03-31")).toEqual([primera]);
    expect(await aLaFecha("2027-04-01")).toEqual([segunda]);
    expect(await aLaFecha("2027-05-31")).toEqual([segunda]);
    expect(await aLaFecha("2027-06-01")).toEqual([v3]);
    expect(await aLaFecha("2040-01-01")).toEqual([v3]);
    expect(await versionesDelTramo(base.db, { tramoId: v1.tramoId })).toEqual([primera, segunda, v3]);
    // Sin ramal, la red entera a esa fecha.
    expect((await tramosALaFecha(base.db, { fecha: "2027-04-15" })).map((t) => t.ramal)).toContain("f1");
  });

  it("REQ-RED-003: un cambio que hace superponer el tramo con otro del ramal se rechaza", async () => {
    const a = await alta("a", 0, 100);
    await alta("a", 100, 200);
    const error = await errorDe(cambiar(a.tramoId, { kmDesde: 0, kmHasta: 150, vigenteDesde: "2027-04-01" }));
    expect(error).toMatchObject({ codigo: "tramo-superpuesto", estado: 409 });
    expect(await contar(a.tramoId)).toEqual({ versiones: 1, cambios: 0, eventos: 0, auditorias: 0 });
    // Correrlo dentro de su propio lugar sí vale: la versión vieja ya no rige desde ese día.
    await cambiar(a.tramoId, { kmDesde: 100, kmHasta: 0, vigenteDesde: "2027-04-01" });
  });

  it("un tramo que no existe no se encuentra", async () => {
    for (const tramoId of ["999999", "x"]) {
      expect(await errorDe(cambiar(tramoId, { kmDesde: 0, kmHasta: 1 }))).toMatchObject({
        codigo: "no-encontrado",
        estado: 404,
      });
    }
  });

  it("dos cambios a la vez sobre el mismo tramo dejan uno solo; el otro ve la versión nueva y se rechaza", async () => {
    const tramo = await alta("b", 0, 10);
    const resultados = await Promise.allSettled([
      cambiar(tramo.tramoId, { kmDesde: 0, kmHasta: 11, vigenteDesde: "2027-04-01" }),
      cambiar(tramo.tramoId, { kmDesde: 0, kmHasta: 12, vigenteDesde: "2027-04-01" }),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [rechazo] = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rechazo?.reason).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    expect(await contar(tramo.tramoId)).toEqual({ versiones: 2, cambios: 1, eventos: 1, auditorias: 1 });
  });
});
