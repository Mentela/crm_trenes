// Presentaciones a la AC contra una base efímera real (ADR 0006): una por versión, inalterables, nada se borra, la
// presentación de una versión de la línea de base se fija una vez y la aplicación (crm_app) solo agrega.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const VERSION = "vlb_00000000-0000-4000-8000-000000000001";
const SGAS = "sga_00000000-0000-4000-8000-000000000001";
const PRESENTACION = "pre_00000000-0000-4000-8000-000000000001";
const HUELLA = "a".repeat(64);

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`
    insert into ambiente.versiones_linea_base
      (id, empresa_id, linea, numero, huella, contenido, cantidad_de_puntos, cantidad_de_pasivos, cantidad_de_fotos,
       congelada_por, conservar_hasta)
    values ('${VERSION}', 'concesionaria', 'belgrano', 1, '${HUELLA}', '{"puntos":[]}', 1, 0, 1, 'usuario:u',
      '2087-02-28');
    insert into ambiente.versiones_sgas
      (id, empresa_id, numero, vigente_desde, responsable, normas_de_referencia, documento_clave, documento_version,
       documento_huella, documento_tipo, documento_tamano, registrada_por, conservar_hasta)
    values ('${SGAS}', 'concesionaria', 1, '2027-01-15', 'Ana', array['Ley 25.675'], 'ambiente/documentos/s.pdf', 'v1',
      '${HUELLA}', 'application/pdf', 10, 'usuario:u', '2087-02-28');
    insert into ambiente.presentaciones_ac
      (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
       registrada_por, conservar_hasta)
    values ('${PRESENTACION}', 'concesionaria', 'linea_de_base', 'belgrano', '${VERSION}', 1, '${HUELLA}',
      '2027-02-08T10:00:00-03:00', 'mesa_de_entradas', 'Nota 1/27', 'usuario:u', '2087-02-28');
  `);
});

afterAll(() => base?.cerrar());

const presentacionDelSgas = (id: string, version: string) => `
  insert into ambiente.presentaciones_ac
    (id, empresa_id, objeto, version_sgas_id, numero, huella, presentada_en, medio, referencia, registrada_por,
     conservar_hasta)
  values ('${id}', 'concesionaria', 'sgas', '${version}', 1, '${HUELLA}', '2027-02-08T10:00:00-03:00',
    'correo_electronico', 'Nota 2/27', 'usuario:u', '2087-02-28')`;

describe("esquema de las presentaciones a la AC", () => {
  it("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE de las presentaciones", async () => {
    await expect(base.pool.query("delete from ambiente.presentaciones_ac")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query("truncate ambiente.presentaciones_ac cascade")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
    await expect(base.poolApp.query("delete from ambiente.presentaciones_ac")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-003: la presentación con su constancia no se modifica ni por fuera del código", async () => {
    await expect(
      base.pool.query(`update ambiente.presentaciones_ac set referencia = 'otra' where id = '${PRESENTACION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.poolApp.query(`update ambiente.presentaciones_ac set referencia = 'otra' where id = '${PRESENTACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-003: una versión de la línea de base se presenta una sola vez y su fecha no cambia", async () => {
    await expect(
      base.pool.query(`
        insert into ambiente.presentaciones_ac
          (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
           registrada_por, conservar_hasta)
        values ('pre_00000000-0000-4000-8000-000000000002', 'concesionaria', 'linea_de_base', 'belgrano', '${VERSION}',
          1, '${HUELLA}', '2027-02-09T10:00:00-03:00', 'mesa_de_entradas', 'Nota 3/27', 'usuario:u', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23505" });

    await expect(
      base.pool.query(`update ambiente.versiones_linea_base set estado = 'presentada' where id = '${VERSION}'`),
    ).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(
      `update ambiente.versiones_linea_base set estado = 'presentada', presentada_en = '2027-02-08T10:00:00-03:00'
        where id = '${VERSION}'`,
    );
    await expect(
      base.pool.query(
        `update ambiente.versiones_linea_base set presentada_en = '2027-02-09T10:00:00-03:00' where id = '${VERSION}'`,
      ),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya se presentó") });
  });

  it("REQ-AMB-004: una versión del SGAS se presenta una sola vez y la presentación nombra lo que presenta", async () => {
    await base.pool.query(presentacionDelSgas("pre_00000000-0000-4000-8000-000000000003", SGAS));
    await expect(
      base.pool.query(presentacionDelSgas("pre_00000000-0000-4000-8000-000000000004", SGAS)),
    ).rejects.toMatchObject({ code: "23505" });
    // El SGAS es de toda la empresa: no lleva línea ni versión de la línea de base.
    await expect(
      base.pool.query(`
        insert into ambiente.presentaciones_ac
          (id, empresa_id, objeto, linea, version_sgas_id, numero, huella, presentada_en, medio, referencia,
           registrada_por, conservar_hasta)
        values ('pre_00000000-0000-4000-8000-000000000005', 'concesionaria', 'sgas', 'belgrano', '${SGAS}', 1,
          '${HUELLA}', '2027-02-08T10:00:00-03:00', 'mesa_de_entradas', 'Nota 4/27', 'usuario:u', '2087-02-28')`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
