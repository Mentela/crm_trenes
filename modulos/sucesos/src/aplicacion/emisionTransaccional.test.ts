// Emisión transaccional del estado de situación (T1-144; REQ-SUC-034): el informe nuevo queda registrado, auditado y
// publicado en una sola transacción, o nada de eso. Contra PostgreSQL real (ADR 0006), con su propia base. Con un doble
// de `Informes` que cumple el contrato de `src/aplicacion/informes.ts` (registra la fila en una tabla de prueba dentro
// de la transacción y llama a `alRegistrar`) y con el @crm/informes real, que todavía no lo cumple (MinIO real).
// Las fallas de la auditoría y del outbox se provocan con triggers de prueba que solo rechazan un corte dado.
import { createHash } from "node:crypto";
import { enTransaccion, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import type { EmisionTransaccional } from "./informes.ts";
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
 * `alRegistrar` en la misma transacción, solo si el informe es nuevo.
 */
function dobleQueCumple(): EmisionTransaccional & { llamadas: number } {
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
      const { rows } = await sql<{ id: string }>`select id from sucesos.informes_del_doble
        where empresa = ${empresa} and corte = ${corte} and huella_datos = ${huellaDatos}`.execute(entorno.db);
      const existente = rows[0];
      if (existente) return { ...informeDe(existente.id), nuevo: false, registradoEnTransaccion: true };
      const informe = informeDe(nuevoId("inf"));
      await enTransaccion(entorno.db, async (trx) => {
        await sql`insert into sucesos.informes_del_doble (id, empresa, linea, corte, huella_datos)
          values (${informe.id}, ${empresa}, ${linea}, ${corte}, ${huellaDatos})`.execute(trx);
        doble.llamadas++;
        await alRegistrar?.(trx, informe);
      });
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

const emitir = (usuario: Usuario, corte: string, informes?: EmisionTransaccional) =>
  emitirEstadoDeSituacion(entorno.dependencias, usuario, { linea: "belgrano", corte }, informes);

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
});

describe("con el @crm/informes de hoy, que no cumple el contrato", () => {
  it("REQ-SUC-034: cada emisión nueva se audita y publica una vez, después de registrarse; la repetida no", async () => {
    const empresa = "emp-emision-respaldo";
    const usuario = concesionarioDe(empresa);
    const corte = "2027-08-09T21:00:00-03:00";

    const primero = await emitir(usuario, corte);
    const segundo = await emitir(usuario, corte);
    const otroCorte = await emitir(usuario, "2027-08-09T22:00:00-03:00");

    expect(primero.nuevo).toBe(true);
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect(otroCorte.nuevo).toBe(true);
    for (const { id } of [primero, otroCorte]) {
      expect((await entorno.auditados(`sucesos.estado-de-situacion/${id}`)).map((a) => a.accion)).toEqual(["emitir"]);
      expect(await entorno.eventos(EMITIDO, "informeId", id)).toHaveLength(1);
    }
    expect(await entorno.eventos(EMITIDO, "empresaId", empresa)).toHaveLength(2);
  });
});
