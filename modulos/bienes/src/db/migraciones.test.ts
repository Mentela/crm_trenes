// El esquema `bienes` contra una base efímera real (ADR 0006): un bien ni una versión se borran, una versión solo se
// cierra una vez, la empresa no cambia, la forma de la ubicación según el tipo también la sostiene la base y lo que ve
// la aplicación (crm_app) no incluye borrar.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMO_QUEDA_EL_PDF } from "../dominio/cierreDePdf.ts";
import { esLaMismaPersona } from "../dominio/pedidoDeCongelamiento.ts";
import { fuenteDeMigracionesBienes } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const id = (n: number) => `bie_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const bien = (n: number, empresa = "concesionaria") =>
  base.pool.query(
    `insert into bienes.bienes (id, empresa_id, linea, ramal, registrado_por, registrado_en, actualizado_en)
     values ($1, $2, 'belgrano', 'c3', 'usuario:u', now(), now())`,
    [id(n), empresa],
  );

type Version = {
  bien: number;
  numero?: number;
  empresa?: string;
  tipo?: string;
  ramal?: string | null;
  km?: number | null;
  lat?: number | null;
  lon?: number | null;
  desde?: string;
  hasta?: string | null;
};

const version = (v: Version) =>
  base.pool.query(
    `insert into bienes.versiones_bien
       (bien_id, numero, empresa_id, clase, linea, tipo, descripcion, ramal, km, lat, lon, autor, vigente_desde,
        vigente_hasta)
     values ($1, $2, $3, 'transferido', 'belgrano', $4, 'Un bien', $5, $6, $7, $8, 'usuario:u', $9, $10)`,
    [
      id(v.bien),
      v.numero ?? 1,
      v.empresa ?? "concesionaria",
      v.tipo ?? "via",
      v.ramal === undefined ? "c3" : v.ramal,
      v.km === undefined ? 10 : v.km,
      v.lat ?? null,
      v.lon ?? null,
      v.desde ?? "2027-03-01T12:00:00Z",
      v.hasta ?? null,
    ],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "bienes"].includes(f.esquema));
  await base.migrar(fuentes);
  await bien(1);
  await version({ bien: 1 });
});

afterAll(() => base?.cerrar());

describe("esquema bienes", () => {
  it("la API y el worker descubren las migraciones del módulo, después de las de red", async () => {
    const fuentes = await descubrirFuentes(raiz);
    expect(fuentes).toContainEqual(fuenteDeMigracionesBienes);
    const esquemas = fuentes.map((f) => f.esquema);
    expect(esquemas.indexOf("red")).toBeLessThan(esquemas.indexOf("bienes"));
  });

  it("REQ-BIE-001: la base rechaza el DELETE y el TRUNCATE de un bien y de sus versiones", async () => {
    for (const tabla of ["bienes", "versiones_bien"]) {
      await expect(base.pool.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no admite DELETE"),
      });
      await expect(base.pool.query(`truncate bienes.${tabla} cascade`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no admite TRUNCATE"),
      });
    }
  });

  it("REQ-BIE-001: la aplicación lee, agrega y edita, pero ni siquiera tiene permiso de borrar", async () => {
    await expect(base.poolApp.query("delete from bienes.versiones_bien")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from bienes.bienes")).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.poolApp.query("select numero from bienes.versiones_bien where bien_id = $1", [id(1)]);
    expect(rows).toEqual([{ numero: 1 }]);
  });

  it("REQ-BIE-001: una versión no se modifica; solo se cierra una vez, y no antes de empezar", async () => {
    await bien(2);
    await version({ bien: 2 });
    await expect(
      base.pool.query("update bienes.versiones_bien set descripcion = 'Otro' where bien_id = $1", [id(2)]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("una versión no cambia") });
    await expect(
      base.pool.query("update bienes.versiones_bien set vigente_hasta = '2027-02-01T00:00:00Z' where bien_id = $1", [
        id(2),
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(
      "update bienes.versiones_bien set vigente_hasta = '2027-04-01T00:00:00Z' where bien_id = $1",
      [id(2)],
    );
    await expect(
      base.pool.query("update bienes.versiones_bien set vigente_hasta = '2027-05-01T00:00:00Z' where bien_id = $1", [
        id(2),
      ]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya está cerrada") });
  });

  it("REQ-BIE-001: un bien tiene una sola versión vigente y no repite un número", async () => {
    await expect(version({ bien: 1, numero: 2 })).rejects.toMatchObject({ code: "23505" });
    await expect(version({ bien: 1, numero: 1, hasta: "2028-01-01T00:00:00Z" })).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("la empresa de un bien no cambia, y cada versión repite la de su bien", async () => {
    await expect(
      base.pool.query("update bienes.bienes set empresa_id = 'otra' where id = $1", [id(1)]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambian") });
    await bien(3);
    await expect(version({ bien: 3, empresa: "otra" })).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-BIE-001: la base exige la ubicación según el tipo aunque el código fallara", async () => {
    await bien(4);
    // Una vía sin ramal ni km, o con coordenadas; un ramal sin km.
    await expect(version({ bien: 4, ramal: null, km: null })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, lat: -26.8, lon: -65.2 })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, km: null })).rejects.toMatchObject({ code: "23514" });
    // Un vehículo con ramal; un inmueble sin ubicación; una coordenada sin la otra.
    await expect(version({ bien: 4, tipo: "vehiculo" })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, tipo: "inmueble", ramal: null, km: null })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(version({ bien: 4, tipo: "inmueble", ramal: null, km: null, lat: -26.8 })).rejects.toMatchObject({
      code: "23514",
    });
    // Un vehículo por línea y un inmueble por coordenadas entran.
    await version({ bien: 4, tipo: "vehiculo", ramal: null, km: null });
    await bien(5);
    await version({ bien: 5, tipo: "inmueble", ramal: null, km: null, lat: -26.8, lon: -65.2 });
  });

  it("cada tabla lleva su empresa, línea y ramal, con índice por el alcance", async () => {
    const { rows } = await base.pool.query(
      `select indexname, indexdef from pg_indexes
        where schemaname = 'bienes' and indexname like '%_por_alcance' order by indexname`,
    );
    expect(rows.map((r) => r.indexname)).toEqual([
      "bienes_por_alcance",
      "ocupaciones_por_alcance",
      "reclamos_de_la_ac_por_alcance",
      "versiones_bien_por_alcance",
    ]);
    for (const r of rows) expect(r.indexdef).toContain("(empresa_id, linea, ramal)");
    const { rows: columnas } = await base.pool.query(
      `select table_name, column_name, is_nullable from information_schema.columns
        where table_schema = 'bienes' and column_name in ('empresa_id', 'linea', 'ramal')
        order by table_name, column_name`,
    );
    expect(columnas).toEqual([
      // T1-44: los avisos del informe conjunto son de toda la línea; el relevamiento y el ocupante se autorizan a
      // través de su bien y su ocupación.
      // T1-167: el acta del inventario inicial y la comunicación de su huella son de la línea, como el inventario.
      { table_name: "actas_de_inventario_inicial", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "actas_de_inventario_inicial", column_name: "linea", is_nullable: "NO" },
      { table_name: "avisos_informe_conjunto", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "avisos_informe_conjunto", column_name: "linea", is_nullable: "NO" },
      { table_name: "bienes", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "bienes", column_name: "linea", is_nullable: "NO" },
      { table_name: "bienes", column_name: "ramal", is_nullable: "YES" },
      // T1-133: cada bien de un informe cerrado, con la línea que tenía al cierre.
      { table_name: "bienes_de_informe_conjunto", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "bienes_de_informe_conjunto", column_name: "linea", is_nullable: "NO" },
      // T1-76: las fotos y las observaciones se autorizan a través de su bien; el informe conjunto es de toda la línea.
      { table_name: "comunicaciones_de_la_huella", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "comunicaciones_de_la_huella", column_name: "linea", is_nullable: "NO" },
      { table_name: "fotos_de_observacion", column_name: "empresa_id", is_nullable: "NO" },
      // T1-398: las fotos de un pedido de cierre se autorizan a través de su bien.
      { table_name: "fotos_de_pedido_de_cierre", column_name: "empresa_id", is_nullable: "NO" },
      // T1-423: una guardada que se perdió se autoriza a través de su bien.
      { table_name: "fotos_guardadas_perdidas", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "informes_conjuntos", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "informes_conjuntos", column_name: "linea", is_nullable: "NO" },
      // T1-217: la intención de cada PDF del acta es de la línea, como el acta.
      { table_name: "intenciones_de_pdf_del_acta", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "intenciones_de_pdf_del_acta", column_name: "linea", is_nullable: "NO" },
      // T1-77: el inventario inicial es de toda la línea, como el informe conjunto del que sale.
      { table_name: "inventarios_iniciales", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "inventarios_iniciales", column_name: "linea", is_nullable: "NO" },
      { table_name: "observaciones", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "ocupaciones", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "ocupaciones", column_name: "linea", is_nullable: "NO" },
      { table_name: "ocupaciones", column_name: "ramal", is_nullable: "YES" },
      { table_name: "ocupantes", column_name: "empresa_id", is_nullable: "NO" },
      // T1-534: un PDF asentado que se perdió, con su empresa; la línea es la de su intención.
      { table_name: "pdfs_asentados_perdidos", column_name: "empresa_id", is_nullable: "NO" },
      // T1-398: un pedido de cierre de fotos es de una línea.
      { table_name: "pedidos_de_cierre_de_fotos", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "pedidos_de_cierre_de_fotos", column_name: "linea", is_nullable: "NO" },
      // T1-534: un pedido de cierre de un PDF del acta es de la línea entera.
      { table_name: "pedidos_de_cierre_de_pdf", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "pedidos_de_cierre_de_pdf", column_name: "linea", is_nullable: "NO" },
      // T1-476: el pedido de congelar el inventario inicial es de la línea entera.
      { table_name: "pedidos_de_congelamiento", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "pedidos_de_congelamiento", column_name: "linea", is_nullable: "NO" },
      { table_name: "reclamos_de_la_ac", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "reclamos_de_la_ac", column_name: "linea", is_nullable: "NO" },
      { table_name: "reclamos_de_la_ac", column_name: "ramal", is_nullable: "YES" },
      { table_name: "relevamientos", column_name: "empresa_id", is_nullable: "NO" },
      // T1-499: un texto de la auditoría se autoriza por el registro del que salió.
      { table_name: "textos_de_la_auditoria", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "versiones_bien", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "versiones_bien", column_name: "linea", is_nullable: "NO" },
      { table_name: "versiones_bien", column_name: "ramal", is_nullable: "YES" },
    ]);
  });
});

describe("relevamiento y ocupación (T1-44)", () => {
  const ocu = (n: number) => `ocu_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const rlv = (n: number) => `rlv_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  const relevamiento = (n: number, bienN: number, extra: { existencia?: string; empresa?: string } = {}) =>
    base.pool.query(
      `insert into bienes.relevamientos (id, bien_id, empresa_id, existencia, registrado_por, registrado_en,
         actualizado_por, actualizado_en)
       values ($1, $2, $3, $4, 'usuario:u', now(), 'usuario:u', now())`,
      [rlv(n), id(bienN), extra.empresa ?? "concesionaria", extra.existencia ?? "no_relevada"],
    );

  type Zona = { poligono?: string | null; ramal?: string | null; zonaRamal?: string | null; desde?: number | null };
  const ocupacion = (n: number, bienN: number, zona: Zona = {}, caracter = "usurpacion") =>
    base.pool.query(
      `insert into bienes.ocupaciones (id, bien_id, empresa_id, linea, ramal, zona_poligono, zona_ramal, zona_km_desde,
         zona_km_hasta, caracter, registrada_por, registrada_en, actualizada_por, actualizada_en)
       values ($1, $2, 'concesionaria', 'belgrano', $3, $4, $5, $6, $7, $8, 'usuario:u', now(), 'usuario:u', now())`,
      [
        ocu(n),
        id(bienN),
        zona.ramal === undefined ? "c3" : zona.ramal,
        zona.poligono === undefined ? '{"type":"Polygon","coordinates":[]}' : zona.poligono,
        zona.zonaRamal ?? null,
        zona.desde ?? null,
        zona.desde === undefined || zona.desde === null ? null : zona.desde + 1,
        caracter,
      ],
    );

  beforeAll(async () => {
    await bien(20);
    await version({ bien: 20 });
  });

  it("REQ-BIE-003: un relevamiento por bien, de la empresa del bien; uno relevado sin estados, fecha ni responsable no entra", async () => {
    await relevamiento(1, 20);
    await expect(relevamiento(2, 20)).rejects.toMatchObject({ code: "23505" });
    await bien(21);
    await expect(relevamiento(3, 21, { empresa: "otra" })).rejects.toMatchObject({ code: "23503" });
    await expect(relevamiento(4, 21, { existencia: "verificada" })).rejects.toMatchObject({ code: "23514" });
    await expect(relevamiento(5, 21, { existencia: "faltante" })).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query("update bienes.relevamientos set empresa_id = 'otra' where id = $1", [rlv(1)]),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-BIE-004: una ocupación no se guarda sin zona ni carácter, y el ramal de un tramo es el suyo", async () => {
    await ocupacion(1, 20);
    await expect(ocupacion(2, 20, { poligono: null })).rejects.toMatchObject({ code: "23514" });
    await expect(ocupacion(3, 20, {}, "desconocido")).rejects.toMatchObject({ code: "23514" });
    await expect(ocupacion(4, 20, {}, "otra")).rejects.toMatchObject({ code: "23514" });
    await expect(ocupacion(5, 20, { poligono: null, zonaRamal: "c14", desde: 1 })).rejects.toMatchObject({
      code: "23514",
    });
    await ocupacion(6, 20, { poligono: null, ramal: "c14", zonaRamal: "c14", desde: 1 });
  });

  it("REQ-BIE-004: la identidad de los ocupantes vive en una tabla marcada reservado", async () => {
    const { rows } = await base.pool.query("select obj_description('bienes.ocupantes'::regclass) as comentario");
    expect(rows[0].comentario).toMatch(/^reservado: /);
  });

  it("REQ-BIE-003 y REQ-BIE-004: ningún registro se borra, y la aplicación ni siquiera tiene permiso de borrar", async () => {
    // Un registro en cada tabla: el trigger por fila solo corre si hay filas que borrar.
    await base.pool.query(
      `insert into bienes.ocupantes (ocupacion_id, empresa_id, identidad, registrado_por, registrado_en,
         actualizado_por, actualizado_en)
       values ($1, 'concesionaria', 'Una persona', 'usuario:u', now(), 'usuario:u', now())`,
      [ocu(1)],
    );
    await base.pool.query(
      `insert into bienes.avisos_informe_conjunto (id, empresa_id, linea, estado, vence, sin_relevar, registrado_en)
       values ('aic_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', 'por_vencer', now(), 1, now())`,
    );
    await expect(base.pool.query("update bienes.avisos_informe_conjunto set sin_relevar = 0")).rejects.toMatchObject({
      code: "42501",
    });
    for (const tabla of ["relevamientos", "ocupaciones", "ocupantes", "avisos_informe_conjunto"]) {
      await expect(base.pool.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`truncate bienes.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    const { rows } = await base.poolApp.query("select count(*)::int as n from bienes.ocupantes");
    expect(rows).toEqual([{ n: 1 }]);
  });
});

describe("informe conjunto y observaciones (T1-76)", () => {
  const obs = (n: number) => `obs_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const inc = (n: number) => `inc_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  const observacion = (n: number, empresa = "concesionaria") =>
    base.pool.query(
      `insert into bienes.observaciones (id, bien_id, empresa_id, texto, anexo_campo, anexo_valor, registrada_por,
         registrada_en)
       values ($1, $2, $3, 'Techo caído', 'estado', 'Bueno', 'usuario:u', now())`,
      [obs(n), id(30), empresa],
    );

  const fob = (n: number) => `fob_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  // T1-135: toda foto nace pendiente, con la clave, el tipo y el tamaño de su archivo.
  const foto = (
    n: number,
    huella: string,
    empresa = "concesionaria",
    archivo = `'bienes/f/${n}.jpg', 'image/jpeg', 10`,
  ) =>
    base.pool.query(
      `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
         registrada_por, registrada_en, archivo_clave, tipo, tamano)
       values ($1, $2, $3, $4, 'a.jpg', 'Ana', now(), 'usuario:u', now(), ${archivo})`,
      [fob(n), obs(1), empresa, huella],
    );

  const informe = (n: number) =>
    base.pool.query(
      `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por,
         cerrado_en)
       values ($1, 'concesionaria', 'belgrano', '{"bienes":[]}', 1, 0, 'usuario:u', now())`,
      [inc(n)],
    );

  beforeAll(async () => {
    await bien(30);
    await version({ bien: 30 });
  });

  it("REQ-BIE-005: una observación es de la empresa de su bien, y cada foto lleva una huella SHA-256 que no se repite", async () => {
    await expect(observacion(2, "otra")).rejects.toMatchObject({ code: "23503" });
    await observacion(1);
    await expect(foto(1, "no-es-una-huella")).rejects.toMatchObject({ code: "23514" });
    await foto(2, "a".repeat(64));
    await expect(foto(3, "a".repeat(64))).rejects.toMatchObject({ code: "23505" });
    await expect(foto(4, "b".repeat(64), "otra")).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-BIE-003: un solo informe por empresa y línea", async () => {
    await informe(1);
    await expect(informe(2)).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-BIE-003 y REQ-BIE-005: el informe, las observaciones y sus fotos no cambian ni se borran, y la aplicación solo lee y agrega", async () => {
    for (const tabla of ["informes_conjuntos", "observaciones", "fotos_de_observacion"]) {
      await expect(base.pool.query(`update bienes.${tabla} set empresa_id = empresa_id`)).rejects.toMatchObject({
        code: "42501",
      });
      await expect(base.pool.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`truncate bienes.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`update bienes.${tabla} set empresa_id = empresa_id`)).rejects.toMatchObject({
        code: "42501",
      });
      const { rows } = await base.poolApp.query(`select count(*)::int as n from bienes.${tabla}`);
      expect(rows).toEqual([{ n: 1 }]);
    }
  });

  it("REQ-BIE-005: una foto nace pendiente con su archivo y solo pasa a guardada con la versión del almacén (T1-135)", async () => {
    // Sin archivo, o naciendo guardada o con versión, saltearía la intención de carga previa a la subida.
    await expect(foto(10, "c".repeat(64), "concesionaria", "null, null, null")).rejects.toMatchObject({
      code: "23514",
    });
    await expect(
      base.pool.query(
        `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
           registrada_por, registrada_en, archivo_clave, tipo, tamano, estado)
         values ($1, $2, 'concesionaria', $3, 'a.jpg', 'Ana', now(), 'usuario:u', now(), 'bienes/f/11.jpg',
           'image/jpeg', 10, 'guardada')`,
        [fob(11), obs(1), "c".repeat(64)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      foto(12, "c".repeat(64), "concesionaria", "'bienes/f/12.pdf', 'application/pdf', 10"),
    ).rejects.toMatchObject({ code: "23514" });
    // Una clave nombra un solo archivo.
    await expect(foto(13, "c".repeat(64), "concesionaria", "'bienes/f/2.jpg', 'image/jpeg', 10")).rejects.toMatchObject(
      {
        code: "23505",
      },
    );

    const guardar = (cambios: string) =>
      base.poolApp.query(`update bienes.fotos_de_observacion set ${cambios} where id = $1`, [fob(2)]);
    // La aplicación no la guarda sin versión, ni cambia otra cosa al guardarla.
    await expect(guardar("estado = 'guardada'")).rejects.toMatchObject({ code: "42501" });
    await expect(
      guardar(`estado = 'guardada', archivo_version = 'v1', huella = '${"d".repeat(64)}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(guardar("archivo_version = 'v1'")).rejects.toMatchObject({ code: "42501" });
    await guardar("estado = 'guardada', archivo_version = 'v1'");
    // Guardada, ya no cambia: ni otra versión ni volver a pendiente.
    await expect(guardar("archivo_version = 'v2'")).rejects.toMatchObject({ code: "42501" });
    await expect(guardar("estado = 'pendiente', archivo_version = null")).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.poolApp.query(
      "select estado, archivo_version from bienes.fotos_de_observacion where id = $1",
      [fob(2)],
    );
    expect(rows).toEqual([{ estado: "guardada", archivo_version: "v1" }]);
  });

  it("REQ-BIE-005: una pendiente cuyo archivo no llegó se marca fallida, sin versión, y la misma foto se puede volver a cargar (T1-135)", async () => {
    const e = "e".repeat(64);
    await foto(20, e);
    // Mientras está pendiente, la misma foto no se repite en la observación.
    await expect(foto(21, e)).rejects.toMatchObject({ code: "23505" });

    const cambiar = (n: number, cambios: string) =>
      base.poolApp.query(`update bienes.fotos_de_observacion set ${cambios} where id = $1`, [fob(n)]);
    // Fallida no lleva versión ni cambia otra cosa; una guardada no pasa a fallida.
    await expect(cambiar(20, "estado = 'fallida', archivo_version = 'v1'")).rejects.toMatchObject({ code: "42501" });
    await expect(cambiar(20, "estado = 'fallida', nombre = 'otra.jpg'")).rejects.toMatchObject({ code: "42501" });
    await expect(cambiar(2, "estado = 'fallida', archivo_version = null")).rejects.toMatchObject({ code: "42501" });
    await cambiar(20, "estado = 'fallida'");
    // Fallida es final: no vuelve a pendiente ni pasa a guardada.
    await expect(cambiar(20, "estado = 'pendiente'")).rejects.toMatchObject({ code: "42501" });
    await expect(cambiar(20, "estado = 'guardada', archivo_version = 'v1'")).rejects.toMatchObject({ code: "42501" });

    // La fallida ya no ocupa la huella: la misma foto se vuelve a cargar, con otra clave, y no se repite otra vez.
    await foto(22, e);
    await expect(foto(23, e)).rejects.toMatchObject({ code: "23505" });
    const { rows } = await base.poolApp.query(
      "select id, estado from bienes.fotos_de_observacion where huella = $1 order by secuencia",
      [e],
    );
    expect(rows).toEqual([
      { id: fob(20), estado: "fallida" },
      { id: fob(22), estado: "pendiente" },
    ]);
  });

  it("REQ-BIE-005: una foto nace con su último intento en el registro y, pendiente, solo lo adelanta sin cambiar nada más (T1-204)", async () => {
    const f = "f".repeat(64);
    await foto(30, f);
    const marcas = async (n: number) =>
      (
        await base.poolApp.query(
          "select registrada_en, intentada_en, estado from bienes.fotos_de_observacion where id = $1",
          [fob(n)],
        )
      ).rows[0];
    const alNacer = await marcas(30);
    expect(alNacer.intentada_en).toEqual(alNacer.registrada_en);
    // No nace con otro intento que el de su registro.
    await expect(
      base.pool.query(
        `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
           registrada_por, registrada_en, intentada_en, archivo_clave, tipo, tamano)
         values ($1, $2, 'concesionaria', $3, 'a.jpg', 'Ana', now(), 'usuario:u', now(), now() + interval '1 hour',
           'bienes/f/31.jpg', 'image/jpeg', 10)`,
        [fob(31), obs(1), "9".repeat(64)],
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const cambiar = (n: number, cambios: string) =>
      base.poolApp.query(`update bienes.fotos_de_observacion set ${cambios} where id = $1`, [fob(n)]);
    // El reintento adelanta el intento; nunca lo atrasa ni cambia otra cosa a la vez.
    await expect(cambiar(30, "intentada_en = intentada_en - interval '1 minute'")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      cambiar(30, "intentada_en = intentada_en + interval '1 minute', nombre = 'otra.jpg'"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      cambiar(
        30,
        "intentada_en = intentada_en + interval '1 minute', registrada_en = registrada_en + interval '1 minute'",
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await cambiar(30, "intentada_en = intentada_en + interval '10 minutes'");
    const reintentada = await marcas(30);
    expect(reintentada.registrada_en).toEqual(alNacer.registrada_en);
    expect(reintentada.intentada_en.getTime() - alNacer.registrada_en.getTime()).toBe(10 * 60 * 1000);
    // Al guardarse o fallar, el intento queda como estaba; una guardada ya no lo cambia.
    await expect(
      cambiar(30, "estado = 'guardada', archivo_version = 'v1', intentada_en = intentada_en + interval '1 minute'"),
    ).rejects.toMatchObject({ code: "42501" });
    await cambiar(30, "estado = 'guardada', archivo_version = 'v1'");
    await expect(cambiar(30, "intentada_en = intentada_en + interval '1 minute'")).rejects.toMatchObject({
      code: "42501",
    });

    // La conciliación busca las pendientes por la antigüedad de su último intento.
    const { rows } = await base.pool.query(
      "select indexdef from pg_indexes where schemaname = 'bienes' and indexname = 'fotos_de_observacion_pendientes'",
    );
    expect(rows[0]?.indexdef).toContain("(empresa_id, intentada_en)");
    expect(rows[0]?.indexdef).toContain("WHERE (estado = 'pendiente'::text)");
  });

  it("REQ-BIE-005: las fotos se cuentan por quién y cuándo las registró, y la marca de un rechazo auditado por el tope no cambia ni se borra (T1-273)", async () => {
    const { rows } = await base.pool.query(
      "select indexdef from pg_indexes where schemaname = 'bienes' and indexname = 'fotos_de_observacion_por_quien_registra'",
    );
    expect(rows[0]?.indexdef).toContain("(registrada_por, registrada_en)");

    await base.poolApp.query(
      "insert into bienes.rechazos_de_cargas_de_fotos (actor, rechazado_en) values ('usuario:u', now())",
    );
    await expect(
      base.poolApp.query("insert into bienes.rechazos_de_cargas_de_fotos (actor, rechazado_en) values ('', now())"),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query("update bienes.rechazos_de_cargas_de_fotos set rechazado_en = now()"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.rechazos_de_cargas_de_fotos")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.pool.query("truncate bienes.rechazos_de_cargas_de_fotos")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.poolApp.query("delete from bienes.rechazos_de_cargas_de_fotos")).rejects.toMatchObject({
      code: "42501",
    });
    const contadas = await base.poolApp.query("select count(*)::int as n from bienes.rechazos_de_cargas_de_fotos");
    expect(contadas.rows).toEqual([{ n: 1 }]);
  });
});

describe("inventario inicial y reclamos de la AC (T1-77)", () => {
  const inc = (n: number) => `inc_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const bii = (n: number) => `bii_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const rac = (n: number) => `rac_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const aii = (n: number) => `aii_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const chi = (n: number) => `chi_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const huella = (letra: string) => letra.repeat(64);
  const constancias = JSON.stringify([{ parte: "concesionario" }, { parte: "concedente" }, { parte: "bcyl" }]);

  const pci = (n: number) => `pci_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  /**
   * Un inventario congelado por dos personas (T1-478): el pedido, el inventario y la confirmación, en una transacción.
   * `sinTriggers`: solo las restricciones de las tablas, sin las reglas de los triggers.
   */
  async function inventario(
    n: number,
    {
      informe = inc(70),
      linea = "urquiza",
      huellaDelRegistro = huella("c") as string | null,
      sinTriggers = false,
    } = {},
  ) {
    const cliente = await base.pool.connect();
    try {
      await cliente.query("begin");
      if (sinTriggers) await cliente.query("set local session_replication_role = replica");
      await cliente.query(
        `insert into bienes.pedidos_de_congelamiento (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
           referencia_del_acta, huella, pedido_por, pedido_en)
         values ($1, 'concesionaria', $2, $3, '2027-05-31', 'Acta 1', $4, 'usuario:ana', now())`,
        [pci(n), linea, informe, huella("a")],
      );
      await cliente.query(
        `insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
           referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en,
           auditoria_secuencia, auditoria_huella, pedido_id, pedido_por)
         values ($1, 'concesionaria', $2, $3, '2027-05-31', 'Acta 1', '{"bienes":[]}', $4, 1, 0, 'usuario:u', now(),
           1, $5, $6, 'usuario:ana')`,
        [bii(n), linea, informe, huella("a"), huellaDelRegistro, pci(n)],
      );
      await cliente.query(
        `update bienes.pedidos_de_congelamiento set estado = 'confirmado', respondido_por = 'usuario:u',
           respondido_en = now(), inventario_id = $2 where id = $1`,
        [pci(n), bii(n)],
      );
      await cliente.query("commit");
    } catch (error) {
      await cliente.query("rollback");
      throw error;
    } finally {
      cliente.release();
    }
  }

  const actaFirmada = (n: number, inventarioN = 1, constanciasDelActa = constancias, pool = base.pool) =>
    pool.query(
      `insert into bienes.actas_de_inventario_inicial (id, inventario_id, empresa_id, linea, huella_del_contenido,
         archivo_clave, archivo_version, archivo_huella, archivo_tamano, constancias, cargada_por, cargada_en,
         auditoria_secuencia, auditoria_huella)
       values ($1, $2, 'concesionaria', 'urquiza', $3, 'bienes/acta.pdf', 'v1', $4, 10, $5, 'usuario:u', now(), 2, $6)`,
      [aii(n), bii(inventarioN), huella("a"), huella("d"), constanciasDelActa, huella("e")],
    );

  const comunicacion = (n: number, destinatarios = ["cnrt", "concedente", "bcyl"], pool = base.pool) =>
    pool.query(
      `insert into bienes.comunicaciones_de_la_huella (id, inventario_id, acta_id, empresa_id, linea, medio,
         destinatarios, fecha_de_envio, huella_del_contenido, huella_del_acta, constancia_clave, constancia_version,
         constancia_huella, constancia_tamano, registrada_por, registrada_en, auditoria_secuencia, auditoria_huella)
       values ($1, $2, $3, 'concesionaria', 'urquiza', 'carta_documento', $4, '2027-06-01', $5, $6,
         'bienes/constancia.pdf', 'v1', $7, 10, 'usuario:u', now(), 3, $8)`,
      [chi(n), bii(1), aii(1), destinatarios, huella("a"), huella("d"), huella("f"), huella("b")],
    );

  const reclamo = (n: number, empresa = "concesionaria") =>
    base.pool.query(
      `insert into bienes.reclamos_de_la_ac (id, bien_id, empresa_id, linea, ramal, fecha, referencia, descripcion,
         registrado_por, registrado_en, actualizado_por, actualizado_en)
       values ($1, $2, $3, 'belgrano', 'c3', '2027-08-01', 'Nota CNRT 1', 'Durmientes', 'usuario:u', now(),
         'usuario:u', now())`,
      [rac(n), id(70), empresa],
    );

  beforeAll(async () => {
    await bien(70);
    await version({ bien: 70 });
    for (const [n, linea] of [
      [70, "urquiza"],
      [71, "san-martin"],
    ] as const) {
      await base.pool.query(
        `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia,
           cerrado_por, cerrado_en)
         values ($1, 'concesionaria', $2, '{"bienes":[]}', 1, 0, 'usuario:u', now())`,
        [inc(n), linea],
      );
    }
  });

  it("REQ-BIE-007: el estado de una versión es de la escala, o ninguno", async () => {
    await bien(71);
    const conEstado = (estado: string | null) =>
      base.pool.query(
        `insert into bienes.versiones_bien (bien_id, numero, empresa_id, clase, linea, tipo, descripcion, ramal, km,
           autor, vigente_desde, estado)
         values ($1, 1, 'concesionaria', 'transferido', 'belgrano', 'via', 'Un bien', 'c3', 10, 'usuario:u', now(), $2)`,
        [id(71), estado],
      );
    await expect(conEstado("excelente")).rejects.toMatchObject({ code: "23514" });
    await conEstado("fuera_de_servicio");
  });

  it("REQ-BIE-006: un inventario inicial por empresa y línea, con el registro completo de su congelamiento, y que no cambia ni se borra", async () => {
    await expect(inventario(2, { huellaDelRegistro: null })).rejects.toMatchObject({
      code: "23514",
      constraint: "registro_del_congelamiento_completo",
    });
    await inventario(1);
    // El segundo no llega ni a pedirse; y si se saltearan los triggers, la unicidad de la tabla lo rechaza igual.
    const segundo = { informe: inc(71), linea: "urquiza" };
    await expect(inventario(3, segundo)).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("una línea sin inventario congelado"),
    });
    await expect(inventario(3, { ...segundo, sinTriggers: true })).rejects.toMatchObject({
      code: "23505",
      constraint: "un_inventario_inicial_por_linea",
    });
    await expect(
      base.pool.query("update bienes.inventarios_iniciales set huella = $1", ["b".repeat(64)]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.inventarios_iniciales")).rejects.toMatchObject({ code: "42501" });
    // Con `cascade`, como las demás tablas: el acta y la comunicación (T1-167) la referencian.
    await expect(base.pool.query("truncate bienes.inventarios_iniciales cascade")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.poolApp.query("delete from bienes.inventarios_iniciales")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.poolApp.query("update bienes.inventarios_iniciales set linea = linea")).rejects.toMatchObject({
      code: "42501",
    });
    // ADR 0017: el inventario ya no guarda «firmas» que arme el servidor.
    const { rows } = await base.pool.query(
      `select column_name from information_schema.columns
        where table_schema = 'bienes' and table_name = 'inventarios_iniciales' and column_name ilike '%firma%'`,
    );
    expect(rows).toEqual([]);
  });

  it("REQ-BIE-006: un acta cargada por inventario, con la constancia de las tres partes, que no cambia ni se borra", async () => {
    await expect(actaFirmada(2, 1, "[]")).rejects.toMatchObject({ code: "23514" });
    await expect(
      actaFirmada(2, 1, JSON.stringify([{ parte: "concesionario" }, { parte: "concedente" }])),
    ).rejects.toMatchObject({ code: "23514" });
    await actaFirmada(1, 1, constancias, base.poolApp);
    await expect(actaFirmada(3)).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.pool.query("update bienes.actas_de_inventario_inicial set constancias = '[]'"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.actas_de_inventario_inicial")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.pool.query("truncate bienes.actas_de_inventario_inicial cascade")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.poolApp.query("delete from bienes.actas_de_inventario_inicial")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.poolApp.query("update bienes.actas_de_inventario_inicial set linea = linea"),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-BIE-006: la comunicación de la huella va por un medio del 34.3 a la CNRT, el Concedente o BCyL, y no cambia ni se borra", async () => {
    await expect(comunicacion(2, [])).rejects.toMatchObject({ code: "23514" });
    await expect(comunicacion(2, ["cnrt", "prensa"])).rejects.toMatchObject({ code: "23514" });
    await comunicacion(1, ["cnrt", "concedente", "bcyl"], base.poolApp);
    await comunicacion(3, ["cnrt"], base.poolApp);
    await expect(
      base.pool.query("update bienes.comunicaciones_de_la_huella set medio = 'nota_con_cargo'"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.comunicaciones_de_la_huella")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.poolApp.query("delete from bienes.comunicaciones_de_la_huella")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.poolApp.query("update bienes.comunicaciones_de_la_huella set linea = linea"),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-BIE-006: la intención de un PDF del acta nace pendiente, solo pasa a asentada, huerfana o fallida, una por clave, y no se borra", async () => {
    const ipa = (n: number) => `ipa_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const intencion = (n: number, opciones: { tipo?: string; documento?: string; estado?: string } = {}) =>
      base.poolApp.query(
        `insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
           archivo_clave, huella, tamano, registrada_por, registrada_en${opciones.estado ? ", estado" : ""})
         values ($1, $2, 'concesionaria', 'urquiza', $3, $4, $5, $6, 10, 'usuario:u', now()
           ${opciones.estado ? ", $7" : ""})`,
        [
          ipa(n),
          bii(1),
          opciones.tipo ?? "acta",
          opciones.documento ?? aii(10 + n),
          `bienes/intencion-${n}.pdf`,
          huella("a"),
          ...(opciones.estado ? [opciones.estado] : []),
        ],
      );
    await expect(intencion(1, { estado: "asentada" })).rejects.toMatchObject({ code: "23514" });
    await expect(intencion(1, { tipo: "constancia-de-envio" })).rejects.toMatchObject({ code: "23514" });
    await expect(intencion(1, { tipo: "otro" })).rejects.toMatchObject({ code: "23514" });
    for (const n of [1, 2, 3]) await intencion(n);
    await intencion(4, { tipo: "constancia-de-envio", documento: chi(14) });
    await expect(
      base.poolApp.query(
        `insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
           archivo_clave, huella, tamano, registrada_por, registrada_en)
         values ($1, $2, 'concesionaria', 'urquiza', 'acta', $3, 'bienes/intencion-1.pdf', $4, 10, 'usuario:u', now())`,
        [ipa(5), bii(1), aii(15), huella("a")],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    const marcar = (n: number, estado: string) =>
      base.poolApp.query("update bienes.intenciones_de_pdf_del_acta set estado = $2 where id = $1", [ipa(n), estado]);
    await marcar(1, "asentada");
    await marcar(2, "huerfana");
    await marcar(3, "fallida");
    // Las tres son finales, y nada más cambia.
    await expect(marcar(1, "huerfana")).rejects.toMatchObject({ code: "42501" });
    await expect(marcar(2, "pendiente")).rejects.toMatchObject({ code: "42501" });
    await expect(marcar(4, "pendiente")).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.poolApp.query(
        "update bienes.intenciones_de_pdf_del_acta set estado = 'asentada', huella = $2 where id = $1",
        [ipa(4), huella("b")],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.intenciones_de_pdf_del_acta")).rejects.toMatchObject({
      code: "42501",
    });
    // Con `cascade`: desde T1-534 otras tablas la referencian, y sin él Postgres lo rechaza antes que el trigger. El
    // mensaje, porque el 42501 solo también lo daría el trigger de una de esas tablas.
    await expect(base.pool.query("truncate bienes.intenciones_de_pdf_del_acta cascade")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("bienes.intenciones_de_pdf_del_acta no admite TRUNCATE"),
    });
    await expect(base.poolApp.query("delete from bienes.intenciones_de_pdf_del_acta")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-BIE-007: un reclamo es de la empresa de su bien, la empresa no cambia y no se borra", async () => {
    await expect(reclamo(2, "otra")).rejects.toMatchObject({ code: "23503" });
    await reclamo(1);
    await base.poolApp.query("update bienes.reclamos_de_la_ac set descripcion = 'Rieles' where id = $1", [rac(1)]);
    await expect(
      base.pool.query("update bienes.reclamos_de_la_ac set empresa_id = 'otra' where id = $1", [rac(1)]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query("delete from bienes.reclamos_de_la_ac")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from bienes.reclamos_de_la_ac")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-BIE-007: la base no deja cambiar la fecha, la referencia ni el estado constatado de un reclamo, ni el bien de uno constatado", async () => {
    await reclamo(3);
    for (const cambio of ["fecha = '2025-01-01'", "referencia = 'Otra nota'", "estado_constatado = 'bueno'"]) {
      await expect(
        base.poolApp.query(`update bienes.reclamos_de_la_ac set ${cambio} where id = $1`, [rac(3)]),
      ).rejects.toMatchObject({ code: "42501" });
    }
    // Sin constatación el bien se puede corregir; con constatación, la constatación es de ese bien.
    await bien(72);
    await base.poolApp.query("update bienes.reclamos_de_la_ac set bien_id = $2 where id = $1", [rac(3), id(72)]);
    await base.pool.query(
      `insert into bienes.reclamos_de_la_ac (id, bien_id, empresa_id, linea, ramal, fecha, referencia, descripcion,
         estado_constatado, registrado_por, registrado_en, actualizado_por, actualizado_en)
       values ($1, $2, 'concesionaria', 'belgrano', 'c3', '2027-08-01', 'Nota CNRT 2', 'Durmientes', 'malo',
         'usuario:u', now(), 'usuario:u', now())`,
      [rac(4), id(70)],
    );
    await expect(
      base.poolApp.query("update bienes.reclamos_de_la_ac set bien_id = $2 where id = $1", [rac(4), id(72)]),
    ).rejects.toMatchObject({ code: "42501" });
    await base.poolApp.query("update bienes.reclamos_de_la_ac set descripcion = 'Rieles' where id = $1", [rac(4)]);
  });

  it("REQ-BIE-007: un acta de constatación por reclamo con huella única entre reclamos, que confirma otra persona y que no cambia ni se borra; con ella el reclamo no cambia de bien", async () => {
    const cra = (n: number) => `cra_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const ccr = (n: number) => `ccr_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const constatacion = (n: number, reclamoN: number, huellaDelActa: string, pool = base.pool) =>
      pool.query(
        `insert into bienes.constataciones_de_reclamo (id, reclamo_id, estado_constatado, constato_nombre,
           constato_cargo, fecha_de_constatacion, archivo_clave, archivo_version, archivo_huella, archivo_tamano,
           cargada_por, cargada_en, auditoria_secuencia, auditoria_huella)
         values ($1, $2, 'regular', 'Ana Pérez', 'Inspectora', '2027-08-01', 'bienes/constatacion.pdf', 'v1', $3, 10,
           'usuario:carga', now(), 4, $4)`,
        [cra(n), rac(reclamoN), huellaDelActa, huella("e")],
      );
    const confirmacion = (n: number, constatacionN: number, reclamoN: number, por: string, pool = base.pool) =>
      pool.query(
        `insert into bienes.confirmaciones_de_constatacion (id, constatacion_id, reclamo_id, confirmada_por,
           confirmada_en, auditoria_secuencia, auditoria_huella)
         values ($1, $2, $3, $4, now(), 5, $5)`,
        [ccr(n), cra(constatacionN), rac(reclamoN), por, huella("f")],
      );
    await reclamo(5);
    await reclamo(6);
    // Los reclamos cargados sin acta siguen sin ella: la migración no inventa actas.
    const { rows: sinActa } = await base.pool.query("select count(*)::int as n from bienes.constataciones_de_reclamo");
    expect(sinActa).toEqual([{ n: 0 }]);
    await expect(constatacion(9, 5, "no es una huella")).rejects.toMatchObject({ code: "23514" });
    await constatacion(1, 5, huella("1"), base.poolApp);
    // Una por reclamo, y la misma huella no respalda otro reclamo.
    await expect(constatacion(2, 5, huella("2"))).rejects.toMatchObject({ code: "23505" });
    await expect(constatacion(3, 6, huella("1"))).rejects.toMatchObject({ code: "23505" });
    // Revisión de la PR #248: la huella es única por empresa; en un reclamo de otra empresa, la misma acta se acepta.
    await bien(73, "otra");
    await base.pool.query(
      `insert into bienes.reclamos_de_la_ac (id, bien_id, empresa_id, linea, ramal, fecha, referencia, descripcion,
         registrado_por, registrado_en, actualizado_por, actualizado_en)
       values ($1, $2, 'otra', 'belgrano', 'c3', '2027-08-01', 'Nota CNRT 7', 'Durmientes', 'usuario:u', now(),
         'usuario:u', now())`,
      [rac(7), id(73)],
    );
    await constatacion(4, 7, huella("1"), base.poolApp);
    // Confirma otra persona, y la confirmación es de la constatación de ese reclamo.
    await expect(confirmacion(1, 1, 5, "usuario:carga", base.poolApp)).rejects.toMatchObject({ code: "42501" });
    await expect(confirmacion(1, 1, 6, "usuario:otra")).rejects.toMatchObject({ code: "23514" });
    await confirmacion(1, 1, 5, "usuario:otra", base.poolApp);
    await expect(confirmacion(2, 1, 5, "usuario:tercera")).rejects.toMatchObject({ code: "23505" });
    // Con filas, ni el dueño las cambia ni las borra; en las tres, ni `TRUNCATE` ni la aplicación borrando.
    for (const tabla of ["constataciones_de_reclamo", "confirmaciones_de_constatacion"]) {
      await expect(base.pool.query(`update bienes.${tabla} set reclamo_id = reclamo_id`)).rejects.toMatchObject({
        code: "42501",
      });
      await expect(base.pool.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`update bienes.${tabla} set reclamo_id = reclamo_id`)).rejects.toMatchObject({
        code: "42501",
      });
    }
    for (const tabla of [
      "constataciones_de_reclamo",
      "confirmaciones_de_constatacion",
      "comunicaciones_de_constatacion",
    ]) {
      await expect(base.pool.query(`truncate bienes.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    // Con el acta, el reclamo no cambia de bien.
    await expect(
      base.poolApp.query("update bienes.reclamos_de_la_ac set bien_id = $2 where id = $1", [rac(5), id(72)]),
    ).rejects.toMatchObject({ code: "42501" });
    await base.poolApp.query("update bienes.reclamos_de_la_ac set bien_id = $2 where id = $1", [rac(6), id(72)]);
  });
});

describe("bienes de un informe conjunto cerrado (T1-133)", () => {
  const inc = (n: number) => `inc_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const tabla = "bienes.bienes_de_informe_conjunto";
  const delInforme = (bienN: number, empresa = "concesionaria") =>
    base.pool.query(
      `insert into ${tabla} (informe_id, bien_id, empresa_id, linea, clase) values ($1, $2, $3, 'belgrano', 'transferido')`,
      [inc(90), id(bienN), empresa],
    );

  beforeAll(async () => {
    await bien(90);
    await bien(91, "otra");
    await base.pool.query(
      `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por,
         cerrado_en)
       values ($1, 'concesionaria', 'tren-del-valle', '{"bienes":[]}', 1, 0, 'usuario:u', now())`,
      [inc(90)],
    );
  });

  it("REQ-BIE-005: cada bien del informe es de la empresa del informe y de la del bien, y no cambia ni se borra", async () => {
    await expect(delInforme(91, "otra")).rejects.toMatchObject({ code: "23503" });
    await expect(delInforme(91)).rejects.toMatchObject({ code: "23503" });
    await delInforme(90);
    await expect(delInforme(90)).rejects.toMatchObject({ code: "23505" });
    await expect(base.pool.query(`update ${tabla} set linea = 'urquiza'`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`truncate ${tabla}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`update ${tabla} set linea = linea`)).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.poolApp.query(`select count(*)::int as n from ${tabla}`);
    expect(rows).toEqual([{ n: 1 }]);
  });
});

describe("el cierre manual de fotos perdidas (T1-398)", () => {
  const n36 = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [cdf, fob, obs] = [(n: number) => `cdf_${n36(n)}`, (n: number) => `fob_${n36(n)}`, `obs_${n36(98)}`];
  const PEDIDOS = "bienes.pedidos_de_cierre_de_fotos";
  const ITEMS = "bienes.fotos_de_pedido_de_cierre";

  const foto = (n: number) =>
    base.pool.query(
      `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
         registrada_por, registrada_en, archivo_clave, tipo, tamano)
       values ($1, $2, 'concesionaria', $3, 'a.jpg', 'Ana', now(), 'usuario:u', now(), $4, 'image/jpeg', 10)`,
      [fob(n), obs, String(n).padStart(64, "0"), `bienes/cierre/${n}.jpg`],
    );
  const pedido = (n: number, cantidad = 1, empresa = "concesionaria") =>
    base.poolApp.query(
      `insert into ${PEDIDOS} (id, empresa_id, linea, motivo, cantidad, pedido_por, pedido_en)
       values ($1, $2, 'belgrano', 'Se perdieron', $3, 'usuario:ana', now())`,
      [cdf(n), empresa, cantidad],
    );
  const item = (p: number, f: number, empresa = "concesionaria") =>
    base.poolApp.query(
      `insert into ${ITEMS} (pedido_id, foto_id, empresa_id, hallazgo) values ($1, $2, $3, 'archivo-ausente')`,
      [cdf(p), fob(f), empresa],
    );
  const responder = (p: number, estado: string, por: string | null, motivo: string | null = null) =>
    base.poolApp.query(
      `update ${PEDIDOS} set estado = $2, respondido_por = $3, respondido_en = now(), motivo_del_rechazo = $4
        where id = $1`,
      [cdf(p), estado, por, motivo],
    );
  const cerrar = (f: number) =>
    base.poolApp.query("update bienes.fotos_de_observacion set estado = 'fallida' where id = $1", [fob(f)]);

  beforeAll(async () => {
    await bien(98);
    await base.pool.query(
      `insert into bienes.observaciones (id, bien_id, empresa_id, texto, anexo_campo, anexo_valor, registrada_por,
         registrada_en)
       values ($1, $2, 'concesionaria', 'Techo caído', 'estado', 'Bueno', 'usuario:u', now())`,
      [obs, id(98)],
    );
    for (const n of [981, 982, 983]) await foto(n);
  });

  it("REQ-BIE-005: la base no deja que confirme o rechace quien pidió, ni con otras mayúsculas, ni que cambie quién pidió", async () => {
    await pedido(1);
    await item(1, 981);
    for (const por of ["usuario:ana", "usuario:Ana", " usuario:ana "]) {
      await expect(responder(1, "confirmado", por)).rejects.toMatchObject({ code: "23514" });
      await expect(responder(1, "rechazado", por, "No")).rejects.toMatchObject({ constraint: "responde_otra_persona" });
    }
    await expect(
      base.poolApp.query(`update ${PEDIDOS} set pedido_por = 'usuario:otra' where id = $1`, [cdf(1)]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(responder(1, "confirmado", null)).rejects.toMatchObject({ code: "23514" });
    await expect(responder(1, "rechazado", "usuario:beto")).rejects.toMatchObject({ constraint: "respuesta_completa" });
  });

  it("REQ-BIE-005: un pedido se confirma solo con todas sus fotos cerradas, y se responde una sola vez", async () => {
    await expect(responder(1, "confirmado", "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    await cerrar(981);
    await responder(1, "confirmado", "usuario:beto");
    await expect(responder(1, "rechazado", "usuario:beto", "No")).rejects.toMatchObject({ code: "42501" });
    // Nace abierto: no se inserta ya respondido.
    await expect(
      base.poolApp.query(
        `insert into ${PEDIDOS} (id, empresa_id, linea, motivo, cantidad, pedido_por, pedido_en, estado, respondido_por,
           respondido_en)
         values ($1, 'concesionaria', 'belgrano', 'x', 1, 'usuario:ana', now(), 'confirmado', 'usuario:beto', now())`,
        [cdf(9)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-BIE-005: una foto está en un solo pedido abierto, solo si está pendiente, y el pedido no pasa su cantidad ni el tope", async () => {
    await pedido(2);
    await item(2, 982);
    await expect(item(2, 983)).rejects.toMatchObject({ code: "23514" });
    await pedido(3, 2);
    await expect(item(3, 982)).rejects.toMatchObject({ constraint: "un_pedido_abierto_por_foto" });
    await expect(item(3, 981)).rejects.toMatchObject({ code: "23514" });
    // Con el otro rechazado, la foto se puede volver a pedir.
    await responder(2, "rechazado", "usuario:beto", "Falta buscarla");
    await item(3, 982);
    await expect(pedido(4, 21)).rejects.toMatchObject({ code: "23514" });
    await expect(pedido(4, 0)).rejects.toMatchObject({ code: "23514" });
    await pedido(5, 1, "otra");
    await expect(item(5, 983, "otra")).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-BIE-005: un pedido abierto lo retira solo quien pidió, con motivo y una vez, y su foto queda libre (T1-417)", async () => {
    await foto(984);
    await pedido(6);
    await item(6, 984);
    const retirar = (por: string | null, motivo: string | null, en: string | null = "now") =>
      base.poolApp.query(
        `update ${PEDIDOS} set estado = 'retirado', retirado_por = $2, retirado_en = $4::timestamptz,
           motivo_del_retiro = $3
          where id = $1`,
        [cdf(6), por, motivo, en],
      );
    await expect(retirar("usuario:beto", "Era de otro")).rejects.toMatchObject({ constraint: "retira_quien_pidio" });
    await expect(retirar(null, "x")).rejects.toMatchObject({ constraint: "retiro_completo" });
    await expect(retirar("usuario:ana", null)).rejects.toMatchObject({ constraint: "retiro_completo" });
    await expect(retirar("usuario:ana", "x", null)).rejects.toMatchObject({ constraint: "retiro_completo" });
    for (const motivo of ["", "  ", "\n\t", "x".repeat(1001)]) {
      await expect(retirar("usuario:ana", motivo)).rejects.toMatchObject({ code: "23514" });
    }
    // Un pedido retirado no lleva una respuesta, ni uno respondido un retiro.
    await expect(responder(6, "retirado", "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.poolApp.query(
        `update ${PEDIDOS} set estado = 'rechazado', respondido_por = 'usuario:beto', respondido_en = now(),
           motivo_del_rechazo = 'No', retirado_por = 'usuario:ana', retirado_en = now(), motivo_del_retiro = 'x'
          where id = $1`,
        [cdf(6)],
      ),
    ).rejects.toMatchObject({ constraint: "retiro_completo" });

    await retirar("usuario:ana", "Apareció la copia");
    const { rows } = await base.pool.query("select estado from bienes.fotos_de_observacion where id = $1", [fob(984)]);
    expect(rows).toEqual([{ estado: "pendiente" }]);
    await expect(retirar("usuario:ana", "Otra vez")).rejects.toMatchObject({ code: "42501" });
    await expect(responder(6, "rechazado", "usuario:beto", "No")).rejects.toMatchObject({ code: "42501" });
    await pedido(7);
    await item(7, 984);
  });

  it("REQ-BIE-005: un control salteado es una guardada registrada como perdida, entra solo a un pedido abierto y ninguno de los dos registros cambia ni se borra (T1-423)", async () => {
    const REGISTRADAS = "bienes.fotos_guardadas_perdidas";
    const SALTEADOS = "bienes.controles_salteados_del_cierre";
    const registrar = (f: number, hallazgo = "archivo-ausente", empresa = "concesionaria") =>
      base.poolApp.query(
        `insert into ${REGISTRADAS} (foto_id, empresa_id, hallazgo, registrada_por, registrada_en)
         values ($1, $2, $3, 'usuario:ana', now())`,
        [fob(f), empresa, hallazgo],
      );
    const saltear = (p: number, f: number, control: number, hallazgo = "archivo-ausente") =>
      base.poolApp.query(
        `insert into ${SALTEADOS} (pedido_id, foto_id, control_id, hallazgo) values ($1, $2, $3, $4)`,
        [cdf(p), fob(f), fob(control), hallazgo],
      );
    for (const n of [985, 986]) await foto(n);
    // Una pendiente no es una guardada que se perdió.
    await expect(registrar(986)).rejects.toMatchObject({ code: "23514" });
    await base.poolApp.query(
      "update bienes.fotos_de_observacion set estado = 'guardada', archivo_version = 'v1' where id = $1",
      [fob(986)],
    );
    await expect(registrar(986, "otra-cosa")).rejects.toMatchObject({ code: "23514" });
    await expect(registrar(986, "archivo-ausente", "otra")).rejects.toMatchObject({ code: "23503" });
    await pedido(8);
    await item(8, 985);
    await expect(saltear(8, 985, 986)).rejects.toMatchObject({ code: "23503" });
    await registrar(986);
    await expect(saltear(8, 985, 986, "sin-retencion-compliance")).rejects.toMatchObject({ code: "23503" });
    await expect(saltear(8, 982, 986)).rejects.toMatchObject({ code: "23503" });
    await saltear(8, 985, 986);
    await registrar(986, "sin-retencion-compliance");
    await responder(8, "rechazado", "usuario:beto", "No");
    await foto(987);
    await base.poolApp.query(
      "update bienes.fotos_de_observacion set estado = 'guardada', archivo_version = 'v1' where id = $1",
      [fob(987)],
    );
    await registrar(987);
    // Respondido, ya no se le agrega nada que quien respondió no haya visto.
    await expect(saltear(8, 985, 987)).rejects.toMatchObject({ code: "23514" });
    for (const tabla of [REGISTRADAS, SALTEADOS]) {
      for (const pool of [base.pool, base.poolApp]) {
        await expect(pool.query(`update ${tabla} set hallazgo = hallazgo`)).rejects.toMatchObject({ code: "42501" });
        await expect(pool.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
      }
      await expect(base.pool.query(`truncate ${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-BIE-005: el pedido y sus fotos no se borran, y las fotos del pedido no cambian", async () => {
    for (const tabla of [PEDIDOS, ITEMS]) {
      await expect(base.pool.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`truncate ${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.poolApp.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(base.pool.query(`update ${ITEMS} set hallazgo = 'sin-retencion-compliance'`)).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("el cierre manual de los PDF del acta (T1-534)", () => {
  const n36 = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [cpd, ipa] = [(n: number) => `cpd_${n36(n)}`, (n: number) => `ipa_${n36(n)}`];
  const PEDIDOS = "bienes.pedidos_de_cierre_de_pdf";
  const PERDIDOS = "bienes.pdfs_asentados_perdidos";
  const SALTEADOS = "bienes.controles_salteados_del_cierre_de_pdf";

  /** Una intención más del inventario 1, que congela el describe de T1-77. */
  const intencion = (n: number) =>
    base.poolApp.query(
      `insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
         archivo_clave, huella, tamano, registrada_por, registrada_en)
       values ($1, $2, 'concesionaria', 'urquiza', 'acta', $3, $4, $5, 10, 'usuario:u', now())`,
      [ipa(n), `bii_${n36(1)}`, `aii_${n36(n)}`, `bienes/cierre-${n}.pdf`, "c".repeat(64)],
    );
  const marcar = (n: number, estado: string) =>
    base.poolApp.query("update bienes.intenciones_de_pdf_del_acta set estado = $2 where id = $1", [ipa(n), estado]);
  type Pedido = { hallazgo?: string; quedaria?: string; version?: string | null; empresa?: string; linea?: string };
  const pedido = (n: number, de: number, p: Pedido = {}) =>
    base.poolApp.query(
      `insert into ${PEDIDOS} (id, intencion_id, empresa_id, linea, motivo, hallazgo, quedaria, version_encontrada,
         pedido_por, pedido_en)
       values ($1, $2, $3, $4, 'Se cortó', $5, $6, $7, 'usuario:ana', now())`,
      [
        cpd(n),
        ipa(de),
        p.empresa ?? "concesionaria",
        p.linea ?? "urquiza",
        p.hallazgo ?? "archivo-ausente",
        p.quedaria ?? "fallida",
        p.version ?? null,
      ],
    );
  const responder = (n: number, estado: string, por: string | null, motivo: string | null = null) =>
    base.poolApp.query(
      `update ${PEDIDOS} set estado = $2, respondido_por = $3, respondido_en = now(), motivo_de_la_respuesta = $4
        where id = $1`,
      [cpd(n), estado, por, motivo],
    );
  const registrar = (n: number, hallazgo = "archivo-ausente", empresa = "concesionaria") =>
    base.poolApp.query(
      `insert into ${PERDIDOS} (intencion_id, empresa_id, hallazgo, registrada_por, registrada_en)
       values ($1, $2, $3, 'usuario:ana', now())`,
      [ipa(n), empresa, hallazgo],
    );
  const saltear = (p: number, control: number, hallazgo = "archivo-ausente") =>
    base.poolApp.query(`insert into ${SALTEADOS} (pedido_id, control_id, hallazgo) values ($1, $2, $3)`, [
      cpd(p),
      ipa(control),
      hallazgo,
    ]);

  beforeAll(async () => {
    for (let n = 801; n <= 806; n++) await intencion(n);
    await marcar(803, "asentada");
    await marcar(804, "asentada");
  });

  it("REQ-BIE-006: un pedido es de una sola intención pendiente de su empresa y su línea, uno abierto por PDF, y nunca la deja asentada", async () => {
    await expect(pedido(1, 803)).rejects.toMatchObject({ code: "23514" });
    await expect(pedido(1, 801, { empresa: "otra" })).rejects.toMatchObject({ code: "23514" });
    await expect(pedido(1, 801, { linea: "belgrano" })).rejects.toMatchObject({ code: "23514" });
    for (const [hallazgo, quedaria, version] of [
      ["archivo-ausente", "asentada", null],
      ["archivo-ausente", "huerfana", null],
      ["sin-fila-que-lo-nombre", "fallida", "v1"],
      ["sin-fila-que-lo-nombre", "asentada", "v1"],
      ["otra-cosa", "fallida", "v1"],
    ] as const) {
      await expect(pedido(1, 801, { hallazgo, quedaria, version })).rejects.toMatchObject({
        constraint: "lo_que_queda_segun_el_hallazgo",
      });
    }
    await expect(pedido(1, 801, { version: "v1" })).rejects.toMatchObject({ constraint: "lo_encontrado" });
    await expect(pedido(1, 801, { hallazgo: "sin-fila-que-lo-nombre", quedaria: "huerfana" })).rejects.toMatchObject({
      constraint: "lo_encontrado",
    });
    // Los pares que admite son los del dominio.
    for (const [n, [hallazgo, quedaria]] of Object.entries(COMO_QUEDA_EL_PDF).entries()) {
      await pedido(10 + n, 806, { hallazgo, quedaria, version: hallazgo === "archivo-ausente" ? null : "v1" });
      await responder(10 + n, "retirado", "usuario:ana", "Por error");
    }
    await pedido(1, 801);
    await expect(pedido(2, 801)).rejects.toMatchObject({ constraint: "un_pedido_abierto_por_pdf" });
  });

  it("REQ-BIE-006: la base no deja que confirme o rechace quien pidió, ni con otras mayúsculas, ni que lo retire otra persona, ni confirmarlo sin cerrar el PDF", async () => {
    await pedido(3, 802);
    for (const por of ["usuario:ana", "usuario:Ana", " usuario:ana "]) {
      await expect(responder(3, "rechazado", por, "No")).rejects.toMatchObject({ constraint: "responde_otra_persona" });
    }
    await expect(responder(3, "retirado", "usuario:beto", "No")).rejects.toMatchObject({
      constraint: "retira_quien_pidio",
    });
    await expect(responder(3, "rechazado", "usuario:beto")).rejects.toMatchObject({ constraint: "respuesta_completa" });
    await expect(responder(3, "confirmado", "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    // Tampoco si quedó en otro estado que el que decía.
    await marcar(802, "huerfana");
    await expect(responder(3, "confirmado", "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    await responder(3, "rechazado", "usuario:beto", "No");
    await expect(responder(3, "confirmado", "usuario:beto")).rejects.toMatchObject({ code: "42501" });

    await marcar(801, "fallida");
    for (const por of ["usuario:ana", "usuario:ANA"]) {
      await expect(responder(1, "confirmado", por)).rejects.toMatchObject({ constraint: "responde_otra_persona" });
    }
    for (const columna of ["pedido_por", "motivo", "hallazgo", "intencion_id"]) {
      await expect(
        base.poolApp.query(
          `update ${PEDIDOS} set ${columna} = 'x', estado = 'confirmado', respondido_por = 'usuario:beto',
             respondido_en = now() where id = $1`,
          [cpd(1)],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
    // T1-565: tampoco el tamaño del archivo que se encontró.
    await expect(
      base.poolApp.query(
        `update ${PEDIDOS} set tamano_encontrado = 1, estado = 'confirmado', respondido_por = 'usuario:beto',
           respondido_en = now() where id = $1`,
        [cpd(1)],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await responder(1, "confirmado", "usuario:beto");
  });

  it("REQ-BIE-006: un control salteado es un asentado registrado como perdido, entra solo a un pedido abierto, y nada de esto cambia ni se borra", async () => {
    await expect(registrar(805)).rejects.toMatchObject({ code: "23514" });
    await expect(registrar(803, "otra-cosa")).rejects.toMatchObject({ code: "23514" });
    await expect(registrar(803, "archivo-ausente", "otra")).rejects.toMatchObject({ code: "23514" });
    await pedido(5, 805);
    await expect(saltear(5, 803)).rejects.toMatchObject({ code: "23503" });
    await registrar(803);
    await expect(saltear(5, 803, "sin-retencion-compliance")).rejects.toMatchObject({ code: "23503" });
    await saltear(5, 803);
    await registrar(804);
    await responder(5, "retirado", "usuario:ana", "Apareció");
    await expect(saltear(5, 804)).rejects.toMatchObject({ code: "23514" });
    for (const tabla of [PERDIDOS, SALTEADOS]) {
      for (const pool of [base.pool, base.poolApp]) {
        await expect(pool.query(`update ${tabla} set hallazgo = hallazgo`)).rejects.toMatchObject({ code: "42501" });
      }
    }
    for (const tabla of [PEDIDOS, PERDIDOS, SALTEADOS]) {
      for (const pool of [base.pool, base.poolApp]) {
        await expect(pool.query(`delete from ${tabla}`)).rejects.toMatchObject({ code: "42501" });
      }
      // El mensaje, porque con `cascade` el 42501 solo también lo daría el trigger de una tabla que la referencia.
      await expect(base.pool.query(`truncate ${tabla} cascade`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining(`${tabla} no admite TRUNCATE`),
      });
    }
  });
});

describe("el congelamiento con dos personas (T1-476)", () => {
  const n36 = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [pci, bii, inc] = [
    (n: number) => `pci_${n36(n)}`,
    (n: number) => `bii_${n36(n)}`,
    (n: number) => `inc_${n36(n)}`,
  ];
  const PEDIDOS = "bienes.pedidos_de_congelamiento";
  const [A, B] = ["a".repeat(64), "b".repeat(64)];

  /** Una línea con su informe cerrado; el mismo número para la línea, el informe, el pedido y el inventario. */
  const informe = (n: number, en = base) =>
    en.pool.query(
      `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por,
         cerrado_en)
       values ($1, 'concesionaria', $2, '{"bienes":[]}', 1, 0, 'usuario:u', now())`,
      [inc(n), `linea-${n}`],
    );
  const pedido = (n: number, linea = n, en = base) =>
    en.poolApp.query(
      `insert into ${PEDIDOS} (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta, referencia_del_acta, huella,
         pedido_por, pedido_en)
       values ($1, 'concesionaria', $2, $3, '2027-05-31', 'Acta 1', $4, 'usuario:ana', now())`,
      [pci(n), `linea-${linea}`, inc(linea), A],
    );
  type Congelado = {
    empresa?: string;
    linea?: string;
    informe?: string;
    fecha?: string;
    referencia?: string;
    huella?: string;
    por?: string;
    pedido?: string | null;
    pedidoPor?: string | null;
  };
  const CONGELAR = `insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
      referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en, pedido_id, pedido_por)
    values ($1, $9, $2, $3, $4, $10, '{"bienes":[]}', $5, 1, 0, $6, now(), $7, $8)`;
  const valores = (n: number, c: Congelado = {}) => [
    bii(n),
    c.linea ?? `linea-${n}`,
    c.informe ?? inc(n),
    c.fecha ?? "2027-05-31",
    c.huella ?? A,
    c.por ?? "usuario:beto",
    c.pedido === undefined ? pci(n) : c.pedido,
    c.pedidoPor === undefined ? "usuario:ana" : c.pedidoPor,
    c.empresa ?? "concesionaria",
    c.referencia ?? "Acta 1",
  ];
  const mensaje = (texto: string) => ({ message: expect.stringContaining(texto) });
  const responder = (
    n: number,
    estado: string,
    por: string | null,
    extra: { motivo?: string; inventario?: string } = {},
  ) =>
    [
      `update ${PEDIDOS} set estado = $2, respondido_por = $3, respondido_en = case when $3::text is null then null else now() end,
         motivo = $4, inventario_id = $5 where id = $1`,
      [pci(n), estado, por, extra.motivo ?? null, extra.inventario ?? null],
    ] as const;
  /** Con crm_app, todo en una transacción. */
  async function juntasEn(en: BaseDePrueba, ...sentencias: (readonly [string, readonly unknown[]])[]) {
    const cliente = await en.poolApp.connect();
    try {
      await cliente.query("begin");
      for (const [texto, parametros] of sentencias) await cliente.query(texto, [...parametros]);
      await cliente.query("commit");
    } catch (error) {
      await cliente.query("rollback");
      throw error;
    } finally {
      cliente.release();
    }
  }
  const juntas = (...sentencias: (readonly [string, readonly unknown[]])[]) => juntasEn(base, ...sentencias);

  beforeAll(async () => {
    for (const n of [901, 902, 903, 904, 905, 906, 907, 908, 909, 910, 911]) await informe(n);
  });

  it("REQ-BIE-006: la base no deja que confirme, rechace ni congele quien pidió, ni con su id escrito distinto, ni que cambie quién pidió", async () => {
    await pedido(901);
    for (const por of ["usuario:ana", "usuario:Ana", " usuario: ana "]) {
      await expect(juntas([CONGELAR, valores(901, { por })])).rejects.toMatchObject({
        constraint: "congela_otra_persona",
      });
      await expect(juntas(responder(901, "rechazado", por, { motivo: "No" }))).rejects.toMatchObject({
        constraint: "responde_otra_persona",
      });
      await expect(
        juntas([CONGELAR, valores(901)], responder(901, "confirmado", por, { inventario: bii(901) })),
      ).rejects.toMatchObject({ code: "23514", ...mensaje("el inventario que congeló quien lo confirma") });
    }
    await expect(juntas(responder(901, "retirado", "usuario:beto", { motivo: "No" }))).rejects.toMatchObject({
      constraint: "retira_quien_pidio",
    });
    await expect(
      base.poolApp.query(`update ${PEDIDOS} set pedido_por = 'usuario:otra' where id = $1`, [pci(901)]),
    ).rejects.toMatchObject({ code: "42501", ...mensaje("lo pedido no cambia") });
    // Nombrar a otra persona como quien pidió tampoco sirve: no es la del pedido.
    await expect(
      juntas([CONGELAR, valores(901, { pedidoPor: "usuario:carla", por: "usuario:ana" })]),
    ).rejects.toMatchObject({ message: expect.stringContaining("con su huella") });
  });

  it("REQ-BIE-006: se congela exactamente lo pedido, y el pedido se confirma solo con ese inventario, una vez", async () => {
    await pedido(902);
    await expect(juntas([CONGELAR, valores(902, { huella: B })])).rejects.toMatchObject({
      message: expect.stringContaining("con su huella"),
    });
    await expect(juntas([CONGELAR, valores(902, { fecha: "2027-05-30" })])).rejects.toMatchObject({
      message: expect.stringContaining("con su huella"),
    });
    await expect(juntas(responder(902, "confirmado", "usuario:beto", { inventario: bii(902) }))).rejects.toMatchObject({
      code: "23514",
      ...mensaje("el inventario que congeló quien lo confirma"),
    });
    await expect(juntas(responder(902, "confirmado", "usuario:beto"))).rejects.toMatchObject({
      code: "23514",
      ...mensaje("el inventario que congeló quien lo confirma"),
    });
    // Congelar y no terminar el pedido no llega al final de la transacción; sin nombrarlo, ni empieza (T1-478).
    await expect(juntas([CONGELAR, valores(902)])).rejects.toMatchObject({
      message: expect.stringContaining("pedido abierto"),
    });
    await expect(juntas([CONGELAR, valores(902, { pedido: null, pedidoPor: null })])).rejects.toMatchObject({
      constraint: "congela_con_pedido",
    });
    await juntas([CONGELAR, valores(902)], responder(902, "confirmado", "usuario:beto", { inventario: bii(902) }));
    await expect(juntas(responder(902, "rechazado", "usuario:beto", { motivo: "No" }))).rejects.toMatchObject({
      code: "42501",
      ...mensaje("termina una sola vez"),
    });
    // Con la línea congelada no nace otro pedido.
    await expect(pedido(912, 902)).rejects.toMatchObject({ code: "23514", ...mensaje("un pedido nace abierto") });
  });

  it.each([
    { estado: "rechazado", por: "usuario:beto" },
    { estado: "retirado", por: "usuario:ana" },
  ])(
    "REQ-BIE-006: congelar y dejar $estado el pedido en la misma transacción no llega al final: el inventario nombra solo un pedido confirmado con él",
    async ({ estado, por }) => {
      const n = estado === "rechazado" ? 906 : 907;
      await pedido(n);
      await expect(juntas([CONGELAR, valores(n)], responder(n, estado, por, { motivo: "No" }))).rejects.toMatchObject({
        code: "23514",
        ...mensaje("nombra un pedido que no quedó confirmado con él"),
      });
      // Con el pedido ya terminado tampoco se congela nombrándolo.
      await juntas(responder(n, estado, por, { motivo: "No" }));
      await expect(juntas([CONGELAR, valores(n)])).rejects.toMatchObject({
        code: "23514",
        ...mensaje("se congela lo que dice su pedido abierto"),
      });
    },
  );

  it("REQ-BIE-006: lo pedido no cambia tampoco en el mismo cambio que termina el pedido, dato por dato", async () => {
    await pedido(908);
    const otros: [string, string][] = [
      ["pedido_por", "usuario:otra"],
      ["fecha_del_acta", "2027-05-30"],
      ["referencia_del_acta", "Acta 2"],
      ["huella", B],
      ["informe_conjunto_id", inc(909)],
      ["linea", "linea-909"],
      ["empresa_id", "otra"],
      ["pedido_en", "2027-01-01T00:00:00Z"],
      ["id", pci(918)],
    ];
    for (const [columna, valor] of otros) {
      await expect(
        base.poolApp.query(
          `update ${PEDIDOS} set ${columna} = $2, estado = 'rechazado', respondido_por = 'usuario:beto',
             respondido_en = now(), motivo = 'No' where id = $1`,
          [pci(908), valor],
        ),
        columna,
      ).rejects.toMatchObject({ code: "42501", ...mensaje("lo pedido no cambia") });
    }
    // Sin tocar lo pedido, el mismo cambio entra.
    await juntas(responder(908, "rechazado", "usuario:beto", { motivo: "No" }));
  });

  it("REQ-PLA-003: el valor al azar del pedido no lo cambia ni lo borra nadie, ni se le pone a uno de antes; el inventario lleva ese; y la columna está reservada (T1-564)", async () => {
    const [sal, otra] = ["1".repeat(64), "2".repeat(64)];
    for (const n of [920, 921]) await informe(n);
    const conSal = (n: number, valor: string) =>
      base.poolApp.query(
        `insert into ${PEDIDOS} (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta, referencia_del_acta, huella,
           pedido_por, pedido_en, sal)
         values ($1, 'concesionaria', $2, $3, '2027-05-31', 'Acta 1', $4, 'usuario:ana', now(), $5)`,
        [pci(n), `linea-${n}`, inc(n), A, valor],
      );
    // Una sola forma de escribirlo: 32 bytes en hexadecimal, en minúsculas.
    for (const mala of ["", "1".repeat(63), "A".repeat(64), Buffer.alloc(32, 1).toString("base64")]) {
      await expect(conSal(920, mala), mala).rejects.toMatchObject({ code: "23514" });
    }
    await conSal(920, sal);
    await pedido(921);
    for (const pool of [base.poolApp, base.pool]) {
      for (const [n, valor] of [
        [920, otra],
        [920, null],
        [921, otra],
      ] as const) {
        const solo = pool.query(`update ${PEDIDOS} set sal = $2 where id = $1`, [pci(n), valor]);
        await expect(solo, `${n} ${valor}`).rejects.toMatchObject({ code: "42501" });
        const alTerminar = pool.query(
          `update ${PEDIDOS} set sal = $2, estado = 'rechazado', respondido_por = 'usuario:beto', respondido_en = now(),
             motivo = 'No' where id = $1`,
          [pci(n), valor],
        );
        await expect(alTerminar, `${n} ${valor}`).rejects.toMatchObject({
          code: "42501",
          ...mensaje("lo pedido no cambia"),
        });
      }
    }
    const congelarCon = (n: number, contenido: object) =>
      [CONGELAR.replace(`'{"bienes":[]}'`, "$11"), [...valores(n), JSON.stringify(contenido)]] as const;
    for (const [n, contenido] of [
      [920, { bienes: [] }],
      [920, { bienes: [], sal: otra }],
      [921, { bienes: [], sal: otra }],
    ] as const) {
      await expect(juntas(congelarCon(n, contenido)), JSON.stringify(contenido)).rejects.toMatchObject({
        code: "23514",
        ...mensaje("se congela lo que dice su pedido abierto"),
      });
    }
    await juntas(
      congelarCon(920, { bienes: [], sal }),
      responder(920, "confirmado", "usuario:beto", { inventario: bii(920) }),
    );
    // Uno de antes se rechaza y la línea se puede volver a pedir.
    await juntas(responder(921, "rechazado", "usuario:beto", { motivo: "Se pide de nuevo" }));
    const { rows } = await base.pool.query(
      `select col_description('${PEDIDOS}'::regclass, attnum) as comentario from pg_attribute
        where attrelid = '${PEDIDOS}'::regclass and attname = 'sal'`,
    );
    expect(rows[0]?.comentario).toMatch(/^reservado\b/);
  });

  it("REQ-BIE-006: el inventario que nombra un pedido no difiere de él en nada, dato por dato", async () => {
    await pedido(909);
    const otros: Congelado[] = [
      { empresa: "otra" },
      { linea: "linea-908" },
      { informe: inc(908) },
      { fecha: "2027-05-30" },
      { referencia: "Acta 2" },
      { huella: B },
      { pedidoPor: "usuario:carla" },
    ];
    for (const otro of otros) {
      await expect(juntas([CONGELAR, valores(909, otro)]), JSON.stringify(otro)).rejects.toMatchObject({
        code: "23514",
        ...mensaje("se congela lo que dice su pedido abierto"),
      });
    }
  });

  it("REQ-BIE-006: no se confirma lo que congeló una tercera persona ni con el inventario de otro pedido, y un pedido no nace respondido", async () => {
    await pedido(910);
    const deQuienConfirma = {
      code: "23514",
      ...mensaje("se confirma con el inventario que congeló quien lo confirma"),
    };
    await expect(
      juntas([CONGELAR, valores(910)], responder(910, "confirmado", "usuario:carla", { inventario: bii(910) })),
    ).rejects.toMatchObject(deQuienConfirma);
    // Ni diciendo que congeló otro inventario que el suyo.
    await expect(
      juntas([CONGELAR, valores(910)], responder(910, "confirmado", "usuario:beto", { inventario: bii(999) })),
    ).rejects.toMatchObject(deQuienConfirma);
    await juntas([CONGELAR, valores(910)], responder(910, "confirmado", "usuario:beto", { inventario: bii(910) }));
    await pedido(911);
    await expect(juntas(responder(911, "confirmado", "usuario:beto", { inventario: bii(910) }))).rejects.toMatchObject(
      deQuienConfirma,
    );
    await juntas(responder(911, "retirado", "usuario:ana", { motivo: "No" }));
    await expect(
      base.poolApp.query(
        `insert into ${PEDIDOS} (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta, referencia_del_acta, huella,
           pedido_por, pedido_en, estado, respondido_por, respondido_en, motivo)
         select $2, empresa_id, linea, informe_conjunto_id, fecha_del_acta, referencia_del_acta, huella, pedido_por,
           pedido_en, estado, respondido_por, respondido_en, motivo from ${PEDIDOS} where id = $1`,
        [pci(911), pci(921)],
      ),
    ).rejects.toMatchObject({ code: "23514", ...mensaje("un pedido nace abierto") });
  });

  it("REQ-BIE-006: la base y el dominio dicen lo mismo sobre si dos ids son la misma persona, con cualquier espacio y cualquier mayúscula", async () => {
    // Todo el plano básico y las mayúsculas de los demás. Sin el nulo ni los suplentes sueltos, que la base no guarda.
    const pares: [string, string][] = [
      ["usuario:JOSÉ ÑANDÚ", "usuario:joséñandú"],
      ["usuario:İnci", "usuario:inci"],
      ["usuario:ΟΔΥΣΣΕΥΣ", "usuario:οδυσσευσ"],
      ["usuario:ΟΔΥΣΣΕΥΣ", "usuario:οδυσσευς"],
      ["usuario:ana", "usuario:anabel"],
      ["usuario:josé", "usuario:jose"],
    ];
    for (let punto = 1; punto <= 0x10ffff; punto++) {
      if (punto >= 0xd800 && punto <= 0xdfff) continue;
      const c = String.fromCodePoint(punto);
      if (punto <= 0xffff) pares.push([`usuario:a${c}b`, "usuario:ab"]);
      if (c.toLowerCase() !== c) pares.push([c, c.toLowerCase()]);
      if (c.toUpperCase() !== c) pares.push([c, c.toUpperCase()]);
    }
    const { rows } = await base.pool.query<{ a: string; b: string; igual: boolean; conocidas: boolean }>(
      `select a, b, bienes.es_la_misma_persona(a, b) as igual, unicode_assigned(a || b) as conocidas
         from unnest($1::text[], $2::text[]) as par (a, b)`,
      [pares.map(([a]) => a), pares.map(([, b]) => b)],
    );
    expect(rows).toHaveLength(pares.length);
    const puntos = (t: string) => [...t].map((c) => c.codePointAt(0)?.toString(16)).join(" ");
    // Node conoce letras que Unicode sumó después de la versión de esta base (110 de 3068 pares con PostgreSQL
    // 17, Unicode 15.1): ahí la base no tiene con qué comparar.
    expect(rows.filter((r) => !r.conocidas && r.b !== "usuario:ab").length).toBeLessThan(300);
    const distintos = rows.filter(({ a, b, igual, conocidas }) => conocidas && esLaMismaPersona(a, b) !== igual);
    expect(distintos.map(({ a, b, igual }) => `${puntos(a)} | ${puntos(b)} | base: ${igual}`)).toEqual([]);
    // Los 25 espacios que toma el `\s` de JavaScript, y ninguno más, se ignoran en los dos lados.
    expect(rows.filter(({ a, b, igual }) => igual && b === "usuario:ab" && a.length === 11)).toHaveLength(25);
  });

  it("REQ-BIE-006: un solo pedido abierto por línea, el motivo es obligatorio y rechazado deja pedir de nuevo", async () => {
    await pedido(903);
    await expect(pedido(913, 903)).rejects.toMatchObject({ constraint: "un_pedido_de_congelamiento_abierto" });
    for (const motivo of ["", " \n\t", "x".repeat(1001)]) {
      await expect(juntas(responder(903, "rechazado", "usuario:beto", { motivo }))).rejects.toMatchObject({
        code: "23514",
      });
    }
    await expect(juntas(responder(903, "rechazado", "usuario:beto"))).rejects.toMatchObject({
      constraint: "respuesta_completa",
    });
    await juntas(responder(903, "rechazado", "usuario:beto", { motivo: "La fecha está mal" }));
    await pedido(913, 903);
  });

  it("REQ-BIE-006: congelar sin pedido no vale, ni como crm_app ni como la dueña, con un pedido abierto o sin él, y un pedido no queda sin efecto (T1-478)", async () => {
    const sinPedido = { pedido: null, pedidoPor: null };
    const loRechaza = { code: "23514", constraint: "congela_con_pedido" };
    await expect(juntas([CONGELAR, valores(904, sinPedido)])).rejects.toMatchObject(loRechaza);
    await expect(base.pool.query(CONGELAR, valores(904, sinPedido))).rejects.toMatchObject(loRechaza);
    // Nombrar solo a quien lo pidió, o solo el pedido, tampoco.
    await expect(juntas([CONGELAR, valores(904, { pedido: null })])).rejects.toMatchObject({ code: "23514" });
    await pedido(905);
    await expect(juntas([CONGELAR, valores(905, { pedidoPor: null })])).rejects.toMatchObject({ code: "23514" });
    await expect(
      juntas([CONGELAR, valores(905, sinPedido)], responder(905, "sin_efecto", null, { inventario: bii(905) })),
    ).rejects.toMatchObject(loRechaza);
    // Ni con el inventario que lo nombra, ni con el de otra línea.
    const soloSinEl = { code: "23514", ...mensaje("queda sin efecto solo si la línea se congeló sin él") };
    await expect(
      juntas([CONGELAR, valores(905)], responder(905, "sin_efecto", null, { inventario: bii(905) })),
    ).rejects.toMatchObject(soloSinEl);
    await expect(juntas(responder(905, "sin_efecto", null, { inventario: bii(902) }))).rejects.toMatchObject(soloSinEl);
    await juntas([CONGELAR, valores(905)], responder(905, "confirmado", "usuario:beto", { inventario: bii(905) }));
  });

  it("REQ-BIE-006: hasta la 0019 se congelaba sin pedido, y el que estaba abierto quedaba sin efecto solo con ese inventario; lo guardado así pasa la 0020 igual y desde ahí no vale más (T1-478)", async () => {
    const vieja = await crearBaseDePrueba();
    try {
      const fuentes = await descubrirFuentes(raiz);
      await vieja.migrar(fuentes.map((f) => (f.esquema === "bienes" ? { ...f, hasta: "0019" } : f)));
      for (const n of [904, 905, 906]) await informe(n, vieja);
      const sinPedido = { pedido: null, pedidoPor: null };
      await juntasEn(vieja, [CONGELAR, valores(904, sinPedido)]);
      await pedido(905, 905, vieja);
      const soloSinEl = { code: "23514", ...mensaje("queda sin efecto solo si la línea se congeló sin él") };
      await expect(juntasEn(vieja, responder(905, "sin_efecto", null, { inventario: bii(904) }))).rejects.toMatchObject(
        soloSinEl,
      );
      // Tampoco con el inventario que lo nombra, con el de otra empresa en la misma línea ni con uno que no es el que congeló.
      for (const [otro, inventario] of [
        [{}, bii(905)],
        [{ ...sinPedido, empresa: "otra" }, bii(905)],
        [sinPedido, bii(999)],
      ] as const) {
        await expect(
          juntasEn(vieja, [CONGELAR, valores(905, otro)], responder(905, "sin_efecto", null, { inventario })),
        ).rejects.toMatchObject(soloSinEl);
      }
      await juntasEn(
        vieja,
        [CONGELAR, valores(905, sinPedido)],
        responder(905, "sin_efecto", null, { inventario: bii(905) }),
      );

      const guardado = async () => [
        (await vieja.poolApp.query("select * from bienes.inventarios_iniciales order by id")).rows,
        (await vieja.poolApp.query(`select * from ${PEDIDOS} order by id`)).rows,
      ];
      const antes = await guardado();
      expect(antes[0]).toHaveLength(2);
      expect(antes[1]).toMatchObject([{ estado: "sin_efecto", inventario_id: bii(905) }]);
      await vieja.migrar(fuentes);
      // La 0025 suma `sal` (T1-564), nula en los de antes.
      const [inventariosDeAntes, pedidosDeAntes] = antes;
      expect(await guardado()).toEqual([inventariosDeAntes, pedidosDeAntes?.map((p) => ({ ...p, sal: null }))]);
      for (const pool of [vieja.poolApp, vieja.pool]) {
        await expect(pool.query(CONGELAR, valores(906, sinPedido))).rejects.toMatchObject({
          code: "23514",
          constraint: "congela_con_pedido",
        });
      }
      await pedido(906, 906, vieja);
      await juntasEn(
        vieja,
        [CONGELAR, valores(906)],
        responder(906, "confirmado", "usuario:beto", { inventario: bii(906) }),
      );
    } finally {
      await vieja.cerrar();
    }
  });

  it("REQ-BIE-006: migrar no toca un inventario ya congelado por una sola persona: sigue igual y sin pedido", async () => {
    const vieja = await crearBaseDePrueba();
    try {
      const fuentes = await descubrirFuentes(raiz);
      await vieja.migrar(fuentes.map((f) => (f.esquema === "bienes" ? { ...f, hasta: "0018" } : f)));
      await vieja.pool.query(
        `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por,
           cerrado_en)
         values ($1, 'concesionaria', 'belgrano', '{"bienes":[]}', 1, 0, 'usuario:u', now())`,
        [inc(1)],
      );
      await vieja.pool.query(
        `insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
           referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en)
         values ($1, 'concesionaria', 'belgrano', $2, '2027-05-31', 'Acta 1', '{"bienes":[]}', $3, 1, 0, 'usuario:u',
           now())`,
        [bii(1), inc(1), A],
      );
      const inventarios = async () => (await vieja.pool.query("select * from bienes.inventarios_iniciales")).rows;
      const [antes] = await inventarios();
      await vieja.migrar(fuentes);
      expect(await inventarios()).toEqual([{ ...antes, pedido_id: null, pedido_por: null }]);
    } finally {
      await vieja.cerrar();
    }
  });

  it("REQ-BIE-006: un pedido no se borra, y su motivo está marcado como reservado para la exportación", async () => {
    await expect(base.pool.query(`delete from ${PEDIDOS}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`truncate ${PEDIDOS} cascade`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query(`delete from ${PEDIDOS}`)).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.pool.query(
      `select col_description('${PEDIDOS}'::regclass, attnum) as comentario from pg_attribute
        where attrelid = '${PEDIDOS}'::regclass and attname = 'motivo'`,
    );
    expect(rows[0]?.comentario).toMatch(/^reservado\b/);
  });
});
