// Una evidencia cargada antes de la hora declarada del envío no es su constancia (T1-172; REQ-SUC-006; contrato
// 24.3.1): ni el acuse ni el comprobante del canal pueden ser anteriores al envío que prueban. Ni en el envío ni
// asociada después mueve el reloj del hecho relevante a `enviadaEn`. Contra PostgreSQL real (ADR 0006), con
// `fastify.inject` y sin almacén: las evidencias se insertan con la credencial dueña con su `cargada_en`, como las
// dejaría la carga (T1-29) a esa hora.
import { randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía: la hora del servidor y la del registro de cada envío.
const HOY = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

/** Ocurrido ayer a las 06:00, conocido a las 06:10: su reloj de 24 h venció hoy a las 06:10, antes del registro. */
const suceso = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-07T06:00:00-03:00",
  horaConocimiento: "2027-07-07T06:10:00-03:00",
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
};

/** Declarado en plazo, ayer a la noche; se registra hoy al mediodía. */
const ENVIADA_EN = "2027-07-07T20:00:00-03:00";
/** La foto del suceso, cargada ayer a la mañana: antes del envío declarado. */
const ANTES_DEL_ENVIO = "2027-07-07T07:00:00-03:00";
/** El acuse del destinatario, cargado ayer a la noche, después del envío. */
const DESPUES_DEL_ENVIO = "2027-07-07T20:30:00-03:00";

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (usuario: Usuario) => (await ok(pedir(usuario, "POST", "/sucesos", suceso), 201)) as { id: string };

const huellaDe = async (usuario: Usuario, id: string) => {
  const { comunicaciones } = await ok(pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`));
  return comunicaciones.find((x: { tipo: string }) => x.tipo === "hecho_relevante").huella as string;
};

let siguiente = 0;
/** Una evidencia del suceso con su huella, cargada a `cargadaEn`. */
async function evidenciaCargadaEn(sucesoId: string, cargadaEn: string): Promise<string> {
  siguiente += 1;
  const id = `evi_00000000-0000-4000-8000-${String(1720000 + siguiente).padStart(12, "0")}`;
  await entorno.db
    .insertInto("sucesos.evidencias_del_suceso")
    .values({
      id,
      suceso_id: sucesoId,
      clave: `sucesos/${sucesoId}/${id}`,
      version_archivo: "v1",
      huella: randomBytes(32).toString("hex"),
      tipo: "application/pdf",
      tamano: 1024,
      autor: "usuario:u-1",
      capturada_en: cargadaEn,
      origen_de_captura: "declarada",
      cargada_por: "usuario:u-1",
      cargada_en: cargadaEn,
      conservar_hasta: conservarHasta({ finDeConcesion: "2077-02-28" }),
    })
    .execute();
  return id;
}

const enviar = (
  usuario: Usuario,
  id: string,
  huella: string,
  evidencias: { concedente?: string; cnrt?: string },
  enviadaEn = ENVIADA_EN,
) =>
  pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
    tipo: "hecho_relevante",
    huella,
    canal: "correo_electronico",
    enviadaEn,
    envios: [
      {
        destino: "concedente",
        destinatario: "mesa-de-entradas@concedente.gob.ar",
        ...(evidencias.concedente ? { evidenciaId: evidencias.concedente } : {}),
      },
      {
        destino: "cnrt",
        destinatario: "seguridad@cnrt.gob.ar",
        ...(evidencias.cnrt ? { evidenciaId: evidencias.cnrt } : {}),
      },
    ],
  });

const asociar = (usuario: Usuario, comunicacionId: string, evidenciaId: string) =>
  pedir(usuario, "POST", `/sucesos/comunicaciones/${comunicacionId}/constancias`, { evidenciaId });

const cumplidoEn = async (usuario: Usuario, id: string) => {
  const { relojes } = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
  return relojes.find((r: { clave: string }) => r.clave === "hecho_relevante").cumplidoEn as string | null;
};

const filasDe = async (tabla: string, id: string) => {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from ${sql.table(`sucesos.${tabla}`)} where suceso_id = ${id}`.execute(entorno.db);
  return rows[0]?.n ?? 0;
};

describe("la constancia no puede ser anterior al envío", () => {
  it("REQ-SUC-006: una evidencia cargada antes de enviadaEn da 422 en el envío retroactivo y no deja nada escrito", async () => {
    const usuario = concesionarioDe("emp-cae-envio");
    const { id } = await alta(usuario);
    const foto = await evidenciaCargadaEn(id, ANTES_DEL_ENVIO);
    const huella = await huellaDe(usuario, id);

    const r = await enviar(usuario, id, huella, { concedente: foto, cnrt: foto });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().errores).toEqual([
      expect.objectContaining({ campo: "envios.concedente.evidenciaId" }),
      expect.objectContaining({ campo: "envios.cnrt.evidenciaId" }),
    ]);
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
    expect(await cumplidoEn(usuario, id)).toBeNull();

    // Con el acuse cargado después del envío, sí se acepta; desde la revisión de la PR #384 queda a validar (antes
    // esperaba el reloj cumplido a ENVIADA_EN y en plazo).
    const acuse = await evidenciaCargadaEn(id, DESPUES_DEL_ENVIO);
    const enviada = await ok(enviar(usuario, id, huella, { concedente: acuse, cnrt: acuse }), 201);
    expect(enviada).toMatchObject({ retroactiva: true, cumplidoEn: null, enPlazo: null, aValidarEn: iso(ENVIADA_EN) });
  });

  it("REQ-SUC-006: una evidencia cargada antes de enviadaEn da 422 al asociarla después y el reloj sigue cumplido a la hora del registro", async () => {
    const usuario = concesionarioDe("emp-cae-despues");
    const { id } = await alta(usuario);
    const enviada = await ok(enviar(usuario, id, await huellaDe(usuario, id), {}), 201);
    expect(enviada).toMatchObject({ cumplidoEn: iso(HOY), enPlazo: false });
    const foto = await evidenciaCargadaEn(id, ANTES_DEL_ENVIO);

    for (const envio of enviada.envios as { id: string }[]) {
      const r = await asociar(usuario, envio.id, foto);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().errores).toEqual([expect.objectContaining({ campo: "evidenciaId" })]);
    }
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
    expect(await cumplidoEn(usuario, id)).toBe(iso(HOY));
  });
});

describe("margen de carga y de reloj de la constancia", () => {
  it("REQ-SUC-006: una evidencia cargada dentro de los 15 minutos anteriores a enviadaEn es constancia, en el envío y después; más allá del margen, 422", async () => {
    const usuario = concesionarioDe("emp-cae-margen");
    // Envío no retroactivo a las 11:50 (el servidor marca las 12:00); el comprobante del correo se cargó a las 11:42.
    const enviadaEn = "2027-07-08T11:50:00-03:00";
    const { id } = await alta(usuario);
    const huella = await huellaDe(usuario, id);
    const fueraDelMargen = await evidenciaCargadaEn(id, "2027-07-08T11:34:00-03:00");
    const r = await enviar(usuario, id, huella, { concedente: fueraDelMargen, cnrt: fueraDelMargen }, enviadaEn);
    expect(r.statusCode, r.body).toBe(422);
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);

    const comprobante = await evidenciaCargadaEn(id, "2027-07-08T11:42:00-03:00");
    const enviada = await ok(
      enviar(usuario, id, huella, { concedente: comprobante, cnrt: comprobante }, enviadaEn),
      201,
    );
    expect(enviada).toMatchObject({ retroactiva: false, cumplidoEn: iso(enviadaEn) });
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(2);

    // Asociada después, lo mismo: dentro del margen sí, fuera no.
    const otro = await alta(usuario);
    const sinConstancia = await ok(enviar(usuario, otro.id, await huellaDe(usuario, otro.id), {}, enviadaEn), 201);
    const [concedente] = sinConstancia.envios as { id: string }[];
    if (!concedente) throw new Error("Falta el envío");
    const lejana = await evidenciaCargadaEn(otro.id, "2027-07-08T11:34:00-03:00");
    expect((await asociar(usuario, concedente.id, lejana)).statusCode).toBe(422);
    const cercana = await evidenciaCargadaEn(otro.id, "2027-07-08T11:42:00-03:00");
    await ok(asociar(usuario, concedente.id, cercana), 201);
    expect(await filasDe("constancias_de_comunicacion", otro.id)).toBe(1);
  });
});

describe("la constancia ya estaba cargada al registrarla", () => {
  it("REQ-SUC-006: una evidencia cargada después de la hora del registro da 422, en el envío y al asociarla", async () => {
    const usuario = concesionarioDe("emp-cae-futura");
    const { id } = await alta(usuario);
    const huella = await huellaDe(usuario, id);
    // Cargada un minuto después de la hora del servidor (una carga por migración o relojes desfasados).
    const posterior = await evidenciaCargadaEn(id, "2027-07-08T12:01:00-03:00");
    const r = await enviar(
      usuario,
      id,
      huella,
      { concedente: posterior, cnrt: posterior },
      "2027-07-08T11:55:00-03:00",
    );
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().errores).toEqual([
      expect.objectContaining({ campo: "envios.concedente.evidenciaId" }),
      expect.objectContaining({ campo: "envios.cnrt.evidenciaId" }),
    ]);
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);

    const enviada = await ok(enviar(usuario, id, huella, {}, "2027-07-08T11:55:00-03:00"), 201);
    for (const envio of enviada.envios as { id: string }[]) {
      const asociada = await asociar(usuario, envio.id, posterior);
      expect(asociada.statusCode, asociada.body).toBe(422);
      expect(asociada.json().errores).toEqual([expect.objectContaining({ campo: "evidenciaId" })]);
    }
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
  });
});
