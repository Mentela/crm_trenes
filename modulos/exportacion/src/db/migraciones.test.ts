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

// T1-166 (migración 0003): cada transición escribe solo las columnas de su estado destino; lo demás queda congelado
// (técnico 9.2.6: el pedido es la constancia de la entrega; ADR 0016). 42501: lo rechaza el trigger before update,
// que corre antes que los `check`; 23514: lo rechaza un `check` (o el chequeo de coherencia del trigger).
describe("congelado por estado (T1-166)", () => {
  it("REQ-PLA-011: `listo` → `vencido` que cambia el manifiesto falla con 42501", async () => {
    const id = await pedidoEn("listo");
    await expect(actualizar(id, `${VENCIDO}, manifiesto = '{"otro": 1}'::jsonb`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `listo` → `vencido` que cambia `vence_el` falla con 42501", async () => {
    const id = await pedidoEn("listo");
    await expect(actualizar(id, `${VENCIDO}, vence_el = vence_el + interval '1 year'`)).rejects.toMatchObject(
      PROHIBIDO,
    );
  });

  it("REQ-PLA-011: `listo` → `vencido` que cambia `listo_en` falla con 42501", async () => {
    const id = await pedidoEn("listo");
    await expect(actualizar(id, `${VENCIDO}, listo_en = listo_en - interval '1 day'`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `aprobado` → `en-curso` que carga `listo_en` falla con 42501", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${EN_CURSO}, listo_en = now()`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `aprobado` → `en-curso` que carga `fallido_en` falla con 42501", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${EN_CURSO}, fallido_en = now()`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `aprobado` → `en-curso` que carga `vencido_en` falla con 42501", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${EN_CURSO}, vencido_en = now()`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: cargar `clave` o `version` en `aprobado` o en `en-curso` falla con 42501", async () => {
    const aprobado = await pedidoEn("aprobado");
    await expect(actualizar(aprobado, `${EN_CURSO}, clave = 'exportaciones/x.tar'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(aprobado, `${EN_CURSO}, version = 'v1'`)).rejects.toMatchObject(PROHIBIDO);
    const enCurso = await pedidoEn("en-curso");
    await expect(actualizar(enCurso, `${EN_CURSO}, clave = 'exportaciones/x.tar'`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(enCurso, `${EN_CURSO}, version = 'v1'`)).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(enCurso)).toMatchObject({ clave: null, version: null, intentos: 1 });
  });

  it("REQ-PLA-011: un `check` pide el archivo nulo en `pedido`, `aprobado`, `rechazado` y `en-curso`, no en `fallido`", async () => {
    const { rows } = await base.pool.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'exportacion.pedidos'::regclass and conname = 'archivo_solo_desde_listo'`,
    );
    const def = String(rows[0]?.def);
    for (const parte of ["'pedido'", "'aprobado'", "'rechazado'", "'en-curso'"]) expect(def).toContain(parte);
    for (const columna of ["clave", "version", "vence_el", "manifiesto", "listo_en"]) expect(def).toContain(columna);
    expect(def).not.toContain("'fallido'");
  });

  it("REQ-PLA-011: pasar de `en-curso` a `fallido` cargando `clave` falla con 42501", async () => {
    const id = await pedidoEn("en-curso");
    await expect(actualizar(id, `${FALLIDO}, clave = 'exportaciones/x.tar'`)).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(id)).toMatchObject({ estado: "en-curso", clave: null });
  });

  it("REQ-PLA-011: `aprobado` → `fallido` que carga `en_curso_en` o `vencido_en` falla con 42501", async () => {
    const id = await pedidoEn("aprobado");
    await expect(actualizar(id, `${FALLIDO}, en_curso_en = now()`)).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, `${FALLIDO}, vencido_en = now()`)).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: `en-curso` → `listo` que reescribe `en_curso_en` falla con 42501", async () => {
    const id = await pedidoEn("en-curso");
    await expect(actualizar(id, `${LISTO}, en_curso_en = now() + interval '1 minute'`)).rejects.toMatchObject(
      PROHIBIDO,
    );
  });

  it("REQ-PLA-011: la falla y el vencimiento ya fijados no cambian", async () => {
    const fallido = await pedidoEn("aprobado");
    await actualizar(fallido, FALLIDO);
    await expect(actualizar(fallido, "motivo_de_falla = 'Otro'")).rejects.toMatchObject(PROHIBIDO);
    const vencido = await pedidoEn("vencido");
    await expect(actualizar(vencido, "vencido_en = now() + interval '1 day'")).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: dos entradas sucesivas en `en-curso` reescriben `en_curso_en` e `intentos` (1 → 2) y pasan", async () => {
    const id = await pedidoEn("en-curso");
    const antes = await fila(id);
    await actualizar(
      id,
      "estado = 'en-curso', intentos = intentos + 1, en_curso_en = en_curso_en + interval '1 minute'",
    );
    const despues = await fila(id);
    expect(antes).toMatchObject({ intentos: 1 });
    expect(despues).toMatchObject({ estado: "en-curso", intentos: 2 });
    expect((despues.en_curso_en as Date).getTime()).toBeGreaterThan((antes.en_curso_en as Date).getTime());
  });

  it("REQ-PLA-011: un reintento que baja `intentos` falla con 42501", async () => {
    const id = await pedidoEn("en-curso");
    await actualizar(id, EN_CURSO);
    await expect(actualizar(id, "estado = 'en-curso', intentos = 1, en_curso_en = now()")).rejects.toMatchObject(
      PROHIBIDO,
    );
  });

  it("REQ-PLA-011: un reintento que deja `intentos` igual falla con 23514 (lo fija el test existente del reintento)", async () => {
    const id = await pedidoEn("en-curso");
    await expect(
      actualizar(id, "estado = 'en-curso', en_curso_en = en_curso_en + interval '1 minute'"),
    ).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un reintento que salta `intentos` falla con 23514", async () => {
    const id = await pedidoEn("en-curso");
    await expect(
      actualizar(id, "estado = 'en-curso', intentos = intentos + 2, en_curso_en = en_curso_en + interval '1 minute'"),
    ).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un reintento que retrasa `en_curso_en` falla con 42501", async () => {
    const id = await pedidoEn("en-curso");
    await expect(
      actualizar(id, "estado = 'en-curso', intentos = intentos + 1, en_curso_en = en_curso_en - interval '1 minute'"),
    ).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: las transiciones válidas siguen pasando y cada una deja intacto lo de los otros estados", async () => {
    const id = await pedidoEn("listo");
    const listo = await fila(id);
    await actualizar(id, VENCIDO);
    const vencido = await fila(id);
    const intactas = ["resuelto_por", "resuelto_en", "en_curso_en", "intentos", "clave", "version", "vence_el"];
    for (const columna of [...intactas, "manifiesto", "listo_en"]) {
      expect(vencido[columna], columna).toEqual(listo[columna]);
    }
    expect(vencido).toMatchObject({ estado: "vencido", motivo_de_falla: null, fallido_en: null });

    const fallido = await pedidoEn("en-curso");
    await actualizar(fallido, FALLIDO);
    expect(await fila(fallido)).toMatchObject({ estado: "fallido", clave: null, listo_en: null, vencido_en: null });
  });
});

describe("cuatro ojos sin variantes del id (T1-166)", () => {
  it("REQ-PLA-011: aprobar con `resuelto_por` igual a `pedido_por` con espacios al borde falla con 42501", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, APROBAR.replace(`'${BETO}'`, `' ${ANA} '`))).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(id)).toMatchObject({ estado: "pedido", resuelto_por: null });
  });

  it("REQ-PLA-011: aprobar o rechazar con `resuelto_por` igual a `pedido_por` en mayúsculas falla con 42501", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, APROBAR.replace(`'${BETO}'`, "' Usuario:Ana'"))).rejects.toMatchObject(PROHIBIDO);
    await expect(actualizar(id, RECHAZAR.replace(`'${BETO}'`, "'USUARIO:ANA'"))).rejects.toMatchObject(PROHIBIDO);
  });

  it("REQ-PLA-011: resolver con un `resuelto_por` de otra persona fuera de formato falla con 23514", async () => {
    const id = await nuevoPedido();
    await expect(actualizar(id, APROBAR.replace(`'${BETO}'`, "'Usuario:Beto'"))).rejects.toMatchObject(CHECK);
    await expect(actualizar(id, APROBAR.replace(`'${BETO}'`, `' ${BETO}'`))).rejects.toMatchObject(CHECK);
  });

  const insertarPor = (pedidoPor: string) =>
    app(
      `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo)
       values ($1, $2, $3, 'completa', true, 'Entrega')`,
      [randomUUID(), EMPRESA, pedidoPor],
    );

  it("REQ-PLA-011: un insert con `pedido_por` con espacios al borde falla con 23514", async () => {
    await expect(insertarPor(` ${ANA}`)).rejects.toMatchObject(CHECK);
    await expect(insertarPor(`${ANA} `)).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un insert con `pedido_por` en mayúsculas falla con 23514", async () => {
    await expect(insertarPor("Usuario:Ana")).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: un insert con caracteres que no son de un `sub` falla con 23514", async () => {
    await expect(insertarPor("usuario ana")).rejects.toMatchObject(CHECK);
    await expect(insertarPor("usuario:ana\n")).rejects.toMatchObject(CHECK);
    await expect(insertarPor("usuario;ana")).rejects.toMatchObject(CHECK);
    await expect(insertarPor("usuario:añá")).rejects.toMatchObject(CHECK);
  });

  it("REQ-PLA-011: los uuid de Keycloak y los ids de prueba cumplen el formato", async () => {
    await insertarPor("6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a01");
    await insertarPor("usuario:u-conc-a");
    await insertarPor("f:proveedor:ana.perez@empresa_1");
  });
});

describe("fechas en su estado (T1-166)", () => {
  it("REQ-PLA-011: una resolución con `resuelto_en` anterior a `pedido_en` falla con 23514", async () => {
    const id = await nuevoPedido();
    await expect(
      actualizar(id, APROBAR.replace("resuelto_en = now()", "resuelto_en = now() - interval '1 day'")),
    ).rejects.toMatchObject(CHECK);
    await expect(
      actualizar(id, RECHAZAR.replace("resuelto_en = now()", "resuelto_en = now() - interval '1 day'")),
    ).rejects.toMatchObject(CHECK);
    expect(await fila(id)).toMatchObject({ estado: "pedido" });
  });
});

describe("listo → fallido solo por archivo no disponible (T1-149, migración 0004)", () => {
  const fallarPorArchivo = (id: string, motivo: string | null, extra = "") =>
    actualizar(id, `estado = 'fallido', motivo_de_falla = $2, fallido_en = now()${extra}`, [motivo]);

  it("REQ-PLA-011: `listo` → `fallido` con el motivo `archivo-no-disponible` pasa y deja el archivo como estaba", async () => {
    const id = await pedidoEn("listo");
    const listo = await fila(id);
    await fallarPorArchivo(id, "archivo-no-disponible");
    const fallido = await fila(id);
    expect(fallido).toMatchObject({ estado: "fallido", motivo_de_falla: "archivo-no-disponible" });
    expect(fallido.fallido_en).toEqual(expect.any(Date));
    for (const columna of ["clave", "version", "vence_el", "manifiesto", "listo_en", "intentos", "resuelto_por"]) {
      expect(fallido[columna], columna).toEqual(listo[columna]);
    }
  });

  it("REQ-PLA-011: `listo` → `fallido` sin motivo falla y el pedido sigue `listo`", async () => {
    const id = await pedidoEn("listo");
    await expect(fallarPorArchivo(id, null)).rejects.toMatchObject(PROHIBIDO);
    expect(await fila(id)).toMatchObject({ estado: "listo", motivo_de_falla: null });
  });

  it("REQ-PLA-011: `listo` → `fallido` con cualquier otro motivo, aun con un espacio o mayúsculas de más, falla", async () => {
    const id = await pedidoEn("listo");
    for (const motivo of ["archivo-no-disponible ", " archivo-no-disponible", "Archivo-No-Disponible", "otro", ""]) {
      await expect(fallarPorArchivo(id, motivo), JSON.stringify(motivo)).rejects.toMatchObject(PROHIBIDO);
    }
    expect(await fila(id)).toMatchObject({ estado: "listo" });
  });

  it("REQ-PLA-011: `listo` → `fallido` por archivo que cambia la clave, el vencimiento o el manifiesto falla con 42501", async () => {
    const id = await pedidoEn("listo");
    for (const extra of [
      ", clave = 'otra.tar'",
      ", vence_el = vence_el + interval '1 day'",
      ", manifiesto = '{}'::jsonb",
    ]) {
      await expect(fallarPorArchivo(id, "archivo-no-disponible", extra), extra).rejects.toMatchObject(PROHIBIDO);
    }
    expect(await fila(id)).toMatchObject({ estado: "listo" });
  });

  it("REQ-PLA-011: `pedido`, `rechazado` y `vencido` → `fallido` siguen fallando, aun con `archivo-no-disponible`", async () => {
    const pedido = await nuevoPedido();
    for (const id of [pedido, await pedidoEn("rechazado"), await pedidoEn("vencido")]) {
      await expect(fallarPorArchivo(id, "archivo-no-disponible")).rejects.toMatchObject(PROHIBIDO);
    }
    expect(await fila(pedido)).toMatchObject({ estado: "pedido" });
  });
});

describe("fechas en el orden de los estados (T1-184, migración 0005)", () => {
  // Cada regla es un `check` con nombre: el error lo nombra en `constraint`, además del SQLSTATE 23514.
  const fueraDeOrden = (constraint: string) => ({ code: "23514", constraint });

  it("REQ-PLA-011: entrar en curso con `en_curso_en` anterior a `resuelto_en` falla con 23514 y el pedido sigue aprobado", async () => {
    const id = await pedidoEn("aprobado");
    await expect(
      actualizar(id, "estado = 'en-curso', intentos = intentos + 1, en_curso_en = resuelto_en - interval '1 second'"),
    ).rejects.toMatchObject(fueraDeOrden("orden_en_curso_tras_resolucion"));
    expect(await fila(id)).toMatchObject({ estado: "aprobado", intentos: 0, en_curso_en: null });
  });

  it("REQ-PLA-011: quedar listo con `listo_en` anterior a `en_curso_en` falla con 23514 y el pedido sigue en curso", async () => {
    const id = await pedidoEn("en-curso");
    await expect(
      actualizar(id, LISTO.replace("listo_en = now()", "listo_en = en_curso_en - interval '1 second'")),
    ).rejects.toMatchObject(fueraDeOrden("orden_listo_tras_en_curso"));
    expect(await fila(id)).toMatchObject({ estado: "en-curso", listo_en: null });
  });

  it("REQ-PLA-011: fallar desde en curso con `fallido_en` anterior a `en_curso_en` falla con 23514", async () => {
    const id = await pedidoEn("en-curso");
    await expect(
      actualizar(id, FALLIDO.replace("fallido_en = now()", "fallido_en = en_curso_en - interval '1 second'")),
    ).rejects.toMatchObject(fueraDeOrden("orden_fallido_tras_lo_anterior"));
    expect(await fila(id)).toMatchObject({ estado: "en-curso", fallido_en: null });
  });

  it("REQ-PLA-011: fallar desde aprobado (nunca en curso) con `fallido_en` anterior a `resuelto_en` falla con 23514", async () => {
    const id = await pedidoEn("aprobado");
    await expect(
      actualizar(id, FALLIDO.replace("fallido_en = now()", "fallido_en = resuelto_en - interval '1 second'")),
    ).rejects.toMatchObject(fueraDeOrden("orden_fallido_tras_lo_anterior"));
    expect(await fila(id)).toMatchObject({ estado: "aprobado", fallido_en: null });
  });

  it("REQ-PLA-011: fallar desde listo por archivo no disponible con `fallido_en` anterior a `listo_en` falla con 23514", async () => {
    const id = await pedidoEn("listo");
    await expect(
      actualizar(
        id,
        "estado = 'fallido', motivo_de_falla = 'archivo-no-disponible', fallido_en = listo_en - interval '1 second'",
      ),
    ).rejects.toMatchObject(fueraDeOrden("orden_fallido_tras_lo_anterior"));
    expect(await fila(id)).toMatchObject({ estado: "listo", fallido_en: null });
  });

  it("REQ-PLA-011: vencer con `vencido_en` anterior a `listo_en` falla con 23514 y el pedido sigue listo", async () => {
    const id = await pedidoEn("listo");
    await expect(
      actualizar(id, "estado = 'vencido', vencido_en = listo_en - interval '1 second'"),
    ).rejects.toMatchObject(fueraDeOrden("orden_vencido_tras_listo"));
    expect(await fila(id)).toMatchObject({ estado: "listo", vencido_en: null });
  });

  it("REQ-PLA-011: las transiciones válidas pasan aun con la fecha igual a la del estado anterior", async () => {
    const vencido = await pedidoEn("aprobado");
    await actualizar(vencido, "estado = 'en-curso', intentos = intentos + 1, en_curso_en = resuelto_en");
    await actualizar(vencido, LISTO.replace("listo_en = now()", "listo_en = en_curso_en"));
    await actualizar(vencido, "estado = 'vencido', vencido_en = listo_en");
    const fechas = await fila(vencido);
    expect(fechas).toMatchObject({ estado: "vencido" });
    expect(fechas.en_curso_en).toEqual(fechas.resuelto_en);
    expect(fechas.listo_en).toEqual(fechas.en_curso_en);
    expect(fechas.vencido_en).toEqual(fechas.listo_en);

    const desdeAprobado = await pedidoEn("aprobado");
    await actualizar(desdeAprobado, FALLIDO.replace("fallido_en = now()", "fallido_en = resuelto_en"));
    const desdeEnCurso = await pedidoEn("en-curso");
    await actualizar(desdeEnCurso, FALLIDO.replace("fallido_en = now()", "fallido_en = en_curso_en"));
    const desdeListo = await pedidoEn("listo");
    await actualizar(
      desdeListo,
      "estado = 'fallido', motivo_de_falla = 'archivo-no-disponible', fallido_en = listo_en",
    );
    for (const id of [desdeAprobado, desdeEnCurso, desdeListo]) {
      expect(await fila(id)).toMatchObject({ estado: "fallido" });
    }
  });

  it("REQ-PLA-011: las transiciones válidas con `now()` siguen pasando de punta a punta, también el reintento", async () => {
    for (const estado of ["rechazado", "aprobado", "en-curso", "listo", "vencido"] as const) {
      expect(await fila(await pedidoEn(estado))).toMatchObject({ estado });
    }
    const reintento = await pedidoEn("en-curso");
    await actualizar(reintento, EN_CURSO);
    await actualizar(reintento, FALLIDO);
    expect(await fila(reintento)).toMatchObject({ estado: "fallido", intentos: 2 });
  });
});

describe("ninguna fecha del pedido es infinita (T1-184, migración 0005)", () => {
  // PostgreSQL acepta 'infinity' y '-infinity' en timestamptz: un pedido que nunca vence o que se resolvió antes de
  // todo. El `check` `fechas_finitas` las rechaza en todas las columnas de fecha con 23514; PostgreSQL evalúa los
  // `check` por orden alfabético de nombre, así que lo nombra aun cuando la fecha también quedaría fuera de orden.
  const INFINITA = { code: "23514", constraint: "fechas_finitas" };
  const INFINITOS = ["infinity", "-infinity"] as const;

  it("REQ-PLA-011: `pedido_en` infinito en el insert falla con 23514", async () => {
    for (const infinito of INFINITOS) {
      const id = randomUUID();
      await expect(
        app(
          `insert into exportacion.pedidos (id, empresa_id, pedido_por, alcance, incluye_reservados, motivo, pedido_en)
           values ($1, $2, $3, 'completa', true, 'Fin de la concesión', $4)`,
          [id, EMPRESA, ANA, infinito],
        ),
        infinito,
      ).rejects.toMatchObject(INFINITA);
      expect(await fila(id), infinito).toBeUndefined();
    }
  });

  it("REQ-PLA-011: `resuelto_en` infinito al aprobar o rechazar falla con 23514", async () => {
    const id = await nuevoPedido();
    for (const infinito of INFINITOS) {
      for (const resolucion of [APROBAR, RECHAZAR]) {
        await expect(
          actualizar(id, resolucion.replace("resuelto_en = now()", "resuelto_en = $2"), [infinito]),
          infinito,
        ).rejects.toMatchObject(INFINITA);
      }
    }
    expect(await fila(id)).toMatchObject({ estado: "pedido", resuelto_en: null });
  });

  it("REQ-PLA-011: `en_curso_en` infinito al entrar en curso falla con 23514", async () => {
    const id = await pedidoEn("aprobado");
    for (const infinito of INFINITOS) {
      await expect(
        actualizar(id, EN_CURSO.replace("en_curso_en = now()", "en_curso_en = $2"), [infinito]),
        infinito,
      ).rejects.toMatchObject(INFINITA);
    }
    expect(await fila(id)).toMatchObject({ estado: "aprobado", en_curso_en: null });
  });

  it("REQ-PLA-011: `vence_el` o `listo_en` infinitos al quedar listo fallan con 23514", async () => {
    const id = await pedidoEn("en-curso");
    for (const infinito of INFINITOS) {
      for (const [columna, valor] of [
        ["vence_el", "now() + interval '7 days'"],
        ["listo_en", "now()"],
      ] as const) {
        await expect(
          actualizar(id, LISTO.replace(`${columna} = ${valor}`, `${columna} = $2`), [infinito]),
          `${columna} ${infinito}`,
        ).rejects.toMatchObject(INFINITA);
      }
    }
    expect(await fila(id)).toMatchObject({ estado: "en-curso", vence_el: null, listo_en: null });
  });

  it("REQ-PLA-011: `fallido_en` infinito al fallar, desde aprobado, en curso o listo, falla con 23514", async () => {
    const aprobado = await pedidoEn("aprobado");
    const enCurso = await pedidoEn("en-curso");
    const listo = await pedidoEn("listo");
    for (const infinito of INFINITOS) {
      for (const id of [aprobado, enCurso]) {
        await expect(
          actualizar(id, FALLIDO.replace("fallido_en = now()", "fallido_en = $2"), [infinito]),
          infinito,
        ).rejects.toMatchObject(INFINITA);
      }
      await expect(
        actualizar(listo, "estado = 'fallido', motivo_de_falla = 'archivo-no-disponible', fallido_en = $2", [infinito]),
        infinito,
      ).rejects.toMatchObject(INFINITA);
    }
    expect(await fila(aprobado)).toMatchObject({ estado: "aprobado", fallido_en: null });
    expect(await fila(enCurso)).toMatchObject({ estado: "en-curso", fallido_en: null });
    expect(await fila(listo)).toMatchObject({ estado: "listo", fallido_en: null });
  });

  it("REQ-PLA-011: `vencido_en` infinito al vencer falla con 23514", async () => {
    const id = await pedidoEn("listo");
    for (const infinito of INFINITOS) {
      await expect(actualizar(id, "estado = 'vencido', vencido_en = $2", [infinito]), infinito).rejects.toMatchObject(
        INFINITA,
      );
    }
    expect(await fila(id)).toMatchObject({ estado: "listo", vencido_en: null });
  });
});
