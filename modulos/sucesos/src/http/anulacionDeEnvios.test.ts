// Anulación de un envío a la CNRT mal registrado (T1-452; REQ-SUC-014 y REQ-SUC-018; técnico 8.4.1; contrato 24; anexo
// IV 5.5), contra PostgreSQL y un almacén reales (ADR 0006) con `fastify.inject`. La API atiende como `crm_app` (ADR 0011).
// Cada escenario usa la empresa que emite como separador; las carreras van con conexiones distintas del pool.
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  CONCESION,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearTareaDePartesSinEnviar, crearTareaDeRemisionDelRegistro } from "../worker.ts";

let entorno: Entorno;

// Viernes 10 de septiembre de 2027, mediodía: el parte del 9 vence hoy a la medianoche; el registro 1, el 30/9.
const HOY = "2027-09-10T12:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const MOTIVO = "El correo a Ana Gómez rebotó: la casilla no existe";

type Documento = { id: string; huella: string; empresa: string; tipo: string; periodo: string };

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
  entorno.dependencias.db = entorno.base.dbApp;
});
afterAll(() => entorno?.cerrar());
afterEach(() => aLas(HOY));

const aLas = (hora: string) => {
  entorno.dependencias.reloj = relojFijo(hora);
};
const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

const emisorDe = (empresa: string): Usuario => {
  const usuario = concesionarioDe(empresa);
  return { ...usuario, alcance: { ...usuario.alcance, empresas: SIN_RESTRICCION } };
};
const jefeDe = (empresa: string): Usuario => ({
  ...emisorDe(empresa),
  id: `u-jefe-${empresa}`,
  cargos: [{ cargo: "jefe_up", linea: "belgrano" }],
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}
async function rechaza(respuesta: Promise<LightMyRequestResponse>, estado: number, codigo?: string) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
}

const emitir = (usuario: Usuario, cambios: Record<string, string> = {}): Promise<Documento> =>
  ok(
    pedir(usuario, "POST", DOCUMENTOS, {
      tipo: "parte_diario",
      linea: "belgrano",
      periodo: "2027-09-09",
      corte: "2027-09-10T11:00:00-03:00",
      ...cambios,
    }),
    201,
  );
const acuse = () => ({
  tipo: "application/pdf",
  contenido: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
});
const enviar = (usuario: Usuario, documento: Documento, cambios: Record<string, unknown> = {}) =>
  pedir(usuario, "POST", `${DOCUMENTOS}/${documento.id}/envios`, {
    huella: documento.huella,
    enviadoEn: HOY,
    canal: "correo_electronico",
    destinatario: "partes@cnrt.example",
    constancia: "Message-ID 1@concesionaria.example",
    ...cambios,
  });
const anular = (usuario: Usuario, envioId: string, cuerpo: Record<string, unknown> = { motivo: MOTIVO }) =>
  pedir(usuario, "POST", `${ENVIOS}/${envioId}/anulacion`, { causa: "rebotado", ...cuerpo });
const validar = (
  usuario: Usuario,
  envioId: string,
  decision = "aprobada",
  { fundamento = "El acuse del servidor de correo prueba la hora declarada", ...cambios }: Record<string, unknown> = {},
) => pedir(usuario, "POST", `${ENVIOS}/${envioId}/validacion`, { decision, fundamento, ...cambios });
const leer = (usuario: Usuario, documento: Documento) => ok(pedir(usuario, "GET", `${DOCUMENTOS}/${documento.id}`));

/** El parte del 8, enviado en plazo según la hora declarada y cargado un día tarde con su acuse: queda a validar. */
const TARDIO = { enviadoEn: "2027-09-09T09:30:00-03:00" };
async function cargadoTarde(empresa: string, usuario = emisorDe(empresa)) {
  aLas("2027-09-09T09:00:00-03:00");
  const parte = await emitir(usuario, { periodo: "2027-09-08", corte: "2027-09-09T08:00:00-03:00" });
  aLas(HOY);
  const envio = await ok(enviar(usuario, parte, { ...TARDIO, archivo: acuse() }), 201);
  expect(envio.remision.estado).toBe("a_validar");
  return { usuario, parte, envio };
}

const anulaciones = async (envioId: string) =>
  (
    await sql<Record<string, unknown>>`
      select * from sucesos.anulaciones_de_envio_a_la_cnrt where envio_id = ${envioId}`.execute(entorno.db)
  ).rows;

describe("anular un envío", () => {
  it("REQ-SUC-018: con motivo, el envío queda con quién lo anuló, cuándo y por qué, y el parte vuelve a pendiente", async () => {
    const usuario = emisorDe("emp-anu-basico");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte, { archivo: acuse() }), 201);
    expect(envio).toMatchObject({ anulacion: null, remision: { estado: "cumplida" } });

    aLas("2027-09-10T13:00:00-03:00");
    // Lo puede anular quien lo registró: anular nunca mejora el cumplimiento.
    const anulado = await ok(anular(usuario, envio.id), 201);
    const anulacion = {
      id: expect.stringMatching(/^ane_/),
      anuladoEn: iso("2027-09-10T13:00:00-03:00"),
      causa: "rebotado",
      anuladoPor: `usuario:${usuario.id}`,
      motivo: MOTIVO,
    };
    expect(anulado).toMatchObject({
      id: envio.id,
      enviadoEn: iso(HOY),
      constancia: "Message-ID 1@concesionaria.example",
      aValidar: false,
      anulacion,
      remision: { estado: "pendiente", cumplidaEn: null, aValidarEn: null },
    });
    // El historial lo sigue mostrando, y su acuse se sigue bajando.
    expect(await leer(usuario, parte)).toMatchObject({
      remision: { estado: "pendiente" },
      envios: [{ id: envio.id, anulacion }],
    });
    expect((await pedir(usuario, "GET", `${ENVIOS}/${envio.id}/archivo`)).statusCode).toBe(200);
    const { documentos } = await ok(pedir(usuario, "GET", `${DOCUMENTOS}?periodo=2027-09-09`));
    expect(documentos.find((d: Documento) => d.id === parte.id).remision.estado).toBe("pendiente");
  });

  it("REQ-SUC-018: pasado el plazo queda vencida; con otro envío que vale, cumple con ese", async () => {
    const usuario = emisorDe("emp-anu-vencido");
    const parte = await emitir(usuario);
    const primero = await ok(enviar(usuario, parte), 201);
    aLas("2027-09-10T14:00:00-03:00");
    const reenvio = { enviadoEn: "2027-09-10T14:00:00-03:00", destinatario: "mesa@cnrt.example" };
    const segundo = await ok(enviar(usuario, parte, reenvio), 201);

    aLas("2027-09-12T10:00:00-03:00");
    const conOtro = await ok(anular(usuario, primero.id), 201);
    expect(conOtro.remision).toMatchObject({ estado: "cumplida", cumplidaEn: iso("2027-09-10T14:00:00-03:00") });
    expect((await ok(anular(usuario, segundo.id), 201)).remision).toMatchObject({
      estado: "vencida",
      cumplidaEn: null,
    });
  });

  it("REQ-SUC-014: sin motivo, vacío o demasiado corto responde 422 y no anula", async () => {
    const usuario = emisorDe("emp-anu-motivo");
    const registro = await emitir(usuario, { tipo: "registro_semestral", periodo: "1" });
    const envio = await ok(enviar(usuario, registro, { canal: "nota" }), 201);
    for (const cuerpo of [{}, { motivo: "" }, { motivo: "    " }, { motivo: "rebotó" }]) {
      await rechaza(anular(usuario, envio.id, cuerpo), 422, "anulacion-sin-motivo");
    }
    await rechaza(pedir(usuario, "POST", `${ENVIOS}/${envio.id}/anulacion`), 400);
    await rechaza(anular(usuario, envio.id, { motivo: "x".repeat(2001) }), 400);
    expect(await leer(usuario, registro)).toMatchObject({ envios: [{ anulacion: null }] });
    await ok(anular(usuario, envio.id), 201);
  });

  it("REQ-SUC-014: anularlo dos veces responde 409, y el mismo envío se puede volver a registrar bien", async () => {
    const usuario = emisorDe("emp-anu-repetido");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    await rechaza(enviar(usuario, parte), 409, "envio-ya-registrado");
    await ok(anular(usuario, envio.id), 201);
    await rechaza(anular(usuario, envio.id), 409, "envio-ya-anulado");
    expect(await anulaciones(envio.id)).toHaveLength(1);
    // La constancia estaba mal copiada: la misma hora, canal y destinatario valen otra vez.
    const bien = await ok(enviar(usuario, parte, { constancia: "Message-ID 2@concesionaria.example" }), 201);
    expect(bien.remision.estado).toBe("cumplida");
    expect((await leer(usuario, parte)).envios).toHaveLength(2);
    await rechaza(enviar(usuario, parte), 409, "envio-ya-registrado");
  });

  it("REQ-SUC-014: se audita y publica sin el motivo ni quién, en la misma transacción", async () => {
    const usuario = emisorDe("emp-anu-atomico");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    const recurso = `sucesos.envio-a-la-cnrt/${envio.id}`;
    const evento = "sucesos.envio-a-la-cnrt-anulado";
    await sql`create function eventos.fallar_al_anular() returns trigger language plpgsql as
      $$ begin raise exception 'falla provocada'; end $$`.execute(entorno.db);
    await sql`create trigger fallar_al_anular before insert on eventos.outbox
      for each row when (new.tipo = ${sql.lit(evento)}) execute function eventos.fallar_al_anular()`.execute(
      entorno.db,
    );
    try {
      expect((await anular(usuario, envio.id)).statusCode).toBe(500);
    } finally {
      await sql`drop trigger fallar_al_anular on eventos.outbox`.execute(entorno.db);
      await sql`drop function eventos.fallar_al_anular()`.execute(entorno.db);
    }
    expect(await anulaciones(envio.id)).toEqual([]);
    expect((await entorno.auditados(recurso)).map((a) => a.accion)).toEqual(["registrar-envio"]);

    const { anulacion } = await ok(anular(usuario, envio.id), 201);
    expect(await entorno.auditados(recurso)).toEqual([
      { accion: "registrar-envio", actor: `usuario:${usuario.id}` },
      { accion: "anular-envio", actor: `usuario:${usuario.id}` },
    ]);
    const eventos = await entorno.eventos(evento, "envioId", envio.id);
    expect(eventos).toEqual([
      {
        envioId: envio.id,
        anulacionId: anulacion.id,
        documentoId: parte.id,
        empresaId: usuario.empresa,
        linea: "belgrano",
        documento: "parte_diario",
        periodo: "2027-09-09",
        anuladoEn: iso(HOY),
        causa: "rebotado",
        remision: {
          vence: iso("2027-09-10T23:59:59.999-03:00"),
          estado: "pendiente",
          cumplidaEn: null,
          aValidarEn: null,
        },
      },
    ]);
    const { rows } = await sql<{ antes: unknown; despues: unknown }>`select antes, despues from auditoria.registro
      where recurso = ${recurso} and accion = 'anular-envio'`.execute(entorno.db);
    expect(rows).toEqual([
      {
        antes: expect.objectContaining({ anulacion: null, validacion: null }),
        despues: expect.objectContaining({
          anulacionId: anulacion.id,
          largoDeMotivo: MOTIVO.length,
          motivo: "[reservado]",
        }),
      },
    ]);
    expect(JSON.stringify([rows, eventos])).not.toMatch(/Gómez|rebotó/);
  });
});

describe("anular un envío con una decisión", () => {
  it("REQ-SUC-018: se anula nombrando la decisión que se vio; sin ella, o con otra, 409", async () => {
    const empresa = "emp-anu-validado";
    const { usuario, envio } = await cargadoTarde(empresa);
    await rechaza(anular(usuario, envio.id, { motivo: MOTIVO, validacionId: `vec_${"0".repeat(36)}` }), 409);
    const { validacion } = await ok(validar(jefeDe(empresa), envio.id), 201);
    await rechaza(anular(usuario, envio.id), 409, "validacion-distinta");
    const anulado = await ok(anular(usuario, envio.id, { motivo: MOTIVO, validacionId: validacion.id }), 201);
    // La decisión queda a la vista; el envío ya no cuenta.
    expect(anulado).toMatchObject({
      validacion: { id: validacion.id, decision: "aprobada" },
      anulacion: { motivo: MOTIVO },
      remision: { estado: "vencida" },
    });
  });
});

describe("la causa de la anulación, a la vista de la CNRT (T1-474; contrato 7.6.5.1 y 24)", () => {
  it("REQ-SUC-014: es obligatoria y de la lista: sin ella 422, con otra 400, y no anula", async () => {
    const usuario = emisorDe("emp-anu-causa");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    await rechaza(anular(usuario, envio.id, { motivo: MOTIVO, causa: undefined }), 422, "anulacion-sin-causa");
    await rechaza(anular(usuario, envio.id, { motivo: MOTIVO, causa: null }), 400);
    for (const causa of ["", "sin_dato", "El correo a Ana Gómez rebotó"]) {
      await rechaza(anular(usuario, envio.id, { motivo: MOTIVO, causa }), 400);
    }
    expect(await anulaciones(envio.id)).toEqual([]);
  });

  it("REQ-SUC-018: cada causa de la lista la ve quien ve el documento; el motivo y quién anuló, solo el concesionario", async () => {
    const usuario = emisorDe("emp-anu-causas");
    const sub: Usuario = {
      ...subcontratistaDe(usuario.empresa, []),
      alcance: { ...usuario.alcance, lineas: ["belgrano"] },
    };
    const parte = await emitir(usuario);
    const causas = ["rebotado", "cargado_por_error", "documento_equivocado", "otra"];
    for (const causa of causas) {
      const envio = await ok(enviar(usuario, parte), 201);
      await ok(anular(usuario, envio.id, { causa, motivo: MOTIVO }), 201);
    }
    const vistas = async (quien: Usuario) =>
      (await leer(quien, parte)).envios.map((e: { anulacion: Record<string, unknown> }) => e.anulacion);
    const delConcesionario = await vistas(usuario);
    expect(delConcesionario.map((a: { causa: string }) => a.causa).sort()).toEqual([...causas].sort());
    expect(delConcesionario).toEqual(
      causas.map(() => expect.objectContaining({ motivo: MOTIVO, anuladoPor: `usuario:${usuario.id}` })),
    );
    for (const ajeno of [CNRT, sub]) {
      expect(await vistas(ajeno)).toEqual(
        delConcesionario.map((a: object) => ({ ...a, motivo: null, anuladoPor: null })),
      );
    }
  });

  it("REQ-SUC-014: la de una anulación anterior a la causa se lee sin dato", async () => {
    const usuario = emisorDe("emp-anu-sin-causa");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    // Como quedaron las de antes de la 0034 (`src/db/migracion0034.test.ts`): la base ya no deja agregar una así.
    await sql`alter table sucesos.anulaciones_de_envio_a_la_cnrt disable trigger anulacion_con_causa`.execute(
      entorno.db,
    );
    try {
      await sql`insert into sucesos.anulaciones_de_envio_a_la_cnrt
        (id, envio_id, empresa_id, linea, motivo, anulado_por, anulado_en, conservar_hasta)
        values (${`ane_${randomUUID()}`}, ${envio.id}, ${usuario.empresa}, 'belgrano', ${MOTIVO}, 'usuario:x', ${HOY},
          '2099-12-31')`.execute(entorno.db);
    } finally {
      await sql`alter table sucesos.anulaciones_de_envio_a_la_cnrt enable trigger anulacion_con_causa`.execute(
        entorno.db,
      );
    }
    expect((await leer(CNRT, parte)).envios).toEqual([
      expect.objectContaining({ anulacion: expect.objectContaining({ causa: null, motivo: null, anuladoPor: null }) }),
    ]);
  });
});

/** El fundamento con el que se rechaza el primer envío: lo lee quien decide sobre el segundo. */
const EL_ACUSE_ES_OTRO = "El acuse que se cargó es de un correo del día anterior";
const MAS_TARDE = "2027-09-10T13:00:00-03:00";
const FUNDADO = { fundamento: EL_ACUSE_ES_OTRO };

/** Un envío cargado tarde que un Jefe de UP rechazó y, salvo `sinAnular`, se anuló después. */
async function rechazadoYAnulado(empresa: string, { sinAnular = false } = {}) {
  const { usuario, parte, envio } = await cargadoTarde(empresa);
  const { validacion } = await ok(validar(jefeDe(empresa), envio.id, "rechazada", FUNDADO), 201);
  const anularlo = () =>
    ok(anular(usuario, envio.id, { causa: "documento_equivocado", motivo: MOTIVO, validacionId: validacion.id }), 201);
  if (!sinAnular) await anularlo();
  aLas(MAS_TARDE);
  const reenviar = async (cambios: Record<string, unknown> = {}) =>
    ok(enviar(usuario, parte, { ...TARDIO, archivo: acuse(), ...cambios }), 201);
  return { usuario, parte, envio, rechazo: validacion as { id: string }, jefe: jefeDe(empresa), reenviar, anularlo };
}

describe("otra validación tras un rechazo (T1-474; contrato 24; anexo IV 5.5)", () => {
  it("REQ-SUC-018: anulado el rechazado, el que se registra después se valida una vez más, con el rechazo y su fundamento a la vista", async () => {
    const empresa = "emp-anu-rechazado";
    const { usuario, parte, envio, rechazo, jefe, reenviar } = await rechazadoYAnulado(empresa);
    const otro = await reenviar();
    const rechazoAnterior = {
      id: rechazo.id,
      envioId: envio.id,
      documentoId: parte.id,
      decididaEn: iso(HOY),
      fundamento: EL_ACUSE_ES_OTRO,
    };
    expect(otro).toMatchObject({
      aValidar: true,
      remision: { estado: "a_validar", aValidarEn: iso(TARDIO.enviadoEn) },
    });
    const visto = async (quien: Usuario) =>
      (await leer(quien, parte)).envios.find((e: { id: string }) => e.id === otro.id);
    expect((await visto(jefe)).rechazoAnterior).toEqual(rechazoAnterior);
    expect((await visto(CNRT)).rechazoAnterior).toEqual(rechazoAnterior);
    // Quien no ocupa un cargo ve que hubo un rechazo, sin su fundamento, como en `validacion`.
    expect((await visto(usuario)).rechazoAnterior).toEqual({ ...rechazoAnterior, fundamento: null });

    // Quien decide nombra el rechazo que vio.
    await rechaza(validar(jefe, otro.id), 409, "rechazo-anterior-distinto");
    const ajeno = { rechazoAnteriorId: `vec_${randomUUID()}` };
    await rechaza(validar(jefe, otro.id, "aprobada", ajeno), 409, "rechazo-anterior-distinto");
    const aprobado = await ok(validar(jefe, otro.id, "aprobada", { rechazoAnteriorId: rechazo.id }), 201);
    expect(aprobado).toMatchObject({
      validacion: { decision: "aprobada" },
      rechazoAnterior: { id: rechazo.id },
      remision: { estado: "cumplida", cumplidaEn: iso(TARDIO.enviadoEn) },
    });
    // El rechazo sigue en el historial, también para la CNRT.
    expect((await leer(CNRT, parte)).envios.find((e: { id: string }) => e.id === envio.id)).toMatchObject({
      validacion: { id: rechazo.id, decision: "rechazada", fundamento: EL_ACUSE_ES_OTRO },
      anulacion: { causa: "documento_equivocado", motivo: null, anuladoPor: null },
      rechazoAnterior: null,
    });
  });

  it("REQ-SUC-014: decide un Jefe de UP que no lo registró: ni quien lo registró, ni quien no tiene el cargo", async () => {
    const empresa = "emp-anu-rechazo-quien";
    const { usuario, parte, rechazo, jefe } = await rechazadoYAnulado(empresa);
    const otro = await ok(enviar(jefe, parte, { ...TARDIO, archivo: acuse() }), 201);
    const nombrandolo = { rechazoAnteriorId: rechazo.id };
    for (const no of [jefe, usuario, CNRT]) await rechaza(validar(no, otro.id, "aprobada", nombrandolo), 403);
    await ok(validar({ ...jefe, id: "u-otro-jefe" }, otro.id, "aprobada", nombrandolo), 201);
  });

  it("REQ-SUC-014: tampoco decide quien registró el envío rechazado, aunque el nuevo lo haya cargado otra persona; sí quien lo rechazó", async () => {
    const empresa = "emp-anu-rechazo-registrador";
    const jefe = jefeDe(empresa);
    const registrador: Usuario = { ...jefe, id: `u-otro-jefe-${empresa}` };
    const { parte, envio } = await cargadoTarde(empresa, registrador);
    const { validacion } = await ok(validar(jefe, envio.id, "rechazada", FUNDADO), 201);
    await ok(anular(registrador, envio.id, { motivo: MOTIVO, validacionId: validacion.id }), 201);
    aLas(MAS_TARDE);
    const otro = await ok(enviar(emisorDe(empresa), parte, { ...TARDIO, archivo: acuse() }), 201);
    expect(otro.aValidar).toBe(true);
    const nombrandolo = { rechazoAnteriorId: validacion.id };
    for (const decision of ["aprobada", "rechazada"]) {
      await rechaza(validar(registrador, otro.id, decision, nombrandolo), 403);
    }
    expect((await leer(jefe, parte)).remision.estado).toBe("a_validar");
    const aprobado = await ok(validar(jefe, otro.id, "aprobada", nombrandolo), 201);
    expect(aprobado.remision.estado).toBe("cumplida");
  });

  it("REQ-SUC-014: sin anular el rechazado, o con un envío registrado antes de anularlo, no se valida", async () => {
    const empresa = "emp-anu-rechazo-vigente";
    const { usuario, parte, rechazo, jefe, reenviar, anularlo } = await rechazadoYAnulado(empresa, { sinAnular: true });
    const nombrandolo = { rechazoAnteriorId: rechazo.id };
    const deAntes = await reenviar({ destinatario: "mesa@cnrt.example" });
    expect(deAntes).toMatchObject({ aValidar: false, rechazoAnterior: null, remision: { estado: "cumplida_tarde" } });
    await rechaza(validar(jefe, deAntes.id, "aprobada", nombrandolo), 409, "envio-no-validable");
    aLas("2027-09-10T14:00:00-03:00");
    // Anular, por sí solo, no mejora el período: hay que registrar el envío de nuevo.
    expect((await anularlo()).remision).toMatchObject({ estado: "cumplida_tarde", cumplidaEn: iso(MAS_TARDE) });
    await rechaza(validar(jefe, deAntes.id, "aprobada", nombrandolo), 409, "envio-no-validable");

    await ok(anular(usuario, deAntes.id), 201);
    const denuevo = await ok(enviar(usuario, parte, { ...TARDIO, archivo: acuse() }), 201);
    expect(denuevo.aValidar).toBe(true);
    await ok(validar(jefe, denuevo.id, "aprobada", nombrandolo), 201);
  });

  it("REQ-SUC-018: con un segundo rechazo no hay otra, ni tampoco si se aprobó y se anuló", async () => {
    for (const decision of ["rechazada", "aprobada"]) {
      const empresa = `emp-anu-segunda-${decision}`;
      const { usuario, parte, rechazo, jefe, reenviar } = await rechazadoYAnulado(empresa);
      const segundo = await reenviar();
      const { validacion, remision } = await ok(
        validar(jefe, segundo.id, decision, { rechazoAnteriorId: rechazo.id }),
        201,
      );
      expect(remision.estado).toBe(decision === "aprobada" ? "cumplida" : "cumplida_tarde");
      aLas("2027-09-10T15:00:00-03:00");
      await ok(anular(usuario, segundo.id, { motivo: MOTIVO, validacionId: validacion.id }), 201);
      const tercero = await reenviar();
      expect(tercero).toMatchObject({ aValidar: false, rechazoAnterior: null, remision: { estado: "cumplida_tarde" } });
      for (const rechazoAnteriorId of [rechazo.id, validacion.id, null]) {
        await rechaza(validar(jefe, tercero.id, "aprobada", { rechazoAnteriorId }), 409, "envio-no-validable");
      }
      expect((await leer(usuario, parte)).envios).toHaveLength(3);
    }
  });

  it("REQ-SUC-014: sin un rechazo en el período no se nombra ninguno", async () => {
    const empresa = "emp-anu-sin-rechazo";
    const { envio } = await cargadoTarde(empresa);
    expect(envio.rechazoAnterior).toBeNull();
    const inventado = { rechazoAnteriorId: `vec_${randomUUID()}` };
    await rechaza(validar(jefeDe(empresa), envio.id, "aprobada", inventado), 409, "rechazo-anterior-distinto");
    await ok(validar(jefeDe(empresa), envio.id), 201);
  });

  it("REQ-SUC-014: la segunda decisión se audita y publica con el rechazo que nombra, y sin su fundamento, en la misma transacción", async () => {
    const { rechazo, jefe, reenviar } = await rechazadoYAnulado("emp-anu-segunda-auditada");
    const otro = await reenviar();
    const evento = "sucesos.envio-a-la-cnrt-validado";
    const nombrandolo = { rechazoAnteriorId: rechazo.id, fundamento: "Ahora el acuse es el del correo de Ana Gómez" };
    const guardadas = async () =>
      (await sql`select 1 from sucesos.validaciones_de_envio_a_la_cnrt where envio_id = ${otro.id}`.execute(entorno.db))
        .rows.length;
    await sql`create function eventos.fallar_al_validar() returns trigger language plpgsql as
      $$ begin raise exception 'falla provocada'; end $$`.execute(entorno.db);
    await sql`create trigger fallar_al_validar before insert on eventos.outbox
      for each row when (new.tipo = ${sql.lit(evento)}) execute function eventos.fallar_al_validar()`.execute(
      entorno.db,
    );
    try {
      expect((await validar(jefe, otro.id, "rechazada", nombrandolo)).statusCode).toBe(500);
    } finally {
      await sql`drop trigger fallar_al_validar on eventos.outbox`.execute(entorno.db);
      await sql`drop function eventos.fallar_al_validar()`.execute(entorno.db);
    }
    expect(await guardadas()).toBe(0);

    await ok(validar(jefe, otro.id, "rechazada", nombrandolo), 201);
    const eventos = await entorno.eventos(evento, "envioId", otro.id);
    expect(eventos).toEqual([expect.objectContaining({ decision: "rechazada", rechazoAnteriorId: rechazo.id })]);
    const { rows } = await sql<{ despues: unknown }>`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${otro.id}`} and accion = 'validar'`.execute(entorno.db);
    expect(rows).toEqual([
      { despues: expect.objectContaining({ rechazoAnteriorId: rechazo.id, fundamento: "[reservado]" }) },
    ]);
    expect(JSON.stringify([rows, eventos])).not.toMatch(/Gómez|acuse/);
  });
});

describe("a quién le toca decidir, como lo dice cada envío (`puedeValidar`; T1-451)", () => {
  const verEnvio = async (quien: Usuario, parte: Documento, id: string) =>
    (await leer(quien, parte)).envios.find((e: { id: string }) => e.id === id);

  it("REQ-SUC-014: solo al Jefe de UP de la línea que no lo registró, que es a quien la validación no le da 403", async () => {
    const empresa = "emp-anu-puede";
    const registrador: Usuario = { ...jefeDe(empresa), id: `u-registrador-${empresa}` };
    const { parte, envio } = await cargadoTarde(empresa, registrador);
    expect(envio.puedeValidar).toBe(false);
    const jefe = jefeDe(empresa);
    const deOtraLinea: Usuario = { ...jefe, id: "u-jefe-ajeno", cargos: [{ cargo: "jefe_up", linea: "urquiza" }] };
    for (const [caso, quien] of [
      ["otro concesionario, sin el cargo", emisorDe(empresa)],
      ["el Jefe de UP de otra línea", deOtraLinea],
      ["quien registró el envío, aunque sea Jefe de UP", registrador],
      ["la CNRT", CNRT],
    ] as const) {
      expect((await verEnvio(quien, parte, envio.id)).puedeValidar, caso).toBe(false);
      await rechaza(validar(quien, envio.id), 403);
    }
    // A quien no ve quién lo registró tampoco se lo dice esto.
    expect(await verEnvio(CNRT, parte, envio.id)).toMatchObject({ registradoPor: null, puedeValidar: false });

    expect((await verEnvio(jefe, parte, envio.id)).puedeValidar).toBe(true);
    // Decidido, no hay nada más que decidir.
    expect((await ok(validar(jefe, envio.id), 201)).puedeValidar).toBe(false);
    expect((await verEnvio(jefe, parte, envio.id)).puedeValidar).toBe(false);
  });

  it("REQ-SUC-014: tras un rechazo, tampoco a quien registró el envío rechazado; sí a quien lo rechazó", async () => {
    const empresa = "emp-anu-puede-rechazo";
    const jefe = jefeDe(empresa);
    const registrador: Usuario = { ...jefe, id: `u-registrador-${empresa}` };
    const { parte, envio } = await cargadoTarde(empresa, registrador);
    const { validacion } = await ok(validar(jefe, envio.id, "rechazada", FUNDADO), 201);
    await ok(anular(registrador, envio.id, { motivo: MOTIVO, validacionId: validacion.id }), 201);
    aLas(MAS_TARDE);
    const otro = await ok(enviar(emisorDe(empresa), parte, { ...TARDIO, archivo: acuse() }), 201);
    expect((await verEnvio(registrador, parte, otro.id)).puedeValidar).toBe(false);
    await rechaza(validar(registrador, otro.id, "aprobada", { rechazoAnteriorId: validacion.id }), 403);
    expect((await verEnvio(jefe, parte, otro.id)).puedeValidar).toBe(true);
    expect((await verEnvio(jefe, parte, envio.id)).puedeValidar).toBe(false);
    await ok(validar(jefe, otro.id, "aprobada", { rechazoAnteriorId: validacion.id }), 201);
  });
});

describe("dos personas a la vez, cada una con su conexión", () => {
  /** Lanza los pedidos en orden con el período tomado por una tercera conexión y lo suelta cuando todos esperan. */
  async function enFila(documento: Documento, pedidos: (() => Promise<LightMyRequestResponse>)[]) {
    const clave = `sucesos.a-la-cnrt:${JSON.stringify([documento.empresa, "belgrano", documento.tipo, documento.periodo])}`;
    const esperando = async () =>
      (
        await sql`select 1 from pg_locks where locktype = 'advisory' and not granted
          and database = (select oid from pg_database where datname = current_database())`.execute(entorno.db)
      ).rows.length;
    const enCurso: Promise<LightMyRequestResponse>[] = [];
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${clave}, 0))`.execute(trx);
      for (const pedido of pedidos) {
        enCurso.push(pedido());
        // PostgreSQL atiende el candado en el orden de llegada.
        await expect.poll(esperando, { timeout: 5000 }).toBe(enCurso.length);
      }
    });
    return Promise.all(enCurso);
  }

  it("REQ-SUC-014: anulación contra validación: entra la primera y la otra recibe 409, nunca las dos", async () => {
    for (const primero of ["anular", "validar"]) {
      const empresa = `emp-anu-carrera-${primero}`;
      const { usuario, parte, envio } = await cargadoTarde(empresa);
      const pedidos = [() => anular(usuario, envio.id), () => validar(jefeDe(empresa), envio.id)];
      if (primero === "validar") pedidos.reverse();
      const [gana, pierde] = await enFila(parte, pedidos);
      expect([gana?.statusCode, pierde?.statusCode], pierde?.body).toEqual([201, 409]);
      expect(pierde?.json().codigo).toBe(primero === "anular" ? "envio-anulado" : "validacion-distinta");
      const [visto] = (await leer(usuario, parte)).envios;
      expect([visto.anulacion !== null, visto.validacion !== null]).toEqual([
        primero === "anular",
        primero === "validar",
      ]);
    }
  });

  it("REQ-SUC-014: tras un rechazo, dos validaciones a la vez de dos envíos dejan una sola", async () => {
    const { parte, rechazo, jefe, reenviar } = await rechazadoYAnulado("emp-anu-carrera-segunda");
    const uno = await reenviar();
    const dos = await reenviar({ destinatario: "mesa@cnrt.example" });
    const nombrandolo = { rechazoAnteriorId: rechazo.id };
    const [gana, pierde] = await enFila(parte, [
      () => validar(jefe, uno.id, "rechazada", nombrandolo),
      () => validar({ ...jefe, id: "u-otro-jefe" }, dos.id, "aprobada", nombrandolo),
    ]);
    expect([gana?.statusCode, pierde?.statusCode], pierde?.body).toEqual([201, 409]);
    expect(pierde?.json().codigo).toBe("envio-no-validable");
    expect((await leer(jefe, parte)).envios.map((e: { validacion: unknown }) => e.validacion !== null)).toEqual(
      expect.arrayContaining([true, true, false]),
    );
  });

  it("REQ-SUC-018: anular el envío nuevo contra validarlo tras el rechazo: entra una; anulado sin decidir, queda la otra oportunidad", async () => {
    const { usuario, parte, rechazo, jefe, reenviar } = await rechazadoYAnulado("emp-anu-carrera-nuevo");
    const nombrandolo = { rechazoAnteriorId: rechazo.id };
    const nuevo = await reenviar();
    const [anulacion, validacion] = await enFila(parte, [
      () => anular(usuario, nuevo.id),
      () => validar(jefe, nuevo.id, "aprobada", nombrandolo),
    ]);
    expect([anulacion?.statusCode, validacion?.statusCode]).toEqual([201, 409]);
    expect(validacion?.json().codigo).toBe("envio-anulado");
    // Lo que se gasta es la decisión, no el envío.
    const siguiente = await reenviar();
    const [decidido, tarde] = await enFila(parte, [
      () => validar(jefe, siguiente.id, "aprobada", nombrandolo),
      () => anular(usuario, siguiente.id),
    ]);
    expect([decidido?.statusCode, tarde?.statusCode]).toEqual([201, 409]);
    expect(tarde?.json().codigo).toBe("validacion-distinta");
  });

  it("REQ-SUC-014: dos anulaciones a la vez dejan una, auditada y publicada una vez", async () => {
    const usuario = emisorDe("emp-anu-carrera-doble");
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    const otra: Usuario = { ...usuario, id: "u-otra-persona" };
    const [gana, pierde] = await enFila(parte, [() => anular(usuario, envio.id), () => anular(otra, envio.id)]);
    expect([gana?.statusCode, pierde?.statusCode]).toEqual([201, 409]);
    expect(pierde?.json().codigo).toBe("envio-ya-anulado");
    expect(await anulaciones(envio.id)).toEqual([expect.objectContaining({ anulado_por: `usuario:${usuario.id}` })]);
    expect(await entorno.eventos("sucesos.envio-a-la-cnrt-anulado", "envioId", envio.id)).toHaveLength(1);
  });

  it("REQ-SUC-018: anulación contra el registro de otro envío: cada una ve lo que dejó la otra", async () => {
    for (const primero of ["anular", "registrar"]) {
      const usuario = emisorDe(`emp-anu-carrera-${primero}-otro`);
      const parte = await emitir(usuario);
      const envio = await ok(enviar(usuario, parte), 201);
      const pedidos = [
        () => anular(usuario, envio.id),
        () => enviar(usuario, parte, { destinatario: "mesa@cnrt.example" }),
      ];
      if (primero === "registrar") pedidos.reverse();
      const respuestas = await enFila(parte, pedidos);
      expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
      const [una, dos] = respuestas.map((r) => r.json().remision.estado);
      // Anulado primero, el período pasa por pendiente; registrado primero, nunca deja de estar cumplido.
      expect([una, dos]).toEqual([primero === "anular" ? "pendiente" : "cumplida", "cumplida"]);
      expect((await leer(usuario, parte)).remision.estado).toBe("cumplida");
    }
  });
});

describe("alertas después de anular", () => {
  const correr = async (tarea: typeof crearTareaDePartesSinEnviar, empresa: string, ahora: string) => {
    const concesion = { ...CONCESION, obligadasAlPlan: [{ empresa, linea: "belgrano" }] };
    await tarea({ concesion, reloj: relojFijo(ahora) }).manejar({
      trabajoId: "t",
      db: entorno.base.dbApp as never,
      senal: new AbortController().signal,
    });
  };
  const alertas = async (empresa: string, periodo: string) =>
    (await entorno.eventos("sucesos.alerta-de-remision", "empresaId", empresa))
      .filter((a) => a.periodo === periodo)
      .map((a) => (a.anulacionId ? [a.estado, a.anulacionId] : [a.estado]));

  it("REQ-SUC-018: la alerta del día se enciende de nuevo aunque ya se haya dado antes del envío, una vez por anulación", async () => {
    const empresa = "emp-anu-alerta";
    const usuario = emisorDe(empresa);
    const parte = await emitir(usuario);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-09-11T00:23:00-03:00");
    expect(await alertas(empresa, "2027-09-09")).toEqual([["sin_enviar"]]);

    aLas("2027-09-11T09:00:00-03:00");
    const envio = await ok(enviar(usuario, parte, { enviadoEn: "2027-09-11T09:00:00-03:00" }), 201);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-09-11T12:23:00-03:00");
    expect(await alertas(empresa, "2027-09-09")).toHaveLength(1);

    aLas("2027-09-11T15:00:00-03:00");
    const { anulacion } = await ok(anular(usuario, envio.id), 201);
    for (const hora of ["2027-09-12T00:23:00-03:00", "2027-09-12T12:23:00-03:00"]) {
      await correr(crearTareaDePartesSinEnviar, empresa, hora);
    }
    expect(await alertas(empresa, "2027-09-09")).toEqual([["sin_enviar"], ["sin_enviar", anulacion.id]]);

    // Otro envío que tampoco valía: la segunda anulación la enciende otra vez.
    aLas("2027-09-12T15:00:00-03:00");
    const segundo = await ok(enviar(usuario, parte, { enviadoEn: "2027-09-12T15:00:00-03:00" }), 201);
    aLas("2027-09-12T16:00:00-03:00");
    const otra = await ok(anular(usuario, segundo.id), 201);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-09-13T00:23:00-03:00");
    expect((await alertas(empresa, "2027-09-09")).at(-1)).toEqual(["sin_enviar", otra.anulacion.id]);
  });

  it("REQ-SUC-018: también si se anula mucho después del plazo, fuera de los días que mira la tarea", async () => {
    const empresa = "emp-anu-alerta-vieja";
    const usuario = emisorDe(empresa);
    const parte = await emitir(usuario);
    const envio = await ok(enviar(usuario, parte), 201);
    const conOtro = await emitir(usuario, { periodo: "2027-09-08" });
    const anulado = await ok(enviar(usuario, conOtro), 201);
    await ok(enviar(usuario, conOtro, { destinatario: "mesa@cnrt.example" }), 201);

    aLas("2027-11-20T10:00:00-03:00");
    const { anulacion } = await ok(anular(usuario, envio.id), 201);
    await ok(anular(usuario, anulado.id), 201);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-11-20T12:23:00-03:00");
    expect(await alertas(empresa, "2027-09-09")).toEqual([["sin_enviar", anulacion.id]]);
    // El otro día todavía tiene un envío que vale.
    expect(await alertas(empresa, "2027-09-08")).toEqual([]);
  });

  it("REQ-SUC-018: anulado antes del vencimiento, alerta recién cuando el parte vence", async () => {
    const empresa = "emp-anu-alerta-en-plazo";
    const usuario = emisorDe(empresa);
    const envio = await ok(enviar(usuario, await emitir(usuario)), 201);
    const { anulacion } = await ok(anular(usuario, envio.id), 201);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-09-10T12:23:00-03:00");
    expect(await alertas(empresa, "2027-09-09")).toEqual([]);
    await correr(crearTareaDePartesSinEnviar, empresa, "2027-09-11T00:23:00-03:00");
    expect(await alertas(empresa, "2027-09-09")).toEqual([["sin_enviar", anulacion.id]]);
  });

  it("REQ-SUC-014: la del registro semestral vuelve a avisar por vencer y vencido", async () => {
    const empresa = "emp-anu-alerta-registro";
    const usuario = emisorDe(empresa);
    const registro = await emitir(usuario, { tipo: "registro_semestral", periodo: "1" });
    await correr(crearTareaDeRemisionDelRegistro, empresa, "2027-09-22T06:37:00-03:00");
    aLas("2027-09-23T10:00:00-03:00");
    const envio = await ok(enviar(usuario, registro, { enviadoEn: "2027-09-23T10:00:00-03:00" }), 201);
    await correr(crearTareaDeRemisionDelRegistro, empresa, "2027-09-24T06:37:00-03:00");
    expect(await alertas(empresa, "1")).toEqual([["por_vencer"]]);

    aLas("2027-09-24T10:00:00-03:00");
    const { anulacion, remision } = await ok(anular(usuario, envio.id), 201);
    expect(remision.estado).toBe("pendiente");
    for (const dia of ["2027-09-25", "2027-09-26", "2027-10-01", "2027-10-02"]) {
      await correr(crearTareaDeRemisionDelRegistro, empresa, `${dia}T06:37:00-03:00`);
    }
    expect(await alertas(empresa, "1")).toEqual([
      ["por_vencer"],
      ["por_vencer", anulacion.id],
      ["vencido", anulacion.id],
    ]);
  });
});

describe("quién anula y quién ve la anulación (contrato 7.2.10.2 y 7.6.5.1; Ley 25.326)", () => {
  const empresa = "emp-anu-alcance";
  const usuario = emisorDe(empresa);
  let parte: Documento;
  let envio: { id: string };

  beforeAll(async () => {
    parte = await emitir(usuario);
    envio = await ok(enviar(usuario, parte), 201);
  });

  it("REQ-SUC-014: 404 a quien no ve todas las empresas y la línea entera; 403 a quien lo ve y no es del concesionario", async () => {
    const limitado: Usuario = { ...usuario, alcance: { ...usuario.alcance, empresas: [empresa] } };
    const deUnRamal: Usuario = { ...usuario, alcance: { ...usuario.alcance, ramales: ["c3"] } };
    const deOtraLinea: Usuario = { ...usuario, alcance: { ...usuario.alcance, lineas: ["san-martin"] } };
    for (const ajeno of [
      limitado,
      deUnRamal,
      deOtraLinea,
      concesionarioDe("emp-anu-ajena"),
      subcontratistaDe(empresa, ["c3"]),
      operadorDe("op-anu"),
    ]) {
      await rechaza(anular(ajeno, envio.id), 404);
    }
    await rechaza(anular(usuario, `env_${"0".repeat(36)}`), 404);

    const deLaLinea = { ...usuario.alcance, lineas: ["belgrano"] };
    const sub: Usuario = { ...subcontratistaDe(empresa, []), alcance: deLaLinea };
    // El concesionario de otra empresa ve el documento, pero no es suyo.
    for (const sinPermiso of [sub, CNRT, emisorDe("emp-anu-otra")]) await rechaza(anular(sinPermiso, envio.id), 403);
    expect(await anulaciones(envio.id)).toEqual([]);
  });

  it("REQ-SUC-014: la CNRT ve que se anuló, cuándo y por qué causa, sin el motivo ni quién; la exportación lleva el envío y su anulación", async () => {
    // La anula otra persona del concesionario, sin ningún cargo.
    const { anulacion } = await ok(anular({ ...usuario, id: "u-otra-del-concesionario" }, envio.id), 201);
    expect((await leer(CNRT, parte)).envios).toEqual([
      expect.objectContaining({
        id: envio.id,
        anulacion: { id: anulacion.id, anuladoEn: iso(HOY), causa: "rebotado", anuladoPor: null, motivo: null },
      }),
    ]);

    const exportar = async (quien: Usuario) => {
      const r = await pedir(quien, "GET", "/sucesos/exportacion?formato=json");
      expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
      const { archivos } = r.json() as { archivos: { archivo: string; contenido: string }[] };
      const filas = (tabla: string): Record<string, unknown>[] =>
        JSON.parse(archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null");
      return { cuerpo: r.body, filas };
    };
    const { cuerpo, filas } = await exportar(usuario);
    expect(filas("envios_a_la_cnrt").filter((f) => f.empresa_id === empresa)).toEqual([
      expect.objectContaining({ id: envio.id }),
    ]);
    const [fila, ...otras] = filas("anulaciones_de_envio_a_la_cnrt").filter((f) => f.empresa_id === empresa);
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({ id: anulacion.id, envio_id: envio.id, linea: "belgrano", causa: "rebotado" });
    // El motivo y quién son reservados: ni la columna sale.
    expect(Object.keys(fila ?? {})).not.toEqual(expect.arrayContaining(["motivo"]));
    expect(Object.keys(fila ?? {})).not.toEqual(expect.arrayContaining(["anulado_por"]));
    expect(cuerpo).not.toMatch(/Ana Gómez|rebotó/);

    const limitado: Usuario = { ...usuario, alcance: { ...usuario.alcance, empresas: [empresa] } };
    expect((await exportar(limitado)).filas("anulaciones_de_envio_a_la_cnrt")).toEqual([]);
  });

  it("REQ-SUC-014: el OpenAPI publica la ruta con la causa, el motivo y sus errores", () => {
    const { paths } = entorno.app.swagger() as {
      paths: Record<string, { post?: { responses: object; requestBody: unknown } }>;
    };
    const ruta = paths["/sucesos/envios-a-la-cnrt/{id}/anulacion"]?.post;
    expect(Object.keys(ruta?.responses ?? {})).toEqual(expect.arrayContaining(["201", "403", "404", "409", "422"]));
    expect(ruta?.requestBody).toMatchObject({
      content: {
        "application/json": {
          schema: {
            properties: { causa: { enum: ["rebotado", "cargado_por_error", "documento_equivocado", "otra"] } },
          },
        },
      },
    });
  });

  it("REQ-SUC-014: el OpenAPI dice que tampoco decide quien registró el envío rechazado (contrato 24)", () => {
    const { paths } = entorno.app.swagger() as {
      paths: Record<string, { post?: { responses: Record<string, { description: string }> } }>;
    };
    const prohibido = paths["/sucesos/envios-a-la-cnrt/{id}/validacion"]?.post?.responses["403"]?.description;
    expect(prohibido).toContain("quien registró el envío");
    expect(prohibido).toContain("tras un rechazo, quien registró el rechazado");
  });
});
