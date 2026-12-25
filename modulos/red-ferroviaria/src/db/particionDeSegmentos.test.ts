// La migración 0023 (T1-468) contra una base efímera real y con el rol `crm_app`: partir un segmento de clase no pide un
// acto, pero solo si las partes dicen lo mismo de los mismos km y días, con el mismo respaldo.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
let base: BaseDePrueba;
let conActo: string;
let otroActo: string;
let particion: string;
let correccion: string;
let km = 0;
let original: string;

const cambio = async (tipo: string, acto: string | null) => {
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, acto, acto_fecha, autor, retroactivo)
     values ('segmento/1', $1, '2026-01-01', 'Relevamiento', $2::text,
             case when $2::text is null then null else date '2026-01-01' end, 'usuario:x', false) returning id::text`,
    [tipo, acto],
  );
  return rows[0].id as string;
};
type Fila = {
  de?: string | null;
  km?: [number, number];
  valor?: object;
  desde?: string;
  cambioId?: string;
  exigidaPor?: string | null;
  via?: string;
};
const insertar = async (quien: { query: BaseDePrueba["poolApp"]["query"] }, fila: Fila = {}) => {
  const [kmDesde, kmHasta] = fila.km ?? [0, 10];
  const exigidaPor = fila.exigidaPor === undefined ? conActo : fila.exigidaPor;
  const { rows } = await quien.query(
    `insert into red_ferroviaria.segmentos_de_capa
       (segmento_id, linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde, via, respaldos)
     values ($1, 'urquiza', 'uc', 'clase', $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb) returning id::text`,
    [
      fila.de ?? null,
      km + kmDesde,
      km + kmHasta,
      JSON.stringify(fila.valor ?? VALOR),
      fila.cambioId ?? particion,
      fila.desde ?? "2026-01-01",
      fila.via ?? "unica",
      exigidaPor === null ? null : JSON.stringify({ "valor/exigida": exigidaPor }),
    ],
  );
  return rows[0].id as string;
};
const VALOR = { recibida: null, actual: "II", exigida: "III" };

async function partir(partes: Fila[], cambioId = particion) {
  const cliente = await base.poolApp.connect();
  try {
    await cliente.query("begin");
    await cliente.query("update red_ferroviaria.segmentos_de_capa set reemplazada_por = $1 where id = $2", [
      cambioId,
      original,
    ]);
    for (const parte of partes) await insertar(cliente as never, parte);
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
  }
}
const vigentes = async () =>
  (
    await base.pool.query(
      `select (km_desde - $1)::float as desde, (km_hasta - $1)::float as hasta, segmento_id = $2 as mismo
         from red_ferroviaria.segmentos_de_capa
        where reemplazada_por is null and km_desde >= $1 order by km_desde`,
      [km, original],
    )
  ).rows;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  conActo = await cambio("segmento-de-capa", "Resolución AC 1/2026");
  otroActo = await cambio("segmento-de-capa", "Resolución AC 2/2026");
  particion = await cambio("particion-de-segmento", null);
  correccion = await cambio("correccion-de-clase", null);
});
afterAll(() => base?.cerrar());
beforeEach(async () => {
  km += 20;
  original = await insertar(base.poolApp, { cambioId: conActo, exigidaPor: null });
});

const PRIMERA: Fila = { km: [0, 4] };
const SEGUNDA: Fila = { km: [4, 10] };

describe("partir una versión de segmentos_de_capa", () => {
  it("REQ-RED-009: dos partes que dicen lo mismo entran sin acto, una en el mismo segmento y otra en uno nuevo", async () => {
    await partir([{ ...PRIMERA, de: original }, SEGUNDA]);
    expect(await vigentes()).toEqual([
      { desde: 0, hasta: 4, mismo: true },
      { desde: 4, hasta: 10, mismo: false },
    ]);
  });

  it("REQ-RED-009: no se confirma si queda un km sin parte, ni si una dice otra cosa, otro día u otra vía", async () => {
    const primera = { ...PRIMERA, de: original };
    for (const [que, segunda] of [
      ["un hueco", { km: [5, 10] }],
      ["otra exigida", { ...SEGUNDA, valor: { ...VALOR, exigida: "IV" } }],
      ["otra recibida", { ...SEGUNDA, valor: { ...VALOR, recibida: "I" } }],
      ["otro inicio", { ...SEGUNDA, desde: "2026-02-01" }],
      ["otra vía", { ...SEGUNDA, via: "ascendente" }],
      ["km de más", { km: [4, 11] }],
    ] as [string, Fila][]) {
      await expect(partir([primera, segunda]), que).rejects.toMatchObject({ constraint: "particion_incompleta" });
    }
    await expect(partir([primera])).rejects.toMatchObject({ constraint: "particion_incompleta" });
    await expect(partir([primera, { km: [3, 10] }])).rejects.toMatchObject({ code: "23P01" });
    expect(await vigentes()).toEqual([{ desde: 0, hasta: 10, mismo: true }]);
  });

  it("REQ-RED-009: en el mismo segmento, una parte con otra exigida o más km tampoco pasa por ser una partición", async () => {
    for (const parte of [
      { km: [0, 4], valor: { ...VALOR, exigida: "IV" } },
      { km: [0, 11] },
      { km: [0, 4], via: "ascendente" },
    ] as Fila[]) {
      await expect(partir([{ ...parte, de: original }, SEGUNDA])).rejects.toMatchObject({
        constraint: "clase_exigida_sin_acto",
      });
    }
  });

  it("REQ-RED-009: las partes conservan el acto que respalda la exigida: ni el de la partición ni otro", async () => {
    for (const exigidaPor of [null, otroActo]) {
      await expect(
        partir([
          { ...PRIMERA, de: original },
          { ...SEGUNDA, exigidaPor },
        ]),
      ).rejects.toMatchObject({
        constraint: "clase_exigida_sin_acto",
      });
    }
  });

  it("REQ-RED-009: con otro tipo de cambio, achicar el segmento sigue pidiendo el acto", async () => {
    await expect(partir([{ ...PRIMERA, de: original }, SEGUNDA], correccion)).rejects.toMatchObject({
      constraint: "clase_exigida_sin_acto",
    });
  });

  it("REQ-RED-009: después de partir, achicar o extender una parte sin acto se rechaza en la base", async () => {
    await partir([{ ...PRIMERA, de: original }, SEGUNDA]);
    const { rows } = await base.pool.query(
      "select id::text from red_ferroviaria.segmentos_de_capa where segmento_id = $1 and reemplazada_por is null",
      [original],
    );
    const entero = original;
    original = rows[0].id;
    for (const extension of [3, 5]) {
      const corre = { km: [0, extension], de: entero, cambioId: correccion } as Fila;
      await expect(partir([corre], correccion)).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
    }
  });
});
