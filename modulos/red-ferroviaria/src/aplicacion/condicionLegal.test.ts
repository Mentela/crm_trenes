// Condición legal de los cruces, acciones legales, exposición por pasos no autorizados y baja de un PaN contra una base
// efímera real (ADR 0006), migrada con todo el monorepo (REQ-RED-014; anexo IV 5.3.3). Los PaN salen del extracto del
// anexo 1 de Urquiza (fixtures/pasos-a-nivel/), que no dice si un paso es vehicular o peatonal: el tipo de los que
// se usan se completa como lo relevado (T1-100).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asignarAutoridadVialDePaso, registrarSenalColocada } from "./autoridadVial.ts";
import { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
import {
  cambiarCondicionLegalDePasoANivel,
  condicionesLegalesALaFecha,
  historiaLegalDelPasoANivel,
  pasosNoAutorizadosExpuestos,
  registrarAccionLegalDePaso,
} from "./condicionLegal.ts";
import { completarDatosFijosDePasoANivel } from "./datosFijosDePaso.ts";
import {
  cambiarAtributosDePasoANivel,
  importarPasosANivel,
  pasosANivelALaFecha,
  versionesDelPasoANivel,
} from "./pasosANivel.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/pasos-a-nivel");
const ACTOR = { actor: "usuario:legales-1" };
/** El reloj del día del cambio: así no es retroactivo. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);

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

const idEn = async (ramal: string, km: number, fecha = "2026-01-01") => {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha, ramal, kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en ${ramal} km ${km}`);
  return paso.pasoANivelId;
};

const noAutorizado = (pasoANivelId: string, vigenteDesde: string) =>
  cambiarCondicionLegalDePasoANivel(
    base.db,
    { pasoANivelId, condicion: "no-autorizado", vigenteDesde, fundamento: "Relevamiento de cruces irregulares" },
    ACTOR,
    relojDel(vigenteDesde),
  );

const expuestos = async (fecha: string) =>
  (await pasosNoAutorizadosExpuestos(base.db, { fecha, linea: "urquiza" })).map((p) => p.pasoANivelId);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["uc", "u2"]) await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: id });
  });
  const contenido = await readFile(path.join(FIXTURES, "urquiza-anexo1-p40-53.csv"), "utf8");
  await importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", contenido, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojDel("2026-01-01"),
  );
  // REQ-RED-013: Urquiza imprime «paso a nivel»; el tipo de los pasos que se usan sale del relevamiento (T1-100).
  for (const [ramal, km, tipo] of [
    ["uc", 236.45, "vehicular"],
    ["uc", 241.2, "vehicular"],
    ["uc", 262.1, "vehicular"],
    ["u2", 5.3, "peatonal"],
  ] as const) {
    await completarDatosFijosDePasoANivel(
      base.db,
      { pasoANivelId: await idEn(ramal, km), tipo, fundamento: "Relevamiento de pasos a nivel" },
      ACTOR,
    );
  }
});

afterAll(() => base?.cerrar());

describe("condición legal de los cruces", () => {
  it("REQ-RED-014: cada cruce tiene condición legal: autorizado con su antecedente, no autorizado o «sin dato»", async () => {
    const autorizado = await idEn("uc", 241.2);
    const version = await cambiarCondicionLegalDePasoANivel(
      base.db,
      {
        pasoANivelId: autorizado,
        condicion: "autorizado",
        antecedente: "Res. SETOP 7/1981, expediente 4512/1990",
        acto: "Convenio con Vialidad Nacional",
        actoFecha: "2026-01-10",
      },
      ACTOR,
      relojDel("2026-01-10"),
    );
    expect(version).toEqual({
      versionId: expect.stringMatching(/^\d+$/),
      condicion: "autorizado",
      antecedente: "Res. SETOP 7/1981, expediente 4512/1990",
      vigenteDesde: "2026-01-10",
      vigenteHasta: null,
      cambio: {
        vigenteDesde: "2026-01-10",
        acto: "Convenio con Vialidad Nacional",
        actoFecha: "2026-01-10",
        fundamento: null,
        autor: "usuario:legales-1",
        retroactivo: false,
      },
    });

    const condiciones = await condicionesLegalesALaFecha(base.db, { fecha: "2026-01-10", linea: "urquiza" });
    const deAutorizado = condiciones.find((p) => p.pasoANivelId === autorizado);
    expect(deAutorizado).toMatchObject({ ramal: "uc", km: 241.2, tipo: "vehicular", condicionLegal: version });
    // Antes de registrarla, y en los cruces sin registro, la condición es «sin dato».
    const antes = await condicionesLegalesALaFecha(base.db, { fecha: "2026-01-09", linea: "urquiza" });
    expect(antes.every((p) => "sinDato" in p.condicionLegal)).toBe(true);
    expect(condiciones.filter((p) => "sinDato" in p.condicionLegal)).toHaveLength(condiciones.length - 1);

    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.condicion-legal-de-paso-cambiada'
                and datos->>'pasoANivelId' = ${autorizado}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.paso-a-nivel/${autorizado}`}
                 and accion = 'cambiar-condicion-legal-de-paso-a-nivel') as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-014: un paso vehicular no autorizado sin acción legal sale en el listado de exposición con 10.000 UP; registrar la acción lo saca", async () => {
    const paso = await idEn("uc", 236.45);
    await noAutorizado(paso, "2026-02-01");
    expect(await expuestos("2026-01-31")).not.toContain(paso);
    const [expuesto] = (await pasosNoAutorizadosExpuestos(base.db, { fecha: "2026-02-01" })).filter(
      (p) => p.pasoANivelId === paso,
    );
    expect(expuesto).toMatchObject({
      pasoANivelId: paso,
      linea: "urquiza",
      ramal: "uc",
      km: 236.45,
      tipo: "vehicular",
      condicionLegal: { condicion: "no-autorizado", antecedente: null, vigenteDesde: "2026-02-01" },
      multaUP: 10_000,
      articulo: "Anexo IV 5.3.3",
    });

    const accion = await registrarAccionLegalDePaso(
      base.db,
      { pasoANivelId: paso, fecha: "2026-02-15", tipo: "Denuncia penal", constancia: "Expte. 123/2026, fiscalía 2" },
      ACTOR,
      relojDel("2026-02-20"),
    );
    expect(accion).toEqual({
      accionId: expect.stringMatching(/^\d+$/),
      pasoANivelId: paso,
      fecha: "2026-02-15",
      tipo: "Denuncia penal",
      constancia: "Expte. 123/2026, fiscalía 2",
      autor: "usuario:legales-1",
    });
    // La exposición de un día es la de las acciones iniciadas hasta ese día.
    expect(await expuestos("2026-02-14")).toContain(paso);
    expect(await expuestos("2026-02-15")).not.toContain(paso);
    expect(await expuestos("2026-03-01")).not.toContain(paso);

    const { rows } = await sql<{ eventos: number }>`
      select count(*)::int as eventos from eventos.outbox
       where tipo = 'red-ferroviaria.accion-legal-de-paso-registrada' and datos->>'accionId' = ${accion.accionId}`.execute(
      base.db,
    );
    expect(rows[0]?.eventos).toBe(1);
  });

  it("REQ-RED-014: un paso peatonal no autorizado no entra en la exposición de pasos vehiculares", async () => {
    const peatonal = await idEn("u2", 5.3);
    await noAutorizado(peatonal, "2026-02-01");
    expect(await expuestos("2026-02-01")).not.toContain(peatonal);
  });

  it("REQ-RED-014: la condición cambia con fecha y conserva la anterior; rechaza lo que no cambia nada o rige desde antes", async () => {
    const paso = await idEn("uc", 262.1);
    await noAutorizado(paso, "2026-02-01");
    expect(
      (
        await errorDe(
          cambiarCondicionLegalDePasoANivel(
            base.db,
            { pasoANivelId: paso, condicion: "no-autorizado", vigenteDesde: "2026-03-01", fundamento: "x" },
            ACTOR,
            relojDel("2026-03-01"),
          ),
        )
      ).codigo,
    ).toBe("cambio-invalido");
    const regularizacion = (vigenteDesde: string) =>
      cambiarCondicionLegalDePasoANivel(
        base.db,
        {
          pasoANivelId: paso,
          condicion: "autorizado",
          antecedente: "Res. 55/2026 de la autoridad de aplicación",
          acto: "Res. 55/2026",
          actoFecha: vigenteDesde,
        },
        ACTOR,
        relojDel(vigenteDesde),
      );
    expect((await errorDe(regularizacion("2026-02-01"))).codigo).toBe("cambio-invalido");
    await regularizacion("2026-04-01");
    expect(await expuestos("2026-03-31")).toContain(paso);
    expect(await expuestos("2026-04-01")).not.toContain(paso);
    const { condiciones } = await historiaLegalDelPasoANivel(base.db, { pasoANivelId: paso });
    expect(condiciones.map((c) => [c.condicion, c.vigenteDesde, c.vigenteHasta])).toEqual([
      ["no-autorizado", "2026-02-01", "2026-04-01"],
      ["autorizado", "2026-04-01", null],
    ]);
  });

  it("REQ-RED-014: rechaza un PaN que no existe, una condición o una acción inválidas", async () => {
    const inexistente = await errorDe(noAutorizado("999999", "2026-02-01"));
    expect([inexistente.codigo, inexistente.estado]).toEqual(["no-encontrado", 404]);
    const paso = await idEn("uc", 241.2);
    const sinAntecedente = await errorDe(
      cambiarCondicionLegalDePasoANivel(
        base.db,
        { pasoANivelId: paso, condicion: "autorizado", vigenteDesde: "2026-05-01", fundamento: "x" },
        ACTOR,
        relojDel("2026-05-01"),
      ),
    );
    expect([sinAntecedente.codigo, sinAntecedente.estado]).toEqual(["paso-a-nivel-invalido", 422]);
    const futura = await errorDe(
      registrarAccionLegalDePaso(
        base.db,
        { pasoANivelId: paso, fecha: "2026-06-01", tipo: "Intimación", constancia: "CD 1" },
        ACTOR,
        relojDel("2026-05-01"),
      ),
    );
    expect(futura.codigo).toBe("paso-a-nivel-invalido");
    const accionSinPaso = await errorDe(
      registrarAccionLegalDePaso(
        base.db,
        { pasoANivelId: "999999", fecha: "2026-05-01", tipo: "Intimación", constancia: "CD 1" },
        ACTOR,
        relojDel("2026-05-01"),
      ),
    );
    expect(accionSinPaso.estado).toBe(404);
  });
});

describe("darDeBajaPasoANivel", () => {
  it("REQ-RED-014: la baja de un cruce conserva su historia: atributos, condición, autoridad vial y acciones legales", async () => {
    const paso = await idEn("uc", 270);
    await cambiarAtributosDePasoANivel(
      base.db,
      { pasoANivelId: paso, proteccion: "senalizacion-pasiva", vigenteDesde: "2026-02-01", fundamento: "Relevamiento" },
      ACTOR,
      relojDel("2026-02-01"),
    );
    await noAutorizado(paso, "2026-02-01");
    await asignarAutoridadVialDePaso(
      base.db,
      {
        pasoANivelId: paso,
        nivel: "municipal",
        nombre: "Municipalidad de Monte Caseros",
        vigenteDesde: "2026-02-01",
        fundamento: "Relevamiento",
      },
      ACTOR,
      relojDel("2026-02-01"),
    );
    await registrarAccionLegalDePaso(
      base.db,
      { pasoANivelId: paso, fecha: "2026-02-10", tipo: "Intimación", constancia: "CD 77" },
      ACTOR,
      relojDel("2026-02-10"),
    );

    const sinFundamento = await errorDe(
      darDeBajaPasoANivel(base.db, { pasoANivelId: paso, vigenteDesde: "2026-03-01" }, ACTOR, relojDel("2026-03-01")),
    );
    expect(sinFundamento.codigo).toBe("cambio-invalido");
    const antesDeLaVigente = await errorDe(
      darDeBajaPasoANivel(
        base.db,
        { pasoANivelId: paso, vigenteDesde: "2026-02-01", fundamento: "Cierre" },
        ACTOR,
        relojDel("2026-03-01"),
      ),
    );
    expect(antesDeLaVigente.codigo).toBe("cambio-invalido");

    const baja = await darDeBajaPasoANivel(
      base.db,
      { pasoANivelId: paso, acto: "Acta de cierre 3/2026", actoFecha: "2026-03-01" },
      ACTOR,
      relojDel("2026-03-01"),
    );
    expect(baja).toMatchObject({ pasoANivelId: paso, ramal: "uc", km: 270, vigenteHasta: "2026-03-01" });

    // Después de la baja no rige ni se expone; antes, sigue todo igual.
    expect(
      (await pasosANivelALaFecha(base.db, { fecha: "2026-03-01", ramal: "uc" })).map((p) => p.pasoANivelId),
    ).not.toContain(paso);
    expect(await idEn("uc", 270, "2026-02-28")).toBe(paso);
    expect(await expuestos("2026-03-01")).not.toContain(paso);

    const historia = await historiaLegalDelPasoANivel(base.db, { pasoANivelId: paso });
    expect(historia).toMatchObject({
      pasoANivelId: paso,
      vigenteHasta: "2026-03-01",
      condiciones: [{ condicion: "no-autorizado", vigenteDesde: "2026-02-01", vigenteHasta: "2026-03-01" }],
      acciones: [{ fecha: "2026-02-10", tipo: "Intimación", constancia: "CD 77" }],
      baja: { vigenteDesde: "2026-03-01", acto: "Acta de cierre 3/2026", autor: "usuario:legales-1" },
    });
    expect((await versionesDelPasoANivel(base.db, { pasoANivelId: paso })).map((v) => v.vigenteHasta)).toEqual([
      "2026-02-01",
      "2026-03-01",
    ]);

    // Un PaN dado de baja no se vuelve a dar de baja ni cambia su condición.
    const otraBaja = await errorDe(
      darDeBajaPasoANivel(
        base.db,
        { pasoANivelId: paso, vigenteDesde: "2026-04-01", fundamento: "Cierre" },
        ACTOR,
        relojDel("2026-04-01"),
      ),
    );
    expect(otraBaja.codigo).toBe("cambio-invalido");
    expect((await errorDe(noAutorizado(paso, "2026-04-01"))).codigo).toBe("cambio-invalido");

    const { rows } = await sql<{ eventos: number; auditorias: number }>`
      select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.paso-a-nivel-dado-de-baja'
                and datos->>'pasoANivelId' = ${paso}) as eventos,
             (select count(*)::int from auditoria.registro
               where recurso = ${`red-ferroviaria.paso-a-nivel/${paso}`}
                 and accion = 'dar-de-baja-paso-a-nivel') as auditorias`.execute(base.db);
    expect(rows[0]).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-014: una baja retroactiva se rechaza si hay acciones legales o señales colocadas con fecha igual o posterior a la baja", async () => {
    // Contrato 24.3.3: la historia se conserva; una baja anterior a un hecho registrado dejaría ese hecho después de
    // que el paso dejó de existir.
    const paso = await idEn("uc", 262.1);
    await registrarAccionLegalDePaso(
      base.db,
      { pasoANivelId: paso, fecha: "2026-05-10", tipo: "Intimación", constancia: "CD 90" },
      ACTOR,
      relojDel("2026-05-10"),
    );
    await registrarSenalColocada(
      base.db,
      { pasoANivelId: paso, senal: "p1", fecha: "2026-05-20", constancia: "Acta de colocación 20/2026" },
      ACTOR,
      relojDel("2026-05-20"),
    );
    const bajaDesde = (vigenteDesde: string) =>
      darDeBajaPasoANivel(
        base.db,
        { pasoANivelId: paso, vigenteDesde, fundamento: "Cierre informado tarde" },
        ACTOR,
        relojDel("2026-06-01"),
      );

    const elDiaDeLaAccion = await errorDe(bajaDesde("2026-05-10"));
    expect([elDiaDeLaAccion.codigo, elDiaDeLaAccion.estado]).toEqual(["cambio-invalido", 422]);
    expect(elDiaDeLaAccion.errores).toEqual([
      expect.objectContaining({
        campo: "vigenteDesde",
        mensaje: expect.stringContaining("acción legal del 2026-05-10"),
      }),
      expect.objectContaining({ campo: "vigenteDesde", mensaje: expect.stringContaining("señal P.1 del 2026-05-20") }),
    ]);
    const antesDeLaSenal = await errorDe(bajaDesde("2026-05-15"));
    expect(antesDeLaSenal.errores?.map((e) => e.mensaje)).toEqual([
      expect.stringContaining("señal P.1 del 2026-05-20"),
    ]);
    expect((await historiaLegalDelPasoANivel(base.db, { pasoANivelId: paso })).vigenteHasta).toBeNull();

    // Después del último hecho, la baja retroactiva vale y lo registrado queda.
    const baja = await bajaDesde("2026-05-21");
    expect(baja).toMatchObject({ pasoANivelId: paso, vigenteHasta: "2026-05-21", baja: { retroactivo: true } });
    expect((await historiaLegalDelPasoANivel(base.db, { pasoANivelId: paso })).acciones).toEqual([
      expect.objectContaining({ fecha: "2026-05-10", constancia: "CD 90" }),
    ]);
  });
});
