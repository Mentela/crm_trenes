// Emisión transaccional del estado de situación (T1-144; REQ-SUC-034): el informe nuevo queda registrado, auditado y
// publicado en una sola transacción, o nada de eso. Contra PostgreSQL real (ADR 0006), con su propia base. Con un doble
// de `Informes` que cumple el contrato de `src/aplicacion/informes.ts` (registra la fila en una tabla de prueba dentro
// de la transacción y llama a `alRegistrar`) y con el @crm/informes real (MinIO real) envuelto para ocultar el contrato
// (descarta `alRegistrar` y `registradoEnTransaccion`): así el respaldo de `emitirConRegistro` se prueba con el real
// antes y después de que T1-143 lo haga cumplir el contrato, que si no dejaría de pasar por ese camino (T1-337). Desde
// T1-143 el real cumple el contrato, y ese camino se prueba con el real completo, sin envolver (T1-338).
// Las fallas de la auditoría y del outbox se provocan con triggers de prueba que solo rechazan un corte dado.
import { createHash } from "node:crypto";
import { enTransaccion, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { crearInformes, crearRegistroDePlantillas } from "@crm/informes";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import { estadoDeSituacionV1 } from "../dominio/plantillaDeEstadoDeSituacion.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import type { AlRegistrar, EmisionTransaccional } from "./informes.ts";
import { emitirEstadoDeSituacion } from "./tablero.ts";

let entorno: Entorno;

// Martes 10 de agosto de 2027, mediodía.
const HOY = "2027-08-10T12:00:00-03:00";
const EMITIDO = EVENTOS_DE_SUCESOS.estadoDeSituacionEmitido.tipo;
const iso = (fecha: string) => new Date(fecha).toISOString();

// Cortes que los triggers de prueba rechazan: uno en la auditoría y otro en el outbox.
const CORTE_SIN_AUDITORIA = "2027-08-09T06:00:00-03:00";
const CORTE_SIN_EVENTO = "2027-08-09T07:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
  await sql`create table sucesos.informes_del_doble (
    id text primary key,
    empresa text not null,
    linea text,
    corte timestamptz not null,
    huella_datos text not null,
    unique (empresa, corte, huella_datos))`.execute(entorno.db);
  await sql`create function sucesos.rechazar_corte_de_prueba() returns trigger language plpgsql as $$
    begin
      raise exception 'falla de prueba: %', tg_table_name;
    end $$`.execute(entorno.db);
  await sql`create trigger rechazar_auditoria_de_prueba before insert on auditoria.registro for each row
    when (new.despues->>'corte' = ${sql.lit(iso(CORTE_SIN_AUDITORIA))})
    execute function sucesos.rechazar_corte_de_prueba()`.execute(entorno.db);
  await sql`create trigger rechazar_evento_de_prueba before insert on eventos.outbox for each row
    when (new.datos->>'corte' = ${sql.lit(iso(CORTE_SIN_EVENTO))})
    execute function sucesos.rechazar_corte_de_prueba()`.execute(entorno.db);
});

afterAll(() => entorno?.cerrar());

/**
 * Un `Informes` que cumple el contrato sobre la base real: no genera ni sube un PDF, pero registra la fila y llama a
 * `alRegistrar` en la misma transacción, solo si el informe es nuevo; también el que pierde la carrera con otro idéntico
 * devuelve `nuevo: false` (el insert con `on conflict do nothing` lo decide en la transacción, no un select previo).
 */
function dobleQueCumple(
  opciones: {
    /** Dentro de la transacción, con la fila insertada y antes de `alRegistrar` (para sostener la carrera). */
    antesDeAlRegistrar?: () => Promise<void>;
    /** Dentro de la transacción, después de `alRegistrar` (para hacerla fallar ahí). */
    despuesDeAlRegistrar?: (trx: Parameters<AlRegistrar>[0]) => Promise<void>;
  } = {},
): EmisionTransaccional & { llamadas: number } {
  const doble = {
    llamadas: 0,
    async emitir({ empresa, linea = null, plantilla, version = 1, corte, datos, alRegistrar }) {
      const huellaDatos = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
      const informeDe = (id: string) => ({
        id,
        empresa,
        linea,
        plantilla,
        version,
        corte,
        huella: createHash("sha256").update(`pdf:${huellaDatos}`).digest("hex"),
        huellaDatos,
        archivo: { clave: `informes/${plantilla}/v${version}/${id}.pdf`, version: "1" },
        tamano: 1,
        emitidoEn: new Date(HOY),
      });
      // El insert decide si es nuevo, dentro de la transacción: con dos emisiones idénticas a la vez, la segunda espera
      // el índice único y no inserta (punto 4 del contrato), en vez de fallar con 23505.
      const informe = informeDe(nuevoId("inf"));
      const nuevo = await enTransaccion(entorno.db, async (trx) => {
        const { rows } = await sql<{ id: string }>`insert into sucesos.informes_del_doble
          (id, empresa, linea, corte, huella_datos) values (${informe.id}, ${empresa}, ${linea}, ${corte}, ${huellaDatos})
          on conflict (empresa, corte, huella_datos) do nothing returning id`.execute(trx);
        if (rows.length === 0) return false;
        await opciones.antesDeAlRegistrar?.();
        doble.llamadas++;
        await alRegistrar?.(trx, informe);
        await opciones.despuesDeAlRegistrar?.(trx);
        return true;
      });
      if (!nuevo) {
        const { rows } = await sql<{ id: string }>`select id from sucesos.informes_del_doble
          where empresa = ${empresa} and corte = ${corte} and huella_datos = ${huellaDatos}`.execute(entorno.db);
        return { ...informeDe((rows[0] as { id: string }).id), nuevo: false, registradoEnTransaccion: true };
      }
      return { ...informe, nuevo: true, registradoEnTransaccion: true };
    },
  } satisfies EmisionTransaccional & { llamadas: number };
  return doble;
}

const registradosDelDoble = async (empresa: string) =>
  (await sql<{ id: string }>`select id from sucesos.informes_del_doble where empresa = ${empresa}`.execute(entorno.db))
    .rows;

/** Las auditorías de emisiones de estados de situación de un corte (el recurso lleva el id, que no se conoce si falló). */
const auditoriasDelCorte = async (corte: string) =>
  (
    await sql<{ recurso: string }>`select recurso from auditoria.registro
      where recurso like 'sucesos.estado-de-situacion/%' and despues->>'corte' = ${iso(corte)}`.execute(entorno.db)
  ).rows;

/** Espera a que otra conexión de esta base quede esperando un bloqueo (la emisión que pierde la carrera). */
async function hastaQueOtraEspereUnBloqueo() {
  for (let intento = 0; intento < 200; intento++) {
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`.execute(entorno.db);
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((listo) => setTimeout(listo, 25));
  }
  throw new Error("la otra emisión nunca esperó el bloqueo");
}

const emitir = (usuario: Usuario, corte: string, informes?: EmisionTransaccional) =>
  emitirEstadoDeSituacion(entorno.dependencias, usuario, { linea: "belgrano", corte }, informes);

/** El @crm/informes real completo, armado como lo arma `tablero.ts`. */
function real(): EmisionTransaccional {
  const { db, almacen, reloj } = entorno.dependencias;
  if (!almacen) throw new Error("el entorno de este test se prepara con almacén");
  return crearInformes({
    db,
    almacen,
    plantillas: crearRegistroDePlantillas([estadoDeSituacionV1]),
    ...(reloj ? { reloj } : {}),
  });
}

/**
 * El @crm/informes real con el contrato oculto: el mismo objeto, con un `emitir` que descarta `alRegistrar` y no
 * devuelve `registradoEnTransaccion`. Así `emitirConRegistro` siempre toma el respaldo, cumpla o no el real el contrato
 * (T1-143).
 */
function realSinContrato(): EmisionTransaccional {
  const informes = real();
  return {
    ...informes,
    emitir: ({ alRegistrar: _ignorado, ...entrada }) =>
      informes.emitir(entrada).then(({ registradoEnTransaccion: _ignorado, ...resto }) => resto),
  };
}

describe("con una emisión que cumple el contrato", () => {
  it("REQ-SUC-034: el informe nuevo queda registrado, auditado y publicado una sola vez, aunque se emita dos veces el mismo corte", async () => {
    const empresa = "emp-emision-atomica";
    const usuario = concesionarioDe(empresa);
    const doble = dobleQueCumple();
    const corte = "2027-08-09T20:00:00-03:00";

    const primero = await emitir(usuario, corte, doble);
    const segundo = await emitir(usuario, corte, doble);

    expect(primero).toMatchObject({ linea: "belgrano", corte: iso(corte), nuevo: true });
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect(doble.llamadas).toBe(1);
    expect(await registradosDelDoble(empresa)).toEqual([{ id: primero.id }]);
    expect((await entorno.auditados(`sucesos.estado-de-situacion/${primero.id}`)).map((a) => a.accion)).toEqual([
      "emitir",
    ]);
    expect(await entorno.eventos(EMITIDO, "informeId", primero.id)).toEqual([
      {
        informeId: primero.id,
        empresaId: empresa,
        linea: "belgrano",
        corte: iso(corte),
        plantilla: "estado-de-situacion-de-sucesos",
        version: 1,
        huella: primero.huella,
        huellaDatos: primero.huellaDatos,
        emitidoEn: iso(HOY),
      },
    ]);
  });

  it("REQ-SUC-034: si la auditoría falla, no queda el informe registrado ni su auditoría ni su evento, y el error se propaga", async () => {
    const empresa = "emp-emision-sin-auditoria";
    await expect(emitir(concesionarioDe(empresa), CORTE_SIN_AUDITORIA, dobleQueCumple())).rejects.toThrow(
      /falla de prueba: registro/,
    );
    expect(await registradosDelDoble(empresa)).toEqual([]);
    expect(await auditoriasDelCorte(CORTE_SIN_AUDITORIA)).toEqual([]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);
  });

  it("REQ-SUC-034: si la publicación del evento falla, no queda el informe registrado ni su auditoría ni su evento", async () => {
    const empresa = "emp-emision-sin-evento";
    await expect(emitir(concesionarioDe(empresa), CORTE_SIN_EVENTO, dobleQueCumple())).rejects.toThrow(
      /falla de prueba: outbox/,
    );
    expect(await registradosDelDoble(empresa)).toEqual([]);
    expect(await auditoriasDelCorte(CORTE_SIN_EVENTO)).toEqual([]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);
  });
  it("REQ-SUC-034: de dos emisiones idénticas a la vez, la que pierde la carrera devuelve nuevo: false sin registrar, auditar ni publicar otra vez", async () => {
    const empresa = "emp-emision-carrera";
    const usuario = concesionarioDe(empresa);
    const corte = "2027-08-09T19:00:00-03:00";
    // La primera en insertar retiene su transacción hasta que la otra quede esperando el índice único.
    const doble = dobleQueCumple({ antesDeAlRegistrar: () => hastaQueOtraEspereUnBloqueo() });

    const [a, b] = await Promise.all([emitir(usuario, corte, doble), emitir(usuario, corte, doble)]);

    const [ganadora, perdedora] = a.nuevo ? [a, b] : [b, a];
    expect(ganadora.nuevo).toBe(true);
    expect(perdedora).toEqual({ ...ganadora, nuevo: false });
    expect(doble.llamadas).toBe(1);
    expect(await registradosDelDoble(empresa)).toEqual([{ id: ganadora.id }]);
    expect((await entorno.auditados(`sucesos.estado-de-situacion/${ganadora.id}`)).map((x) => x.accion)).toEqual([
      "emitir",
    ]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toHaveLength(1);
  });

  it("REQ-SUC-034: si la transacción falla después de auditar y publicar, no queda el informe registrado ni su auditoría ni su evento", async () => {
    const empresa = "emp-emision-falla-al-final";
    const corte = "2027-08-09T18:00:00-03:00";
    // Lo que falle en la transacción de `emitir` después de `alRegistrar` (p. ej. al confirmar) deshace también lo
    // que `alRegistrar` escribió: la auditoría y el evento van en esa misma transacción, no en una propia.
    const doble = dobleQueCumple({
      despuesDeAlRegistrar: (trx) => sql`select 1 / 0`.execute(trx).then(() => undefined),
    });
    await expect(emitir(concesionarioDe(empresa), corte, doble)).rejects.toThrow(/division by zero/);
    expect(doble.llamadas).toBe(1);
    expect(await registradosDelDoble(empresa)).toEqual([]);
    expect(await auditoriasDelCorte(corte)).toEqual([]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);
  });
});

describe("con el @crm/informes real, que cumple el contrato", () => {
  const emitidosPorElReal = async (empresa: string) =>
    (await sql<{ id: string }>`select id from informes.emitidos where empresa = ${empresa}`.execute(entorno.db)).rows;

  // Sin inyectar nada: el `Informes` es el que arma `tablero.ts`, el mismo que usa la aplicación.
  it.each([
    { falla: "la auditoría", tabla: "auditoria.registro", columna: "despues", corte: "2027-08-09T15:00:00-03:00" },
    { falla: "la publicación", tabla: "eventos.outbox", columna: "datos", corte: "2027-08-09T14:00:00-03:00" },
  ])(
    "REQ-SUC-034: con el real, si falla $falla no queda el informe ni su auditoría ni su evento, y la reemisión es nueva y se audita y publica una vez",
    async ({ tabla, columna, corte }) => {
      const empresa = `emp-emision-real-${columna}`;
      const usuario = concesionarioDe(empresa);
      await sql`create trigger rechazar_en_el_real before insert on ${sql.table(tabla)} for each row
        when (new.${sql.ref(columna)}->>'corte' = ${sql.lit(iso(corte))})
        execute function sucesos.rechazar_corte_de_prueba()`.execute(entorno.db);

      await expect(emitir(usuario, corte)).rejects.toThrow(`falla de prueba: ${tabla.split(".")[1]}`);
      expect(await emitidosPorElReal(empresa)).toEqual([]);
      expect(await auditoriasDelCorte(corte)).toEqual([]);
      expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);

      await sql`drop trigger rechazar_en_el_real on ${sql.table(tabla)}`.execute(entorno.db);
      const reemision = await emitir(usuario, corte);

      expect(reemision).toMatchObject({ linea: "belgrano", corte: iso(corte), nuevo: true });
      expect(await emitidosPorElReal(empresa)).toEqual([{ id: reemision.id }]);
      expect(await auditoriasDelCorte(corte)).toEqual([{ recurso: `sucesos.estado-de-situacion/${reemision.id}` }]);
      expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([
        expect.objectContaining({ informeId: reemision.id, corte: iso(corte) }),
      ]);
    },
  );

  it("REQ-SUC-034: con el real, la emisión nueva se registra en la transacción que la audita y publica; la repetida no es nueva ni vuelve a auditar o publicar", async () => {
    const empresa = "emp-emision-real-repetida";
    const usuario = concesionarioDe(empresa);
    const corte = "2027-08-09T13:00:00-03:00";
    const informes = real();
    // Solo observa lo que devuelve el real (`emitirEstadoDeSituacion` no expone la marca): no cambia lo que recibe ni
    // lo que hace.
    const emisiones = vi.spyOn(informes, "emitir");

    const primero = await emitir(usuario, corte, informes);
    const segundo = await emitir(usuario, corte, informes);

    expect(primero.nuevo).toBe(true);
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect(emisiones.mock.settledResults.map((r) => r.value)).toEqual([
      expect.objectContaining({ id: primero.id, nuevo: true, registradoEnTransaccion: true }),
      expect.objectContaining({ id: primero.id, nuevo: false, registradoEnTransaccion: true }),
    ]);
    expect(await emitidosPorElReal(empresa)).toEqual([{ id: primero.id }]);
    expect(await auditoriasDelCorte(corte)).toEqual([{ recurso: `sucesos.estado-de-situacion/${primero.id}` }]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toHaveLength(1);
  });
});

describe("quién emite", () => {
  it("REQ-SUC-034: quien puede leer la línea pero no escribir (la CNRT) no emite: 403, sin registrar, auditar ni publicar", async () => {
    const empresa = "emp-emision-solo-lectura";
    const cnrt: Usuario = { ...concesionarioDe(empresa), id: "u-cnrt", roles: ["cnrt"] };
    const doble = dobleQueCumple();
    const corte = "2027-08-09T17:00:00-03:00";

    await expect(emitir(cnrt, corte, doble)).rejects.toMatchObject({ estado: 403 });
    expect(doble.llamadas).toBe(0);
    expect(await registradosDelDoble(empresa)).toEqual([]);
    expect(await auditoriasDelCorte(corte)).toEqual([]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);
  });
});

describe("con el @crm/informes de hoy, que no cumple el contrato", () => {
  it("REQ-SUC-034: cada emisión nueva se audita y publica una vez, después de registrarse; la repetida no", async () => {
    const empresa = "emp-emision-respaldo";
    const usuario = concesionarioDe(empresa);
    const corte = "2027-08-09T21:00:00-03:00";

    const primero = await emitir(usuario, corte, realSinContrato());
    const segundo = await emitir(usuario, corte, realSinContrato());
    const otroCorte = await emitir(usuario, "2027-08-09T22:00:00-03:00", realSinContrato());

    expect(primero.nuevo).toBe(true);
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect(otroCorte.nuevo).toBe(true);
    for (const { id } of [primero, otroCorte]) {
      expect((await entorno.auditados(`sucesos.estado-de-situacion/${id}`)).map((a) => a.accion)).toEqual(["emitir"]);
      expect(await entorno.eventos(EMITIDO, "informeId", id)).toHaveLength(1);
    }
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toHaveLength(2);
  });

  it("REQ-SUC-034: si auditar o publicar falla después de registrar, la reemisión del mismo corte audita y publica una sola vez", async () => {
    const empresa = "emp-emision-respaldo-reparado";
    const usuario = concesionarioDe(empresa);
    const corte = "2027-08-09T16:00:00-03:00";
    await sql`create trigger rechazar_auditoria_a_reparar before insert on auditoria.registro for each row
      when (new.despues->>'corte' = ${sql.lit(iso(corte))})
      execute function sucesos.rechazar_corte_de_prueba()`.execute(entorno.db);

    // El informe queda registrado en @crm/informes, pero la auditoría y el evento no.
    await expect(emitir(usuario, corte, realSinContrato())).rejects.toThrow(/falla de prueba: registro/);
    expect(await auditoriasDelCorte(corte)).toEqual([]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([]);

    await sql`drop trigger rechazar_auditoria_a_reparar on auditoria.registro`.execute(entorno.db);
    const reintento = await emitir(usuario, corte, realSinContrato());
    const otraVez = await emitir(usuario, corte, realSinContrato());

    expect(reintento.nuevo).toBe(false);
    expect(otraVez).toEqual(reintento);
    expect((await entorno.auditados(`sucesos.estado-de-situacion/${reintento.id}`)).map((a) => a.accion)).toEqual([
      "emitir",
    ]);
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toEqual([
      expect.objectContaining({ informeId: reintento.id, corte: iso(corte) }),
    ]);
  });
});
