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
type Cliente = { query: BaseDePrueba["poolApp"]["query"] };
type Fila = {
  de?: string | null;
  km?: [number, number];
  valor?: object;
  desde?: string;
  cambioId?: string;
  exigidaPor?: string | null;
  via?: string;
};
const insertar = async (quien: Cliente, fila: Fila = {}) => {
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
const reemplazar = (quien: Cliente, id: string, cambioId: string) =>
  quien.query("update red_ferroviaria.segmentos_de_capa set reemplazada_por = $1 where id = $2", [cambioId, id]);
const VALOR = { recibida: null, actual: "II", exigida: "III" };

/** Parte la versión original; `despues` corre en la misma transacción. */
async function partir(
  partes: Fila[],
  cambioId = particion,
  despues: (cliente: Cliente) => Promise<unknown> = async () => {},
) {
  const cliente = await base.poolApp.connect();
  try {
    await cliente.query("begin");
    await reemplazar(cliente as never, original, cambioId);
    for (const parte of partes) await insertar(cliente as never, parte);
    await despues(cliente as never);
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

  it("REQ-RED-009: las partes son del segmento que se parte o de uno que nace al partir, no de otro que ya estaba", async () => {
    // Otro segmento, sin exigida: si se queda con los km, después se le borra la exigida sin un acto.
    const ajeno = await insertar(base.poolApp, {
      km: [12, 15],
      valor: { ...VALOR, exigida: null },
      cambioId: correccion,
      exigidaPor: null,
    });
    for (const partes of [
      [{ km: [0, 10], de: ajeno }],
      [
        { ...PRIMERA, de: original },
        { ...SEGUNDA, de: ajeno },
      ],
    ] as Fila[][]) {
      await expect(partir(partes)).rejects.toMatchObject({ constraint: "particion_en_otro_segmento" });
    }
    // Tampoco si ese otro segmento se reemplaza en la misma transacción.
    await expect(
      partir([{ ...PRIMERA, de: original }], particion, async (cliente) => {
        await reemplazar(cliente, ajeno, particion);
        await insertar(cliente, { km: [12, 15], valor: { ...VALOR, exigida: null }, de: ajeno, exigidaPor: null });
        await insertar(cliente, { ...SEGUNDA, de: ajeno });
      }),
    ).rejects.toMatchObject({ constraint: "particion_en_otro_segmento" });
    // Ni se va todo a uno nuevo, ni quedan las dos partes en el mismo.
    await expect(partir([{ km: [0, 10] }])).rejects.toMatchObject({ constraint: "particion_en_otro_segmento" });
    await expect(
      partir([
        { ...PRIMERA, de: original },
        { ...SEGUNDA, de: original },
      ]),
    ).rejects.toMatchObject({ constraint: "particion_en_otro_segmento" });
    expect(await vigentes()).toEqual([
      { desde: 0, hasta: 10, mismo: true },
      { desde: 12, hasta: 15, mismo: false },
    ]);
  });

  it("REQ-RED-009: partir y achicar una parte en la misma transacción tampoco entra sin acto", async () => {
    // Con los controles adelantados, lo que queda por delante ya no lo mira el control de las partes.
    const achicar = (reemplazo: string, cambioDeLaNueva: string) => async (cliente: Cliente) => {
      await cliente.query("set constraints all immediate");
      await cliente.query("set constraints all deferred");
      const { rows } = await cliente.query(
        "select id::text from red_ferroviaria.segmentos_de_capa where segmento_id = $1 and reemplazada_por is null",
        [original],
      );
      await reemplazar(cliente, rows[0].id, reemplazo);
      await insertar(cliente, { km: [0, 1], de: original, cambioId: cambioDeLaNueva });
    };
    const partes = [{ ...PRIMERA, de: original }, SEGUNDA];
    // También si la segunda inserción lleva un cambio de partición: esos km ya tuvieron su parte.
    // Y si la parte achicada se parte a su vez, tiene que quedar cubierta entera.
    for (const [reemplazo, nueva, constraint] of [
      [correccion, correccion, "clase_exigida_sin_acto"],
      [correccion, particion, "clase_exigida_sin_acto"],
      [particion, particion, "particion_incompleta"],
    ] as const) {
      await expect(partir(partes, particion, achicar(reemplazo, nueva))).rejects.toMatchObject({ constraint });
    }
    expect(await vigentes()).toEqual([{ desde: 0, hasta: 10, mismo: true }]);
  });

  it("REQ-RED-009: una parte lleva el cambio de la partición, o es la versión entera con el suyo", async () => {
    await expect(partir([{ ...PRIMERA, de: original, cambioId: correccion }, SEGUNDA])).rejects.toMatchObject({
      constraint: "clase_exigida_sin_acto",
    });
    await partir([{ km: [0, 10], de: original, cambioId: conActo, exigidaPor: null }]);
    expect(await vigentes()).toEqual([{ desde: 0, hasta: 10, mismo: true }]);
  });
});
