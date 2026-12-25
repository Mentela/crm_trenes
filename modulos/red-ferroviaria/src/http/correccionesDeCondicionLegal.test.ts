// Corregir la condición legal de un paso a nivel por HTTP (T1-446; REQ-RED-014 y REQ-RED-033; anexo IV 5.3.3), con el
// rol `crm_app`: lo mal cargado desde el principio, volver a «sin dato» y qué lee cada consumidor a cada fecha. HOY es
// 2026-06-15 y los pasos rigen desde el 2026-01-01. El Acta de TdP congela la red y va al final.
import { crearDb } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { darDeBajaPasoANivel } from "../aplicacion/bajaDePasoANivel.ts";
import { bajaPorCierreDeCruce, mensajesRechazados } from "../aplicacion/cierreDeCruce.ts";
import {
  condicionesALaFecha,
  condicionesLegalesALaFecha,
  historiaLegalDelPasoANivel,
  pasoParaCambiar,
  pasosNoAutorizadosExpuestos,
} from "../aplicacion/condicionLegal.ts";
import {
  compararConElInventarioDeInicio,
  elementosDeLaRedALaFecha,
  inventarioDeInicio,
  registrarActaDeTdP,
} from "../aplicacion/inventarioDeInicio.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const CONDICION = "/red/correcciones/condicion-legal-de-pasos-a-nivel";
const motivo = "Se cargó la planilla equivocada";
const reloj = relojFijo(`${HOY}T15:00:00Z`);
const ACTOR = { actor: "usuario:vyo-1" };
const ANTECEDENTE = "Res. SETOP 7/1981";
const autorizado = { condicion: "autorizado", antecedente: ANTECEDENTE };
const noAutorizado = { condicion: "no-autorizado" };
const sinDato = { condicion: "sin-dato" };

const KMS = [240, 250, 260, 270, 280, 290, 300, 310, 320, 330, 340, 350, 360];
const PASOS = importacion(
  "urquiza",
  "urquiza-pan.csv",
  [
    "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
    ...KMS.map((km, i) => `40;${i + 1};UC;${km},000;Calle ${km};Entre Ríos;Vehicular;Público;;;;`),
    "",
  ].join("\n"),
);

let e: Entorno;
const id = new Map<number, string>();
const paso = (km: number) => {
  const encontrado = id.get(km);
  if (!encontrado) throw new Error(`no hay paso cargado en el km ${km}`);
  return encontrado;
};
const pedido = (km: number, datos: object) => ({ pasoANivelId: paso(km), motivo, ...datos });
const cambiar = (km: number, vigenteDesde: string, datos: object) =>
  e.escribir(CONDICION, pedido(km, { caso: "cambio", vigenteDesde, ...datos }));
const corregir = (km: number, datos: object) => e.escribir(CONDICION, pedido(km, { caso: "mal-cargado", ...datos }));

/** Lo que lee cada consumidor de la condición legal ese día; los tres tienen que decir lo mismo. */
async function leer(km: number, fecha: string) {
  const consulta = { fecha, linea: "urquiza" };
  const legal = (await condicionesLegalesALaFecha(e.base.db, consulta)).find((p) => p.pasoANivelId === paso(km));
  const [elemento] = (await elementosDeLaRedALaFecha(e.base.db, { ...consulta, tipos: ["paso-a-nivel"] })).filter(
    (x) => x.id === paso(km),
  );
  const expuesto = (await pasosNoAutorizadosExpuestos(e.base.db, consulta)).some((p) => p.pasoANivelId === paso(km));
  const condicion = legal && "condicion" in legal.condicionLegal ? legal.condicionLegal.condicion : "sin-dato";
  const enElInventario = elemento?.atributos.condicionLegal as { condicion?: string; sinDato?: true };
  expect(enElInventario.condicion ?? "sin-dato", fecha).toBe(condicion);
  expect(expuesto, fecha).toBe(condicion === "no-autorizado");
  return condicion;
}
const enCadaFecha = (km: number, fechas: string[]) => Promise.all(fechas.map((f) => leer(km, f)));

const cerrarCruce = (cruceId: string | null, km: number, evento: string) =>
  crearDb(e.base.poolApp)
    .transaction()
    .execute((trx) =>
      bajaPorCierreDeCruce(
        trx as never,
        {
          id: evento,
          tipo: "sucesos.cruce-irregular-cerrado",
          version: 1,
          ocurrido: new Date("2026-05-01T13:00:00Z"),
          datos: {
            sucesoId: `suc_${evento}`,
            numero: "SUC-2026-000001",
            empresaId: "emp",
            linea: "urquiza",
            ramal: "uc",
            km,
            cruceId,
            cerradoEn: "2026-05-01T10:00:00-03:00",
            actaDeCierre: "doc_1",
          },
          reservados: [],
        },
        reloj,
      ),
    );

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/ramales`, { id: "uc", linea: "urquiza", nombre: "Ramal UC" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS);
  for (const p of await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })) id.set(p.km, p.pasoANivelId);
});
afterAll(() => e?.cerrar());

describe("lo mal cargado vale desde el principio", () => {
  it("REQ-RED-014: la condición equivocada se corrige desde su primer día y el listado de exposición la sigue, también a una fecha pasada", async () => {
    const pasoANivelId = paso(240);
    await cambiar(240, "2026-02-01", noAutorizado);
    const fechas = ["2026-01-31", "2026-02-01", "2026-04-01", HOY];
    expect(await enCadaFecha(240, fechas)).toEqual(["sin-dato", "no-autorizado", "no-autorizado", "no-autorizado"]);

    const antes = await e.asentados();
    const respuesta = await corregir(240, autorizado);
    expect(respuesta).toEqual({
      pasoANivelId,
      versionId: expect.stringMatching(/^\d+$/),
      ...autorizado,
      vigenteDesde: "2026-02-01",
      vigenteHasta: null,
    });
    expect(await enCadaFecha(240, fechas)).toEqual(["sin-dato", "autorizado", "autorizado", "autorizado"]);

    // Un evento y un registro de auditoría, con lo que decía antes, quién y por qué.
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
    const corregida = {
      pasoANivelId,
      linea: "urquiza",
      ramal: "uc",
      anterior: { condicion: "no-autorizado", antecedente: null, vigenteDesde: "2026-02-01", vigenteHasta: null },
      nueva: { ...autorizado, versionId: respuesta.versionId, vigenteDesde: "2026-02-01", vigenteHasta: null },
      vigenteDesde: "2026-02-01",
      vigenteHasta: null,
      motivo,
    };
    expect(await e.ultimoEvento()).toMatchObject({
      tipo: "red-ferroviaria.condicion-legal-de-paso-corregida",
      datos: corregida,
    });
    expect((await e.auditoriaDe(`red-ferroviaria.paso-a-nivel/${pasoANivelId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "corregir-condicion-legal-de-paso-a-nivel",
      antes: { condicion: "no-autorizado" },
      despues: corregida,
    });
    // La versión cargada no se tocó y la historia dice las dos cosas.
    const { rows } = await e.base.pool.query(
      `select condicion, vigente_hasta from red_ferroviaria.condiciones_legales_de_pasos where paso_a_nivel_id = $1`,
      [pasoANivelId],
    );
    expect(rows).toEqual([{ condicion: "no-autorizado", vigente_hasta: null }]);
    const historia = await historiaLegalDelPasoANivel(e.base.db, { pasoANivelId });
    expect(historia.condiciones).toMatchObject([{ ...autorizado, vigenteDesde: "2026-02-01" }]);
    expect(historia.correcciones).toMatchObject([
      {
        caso: "mal-cargado",
        anterior: { condicion: "no-autorizado", antecedente: null },
        nueva: autorizado,
        vigenteDesde: "2026-02-01",
        cambio: { fundamento: motivo, autor: "usuario:u-concesionario", retroactivo: true },
      },
    ]);
    await e.rechazar(409, CONDICION, pedido(240, { caso: "mal-cargado", ...autorizado }));
  });

  it("REQ-RED-014: vuelve a «sin dato», y lo que estaba «sin dato» se registra desde el primer día del paso", async () => {
    const fechas = ["2026-01-01", "2026-03-01", HOY];
    // Todavía no hay nada que corregir.
    await e.rechazar(409, CONDICION, pedido(250, { caso: "mal-cargado", ...sinDato }));
    expect(await corregir(250, noAutorizado)).toMatchObject({ vigenteDesde: "2026-01-01", vigenteHasta: null });
    expect(await enCadaFecha(250, fechas)).toEqual(["no-autorizado", "no-autorizado", "no-autorizado"]);
    expect(await corregir(250, sinDato)).toMatchObject({ condicion: "sin-dato", antecedente: null });
    expect(await enCadaFecha(250, fechas)).toEqual(["sin-dato", "sin-dato", "sin-dato"]);
    expect((await e.ultimoEvento())?.datos).toMatchObject({ anterior: { condicion: "no-autorizado" }, nueva: null });
    await cambiar(250, "2026-03-01", noAutorizado);
    expect(await enCadaFecha(250, fechas)).toEqual(["sin-dato", "no-autorizado", "no-autorizado"]);
  });

  it("REQ-RED-033: se corrige una condición del medio sin tocar las otras, y un cambio puede entrar antes de otro", async () => {
    const fechas = ["2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"];
    await cambiar(260, "2026-02-01", noAutorizado);
    await cambiar(260, "2026-04-01", autorizado);
    await cambiar(260, "2026-05-01", noAutorizado);
    expect(await corregir(260, { ...sinDato, enFecha: "2026-04-10" })).toMatchObject({
      vigenteDesde: "2026-04-01",
      vigenteHasta: "2026-05-01",
    });
    expect(await enCadaFecha(260, fechas)).toEqual(["no-autorizado", "no-autorizado", "sin-dato", "no-autorizado"]);
    // Cambió en marzo y se registra después: rige hasta lo que ya estaba.
    expect(await cambiar(260, "2026-03-01", autorizado)).toMatchObject({ vigenteHasta: "2026-04-01" });
    expect((await e.ultimoEvento())?.tipo).toBe("red-ferroviaria.condicion-legal-de-paso-cambiada");
    expect(await enCadaFecha(260, fechas)).toEqual(["no-autorizado", "autorizado", "sin-dato", "no-autorizado"]);
  });

  it("REQ-RED-033: después de deshacer un cambio, lo mal cargado se corrige desde el principio y hasta hoy", async () => {
    const fechas = ["2026-02-01", "2026-04-01", HOY];
    await cambiar(270, "2026-02-01", noAutorizado);
    await cambiar(270, "2026-04-01", autorizado);
    await corregir(270, noAutorizado);
    expect(await enCadaFecha(270, fechas)).toEqual(["no-autorizado", "no-autorizado", "no-autorizado"]);
    await corregir(270, { ...autorizado, antecedente: "Convenio 3/1990" });
    expect(await enCadaFecha(270, fechas)).toEqual(["autorizado", "autorizado", "autorizado"]);
    const { condiciones } = await historiaLegalDelPasoANivel(e.base.db, { pasoANivelId: paso(270) });
    expect(condiciones).toMatchObject([
      { antecedente: "Convenio 3/1990", vigenteDesde: "2026-02-01", vigenteHasta: null },
    ]);
    // Un cambio posterior a todo sigue entrando.
    await cambiar(270, "2026-05-01", noAutorizado);
    expect(await enCadaFecha(270, fechas)).toEqual(["autorizado", "autorizado", "no-autorizado"]);
  });

  it("REQ-RED-004: reimportar el listado no deshace la corrección ni duplica el paso", async () => {
    await corregir(280, autorizado);
    const cuantos = async () => (await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })).length;
    const total = await cuantos();
    expect(await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS)).toMatchObject({ nuevos: 0 });
    expect(await cuantos()).toBe(total);
    expect(await enCadaFecha(280, ["2026-01-01", HOY])).toEqual(["autorizado", "autorizado"]);
  });
});

describe("lo que no entra", () => {
  it("REQ-RED-014: cada caso con su fecha, el antecedente y «sin dato» solo con «mal-cargado» (422); nada queda asentado", async () => {
    await cambiar(290, "2026-02-01", noAutorizado);
    const antes = await e.asentados();
    for (const datos of [
      { caso: "cambio", ...autorizado },
      { caso: "cambio", ...sinDato, vigenteDesde: "2026-03-01" },
      { caso: "cambio", ...autorizado, vigenteDesde: "2026-02-01" },
      { caso: "cambio", ...autorizado, vigenteDesde: "2025-12-31" },
      { caso: "cambio", ...autorizado, vigenteDesde: "2026-06-16" },
      { caso: "cambio", ...autorizado, vigenteDesde: "2026-03-01", enFecha: "2026-03-01" },
      { caso: "mal-cargado", ...autorizado, vigenteDesde: "2026-02-01" },
      { caso: "mal-cargado", ...autorizado, enFecha: "2025-12-31" },
      { caso: "mal-cargado", condicion: "autorizado" },
      { caso: "mal-cargado", ...sinDato, antecedente: ANTECEDENTE },
      { caso: "mal-cargado", ...sinDato, motivo: " " },
    ]) {
      await e.rechazar(422, CONDICION, pedido(290, datos));
    }
    await e.rechazar(400, CONDICION, pedido(290, { caso: "otro", ...autorizado }));
    for (const quien of [USUARIOS.cnrt, USUARIOS.operador, USUARIOS.soloBelgrano, USUARIOS.soloU2]) {
      await e.rechazar(403, CONDICION, pedido(290, { caso: "mal-cargado", ...sinDato }), quien);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: dos correcciones a la vez se ordenan: la segunda ve lo que dejó la primera", async () => {
    await cambiar(300, "2026-02-01", noAutorizado);
    const antecedentes = ["Res. 1/1980", "Res. 2/1980"];
    const enCurso = await e.base.db.transaction().execute(async (trx) => {
      await pasoParaCambiar(trx, paso(300), { vivo: true });
      const pedidos = antecedentes.map((antecedente) =>
        e.pedir(
          "POST",
          USUARIOS.concesionario,
          CONDICION,
          pedido(300, { caso: "mal-cargado", condicion: "autorizado", antecedente }),
        ),
      );
      const esperando = async () => {
        const { rows } = await e.base.pool.query<{ n: number }>(
          `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
            where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
        );
        return rows[0]?.n;
      };
      await expect.poll(esperando, { timeout: 5000 }).toBe(2);
      return { pedidos };
    });
    const respuestas = await Promise.all(enCurso.pedidos);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
    const { correcciones, condiciones } = await historiaLegalDelPasoANivel(e.base.db, { pasoANivelId: paso(300) });
    const [primera, segunda] = correcciones;
    expect(correcciones).toHaveLength(2);
    expect(primera?.anterior).toEqual({ condicion: "no-autorizado", antecedente: null });
    expect(segunda?.anterior).toEqual(primera?.nueva);
    expect(new Set([primera?.nueva?.antecedente, segunda?.nueva?.antecedente])).toEqual(new Set(antecedentes));
    expect(condiciones).toMatchObject([{ antecedente: segunda?.nueva?.antecedente, vigenteDesde: "2026-02-01" }]);
  });
});

describe("el cierre de un cruce irregular y la baja", () => {
  it("REQ-RED-014: sin `cruceId` encuentra el paso por su km corregido y mira la condición corregida de ese día", async () => {
    await e.escribir("/red/correcciones/datos-de-pasos-a-nivel", pedido(310, { caso: "mal-cargado", km: 312 }));
    await cambiar(310, "2026-02-01", autorizado);
    const rechazados = async () => (await mensajesRechazados(e.base.db)).map((m) => m.motivo);
    // Con el km cargado no hay nadie, y en el corregido el paso figura autorizado.
    await cerrarCruce(null, 310, "evt_km_viejo");
    await cerrarCruce(null, 312, "evt_autorizado");
    await cerrarCruce(paso(310), 312, "evt_autorizado_con_id");
    expect(await rechazados()).toEqual(["cruce-no-irregular", "sin-cruce", "sin-cruce"]);
    await corregir(310, noAutorizado);
    await cerrarCruce(null, 312, "evt_bueno");
    expect(await rechazados()).toHaveLength(3);
    const { condiciones, vigenteHasta } = await historiaLegalDelPasoANivel(e.base.db, { pasoANivelId: paso(310) });
    expect(vigenteHasta).toBe("2026-05-01");
    expect(condiciones).toMatchObject([
      { condicion: "no-autorizado", vigenteDesde: "2026-02-01", vigenteHasta: "2026-05-01" },
    ]);
    expect(await leer(310, "2026-04-30")).toBe("no-autorizado");
    // Leída a una fecha, dice lo mismo que en la historia: termina con la baja.
    const aEsaFecha = await condicionesALaFecha(e.base.db, [paso(310)], "2026-04-30");
    expect(aEsaFecha.get(paso(310))).toEqual(condiciones[0]);
    // Dado de baja, ya no se corrige.
    await e.rechazar(422, CONDICION, pedido(310, { caso: "mal-cargado", ...sinDato }));
  });

  it("REQ-RED-014: una condición mal cargada que se corrigió no frena una baja anterior a ella; una que vale, sí (422)", async () => {
    const baja = (km: number, vigenteDesde: string) =>
      darDeBajaPasoANivel(e.base.db, { pasoANivelId: paso(km), vigenteDesde, fundamento: "Cierre" }, ACTOR, reloj);
    await cambiar(320, "2026-06-01", noAutorizado);
    await expect(baja(320, "2026-05-01")).rejects.toMatchObject({ estado: 422 });
    await corregir(320, sinDato);
    await expect(baja(320, "2026-05-01")).resolves.toMatchObject({ vigenteHasta: "2026-05-01" });
    // La que vale por una corrección también cuenta.
    await corregir(330, noAutorizado);
    await cambiar(330, "2026-06-01", autorizado);
    await corregir(330, sinDato);
    await cambiar(330, "2026-04-01", autorizado);
    await expect(baja(330, "2026-04-01")).rejects.toMatchObject({ estado: 422 });
    await expect(baja(330, "2026-04-02")).resolves.toMatchObject({ vigenteHasta: "2026-04-02" });
  });
});

describe("el inventario que congela el Acta de TdP", () => {
  it("REQ-RED-022: lleva la condición con su antecedente o «sin dato»; corregirla después no cambia lo congelado ni saca al paso del listado", async () => {
    await corregir(340, autorizado);
    await corregir(350, noAutorizado);
    const db = e.base.db;
    await registrarActaDeTdP(db, { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP" }, ACTOR, reloj);
    const congelado = await inventarioDeInicio(db, { linea: "urquiza" });
    const delPaso = (km: number) =>
      congelado?.contenido.elementos.find((x) => x.clave === `paso-a-nivel/${paso(km)}`)?.atributos.condicionLegal;
    expect(delPaso(340)).toEqual(autorizado);
    expect(delPaso(350)).toEqual({ condicion: "no-autorizado", antecedente: null });
    expect(delPaso(360)).toEqual({ sinDato: true, texto: "" });
    await corregir(360, noAutorizado);
    await corregir(350, sinDato);
    expect(await leer(350, HOY)).toBe("sin-dato");
    await corregir(350, noAutorizado);
    // Congelada como «no autorizado», sigue expuesta a la multa del anexo IV 5.3.3.
    expect(await leer(350, HOY)).toBe("no-autorizado");
    await corregir(340, sinDato);
    expect(congelado?.verificacion.coincide).toBe(true);
    expect(await inventarioDeInicio(db, { linea: "urquiza" })).toEqual(congelado);
    // La condición legal no es un estado que empeore: no sale en la comparación (contrato 9.6.7).
    const { empeorados } = await compararConElInventarioDeInicio(db, { linea: "urquiza", fecha: HOY });
    expect(empeorados).toEqual([]);
  });
});
