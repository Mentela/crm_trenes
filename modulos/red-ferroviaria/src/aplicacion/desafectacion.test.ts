// Desafectación y afectación de tramos contra una base efímera real (ADR 0006), migrada con todo el monorepo
// (REQ-RED-032; contrato 6.2.1 y 6.3.1 a 6.3.7; circular 5, C62): el pedido con su reloj de 30 días, el rechazo por
// una Obra Adicional en curso, la respuesta del Concedente y el cambio de alcance desde la fecha del acto.
import path from "node:path";
import { sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { calendarioAdministrativo } from "@crm/plazos";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { Kysely, PostgresDialect } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  afectarTramo,
  bloquearTramosEnOrden,
  desafectarTramo,
  kmConcesionadosALaFecha,
  pedidosDeDesafectacion,
  pedirDesafectacion,
  responderPedidoDeDesafectacion,
} from "./desafectacion.ts";
import { capaDeLaConcesion } from "./eje.ts";
import { cambiarProgresivas } from "./progresivas.ts";
import { tramosALaFecha, versionesDelTramo } from "./redALaFecha.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:bienes-1" };
/** El reloj de ese día, a media tarde de Argentina. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T18:00:00Z`);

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

let siguienteKm = 0;
/** Un tramo del anexo I nuevo en el ramal «c», sin superponerse con los de otros tests. */
async function tramoNuevo(largo = 10) {
  const kmDesde = siguienteKm;
  siguienteKm += largo;
  return registrarTramo(
    base.db,
    {
      ramal: "c",
      kmDesde,
      kmHasta: kmDesde + largo,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: Math.round(kmDesde) + 1 },
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
}

const pedido = (tramoIds: string[], cambios: Record<string, unknown> = {}) => ({
  tramoIds,
  comunicacion: "Nota BCyL 101/2026",
  razones: "Tramo no operativo a la TdP, sin interés para la explotación",
  pedidoEl: "2026-03-02",
  obrasAdicionalesEnCurso: [],
  ...cambios,
});

async function contar(tipo: string, campo: string, valor: string, recurso: string) {
  const { rows } = await sql<{ eventos: number; auditorias: number }>`
    select (select count(*)::int from eventos.outbox where tipo = ${tipo} and datos->>${campo} = ${valor}) as eventos,
           (select count(*)::int from auditoria.registro where recurso = ${recurso}) as auditorias`.execute(base.db);
  return rows[0];
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "U1" });
  });
});

afterAll(() => base?.cerrar());

describe("pedirDesafectacion", () => {
  it("REQ-RED-032: el pedido abre un reloj de 30 días corridos para la respuesta del Concedente; se audita y publica", async () => {
    const tramo = await tramoNuevo();
    const registrado = await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03"));
    expect(registrado).toEqual({
      pedidoId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      tramoIds: [tramo.tramoId],
      comunicacion: "Nota BCyL 101/2026",
      razones: "Tramo no operativo a la TdP, sin interés para la explotación",
      pedidoEl: "2026-03-02",
      venceEl: "2026-04-01",
      obrasAdicionalesEnCurso: [],
      respuesta: null,
    });
    expect(
      await contar(
        "red-ferroviaria.desafectacion-pedida",
        "pedidoId",
        registrado.pedidoId,
        `red-ferroviaria.pedido-de-desafectacion/${registrado.pedidoId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 1 });

    const delPedido = async (fecha: string) =>
      (await pedidosDeDesafectacion(base.db, { fecha, linea: "belgrano" })).find(
        (p) => p.pedidoId === registrado.pedidoId,
      );
    expect(await delPedido("2026-03-02")).toMatchObject({ estado: "en-curso", diasRestantes: 30 });
    expect(await delPedido("2026-04-01")).toMatchObject({ estado: "en-curso", diasRestantes: 0 });
    expect(await delPedido("2026-04-02")).toMatchObject({ estado: "vencido", diasRestantes: -1 });
    // Antes del pedido no existía.
    expect(await delPedido("2026-03-01")).toBeUndefined();
  });

  it("REQ-RED-032: si el día 30 es inhábil, el reloj vence el día hábil siguiente y así queda guardado (contrato 1.2.1.15)", async () => {
    const leido = async (pedidoId: string, fecha: string) =>
      (await pedidosDeDesafectacion(base.db, { fecha })).find((p) => p.pedidoId === pedidoId);
    // El día 30 es el sábado 2026-04-04 (y el 5 es domingo): vence el lunes 6.
    const sabado = await pedirDesafectacion(
      base.db,
      pedido([(await tramoNuevo()).tramoId], { pedidoEl: "2026-03-05" }),
      ACTOR,
      relojDel("2026-03-05"),
    );
    expect(sabado.venceEl).toBe("2026-04-06");
    expect(await leido(sabado.pedidoId, "2026-04-06")).toMatchObject({ venceEl: "2026-04-06", estado: "en-curso" });
    expect(await leido(sabado.pedidoId, "2026-04-07")).toMatchObject({ estado: "vencido" });
    // El día 30 es el domingo 2026-04-12: vence el lunes 13.
    const domingo = await pedirDesafectacion(
      base.db,
      pedido([(await tramoNuevo()).tramoId], { pedidoEl: "2026-03-13" }),
      ACTOR,
      relojDel("2026-03-13"),
    );
    expect(domingo.venceEl).toBe("2026-04-13");
    // El día 30 es el feriado del 25 de mayo (lunes): vence el martes 26.
    const feriado = await pedirDesafectacion(
      base.db,
      pedido([(await tramoNuevo()).tramoId], { pedidoEl: "2026-04-25" }),
      ACTOR,
      relojDel("2026-04-25"),
    );
    expect(feriado.venceEl).toBe("2026-05-26");
    expect(await leido(feriado.pedidoId, "2026-05-26")).toMatchObject({ venceEl: "2026-05-26", estado: "en-curso" });
    // Con el calendario de hábiles inyectado (un asueto cargado el día 30), también pasa al hábil siguiente.
    const conAsueto = calendarioAdministrativo([
      { anio: 2026, inhabilesAdministrativos: [{ fecha: "2026-04-01", nombre: "Asueto administrativo" }] },
    ]);
    const asueto = await pedirDesafectacion(
      base.db,
      pedido([(await tramoNuevo()).tramoId], { pedidoEl: "2026-03-02" }),
      ACTOR,
      relojDel("2026-03-02"),
      { calendario: conAsueto },
    );
    expect(asueto.venceEl).toBe("2026-04-06");
    // Un día 30 hábil queda igual.
    const habil = await pedirDesafectacion(
      base.db,
      pedido([(await tramoNuevo()).tramoId], { pedidoEl: "2026-03-02" }),
      ACTOR,
      relojDel("2026-03-02"),
    );
    expect(habil.venceEl).toBe("2026-04-01");
  });

  it("REQ-RED-032: un pedido sobre un tramo con un pedido de Obra Adicional en curso se rechaza y no deja nada", async () => {
    const tramo = await tramoNuevo();
    const obra = { obra: "OA-7/2026", ramal: "c", kmDesde: tramo.kmDesde + 2, kmHasta: tramo.kmHasta + 5 };
    const error = await errorDe(
      pedirDesafectacion(
        base.db,
        pedido([tramo.tramoId], { obrasAdicionalesEnCurso: [obra] }),
        ACTOR,
        relojDel("2026-03-03"),
      ),
    );
    expect(error).toMatchObject({ codigo: "obra-adicional-en-curso", estado: 409 });
    expect(error.message).toContain("OA-7/2026");
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.tramos_de_pedidos_de_desafectacion
       where tramo_id = ${tramo.tramoId}::bigint`.execute(base.db);
    expect(rows[0]?.n).toBe(0);

    // Una obra contigua (solo comparte el extremo) o de otro ramal no lo bloquea.
    const contigua = { obra: "OA-8/2026", ramal: "c", kmDesde: tramo.kmHasta, kmHasta: tramo.kmHasta + 3 };
    const ajena = { obra: "OA-9/2026", ramal: "u1", kmDesde: tramo.kmDesde, kmHasta: tramo.kmHasta };
    const aceptado = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId], { obrasAdicionalesEnCurso: [contigua, ajena] }),
      ACTOR,
      relojDel("2026-03-03"),
    );
    expect(aceptado.obrasAdicionalesEnCurso).toEqual([contigua, ajena]);
  });

  it("rechaza un tramo que no existe, uno que no rige el día del pedido, tramos de dos líneas y un segundo pedido abierto", async () => {
    const tramo = await tramoNuevo();
    const hoy = relojDel("2026-03-03");
    expect(await errorDe(pedirDesafectacion(base.db, pedido(["999999"]), ACTOR, hoy))).toMatchObject({
      codigo: "no-encontrado",
      estado: 404,
    });
    expect(
      await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId], { pedidoEl: "2025-12-31" }), ACTOR, hoy)),
    ).toMatchObject({ codigo: "tramo-sin-vigencia", estado: 422 });
    const deUrquiza = await registrarTramo(
      base.db,
      {
        ramal: "u1",
        kmDesde: 0,
        kmHasta: 5,
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 21, fila: 1 },
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
    );
    expect(
      await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId, deUrquiza.tramoId]), ACTOR, hoy)),
    ).toMatchObject({ codigo: "pedido-invalido", estado: 422 });

    await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, hoy);
    expect(await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, hoy))).toMatchObject({
      codigo: "pedido-en-curso",
      estado: 409,
    });
  });
  it("REQ-RED-032: un tramo con cualquier baja no se pide, aunque la baja rija después del día del pedido", async () => {
    const tramo = await tramoNuevo();
    // El Concedente ya dispuso por su cuenta la baja desde el 30 de abril (contrato 6.3.6 y 6.3.7).
    await desafectarTramo(
      base.db,
      { tramoId: tramo.tramoId, acto: "Decreto 90/2026", actoFecha: "2026-03-01", vigenteDesde: "2026-04-30" },
      ACTOR,
      relojDel("2026-03-01"),
    );
    const error = await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03")));
    expect(error).toMatchObject({ codigo: "tramo-sin-vigencia", estado: 422 });
    expect(error.message).toContain("2026-04-30");
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.tramos_de_pedidos_de_desafectacion
       where tramo_id = ${tramo.tramoId}::bigint`.execute(base.db);
    expect(rows[0]?.n).toBe(0);
  });
});

describe("cambiarProgresivas con un pedido abierto", () => {
  it("REQ-RED-032: no se cambian las progresivas de un tramo con un pedido de desafectación sin respuesta (409) y el pedido se sigue pudiendo aprobar", async () => {
    const tramo = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03"));
    const cambio = {
      tramoId: tramo.tramoId,
      kmDesde: tramo.kmDesde,
      kmHasta: tramo.kmHasta - 1,
      acto: "Nota AC 15/2026",
      actoFecha: "2026-03-10",
    };
    const error = await errorDe(cambiarProgresivas(base.db, cambio, ACTOR, relojDel("2026-03-10")));
    expect(error).toMatchObject({ codigo: "pedido-en-curso", estado: 409 });
    expect(error.message).toContain(pedidoId);
    // No dejó nada: el tramo sigue con su única versión.
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([
      expect.objectContaining({ vigenteDesde: "2026-01-01", vigenteHasta: null }),
    ]);

    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      // Otra fecha que la del test de los totales (19 y 20 de marzo), que comparten la base.
      { pedidoId, resultado: "aprobado", acto: "Resolución MT 60/2026", actoFecha: "2026-03-25" },
      ACTOR,
      relojDel("2026-03-25"),
    );
    expect(respondido.respuesta?.resultado).toBe("aprobado");
  });

  it("REQ-RED-032: respondido el pedido (rechazado), las progresivas del tramo se vuelven a poder cambiar", async () => {
    const tramo = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03"));
    await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "rechazado", acto: "Nota MT 9/2026", actoFecha: "2026-03-08" },
      ACTOR,
      relojDel("2026-03-08"),
    );
    const nueva = await cambiarProgresivas(
      base.db,
      {
        tramoId: tramo.tramoId,
        kmDesde: tramo.kmDesde,
        kmHasta: tramo.kmHasta - 1,
        acto: "Nota AC 16/2026",
        actoFecha: "2026-03-10",
      },
      ACTOR,
      relojDel("2026-03-10"),
    );
    expect(nueva).toMatchObject({ kmHasta: tramo.kmHasta - 1, vigenteDesde: "2026-03-10" });
  });
});

describe("pedidos en paralelo", () => {
  it("REQ-RED-032: dos pedidos a la vez sobre el mismo tramo: pasa uno y el otro se rechaza con pedido-en-curso", async () => {
    const tramo = await tramoNuevo();
    const resultados = await Promise.allSettled([
      pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03")),
      pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03")),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rechazado = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rechazado.reason).toMatchObject({ codigo: "pedido-en-curso", estado: 409 });
  });
});

/** Cuántas sesiones de la base efímera esperan a la sesión `pid`. */
async function esperandoA(pid: number): Promise<number> {
  const { rows } = await base.pool.query<{ n: number }>(
    "select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))",
    [pid],
  );
  return rows[0]?.n ?? 0;
}

type Resultado<T> = { valor: T } | { error: unknown };

/**
 * Corre `primero` en una transacción y, sin confirmarla, lanza `segundo` desde otra conexión; espera a que `segundo`
 * quede bloqueado por la primera (si no se bloquea, el test falla: el orden no quedaría fijado) y recién ahí confirma.
 */
async function enOrden<T>(
  primero: (trx: Transaction<Record<string, never>>) => Promise<unknown>,
  segundo: () => Promise<T>,
): Promise<Resultado<T>> {
  let enCurso: Promise<Resultado<T>> | undefined;
  await base.db.transaction().execute(async (trx) => {
    await primero(trx);
    const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
    const pid = (rows[0] as { pid: number }).pid;
    enCurso = segundo().then(
      (valor) => ({ valor }),
      (error: unknown) => ({ error }),
    );
    const limite = Date.now() + 3000;
    while ((await esperandoA(pid)) < 1 && Date.now() < limite) await new Promise((r) => setTimeout(r, 20));
    expect(await esperandoA(pid), "el segundo no espera al primero").toBe(1);
  });
  return enCurso as Promise<Resultado<T>>;
}

describe("progresivas futuras y cambios de progresivas en paralelo (contrato 6.3.1 a 6.3.4)", () => {
  const cambioDe = (tramo: { tramoId: string; kmDesde: number; kmHasta: number }, extra: Record<string, unknown>) => ({
    tramoId: tramo.tramoId,
    kmDesde: tramo.kmDesde,
    kmHasta: tramo.kmHasta - 1,
    acto: "Nota AC 21/2026",
    actoFecha: "2026-03-01",
    ...extra,
  });

  async function nadaDelPedido(tramoId: string) {
    const { rows } = await sql<{ tramos: number; auditorias: number; eventos: number }>`
      select (select count(*)::int from red_ferroviaria.tramos_de_pedidos_de_desafectacion
               where tramo_id = ${tramoId}::bigint) as tramos,
             (select count(*)::int from auditoria.registro r
               where r.accion = 'pedir-desafectacion' and r.despues->'tramoIds' ? ${tramoId}) as auditorias,
             (select count(*)::int from eventos.outbox o
               where o.tipo = 'red-ferroviaria.desafectacion-pedida' and o.datos->'tramoIds' ? ${tramoId}) as eventos`.execute(
      base.db,
    );
    return rows[0];
  }

  it("REQ-RED-032: un tramo con una versión de progresivas que empieza después del día del pedido se rechaza con tramo-con-progresivas-futuras y no deja pedido, auditoría ni evento", async () => {
    const tramo = await tramoNuevo();
    // El 1 de marzo la AC ordenó progresivas nuevas desde el 23 de marzo; el pedido es del 2 de marzo.
    await cambiarProgresivas(base.db, cambioDe(tramo, { vigenteDesde: "2026-03-23" }), ACTOR, relojDel("2026-03-01"));
    const error = await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03")));
    expect(error).toMatchObject({ codigo: "tramo-con-progresivas-futuras", estado: 422 });
    expect(error.message).toContain("2026-03-23");
    expect(await nadaDelPedido(tramo.tramoId)).toEqual({ tramos: 0, auditorias: 0, eventos: 0 });

    // Pedido desde el día en que rigen las progresivas nuevas, se acepta.
    const aceptado = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId], { pedidoEl: "2026-03-23" }),
      ACTOR,
      relojDel("2026-03-23"),
    );
    expect(aceptado.tramoIds).toEqual([tramo.tramoId]);
  });

  it("REQ-RED-032: con dos cambios de progresivas futuros encadenados, el rechazo indica la fecha del último y pedir desde esa fecha se acepta", async () => {
    const tramo = await tramoNuevo();
    // v2 desde el 23 de marzo (km desde a hasta-1) y v3 desde el 10 de abril (km desde a hasta-2); el pedido es del 2.
    await cambiarProgresivas(base.db, cambioDe(tramo, { vigenteDesde: "2026-03-23" }), ACTOR, relojDel("2026-03-01"));
    await cambiarProgresivas(
      base.db,
      cambioDe(tramo, { kmHasta: tramo.kmHasta - 2, actoFecha: "2026-03-02", vigenteDesde: "2026-04-10" }),
      ACTOR,
      relojDel("2026-03-02"),
    );
    const error = await errorDe(pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03")));
    expect(error).toMatchObject({ codigo: "tramo-con-progresivas-futuras", estado: 422 });
    expect(error.message).toContain("rigen desde el 2026-04-10");
    expect(error.message).toContain(`km ${tramo.kmDesde} a ${tramo.kmHasta - 2}`);
    expect(await nadaDelPedido(tramo.tramoId)).toEqual({ tramos: 0, auditorias: 0, eventos: 0 });

    // Pedido desde la fecha que indica el mensaje, se acepta.
    const aceptado = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId], { pedidoEl: "2026-04-10" }),
      ACTOR,
      relojDel("2026-04-10"),
    );
    expect(aceptado.tramoIds).toEqual([tramo.tramoId]);
  });

  it("REQ-RED-032: con cambiarProgresivas en paralelo, el pedido relee las versiones tras el lock y nunca da un tramo-sin-vigencia falso", async () => {
    // 1. El cambio llega primero, retroactivo al día del pedido: el pedido espera y se hace sobre la versión nueva.
    const retro = await tramoNuevo();
    const sobreLaNueva = await enOrden(
      (trx) =>
        cambiarProgresivas(
          trx,
          cambioDe(retro, { fundamento: "Relevamiento de la AC del 1 de marzo" }),
          ACTOR,
          relojDel("2026-03-03"),
        ),
      () => pedirDesafectacion(base.db, pedido([retro.tramoId]), ACTOR, relojDel("2026-03-03")),
    );
    expect(sobreLaNueva).toEqual({ valor: expect.objectContaining({ tramoIds: [retro.tramoId] }) });

    // 2. El cambio llega primero y rige después del día del pedido: el rechazo legítimo, con su código propio.
    const futuro = await tramoNuevo();
    const conFuturas = await enOrden(
      (trx) =>
        cambiarProgresivas(
          trx,
          cambioDe(futuro, { actoFecha: "2026-03-03", vigenteDesde: "2026-03-23" }),
          ACTOR,
          relojDel("2026-03-03"),
        ),
      () => pedirDesafectacion(base.db, pedido([futuro.tramoId]), ACTOR, relojDel("2026-03-03")),
    );
    expect(conFuturas).toEqual({
      error: expect.objectContaining({ codigo: "tramo-con-progresivas-futuras", estado: 422 }),
    });
    expect(await nadaDelPedido(futuro.tramoId)).toEqual({ tramos: 0, auditorias: 0, eventos: 0 });

    // 3. El pedido llega primero: el cambio espera y lo rechaza el 409 de cambiarProgresivas.
    const pedido1 = await tramoNuevo();
    const rechazado = await enOrden(
      (trx) => pedirDesafectacion(trx, pedido([pedido1.tramoId]), ACTOR, relojDel("2026-03-03")),
      () => cambiarProgresivas(base.db, cambioDe(pedido1, { actoFecha: "2026-03-03" }), ACTOR, relojDel("2026-03-03")),
    );
    expect(rechazado).toEqual({ error: expect.objectContaining({ codigo: "pedido-en-curso", estado: 409 }) });
  });
});

describe("responderPedidoDeDesafectacion", () => {
  it("REQ-RED-032: una desafectación aprobada cambia el alcance desde la fecha del acto, conserva la historia y deja de contarse en los totales y en la capa", async () => {
    const tramo = await tramoNuevo();
    const otro = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId, otro.tramoId]),
      ACTOR,
      relojDel("2026-03-03"),
    );
    const antes = (await kmConcesionadosALaFecha(base.db, { fecha: "2026-03-19", linea: "belgrano" }))[0];

    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "aprobado", acto: "Resolución MT 50/2026", actoFecha: "2026-03-20" },
      ACTOR,
      relojDel("2026-03-20"),
    );
    expect(respondido.respuesta).toEqual({
      resultado: "aprobado",
      acto: "Resolución MT 50/2026",
      actoFecha: "2026-03-20",
      fundamento: null,
      vigenteDesde: "2026-03-20",
    });

    // La historia se conserva: el día anterior al acto el tramo rige; desde el acto, no.
    const ids = (ts: { tramoId: string }[]) => ts.map((t) => t.tramoId);
    expect(ids(await tramosALaFecha(base.db, { fecha: "2026-03-19", ramal: "c" }))).toContain(tramo.tramoId);
    expect(ids(await tramosALaFecha(base.db, { fecha: "2026-03-20", ramal: "c" }))).not.toContain(tramo.tramoId);
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([
      expect.objectContaining({ vigenteDesde: "2026-01-01", vigenteHasta: "2026-03-20" }),
    ]);

    // Capa de la concesión: sale desde la fecha del acto.
    const enLaCapa = async (fecha: string) => {
      const capa = await capaDeLaConcesion(base.db, { fecha, linea: "belgrano" });
      return [...capa.features.map((f) => f.properties.tramoId), ...capa.sinGeometria.map((t) => t.tramoId)];
    };
    expect(await enLaCapa("2026-03-19")).toContain(tramo.tramoId);
    expect(await enLaCapa("2026-03-20")).not.toContain(tramo.tramoId);
    expect(await enLaCapa("2026-03-20")).not.toContain(otro.tramoId);

    // Totales: los km desafectados dejan de contarse desde esa fecha, no antes.
    const despues = (await kmConcesionadosALaFecha(base.db, { fecha: "2026-03-20", linea: "belgrano" }))[0];
    expect(antes?.km).toBeGreaterThanOrEqual(20);
    expect(despues?.km).toBe(Math.round(((antes?.km ?? 0) - 20) * 1000) / 1000);
    expect(despues?.tramos).toBe((antes?.tramos ?? 0) - 2);
    expect(await kmConcesionadosALaFecha(base.db, { fecha: "2026-03-19", linea: "belgrano" })).toEqual([antes]);

    // El cambio queda en `cambios` con su acto y autor (REQ-RED-033), y se publica por tramo.
    const { rows } = await sql<{ tipo: string; acto: string; autor: string }>`
      select tipo, acto, autor from red_ferroviaria.cambios where recurso = ${`tramo/${tramo.tramoId}`}`.execute(
      base.db,
    );
    expect(rows).toEqual([{ tipo: "desafectacion", acto: "Resolución MT 50/2026", autor: "usuario:bienes-1" }]);
    expect(
      await contar(
        "red-ferroviaria.tramo-desafectado",
        "tramoId",
        tramo.tramoId,
        `red-ferroviaria.tramo/${tramo.tramoId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 2 });
    expect(
      await contar(
        "red-ferroviaria.desafectacion-respondida",
        "pedidoId",
        pedidoId,
        `red-ferroviaria.pedido-de-desafectacion/${pedidoId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 2 });

    // Respondido, el reloj se detiene y el pedido no se responde dos veces.
    const leido = (await pedidosDeDesafectacion(base.db, { fecha: "2026-06-01" })).find((p) => p.pedidoId === pedidoId);
    expect(leido).toMatchObject({ estado: "aprobado", diasRestantes: null });
    expect(
      await errorDe(
        responderPedidoDeDesafectacion(
          base.db,
          { pedidoId, resultado: "rechazado", acto: "Nota 1", actoFecha: "2026-03-20" },
          ACTOR,
          relojDel("2026-03-20"),
        ),
      ),
    ).toMatchObject({ codigo: "pedido-respondido", estado: 409 });
  });

  it("REQ-RED-032: una respuesta denegatoria cierra el reloj sin cambiar el alcance", async () => {
    const tramo = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03"));
    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "rechazado", acto: "Nota MT 9/2026", actoFecha: "2026-03-10" },
      ACTOR,
      relojDel("2026-03-12"),
    );
    expect(respondido.respuesta).toMatchObject({ resultado: "rechazado", vigenteDesde: null });
    expect((await versionesDelTramo(base.db, { tramoId: tramo.tramoId }))[0]?.vigenteHasta).toBeNull();
    // Rechazado, el tramo puede volver a pedirse.
    await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId], { pedidoEl: "2026-03-12" }),
      ACTOR,
      relojDel("2026-03-12"),
    );
  });

  it("REQ-RED-032: la aprobación no vuelve a desafectar un tramo que el Concedente ya desafectó por su cuenta antes", async () => {
    const tramo = await tramoNuevo();
    const otro = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId, otro.tramoId]),
      ACTOR,
      relojDel("2026-03-03"),
    );
    await desafectarTramo(
      base.db,
      { tramoId: tramo.tramoId, acto: "Decreto 80/2026", actoFecha: "2026-03-10" },
      ACTOR,
      relojDel("2026-03-10"),
    );
    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "aprobado", acto: "Resolución MT 51/2026", actoFecha: "2026-03-20" },
      ACTOR,
      relojDel("2026-03-20"),
    );
    expect(respondido.respuesta?.resultado).toBe("aprobado");
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([
      expect.objectContaining({ vigenteHasta: "2026-03-10" }),
    ]);
    expect(await versionesDelTramo(base.db, { tramoId: otro.tramoId })).toEqual([
      expect.objectContaining({ vigenteHasta: "2026-03-20" }),
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from eventos.outbox
       where tipo = 'red-ferroviaria.tramo-desafectado' and datos->>'tramoId' = ${tramo.tramoId}`.execute(base.db);
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-RED-032: la aprobación se registra aunque el Concedente haya dado de baja el tramo por su cuenta desde una fecha posterior", async () => {
    const tramo = await tramoNuevo();
    const otro = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId, otro.tramoId]),
      ACTOR,
      relojDel("2026-03-03"),
    );
    // Mientras el pedido espera, el Concedente dispone por su cuenta la baja del tramo desde el 30 de abril.
    await desafectarTramo(
      base.db,
      { tramoId: tramo.tramoId, acto: "Decreto 81/2026", actoFecha: "2026-03-10", vigenteDesde: "2026-04-30" },
      ACTOR,
      relojDel("2026-03-10"),
    );
    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "aprobado", acto: "Resolución MT 52/2026", actoFecha: "2026-03-20" },
      ACTOR,
      relojDel("2026-03-20"),
    );
    expect(respondido.respuesta).toMatchObject({ resultado: "aprobado", vigenteDesde: "2026-03-20" });
    const leido = (await pedidosDeDesafectacion(base.db, { fecha: "2026-06-01" })).find((p) => p.pedidoId === pedidoId);
    expect(leido).toMatchObject({ estado: "aprobado", diasRestantes: null });
    // La baja de una versión se pone una sola vez: el tramo conserva la que dispuso el Concedente.
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([
      expect.objectContaining({ vigenteHasta: "2026-04-30" }),
    ]);
    expect(await versionesDelTramo(base.db, { tramoId: otro.tramoId })).toEqual([
      expect.objectContaining({ vigenteHasta: "2026-03-20" }),
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from eventos.outbox
       where tipo = 'red-ferroviaria.tramo-desafectado' and datos->>'tramoId' = ${tramo.tramoId}`.execute(base.db);
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-RED-032: la omisión de un tramo ya dado de baja queda explícita en la respuesta, en el evento y en la auditoría", async () => {
    const tramo = await tramoNuevo();
    const otro = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(
      base.db,
      pedido([tramo.tramoId, otro.tramoId]),
      ACTOR,
      relojDel("2026-03-03"),
    );
    await desafectarTramo(
      base.db,
      { tramoId: tramo.tramoId, acto: "Decreto 82/2026", actoFecha: "2026-03-10", vigenteDesde: "2026-04-30" },
      ACTOR,
      relojDel("2026-03-10"),
    );
    const respondido = await responderPedidoDeDesafectacion(
      base.db,
      { pedidoId, resultado: "aprobado", acto: "Resolución MT 53/2026", actoFecha: "2026-03-20" },
      ACTOR,
      relojDel("2026-03-20"),
    );
    const omitidos = [
      {
        tramoId: tramo.tramoId,
        bajaEl: "2026-04-30",
        acto: "Decreto 82/2026",
        detalle: `Tramo ${tramo.tramoId} ya dado de baja el 2026-04-30 (Decreto 82/2026): la aprobación no lo toca`,
      },
    ];
    expect(respondido.respuesta?.omitidos).toEqual(omitidos);

    const { rows: eventos } = await sql<{ datos: { respuesta: { omitidos?: unknown } } }>`
      select datos from eventos.outbox
       where tipo = 'red-ferroviaria.desafectacion-respondida' and datos->>'pedidoId' = ${pedidoId}`.execute(base.db);
    expect(eventos.map((e) => e.datos.respuesta.omitidos)).toEqual([omitidos]);
    const { rows: auditorias } = await sql<{ despues: { respuesta: { omitidos?: unknown } } }>`
      select despues from auditoria.registro
       where recurso = ${`red-ferroviaria.pedido-de-desafectacion/${pedidoId}`}
         and accion = 'responder-pedido-de-desafectacion'`.execute(base.db);
    expect(auditorias.map((a) => a.despues.respuesta.omitidos)).toEqual([omitidos]);
    // El alcance no cambia: la baja del Concedente ya rige.
    expect(await versionesDelTramo(base.db, { tramoId: tramo.tramoId })).toEqual([
      expect.objectContaining({ vigenteHasta: "2026-04-30" }),
    ]);
  });

  it("rechaza un pedido que no existe y una aprobación que rige antes de la versión vigente del tramo", async () => {
    expect(
      await errorDe(
        responderPedidoDeDesafectacion(
          base.db,
          { pedidoId: "999999", resultado: "aprobado", acto: "R 1", actoFecha: "2026-03-20" },
          ACTOR,
          relojDel("2026-03-20"),
        ),
      ),
    ).toMatchObject({ codigo: "no-encontrado", estado: 404 });

    const tramo = await tramoNuevo();
    const { pedidoId } = await pedirDesafectacion(base.db, pedido([tramo.tramoId]), ACTOR, relojDel("2026-03-03"));
    expect(
      await errorDe(
        responderPedidoDeDesafectacion(
          base.db,
          {
            pedidoId,
            resultado: "aprobado",
            acto: "R 1",
            actoFecha: "2026-03-20",
            vigenteDesde: "2025-12-01",
            fundamento: "Acto con efecto anterior",
          },
          ACTOR,
          relojDel("2026-03-20"),
        ),
      ),
    ).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    // No quedó respondido.
    const leido = (await pedidosDeDesafectacion(base.db, { fecha: "2026-03-20" })).find((p) => p.pedidoId === pedidoId);
    expect(leido?.estado).toBe("en-curso");
  });
});

describe("desafectarTramo (contrato 6.3.6 y 6.3.7: por acto del Concedente, sin pedido)", () => {
  it("REQ-RED-032: la desafectación por acto rige desde la fecha del acto; una retroactiva exige fundamento y queda marcada", async () => {
    const tramo = await tramoNuevo();
    expect(
      await errorDe(
        desafectarTramo(
          base.db,
          { tramoId: tramo.tramoId, acto: "Decreto 77/2026", actoFecha: "2026-04-01" },
          ACTOR,
          relojDel("2026-04-10"),
        ),
      ),
    ).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    const desafectado = await desafectarTramo(
      base.db,
      {
        tramoId: tramo.tramoId,
        acto: "Decreto 77/2026",
        actoFecha: "2026-04-01",
        fundamento: "Transferencia de dominio por Ley 19.076",
      },
      ACTOR,
      relojDel("2026-04-10"),
    );
    expect(desafectado).toMatchObject({
      tramoId: tramo.tramoId,
      vigenteHasta: "2026-04-01",
      pedidoId: null,
      cambio: { acto: "Decreto 77/2026", retroactivo: true, autor: "usuario:bienes-1" },
    });
    // Un tramo ya desafectado no se desafecta otra vez.
    expect(
      await errorDe(
        desafectarTramo(
          base.db,
          { tramoId: tramo.tramoId, acto: "Decreto 78/2026", actoFecha: "2026-04-10" },
          ACTOR,
          relojDel("2026-04-10"),
        ),
      ),
    ).toMatchObject({ codigo: "tramo-sin-vigencia", estado: 422 });
  });
});

describe("afectarTramo", () => {
  it("REQ-RED-032: una afectación aprobada suma el tramo al alcance desde la fecha del acto, con su origen y su cambio", async () => {
    const kmDesde = 500;
    const afectado = await afectarTramo(
      base.db,
      { ramal: "c", kmDesde, kmHasta: kmDesde + 4, acto: "Resolución MT 60/2026", actoFecha: "2026-05-04" },
      ACTOR,
      relojDel("2026-05-04"),
    );
    expect(afectado).toMatchObject({
      linea: "belgrano",
      ramal: "c",
      origen: { tipo: "acto-de-afectacion", acto: "Resolución MT 60/2026", fecha: "2026-05-04" },
      vigenteDesde: "2026-05-04",
      vigenteHasta: null,
      cambio: { acto: "Resolución MT 60/2026", retroactivo: false },
    });
    const ids = async (fecha: string) => (await tramosALaFecha(base.db, { fecha, ramal: "c" })).map((t) => t.tramoId);
    expect(await ids("2026-05-03")).not.toContain(afectado.tramoId);
    expect(await ids("2026-05-04")).toContain(afectado.tramoId);
    const antes = (await kmConcesionadosALaFecha(base.db, { fecha: "2026-05-03", linea: "belgrano" }))[0]?.km ?? 0;
    const despues = (await kmConcesionadosALaFecha(base.db, { fecha: "2026-05-04", linea: "belgrano" }))[0]?.km ?? 0;
    expect(Math.round((despues - antes) * 1000)).toBe(4000);

    const { rows } = await sql<{ tipo: string }>`
      select tipo from red_ferroviaria.cambios where recurso = ${`tramo/${afectado.tramoId}`}`.execute(base.db);
    expect(rows).toEqual([{ tipo: "afectacion" }]);
    expect(
      await contar(
        "red-ferroviaria.tramo-registrado",
        "tramoId",
        afectado.tramoId,
        `red-ferroviaria.tramo/${afectado.tramoId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("rechaza una afectación sin acto o superpuesta con un tramo vigente", async () => {
    expect(
      await errorDe(afectarTramo(base.db, { ramal: "c", kmDesde: 600, kmHasta: 601 }, ACTOR, relojDel("2026-05-04"))),
    ).toMatchObject({ codigo: "cambio-invalido", estado: 422 });
    const tramo = await tramoNuevo();
    expect(
      await errorDe(
        afectarTramo(
          base.db,
          { ramal: "c", kmDesde: tramo.kmDesde, kmHasta: tramo.kmHasta, acto: "R 2", actoFecha: "2026-05-04" },
          ACTOR,
          relojDel("2026-05-04"),
        ),
      ),
    ).toMatchObject({ codigo: "tramo-superpuesto", estado: 409 });
  });
});

describe("orden de bloqueo de los tramos (PostgreSQL, «Deadlocks», 13.3.4)", () => {
  it("REQ-RED-032: bloquearTramosEnOrden pide los locks de los tramos en orden ascendente de id numérico, no en el de entrada ni como texto", async () => {
    // Las sentencias que llegan a la base, en el orden en que se emiten, con sus parámetros.
    const sentencias: { sql: string; parametros: readonly unknown[] }[] = [];
    // Sin destroy(): el pool es el de la base de prueba y lo cierra `base.cerrar()`.
    const conRegistro = new Kysely<TablasDeRedFerroviaria>({
      dialect: new PostgresDialect({ pool: base.pool }),
      log: (evento) => {
        if (evento.level === "query") {
          sentencias.push({ sql: evento.query.sql, parametros: evento.query.parameters });
        }
      },
    });
    const bloqueadas = await conRegistro.transaction().execute((trx) => bloquearTramosEnOrden(trx, ["10", "9", "2"]));

    // El id de tramo de cada `for update`, incluidas las relecturas de las versiones bloqueadas.
    const ids = sentencias
      .filter((s) => /\bfor update\b/i.test(s.sql))
      .map((s) => {
        const posicion = /t\.tramo_id = \$(\d+)/.exec(s.sql)?.[1];
        expect(posicion, `sentencia sin tramo: ${s.sql}`).toBeDefined();
        return String(s.parametros[Number(posicion) - 1]);
      });
    // Cada tramo se bloquea al menos dos veces (el lock y la relectura).
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < ids.length; i++) {
      expect(BigInt(ids[i] as string) >= BigInt(ids[i - 1] as string), `${ids.join(", ")} decrece`).toBe(true);
    }
    expect(ids.filter((id, i) => i === 0 || id !== ids[i - 1])).toEqual(["2", "9", "10"]);
    expect([...bloqueadas.keys()]).toEqual(["2", "9", "10"]);
  });

  it("REQ-RED-032: dos pedidos con los mismos tramos en distinto orden no se interbloquean: el segundo espera y termina con pedido-en-curso, nunca con 40P01", async () => {
    // Ids de distinta cantidad de dígitos (por ejemplo 99 y 100): el siguiente id de la tabla queda justo antes de una
    // potencia de 10, así un orden de texto pondría al mayor primero.
    const { rows } = await sql<{ maximo: string }>`
      select coalesce(max(id), 0)::text as maximo from red_ferroviaria.tramos`.execute(base.db);
    const maximo = Number((rows[0] as { maximo: string }).maximo);
    const potencia = 10 ** String(maximo + 1).length;
    await sql`select setval(pg_get_serial_sequence('red_ferroviaria.tramos', 'id'), ${potencia - 2})`.execute(base.db);
    const a = await tramoNuevo();
    const b = await tramoNuevo();
    expect([a.tramoId, b.tramoId]).toEqual([String(potencia - 1), String(potencia)]);

    const segundo = await enOrden(
      (trx) => pedirDesafectacion(trx, pedido([a.tramoId, b.tramoId]), ACTOR, relojDel("2026-03-03")),
      () => pedirDesafectacion(base.db, pedido([b.tramoId, a.tramoId]), ACTOR, relojDel("2026-03-03")),
    );
    expect(segundo).not.toEqual({ error: expect.objectContaining({ code: "40P01" }) });
    expect(segundo).toEqual({ error: expect.objectContaining({ codigo: "pedido-en-curso", estado: 409 }) });
    const { rows: pedidos } = await sql<{ n: number }>`
      select count(distinct pedido_id)::int as n from red_ferroviaria.tramos_de_pedidos_de_desafectacion
       where tramo_id in (${a.tramoId}::bigint, ${b.tramoId}::bigint)`.execute(base.db);
    expect(pedidos[0]).toEqual({ n: 1 });
  });
});
