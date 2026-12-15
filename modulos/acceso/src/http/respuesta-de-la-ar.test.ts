// Respuesta de la AR sobre el convenio modelo y fecha efectiva de los reemplazos (técnico 5.4.2.3), contra PostgreSQL
// real (ADR 0006) con `fastify.inject`: una observación o un rechazo dentro de los 15 días hábiles corta el silencio;
// el reemplazo cuenta desde la presentación de la versión nueva y no desde el día en que se cargó; una fecha mal cargada
// se corrige con una versión nueva auditada sin tocar la anterior; y un convenio firmado con una versión utilizable por
// silencio no queda «a ajustar» contra una aprobada anterior. El convenio modelo es único de la concesión, así que cada
// bloque usa su propia base.
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { vencimientoDelSilencio } from "../dominio/versiones.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const PROCEDIMIENTO = "/acceso/procedimiento/versiones";
const MODELO = "/acceso/convenio-modelo/versiones";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";

const { concesionarioA, concesionarioB, operadorNorte, subcontratista } = USUARIOS;

const concesionarioAjeno: Usuario = {
  id: "u-otra-conc",
  nombre: "u-otra-conc",
  empresa: "otra-concesion",
  roles: ["concesionario"],
  alcance: { empresas: ["otra-concesion"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

/** Las 15 h del día, hora argentina. */
const a = (dia: string) => `${dia}T15:00:00-03:00`;

function crearAyudas(obtener: () => Entorno) {
  async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
    return obtener().app.inject({
      method: metodo,
      url,
      headers: usuario ? { authorization: `Bearer ${await obtener().token(usuario)}` } : {},
      ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
    });
  }
  return {
    pedir,
    fijar: (dia: string) => obtener().reloj.fijar(a(dia)),
    async crear(ruta: string, titulo: string) {
      const respuesta = await pedir(concesionarioA, "POST", ruta, { titulo, referencia: `EX-2026-${titulo}` });
      expect(respuesta.statusCode, respuesta.body).toBe(201);
      return respuesta.json();
    },
    async presentar(ruta: string, id: string, presentadaEl: string, extra: Record<string, unknown> = {}) {
      const respuesta = await pedir(concesionarioA, "POST", `${ruta}/${id}/presentacion`, {
        presentadaEl,
        constancia: `Nota de presentación del ${presentadaEl}`,
        ...extra,
      });
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      return respuesta.json();
    },
    async aprobar(ruta: string, id: string, aprobadaEl: string) {
      const respuesta = await pedir(concesionarioB, "POST", `${ruta}/${id}/aprobacion`, {
        aprobadaEl,
        acto: `Resolución AR del ${aprobadaEl}`,
      });
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      return respuesta.json();
    },
    async leer(ruta: string, id: string, usuario: Usuario = concesionarioA) {
      const respuesta = await pedir(usuario, "GET", `${ruta}/${id}`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      return respuesta.json();
    },
    async eventos(tipo: string, id: string) {
      const { rows } = await sql<{ datos: Record<string, unknown> }>`
        select datos from eventos.outbox where tipo = ${tipo} and datos->>'versionId' = ${id} order by seq`.execute(
        obtener().dbDuena,
      );
      return rows.map((r) => r.datos);
    },
    async auditados(recurso: string) {
      const { rows } = await sql<{ accion: string; actor: string }>`
        select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
        obtener().dbDuena,
      );
      return rows;
    },
  };
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

describe("respuesta de la AR que observa o rechaza el convenio modelo", () => {
  let entorno: Entorno;
  const { pedir, fijar, crear, presentar, leer, eventos, auditados } = crearAyudas(() => entorno);
  let v1: { id: string };

  beforeAll(async () => {
    entorno = await prepararEntorno();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-003: una observación dentro de los 15 DH se registra con fecha y constancia, y la versión no queda utilizable por silencio ni vigente", async () => {
    fijar("2026-06-10");
    v1 = await crear(MODELO, "modelo-1");
    await presentar(MODELO, v1.id, "2026-06-10");

    fijar("2026-06-20");
    const respuesta = await pedir(concesionarioB, "POST", `${MODELO}/${v1.id}/respuesta`, {
      resultado: "observada",
      respondidaEl: "2026-06-19",
      constancia: "Nota AR 45/2026",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      estado: "observada",
      respuesta: {
        resultado: "observada",
        respondidaEl: "2026-06-19",
        constancia: "Nota AR 45/2026",
        respondidaPor: "usuario:u-conc-b",
      },
      silencio: {
        presentadaEl: "2026-06-10",
        venceEl: "2026-07-02",
        estado: "observada_en_plazo",
        utilizableDesde: null,
      },
      vigente: false,
    });
    expect(await eventos("acceso.version-respondida", v1.id)).toMatchObject([
      { documento: "convenio_modelo", numero: 1, resultado: "observada", respondidaEl: "2026-06-19", enPlazo: true },
    ]);
    expect(await auditados(`acceso.convenio-modelo/${v1.id}`)).toMatchObject([
      { accion: "crear" },
      { accion: "presentar" },
      { accion: "responder", actor: "usuario:u-conc-b" },
    ]);
    // La base no deja cambiar la respuesta ni volver la versión a presentada (acceso.version_inmutable).
    await expect(
      sql`update acceso.versiones set respondida_el = '2026-07-05' where id = ${v1.id}`.execute(entorno.db),
    ).rejects.toThrow(/no cambian/);
    await expect(
      sql`update acceso.versiones set estado = 'presentada', respondida_el = null, resultado_de_respuesta = null,
        constancia_de_respuesta = null, respondida_por = null where id = ${v1.id}`.execute(entorno.db),
    ).rejects.toThrow(/no cambian/);

    // Vencidos los 15 DH, sigue sin regir: la AR se expidió a tiempo.
    fijar("2026-07-10");
    expect(await leer(MODELO, v1.id)).toMatchObject({
      estado: "observada",
      silencio: { estado: "observada_en_plazo", utilizableDesde: null },
      vigente: false,
    });
    expect((await pedir(operadorNorte, "GET", `${MODELO}/${v1.id}`)).statusCode).toBe(404);
    expect((await pedir(operadorNorte, "GET", MODELO)).json().versiones).toEqual([]);
    // Una versión observada no se aprueba: el cambio es una versión nueva.
    const aprobacion = await pedir(concesionarioB, "POST", `${MODELO}/${v1.id}/aprobacion`, {
      aprobadaEl: "2026-07-10",
      acto: "Res. AR 1",
    });
    expect(aprobacion.statusCode, aprobacion.body).toBe(409);
  });

  it("REQ-ACC-003: un rechazo dentro de los 15 DH corta el silencio; la respuesta exige resultado, fecha y constancia, y la registra el concesionario una sola vez", async () => {
    fijar("2026-07-10");
    const v2 = await crear(MODELO, "modelo-2");
    // La observada no impide presentar la siguiente, ni queda reemplazada por ella.
    await presentar(MODELO, v2.id, "2026-07-10");
    expect((await leer(MODELO, v1.id)).estado).toBe("observada");

    const ruta = `${MODELO}/${v2.id}/respuesta`;
    const valida = { resultado: "rechazada", respondidaEl: "2026-07-10", constancia: "Nota AR 50/2026" };
    for (const usuario of [operadorNorte, subcontratista]) {
      expect((await pedir(usuario, "POST", ruta, valida)).statusCode).toBe(403);
    }
    expect((await pedir(concesionarioAjeno, "POST", ruta, valida)).statusCode).toBe(404);
    const antes = await pedir(concesionarioA, "POST", ruta, { ...valida, respondidaEl: "2026-07-09" });
    expect(antes.statusCode, antes.body).toBe(422);
    expect(campos(antes)).toEqual(["respondidaEl"]);
    const futura = await pedir(concesionarioA, "POST", ruta, {
      ...valida,
      respondidaEl: "2026-07-11",
      constancia: " ",
    });
    expect(futura.statusCode, futura.body).toBe(422);
    expect(campos(futura)).toEqual(["respondidaEl", "constancia"]);
    const otroResultado = await pedir(concesionarioA, "POST", ruta, { ...valida, resultado: "aprobada" });
    expect(otroResultado.statusCode, otroResultado.body).toBe(400);

    const rechazo = await pedir(concesionarioA, "POST", ruta, valida);
    expect(rechazo.statusCode, rechazo.body).toBe(200);
    expect(rechazo.json()).toMatchObject({
      estado: "rechazada",
      respuesta: { resultado: "rechazada", respondidaEl: "2026-07-10", constancia: "Nota AR 50/2026" },
      silencio: { estado: "rechazada_en_plazo", utilizableDesde: null },
      vigente: false,
    });
    expect((await pedir(concesionarioA, "POST", ruta, valida)).statusCode).toBe(409);

    fijar("2026-08-20");
    expect(await leer(MODELO, v2.id)).toMatchObject({ silencio: { estado: "rechazada_en_plazo" }, vigente: false });
    const borrador = await crear(MODELO, "modelo-borrador");
    expect((await pedir(concesionarioA, "POST", `${MODELO}/${borrador.id}/respuesta`, valida)).statusCode).toBe(409);
  });

  it("REQ-ACC-003: una respuesta después del vencimiento se registra, no borra que la versión fue utilizable por silencio y la deja de hacer regir", async () => {
    fijar("2026-07-20");
    const v3 = await crear(MODELO, "modelo-3");
    await presentar(MODELO, v3.id, "2026-07-20");

    fijar("2026-08-20");
    expect(await leer(MODELO, v3.id, operadorNorte)).toMatchObject({
      silencio: { venceEl: "2026-08-10", estado: "utilizable_por_silencio", utilizableDesde: "2026-08-11" },
      vigente: true,
    });
    const respuesta = await pedir(concesionarioA, "POST", `${MODELO}/${v3.id}/respuesta`, {
      resultado: "rechazada",
      respondidaEl: "2026-08-19",
      constancia: "Nota AR 61/2026",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      estado: "rechazada",
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-08-11" },
      vigente: false,
    });
    expect(await eventos("acceso.version-respondida", v3.id)).toMatchObject([
      { resultado: "rechazada", enPlazo: false },
    ]);
  });

  it("REQ-ACC-002: la AR también puede observar el procedimiento presentado, que no tiene silencio", async () => {
    fijar("2026-08-20");
    const procedimiento = await crear(PROCEDIMIENTO, "procedimiento-1");
    await presentar(PROCEDIMIENTO, procedimiento.id, "2026-08-18");
    const respuesta = await pedir(concesionarioA, "POST", `${PROCEDIMIENTO}/${procedimiento.id}/respuesta`, {
      resultado: "observada",
      respondidaEl: "2026-08-20",
      constancia: "Nota AR 70/2026",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ estado: "observada", silencio: null, vigente: false });
    expect(await eventos("acceso.version-respondida", procedimiento.id)).toMatchObject([
      { documento: "procedimiento", enPlazo: null },
    ]);
  });
});

describe("fecha efectiva del reemplazo de una versión presentada", () => {
  let entorno: Entorno;
  const { pedir, fijar, crear, presentar, leer, eventos, auditados } = crearAyudas(() => entorno);

  beforeAll(async () => {
    entorno = await prepararEntorno();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-003: el reemplazo toma la fecha de presentación de la versión nueva, no la de carga, y el silencio se calcula con ella", async () => {
    fijar("2026-06-10");
    const v1 = await crear(MODELO, "modelo-1");
    await presentar(MODELO, v1.id, "2026-06-10");

    // La versión 2 se presentó ante la AR el 22 de junio (dentro del plazo de la 1) pero se cargó el 10 de julio.
    fijar("2026-07-10");
    const v2 = await crear(MODELO, "modelo-2");
    const presentadaV2 = await presentar(MODELO, v2.id, "2026-06-22");
    expect(presentadaV2.silencio).toMatchObject({
      presentadaEl: "2026-06-22",
      venceEl: "2026-07-14",
      estado: "en_curso",
    });
    expect(await leer(MODELO, v1.id)).toMatchObject({
      estado: "reemplazada",
      reemplazo: { reemplazadaEl: "2026-06-22", reemplazadaPor: v2.id, correccion: null },
      silencio: { venceEl: "2026-07-02", estado: "reemplazada_en_plazo", utilizableDesde: null },
      vigente: false,
    });
  });

  it("REQ-ACC-003: una fecha de presentación mal cargada se corrige con una versión nueva auditada, sin cambiar la anterior", async () => {
    // La presentación del 30 de julio se cargó como del 3: el silencio parece vencido el 27.
    fijar("2026-07-31");
    const mal = await crear(MODELO, "modelo-3");
    expect(await presentar(MODELO, mal.id, "2026-07-03")).toMatchObject({
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-07-28" },
      vigente: true,
    });
    // La versión presentada no cambia (acceso.version_inmutable).
    await expect(
      sql`update acceso.versiones set presentada_el = '2026-07-30' where id = ${mal.id}`.execute(entorno.db),
    ).rejects.toThrow(/no cambian/);

    // Sin decir que es una corrección, una presentación anterior a la pendiente no la reemplaza.
    const anterior = await pedir(concesionarioA, "POST", `${MODELO}/${(await crear(MODELO, "y")).id}/presentacion`, {
      presentadaEl: "2026-07-02",
      constancia: "Cargo 02/07",
    });
    expect(anterior.statusCode, anterior.body).toBe(422);
    expect(campos(anterior)).toEqual(["presentadaEl"]);

    const sinMotivo = await pedir(concesionarioA, "POST", `${MODELO}/${(await crear(MODELO, "x")).id}/presentacion`, {
      presentadaEl: "2026-07-30",
      constancia: "Cargo 30/07",
      correccion: " ",
    });
    expect(sinMotivo.statusCode, sinMotivo.body).toBe(422);
    expect(campos(sinMotivo)).toEqual(["correccion"]);

    const motivo = "La presentación de la versión 3 se cargó como del 3 de julio: fue el 30";
    // La correctora es el mismo texto (título, referencia y cambios): solo corrige la fecha.
    const bien = await crear(MODELO, "modelo-3");
    const corregida = await presentar(MODELO, bien.id, "2026-07-30", { correccion: motivo });
    expect(corregida).toMatchObject({
      estado: "presentada",
      silencio: { presentadaEl: "2026-07-30", venceEl: vencimientoDelSilencio("2026-07-30"), estado: "en_curso" },
      vigente: false,
    });
    // La versión mal cargada conserva sus datos, pero el reemplazo por corrección la deja sin efecto desde su
    // presentación: nunca fue utilizable por silencio.
    expect(await leer(MODELO, mal.id)).toMatchObject({
      estado: "reemplazada",
      presentacion: { presentadaEl: "2026-07-03" },
      reemplazo: { reemplazadaEl: "2026-07-03", reemplazadaPor: bien.id, correccion: motivo },
      silencio: { estado: "reemplazada_en_plazo", utilizableDesde: null },
      vigente: false,
    });
    expect(await auditados(`acceso.convenio-modelo/${mal.id}`)).toMatchObject([
      { accion: "crear" },
      { accion: "presentar" },
      { accion: "reemplazar", actor: "usuario:u-conc-a" },
    ]);
    expect(await eventos("acceso.version-presentada", bien.id)).toMatchObject([
      { presentadaEl: "2026-07-30", reemplazaA: [mal.id], correccion: motivo },
    ]);

    // Sin una presentación pendiente no hay nada que corregir.
    const huerfana = await crear(MODELO, "modelo-4");
    fijar("2026-08-01");
    await presentar(MODELO, huerfana.id, "2026-08-01");
    const respuesta = await pedir(concesionarioA, "POST", `${MODELO}/${huerfana.id}/respuesta`, {
      resultado: "observada",
      respondidaEl: "2026-08-01",
      constancia: "Nota AR",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const sinPendiente = await pedir(
      concesionarioA,
      "POST",
      `${MODELO}/${(await crear(MODELO, "modelo-5")).id}/presentacion`,
      {
        presentadaEl: "2026-08-01",
        constancia: "Cargo",
        correccion: "Corrige la fecha",
      },
    );
    expect(sinPendiente.statusCode, sinPendiente.body).toBe(409);
  });
});

describe("convenios firmados con una versión utilizable por silencio", () => {
  let entorno: Entorno;
  const { pedir, fijar, crear, presentar, aprobar } = crearAyudas(() => entorno);

  beforeAll(async () => {
    entorno = await prepararEntorno();
    entorno.reloj.fijar(a("2026-06-10"));
    const alta = await pedir(concesionarioA, "POST", "/acceso/operadores", {
      operadorEmpresaId: "cargas-norte",
      razonSocial: "Cargas del Norte SA",
      linea: "belgrano",
      inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 12/2026" },
      vinculacion: { vinculado: false, causa: null, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
    });
    expect(alta.statusCode, alta.body).toBe(201);
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-005: firmado con una versión utilizable por silencio, no queda «a ajustar» contra una aprobada anterior, y sí contra la que se apruebe después", async () => {
    fijar("2026-06-10");
    const v1 = await crear(MODELO, "modelo-1");
    await presentar(MODELO, v1.id, "2026-06-10");
    fijar("2026-06-20");
    await aprobar(MODELO, v1.id, "2026-06-19");

    fijar("2026-07-01");
    const v2 = await crear(MODELO, "modelo-2");
    await presentar(MODELO, v2.id, "2026-07-01");
    const solicitud = await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "Granos" });
    expect(solicitud.statusCode, solicitud.body).toBe(201);
    const aprobada = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.json().id}/aprobacion`);
    expect(aprobada.statusCode, aprobada.body).toBe(200);

    // Vencidos los 15 DH de la versión 2 (23 de julio), se firma con ella.
    fijar("2026-07-28");
    const convenio = await pedir(concesionarioA, "POST", CONVENIOS, {
      solicitudId: solicitud.json().id,
      firmadoPorOperadorEl: "2026-07-27",
      firmadoPorConcesionarioEl: "2026-07-27",
      clausulas: {
        acceso: "Cláusula 3",
        seguridadYMantenimiento: "Cláusula 5",
        peaje: "Cláusula 7",
        resolucionDeConflictos: "Cláusula 12",
      },
      modeloVersionId: v2.id,
    });
    expect(convenio.statusCode, convenio.body).toBe(201);
    const id = convenio.json().id;
    expect(convenio.json()).toMatchObject({ modeloVersion: "v2", ajuste: null });
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios).toEqual([]);
    const sinAjuste = (await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=false`)).json().convenios;
    expect(sinAjuste.map((c: { id: string }) => c.id)).toEqual([id]);

    // Una versión posterior aprobada sí obliga a ajustarlo (técnico 5.4.2.3).
    fijar("2026-08-03");
    const v3 = await crear(MODELO, "modelo-3");
    await presentar(MODELO, v3.id, "2026-08-03");
    fijar("2026-08-10");
    await aprobar(MODELO, v3.id, "2026-08-07");
    const aAjustar = (await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios;
    expect(aAjustar).toMatchObject([
      { id, ajuste: { firmadoCon: { id: v2.id, numero: 2 }, aprobado: { id: v3.id, numero: 3 } } },
    ]);
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}/${id}`)).json().ajuste).toMatchObject({
      aprobado: { id: v3.id },
    });
  });
});
