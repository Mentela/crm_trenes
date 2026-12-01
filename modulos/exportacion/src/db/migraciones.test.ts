// El esquema `exportacion` contra una base efímera real (ADR 0006), con SQL directo como `crm_app` (sin pasar por el
// dominio): la base es la última defensa del pedido de exportación completa (técnico 9.2.6). Un pedido solo nace en
// `pedido`, pasa solo por las transiciones válidas, quien pidió no lo resuelve (cuatro ojos, plan/decisiones.md), los
// campos que lo definen no cambian y nada se borra.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesExportacion } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const EMPRESA = "concesionaria";
const ANA = "usuario:ana";
const BETO = "usuario:beto";

const app = (sql: string, valores: unknown[] = []) => base.poolApp.query(sql, valores);

/** Un pedido recién nacido, insertado como crm_app. */
async function nuevoPedido(): Promise<string> {
  const id = randomUUID();
  await app(
    `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo)
     values ($1, $2, $3, 'completa', true, 'Fin de la concesión: entrega a la CNRT')`,
    [id, EMPRESA, ANA],
  );
  return id;
}

const actualizar = (id: string, asignaciones: string, valores: unknown[] = []) =>
  app(`update exportacion.pedidos set ${asignaciones} where id = $1`, [id, ...valores]);

const APROBAR = `estado = 'aprobado', resuelto_por = '${BETO}', resuelto_por_empresa = '${EMPRESA}', resuelto_en = now()`;
const RECHAZAR = `estado = 'rechazado', resuelto_por = '${BETO}', resuelto_por_empresa = '${EMPRESA}',
  resuelto_en = now(), motivo_de_resolucion = 'No corresponde todavía'`;
const EN_CURSO = `estado = 'en-curso', intentos = intentos + 1, en_curso_en = now()`;
const LISTO = `estado = 'listo', clave = 'exportaciones/x.tar', version = 'v1', vence_el = now() + interval '7 days',
  manifiesto = '{"archivos": []}'::jsonb, listo_en = now()`;
const VENCIDO = `estado = 'vencido', vencido_en = now()`;
const FALLIDO = `estado = 'fallido', motivo_de_falla = 'Sin espacio en el almacén', fallido_en = now()`;

async function pedidoEn(estado: "aprobado" | "rechazado" | "en-curso" | "listo" | "vencido"): Promise<string> {
  const id = await nuevoPedido();
  if (estado === "rechazado") {
    await actualizar(id, RECHAZAR);
    return id;
  }
  await actualizar(id, APROBAR);
  if (estado === "aprobado") return id;
  await actualizar(id, EN_CURSO);
  if (estado === "en-curso") return id;
  await actualizar(id, LISTO);
  if (estado === "listo") return id;
  await actualizar(id, VENCIDO);
  return id;
}

const fila = async (id: string) => (await app("select * from exportacion.pedidos where id = $1", [id])).rows[0];

const rechazo = (code: string) => ({ code });
const CHECK = rechazo("23514");
const PROHIBIDO = rechazo("42501");

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesExportacion]);
});

afterAll(() => base?.cerrar());

describe("esquema exportacion", () => {
  it("la API y el worker descubren las migraciones del módulo", async () => {
    expect(await descubrirFuentes(raiz)).toContainEqual(fuenteDeMigracionesExportacion);
  });

  it("REQ-PLA-011: la aplicación lee, agrega y actualiza pedidos, pero no tiene permiso de borrar", async () => {
    const { rows } = await base.pool.query(
      `select p as privilegio, has_table_privilege('crm_app', 'exportacion.pedidos', p) as tiene
         from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p`,
    );
    expect(rows).toEqual([
      { privilegio: "SELECT", tiene: true },
      { privilegio: "INSERT", tiene: true },
      { privilegio: "UPDATE", tiene: true },
      { privilegio: "DELETE", tiene: false },
      { privilegio: "TRUNCATE", tiene: false },
    ]);
  });

  it("REQ-PLA-011: un delete falla, como crm_app y aun como dueño de la tabla", async () => {
    const id = await nuevoPedido();
    await expect(app("delete from exportacion.pedidos where id = $1", [id])).rejects.toMatchObject(PROHIBIDO);
    await expect(base.pool.query("delete from exportacion.pedidos where id = $1", [id])).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query("truncate exportacion.pedidos")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
    expect(await fila(id)).toBeDefined();
  });

  it("REQ-PLA-011: un pedido nace en `pedido`, sin resolver, sin archivo y con cero intentos", async () => {
    const id = await nuevoPedido();
    expect(await fila(id)).toMatchObject({
      estado: "pedido",
      alcance: "completa",
      incluye_reservados: true,
      intentos: 0,
      resuelto_por: null,
      resuelto_por_empresa: null,
      resuelto_en: null,
      clave: null,
      version: null,
      vence_el: null,
      manifiesto: null,
      motivo_de_falla: null,
      pedido_en: expect.any(Date),
    });
  });

  it("REQ-PLA-011: los estados y el alcance son solo los del ADR 0016", async () => {
    const { rows } = await base.pool.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'exportacion.pedidos'::regclass and conname = 'estado_conocido'`,
    );
    for (const estado of ["pedido", "aprobado", "rechazado", "en-curso", "listo", "fallido", "vencido"]) {
      expect(rows[0]?.def).toContain(`'${estado}'`);
    }
    await expect(
      app(
        `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo)
         values ($1, $2, $3, 'parcial', false, 'x')`,
        [randomUUID(), EMPRESA, ANA],
      ),
    ).rejects.toMatchObject(CHECK);
  });
});

describe("un pedido solo nace en `pedido` (trigger before insert)", () => {
  const insertar = (columnas: string, valores: string) =>
    app(
      `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo${columnas})
       values ($1, $2, $3, 'completa', true, 'Entrega'${valores})`,
      [randomUUID(), EMPRESA, ANA],
    );

  it("REQ-PLA-011: un insert directo en `aprobado` falla", async () => {
    await expect(
      insertar(
        ", estado, resuelto_por, resuelto_por_empresa, resuelto_en",
        `, 'aprobado', '${BETO}', '${EMPRESA}', now()`,
      ),
    ).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un insert directo en `listo` falla", async () => {
    await expect(
      insertar(
        ", estado, resuelto_por, resuelto_por_empresa, resuelto_en, clave, version, vence_el, manifiesto, listo_en",
        `, 'listo', '${BETO}', '${EMPRESA}', now(), 'k', 'v', now(), '{}', now()`,
      ),
    ).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un insert con `resuelto_por` ya puesto falla", async () => {
    await expect(insertar(", resuelto_por", `, '${BETO}'`)).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un insert con archivo, falla o intentos ya cargados falla", async () => {
    await expect(insertar(", clave", ", 'k'")).rejects.toMatchObject(CHECK);
    await expect(insertar(", manifiesto", ", '{}'")).rejects.toMatchObject(CHECK);
    await expect(insertar(", motivo_de_falla", ", 'x'")).rejects.toMatchObject(CHECK);
    await expect(insertar(", intentos", ", 2")).rejects.toMatchObject(CHECK);
  });
});

describe("transiciones (trigger before update)", () => {
  it("REQ-PLA-011: las transiciones válidas pasan, de punta a punta", async () => {
    const vencido = await pedidoEn("vencido");
    expect(await fila(vencido)).toMatchObject({ estado: "vencido", intentos: 1, resuelto_por: BETO });

    const reintentado = await pedidoEn("en-curso");
    await actualizar(reintentado, EN_CURSO);
    await actualizar(reintentado, LISTO);
    expect(await fila(reintentado)).toMatchObject({ estado: "listo", intentos: 2, clave: "exportaciones/x.tar" });

    const rechazado = await pedidoEn("rechazado");
    expect(await fila(rechazado)).toMatchObject({
      estado: "rechazado",
      motivo_de_resolucion: "No corresponde todavía",
    });
  });

  it("REQ-PLA-011: de `listo` a `en-curso` falla", async () => {
    await expect(actualizar(await pedidoEn("listo"), EN_CURSO)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: de `listo` a `listo` falla, aunque solo cambie el manifiesto o el vencimiento", async () => {
    const id = await pedidoEn("listo");
    await expect(actualizar(id, `manifiesto = '{"otro": 1}'::jsonb`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, `vence_el = vence_el + interval '1 year'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, "estado = 'listo'")).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: de `rechazado` a `aprobado` falla", async () => {
    await expect(actualizar(await pedidoEn("rechazado"), "estado = 'aprobado'")).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: de `pedido` a `listo` falla", async () => {
    const id = await nuevoPedido();
    const directoAListo = `${APROBAR.replace("'aprobado'", "'listo'")}, ${LISTO.replace("estado = 'listo', ", "")}`;
    await expect(actualizar(id, directoAListo)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: un pedido sin cambio de estado no se actualiza (ningún estado pasa a sí mismo salvo el reintento)", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, "motivo = motivo")).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(await pedidoEn("aprobado"), "estado = 'aprobado'")).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: un reintento suma un intento, y entrar en curso sin sumarlo falla", async () => {
    const id = await pedidoEn("en-curso");
    await expect(actualizar(id, "estado = 'en-curso'")).rejects.toMatchObject(CHECK);
    await expect(
      actualizar(await pedidoEn("aprobado"), "estado = 'en-curso', en_curso_en = now()"),
    ).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: los estados finales no se mueven", async () => {
    const vencido = await pedidoEn("vencido");
    for (const estado of ["listo", "en-curso", "fallido", "pedido"]) {
      await expect(actualizar(vencido, `estado = '${estado}'`)).rejects.toMatchObject(PROHIBIDO);
    }
  });
});

describe("fallido solo desde aprobado o en curso", () => {
  it("REQ-PLA-011: `aprobado` → `fallido` con motivo pasa", async () => {
    const id = await pedidoEn("aprobado");
    await actualizar(id, FALLIDO);
    expect(await fila(id)).toMatchObject({ estado: "fallido", motivo_de_falla: "Sin espacio en el almacén" });
  });

  it("REQ-PLA-011: `en-curso` → `fallido` con motivo pasa", async () => {
    const id = await pedidoEn("en-curso");
    await actualizar(id, FALLIDO);
    expect(await fila(id)).toMatchObject({ estado: "fallido" });
  });

  it("REQ-PLA-011: sin motivo, o con un motivo vacío, `aprobado` y `en-curso` → `fallido` fallan", async () => {
    for (const estado of ["aprobado", "en-curso"] as const) {
      const id = await pedidoEn(estado);
      await expect(actualizar(id, "estado = 'fallido', fallido_en = now()")).rejects.toMatchObject(CHECK);
      await expect(
        actualizar(id, "estado = 'fallido', motivo_de_falla = '  ', fallido_en = now()"),
      ).rejects.toMatchObject(CHECK);
    }
  });

  it("REQ-PLA-011: `pedido` → `fallido` falla: un pedido sin aprobar termina sin cambiar", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, FALLIDO)).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(id)).toMatchObject({ estado: "pedido" });
  });

  it("REQ-PLA-011: `rechazado`, `listo` y `vencido` → `fallido` fallan", async () => {
    for (const estado of ["rechazado", "listo", "vencido"] as const) {
      await expect(actualizar(await pedidoEn(estado), FALLIDO)).rejects.toMatchObject(PROHIBIDO);
    }
  });
});

describe("cuatro ojos al resolver", () => {
  it("REQ-PLA-011: aprobar con `resuelto_por` igual a `pedido_por` falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, APROBAR.replace(BETO, ANA))).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, RECHAZAR.replace(BETO, ANA))).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: aprobar o rechazar con `resuelto_por` nulo falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, "estado = 'aprobado'")).rejects.toMatchObject(PROHIBIDO);
    await expect(
      actualizar(id, `estado = 'aprobado', resuelto_por_empresa = '${EMPRESA}', resuelto_en = now()`),
    ).rejects.toMatchObject(PROHIBIDO);
    await expect(
      actualizar(
        id,
        `estado = 'rechazado', resuelto_por_empresa = '${EMPRESA}', resuelto_en = now(),
        motivo_de_resolucion = 'No'`,
      ),
    ).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: resolver sin la fecha de la resolución falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, APROBAR.replace(", resuelto_en = now()", ""))).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un rechazo sin motivo, o con un motivo vacío, falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, RECHAZAR.replace("'No corresponde todavía'", "null"))).rejects.toMatchObject(CHECK);
    await expect(actualizar(id, RECHAZAR.replace("'No corresponde todavía'", "'   '"))).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: al resolver, la empresa de `resuelto_por` tiene que ser la del pedido", async () => {
    const id = await nuevoPedido();
    await expect(
      actualizar(id, APROBAR.replace(`resuelto_por_empresa = '${EMPRESA}'`, "resuelto_por_empresa = 'otra'")),
    ).rejects.toMatchObject(CHECK);
    await expect(
      actualizar(id, APROBAR.replace(`resuelto_por_empresa = '${EMPRESA}'`, "resuelto_por_empresa = null")),
    ).rejects.toMatchObject(CHECK);
  });
});

describe("campos congelados", () => {
  it("REQ-PLA-011: cambiar `pedido_por` falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, `${APROBAR}, pedido_por = 'usuario:carla'`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: cambiar `incluye_reservados`, el alcance, el motivo o la fecha del pedido falla", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, `${APROBAR}, incluye_reservados = false`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, `${APROBAR}, motivo = 'Otro'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, `${APROBAR}, pedido_en = now() - interval '1 day'`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: cambiar `empresa_id` falla, en `pedido` y en un estado posterior", async () => {
    const id = await nuevoPedido();
    await expect(
      actualizar(
        id,
        APROBAR.replace(`resuelto_por_empresa = '${EMPRESA}'`, "resuelto_por_empresa = 'otra'") +
          ", empresa_id = 'otra'",
      ),
    ).rejects.toMatchObject(PROHIBIDO);
    const aprobado = await pedidoEn("aprobado");
    await expect(
      actualizar(aprobado, `${EN_CURSO}, empresa_id = 'otra', resuelto_por_empresa = 'otra'`),
    ).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(aprobado)).toMatchObject({ empresa_id: EMPRESA, estado: "aprobado" });
  });

  it("REQ-PLA-011: `resuelto_por` ya fijado no cambia", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${EN_CURSO}, resuelto_por = 'usuario:carla'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, `${EN_CURSO}, resuelto_en = now() + interval '1 hour'`)).rejects.toMatchObject(
      PROHIBIDO,
    );
  });

  it("REQ-PLA-011: la empresa de `resuelto_por` ya fijada no cambia, aunque `resuelto_por` no cambie", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${EN_CURSO}, resuelto_por_empresa = 'otra'`)).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(id)).toMatchObject({ resuelto_por: BETO, resuelto_por_empresa: EMPRESA });
  });

  it("REQ-PLA-011: el motivo de un rechazo ya fijado no cambia", async () => {
    const id = await pedidoEn("rechazado");
    await expect(actualizar(id, "motivo_de_resolucion = 'Otro'")).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `clave` o `version` ya fijadas no cambian", async () => {
    const clave = await pedidoEn("listo");
    await expect(actualizar(clave, `${VENCIDO}, clave = 'exportaciones/otra.tar'`)).rejects.toMatchObject(PROHIBIDO);
    const version = await pedidoEn("listo");
    await expect(actualizar(version, `${VENCIDO}, version = 'v2'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(version, `${VENCIDO}, clave = null`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `listo` exige clave, versión, vencimiento y manifiesto", async () => {
    for (const falta of ["clave", "version", "vence_el", "manifiesto"]) {
      const id = await pedidoEn("en-curso");
      const sinElCampo = LISTO.replace(new RegExp(`\\b${falta} = [^,]+`), `${falta} = null`);
      expect(sinElCampo).not.toBe(LISTO);
      await expect(actualizar(id, sinElCampo), falta).rejects.toMatchObject(CHECK);
    }
  });
});
