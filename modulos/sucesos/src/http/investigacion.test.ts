// Informe de investigación, medidas correctivas con evidencia de eficacia y cierre del suceso (T1-30; REQ-SUC-009 y
// REQ-SUC-013) contra PostgreSQL real (ADR 0006) y el almacén de evidencias real (MinIO), con `fastify.inject`. Cada
// escenario usa su propia empresa.
import { randomBytes } from "node:crypto";
import { type Kysely, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  CONCESION,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearTareaDeMedidasVencidas, MEDIDAS_VENCIDAS } from "../worker.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const camposDe = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

/** Un incidente en Belgrano C3 que no interrumpe, con los once datos del aviso completos. */
const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Señal transpuesta" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Alta e informe del suceso (sin normalizar): devuelve el id y la versión. */
async function sucesoInformado(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const alta = await ok(pedir(usuario, "POST", "/sucesos", incidente(cambios)), 201);
  const informado = await ok(pedir(usuario, "POST", `/sucesos/${alta.id}/informar`, { version: 1 }));
  return { id: alta.id as string, version: informado.version as number };
}

/** Un suceso normalizado con su expediente (informe /05 firmado) presentado: le falta solo la investigación. */
async function sucesoParaCerrar(usuario: Usuario, opciones: { presentar?: boolean } = {}) {
  const { id, version } = await sucesoInformado(usuario);
  const normalizado = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, { normalizadoEn: "2027-07-06T11:00:00-03:00", version }),
    201,
  );
  const expediente = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null }),
    201,
  );
  const informe = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, { tipo: "informe_incidente", contenido: {} }),
    201,
  );
  // El informe /05 lo firma quien ocupa el cargo de Referente de SO (ADR 0013, T1-91).
  const referente = conCargos(usuario, { cargo: "referente_so" });
  await ok(
    pedir(referente, "POST", `/sucesos/documentos/${informe.id}/firmas`, { firmante: "referente_so", version: 1 }),
    201,
  );
  if (opciones.presentar !== false) {
    await ok(pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version: expediente.version }));
  }
  return { id, version: normalizado.version as number };
}

const nuevaMedida = (cambios: Record<string, unknown> = {}) => ({
  origen: "investigacion",
  descripcion: "Reemplazar la lámpara de la señal 14",
  responsable: "Jefe de Vía y Obras",
  vence: "2027-08-31",
  ...cambios,
});

const FIRMA_PDF = new TextEncoder().encode("%PDF-1.7\n");
const evidencia = () => ({
  archivo: {
    tipo: "application/pdf",
    contenido: Buffer.concat([FIRMA_PDF, randomBytes(64)]).toString("base64"),
  },
  capturadaEn: "2027-07-07T09:00:00-03:00",
  descripcion: "Acta de recambio de la lámpara",
});

describe("informe de investigación y cierre del suceso", () => {
  it("REQ-SUC-009: el suceso no se cierra sin un informe de investigación firmado con una causa y una medida con responsable y fecha", async () => {
    const usuario = concesionarioDe("emp-inv-cierre");
    const { id, version } = await sucesoParaCerrar(usuario);

    const sinInforme = await pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version });
    expect(sinInforme.statusCode, sinInforme.body).toBe(422);
    expect(sinInforme.json().codigo).toBe("suceso-no-se-cierra");
    expect(camposDe(sinInforme)).toEqual(["investigacion"]);

    const informe = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/investigacion`, {
        causas: ["Lámpara de la señal 14 quemada"],
        conclusiones: "La señal quedó apagada y el conductor detuvo el tren",
      }),
      201,
    );
    expect(informe).toMatchObject({
      sucesoId: id,
      causas: ["Lámpara de la señal 14 quemada"],
      cronograma: [],
      firmado: false,
      huella: null,
      version: 1,
    });
    const medida = await ok(pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida()), 201);
    expect(medida).toMatchObject({
      origen: "investigacion",
      informeId: informe.id,
      responsable: "Jefe de Vía y Obras",
      vence: "2027-08-31",
      estado: "pendiente",
      vencida: false,
      evidencias: [],
    });

    // Con el informe sin firmar, tampoco.
    const sinFirmar = await pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version });
    expect(camposDe(sinFirmar)).toEqual(["investigacion"]);

    const firmado = await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
    expect(firmado).toMatchObject({
      firmado: true,
      firmadoPor: `usuario:${usuario.id}`,
      firmadoEn: iso(HOY),
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      cronograma: [
        { id: medida.id, descripcion: medida.descripcion, responsable: "Jefe de Vía y Obras", vence: "2027-08-31" },
      ],
      version: 2,
    });
    const firmas = await entorno.eventos("sucesos.informe-de-investigacion-firmado", "sucesoId", id);
    expect(firmas).toEqual([expect.objectContaining({ informeId: informe.id, causas: 1, medidas: [medida.id] })]);
    // La huella está en el informe (arriba), no en el evento (T1-471).
    expect(JSON.stringify(firmas)).not.toContain(firmado.huella);

    const cerrado = await ok(pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version }));
    expect(cerrado).toEqual({
      sucesoId: id,
      numero: expect.stringMatching(/^BEL-2027-/),
      estado: "cerrado",
      cerradoEn: iso(HOY),
      cerradoPor: `usuario:${usuario.id}`,
      informeId: informe.id,
      version: version + 1,
    });
    expect((await ok(pedir(usuario, "GET", `/sucesos/${id}`))).estado).toBe("cerrado");
    expect(await entorno.eventos("sucesos.suceso-cerrado", "sucesoId", id)).toEqual([
      expect.objectContaining({ empresaId: "emp-inv-cierre", cerradoEn: iso(HOY), informeId: informe.id }),
    ]);
    expect((await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id)).at(-1)).toMatchObject({
      estado: "cerrado",
      cambios: ["estado"],
    });
    expect((await entorno.auditados(`sucesos.suceso/${id}`)).map((a) => a.accion).at(-1)).toBe("cerrar");
    expect((await entorno.auditados(`sucesos.informe-de-investigacion/${informe.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "firmar",
    ]);

    // Se cierra una sola vez, y cerrado no se edita.
    expect((await pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version: version + 1 })).statusCode).toBe(409);
    const edicion = await pedir(usuario, "PATCH", `/sucesos/${id}`, { otrosDatos: "Otro", version: version + 1 });
    expect(edicion.statusCode, edicion.body).toBe(409);
    await expect(
      sql`update sucesos.sucesos set otros_datos = 'Otro' where id = ${id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-009: el informe sin medidas se firma solo con el fundamento de por qué no hacen falta, y siempre con una causa", async () => {
    const usuario = concesionarioDe("emp-inv-fundamento");
    const { id, version } = await sucesoParaCerrar(usuario);
    const informe = await ok(pedir(usuario, "POST", `/sucesos/${id}/investigacion`, {}), 201);

    const vacio = await pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 });
    expect(vacio.statusCode, vacio.body).toBe(422);
    expect(vacio.json().codigo).toBe("informe-incompleto");
    expect(camposDe(vacio)).toEqual(["causas", "medidas"]);

    const enBlanco = await pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, {
      causas: ["  "],
      version: 1,
    });
    expect(enBlanco.statusCode, enBlanco.body).toBe(422);

    const completado = await ok(
      pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, {
        causas: ["Acto de vandalismo sobre la señal"],
        fundamentoSinMedidas: "Hecho de un tercero ajeno a la operación: no hay medida propia que lo evite",
        version: 1,
      }),
    );
    expect(completado.version).toBe(2);
    expect(
      (await pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 })).statusCode,
    ).toBe(409);
    const firmado = await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 2 }));
    expect(firmado).toMatchObject({ firmado: true, cronograma: [] });

    // Firmado no cambia ni suma medidas de la investigación; las de una autoridad, sí.
    const edicion = await pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, {
      conclusiones: "Otra",
      version: 3,
    });
    expect(edicion.statusCode, edicion.body).toBe(409);
    expect((await pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida())).statusCode).toBe(409);
    await ok(pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "cnrt" })), 201);
    await expect(
      sql`update sucesos.informes_de_investigacion set conclusiones = 'x' where id = ${informe.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });

    // Un segundo informe del mismo suceso no: se completa el que hay.
    expect((await pedir(usuario, "POST", `/sucesos/${id}/investigacion`, {})).statusCode).toBe(409);
    await ok(pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version }));
  });

  it("REQ-SUC-009: el informe lo firma el concesionario dueño del suceso, no un subcontratista", async () => {
    const usuario = concesionarioDe("emp-inv-firmante");
    const { id } = await sucesoInformado(usuario);
    const informe = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/investigacion`, { causas: ["Falla de señal"] }),
      201,
    );
    await ok(pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida()), 201);
    const sub = subcontratistaDe("emp-inv-firmante", ["c3"]);
    const r = await pedir(sub, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 });
    expect(r.statusCode, r.body).toBe(403);
  });

  it("REQ-SUC-009: solo se cierra un suceso normalizado, con el expediente presentado y completo", async () => {
    const usuario = concesionarioDe("emp-inv-estado");
    const informado = await sucesoInformado(usuario);
    const r = await pedir(usuario, "POST", `/sucesos/${informado.id}/cierre`, { version: informado.version });
    expect(r.statusCode, r.body).toBe(409);

    const sinPresentar = await sucesoParaCerrar(usuario, { presentar: false });
    const informe = await ok(
      pedir(usuario, "POST", `/sucesos/${sinPresentar.id}/investigacion`, {
        causas: ["Falla de señal"],
        fundamentoSinMedidas: "La señal se reemplazó en la normalización",
      }),
      201,
    );
    await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
    const cierre = await pedir(usuario, "POST", `/sucesos/${sinPresentar.id}/cierre`, {
      version: sinPresentar.version,
    });
    expect(cierre.statusCode, cierre.body).toBe(422);
    expect(camposDe(cierre)).toEqual(["expediente"]);
    const vieja = await pedir(usuario, "POST", `/sucesos/${sinPresentar.id}/cierre`, { version: 1 });
    expect(vieja.statusCode).toBe(409);
  });
});

describe("medidas correctivas", () => {
  it("REQ-SUC-013: cada medida tiene origen, responsable y vencimiento; la de otra autoridad la nombra", async () => {
    const usuario = concesionarioDe("emp-med-alta");
    const { id } = await sucesoInformado(usuario);

    const jst = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "jst", autoridad: "JST" })),
      201,
    );
    expect(jst).toMatchObject({ origen: "jst", autoridad: null, informeId: null, estado: "pendiente" });
    const otra = await ok(
      pedir(
        usuario,
        "POST",
        `/sucesos/${id}/medidas`,
        nuevaMedida({ origen: "otra_autoridad", autoridad: "Vialidad" }),
      ),
      201,
    );
    expect(otra.autoridad).toBe("Vialidad");
    const eventos = await entorno.eventos("sucesos.medida-registrada", "medidaId", otra.id);
    expect(eventos).toEqual([expect.objectContaining({ sucesoId: id, origen: "otra_autoridad", vence: "2027-08-31" })]);
    // La autoridad se escribe a mano y puede nombrar a un juez: queda en la medida, no en el evento (T1-456).
    expect(eventos[0]).not.toHaveProperty("autoridad");

    const sinAutoridad = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/medidas`,
      nuevaMedida({ origen: "otra_autoridad" }),
    );
    expect(camposDe(sinAutoridad)).toEqual(["autoridad"]);
    const antes = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/medidas`,
      nuevaMedida({ origen: "cnrt", vence: "2027-07-01" }),
    );
    expect(antes.statusCode).toBe(422);
    expect(camposDe(antes)).toEqual(["vence"]);
    const sinResponsable = await pedir(usuario, "POST", `/sucesos/${id}/medidas`, {
      origen: "cnrt",
      descripcion: "x",
      vence: "2027-08-01",
    });
    expect(sinResponsable.statusCode).toBe(400);
    // La de la investigación propia necesita el informe del que sale.
    const sinInforme = await pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida());
    expect(sinInforme.statusCode, sinInforme.body).toBe(409);

    const delSuceso = await ok(pedir(usuario, "GET", `/sucesos/${id}/medidas`));
    expect(delSuceso.medidas.map((m: { id: string }) => m.id).sort()).toEqual([jst.id, otra.id].sort());
  });

  it("REQ-SUC-013: no pasa a «cumplida» sin evidencia adjunta ni a «verificada» sin la evaluación de eficacia", async () => {
    const usuario = concesionarioDe("emp-med-ciclo");
    const { id } = await sucesoInformado(usuario);
    const medida = await ok(pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "cnrt" })), 201);
    const ruta = `/sucesos/medidas/${medida.id}`;

    const sinEvidencia = await pedir(usuario, "POST", `${ruta}/cumplimiento`, {
      cumplidaEn: "2027-07-07T10:00:00-03:00",
      version: 1,
    });
    expect(sinEvidencia.statusCode, sinEvidencia.body).toBe(422);
    expect(sinEvidencia.json().codigo).toBe("medida-sin-evidencia");
    const antesDeCumplir = await pedir(usuario, "POST", `${ruta}/verificacion`, {
      verificadaEn: "2027-07-08T10:00:00-03:00",
      evaluacionDeEficacia: "Eficaz",
      version: 1,
    });
    expect(antesDeCumplir.statusCode, antesDeCumplir.body).toBe(409);
    await expect(
      sql`update sucesos.medidas_del_suceso set estado = 'cumplida', cumplida_en = now() where id = ${medida.id}`.execute(
        entorno.db,
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const adjunta = await ok(pedir(usuario, "POST", `${ruta}/evidencias`, evidencia()), 201);
    expect(adjunta).toMatchObject({ sucesoId: id, huella: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect((await ok(pedir(usuario, "GET", ruta))).evidencias).toEqual([adjunta.id]);

    const cumplida = await ok(
      pedir(usuario, "POST", `${ruta}/cumplimiento`, { cumplidaEn: "2027-07-07T10:00:00-03:00", version: 1 }),
    );
    expect(cumplida).toMatchObject({ estado: "cumplida", cumplidaEn: iso("2027-07-07T10:00:00-03:00"), version: 2 });
    const otraVez = await pedir(usuario, "POST", `${ruta}/cumplimiento`, {
      cumplidaEn: "2027-07-07T10:00:00-03:00",
      version: 2,
    });
    expect(otraVez.statusCode).toBe(409);

    const sinEvaluacion = await pedir(usuario, "POST", `${ruta}/verificacion`, {
      verificadaEn: "2027-07-08T10:00:00-03:00",
      evaluacionDeEficacia: "   ",
      version: 2,
    });
    expect(sinEvaluacion.statusCode, sinEvaluacion.body).toBe(422);
    expect(camposDe(sinEvaluacion)).toEqual(["evaluacionDeEficacia"]);
    await expect(
      sql`update sucesos.medidas_del_suceso set estado = 'verificada', verificada_en = now() where id = ${medida.id}`.execute(
        entorno.db,
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const verificada = await ok(
      pedir(usuario, "POST", `${ruta}/verificacion`, {
        verificadaEn: "2027-07-08T10:00:00-03:00",
        evaluacionDeEficacia: "La señal no volvió a fallar en las inspecciones posteriores",
        version: 2,
      }),
    );
    expect(verificada).toMatchObject({
      estado: "verificada",
      verificadaEn: iso("2027-07-08T10:00:00-03:00"),
      evaluacionDeEficacia: "La señal no volvió a fallar en las inspecciones posteriores",
      version: 3,
    });
    expect((await entorno.eventos("sucesos.medida-actualizada", "medidaId", medida.id)).map((e) => e.estado)).toEqual([
      "cumplida",
      "verificada",
    ]);
    expect((await entorno.auditados(`sucesos.medida/${medida.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "cumplir",
      "verificar",
    ]);
    // Lo pedido y lo verificado no se reescriben.
    await expect(
      sql`update sucesos.medidas_del_suceso set responsable = 'Otro' where id = ${medida.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql`update sucesos.medidas_del_suceso set estado = 'pendiente' where id = ${medida.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-013: una medida vencida sin cumplir genera una alerta, una sola vez, con la tarea programada del worker", async () => {
    const usuario = concesionarioDe("emp-med-alerta");
    const { id } = await sucesoInformado(usuario);
    const vencida = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "jst", vence: "2027-07-07" })),
      201,
    );
    const hoy = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "jst", vence: "2027-07-08" })),
      201,
    );
    expect(vencida.vencida).toBe(true);
    expect(hoy.vencida).toBe(false);

    const tarea = crearTareaDeMedidasVencidas({ concesion: CONCESION, reloj: relojFijo(HOY) });
    expect(tarea).toMatchObject({ nombre: MEDIDAS_VENCIDAS, zonaHoraria: "America/Argentina/Buenos_Aires" });
    const contexto = { trabajoId: "t-1", db: entorno.db as Kysely<object>, senal: new AbortController().signal };
    await tarea.manejar(contexto);
    await tarea.manejar(contexto);

    const alertas = await entorno.eventos("sucesos.alerta-de-medida", "sucesoId", id);
    expect(alertas).toEqual([
      {
        sucesoId: id,
        numero: expect.any(String),
        empresaId: "emp-med-alerta",
        linea: "belgrano",
        ramal: "c3",
        km: 210.5,
        medidaId: vencida.id,
        origen: "jst",
        responsable: "Jefe de Vía y Obras",
        vence: "2027-07-07",
        avisadaEn: iso(HOY),
      },
    ]);
    expect((await ok(pedir(usuario, "GET", `/sucesos/medidas/${vencida.id}`))).alertadaEn).toBe(iso(HOY));
    const listado = await ok(pedir(usuario, "GET", "/sucesos/medidas?vencidas=true"));
    expect(listado.medidas.map((m: { id: string }) => m.id)).toContain(vencida.id);
    expect(listado.medidas.map((m: { id: string }) => m.id)).not.toContain(hoy.id);
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-009: otra empresa y otro ramal reciben 404 en el informe de investigación, las medidas y el cierre del suceso, y no los ven en los listados", async () => {
    const duenio = concesionarioDe("emp-inv-alcance");
    const { id, version } = await sucesoParaCerrar(duenio);
    const informe = await ok(
      pedir(duenio, "POST", `/sucesos/${id}/investigacion`, { causas: ["Falla de señal"] }),
      201,
    );
    const medida = await ok(pedir(duenio, "POST", `/sucesos/${id}/medidas`, nuevaMedida()), 201);

    const ajenos = [concesionarioDe("emp-inv-ajena"), subcontratistaDe("emp-inv-alcance", ["c14"])];
    for (const ajeno of ajenos) {
      const pedidos: [Parameters<Entorno["pedir"]>[1], string, unknown?][] = [
        ["GET", `/sucesos/${id}/investigacion`],
        ["POST", `/sucesos/${id}/investigacion`, { causas: ["x"] }],
        ["GET", `/sucesos/investigaciones/${informe.id}`],
        ["PATCH", `/sucesos/investigaciones/${informe.id}`, { causas: ["x"], version: 1 }],
        ["POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }],
        ["GET", `/sucesos/${id}/medidas`],
        ["POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "cnrt" })],
        ["GET", `/sucesos/medidas/${medida.id}`],
        ["POST", `/sucesos/medidas/${medida.id}/evidencias`, evidencia()],
        ["POST", `/sucesos/medidas/${medida.id}/cumplimiento`, { cumplidaEn: HOY, version: 1 }],
        [
          "POST",
          `/sucesos/medidas/${medida.id}/verificacion`,
          { verificadaEn: HOY, evaluacionDeEficacia: "Eficaz", version: 1 },
        ],
        ["POST", `/sucesos/${id}/cierre`, { version }],
      ];
      for (const [metodo, url, cuerpo] of pedidos) {
        const r = await pedir(ajeno, metodo, url, cuerpo);
        expect(r.statusCode, `${ajeno.id} ${metodo} ${url}: ${r.body}`).toBe(404);
        expect(r.body).not.toContain("Falla de señal");
      }
      // Un 404 de la medida o el informe no nombra el suceso.
      expect((await pedir(ajeno, "GET", `/sucesos/medidas/${medida.id}`)).body).not.toContain(id);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/investigaciones"))).informes).toEqual([]);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/medidas"))).medidas).toEqual([]);
    }

    // Nada cambió: el informe sigue sin firmar y la medida pendiente sin evidencias.
    expect(await ok(pedir(duenio, "GET", `/sucesos/investigaciones/${informe.id}`))).toMatchObject({
      causas: ["Falla de señal"],
      firmado: false,
      version: 1,
    });
    expect(await ok(pedir(duenio, "GET", `/sucesos/medidas/${medida.id}`))).toMatchObject({
      estado: "pendiente",
      evidencias: [],
    });
    expect(
      (await ok(pedir(duenio, "GET", "/sucesos/investigaciones"))).informes.map((i: { id: string }) => i.id),
    ).toEqual([informe.id]);
    // La CNRT lee todo.
    await ok(pedir(CNRT, "GET", `/sucesos/investigaciones/${informe.id}`));
    expect(
      (await ok(pedir(CNRT, "GET", "/sucesos/medidas?ramal=c3"))).medidas.map((m: { id: string }) => m.id),
    ).toContain(medida.id);
  });

  it("REQ-SUC-013: otra empresa y otro ramal no ven las medidas en el listado ni en el del suceso", async () => {
    const duenio = concesionarioDe("emp-med-alcance");
    const { id } = await sucesoInformado(duenio);
    const medida = await ok(pedir(duenio, "POST", `/sucesos/${id}/medidas`, nuevaMedida({ origen: "cnrt" })), 201);
    expect((await ok(pedir(duenio, "GET", "/sucesos/medidas"))).medidas.map((m: { id: string }) => m.id)).toEqual([
      medida.id,
    ]);
    for (const ajeno of [concesionarioDe("emp-med-ajena"), subcontratistaDe("emp-med-alcance", ["c14"])]) {
      expect((await ok(pedir(ajeno, "GET", "/sucesos/medidas"))).medidas).toEqual([]);
      expect((await pedir(ajeno, "GET", `/sucesos/${id}/medidas`)).statusCode).toBe(404);
    }
  });
});
