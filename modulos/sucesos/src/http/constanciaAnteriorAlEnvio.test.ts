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

const enviar = (usuario: Usuario, id: string, huella: string, evidencias: { concedente?: string; cnrt?: string }) =>
  pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
    tipo: "hecho_relevante",
    huella,
    canal: "correo_electronico",
    enviadaEn: ENVIADA_EN,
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

    // Con el acuse cargado después del envío, sí: cumple a la hora del envío.
    const acuse = await evidenciaCargadaEn(id, DESPUES_DEL_ENVIO);
    const enviada = await ok(enviar(usuario, id, huella, { concedente: acuse, cnrt: acuse }), 201);
    expect(enviada).toMatchObject({ retroactiva: true, cumplidoEn: iso(ENVIADA_EN), enPlazo: true });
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
