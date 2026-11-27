// Las tablas de los retiros de residuos (REQ-AMB-011) y de la gestión social (REQ-AMB-012) contra una base efímera real
// (ADR 0006): nada se borra, la empresa no cambia, un retiro peligroso no se cierra sin certificado ni por fuera del
// código, lo dispuesto no cambia, la clase de un registro social tampoco, y la recepción, el plazo y la respuesta de un
// reclamo quedan como se registraron.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const RETIRO = "rre_00000000-0000-4000-8000-000000000001";
const PELIGROSO = "rre_00000000-0000-4000-8000-000000000002";
const REGISTRO = "rgs_00000000-0000-4000-8000-000000000001";
const RECLAMO = "rcl_00000000-0000-4000-8000-000000000001";

const retiro = (id: string, tipo: string, peligroso: boolean) => `
  insert into ambiente.retiros_residuos
    (id, empresa_id, linea, ramal, km, obra, tipo, peligroso, cantidad, unidad, retirado_el, transportista, destino,
     conservar_hasta, registrado_por)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', 2.5, 'Renovación de vía', '${tipo}', ${peligroso}, 1.5, 't',
    '2027-04-10', 'Transportes del Norte', 'Planta San Miguel', '2087-02-28', 'usuario:u')`;

const TABLAS = ["tipos_residuo", "retiros_residuos", "registros_sociales", "reclamos_comunidad", "avisos_reclamo"];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(retiro(RETIRO, "chatarra", false));
  await base.pool.query(retiro(PELIGROSO, "derivados_del_petroleo", true));
  await base.pool.query(`
    insert into ambiente.registros_sociales
      (id, empresa_id, linea, ramal, km, clase, fecha, partes, asunto, vence_el, aviso_dias_antes, documento_clase,
       documento_clave, documento_version, documento_huella, documento_tipo, documento_tamano, conservar_hasta,
       registrado_por)
    values ('${REGISTRO}', 'concesionaria', 'belgrano', 'c3', 2.5, 'convenio', '2027-04-10',
      array['Concesionaria', 'Municipio'], 'Cruce peatonal', '2028-04-10', 30, 'convenio', 'ambiente/c.pdf', 'v1',
      repeat('a', 64), 'application/pdf', 10, '2087-02-28', 'usuario:u')`);
  await base.pool.query(`
    insert into ambiente.reclamos_comunidad
      (id, empresa_id, linea, ramal, km, recibido_el, reclamante, canal, descripcion, plazo_dias, responder_antes_del,
       conservar_hasta, registrado_por)
    values ('${RECLAMO}', 'concesionaria', 'belgrano', 'c3', 2.5, '2027-04-10', 'Vecinos', 'nota', 'Ruido', 15,
      '2027-04-25', '2087-02-28', 'usuario:u')`);
  await base.pool.query(`
    insert into ambiente.avisos_reclamo
      (id, empresa_id, linea, ramal, reclamo_id, responder_antes_del, conservar_hasta)
    values ('arc_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', 'c3', '${RECLAMO}', '2027-04-25',
      '2087-02-28')`);
});

afterAll(() => base?.cerrar());

const cerrar = (id: string, certificado = false) => `
  update ambiente.retiros_residuos
     set estado = 'cerrado', dispuesto_el = '2027-04-20', cerrado_por = 'usuario:u', cerrado_en = now()
         ${certificado ? ", certificado_clave = 'ambiente/cert.pdf', certificado_version = 'v1', certificado_huella = repeat('b', 64), certificado_tipo = 'application/pdf', certificado_tamano = 10" : ""}
   where id = '${id}'`;

describe("esquema de residuos y gestión social", () => {
  it.each(TABLAS)("REQ-AMB-021: la base rechaza el DELETE y el TRUNCATE en ambiente.%s", async (tabla) => {
    await expect(base.pool.query(`delete from ambiente.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    await expect(base.pool.query(`truncate ambiente.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
  });

  it("cada tabla de negocio lleva empresa, línea y ramal con índice, y su fecha de conservación (contrato 7.2.10.2)", async () => {
    for (const tabla of TABLAS.filter((t) => t !== "tipos_residuo")) {
      const { rows } = await base.pool.query(
        "select indexdef from pg_indexes where schemaname = 'ambiente' and tablename = $1",
        [tabla],
      );
      expect(rows.map((r) => r.indexdef).join("\n")).toContain("(empresa_id, linea, ramal)");
      const columnas = await base.pool.query(
        `select column_name, is_nullable from information_schema.columns
          where table_schema = 'ambiente' and table_name = $1
            and column_name in ('empresa_id', 'linea', 'ramal', 'conservar_hasta') order by column_name`,
        [tabla],
      );
      expect(columnas.rows).toEqual(
        ["conservar_hasta", "empresa_id", "linea", "ramal"].map((c) => ({ column_name: c, is_nullable: "NO" })),
      );
    }
  });

  it("la empresa de un retiro, un registro social o un reclamo no cambia nunca", async () => {
    for (const [tabla, id] of [
      ["retiros_residuos", RETIRO],
      ["registros_sociales", REGISTRO],
      ["reclamos_comunidad", RECLAMO],
    ]) {
      await expect(
        base.pool.query(`update ambiente.${tabla} set empresa_id = 'otra' where id = '${id}'`),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-AMB-011: un retiro peligroso no se cierra sin el certificado de disposición final, ni por fuera del código", async () => {
    await expect(base.pool.query(cerrar(PELIGROSO))).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(cerrar(PELIGROSO, true));
    await expect(
      base.pool.query(`update ambiente.retiros_residuos set cantidad = 3 where id = '${PELIGROSO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("disposición final no cambia") });
  });

  it("REQ-AMB-011: uno no peligroso se cierra sin certificado y un tipo fuera del catálogo no entra", async () => {
    await base.pool.query(cerrar(RETIRO));
    await expect(
      base.pool.query(retiro("rre_00000000-0000-4000-8000-000000000003", "uranio", true)),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-AMB-012: la clase y el documento de un registro social no cambian; una reunión no vence", async () => {
    await expect(
      base.pool.query(`update ambiente.registros_sociales set clase = 'permiso_de_paso' where id = '${REGISTRO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(
        `update ambiente.registros_sociales set documento_huella = repeat('c', 64) where id = '${REGISTRO}'`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await base.pool.query(
      `update ambiente.registros_sociales set asunto = 'Cruce peatonal norte' where id = '${REGISTRO}'`,
    );
  });

  it("REQ-AMB-012: el reclamo no se responde a medias y su recepción, su plazo y su respuesta no se corrigen", async () => {
    await expect(
      base.pool.query(`update ambiente.reclamos_comunidad set estado = 'respondido' where id = '${RECLAMO}'`),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(`update ambiente.reclamos_comunidad set recibido_el = '2027-04-01' where id = '${RECLAMO}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await base.pool.query(`
      update ambiente.reclamos_comunidad
         set estado = 'respondido', respuesta = 'Se cambió el horario', respondido_el = '2027-04-12',
             respondido_por = 'usuario:u', respondido_en = now()
       where id = '${RECLAMO}'`);
    await expect(
      base.pool.query(`update ambiente.reclamos_comunidad set respuesta = 'Otra' where id = '${RECLAMO}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-AMB-012: el aviso de vencimiento acepta los convenios y permisos de paso", async () => {
    await base.pool.query(`
      insert into ambiente.avisos_vencimiento
        (id, empresa_id, linea, ramal, clase, documento_id, estado, vence_el, conservar_hasta)
      values ('avd_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', 'c3', 'registro_social',
        '${REGISTRO}', 'por_vencer', '2028-04-10', '2087-02-28')`);
  });

  it("la aplicación lee el catálogo de tipos de residuo pero no lo cambia", async () => {
    const { rows } = await base.poolApp.query(
      "select codigo, peligroso from ambiente.tipos_residuo where codigo = 'derivados_del_petroleo'",
    );
    expect(rows).toEqual([{ codigo: "derivados_del_petroleo", peligroso: true }]);
    await expect(
      base.poolApp.query("update ambiente.tipos_residuo set peligroso = false where codigo = 'chatarra'"),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
