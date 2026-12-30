// La toma de posesión de cada línea en la base (T2-87; REQ-TRA-001; ADR 0006): lo que rige sale de un pedido confirmado
// por otra persona, sin importar quién escriba; nada se borra y el historial no se cambia. Con `crm_app`.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesTrafico]);
});
afterAll(() => base?.cerrar());

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ptp = (n: number) => `ptp_${uuid(n)}`;
const tdp = (n: number) => `tdp_${uuid(n)}`;
const EN = "2027-03-02T12:00:00Z";
const INSTANTE = "2027-03-01T13:30:00Z";

const fila = (tabla: string, valores: Record<string, unknown>) =>
  base.poolApp.query(
    `insert into trafico.${tabla} (${Object.keys(valores).join(", ")})
     values (${Object.keys(valores).map((_, i) => `$${i + 1}`)})`,
    Object.values(valores),
  );
const pedido = (n: number, linea: string, cambios = {}) =>
  fila("pedidos_de_toma_de_posesion", {
    id: ptp(n),
    empresa_id: "concesionaria",
    linea,
    version: 1,
    fecha_del_acta: "2027-03-01",
    referencia_del_acta: "Acta 1",
    toma_de_posesion: INSTANTE,
    respaldo: "Nota 1",
    cargado_por: "usuario:ana",
    cargado_en: EN,
    ...cambios,
  });
const toma = (n: number, linea: string, cambios = {}) =>
  fila("tomas_de_posesion", {
    id: tdp(n),
    empresa_id: "concesionaria",
    linea,
    version: 1,
    fecha_del_acta: "2027-03-01",
    referencia_del_acta: "Acta 1",
    toma_de_posesion: INSTANTE,
    respaldo: "Nota 1",
    pedido_id: ptp(n),
    cargada_por: "usuario:ana",
    confirmada_por: "usuario:eva",
    confirmada_en: EN,
    ...cambios,
  });
const confirmar = (n: number, quien = "usuario:eva") =>
  base.poolApp.query(
    `update trafico.pedidos_de_toma_de_posesion set estado = 'confirmado', respondido_por = $2, respondido_en = $3
      where id = $1`,
    [ptp(n), quien, EN],
  );
/** Varias sentencias en una transacción de `crm_app`. */
async function enUna(...sentencias: string[]) {
  const c = await base.poolApp.connect();
  try {
    await c.query("begin");
    for (const s of sentencias) await c.query(s);
    await c.query("commit");
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}
const SQL_CONFIRMAR = (n: number) =>
  `update trafico.pedidos_de_toma_de_posesion set estado = 'confirmado', respondido_por = 'usuario:eva', respondido_en = '${EN}' where id = '${ptp(n)}'`;
const SQL_TOMA = (n: number, linea: string, instante = INSTANTE) =>
  `insert into trafico.tomas_de_posesion values ('${tdp(n)}', 'concesionaria', '${linea}', 1, '2027-03-01', 'Acta 1', '${instante}', 'Nota 1', '${ptp(n)}', 'usuario:ana', 'usuario:eva', '${EN}')`;

describe("la toma de posesión en la base", () => {
  it("REQ-TRA-001: nace pendiente, del día argentino del acta, con respaldo, y un cambio lleva motivo", async () => {
    for (const cambios of [
      { estado: "confirmado", respondido_por: "usuario:eva", respondido_en: EN },
      { toma_de_posesion: "2027-03-02T03:00:00Z" },
      { toma_de_posesion: "2027-03-01T02:59:00Z" },
      { respaldo: " " },
      { version: 2 },
      { linea: "roca" },
      // Todavía no pasó cuando se carga (T2-05).
      { cargado_en: "2027-03-01T13:29:59Z" },
    ]) {
      await expect(pedido(1, "belgrano", cambios), JSON.stringify(cambios)).rejects.toMatchObject({ code: "23514" });
    }
    await pedido(1, "belgrano", { toma_de_posesion: "2027-03-02T02:59:00Z" });
    // Una sola pendiente por línea.
    await expect(pedido(2, "belgrano")).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-TRA-001: la aceptación va con motivo, los números van los cuatro o ninguno, y lo pedido no cambia al responderlo (T2-102)", async () => {
    const numeros = { trenes_a_propia: 0, hechos_a_propia: 0, trenes_a_bcyl: 1, hechos_a_bcyl: 4 };
    for (const cambios of [
      { ...numeros, acepta_propias_antes: true },
      { ...numeros, hechos_a_bcyl: null },
      { ...numeros, hechos_a_bcyl: -1 },
    ]) {
      await expect(pedido(3, "san-martin", cambios), JSON.stringify(cambios)).rejects.toMatchObject({ code: "23514" });
    }
    await pedido(3, "san-martin", { ...numeros, acepta_propias_antes: true, motivo: "Corrige" });
    for (const cambio of ["hechos_a_bcyl = 0", "acepta_propias_antes = false"]) {
      await expect(
        base.poolApp.query(
          `update trafico.pedidos_de_toma_de_posesion
              set estado = 'descartado', respondido_por = 'usuario:eva', respondido_en = '${EN}',
                  motivo_del_descarte = 'x', ${cambio}
            where id = '${ptp(3)}'`,
        ),
        cambio,
      ).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-TRA-001: no la confirma quien la cargó, ni queda confirmada sin regir, ni rige sin su pedido confirmado", async () => {
    await pedido(10, "urquiza");
    await expect(confirmar(10, "usuario: ANA")).rejects.toMatchObject({ code: "23514" });
    await expect(confirmar(10)).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("no rige") });
    await expect(toma(10, "urquiza")).rejects.toMatchObject({ code: "42501" });
    await expect(enUna(SQL_CONFIRMAR(10), SQL_TOMA(10, "urquiza", "2027-03-01T14:00:00Z"))).rejects.toMatchObject({
      code: "42501",
    });
    await enUna(SQL_CONFIRMAR(10), SQL_TOMA(10, "urquiza"));
  });

  it("REQ-TRA-001: la que rige no se edita suelta ni vuelve a un pedido viejo; lo confirmado no cambia y nada se borra", async () => {
    for (const cambio of [
      "toma_de_posesion = '2027-03-01T15:00:00Z'",
      "version = 2",
      "linea = 'belgrano'",
      "empresa_id = 'otra'",
    ]) {
      await expect(base.poolApp.query(`update trafico.tomas_de_posesion set ${cambio}`), cambio).rejects.toMatchObject({
        code: "42501",
      });
    }
    for (const cambio of ["motivo = 'x'", "estado = 'pendiente'", "respondido_por = 'usuario:otra'"]) {
      await expect(
        base.poolApp.query(`update trafico.pedidos_de_toma_de_posesion set ${cambio} where id = '${ptp(10)}'`),
        cambio,
      ).rejects.toMatchObject({ code: "42501" });
    }
    for (const tabla of ["pedidos_de_toma_de_posesion", "tomas_de_posesion"]) {
      await expect(base.poolApp.query(`delete from trafico.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`delete from trafico.${tabla}`)).rejects.toMatchObject({
        message: expect.stringContaining("no admite DELETE"),
      });
      await expect(base.pool.query(`truncate trafico.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("cada tabla lleva empresa y línea, con índice (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ tabla: string }>(
      `select tablename as tabla from pg_indexes
        where schemaname = 'trafico' and indexdef like '%(empresa_id, linea)%' order by 1`,
    );
    expect(rows.map((r) => r.tabla)).toEqual(
      expect.arrayContaining(["pedidos_de_toma_de_posesion", "tomas_de_posesion"]),
    );
  });
});
