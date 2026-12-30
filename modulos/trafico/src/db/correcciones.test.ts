// La corrección de la hora de un paso en la base (T2-101; REQ-TRA-001; ADR 0006 y 0011): nace pendiente sobre la hora que
// vale, la confirma otra persona, y nada de lo pedido cambia ni se borra, sin importar quién escriba. Con `crm_app`.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EN = "2027-03-02T15:00:00Z";
const ORIGINAL = "2027-03-01T12:00:00.0004Z";
const PASO = `trc_${uuid(2)}`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  // El paso está cargado de antes: la migración 0008 no lo toca y ya se puede corregir.
  await base.migrar([{ ...fuenteDeMigracionesTrafico, hasta: "0007" }]);
  await base.pool.query(`
    begin;
    insert into trafico.circulaciones
      (id, empresa_id, operador_empresa_id, linea, ramal, tren, salida_programada, programada_por, programada_en)
    values ('cir_${uuid(1)}', 'concesionaria', 'op', 'belgrano', 'c3', '5012', '${EN}', 'usuario:ana', '${EN}');
    insert into trafico.transiciones_de_circulacion
      (id, circulacion_id, empresa_id, operador_empresa_id, linea, ramal, orden, desde, hacia, fuente, informada_por,
       hora_del_hecho, hora_de_recepcion)
    values
      ('trc_${uuid(1)}', 'cir_${uuid(1)}', 'concesionaria', 'op', 'belgrano', 'c3', 1, null, 'programada', 'cct',
       'usuario:ana', '${EN}', '${EN}'),
      ('${PASO}', 'cir_${uuid(1)}', 'concesionaria', 'op', 'belgrano', 'c3', 2, 'programada', 'alistada', 'operador',
       'usuario:op', '${ORIGINAL}', '${EN}');
    commit`);
  await base.migrar([fuenteDeMigracionesTrafico]);
});
afterAll(() => base?.cerrar());

const pedido = (n: number, cambios: Record<string, unknown> = {}) => {
  const valores: Record<string, unknown> = {
    id: `pch_${uuid(n)}`,
    transicion_id: PASO,
    circulacion_id: `cir_${uuid(1)}`,
    empresa_id: "concesionaria",
    operador_empresa_id: "op",
    linea: "belgrano",
    ramal: "c3",
    version: 1,
    hora_anterior: ORIGINAL,
    hora_corregida: "2027-03-01T14:00:00Z",
    lado_de: "bcyl",
    lado_a: "propia",
    motivo: "Reloj corrido",
    respaldo: "Boletín 7",
    pedido_por: "usuario:ana",
    pedido_en: EN,
    ...cambios,
  };
  return base.poolApp.query(
    `insert into trafico.pedidos_de_correccion_de_hora (${Object.keys(valores).join(", ")})
     values (${Object.keys(valores).map((_, i) => `$${i + 1}`)})`,
    Object.values(valores),
  );
};
const responder = (n: number, estado: string, quien: string, motivo: string | null = null) =>
  base.poolApp.query(
    `update trafico.pedidos_de_correccion_de_hora
        set estado = $2, respondido_por = $3, respondido_en = $4, motivo_del_descarte = $5 where id = $1`,
    [`pch_${uuid(n)}`, estado, quien, EN, motivo],
  );
const vigente = async () =>
  (
    await base.poolApp.query(
      "select hora_del_hecho::text, hora_corregida, hora_vigente::text from trafico.pasos_de_circulacion where id = $1",
      [PASO],
    )
  ).rows[0];

describe("la corrección de la hora de un paso en la base", () => {
  it("REQ-TRA-001: nace pendiente, con motivo, respaldo y una hora que ya pasó, sobre la hora que vale de un paso ya informado", async () => {
    const rechazados: Record<string, unknown>[] = [
      { estado: "confirmado", respondido_por: "usuario:eva", respondido_en: EN },
      { version: 2 },
      { hora_anterior: "2027-03-01T12:00:00Z" },
      { hora_corregida: ORIGINAL },
      { hora_corregida: "2027-03-01T14:00:00.5Z" },
      { hora_corregida: "2027-03-02T15:00:01Z" },
      { motivo: " " },
      { respaldo: "" },
      { lado_de: "pendiente" },
      // La programación no es un hecho: no se corrige.
      { transicion_id: `trc_${uuid(1)}`, hora_anterior: EN },
    ];
    for (const cambios of rechazados) {
      await expect(pedido(1, cambios), JSON.stringify(cambios)).rejects.toMatchObject({ code: "23514" });
    }
    // Lleva el alcance de su paso: con otro no sería de quien corre el tren.
    for (const cambios of [{ operador_empresa_id: "otro" }, { linea: "urquiza" }, { ramal: "c4" }]) {
      await expect(pedido(1, cambios), JSON.stringify(cambios)).rejects.toMatchObject({ code: "23503" });
    }
  });

  it("REQ-TRA-001: la confirma otra persona; nada de lo pedido cambia, se responde una vez y no se borra", async () => {
    await pedido(10);
    await expect(pedido(11)).rejects.toMatchObject({ code: "23505" });
    expect((await vigente()).hora_corregida).toBeNull();
    await expect(responder(10, "confirmado", "Usuario:ANA ")).rejects.toMatchObject({ code: "23514" });
    await expect(responder(10, "descartado", "usuario:eva")).rejects.toMatchObject({ code: "23514" });
    const cambiar = (que: string) =>
      base.poolApp.query(`update trafico.pedidos_de_correccion_de_hora set ${que} where id = 'pch_${uuid(10)}'`);
    await expect(cambiar("motivo = 'otro'")).rejects.toMatchObject({ code: "42501" });
    await expect(
      cambiar(`estado = 'confirmado', respondido_por = 'usuario:eva', respondido_en = '${EN}',
        hora_corregida = '2027-03-01T13:00:00Z'`),
    ).rejects.toMatchObject({ code: "42501" });

    await responder(10, "confirmado", "usuario:eva");
    // La original queda como vino, con sus microsegundos, y vale la corregida.
    expect(await vigente()).toEqual({
      hora_del_hecho: expect.stringContaining("00.0004"),
      hora_corregida: new Date("2027-03-01T14:00:00Z"),
      hora_vigente: expect.not.stringContaining("00.0004"),
    });
    await expect(responder(10, "descartado", "usuario:eva", "x")).rejects.toMatchObject({ code: "42501" });
    await expect(cambiar("hora_corregida = '2027-03-01T13:00:00Z'")).rejects.toMatchObject({ code: "42501" });
    // Tampoco la dueña de la base.
    for (const orden of ["update %s set motivo = 'x'", "delete from %s", "truncate %s"]) {
      await expect(
        base.pool.query(orden.replace("%s", "trafico.pedidos_de_correccion_de_hora")),
        orden,
      ).rejects.toMatchObject({ code: "42501" });
    }
    await expect(base.poolApp.query("delete from trafico.pedidos_de_correccion_de_hora")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.poolApp.query("update trafico.pasos_de_circulacion set hora_del_hecho = now()"),
    ).rejects.toMatchObject({ code: expect.any(String) });
  });

  it("REQ-TRA-001: vale la confirmada de mayor versión, y una descartada no cuenta", async () => {
    const segunda = { version: 2, hora_anterior: "2027-03-01T14:00:00Z", hora_corregida: "2027-03-01T13:00:00Z" };
    await pedido(20, segunda);
    await responder(20, "descartado", "usuario:ana", "Otra hora");
    expect((await vigente()).hora_corregida).toEqual(new Date("2027-03-01T14:00:00Z"));
    await pedido(21, segunda);
    await responder(21, "confirmado", "usuario:eva");
    expect((await vigente()).hora_corregida).toEqual(new Date("2027-03-01T13:00:00Z"));
  });

  it("la tabla lleva su alcance con índice, por empresa y por operador (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where schemaname = 'trafico' and tablename = 'pedidos_de_correccion_de_hora'",
    );
    for (const columnas of ["(empresa_id, linea, ramal)", "(operador_empresa_id, linea, ramal)"]) {
      expect(
        rows.some((r) => r.indexdef.includes(columnas)),
        columnas,
      ).toBe(true);
    }
  });
});
