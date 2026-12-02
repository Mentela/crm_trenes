// La migración 0003 ante pedidos que ya no cumplen sus `check` nuevos (T1-180; T1-166; REQ-PLA-011; técnico 9.2.6;
// ADR 0016). Criterio de T1-166: si hay filas que no cumplen, la 0003 falla con un mensaje claro que nombra el control y
// la cantidad, y no las corrige sola. Cada caso usa su propia base efímera (ADR 0006): se migra hasta la 0002 con el
// tope de las bases de prueba (T1-183), se cargan las filas como dueño de la tabla (crm_migrador) por los caminos que la
// 0002 todavía permite, y se migra la fuente completa.
import { randomUUID } from "node:crypto";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, describe, expect, it } from "vitest";
import { fuenteDeMigracionesExportacion } from "./migraciones.ts";

const EMPRESA = "concesionaria";
const A_MANO = "Se corrigen a mano antes de migrar (T1-166)";
const MIGRACION = "exportacion/0003-pedido-congelado-por-estado.sql";
const CHECKS_DE_LA_0003 = [
  "archivo_solo_desde_listo",
  "pedido_por_formato_de_sub",
  "resuelto_despues_de_pedido",
  "resuelto_por_formato_de_sub",
];

let base: BaseDePrueba | undefined;

afterEach(async () => {
  await base?.cerrar();
  base = undefined;
});

/** Una base con las migraciones de exportación hasta la 0002 inclusive. */
async function baseHasta0002(): Promise<BaseDePrueba> {
  base = await crearBaseDePrueba();
  await base.migrar([{ ...fuenteDeMigracionesExportacion, hasta: "0002" }]);
  return base;
}

/**
 * Corre `cargar` como crm_migrador, el dueño de `exportacion.pedidos`: el administrador de la base efímera toma su rol
 * en una conexión propia (`set role`), sin abrir otro pool.
 */
async function comoDueño(base: BaseDePrueba, cargar: (sql: Consulta) => Promise<void>) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query("set role crm_migrador");
    const dueño = "select tableowner from pg_tables where schemaname = 'exportacion' and tablename = 'pedidos'";
    expect((await cliente.query(dueño)).rows).toEqual([{ tableowner: "crm_migrador" }]);
    await cargar((texto, valores) => cliente.query(texto, valores));
  } finally {
    await cliente.query("reset role");
    cliente.release();
  }
}

type Consulta = (texto: string, valores?: unknown[]) => Promise<unknown>;

async function nuevoPedido(sql: Consulta, pedidoPor = "usuario:ana"): Promise<string> {
  const id = randomUUID();
  await sql(
    `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo)
     values ($1, $2, $3, 'completa', true, 'Fin de la concesión: entrega a la CNRT')`,
    [id, EMPRESA, pedidoPor],
  );
  return id;
}

const resolver = (sql: Consulta, id: string, extra: { estado?: string; por?: string; enPasado?: boolean } = {}) =>
  sql(
    `update exportacion.pedidos
        set estado = $2, resuelto_por = $3, resuelto_por_empresa = $4,
            resuelto_en = ${extra.enPasado ? "pedido_en - interval '1 day'" : "now()"},
            motivo_de_resolucion = case when $2 = 'rechazado' then 'No corresponde todavía' end
      where id = $1`,
    [id, extra.estado ?? "aprobado", extra.por ?? "usuario:beto", EMPRESA],
  );

const pedidos = async (base: BaseDePrueba) =>
  (await base.pool.query("select * from exportacion.pedidos order by id")).rows;

async function checksDeLa0003(base: BaseDePrueba): Promise<string[]> {
  const { rows } = await base.pool.query<{ conname: string }>(
    `select conname from pg_constraint
      where conrelid = 'exportacion.pedidos'::regclass and conname = any($1) order by conname`,
    [CHECKS_DE_LA_0003],
  );
  return rows.map((fila) => fila.conname);
}

async function migracionesAplicadas(base: BaseDePrueba): Promise<string[]> {
  const { rows } = await base.pool.query<{ nombre: string }>(
    "select nombre from plataforma.migraciones where esquema = 'exportacion' order by nombre",
  );
  return rows.map((fila) => fila.nombre);
}

/**
 * Migra la fuente completa y espera que la 0003 falle con 23514, el mensaje y la pista; después, que no quedó nada a
 * medias (ni los `check` nuevos ni el registro de la 0003 ni la 0004) y que las filas siguen como estaban.
 */
async function laMigracionFallaSinTocarNada(base: BaseDePrueba, mensaje: string, pista: string) {
  const antes = await pedidos(base);
  expect(await checksDeLa0003(base)).toEqual([]);

  await expect(base.migrar([fuenteDeMigracionesExportacion])).rejects.toMatchObject({
    message: expect.stringContaining(`${MIGRACION} falló y se revirtió: exportacion.pedidos: ${mensaje}`),
    cause: {
      code: "23514",
      message: `exportacion.pedidos: ${mensaje}`,
      hint: pista,
    },
  });

  expect(await checksDeLa0003(base)).toEqual([]);
  expect(await migracionesAplicadas(base)).toEqual(["0001-inalterabilidad.sql", "0002-pedidos.sql"]);
  expect(await pedidos(base)).toEqual(antes);
}

describe("la migración 0003 ante pedidos que no cumplen los `check` nuevos (T1-180)", () => {
  it("REQ-PLA-011: con `pedido_por` o `resuelto_por` fuera del formato de un `sub`, la 0003 falla con 23514 y la cantidad", async () => {
    const base = await baseHasta0002();
    await comoDueño(base, async (sql) => {
      await nuevoPedido(sql); // cumple: no cuenta
      await nuevoPedido(sql, " Usuario:Ana");
      await resolver(sql, await nuevoPedido(sql), { por: "Usuario:Beto" });
    });

    await laMigracionFallaSinTocarNada(
      base,
      "2 pedido(s) con pedido_por o resuelto_por fuera del formato de un sub",
      "Sin espacios al borde, en minúsculas y solo [a-z0-9._:@-]: se corrigen a mano antes de migrar (T1-166)",
    );
  });

  it("REQ-PLA-011: con `resuelto_en` anterior a `pedido_en`, la 0003 falla con 23514 y la cantidad", async () => {
    const base = await baseHasta0002();
    await comoDueño(base, async (sql) => {
      await resolver(sql, await nuevoPedido(sql)); // cumple: no cuenta
      await resolver(sql, await nuevoPedido(sql), { enPasado: true });
      await resolver(sql, await nuevoPedido(sql), { estado: "rechazado", enPasado: true });
      await resolver(sql, await nuevoPedido(sql), { enPasado: true });
    });

    await laMigracionFallaSinTocarNada(
      base,
      "3 pedido(s) resueltos antes de pedidos (resuelto_en < pedido_en)",
      A_MANO,
    );
  });

  it("REQ-PLA-011: con archivo cargado en un pedido que no llegó a `listo`, la 0003 falla con 23514 y la cantidad", async () => {
    const base = await baseHasta0002();
    await comoDueño(base, async (sql) => {
      // Cumple: un pedido `listo` con su archivo no cuenta.
      const listo = await nuevoPedido(sql);
      await resolver(sql, listo);
      await sql(
        "update exportacion.pedidos set estado = 'en-curso', intentos = intentos + 1, en_curso_en = now() where id = $1",
        [listo],
      );
      await sql(
        `update exportacion.pedidos set estado = 'listo', clave = 'exportaciones/x.tar', version = 'v1',
           vence_el = now() + interval '7 days', manifiesto = '{"archivos": []}'::jsonb, listo_en = now() where id = $1`,
        [listo],
      );

      // No cumplen: la 0002 deja cargar la clave al entrar en curso y el manifiesto al rechazar.
      const enCurso = await nuevoPedido(sql);
      await resolver(sql, enCurso);
      await sql(
        `update exportacion.pedidos set estado = 'en-curso', intentos = intentos + 1, en_curso_en = now(),
           clave = 'exportaciones/antes-de-tiempo.tar' where id = $1`,
        [enCurso],
      );
      const rechazado = await nuevoPedido(sql);
      await sql(
        `update exportacion.pedidos set estado = 'rechazado', resuelto_por = 'usuario:beto', resuelto_por_empresa = $2,
           resuelto_en = now(), motivo_de_resolucion = 'No corresponde todavía', manifiesto = '{}'::jsonb
         where id = $1`,
        [rechazado, EMPRESA],
      );
    });

    await laMigracionFallaSinTocarNada(base, "2 pedido(s) con archivo cargado sin haber llegado a listo", A_MANO);
  });
});
