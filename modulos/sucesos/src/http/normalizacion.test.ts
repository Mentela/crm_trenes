// Inicio de los trabajos de restitución y normalización del tramo (T1-28; REQ-SUC-004, REQ-SUC-005 y REQ-SUC-033)
// contra PostgreSQL real (ADR 0006) con `fastify.inject`. Cada escenario usa su propia empresa.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";
const CONOCIDO = "2027-07-06T10:10:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

/** Un descarrilamiento en Belgrano C3 que interrumpe la circulación, con los once datos del aviso completos. */
const descarrilamiento = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: CONOCIDO,
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: true,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [{ numero: "V-1", posicion: 3, estado: "descarrilado" }], detalle: "" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Alta e informe del suceso: devuelve el id y la versión ya informada. */
async function sucesoInformado(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const alta = await pedir(usuario, "POST", "/sucesos", descarrilamiento(cambios));
  expect(alta.statusCode, alta.body).toBe(201);
  const id = alta.json().id as string;
  const informado = await pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: 1 });
  expect(informado.statusCode, informado.body).toBe(200);
  return { id, version: informado.json().version as number };
}

async function iniciarTrabajos(usuario: Usuario, id: string, version: number, inicioTrabajos: string) {
  const r = await pedir(usuario, "POST", `/sucesos/${id}/inicio-de-trabajos`, { inicioTrabajos, version });
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

async function normalizar(usuario: Usuario, id: string, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

type Reloj = { clave: string; vence: string; cumplidoEn: string | null; descartadoEn: string | null };
const relojDe = async (usuario: Usuario, id: string, clave: string) =>
  ((await pedir(usuario, "GET", `/sucesos/${id}`)).json().relojes as Reloj[]).find((r) => r.clave === clave);

describe("inicio de los trabajos de restitución", () => {
  it("REQ-SUC-004: registrar la hora de inicio de los trabajos cumple el reloj de restitución, audita y publica el cambio", async () => {
    const usuario = concesionarioDe("emp-nor-inicio");
    const { id, version } = await sucesoInformado(usuario);

    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T13:00:00-03:00");
    expect(inicio).toEqual({
      sucesoId: id,
      inicioTrabajos: iso("2027-07-06T13:00:00-03:00"),
      version: version + 1,
      restitucion: {
        vence: iso("2027-07-07T10:10:00-03:00"),
        cumplidoEn: iso("2027-07-06T13:00:00-03:00"),
        estado: "cumplido",
      },
    });
    expect(await relojDe(usuario, id, "restitucion")).toMatchObject({
      vence: iso("2027-07-07T10:10:00-03:00"),
      cumplidoEn: iso("2027-07-06T13:00:00-03:00"),
      descartadoEn: null,
    });
    const leido = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    expect(leido).toMatchObject({ inicioTrabajos: inicio.inicioTrabajos, normalizadoEn: null, version: version + 1 });

    const eventos = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id);
    expect(eventos.at(-1)).toMatchObject({ estado: "informado", cambios: ["inicioTrabajos"] });
    expect((await entorno.auditados(`sucesos.suceso/${id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "modificar",
      "registrar-inicio-de-trabajos",
    ]);

    // Una sola vez: corregirlo no es registrar otro inicio.
    const otra = await pedir(usuario, "POST", `/sucesos/${id}/inicio-de-trabajos`, {
      inicioTrabajos: "2027-07-06T12:00:00-03:00",
      version: version + 1,
    });
    expect(otra.statusCode, otra.body).toBe(409);
  });

  it("REQ-SUC-004: un inicio registrado después del vencimiento deja el reloj «cumplido tarde»", async () => {
    const usuario = concesionarioDe("emp-nor-tarde");
    const { id, version } = await sucesoInformado(usuario);
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-07T11:00:00-03:00");
    expect(inicio.restitucion).toEqual({
      vence: iso("2027-07-07T10:10:00-03:00"),
      cumplidoEn: iso("2027-07-07T11:00:00-03:00"),
      estado: "cumplido_tarde",
    });
  });

  it("REQ-SUC-004: rechaza un inicio anterior al conocimiento, a futuro, con versión vieja o en un suceso que no interrumpe", async () => {
    const usuario = concesionarioDe("emp-nor-inicio-422");
    const { id, version } = await sucesoInformado(usuario);
    const ruta = `/sucesos/${id}/inicio-de-trabajos`;

    const antes = await pedir(usuario, "POST", ruta, { inicioTrabajos: "2027-07-06T10:05:00-03:00", version });
    expect(antes.statusCode).toBe(422);
    expect(antes.json().errores).toEqual([
      { campo: "inicioTrabajos", mensaje: expect.stringContaining("conocimiento") },
    ]);
    const futuro = await pedir(usuario, "POST", ruta, { inicioTrabajos: "2027-07-08T12:30:00-03:00", version });
    expect(futuro.statusCode).toBe(422);
    const vieja = await pedir(usuario, "POST", ruta, { inicioTrabajos: "2027-07-06T13:00:00-03:00", version: 1 });
    expect(vieja.statusCode).toBe(409);
    const sinCuerpo = await pedir(usuario, "POST", ruta, { version });
    expect(sinCuerpo.statusCode).toBe(400);

    const noInterrumpe = await sucesoInformado(usuario, { interrumpe: false });
    const r = await pedir(usuario, "POST", `/sucesos/${noInterrumpe.id}/inicio-de-trabajos`, {
      inicioTrabajos: "2027-07-06T13:00:00-03:00",
      version: noInterrumpe.version,
    });
    expect(r.statusCode, r.body).toBe(409);
    expect((await relojDe(usuario, id, "restitucion"))?.cumplidoEn).toBeNull();
  });
});

describe("normalización", () => {
  it("REQ-SUC-005: normalizar cumple el reloj objetivo de restablecimiento y guarda la hora real y la duración de la interrupción", async () => {
    const usuario = concesionarioDe("emp-nor-normaliza");
    const { id, version } = await sucesoInformado(usuario);
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");

    const normalizacion = await normalizar(usuario, id, {
      normalizadoEn: "2027-07-06T20:40:00-03:00",
      version: inicio.version,
    });
    expect(normalizacion).toEqual({
      id: expect.stringMatching(/^nor_/),
      sucesoId: id,
      numero: expect.stringMatching(/^BEL-2027-/),
      linea: "belgrano",
      ramal: "c3",
      normalizadoEn: iso("2027-07-06T20:40:00-03:00"),
      interrupcion: { desde: iso(HORA_DEL_SUCESO), hasta: iso("2027-07-06T20:40:00-03:00"), minutos: 640 },
      danosEnLaVia: false,
      boletinDePrecaucion: null,
      fundamentoSinPrecaucion: null,
      restablecimiento: {
        vence: iso("2027-07-07T10:10:00-03:00"),
        cumplidoEn: iso("2027-07-06T20:40:00-03:00"),
        estado: "cumplido",
      },
      version: inicio.version + 1,
      registradoPor: `usuario:${usuario.id}`,
      registradoEn: expect.any(String),
    });

    const suceso = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    expect(suceso).toMatchObject({
      estado: "normalizado",
      normalizadoEn: normalizacion.normalizadoEn,
      version: inicio.version + 1,
    });
    expect(suceso.relojes.find((r: Reloj) => r.clave === "restablecimiento")).toMatchObject({
      cumplidoEn: normalizacion.normalizadoEn,
    });

    expect((await pedir(usuario, "GET", `/sucesos/${id}/normalizacion`)).json()).toEqual(normalizacion);
    const porId = await pedir(usuario, "GET", `/sucesos/normalizaciones/${normalizacion.id}`);
    expect(porId.statusCode, porId.body).toBe(200);
    expect(porId.json()).toEqual(normalizacion);

    const [evento] = await entorno.eventos("sucesos.suceso-normalizado", "sucesoId", id);
    expect(evento).toEqual({
      sucesoId: id,
      numero: normalizacion.numero,
      empresaId: "emp-nor-normaliza",
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      normalizadoEn: normalizacion.normalizadoEn,
      interrupcion: { inicio: iso(HORA_DEL_SUCESO), fin: normalizacion.normalizadoEn },
      boletinDePrecaucion: null,
    });
    expect((await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id)).at(-1)).toMatchObject({
      estado: "normalizado",
      cambios: ["estado", "normalizadoEn"],
    });
    expect(await entorno.auditados(`sucesos.normalizacion/${normalizacion.id}`)).toEqual([
      { accion: "crear", actor: `usuario:${usuario.id}` },
    ]);

    // Una sola normalización por suceso.
    const otra = await pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-06T21:00:00-03:00",
      version: inicio.version + 1,
    });
    expect(otra.statusCode, otra.body).toBe(409);
  });

  it("REQ-SUC-005: normalizar después de las 24 h deja el restablecimiento «cumplido tarde», y un suceso sin interrupción no tiene duración", async () => {
    const usuario = concesionarioDe("emp-nor-objetivo");
    const { id, version } = await sucesoInformado(usuario);
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");
    const tarde = await normalizar(usuario, id, {
      normalizadoEn: "2027-07-07T12:10:00-03:00",
      version: inicio.version,
    });
    expect(tarde.restablecimiento.estado).toBe("cumplido_tarde");
    expect(tarde.interrupcion.minutos).toBe(26 * 60 + 10);

    const incidente = await sucesoInformado(usuario, {
      clase: "incidente",
      categoria: null,
      subtipo: null,
      gravedad: "incidente",
      interrumpe: false,
    });
    const sinInterrupcion = await normalizar(usuario, incidente.id, {
      normalizadoEn: "2027-07-06T12:00:00-03:00",
      version: incidente.version,
    });
    expect(sinInterrupcion).toMatchObject({ interrupcion: null, restablecimiento: null });
    const [evento] = await entorno.eventos("sucesos.suceso-normalizado", "sucesoId", incidente.id);
    expect(evento?.interrupcion).toBeNull();
  });

  it("REQ-SUC-005: suma la duración de las interrupciones por ramal, dentro del alcance del usuario", async () => {
    const usuario = concesionarioDe("emp-nor-ramal");
    const normalizado = async (ramal: string, fin: string) => {
      const { id, version } = await sucesoInformado(usuario, { ramal });
      const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");
      return normalizar(usuario, id, { normalizadoEn: fin, version: inicio.version });
    };
    const a = await normalizado("c3", "2027-07-06T12:00:00-03:00");
    const b = await normalizado("c3", "2027-07-06T13:30:00-03:00");
    const c = await normalizado("c14", "2027-07-06T11:45:00-03:00");

    const porRamal = await pedir(usuario, "GET", "/sucesos/interrupciones-por-ramal");
    expect(porRamal.statusCode, porRamal.body).toBe(200);
    expect(porRamal.json()).toEqual({
      ramales: [
        { linea: "belgrano", ramal: "c14", interrupciones: 1, minutos: 105 },
        { linea: "belgrano", ramal: "c3", interrupciones: 2, minutos: 120 + 210 },
      ],
    });
    const soloC3 = (await pedir(usuario, "GET", "/sucesos/interrupciones-por-ramal?ramal=c3")).json();
    expect(soloC3.ramales).toEqual([{ linea: "belgrano", ramal: "c3", interrupciones: 2, minutos: 330 }]);
    const fuera = await pedir(usuario, "GET", "/sucesos/interrupciones-por-ramal?desde=2027-07-07T00:00:00-03:00");
    expect(fuera.json().ramales).toEqual([]);

    const listado = (await pedir(usuario, "GET", "/sucesos/normalizaciones?ramal=c3")).json();
    expect(listado.normalizaciones.map((n: { id: string }) => n.id).sort()).toEqual([a.id, b.id].sort());
    const primera = (await pedir(usuario, "GET", "/sucesos/normalizaciones?limite=2")).json();
    expect(primera.normalizaciones).toHaveLength(2);
    const segunda = (
      await pedir(usuario, "GET", `/sucesos/normalizaciones?limite=2&despuesDe=${primera.siguiente}`)
    ).json();
    expect([...primera.normalizaciones, ...segunda.normalizaciones].map((n: { id: string }) => n.id).sort()).toEqual(
      [a.id, b.id, c.id].sort(),
    );

    // El subcontratista de C14 solo ve su ramal.
    const sub = subcontratistaDe("emp-nor-ramal", ["c14"]);
    expect((await pedir(sub, "GET", "/sucesos/interrupciones-por-ramal")).json().ramales).toEqual([
      { linea: "belgrano", ramal: "c14", interrupciones: 1, minutos: 105 },
    ]);
  });

  it("REQ-SUC-004: un accidente que interrumpe no se normaliza sin el inicio de los trabajos", async () => {
    const usuario = concesionarioDe("emp-nor-sin-inicio");
    const { id, version } = await sucesoInformado(usuario);
    const r = await pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-06T20:40:00-03:00",
      version,
    });
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("inicio-de-trabajos-pendiente");
    expect((await relojDe(usuario, id, "restablecimiento"))?.cumplidoEn).toBeNull();
  });

  it("REQ-SUC-005: no normaliza un suceso sin informar, antes del inicio de los trabajos ni con una versión vieja", async () => {
    const usuario = concesionarioDe("emp-nor-409");
    const alta = await pedir(usuario, "POST", "/sucesos", descarrilamiento({ clima: null, interrumpe: false }));
    expect(alta.statusCode, alta.body).toBe(201);
    const sinInformar = await pedir(usuario, "POST", `/sucesos/${alta.json().id}/normalizacion`, {
      normalizadoEn: "2027-07-06T12:00:00-03:00",
      version: 1,
    });
    expect(sinInformar.statusCode, sinInformar.body).toBe(409);

    const { id, version } = await sucesoInformado(usuario);
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T13:00:00-03:00");
    const antes = await pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-06T12:00:00-03:00",
      version: inicio.version,
    });
    expect(antes.statusCode).toBe(422);
    expect(antes.json().errores).toEqual([
      { campo: "normalizadoEn", mensaje: expect.stringContaining("inicio de los trabajos") },
    ]);
    const vieja = await pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-06T14:00:00-03:00",
      version,
    });
    expect(vieja.statusCode).toBe(409);
  });
});

describe("precaución de velocidad", () => {
  it("REQ-SUC-033: un suceso con daños en la vía no se normaliza sin el boletín de precaución o la constancia fundada", async () => {
    const usuario = concesionarioDe("emp-nor-precaucion");
    const { id, version } = await sucesoInformado(usuario, { danosViaM: 40 });
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");
    const ruta = `/sucesos/${id}/normalizacion`;
    const normalizadoEn = "2027-07-06T20:40:00-03:00";

    const sinPrecaucion = await pedir(usuario, "POST", ruta, { normalizadoEn, version: inicio.version });
    expect(sinPrecaucion.statusCode, sinPrecaucion.body).toBe(422);
    expect(sinPrecaucion.json().codigo).toBe("precaucion-faltante");
    const sinFundamento = await pedir(usuario, "POST", ruta, {
      normalizadoEn,
      version: inicio.version,
      sinPrecaucion: { fundamento: "no hace falta" },
    });
    expect(sinFundamento.statusCode).toBe(422);
    const ambos = await pedir(usuario, "POST", ruta, {
      normalizadoEn,
      version: inicio.version,
      boletinDePrecaucion: "BOL-C3-2027-118",
      sinPrecaucion: { fundamento: "La vía dañada es un desvío fuera de servicio" },
    });
    expect(ambos.statusCode).toBe(422);
    expect((await pedir(usuario, "GET", `/sucesos/${id}`)).json().estado).toBe("informado");

    const conBoletin = await normalizar(usuario, id, {
      normalizadoEn,
      version: inicio.version,
      boletinDePrecaucion: "BOL-C3-2027-118",
    });
    expect(conBoletin).toMatchObject({
      danosEnLaVia: true,
      boletinDePrecaucion: "BOL-C3-2027-118",
      fundamentoSinPrecaucion: null,
    });
    const [evento] = await entorno.eventos("sucesos.suceso-normalizado", "sucesoId", id);
    expect(evento?.boletinDePrecaucion).toBe("BOL-C3-2027-118");
  });

  it("REQ-SUC-033: con la constancia fundada de que no hace falta, se normaliza, la constancia queda en la normalización y la auditoría dice que la hay sin copiarla", async () => {
    const usuario = concesionarioDe("emp-nor-constancia");
    const { id, version } = await sucesoInformado(usuario, { danosViaM: 3 });
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");
    const fundamento = "La vía dañada es un desvío fuera de servicio; la principal quedó intacta";
    const normalizacion = await normalizar(usuario, id, {
      normalizadoEn: "2027-07-06T15:00:00-03:00",
      version: inicio.version,
      sinPrecaucion: { fundamento },
    });
    expect(normalizacion).toMatchObject({
      danosEnLaVia: true,
      boletinDePrecaucion: null,
      fundamentoSinPrecaucion: fundamento,
    });
    const { rows } = await sql<{ despues: { fundamentoSinPrecaucion: string } }>`
      select despues from auditoria.registro where recurso = ${`sucesos.normalizacion/${normalizacion.id}`}`.execute(
      entorno.db,
    );
    // T1-471 (Ley 25.326): es un texto libre y la auditoría no se puede corregir. Está en la fila que la auditoría nombra.
    expect(rows[0]?.despues.fundamentoSinPrecaucion).toBe("[reservado]");
    expect(JSON.stringify(rows)).not.toContain(fundamento);
    const { rows: guardadas } = await sql<{ fundamento_sin_precaucion: string }>`
      select fundamento_sin_precaucion from sucesos.normalizaciones_del_suceso where id = ${normalizacion.id}`.execute(
      entorno.db,
    );
    expect(guardadas).toEqual([{ fundamento_sin_precaucion: fundamento }]);
  });

  it("REQ-SUC-033: la base no acepta una normalización con daños en la vía sin precaución resuelta, ni la deja cambiar", async () => {
    const usuario = concesionarioDe("emp-nor-base");
    const { id, version } = await sucesoInformado(usuario, { danosViaM: 10 });
    const inicio = await iniciarTrabajos(usuario, id, version, "2027-07-06T11:00:00-03:00");
    const insertar = sql`insert into sucesos.normalizaciones_del_suceso
        (id, suceso_id, normalizado_en, danos_en_la_via, conservar_hasta, registrado_por)
      values ('nor_00000000-0000-4000-8000-000000000001', ${id}, now(), true, '2087-02-28', 'usuario:x')`;
    await expect(insertar.execute(entorno.db)).rejects.toMatchObject({ code: "23514" });

    const normalizacion = await normalizar(usuario, id, {
      normalizadoEn: "2027-07-06T15:00:00-03:00",
      version: inicio.version,
      boletinDePrecaucion: "BOL-1",
    });
    await expect(
      sql`update sucesos.normalizaciones_del_suceso set boletin_de_precaucion = 'BOL-2' where id = ${normalizacion.id}`.execute(
        entorno.db,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql`delete from sucesos.normalizaciones_del_suceso where id = ${normalizacion.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("alcance sobre el suceso", () => {
  it("REQ-SUC-005: otra empresa y otro ramal reciben 404 al iniciar los trabajos, normalizar o leer la normalización, y no la ven en los listados", async () => {
    const duenio = concesionarioDe("emp-nor-alcance");
    const { id, version } = await sucesoInformado(duenio);
    const otro = await sucesoInformado(duenio);
    const inicio = await iniciarTrabajos(duenio, otro.id, otro.version, "2027-07-06T11:00:00-03:00");
    const normalizacion = await normalizar(duenio, otro.id, {
      normalizadoEn: "2027-07-06T15:00:00-03:00",
      version: inicio.version,
    });

    for (const ajeno of [concesionarioDe("emp-nor-otra"), subcontratistaDe("emp-nor-alcance", ["c14"])]) {
      const pedidos = [
        await pedir(ajeno, "POST", `/sucesos/${id}/inicio-de-trabajos`, {
          inicioTrabajos: "2027-07-06T11:00:00-03:00",
          version,
        }),
        await pedir(ajeno, "POST", `/sucesos/${id}/normalizacion`, {
          normalizadoEn: "2027-07-06T15:00:00-03:00",
          version,
        }),
        await pedir(ajeno, "GET", `/sucesos/${otro.id}/normalizacion`),
        await pedir(ajeno, "GET", `/sucesos/normalizaciones/${normalizacion.id}`),
      ];
      for (const r of pedidos) expect(r.statusCode, `${ajeno.id}: ${r.body}`).toBe(404);
      const listado = (await pedir(ajeno, "GET", "/sucesos/normalizaciones")).json();
      expect(listado.normalizaciones.map((n: { sucesoId: string }) => n.sucesoId)).not.toContain(otro.id);
      const porRamal = (await pedir(ajeno, "GET", "/sucesos/interrupciones-por-ramal")).json();
      expect(porRamal.ramales.filter((r: { ramal: string }) => r.ramal === "c3")).toEqual([]);
    }

    // El suceso ajeno sigue sin inicio ni normalización: ningún intento lo tocó.
    const suceso = (await pedir(duenio, "GET", `/sucesos/${id}`)).json();
    expect(suceso).toMatchObject({ estado: "informado", inicioTrabajos: null, normalizadoEn: null, version });

    // La CNRT lee (solo lectura) y no escribe.
    expect((await pedir(CNRT, "GET", `/sucesos/normalizaciones/${normalizacion.id}`)).statusCode).toBe(200);
    expect(
      (await pedir(CNRT, "POST", `/sucesos/${id}/inicio-de-trabajos`, { inicioTrabajos: CONOCIDO, version }))
        .statusCode,
    ).toBe(403);
    expect(
      (await pedir(CNRT, "POST", `/sucesos/${id}/normalizacion`, { normalizadoEn: CONOCIDO, version })).statusCode,
    ).toBe(403);
  });

  it("REQ-SUC-033: cada ruta nueva tiene su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown>; summary: string }>>;
    };
    const rutas = [
      ["/sucesos/{id}/inicio-de-trabajos", "post"],
      ["/sucesos/{id}/normalizacion", "post"],
      ["/sucesos/{id}/normalizacion", "get"],
      ["/sucesos/normalizaciones", "get"],
      ["/sucesos/normalizaciones/{id}", "get"],
      ["/sucesos/interrupciones-por-ramal", "get"],
    ] as const;
    for (const [ruta, metodo] of rutas) {
      const operacion = documento.paths[ruta]?.[metodo];
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion?.summary).toBeTruthy();
      expect(Object.keys(operacion?.responses ?? {})).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
