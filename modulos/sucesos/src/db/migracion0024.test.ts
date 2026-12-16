// El backfill de la migración 0024 (T1-324; REQ-SUC-006; técnico 8.3.1, contrato 7.6.4.1 y 24.3.1): marca
// `alertado_vencido_en` solo en los relojes que ya no deben ninguna alerta. Un reloj con su alerta de vencido que una
// edición llevó a un vencimiento futuro sin haber avisado «por vencer» queda sin marcar: sigue en el índice y recibe
// esa alerta a la hora 18. Base efímera (ADR 0006): se migra hasta la 0023, se cargan las filas y se migra completa.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000002401";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });
const reloj = (n: number) => `rel_00000000-0000-4000-8000-00000000240${n}`;
const alerta = (n: number) => `arl_00000000-0000-4000-8000-00000000240${n}`;

// Vencimientos respecto de la hora real de la migración (`now()`).
const PASADO = "2001-01-02T10:00:00-03:00";
const FUTURO = "2099-01-02T10:00:00-03:00";
const AVISADO = "2001-01-02T10:05:00-03:00";

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([{ ...fuenteDeMigracionesSucesos, hasta: "0023" }]);
  const cliente = await base.pool.connect();
  try {
    await cliente.query("set role crm_migrador");
    await cliente.query(
      `insert into sucesos.sucesos (id, numero, empresa_id, linea, ramal, km, clase, categoria, gravedad, registro,
         hora_suceso, hora_conocimiento, con_terceros, interrumpe, registrado_por, conservar_hasta)
       values ($1, 'BEL-2001-0001', 'concesionaria', 'belgrano', 'c3', 138.420, 'accidente', 'descarrilamiento',
         'accidente_leve', 'accidentes', '2001-01-01T09:50:00-03:00', '2001-01-01T10:00:00-03:00', false, true,
         'usuario:operador', $2)`,
      [SUCESO, CONSERVAR],
    );
    // 1: vencido y alertado. 2: alertado como vencido y llevado al futuro sin «por vencer». 3: llevado al futuro con
    // las dos alertas. 4: vencido sin alerta todavía.
    const relojes: [number, string, string[]][] = [
      [1, PASADO, ["vencido"]],
      [2, FUTURO, ["vencido"]],
      [3, FUTURO, ["vencido", "por_vencer"]],
      [4, PASADO, []],
    ];
    let a = 0;
    for (const [n, vence, alertas] of relojes) {
      await cliente.query(
        `insert into sucesos.relojes_del_suceso (id, suceso_id, clave, tipo, inicio, vence, conservar_hasta)
         values ($1, $2, $3, 'restitucion', '2001-01-01T10:00:00-03:00', $4, $5)`,
        [reloj(n), SUCESO, `restitucion:${n}`, vence, CONSERVAR],
      );
      for (const estado of alertas) {
        a += 1;
        await cliente.query(
          `insert into sucesos.alertas_de_reloj_del_suceso (id, suceso_id, reloj_id, estado, avisado_en, conservar_hasta)
           values ($1, $2, $3, $4, $5, $6)`,
          [alerta(a), SUCESO, reloj(n), estado, AVISADO, CONSERVAR],
        );
      }
    }
  } finally {
    await cliente.query("reset role");
    cliente.release();
  }
  await base.migrar([fuenteDeMigracionesSucesos]);
});

afterAll(() => base?.cerrar());

describe("migración 0024: relojes de 24 h sin los vencidos ya alertados", () => {
  it("REQ-SUC-006: el backfill no marca el reloj llevado a un vencimiento futuro que todavía debe su alerta de por vencer", async () => {
    const { rows } = await base.pool.query<{ id: string; alertado_vencido_en: Date | null }>(
      "select id, alertado_vencido_en from sucesos.relojes_del_suceso where suceso_id = $1 order by id",
      [SUCESO],
    );
    const avisado = new Date(AVISADO).toISOString();
    expect(rows.map((r) => [r.id, r.alertado_vencido_en?.toISOString() ?? null])).toEqual([
      [reloj(1), avisado],
      [reloj(2), null],
      [reloj(3), avisado],
      [reloj(4), null],
    ]);
  });
});
