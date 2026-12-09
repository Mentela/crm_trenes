// La migración 0005 ante pedidos que ya no cumplen sus `check` nuevos (T1-184; REQ-PLA-011; técnico 9.2.6; ADR 0016).
// Como la 0003 (T1-180): si hay filas con fechas infinitas o fuera del orden de los estados, la 0005 falla con 23514,
// un mensaje con la cantidad y una pista, y no las corrige sola. Cada caso usa su propia base efímera (ADR 0006): se
// migra hasta la 0004, se cargan las filas como dueño de la tabla (crm_migrador) por los caminos que la 0004 todavía
// permite, y se migra la fuente completa.
import { randomUUID } from "node:crypto";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, describe, expect, it } from "vitest";
import { fuenteDeMigracionesExportacion } from "./migraciones.ts";

const EMPRESA = "concesionaria";
const A_MANO = "Se corrigen a mano antes de migrar (T1-184)";
const MIGRACION = "exportacion/0005-fechas-en-orden-y-finitas.sql";
const CHECKS_DE_LA_0005 = [
  "fechas_finitas",
  "orden_en_curso_tras_resolucion",
  "orden_fallido_tras_lo_anterior",
  "orden_listo_tras_en_curso",
  "orden_vencido_tras_listo",
];
const HASTA_LA_0004 = [
  "0001-inalterabilidad.sql",
  "0002-pedidos.sql",
  "0003-pedido-congelado-por-estado.sql",
  "0004-archivo-no-disponible.sql",
];

let base: BaseDePrueba | undefined;

afterEach(async () => {
  await base?.cerrar();
  base = undefined;
});

/** Una base con las migraciones de exportación hasta la 0004 inclusive. */
async function baseHasta0004(): Promise<BaseDePrueba> {
  base = await crearBaseDePrueba();
  await base.migrar([{ ...fuenteDeMigracionesExportacion, hasta: "0004" }]);
  return base;
}

type Consulta = (texto: string, valores?: unknown[]) => Promise<unknown>;

/** Corre `cargar` como crm_migrador, el dueño de `exportacion.pedidos`, en una conexión propia (`set role`). */
async function comoDueño(base: BaseDePrueba, cargar: (sql: Consulta) => Promise<void>) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query("set role crm_migrador");
    await cargar((texto, valores) => cliente.query(texto, valores));
  } finally {
    await cliente.query("reset role");
    cliente.release();
  }
}

async function nuevoPedido(sql: Consulta, pedidoEn = "now()"): Promise<string> {
  const id = randomUUID();
  await sql(
    `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo, pedido_en)
     values ($1, $2, 'usuario:ana', 'completa', true, 'Fin de la concesión: entrega a la CNRT', ${pedidoEn})`,
    [id, EMPRESA],
  );
  return id;
}

const actualizar = (sql: Consulta, id: string, asignaciones: string) =>
  sql(`update exportacion.pedidos set ${asignaciones} where id = $1`, [id]);

const APROBAR = `estado = 'aprobado', resuelto_por = 'usuario:beto', resuelto_por_empresa = '${EMPRESA}',
  resuelto_en = now()`;
const EN_CURSO = "estado = 'en-curso', intentos = intentos + 1, en_curso_en = now()";
const LISTO = `estado = 'listo', clave = 'exportaciones/x.tar', version = 'v1', vence_el = now() + interval '7 days',
  manifiesto = '{"archivos": []}'::jsonb, listo_en = now()`;

async function checksDeLa0005(base: BaseDePrueba): Promise<string[]> {
  const { rows } = await base.pool.query<{ conname: string }>(
    `select conname from pg_constraint
      where conrelid = 'exportacion.pedidos'::regclass and conname = any($1) order by conname`,
    [CHECKS_DE_LA_0005],
  );
  return rows.map((fila) => fila.conname);
}

async function migracionesAplicadas(base: BaseDePrueba): Promise<string[]> {
  const { rows } = await base.pool.query<{ nombre: string }>(
    "select nombre from plataforma.migraciones where esquema = 'exportacion' order by nombre",
  );
  return rows.map((fila) => fila.nombre);
}

const pedidos = async (base: BaseDePrueba) =>
  (await base.pool.query("select * from exportacion.pedidos order by id")).rows;

/** Migra la fuente completa y espera que la 0005 falle con 23514, el mensaje y la pista, sin dejar nada a medias. */
async function laMigracionFallaSinTocarNada(base: BaseDePrueba, mensaje: string) {
  const antes = await pedidos(base);
  await expect(base.migrar([fuenteDeMigracionesExportacion])).rejects.toMatchObject({
    message: expect.stringContaining(`${MIGRACION} falló y se revirtió: exportacion.pedidos: ${mensaje}`),
    cause: { code: "23514", message: `exportacion.pedidos: ${mensaje}`, hint: A_MANO },
  });
  expect(await checksDeLa0005(base)).toEqual([]);
  expect(await migracionesAplicadas(base)).toEqual(HASTA_LA_0004);
  expect(await pedidos(base)).toEqual(antes);
}

describe("la migración 0005 ante pedidos que no cumplen los `check` nuevos (T1-184)", () => {
  it("REQ-PLA-011: con fechas `infinity` o `-infinity`, la 0005 falla con 23514 y la cantidad", async () => {
    const base = await baseHasta0004();
    await comoDueño(base, async (sql) => {
      await nuevoPedido(sql); // cumple: no cuenta
      await nuevoPedido(sql, "'infinity'");
      const aprobado = await nuevoPedido(sql);
      await actualizar(sql, aprobado, APROBAR);
      await actualizar(sql, aprobado, EN_CURSO.replace("now()", "'-infinity'"));
    });

    await laMigracionFallaSinTocarNada(base, "2 pedido(s) con fechas infinitas (infinity o -infinity)");
  });

  it("REQ-PLA-011: con fechas fuera del orden de los estados, la 0005 falla con 23514 y la cantidad", async () => {
    const base = await baseHasta0004();
    await comoDueño(base, async (sql) => {
      // Cumple: un pedido vencido con sus fechas en orden no cuenta.
      const enOrden = await nuevoPedido(sql);
      await actualizar(sql, enOrden, APROBAR);
      await actualizar(sql, enOrden, EN_CURSO);
      await actualizar(sql, enOrden, LISTO);
      await actualizar(sql, enOrden, "estado = 'vencido', vencido_en = now()");

      // No cumplen: en curso antes de la resolución y listo antes de entrar en curso.
      const enCursoAntes = await nuevoPedido(sql);
      await actualizar(sql, enCursoAntes, APROBAR);
      await actualizar(sql, enCursoAntes, EN_CURSO.replace("now()", "resuelto_en - interval '1 hour'"));
      const listoAntes = await nuevoPedido(sql);
      await actualizar(sql, listoAntes, APROBAR);
      await actualizar(sql, listoAntes, EN_CURSO);
      await actualizar(
        sql,
        listoAntes,
        LISTO.replace("listo_en = now()", "listo_en = en_curso_en - interval '1 hour'"),
      );
    });

    await laMigracionFallaSinTocarNada(base, "2 pedido(s) con fechas fuera del orden de los estados");
  });
});
