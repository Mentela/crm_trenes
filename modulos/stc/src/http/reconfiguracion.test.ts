// Renovaciones cuando cambia la configuración de la línea y cuando se corrige su línea, contra PostgreSQL real
// (ADR 0006), con `fastify.inject` (REQ-STC-002, T1-121). Una configuración nueva de la línea no hereda las renovaciones
// de la anterior (se piden de nuevo, decisión conservadora pendiente de confirmar); corregir la línea de un sistema
// mueve sus renovaciones y lo publica una por una.
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluarConfiguracionDeArranque } from "../aplicacion/arranque.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const SISTEMAS = "/stc/sistemas-conectados";

/** Mediodía argentino de una fecha. */
const el = (fecha: string) => new Date(`${fecha}T12:00:00-03:00`);

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", SISTEMAS, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

async function renovar(sistemaId: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${sistemaId}/renovaciones`, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

async function eventos(tipo: string, campo: string, id: string) {
  const { rows } = await entorno.base.pool.query<{ datos: Record<string, unknown> }>(
    "select datos from eventos.outbox where tipo = $1 and datos->>$2 = $3 order by seq",
    [tipo, campo, id],
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await entorno.base.pool.query<{ accion: string; antes: unknown; despues: unknown }>(
    "select accion, antes, despues from auditoria.registro where recurso = $1 order by secuencia",
    [recurso],
  );
  return rows;
}

const arranque = (fecha: Date, linea: string) =>
  evaluarConfiguracionDeArranque(entorno.db, { empresa: "concesionaria", ahora: fecha, lineas: [linea] });

const LIC_1 = { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2028-12-31" };
const LIC_2 = { tipo: "licencia", referencia: "LIC-2", vigenteDesde: "2029-01-01", venceEl: "2030-12-31" };

describe("configuración nueva de la línea con la renovación cargada en la anterior", () => {
  let anterior: { id: string };
  let nueva: { id: string };

  beforeAll(async () => {
    anterior = await crear({
      linea: "belgrano",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL",
      instrumento: LIC_1,
      rigeDesde: "2027-03-01",
    });
    await renovar(anterior.id, LIC_2);
    // Un cambio de configuración (otro nombre) que rige desde junio de 2028, con la licencia vigente.
    nueva = await crear({
      linea: "belgrano",
      tipo: "stc_bcyl",
      nombre: "STC de BCyL (Belgrano)",
      instrumento: LIC_1,
      rigeDesde: "2028-06-01",
    });
  });

  it("REQ-STC-002: la configuración nueva no hereda las renovaciones de la anterior: se piden de nuevo", async () => {
    const leida = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${nueva.id}`)).json();
    expect(leida).toMatchObject({ instrumento: LIC_1, renovaciones: [] });
    const vieja = (await pedir(USUARIOS.concesionario, "GET", `${SISTEMAS}/${anterior.id}`)).json();
    expect(vieja.renovaciones).toEqual([expect.objectContaining(LIC_2)]);
  });

  it("REQ-STC-002: con la renovación cargada solo en la configuración anterior, el arranque no informa «instrumento vencido» sino dónde está cargada", async () => {
    const { permite, problemas } = await arranque(el("2029-02-01"), "belgrano");
    expect(permite).toBe(false);
    expect(problemas).toEqual([
      {
        linea: "belgrano",
        motivo: "renovacion-en-otra-configuracion",
        detalle: expect.stringMatching(/LIC-2 .*2027-03-01.*2028-06-01/),
      },
    ]);
    expect(problemas.some((p) => p.motivo === "instrumento-vencido")).toBe(false);
  });

  it("REQ-STC-002: cargada de nuevo en la configuración que rige, la renovación cubre la línea", async () => {
    await renovar(nueva.id, LIC_2);
    expect(await arranque(el("2029-02-01"), "belgrano")).toEqual({ permite: true, problemas: [] });
  });
});

describe("corrección de la línea de un sistema con renovaciones", () => {
  let sistema: { id: string; version: number };
  let primera: { id: string };
  let segunda: { id: string };

  beforeAll(async () => {
    sistema = await crear({
      linea: "urquiza",
      tipo: "alternativo",
      nombre: "Sistema alternativo",
      instrumento: { tipo: "contrato", referencia: "C-1", vigenteDesde: "2027-01-01", venceEl: "2028-06-30" },
      rigeDesde: "2027-03-01",
    });
    primera = await renovar(sistema.id, {
      tipo: "contrato",
      referencia: "C-2",
      vigenteDesde: "2028-07-01",
      venceEl: "2030-06-30",
    });
    segunda = await renovar(sistema.id, {
      tipo: "contrato",
      referencia: "C-3",
      vigenteDesde: "2030-07-01",
      venceEl: "2032-06-30",
    });
  });

  it("REQ-STC-002: corregir la línea publica stc.renovacion-actualizada por cada renovación que se mueve, y queda auditado", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${sistema.id}`, {
      version: sistema.version,
      linea: "san-martin",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json().renovaciones).toEqual([
      expect.objectContaining({ id: primera.id, linea: "san-martin", version: 2 }),
      expect.objectContaining({ id: segunda.id, linea: "san-martin", version: 2 }),
    ]);

    for (const [renovacion, referencia] of [
      [primera, "C-2"],
      [segunda, "C-3"],
    ] as const) {
      expect(await eventos("stc.renovacion-actualizada", "renovacionId", renovacion.id)).toEqual([
        expect.objectContaining({
          renovacionId: renovacion.id,
          sistemaId: sistema.id,
          empresaId: "concesionaria",
          linea: "san-martin",
          referencia,
          cambios: ["linea"],
          version: 2,
        }),
      ]);
      const auditoria = await auditados(`stc.renovacion/${renovacion.id}`);
      expect(auditoria.map((a) => a.accion)).toEqual(["crear", "modificar"]);
      expect(auditoria[1]).toMatchObject({
        antes: expect.objectContaining({ linea: "urquiza", version: 1 }),
        despues: expect.objectContaining({ linea: "san-martin", version: 2 }),
      });
    }
  });

  it("REQ-STC-002: una corrección que no mueve la línea no publica eventos de las renovaciones", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${SISTEMAS}/${sistema.id}`, {
      version: sistema.version + 1,
      nombre: "Sistema alternativo (San Martín)",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(await eventos("stc.renovacion-actualizada", "renovacionId", primera.id)).toHaveLength(1);
    expect(await eventos("stc.renovacion-actualizada", "renovacionId", segunda.id)).toHaveLength(1);
  });
});
