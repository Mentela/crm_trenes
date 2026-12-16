// Convenios con el operador de pasajeros: vínculo del suceso, demandas con su reloj y aviso, y estadística por convenio
// (T1-32; REQ-SUC-028 y REQ-SUC-029) contra PostgreSQL real (ADR 0006), con `fastify.inject`. Cada escenario usa su
// propia empresa.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Lunes 12 de julio de 2027, mediodía (el viernes 9 fue feriado: Día de la Independencia).
const HOY = "2027-07-12T12:00:00-03:00";
const reloj = relojFijo(HOY);

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const camposDe = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);
const HUELLA = "a".repeat(64);

/** Un descarrilamiento en Belgrano C3 con los once datos del aviso completos. */
const suceso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-06T10:00:00-03:00",
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 101",
  locomotora: "CSR 0012",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Güemes",
  destino: "Campo Quijano",
  magnitud: { vagones: [], detalle: "Coche 2 descarrilado" },
  danosViaM: 10,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Tren de pasajeros regional",
  ...cambios,
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (usuario: Usuario, datos = suceso()) =>
  (await ok(pedir(usuario, "POST", "/sucesos", datos), 201)) as { id: string; version: number; numero: string };

const vincular = (usuario: Usuario, sucesoId: string, convenio = "salta-2025", tren = "Tren 101") =>
  ok(pedir(usuario, "POST", `/sucesos/${sucesoId}/convenio-de-pasajeros`, { convenio, tren }), 201);

const demanda = (cambios: Record<string, unknown> = {}) => ({
  tipo: "demanda",
  referencia: "Expte. 1234/2027, Juzgado Civil 3 de Salta",
  recibidaEn: "2027-07-08T09:00:00-03:00",
  ...cambios,
});

const aviso = (cambios: Record<string, unknown> = {}) => ({
  enviadoEn: "2027-07-12T10:00:00-03:00",
  medio: "carta_documento",
  destinatario: "SOFSE · Gerencia de Asuntos Jurídicos",
  copia: { nombre: "demanda-1234.pdf", huella: HUELLA },
  constancia: { referencia: "CD 123456789", huella: "b".repeat(64) },
  ...cambios,
});

describe("vínculo del suceso con su convenio", () => {
  it("REQ-SUC-028: el catálogo trae cada convenio del anexo 4 con su plazo y su calendario", async () => {
    const { convenios } = await ok(
      pedir(concesionarioDe("emp-cvp-catalogo"), "GET", "/sucesos/convenios-de-pasajeros"),
    );
    expect(convenios.map((c: { id: string }) => c.id)).toEqual([
      "acuerdo-marco-sofse-2014",
      "retiro-rufino",
      "cabred-rufino",
      "cordoba-2014",
      "salta-2025",
      "chaco-2025",
      "garupa-encarnacion",
    ]);
    expect(convenios.find((c: { id: string }) => c.id === "retiro-rufino")).toMatchObject({
      operador: "SOFSE",
      lineas: ["san-martin"],
      plazoDeAviso: "48_horas_corridas",
      calendario: "corrido",
      norma: expect.stringContaining("cl. 7"),
    });
    expect(convenios.find((c: { id: string }) => c.id === "garupa-encarnacion")).toMatchObject({
      plazoDeAviso: "2_dias_habiles",
      calendario: "habiles_administrativos",
    });
  });

  it("REQ-SUC-028: un suceso con un tren de pasajeros queda vinculado a su convenio, una sola vez, auditado y con su evento", async () => {
    const usuario = concesionarioDe("emp-cvp-vinculo");
    const { id, numero } = await alta(usuario);

    const vinculo = await vincular(usuario, id);
    expect(vinculo).toMatchObject({
      id: expect.stringMatching(/^vcp_/),
      sucesoId: id,
      numero,
      linea: "belgrano",
      ramal: "c3",
      tren: "Tren 101",
      convenio: {
        id: "salta-2025",
        operador: "SOFSE",
        plazoDeAviso: "2_dias_habiles",
        calendario: "habiles_administrativos",
        norma: expect.stringContaining("cl. 8"),
      },
      registradoPor: `usuario:${usuario.id}`,
      registradoEn: iso(HOY),
    });
    expect(await ok(pedir(usuario, "GET", `/sucesos/${id}/convenio-de-pasajeros`))).toEqual({
      ...vinculo,
      demandas: [],
    });

    const [evento] = await entorno.eventos("sucesos.convenio-de-pasajeros-vinculado", "sucesoId", id);
    expect(evento).toMatchObject({
      sucesoId: id,
      empresaId: "emp-cvp-vinculo",
      linea: "belgrano",
      ramal: "c3",
      vinculoId: vinculo.id,
      convenio: "salta-2025",
      operador: "SOFSE",
      tren: "Tren 101",
    });
    expect(await entorno.auditados(`sucesos.vinculo-con-convenio/${vinculo.id}`)).toEqual([
      { accion: "crear", actor: `usuario:${usuario.id}` },
    ]);

    // Uno por suceso.
    const otraVez = await pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
      convenio: "chaco-2025",
      tren: "Tren 7",
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);

    const listado = await ok(pedir(usuario, "GET", "/sucesos/convenios-de-pasajeros/vinculos"));
    expect(listado.vinculos.map((v: { id: string }) => v.id)).toEqual([vinculo.id]);
    expect(
      (await ok(pedir(usuario, "GET", "/sucesos/convenios-de-pasajeros/vinculos?convenio=chaco-2025"))).vinculos,
    ).toEqual([]);
  });

  it("REQ-SUC-028: el convenio tiene que regir en la línea del suceso y estar en el catálogo, y el tren es obligatorio", async () => {
    const usuario = concesionarioDe("emp-cvp-linea");
    const { id } = await alta(usuario);
    const deOtraLinea = await pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
      convenio: "retiro-rufino",
      tren: "Tren 565",
    });
    expect(deOtraLinea.statusCode, deOtraLinea.body).toBe(422);
    expect(camposDe(deOtraLinea)).toEqual(["convenio"]);
    const desconocido = await pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
      convenio: "otro",
      tren: "Tren 1",
    });
    expect(desconocido.statusCode, desconocido.body).toBe(400);
    const sinTren = await pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
      convenio: "salta-2025",
      tren: "   ",
    });
    expect(sinTren.statusCode, sinTren.body).toBe(422);
    expect(camposDe(sinTren)).toEqual(["tren"]);
    // Sin vínculo, la consulta responde 404.
    expect((await pedir(usuario, "GET", `/sucesos/${id}/convenio-de-pasajeros`)).statusCode).toBe(404);
  });
});

describe("demandas y reclamos al operador", () => {
  it("REQ-SUC-029: una demanda en un suceso sin convenio se rechaza", async () => {
    const usuario = concesionarioDe("emp-cvp-sin-convenio");
    const { id } = await alta(usuario);
    const r = await pedir(usuario, "POST", `/sucesos/${id}/demandas`, demanda());
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("suceso-sin-convenio");
  });

  it("REQ-SUC-029: una demanda vinculada abre el reloj de 2 días hábiles del convenio y se cumple con el aviso enviado con copia adjunta y constancia", async () => {
    const usuario = concesionarioDe("emp-cvp-demanda");
    const { id } = await alta(usuario);
    await vincular(usuario, id, "salta-2025");

    const registrada = await ok(pedir(usuario, "POST", `/sucesos/${id}/demandas`, demanda()), 201);
    // Jueves 8 a las 9; el viernes 9 es feriado: cuentan el lunes 12 y el martes 13.
    expect(registrada).toMatchObject({
      id: expect.stringMatching(/^dem_/),
      sucesoId: id,
      convenio: "salta-2025",
      tipo: "demanda",
      referencia: "Expte. 1234/2027, Juzgado Civil 3 de Salta",
      recibidaEn: iso("2027-07-08T09:00:00-03:00"),
      plazo: "2_dias_habiles",
      calendario: "habiles_administrativos",
      vence: iso("2027-07-13T23:59:59.999-03:00"),
      estado: "en_curso",
      aviso: null,
    });
    const leido = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
    expect(leido.relojes).toContainEqual(
      expect.objectContaining({
        clave: `demanda:${registrada.id}`,
        tipo: "demanda",
        vence: iso("2027-07-13T23:59:59.999-03:00"),
        cumplidoEn: null,
      }),
    );
    const [registradoEvento] = await entorno.eventos("sucesos.demanda-registrada", "demandaId", registrada.id);
    expect(registradoEvento).toMatchObject({ sucesoId: id, convenio: "salta-2025", vence: registrada.vence });
    expect(
      (await ok(pedir(usuario, "GET", "/sucesos/demandas?pendientes=true"))).demandas.map((d: { id: string }) => d.id),
    ).toEqual([registrada.id]);

    // Editar el suceso no descarta el reloj de la demanda.
    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, clima: "Lluvia" }));
    const editado = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
    expect(editado.relojes.find((r: { clave: string }) => r.clave === `demanda:${registrada.id}`)).toMatchObject({
      descartadoEn: null,
      cumplidoEn: null,
    });

    // Sin la copia adjunta o la constancia, no se cumple.
    const incompleto = await pedir(usuario, "POST", `/sucesos/demandas/${registrada.id}/aviso`, {
      ...aviso(),
      constancia: { referencia: "", huella: "nada" },
    });
    expect(incompleto.statusCode, incompleto.body).toBe(422);
    expect(camposDe(incompleto)).toEqual(["constancia.referencia", "constancia.huella"]);

    const avisada = await ok(pedir(usuario, "POST", `/sucesos/demandas/${registrada.id}/aviso`, aviso()), 201);
    expect(avisada).toMatchObject({
      id: registrada.id,
      estado: "cumplido",
      aviso: {
        enviadoEn: iso("2027-07-12T10:00:00-03:00"),
        medio: "carta_documento",
        destinatario: "SOFSE · Gerencia de Asuntos Jurídicos",
        copia: { nombre: "demanda-1234.pdf", huella: HUELLA },
        constancia: { referencia: "CD 123456789", huella: "b".repeat(64) },
        enPlazo: true,
        registradoPor: `usuario:${usuario.id}`,
      },
    });
    expect(await ok(pedir(usuario, "GET", `/sucesos/demandas/${registrada.id}`))).toEqual(avisada);
    const conAviso = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
    expect(conAviso.relojes.find((r: { clave: string }) => r.clave === `demanda:${registrada.id}`)).toMatchObject({
      cumplidoEn: iso("2027-07-12T10:00:00-03:00"),
    });
    const [avisadoEvento] = await entorno.eventos("sucesos.demanda-avisada", "demandaId", registrada.id);
    expect(avisadoEvento).toMatchObject({ sucesoId: id, enPlazo: true, copiaHuella: HUELLA });
    expect(await entorno.auditados(`sucesos.demanda/${registrada.id}`)).toEqual([
      { accion: "crear", actor: `usuario:${usuario.id}` },
      { accion: "actualizar", actor: `usuario:${usuario.id}` },
    ]);

    // El aviso se registra una sola vez.
    const otraVez = await pedir(usuario, "POST", `/sucesos/demandas/${registrada.id}/aviso`, aviso());
    expect(otraVez.statusCode, otraVez.body).toBe(409);
    expect((await ok(pedir(usuario, "GET", "/sucesos/demandas?pendientes=true"))).demandas).toEqual([]);
    expect((await ok(pedir(usuario, "GET", `/sucesos/${id}/demandas`))).demandas).toEqual([avisada]);
  });

  it("REQ-SUC-029: con un convenio de 48 h corridas el reloj vence aunque haya feriados, y un aviso tardío queda cumplido fuera de plazo", async () => {
    const usuario = concesionarioDe("emp-cvp-48h");
    const { id } = await alta(usuario);
    await vincular(usuario, id, "acuerdo-marco-sofse-2014");
    const registrada = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/demandas`, demanda({ tipo: "reclamo", referencia: "Reclamo 77" })),
      201,
    );
    expect(registrada).toMatchObject({
      plazo: "48_horas_corridas",
      calendario: "corrido",
      vence: iso("2027-07-10T09:00:00-03:00"),
      estado: "vencido",
    });
    const tarde = await ok(pedir(usuario, "POST", `/sucesos/demandas/${registrada.id}/aviso`, aviso()), 201);
    expect(tarde).toMatchObject({ estado: "cumplido_tarde", aviso: { enPlazo: false } });

    // La demanda no puede ser anterior al suceso ni el aviso anterior a la demanda.
    const antes = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/demandas`,
      demanda({ recibidaEn: "2027-07-05T09:00:00-03:00" }),
    );
    expect(antes.statusCode, antes.body).toBe(422);
    expect(camposDe(antes)).toEqual(["recibidaEn"]);
    const otra = await ok(pedir(usuario, "POST", `/sucesos/${id}/demandas`, demanda()), 201);
    const avisoAntes = await pedir(
      usuario,
      "POST",
      `/sucesos/demandas/${otra.id}/aviso`,
      aviso({ enviadoEn: "2027-07-08T08:00:00-03:00" }),
    );
    expect(avisoAntes.statusCode, avisoAntes.body).toBe(422);
    expect(camposDe(avisoAntes)).toEqual(["enviadoEn"]);
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-029: otra empresa y otro ramal reciben 404 al vincular el suceso a un convenio o registrar una demanda, y no ven nada en los listados", async () => {
    const duenio = concesionarioDe("emp-cvp-alcance");
    const { id } = await alta(duenio);
    const sinVinculo = await alta(duenio);
    const vinculo = await vincular(duenio, id);
    const registrada = await ok(pedir(duenio, "POST", `/sucesos/${id}/demandas`, demanda()), 201);

    const ajenos = [concesionarioDe("emp-cvp-ajena"), subcontratistaDe("emp-cvp-alcance", ["c14"])];
    for (const ajeno of ajenos) {
      const pedidos: [Parameters<Entorno["pedir"]>[1], string, unknown?][] = [
        ["POST", `/sucesos/${sinVinculo.id}/convenio-de-pasajeros`, { convenio: "salta-2025", tren: "Tren 1" }],
        ["POST", `/sucesos/${id}/convenio-de-pasajeros`, { convenio: "salta-2025", tren: "Tren 1" }],
        ["GET", `/sucesos/${id}/convenio-de-pasajeros`],
        ["POST", `/sucesos/${id}/demandas`, demanda()],
        ["GET", `/sucesos/${id}/demandas`],
        ["GET", `/sucesos/demandas/${registrada.id}`],
        ["POST", `/sucesos/demandas/${registrada.id}/aviso`, aviso()],
      ];
      for (const [metodo, url, cuerpo] of pedidos) {
        const r = await pedir(ajeno, metodo, url, cuerpo);
        expect(r.statusCode, `${ajeno.id} ${metodo} ${url}: ${r.body}`).toBe(404);
        expect(r.body).not.toContain("Expte. 1234");
      }
      // El 404 de una demanda no nombra el suceso.
      expect((await pedir(ajeno, "GET", `/sucesos/demandas/${registrada.id}`)).body).not.toContain(id);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/convenios-de-pasajeros/vinculos"))).vinculos).toEqual([]);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/demandas"))).demandas).toEqual([]);
      const estadistica = await ok(
        pedir(ajeno, "GET", "/sucesos/convenios-de-pasajeros/estadistica?desde=2027-07-01&hasta=2027-07-31"),
      );
      expect(estadistica.total.sucesos).toBe(0);
    }

    // Nada cambió.
    expect(await ok(pedir(duenio, "GET", `/sucesos/demandas/${registrada.id}`))).toMatchObject({ aviso: null });
    expect((await pedir(duenio, "GET", `/sucesos/${sinVinculo.id}/convenio-de-pasajeros`)).statusCode).toBe(404);
    expect(
      (await ok(pedir(duenio, "GET", `/sucesos/${id}/demandas`))).demandas.map((d: { id: string }) => d.id),
    ).toEqual([registrada.id]);
    expect(await entorno.eventos("sucesos.convenio-de-pasajeros-vinculado", "sucesoId", sinVinculo.id)).toEqual([]);
    // La CNRT lee todo.
    expect((await ok(pedir(CNRT, "GET", `/sucesos/${id}/convenio-de-pasajeros`))).id).toBe(vinculo.id);
  });
});

describe("estadística por convenio", () => {
  it("REQ-SUC-028: la estadística de accidentes por convenio y período sale reproducible: con el mismo período y corte da lo mismo y la misma huella, aunque después se carguen más", async () => {
    const usuario = concesionarioDe("emp-cvp-estadistica");
    const grave = await alta(
      usuario,
      suceso({ gravedad: "accidente_grave", victimas: { fatales: 1, heridosGraves: 2, heridosLeves: 0 } }),
    );
    const incidente = await alta(
      usuario,
      suceso({
        clase: "incidente",
        categoria: "incidencia",
        subtipo: null,
        gravedad: "incidente",
        horaSuceso: "2027-07-10T08:00:00-03:00",
        horaConocimiento: "2027-07-10T08:05:00-03:00",
      }),
    );
    const deJunio = await alta(
      usuario,
      suceso({ horaSuceso: "2027-06-30T23:00:00-03:00", horaConocimiento: "2027-06-30T23:30:00-03:00" }),
    );
    await alta(usuario); // sin convenio: no cuenta
    await vincular(usuario, grave.id, "salta-2025");
    await vincular(usuario, incidente.id, "salta-2025");
    await vincular(usuario, deJunio.id, "chaco-2025");
    const dem = await ok(pedir(usuario, "POST", `/sucesos/${grave.id}/demandas`, demanda()), 201);
    await ok(pedir(usuario, "POST", `/sucesos/demandas/${dem.id}/aviso`, aviso()), 201);
    // Otra empresa no suma.
    const ajena = concesionarioDe("emp-cvp-estadistica-ajena");
    await vincular(ajena, (await alta(ajena)).id, "salta-2025");

    reloj.avanzar(60_000);
    const corte = reloj.ahora().toISOString();
    const url = `/sucesos/convenios-de-pasajeros/estadistica?desde=2027-07-01&hasta=2027-07-31&corte=${corte}`;
    const primera = await ok(pedir(usuario, "GET", url));
    expect(primera).toMatchObject({ periodo: { desde: "2027-07-01", hasta: "2027-07-31" }, corte });
    expect(primera.convenios.find((c: { convenio: string }) => c.convenio === "salta-2025")).toMatchObject({
      sucesos: 2,
      accidentes: 1,
      incidentes: 1,
      porGravedad: { accidente_grave: 1, accidente_leve: 0, incidente_grave: 0, incidente: 1 },
      victimasFatales: 1,
      heridosGraves: 2,
      heridosLeves: 0,
      demandas: 1,
      demandasAvisadas: 1,
      demandasAvisadasEnPlazo: 1,
    });
    // El 30 de junio a las 23 (hora argentina) es de junio.
    expect(primera.convenios.find((c: { convenio: string }) => c.convenio === "chaco-2025").sucesos).toBe(0);
    expect(primera.total.sucesos).toBe(2);
    expect(primera.huella).toMatch(/^[0-9a-f]{64}$/);

    // Después del corte se vincula otro suceso del período: con el mismo corte, la estadística no cambia.
    reloj.avanzar(60_000);
    await vincular(usuario, (await alta(usuario)).id, "salta-2025");
    const segunda = await ok(pedir(usuario, "GET", url));
    expect(segunda).toEqual(primera);
    const alDia = await ok(
      pedir(usuario, "GET", "/sucesos/convenios-de-pasajeros/estadistica?desde=2027-07-01&hasta=2027-07-31"),
    );
    expect(alDia.total.sucesos).toBe(3);
    expect(alDia.huella).not.toBe(primera.huella);

    const alReves = await pedir(
      usuario,
      "GET",
      "/sucesos/convenios-de-pasajeros/estadistica?desde=2027-07-31&hasta=2027-07-01",
    );
    expect(alReves.statusCode, alReves.body).toBe(422);
  });
});

describe("estadística por convenio al corte y línea del suceso vinculado (T1-141)", () => {
  type Estadistica = {
    convenios: { convenio: string; [k: string]: unknown }[];
    total: Record<string, unknown> & { sucesos: number };
    huella: string;
  };
  const delConvenio = (e: Estadistica, convenio: string) => e.convenios.find((c) => c.convenio === convenio);
  const estadistica = async (usuario: Usuario, extra = "") =>
    (await ok(
      pedir(usuario, "GET", `/sucesos/convenios-de-pasajeros/estadistica?desde=2027-07-01&hasta=2027-07-31${extra}`),
    )) as Estadistica;

  it("REQ-SUC-028: la estadística a un corte da lo mismo aunque después se edite el suceso (línea, ramal, clasificación y víctimas); una edición anterior al corte sí cuenta", async () => {
    const usuario = concesionarioDe("emp-cvp-corte");
    const reclasificado = await alta(usuario);
    const corregido = await alta(
      usuario,
      suceso({ horaSuceso: "2027-07-07T10:00:00-03:00", horaConocimiento: "2027-07-07T10:10:00-03:00" }),
    );
    await vincular(usuario, reclasificado.id, "acuerdo-marco-sofse-2014");
    await vincular(usuario, corregido.id, "acuerdo-marco-sofse-2014");
    // Antes del corte se corrige la gravedad de uno: a ese corte cuenta la corrección.
    reloj.avanzar(60_000);
    const antesDelCorte = await ok(
      pedir(usuario, "PATCH", `/sucesos/${corregido.id}`, {
        version: corregido.version,
        gravedad: "accidente_grave",
        victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 0 },
      }),
    );

    reloj.avanzar(60_000);
    const corte = `&corte=${reloj.ahora().toISOString()}`;
    const total = await estadistica(usuario, corte);
    const enBelgranoC3 = await estadistica(usuario, `${corte}&linea=belgrano&ramal=c3`);
    expect(delConvenio(total, "acuerdo-marco-sofse-2014")).toMatchObject({
      sucesos: 2,
      accidentes: 2,
      incidentes: 0,
      porGravedad: { accidente_grave: 1, accidente_leve: 1, incidente_grave: 0, incidente: 0 },
      heridosGraves: 1,
    });
    expect(enBelgranoC3.total.sucesos).toBe(2);

    // Después del corte: uno pasa a otro ramal y se reclasifica como incidente; el otro pasa a otra línea donde el
    // Acuerdo Marco también rige y cambian sus víctimas.
    reloj.avanzar(60_000);
    await ok(
      pedir(usuario, "PATCH", `/sucesos/${reclasificado.id}`, {
        version: reclasificado.version,
        ramal: "c14",
        km: 40,
        clase: "incidente",
        categoria: "incidencia",
        subtipo: null,
        gravedad: "incidente",
      }),
    );
    await ok(
      pedir(usuario, "PATCH", `/sucesos/${corregido.id}`, {
        version: antesDelCorte.version,
        linea: "urquiza",
        ramal: "lacroze",
        km: 12,
        victimas: { fatales: 1, heridosGraves: 1, heridosLeves: 3 },
      }),
    );

    // Con el mismo corte, lo mismo y con la misma huella, con y sin filtro.
    expect(await estadistica(usuario, corte)).toEqual(total);
    expect(await estadistica(usuario, `${corte}&linea=belgrano&ramal=c3`)).toEqual(enBelgranoC3);
    expect((await estadistica(usuario, `${corte}&ramal=c14`)).total.sucesos).toBe(0);
    expect((await estadistica(usuario, `${corte}&linea=urquiza`)).total.sucesos).toBe(0);

    // Al día, las ediciones cuentan.
    const alDia = await estadistica(usuario);
    expect(delConvenio(alDia, "acuerdo-marco-sofse-2014")).toMatchObject({
      sucesos: 2,
      accidentes: 1,
      incidentes: 1,
      victimasFatales: 1,
      heridosGraves: 1,
      heridosLeves: 3,
    });
    expect((await estadistica(usuario, "&ramal=c14")).total.sucesos).toBe(1);
    expect((await estadistica(usuario, "&linea=urquiza")).total.sucesos).toBe(1);
    expect(alDia.huella).not.toBe(total.huella);
  });

  // T1-323: el alcance actual del suceso prima sobre el de la foto al corte (Contrato 7.2.10.2; Ley 25.326, art. 4 y 5).
  /** Un suceso de Belgrano C3 vinculado al Acuerdo Marco, un corte y, después del corte, el suceso movido a C14. */
  const movidoDespuesDelCorte = async (empresa: string) => {
    const duenio = concesionarioDe(empresa);
    const movido = await alta(duenio);
    await vincular(duenio, movido.id, "acuerdo-marco-sofse-2014");
    reloj.avanzar(60_000);
    const corte = `&corte=${reloj.ahora().toISOString()}`;
    const mover = async () => {
      reloj.avanzar(60_000);
      await ok(pedir(duenio, "PATCH", `/sucesos/${movido.id}`, { version: movido.version, ramal: "c14", km: 40 }));
    };
    return { duenio, movido, corte, mover };
  };

  it("REQ-SUC-028: un usuario restringido a un ramal deja de contar, con el mismo corte anterior al movimiento, el suceso que hoy está en otro ramal, sin que la respuesta delate que existe", async () => {
    const { duenio, movido, corte, mover } = await movidoDespuesDelCorte("emp-cvp-alcance-actual");
    const deC3 = subcontratistaDe("emp-cvp-alcance-actual", ["c3"]);
    // Otra empresa sin sucesos: lo que ve quien no alcanza nada, con el mismo período y corte.
    const vacia = subcontratistaDe("emp-cvp-alcance-actual-vacia", ["c3"]);

    const antes = await estadistica(deC3, corte);
    expect(antes.total.sucesos).toBe(1);
    expect(delConvenio(antes, "acuerdo-marco-sofse-2014")).toMatchObject({ sucesos: 1, accidentes: 1 });

    await mover();

    const despues = await estadistica(deC3, corte);
    expect(despues.total.sucesos).toBe(0);
    expect(despues.huella).not.toBe(antes.huella);
    // Ni con los filtros de la foto (que sí es de C3) vuelve a aparecer.
    expect((await estadistica(deC3, `${corte}&linea=belgrano&ramal=c3`)).total.sucesos).toBe(0);
    // No se filtra su existencia: la respuesta es la misma, huella incluida, que la de quien no tiene ningún suceso.
    expect(despues).toEqual(await estadistica(vacia, corte));
    expect(JSON.stringify(despues)).not.toContain(movido.id);
    // Tiene que alcanzar las dos: quien solo ve el ramal nuevo tampoco lo cuenta (al corte era de C3).
    expect((await estadistica(subcontratistaDe("emp-cvp-alcance-actual", ["c14"]), corte)).total.sucesos).toBe(0);
    expect((await estadistica(duenio, corte)).total.sucesos).toBe(1);
  });

  it("REQ-SUC-028: con alcance de toda la red, la estadística a un corte sigue reproducible aunque después el suceso cambie de ramal: lo mismo y con la misma huella", async () => {
    const { duenio, corte, mover } = await movidoDespuesDelCorte("emp-cvp-alcance-pleno");
    const antes = await estadistica(duenio, corte);
    const antesEnC3 = await estadistica(duenio, `${corte}&linea=belgrano&ramal=c3`);
    expect(antes.total.sucesos).toBe(1);
    expect(antesEnC3.total.sucesos).toBe(1);

    await mover();

    expect(await estadistica(duenio, corte)).toEqual(antes);
    expect(await estadistica(duenio, `${corte}&linea=belgrano&ramal=c3`)).toEqual(antesEnC3);
    expect((await estadistica(duenio, `${corte}&ramal=c14`)).total.sucesos).toBe(0);
  });

  it("REQ-SUC-029: la estadística cuenta en la consulta las demandas, las avisadas y las avisadas en plazo de varios sucesos, solo lo registrado hasta el corte", async () => {
    const usuario = concesionarioDe("emp-cvp-demandas");
    const deSalta = await alta(usuario);
    const delAcuerdo = await alta(usuario);
    await vincular(usuario, deSalta.id, "salta-2025");
    await vincular(usuario, delAcuerdo.id, "acuerdo-marco-sofse-2014");
    const registrar = async (sucesoId: string, cambios: Record<string, unknown> = {}) =>
      (await ok(pedir(usuario, "POST", `/sucesos/${sucesoId}/demandas`, demanda(cambios)), 201)) as { id: string };
    const avisar = (demandaId: string, cambios: Record<string, unknown> = {}) =>
      ok(pedir(usuario, "POST", `/sucesos/demandas/${demandaId}/aviso`, aviso(cambios)), 201);

    // Salta (2 días hábiles; el viernes 9 fue feriado): una avisada en plazo y otra sin aviso.
    await avisar((await registrar(deSalta.id)).id);
    const sinAviso = await registrar(deSalta.id, { referencia: "Reclamo 2" });
    // Acuerdo Marco (48 h corridas): una avisada tarde y otra en plazo.
    expect(await avisar((await registrar(delAcuerdo.id, { referencia: "Reclamo 3" })).id)).toMatchObject({
      aviso: { enPlazo: false },
    });
    const reciente = await registrar(delAcuerdo.id, {
      referencia: "Reclamo 4",
      recibidaEn: "2027-07-11T09:00:00-03:00",
    });
    expect(await avisar(reciente.id)).toMatchObject({ aviso: { enPlazo: true } });

    reloj.avanzar(60_000);
    const corte = `&corte=${reloj.ahora().toISOString()}`;
    const alCorte = await estadistica(usuario, corte);
    expect(delConvenio(alCorte, "salta-2025")).toMatchObject({
      demandas: 2,
      demandasAvisadas: 1,
      demandasAvisadasEnPlazo: 1,
    });
    expect(delConvenio(alCorte, "acuerdo-marco-sofse-2014")).toMatchObject({
      demandas: 2,
      demandasAvisadas: 2,
      demandasAvisadasEnPlazo: 1,
    });
    expect(alCorte.total).toMatchObject({ demandas: 4, demandasAvisadas: 3, demandasAvisadasEnPlazo: 2 });

    // Después del corte se carga un aviso enviado antes del corte y otra demanda: al mismo corte no cuentan.
    reloj.avanzar(60_000);
    await avisar(sinAviso.id, { enviadoEn: "2027-07-12T11:00:00-03:00" });
    await registrar(deSalta.id, { referencia: "Reclamo 5" });
    expect(await estadistica(usuario, corte)).toEqual(alCorte);
    expect((await estadistica(usuario)).total).toMatchObject({ demandas: 5, demandasAvisadas: 4 });
  });

  it("REQ-SUC-028: mover a otra línea un suceso vinculado a un convenio que no rige ahí responde 422 y el suceso no cambia; sin convenio, o si el convenio rige en la línea nueva, se mueve", async () => {
    const usuario = concesionarioDe("emp-cvp-linea");
    const deSalta = await alta(usuario);
    await vincular(usuario, deSalta.id, "salta-2025");
    const aSanMartin = { linea: "san-martin", ramal: "mercedes", km: 30 };

    const rechazado = await pedir(usuario, "PATCH", `/sucesos/${deSalta.id}`, { version: 1, ...aSanMartin });
    expect(rechazado.statusCode, rechazado.body).toBe(422);
    expect(rechazado.json().codigo).toBe("convenio-no-rige-en-la-linea");
    expect(camposDe(rechazado)).toEqual(["linea"]);
    expect(await ok(pedir(usuario, "GET", `/sucesos/${deSalta.id}`))).toMatchObject({
      linea: "belgrano",
      ramal: "c3",
      version: 1,
    });
    // En la misma línea se sigue editando.
    expect(
      await ok(pedir(usuario, "PATCH", `/sucesos/${deSalta.id}`, { version: 1, ramal: "c14", km: 40 })),
    ).toMatchObject({ linea: "belgrano", ramal: "c14" });

    const sinConvenio = await alta(usuario);
    expect(
      await ok(pedir(usuario, "PATCH", `/sucesos/${sinConvenio.id}`, { version: 1, ...aSanMartin })),
    ).toMatchObject({ linea: "san-martin" });

    const delAcuerdo = await alta(usuario);
    await vincular(usuario, delAcuerdo.id, "acuerdo-marco-sofse-2014");
    expect(await ok(pedir(usuario, "PATCH", `/sucesos/${delAcuerdo.id}`, { version: 1, ...aSanMartin }))).toMatchObject(
      { linea: "san-martin" },
    );
  });
});

describe("vínculo con el convenio y edición del suceso a la vez (T1-141)", () => {
  /** Cuántas sesiones esperan, directa o indirectamente, a la sesión `pid`. */
  async function encolados(pid: number): Promise<number> {
    const { rows } = await entorno.base.pool.query<{ n: number }>(
      `with recursive cola(pid) as (
         select a.pid from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))
         union
         select a.pid from pg_stat_activity a join cola c on c.pid = any(pg_blocking_pids(a.pid))
       )
       select count(*)::int as n from cola`,
      [pid],
    );
    return rows[0]?.n ?? 0;
  }

  /** Bloquea el suceso desde otra conexión y lanza los pedidos de a uno, cada uno cuando el anterior ya espera. */
  async function enCola(sucesoId: string, pedidos: (() => Promise<LightMyRequestResponse>)[]) {
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select id from sucesos.sucesos where id = $1 for update", [sucesoId]);
      const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
      const enCurso: Promise<LightMyRequestResponse>[] = [];
      for (const [i, pedido] of pedidos.entries()) {
        enCurso.push(pedido());
        const limite = Date.now() + 3000;
        while ((await encolados(pid)) < i + 1 && Date.now() < limite) {
          await new Promise((r) => setTimeout(r, 20));
        }
        expect(await encolados(pid), `el pedido ${i + 1} no espera al suceso bloqueado`).toBe(i + 1);
      }
      await cliente.query("commit");
      return await Promise.all(enCurso);
    } finally {
      cliente.release();
    }
  }

  it("REQ-SUC-028: si el suceso se mueve a otra línea mientras se lo vincula a un convenio que no rige ahí, el vínculo responde 422 y no queda vinculado", async () => {
    const usuario = concesionarioDe("emp-cvp-carrera");
    const deSalta = await alta(usuario);

    // Primero la edición que lo pasa a San Martín y detrás el vínculo con Salta 2025 (solo Belgrano): el vínculo tiene
    // que validar la línea con el suceso ya movido, no con la que leyó antes de que la edición se confirmara.
    const [edicion, vinculo] = await enCola(deSalta.id, [
      () =>
        pedir(usuario, "PATCH", `/sucesos/${deSalta.id}`, {
          version: deSalta.version,
          linea: "san-martin",
          ramal: "mercedes",
          km: 30,
        }),
      () =>
        pedir(usuario, "POST", `/sucesos/${deSalta.id}/convenio-de-pasajeros`, {
          convenio: "salta-2025",
          tren: "Tren 101",
        }),
    ]);
    expect(edicion?.statusCode, edicion?.body).toBe(200);
    expect(vinculo?.statusCode, vinculo?.body).toBe(422);
    expect(vinculo ? camposDe(vinculo) : []).toEqual(["convenio"]);
    const leido = await pedir(usuario, "GET", `/sucesos/${deSalta.id}/convenio-de-pasajeros`);
    expect(leido.statusCode, leido.body).toBe(404);
  });
});
