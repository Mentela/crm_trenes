// La 0024 sobre una base con pedidos de cierre cargados (T1-536; REQ-BIE-005), contra PostgreSQL real (ADR 0006): lo de antes
// queda igual y sigue valiendo, y de ahí en más el pedido dice qué archivo se encontró.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HALLAZGOS_DEL_CIERRE_DE_FOTOS } from "../dominio/cierreDeFotos.ts";
import { fuentesDelEntorno } from "../entorno.test-utils.ts";
import type { TablasDeBienes } from "./esquema.ts";

let base: BaseDePrueba<TablasDeBienes>;
const n36 = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HUELLA = "a".repeat(64);
const ITEMS = "bienes.fotos_de_pedido_de_cierre";

/** Una foto pendiente en su propio pedido abierto. Devuelve el alta de lo que se encontró de ella. */
async function foto(n: number) {
  await base.pool.query(
    `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
       registrada_por, registrada_en, archivo_clave, tipo, tamano)
     values ($1, $2, 'concesionaria', $3, 'a.jpg', 'Ana', now(), 'usuario:u', now(), $4, 'image/jpeg', 10)`,
    [`fob_${n36(n)}`, `obs_${n36(1)}`, String(n).padStart(64, "0"), `bienes/cierre/${n}.jpg`],
  );
  await base.poolApp.query(
    `insert into bienes.pedidos_de_cierre_de_fotos (id, empresa_id, linea, motivo, cantidad, pedido_por, pedido_en)
     values ($1, 'concesionaria', 'belgrano', 'Se perdieron', 1, 'usuario:ana', now())`,
    [`cdf_${n36(n)}`],
  );
}
const anotarComoAntes = (n: number, hallazgo: string) =>
  base.poolApp.query(
    `insert into ${ITEMS} (pedido_id, foto_id, empresa_id, hallazgo) values ($1, $2, 'concesionaria', $3)`,
    [`cdf_${n36(n)}`, `fob_${n36(n)}`, hallazgo],
  );
const anotar = (n: number, hallazgo: string, version: string | null, huella: string | null) =>
  base.poolApp.query(
    `insert into ${ITEMS} (pedido_id, foto_id, empresa_id, hallazgo, version_encontrada, huella_encontrada)
     values ($1, $2, 'concesionaria', $3, $4, $5)`,
    [`cdf_${n36(n)}`, `fob_${n36(n)}`, hallazgo, version, huella],
  );
const responder = (n: number) =>
  base.poolApp.query(
    `update bienes.pedidos_de_cierre_de_fotos set estado = 'confirmado', respondido_por = 'usuario:beto', respondido_en = now()
      where id = $1`,
    [`cdf_${n36(n)}`],
  );
const cerrar = (n: number) =>
  base.poolApp.query("update bienes.fotos_de_observacion set estado = 'fallida' where id = $1", [`fob_${n36(n)}`]);

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeBienes>();
  await base.migrar(await fuentesDelEntorno("0023"));
  const bien = `bie_${n36(1)}`;
  await base.pool.query(
    `insert into bienes.bienes (id, empresa_id, linea, ramal, registrado_por, registrado_en, actualizado_en)
     values ($1, 'concesionaria', 'belgrano', 'c3', 'usuario:u', now(), now())`,
    [bien],
  );
  await base.pool.query(
    `insert into bienes.observaciones (id, bien_id, empresa_id, texto, anexo_campo, anexo_valor, registrada_por, registrada_en)
     values ($1, $2, 'concesionaria', 'Techo caído', 'estado', 'Bueno', 'usuario:u', now())`,
    [`obs_${n36(1)}`, bien],
  );
});
afterAll(() => base?.cerrar());

describe("0024 sobre pedidos ya cargados (T1-536)", () => {
  it("REQ-BIE-005: los de antes no cambian y se responden igual; los nuevos dicen la versión y la huella de lo que se encontró", async () => {
    for (const [n, hallazgo] of [
      [2, "archivo-ausente"],
      [3, "sin-retencion-compliance"],
      [4, "sin-retencion-compliance"],
    ] as const) {
      await foto(n);
      await anotarComoAntes(n, hallazgo);
    }
    await cerrar(4);
    await responder(4);
    const leer = async () => (await base.pool.query(`select * from ${ITEMS} order by pedido_id`)).rows;
    const antes = await leer();

    await base.migrar(await fuentesDelEntorno());
    expect(await leer()).toEqual(
      antes.map((f) => ({ ...f, version_encontrada: null, huella_encontrada: null, tamano_encontrado: null })),
    );
    await cerrar(3);
    await responder(3);

    let n = 10;
    for (const [hallazgo, version, huella] of [
      ["archivo-ausente", null, null],
      ["sin-retencion-compliance", "v1", null],
      ["sin-retencion-compliance", "v1", HUELLA],
      ["otra-huella", "v1", HUELLA],
      ["otra-huella", "v1", null],
      ["archivo-sin-huella", "v1", HUELLA],
      ["otro-tipo", "v1", HUELLA],
      ["informe-inicial-cerrado", "v1", HUELLA],
      ["bien-no-transferido", "v1", HUELLA],
    ] as const) {
      await foto(++n);
      await expect(anotar(n, hallazgo, version, huella), hallazgo).resolves.toBeDefined();
    }
    const { rows } = await base.pool.query<{ hallazgo: string }>(`select distinct hallazgo from ${ITEMS}`);
    expect(rows.map((r) => r.hallazgo).sort()).toEqual([...HALLAZGOS_DEL_CIERRE_DE_FOTOS].sort());

    await foto(30);
    for (const [hallazgo, version, huella] of [
      ["archivo-ausente", "v1", null],
      ["sin-retencion-compliance", null, HUELLA],
      ["otra-huella", null, null],
      ["archivo-sin-huella", null, HUELLA],
      ["otro-tipo", "v1", null],
      ["informe-inicial-cerrado", "v1", null],
      ["bien-no-transferido", null, null],
      ["otra-huella", " ", null],
      ["otra-huella", "v1", "no es una huella"],
      // La que está bien no entra a un pedido.
      ["esta", "v1", HUELLA],
    ] as const) {
      await expect(anotar(30, hallazgo, version, huella), hallazgo).rejects.toMatchObject({ code: "23514" });
    }
    // T1-565: el tamaño es de un archivo que está.
    await expect(
      base.poolApp.query(
        `insert into ${ITEMS} (pedido_id, foto_id, empresa_id, hallazgo, tamano_encontrado)
         values ($1, $2, 'concesionaria', 'archivo-ausente', 10)`,
        [`cdf_${n36(30)}`, `fob_${n36(30)}`],
      ),
    ).rejects.toMatchObject({ constraint: "tamano_de_lo_encontrado" });
    const conTamano = (tamano: number) =>
      base.poolApp.query(
        `insert into ${ITEMS} (pedido_id, foto_id, empresa_id, hallazgo, version_encontrada, tamano_encontrado)
         values ($1, $2, 'concesionaria', 'otra-huella', 'v1', $3)`,
        [`cdf_${n36(30)}`, `fob_${n36(30)}`, tamano],
      );
    await expect(conTamano(-1)).rejects.toMatchObject({
      constraint: "fotos_de_pedido_de_cierre_tamano_encontrado_check",
    });
    await conTamano(0);
    const { rows: guardada } = await base.pool.query(
      `select hallazgo, version_encontrada, tamano_encontrado::int as tamano from ${ITEMS} where pedido_id = $1`,
      [`cdf_${n36(30)}`],
    );
    expect(guardada).toEqual([{ hallazgo: "otra-huella", version_encontrada: "v1", tamano: 0 }]);
  });
});
