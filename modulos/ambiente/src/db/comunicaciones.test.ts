// Envíos a la AC (comunicación del pasivo preexistente no conocido y respuesta a un pedido de información) contra una
// base efímera real (ADR 0006): uno por pasivo y por pedido, inalterables, nada se borra, lo enviado no cambia después
// del envío y la aplicación (crm_app) solo agrega.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const PASIVO = "pdt_00000000-0000-4000-8000-000000000001";
const PEDIDO = "pin_00000000-0000-4000-8000-000000000001";
const COMUNICACION = "cpa_00000000-0000-4000-8000-000000000001";
const RESPUESTA = "rpi_00000000-0000-4000-8000-000000000001";
const HUELLA = "a".repeat(64);

const documento = (id: string) => `
  insert into ambiente.documentos_pedido_informacion
    (id, empresa_id, pedido_id, clase, descripcion, origen, documento_clave, documento_version, documento_huella,
     documento_tipo, documento_tamano, conservar_hasta, vinculado_por)
  values ('${id}', 'concesionaria', '${PEDIDO}', 'mapa', 'Plano', 'subido', 'ambiente/documentos/${id}.pdf', 'v1',
    '${HUELLA}', 'application/pdf', 10, '2087-02-28', 'usuario:u')`;

const comunicacion = (id: string, cambios: { enviadaEn?: string; aTiempo?: boolean } = {}) => `
  insert into ambiente.comunicaciones_pasivo
    (id, empresa_id, linea, ramal, pasivo_detectado_id, texto, texto_huella, fotos, huella, enviada_en, medio,
     referencia, aviso_vence_en, a_tiempo, registrada_por, conservar_hasta)
  values ('${id}', 'concesionaria', 'belgrano', 'c3', '${PASIVO}', 'Se informa el pasivo', '${HUELLA}',
    '[{"huella":"${HUELLA}"}]', '${HUELLA}', '${cambios.enviadaEn ?? "2027-04-10T10:00:00-03:00"}',
    'expediente_electronico', 'EX-1', '2027-04-15T23:59:59.999-03:00', ${cambios.aTiempo ?? true}, 'usuario:u',
    '2087-02-28')`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
  await base.pool.query(`
    insert into ambiente.pasivos_detectados
      (id, empresa_id, linea, ramal, km_inicio, km_fin, tipo, descripcion, detectado_en, clasificacion, fundamento,
       clasificado_por, clasificado_en, aviso_vence_en, conservar_hasta, registrado_por)
    values ('${PASIVO}', 'concesionaria', 'belgrano', 'c3', 2.1, 2.3, 'basural', 'Residuos',
      '2027-03-15T10:00:00-03:00', 'preexistente_no_conocido', 'No estaba', 'usuario:u', '2027-03-16T10:00:00-03:00',
      '2027-04-15T23:59:59.999-03:00', '2087-02-28', 'usuario:u');
    insert into ambiente.pedidos_informacion
      (id, empresa_id, linea, ramal, recibido_en, requirente, asunto, plazo_cantidad, plazo_unidad, vence_en,
       conservar_hasta, registrado_por)
    values ('${PEDIDO}', 'concesionaria', 'belgrano', 'c3', '2027-05-03T10:00:00-03:00', 'AC', 'Mapas', 10,
      'dias_habiles', '2027-05-17T23:59:59.999-03:00', '2087-02-28', 'usuario:u');
  `);
  await base.pool.query(documento("dpi_00000000-0000-4000-8000-000000000001"));
});

afterAll(() => base?.cerrar());

describe("esquema de los envíos a la AC", () => {
  it("REQ-AMB-007: la comunicación del pasivo dice si salió a tiempo según su vencimiento, y es una por pasivo", async () => {
    await expect(
      base.pool.query(comunicacion(COMUNICACION, { enviadaEn: "2027-04-20T10:00:00-03:00", aTiempo: true })),
    ).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(comunicacion(COMUNICACION));
    await expect(base.pool.query(comunicacion("cpa_00000000-0000-4000-8000-000000000002"))).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("REQ-AMB-007: la comunicación no se modifica ni se borra, y el pasivo comunicado no cambia su detección ni su clase", async () => {
    for (const pool of [base.pool, base.poolApp]) {
      await expect(
        pool.query(`update ambiente.comunicaciones_pasivo set referencia = 'otra' where id = '${COMUNICACION}'`),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(pool.query("delete from ambiente.comunicaciones_pasivo")).rejects.toMatchObject({ code: "42501" });
    }
    await expect(
      base.pool.query(
        `update ambiente.pasivos_detectados set detectado_en = '2027-03-20T10:00:00-03:00' where id = '${PASIVO}'`,
      ),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya se comunicó") });
    await expect(
      base.pool.query(
        `update ambiente.pasivos_detectados
            set clasificacion = 'generado_por_obras_o_servicios', aviso_vence_en = null where id = '${PASIVO}'`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    // Lo que no se juzgó con el reloj sí se corrige.
    await base.pool.query(`update ambiente.pasivos_detectados set descripcion = 'Basural' where id = '${PASIVO}'`);
  });

  it("REQ-AMB-017: después del envío la respuesta no suma ni reemplaza documentos, y el pedido no cambia su plazo", async () => {
    const respuesta = `
      insert into ambiente.respuestas_pedido_informacion
        (id, empresa_id, linea, ramal, pedido_id, texto, texto_huella, documentos, huella, enviada_en, medio,
         referencia, vence_en, a_tiempo, registrada_por, conservar_hasta)
      values ('${RESPUESTA}', 'concesionaria', 'belgrano', 'c3', '${PEDIDO}', 'Se acompaña', '${HUELLA}',
        '[{"documentoId":"dpi_00000000-0000-4000-8000-000000000001","huella":"${HUELLA}"}]', '${HUELLA}',
        '2027-05-10T10:00:00-03:00', 'mesa_de_entradas', 'Nota 9/27', '2027-05-17T23:59:59.999-03:00', true,
        'usuario:u', '2087-02-28')`;
    await expect(base.pool.query(respuesta.replace(/'\[\{.*\}\]'/, "'[]'"))).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(respuesta);
    await expect(
      base.pool.query(respuesta.replace(RESPUESTA, `rpi_${"0".repeat(8)}-0000-4000-8000-000000000002`)),
    ).rejects.toMatchObject({ code: "23505" });

    await expect(base.pool.query(documento("dpi_00000000-0000-4000-8000-000000000002"))).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("ya se envió"),
    });
    await expect(
      base.pool.query(
        `update ambiente.documentos_pedido_informacion set documento_huella = '${"b".repeat(64)}'
          where pedido_id = '${PEDIDO}'`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    // La aplicación (crm_app) ni siquiera tiene DELETE en los documentos del pedido: falla por privilegio, antes que el
    // disparador de inalterabilidad (que `http/pedidos.test.ts` prueba con la dueña de la base).
    await expect(base.poolApp.query("delete from ambiente.documentos_pedido_informacion")).rejects.toMatchObject({
      code: "42501",
      message: expect.not.stringContaining("no admite DELETE"),
    });
    await expect(
      base.pool.query(`update ambiente.pedidos_informacion set plazo_cantidad = 30 where id = '${PEDIDO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya se respondió") });
    for (const pool of [base.pool, base.poolApp]) {
      await expect(
        pool.query(`update ambiente.respuestas_pedido_informacion set texto = 'otro' where id = '${RESPUESTA}'`),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(pool.query("delete from ambiente.respuestas_pedido_informacion")).rejects.toMatchObject({
        code: "42501",
      });
    }
  });
});
