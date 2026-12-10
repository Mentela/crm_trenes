// Procedimiento de solicitud de acceso y convenio modelo versionados ante la AR, contra PostgreSQL real (ADR 0006) con
// `fastify.inject`: estados y una sola aprobada vigente, la versión con la que se tramita cada solicitud, el silencio
// de 15 días hábiles del modelo, los convenios a ajustar con su adenda, la lista de pendientes de la transición, la
// separación de funciones y la autorización por recurso.
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

const PROCEDIMIENTO = "/acceso/procedimiento/versiones";
const MODELO = "/acceso/convenio-modelo/versiones";
const PENDIENTES = "/acceso/pendientes-de-transicion";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";
const TRANSICION = "2026-06-10T15:00:00-03:00";

const { concesionarioA, concesionarioB, operadorNorte, subcontratista, concesionarioDelOperador, cnrt } = USUARIOS;

/** Usuario concesionario de otra concesión: su alcance no cubre la empresa de esta. */
const concesionarioAjeno: Usuario = {
  id: "u-otra-conc",
  nombre: "u-otra-conc",
  empresa: "otra-concesion",
  roles: ["concesionario"],
  alcance: { empresas: ["otra-concesion"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(ruta: string, titulo: string, usuario = concesionarioA) {
  const respuesta = await pedir(usuario, "POST", ruta, { titulo, referencia: `EX-2026-${titulo}` });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function presentar(ruta: string, id: string, presentadaEl: string) {
  const respuesta = await pedir(concesionarioA, "POST", `${ruta}/${id}/presentacion`, {
    presentadaEl,
    constancia: `Nota de presentación del ${presentadaEl}`,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

async function aprobar(ruta: string, id: string, aprobadaEl: string, usuario = concesionarioB) {
  const respuesta = await pedir(usuario, "POST", `${ruta}/${id}/aprobacion`, {
    aprobadaEl,
    acto: `Resolución AR del ${aprobadaEl}`,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(tipo: string, clave: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

const ids = (lista: { id: string }[]) => lista.map((v) => v.id);

async function solicitarYAprobar() {
  const solicitud = await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "Granos" });
  expect(solicitud.statusCode, solicitud.body).toBe(201);
  const aprobada = await pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.json().id}/aprobacion`);
  expect(aprobada.statusCode, aprobada.body).toBe(200);
  return aprobada.json();
}

const nuevoConvenio = (solicitudId: string, modeloVersionId: string, firmadoEl: string) => ({
  solicitudId,
  firmadoPorOperadorEl: firmadoEl,
  firmadoPorConcesionarioEl: firmadoEl,
  clausulas: {
    acceso: "Cláusula 3",
    seguridadYMantenimiento: "Cláusula 5",
    peaje: "Cláusula 7",
    resolucionDeConflictos: "Cláusula 12",
  },
  modeloVersionId,
});

beforeAll(async () => {
  entorno = await prepararEntorno();
  entorno.reloj.fijar(TRANSICION);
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

describe("lista de pendientes de la transición", () => {
  it("REQ-ACC-002: muestra el procedimiento y el modelo hasta su presentación y, desde la TdP sin ella, 1.000 UP por día", async () => {
    entorno.reloj.fijar(TRANSICION);
    const enTransicion = await pedir(concesionarioA, "GET", PENDIENTES);
    expect(enTransicion.statusCode, enTransicion.body).toBe(200);
    expect(enTransicion.json().pendientes).toMatchObject([
      { documento: "procedimiento", ultimaVersion: null, atraso: null },
      { documento: "convenio_modelo", ultimaVersion: null, atraso: null },
    ]);

    // Anexo IV 5.5: desde la TdP (1 de marzo de 2027) sin presentación, cada día empezado suma 1.000 UP.
    entorno.reloj.fijar("2027-03-05T10:00:00-03:00");
    const borrador = await crear(PROCEDIMIENTO, "borrador-tardio");
    const despuesDeLaTdP = (await pedir(concesionarioA, "GET", PENDIENTES)).json();
    expect(despuesDeLaTdP.pendientes).toEqual([
      {
        documento: "procedimiento",
        nombre: "Procedimiento de solicitud de acceso",
        fuente: expect.stringContaining("anexo IV 5.5"),
        ultimaVersion: { id: borrador.id, numero: 1, estado: "borrador" },
        atraso: { desde: "2027-03-01", dias: 5, upPorDia: 1000, exposicionUP: 5000 },
      },
      expect.objectContaining({
        documento: "convenio_modelo",
        atraso: { desde: "2027-03-01", dias: 5, upPorDia: 1000, exposicionUP: 5000 },
      }),
    ]);

    // Registrada la presentación del procedimiento, sale de la lista; el modelo sigue.
    await presentar(PROCEDIMIENTO, borrador.id, "2027-03-05");
    const conPresentacion = (await pedir(concesionarioA, "GET", PENDIENTES)).json();
    expect(conPresentacion.pendientes.map((p: { documento: string }) => p.documento)).toEqual(["convenio_modelo"]);
  });

  it("REQ-ACC-002: la lista es del concesionario: un operador o un subcontratista reciben 403", async () => {
    for (const usuario of [operadorNorte, subcontratista]) {
      expect((await pedir(usuario, "GET", PENDIENTES)).statusCode).toBe(403);
    }
    expect((await pedir(concesionarioAjeno, "GET", PENDIENTES)).json().pendientes).toEqual([]);
  });
});

describe("procedimiento de solicitud de acceso versionado", () => {
  it("REQ-ACC-002: pasa por borrador, presentado y aprobado con su constancia y su acto, audita y publica", async () => {
    entorno.reloj.fijar("2027-03-10T10:00:00-03:00");
    // La versión 1 quedó presentada en la prueba anterior; la aprueba la AR.
    const [v1] = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=presentada`)).json().versiones;
    expect(v1).toMatchObject({
      numero: 1,
      estado: "presentada",
      presentacion: { presentadaEl: "2027-03-05", constancia: "Nota de presentación del 2027-03-05" },
      aprobacion: null,
      silencio: null,
      vigente: false,
    });
    const aprobada = await aprobar(PROCEDIMIENTO, v1.id, "2027-03-09");
    expect(aprobada).toMatchObject({
      estado: "aprobada",
      aprobacion: { aprobadaEl: "2027-03-09", acto: "Resolución AR del 2027-03-09", aprobadaPor: "usuario:u-conc-b" },
      vigente: true,
      conservarHasta: "2087-02-28",
    });
    expect(await auditados(`acceso.procedimiento/${v1.id}`)).toMatchObject([
      { accion: "crear", actor: "usuario:u-conc-a" },
      { accion: "presentar", actor: "usuario:u-conc-a" },
      { accion: "aprobar", actor: "usuario:u-conc-b" },
    ]);
    expect(await eventos("acceso.version-presentada", "versionId", v1.id)).toMatchObject([
      { documento: "procedimiento", numero: 1, presentadaEl: "2027-03-05", silencioVenceEl: null, reemplazaA: [] },
    ]);
    expect(await eventos("acceso.version-aprobada", "versionId", v1.id)).toMatchObject([
      { documento: "procedimiento", aprobadaEl: "2027-03-09", reemplazaA: null },
    ]);
  });

  it("REQ-ACC-002: un cambio es una versión nueva que no rige hasta su aprobación; hay a lo sumo una aprobada vigente", async () => {
    entorno.reloj.fijar("2027-03-20T10:00:00-03:00");
    const [v1] = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=aprobada`)).json().versiones;
    const v2 = await crear(PROCEDIMIENTO, "segunda");
    expect(v2).toMatchObject({ numero: 2, estado: "borrador", vigente: false });
    expect((await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}/${v1.id}`)).json()).toMatchObject({ vigente: true });

    await presentar(PROCEDIMIENTO, v2.id, "2027-03-15");
    await aprobar(PROCEDIMIENTO, v2.id, "2027-03-19");
    const aprobadas = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=aprobada`)).json().versiones;
    expect(ids(aprobadas)).toEqual([v2.id]);
    const anterior = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}/${v1.id}`)).json();
    expect(anterior).toMatchObject({
      estado: "reemplazada",
      reemplazo: { reemplazadaPor: v2.id },
      aprobacion: { aprobadaEl: "2027-03-09" },
      vigente: false,
    });
    expect(await eventos("acceso.version-aprobada", "versionId", v2.id)).toMatchObject([{ reemplazaA: v1.id }]);

    // La base no deja que una versión reemplazada vuelva a regir.
    await expect(
      sql`update acceso.versiones set estado = 'aprobada', reemplazada_en = null, reemplazada_por = null
          where id = ${v1.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-ACC-002: cada solicitud guarda la versión del procedimiento con la que se tramitó", async () => {
    entorno.reloj.fijar("2027-03-21T10:00:00-03:00");
    const [vigente] = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=aprobada`)).json().versiones;
    const solicitud = await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "Granos" });
    expect(solicitud.statusCode, solicitud.body).toBe(201);
    expect(solicitud.json().procedimientoVersion).toEqual({ id: vigente.id, numero: vigente.numero });
    expect(await eventos("acceso.solicitud-recibida", "solicitudId", solicitud.json().id)).toMatchObject([
      { procedimientoVersionId: vigente.id },
    ]);

    const v3 = await crear(PROCEDIMIENTO, "tercera");
    await presentar(PROCEDIMIENTO, v3.id, "2027-03-21");
    await aprobar(PROCEDIMIENTO, v3.id, "2027-03-21");
    const posterior = (
      await pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "Granos" })
    ).json();
    expect(posterior.procedimientoVersion).toEqual({ id: v3.id, numero: 3 });
    // La anterior sigue con la versión con la que se tramitó.
    const leida = (await pedir(operadorNorte, "GET", `${SOLICITUDES}/${solicitud.json().id}`)).json();
    expect(leida.procedimientoVersion).toEqual({ id: vigente.id, numero: vigente.numero });
  });

  it("REQ-ACC-002: la presentación exige fecha y constancia; solo se presenta un borrador y solo se aprueba una presentada", async () => {
    entorno.reloj.fijar("2027-03-25T10:00:00-03:00");
    const borrador = await crear(PROCEDIMIENTO, "cuarta");
    const sinConstancia = await pedir(concesionarioA, "POST", `${PROCEDIMIENTO}/${borrador.id}/presentacion`, {
      presentadaEl: "2027-03-26",
      constancia: " ",
    });
    expect(sinConstancia.statusCode, sinConstancia.body).toBe(422);
    expect(campos(sinConstancia)).toEqual(["presentadaEl", "constancia"]);
    const aprobarBorrador = await pedir(concesionarioA, "POST", `${PROCEDIMIENTO}/${borrador.id}/aprobacion`, {
      aprobadaEl: "2027-03-25",
      acto: "Res. 1",
    });
    expect(aprobarBorrador.statusCode, aprobarBorrador.body).toBe(409);
    await presentar(PROCEDIMIENTO, borrador.id, "2027-03-24");
    const otraVez = await pedir(concesionarioA, "POST", `${PROCEDIMIENTO}/${borrador.id}/presentacion`, {
      presentadaEl: "2027-03-25",
      constancia: "Nota",
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);
    const antesDePresentar = await pedir(concesionarioA, "POST", `${PROCEDIMIENTO}/${borrador.id}/aprobacion`, {
      aprobadaEl: "2027-03-23",
      acto: "Res. 1",
    });
    expect(antesDePresentar.statusCode, antesDePresentar.body).toBe(422);
    expect(campos(antesDePresentar)).toEqual(["aprobadaEl"]);
    const sinTitulo = await pedir(concesionarioA, "POST", PROCEDIMIENTO, { titulo: " ", referencia: "EX" });
    expect(sinTitulo.statusCode, sinTitulo.body).toBe(422);
    expect(campos(sinTitulo)).toEqual(["titulo"]);
  });
});

describe("convenio modelo con silencio de 15 días hábiles", () => {
  let v1: { id: string };
  let v2: { id: string };
  let firmadoConV1: { id: string };

  it("REQ-ACC-003: presentar abre un reloj de 15 DH sin feriados nacionales; vencido sin respuesta queda «utilizable por silencio» con la fecha", async () => {
    entorno.reloj.fijar(TRANSICION);
    v1 = await crear(MODELO, "modelo-1");
    // Miércoles 10 de junio de 2026: sin el lunes 15 (Güemes) ni los fines de semana, el día 15 es el 2 de julio.
    const presentada = await presentar(MODELO, v1.id, "2026-06-10");
    expect(presentada).toMatchObject({
      estado: "presentada",
      silencio: { presentadaEl: "2026-06-10", venceEl: "2026-07-02", estado: "en_curso", utilizableDesde: null },
      vigente: false,
    });
    expect(await eventos("acceso.version-presentada", "versionId", v1.id)).toMatchObject([
      { documento: "convenio_modelo", silencioVenceEl: "2026-07-02" },
    ]);
    expect((await pedir(operadorNorte, "GET", `${MODELO}/${v1.id}`)).statusCode).toBe(404);

    entorno.reloj.fijar("2026-07-02T23:00:00-03:00");
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${v1.id}`)).json()).toMatchObject({
      silencio: { estado: "en_curso" },
      vigente: false,
    });

    entorno.reloj.fijar("2026-07-03T09:00:00-03:00");
    const utilizable = (await pedir(operadorNorte, "GET", `${MODELO}/${v1.id}`)).json();
    expect(utilizable).toMatchObject({
      estado: "presentada",
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-07-03" },
      vigente: true,
    });
    expect(ids((await pedir(operadorNorte, "GET", MODELO)).json().versiones)).toEqual([v1.id]);
  });

  it("REQ-ACC-005: el convenio solo se registra con una versión existente del convenio modelo", async () => {
    entorno.reloj.fijar(TRANSICION);
    const solicitud = await solicitarYAprobar();
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    const [procedimiento] = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=aprobada`)).json().versiones;
    for (const modeloVersionId of ["ver_00000000-0000-4000-8000-000000000000", procedimiento.id]) {
      const respuesta = await pedir(
        concesionarioA,
        "POST",
        CONVENIOS,
        nuevoConvenio(solicitud.id, modeloVersionId, "2026-07-05"),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(campos(respuesta)).toEqual(["modeloVersionId"]);
    }
    const respuesta = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(solicitud.id, v1.id, "2026-07-05"));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    firmadoConV1 = respuesta.json();
    expect(firmadoConV1).toMatchObject({ modeloVersionId: v1.id, modeloVersion: "v1", ajuste: null, adendas: [] });
    expect(await eventos("acceso.convenio-registrado", "convenioId", firmadoConV1.id)).toMatchObject([
      { modeloVersionId: v1.id, modeloVersion: "v1" },
    ]);
  });

  it("REQ-ACC-003: firmado con una versión no aprobada, queda «a ajustar» cuando se aprueba otra y sale listado con la diferencia hasta la adenda", async () => {
    entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
    v2 = await crear(MODELO, "modelo-2");
    const presentadaV2 = await presentar(MODELO, v2.id, "2026-07-10");
    expect(presentadaV2.silencio).toMatchObject({ estado: "en_curso" });
    // La presentación nueva reemplaza a la presentada pendiente, que sigue siendo un hecho: fue utilizable por silencio.
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${v1.id}`)).json()).toMatchObject({
      estado: "reemplazada",
      reemplazo: { reemplazadaPor: v2.id },
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-07-03" },
    });
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios).toEqual([]);

    entorno.reloj.fijar("2026-07-25T10:00:00-03:00");
    const aprobadaV2 = await aprobar(MODELO, v2.id, "2026-07-20");
    expect(aprobadaV2.silencio).toMatchObject({ estado: "aprobada_en_plazo", utilizableDesde: null });

    const aAjustar = (await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios;
    expect(aAjustar).toHaveLength(1);
    expect(aAjustar[0]).toMatchObject({
      id: firmadoConV1.id,
      ajuste: { firmadoCon: { id: v1.id, numero: 1 }, aprobado: { id: v2.id, numero: 2 } },
    });
    // El operador ve el suyo en el mismo listado.
    expect(ids((await pedir(operadorNorte, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios)).toEqual([
      firmadoConV1.id,
    ]);

    // Un convenio firmado con la versión aprobada no se ajusta.
    entorno.reloj.fijar("2026-07-20T10:00:00-03:00");
    const otra = await solicitarYAprobar();
    entorno.reloj.fijar("2026-07-25T10:00:00-03:00");
    const conV2 = await pedir(concesionarioA, "POST", CONVENIOS, nuevoConvenio(otra.id, v2.id, "2026-07-24"));
    expect(conV2.statusCode, conV2.body).toBe(201);
    expect(conV2.json().ajuste).toBeNull();
    expect(ids((await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=false`)).json().convenios)).toContain(
      conV2.json().id,
    );
  });

  it("REQ-ACC-003: la adenda al modelo aprobado saca al convenio del listado; la registra el concesionario y solo una vez", async () => {
    entorno.reloj.fijar("2026-07-25T10:00:00-03:00");
    const ruta = `${CONVENIOS}/${firmadoConV1.id}/adendas`;
    const delOperador = await pedir(operadorNorte, "POST", ruta, {
      modeloVersionId: v2.id,
      firmadaEl: "2026-07-22",
      referencia: "Adenda 1",
    });
    expect(delOperador.statusCode, delOperador.body).toBe(403);
    const ajena = await pedir(concesionarioAjeno, "POST", ruta, {
      modeloVersionId: v2.id,
      firmadaEl: "2026-07-22",
      referencia: "Adenda 1",
    });
    expect(ajena.statusCode, ajena.body).toBe(404);
    const aOtraVersion = await pedir(concesionarioA, "POST", ruta, {
      modeloVersionId: v1.id,
      firmadaEl: "2026-07-19",
      referencia: " ",
    });
    expect(aOtraVersion.statusCode, aOtraVersion.body).toBe(422);
    expect(campos(aOtraVersion)).toEqual(["modeloVersionId", "firmadaEl", "referencia"]);

    const respuesta = await pedir(concesionarioA, "POST", ruta, {
      modeloVersionId: v2.id,
      firmadaEl: "2026-07-22",
      referencia: "Adenda 1 al convenio de Cargas del Norte",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json()).toMatchObject({
      id: firmadoConV1.id,
      modeloVersionId: v1.id,
      ajuste: null,
      adendas: [
        {
          id: expect.stringMatching(/^ade_/),
          modeloVersionId: v2.id,
          firmadaEl: "2026-07-22",
          registradoPor: "usuario:u-conc-a",
        },
      ],
    });
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios).toEqual([]);
    expect(await auditados(`acceso.convenio/${firmadoConV1.id}`)).toMatchObject([
      { accion: "crear" },
      { accion: "ajustar", actor: "usuario:u-conc-a" },
    ]);
    expect(await eventos("acceso.adenda-registrada", "convenioId", firmadoConV1.id)).toMatchObject([
      { modeloVersionId: v2.id, firmadaEl: "2026-07-22", operadorEmpresaId: "cargas-norte", linea: "belgrano" },
    ]);
    const otraVez = await pedir(concesionarioA, "POST", ruta, {
      modeloVersionId: v2.id,
      firmadaEl: "2026-07-23",
      referencia: "Adenda 2",
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);
  });
});

describe("separación de funciones y autorización por recurso", () => {
  it("REQ-ACC-002: crear, presentar o aprobar una versión exige el rol concesionario: un operador o un subcontratista reciben 403", async () => {
    entorno.reloj.fijar("2027-03-25T10:00:00-03:00");
    const borrador = await crear(MODELO, "para-separacion");
    for (const usuario of [operadorNorte, subcontratista]) {
      for (const ruta of [PROCEDIMIENTO, MODELO]) {
        const alta = await pedir(usuario, "POST", ruta, { titulo: "Propio", referencia: "EX" });
        expect(alta.statusCode, `${usuario.id} ${ruta}: ${alta.body}`).toBe(403);
      }
      const presentacion = await pedir(usuario, "POST", `${MODELO}/${borrador.id}/presentacion`, {
        presentadaEl: "2027-03-25",
        constancia: "Nota",
      });
      expect(presentacion.statusCode, presentacion.body).toBe(403);
      const aprobacion = await pedir(usuario, "POST", `${MODELO}/${borrador.id}/aprobacion`, {
        aprobadaEl: "2027-03-25",
        acto: "Res.",
      });
      expect(aprobacion.statusCode, aprobacion.body).toBe(403);
    }
    // Un usuario concesionario de la empresa de un operador tampoco escribe los textos de la concesión.
    const delOperador = await pedir(concesionarioDelOperador, "POST", MODELO, { titulo: "Propio", referencia: "EX" });
    expect(delOperador.statusCode, delOperador.body).toBe(403);
    // La CNRT lee pero no escribe.
    expect((await pedir(cnrt, "POST", MODELO, { titulo: "Propio", referencia: "EX" })).statusCode).toBe(403);
    expect((await pedir(null, "GET", MODELO)).statusCode).toBe(401);
  });

  it("REQ-ACC-002: un operador lee la versión aprobada vigente y recibe 404 en un borrador o una presentada", async () => {
    const vigentes = (await pedir(operadorNorte, "GET", PROCEDIMIENTO)).json().versiones;
    expect(vigentes.map((v: { estado: string }) => v.estado)).toEqual(["aprobada"]);
    const [vigente] = vigentes;
    expect((await pedir(operadorNorte, "GET", `${PROCEDIMIENTO}/${vigente.id}`)).statusCode).toBe(200);
    const todas = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?limite=200`)).json().versiones;
    expect(todas.length).toBeGreaterThan(1);
    for (const otra of todas.filter((v: { id: string }) => v.id !== vigente.id)) {
      expect((await pedir(operadorNorte, "GET", `${PROCEDIMIENTO}/${otra.id}`)).statusCode, otra.estado).toBe(404);
    }
    // Una versión del modelo no se lee por la ruta del procedimiento.
    const [modelo] = (await pedir(concesionarioA, "GET", MODELO)).json().versiones;
    expect((await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}/${modelo.id}`)).statusCode).toBe(404);
  });

  it("REQ-ACC-002: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión", async () => {
    const borrador = (await pedir(concesionarioA, "GET", `${MODELO}?estado=borrador`)).json().versiones[0];
    const presentada = (await pedir(concesionarioA, "GET", `${PROCEDIMIENTO}?estado=presentada`)).json().versiones[0];
    for (const ajeno of [concesionarioAjeno, subcontratista]) {
      for (const ruta of [PROCEDIMIENTO, MODELO]) {
        const listado = (await pedir(ajeno, "GET", ruta)).json().versiones;
        expect(
          listado.every((v: { vigente: boolean }) => v.vigente),
          `${ajeno.id} ${ruta}`,
        ).toBe(true);
      }
      expect((await pedir(ajeno, "GET", `${MODELO}/${borrador.id}`)).statusCode).toBe(404);
      expect((await pedir(ajeno, "GET", `${PROCEDIMIENTO}/${presentada.id}`)).statusCode).toBe(404);
    }
    const presentar = await pedir(concesionarioAjeno, "POST", `${MODELO}/${borrador.id}/presentacion`, {
      presentadaEl: "2027-03-25",
      constancia: "Nota",
    });
    expect(presentar.statusCode, presentar.body).toBe(404);
    const aprobarAjena = await pedir(concesionarioAjeno, "POST", `${PROCEDIMIENTO}/${presentada.id}/aprobacion`, {
      aprobadaEl: "2027-03-25",
      acto: "Res.",
    });
    expect(aprobarAjena.statusCode, aprobarAjena.body).toBe(404);
    // La versión no cambió.
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${borrador.id}`)).json().estado).toBe("borrador");
  });
});
