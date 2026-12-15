// Reclamos de la AC calificados contra la línea de base de los dos primeros años (REQ-BIE-007; contrato 9.6.7, técnico
// 26.2.6) contra PostgreSQL real (ADR 0006), con `fastify.inject`: dentro de los 2 años desde la TdP, sobre un bien sin
// deterioro respecto del inventario inicial congelado, el reclamo queda no sancionable con la cita del 9.6.7.
// Autorización por recurso (contrato 7.2.10.2): la empresa del usuario, el alcance sobre el bien y sobre la ubicación
// nueva al editar, el listado filtrado en SQL y 404 para lo ajeno. Auditoría y outbox. T1-175 (ADR 0017, A + D): el
// escudo del 9.6.7 pide el acta de constatación de la AC adjunta con su huella y confirmada por otra persona, así que el
// entorno lleva el almacén real de `@crm/archivos/pruebas`.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;
let almacen: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

beforeAll(async () => {
  almacen = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { almacen: almacen.almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await almacen?.detener();
});

const DIA = 24 * 60 * 60 * 1000;
const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const INFORMES = "/bienes/informes-conjuntos";
const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";
const RECLAMOS = "/bienes/reclamos";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const bien = (cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) =>
  crear(
    INVENTARIO,
    {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
      ...cambios,
    },
    usuario,
  );

const relevar = (bienId: string) =>
  crear(RELEVAMIENTOS, {
    bienId,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });

const reclamo = (bienId: string, cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) =>
  pedir(usuario, "POST", RECLAMOS, {
    bienId,
    fecha: "2027-03-10",
    referencia: "Nota CNRT GI 12/2027",
    descripcion: "Durmientes en mal estado en el andén",
    ...cambios,
  });

async function reclamoCreado(bienId: string, cambios: Record<string, unknown> = {}, usuario?: Usuario) {
  const respuesta = await reclamo(bienId, cambios, usuario);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

let actas = 0;

/**
 * T1-175 (ADR 0017, A + D): adjunta el acta de constatación de la AC (un PDF distinto cada vez) con el estado que figura
 * en ella, la carga el concesionario y la confirma otra persona (su colega). Devuelve el reclamo confirmado.
 */
async function conActaConfirmada(reclamoId: string, estadoConstatado: string, fechaDeConstatacion: string) {
  const pdf = Buffer.from(`%PDF-1.7\nActa de constatación CNRT N.º ${++actas}\n%%EOF\n`).toString("base64");
  const adjunta = await pedir(USUARIOS.concesionario, "POST", `${RECLAMOS}/${reclamoId}/constatacion`, {
    estadoConstatado,
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion,
    archivo: { tipo: "application/pdf", contenido: pdf },
  });
  expect(adjunta.statusCode, adjunta.body).toBe(201);
  expect(adjunta.json().evaluacion.calificacion).not.toBe("no_sancionable");
  const confirmada = await pedir(USUARIOS.colega, "POST", `${RECLAMOS}/${reclamoId}/constatacion/confirmacion`);
  expect(confirmada.statusCode, confirmada.body).toBe(201);
  return confirmada.json();
}

describe("reclamos de la AC en la línea de base de Belgrano", () => {
  let estacion: string;
  let galpon: string;
  let incorporado: string;
  let inventarioId: string;

  beforeAll(async () => {
    estacion = (await bien({ estado: "regular" })).id;
    galpon = (
      await bien({ tipo: "instalacion", descripcion: "Galpón de cargas", ramal: "c14", km: 120, estado: "bueno" })
    ).id;
    // Un bien que no es transferido no entra al inventario inicial.
    incorporado = (await bien({ clase: "incorporado", descripcion: "Garita nueva", km: 30, estado: "bueno" })).id;
    await relevar(estacion);
    await relevar(galpon);
    const cierre = await pedir(USUARIOS.reservado, "POST", INFORMES, {
      linea: "belgrano",
      motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)",
    });
    expect(cierre.statusCode, cierre.body).toBe(201);
    inventarioId = (
      await crear(INVENTARIOS_INICIALES, {
        linea: "belgrano",
        fechaDelActa: "2027-03-10",
        referenciaDelActa: "Acta de TdP Belgrano N.º 1",
        firmas: [
          { parte: "concesionario", firmante: "Juan Gómez", representacion: "Apoderado", fecha: "2027-03-10" },
          { parte: "concedente", firmante: "Laura Díaz", representacion: "Ministerio", fecha: "2027-03-10" },
          { parte: "bcyl", firmante: "Pedro Ruiz", representacion: "Gerente de BCyL", fecha: "2027-03-10" },
        ],
      })
    ).id;
  });

  it("REQ-BIE-007: un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda no sancionable con la cita del 9.6.7", async () => {
    // La empresa es la del usuario: un `empresaId` en el cuerpo se descarta. T1-175 (ADR 0017, A + D): el estado
    // constatado del alta no alcanza (pendiente de constatación); el escudo pide el acta de constatación de la AC
    // adjunta con su huella y el estado que figura en ella, confirmada por otra persona.
    const alta = await reclamoCreado(estacion, { empresaId: "otra-concesionaria", estadoConstatado: "regular" });
    expect(alta.evaluacion).toMatchObject({ calificacion: "pendiente_de_constatacion", noSancionable: false });
    const creado = await conActaConfirmada(alta.id, "regular", "2027-03-10");
    expect(creado).toMatchObject({
      bienId: estacion,
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      fecha: "2027-03-10",
      version: 1,
      registradoPor: "usuario:u-concesionario",
      evaluacion: {
        calificacion: "no_sancionable",
        noSancionable: true,
        cita: expect.stringContaining("Contrato 9.6.7"),
        inventarioInicialId: inventarioId,
        fechaDelActa: "2027-03-10",
        inicial: { existencia: "verificada", estado: "regular" },
        estadoAlReclamo: "regular",
        constatacion: { apoyo: "acta_confirmada", huellaDelActa: creado.constatacion.archivo.huella },
      },
      constatacion: {
        estadoConstatado: "regular",
        cargadaPor: "usuario:u-concesionario",
        confirmacion: { confirmadaPor: "usuario:u-colega" },
      },
    });
    const leido = await pedir(USUARIOS.cnrt, "GET", `${RECLAMOS}/${creado.id}`);
    expect(leido.statusCode).toBe(200);
    expect(leido.json()).toEqual(creado);

    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.reclamo-registrado'`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([
      {
        datos: expect.objectContaining({
          reclamoId: creado.id,
          calificacion: "pendiente_de_constatacion",
          ramal: "c3",
        }),
      },
    ]);
    const { rows: confirmados } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.constatacion-del-reclamo-confirmada'`.execute(
      entorno.dbAdmin,
    );
    expect(confirmados).toEqual([
      { datos: expect.objectContaining({ reclamoId: creado.id, calificacion: "no_sancionable", ramal: "c3" }) },
    ]);
    const { rows: auditoria } = await sql<{ accion: string }>`
      select accion from auditoria.registro where recurso = ${`bienes.reclamo/${creado.id}`}
       order by secuencia`.execute(entorno.dbAdmin);
    expect(auditoria).toEqual([
      { accion: "crear" },
      { accion: "adjuntar-constatacion" },
      { accion: "confirmar-constatacion" },
    ]);
  });

  it("REQ-BIE-007: con deterioro respecto del inicio el reclamo no queda no sancionable; antes del deterioro, sí", async () => {
    entorno.reloj.avanzar(DIA); // 2027-03-11
    const cambio = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${galpon}`, {
      version: 1,
      estado: "malo",
    });
    expect(cambio.statusCode, cambio.body).toBe(200);
    expect((await reclamoCreado(galpon, { fecha: "2027-03-11" })).evaluacion).toMatchObject({
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
      cita: expect.stringContaining("9.6.7"),
      inicial: { estado: "bueno" },
      estadoAlReclamo: "malo",
    });
    // T1-175: el escudo, con el acta de constatación adjunta y confirmada por otra persona.
    const antesDelDeterioro = await reclamoCreado(galpon, { fecha: "2027-03-10" });
    expect((await conActaConfirmada(antesDelDeterioro.id, "bueno", "2027-03-10")).evaluacion).toMatchObject({
      calificacion: "no_sancionable",
      estadoAlReclamo: "bueno",
    });
    // Un bien que no está en el inventario inicial no tiene línea de base: no queda no sancionable.
    expect((await reclamoCreado(incorporado)).evaluacion).toMatchObject({
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      inventarioInicialId: null,
    });
  });

  it("REQ-BIE-007: el reclamo exige la fecha no futura, la referencia y qué reclama, y el bien dentro del alcance", async () => {
    const invalido = await reclamo(estacion, { fecha: "2027-04-01", referencia: " ", descripcion: null });
    expect(invalido.statusCode).toBe(422);
    expect(invalido.json()).toMatchObject({ codigo: "reclamo-invalido" });
    expect(invalido.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "fecha",
      "referencia",
      "descripcion",
    ]);
    // Un bien de otra empresa o de un ramal fuera del alcance es como si no existiera.
    expect((await reclamo(estacion, {}, USUARIOS.otraEmpresa)).statusCode).toBe(404);
    expect((await reclamo(galpon, {}, USUARIOS.subcontratistaC3)).statusCode).toBe(404);
    expect((await reclamo("bie_00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
  });

  it("REQ-BIE-007: en una edición la empresa no cambia, la versión vieja es 409 y mover el reclamo a un ramal fuera del alcance se rechaza", async () => {
    const delSubcontratista = await reclamoCreado(estacion, { fecha: "2027-03-11" }, USUARIOS.subcontratistaC3);
    expect(delSubcontratista).toMatchObject({ ramal: "c3", registradoPor: "usuario:u-sub-c3" });
    const url = `${RECLAMOS}/${delSubcontratista.id}`;

    // Al C-14 no llega: el bien nuevo está fuera de su alcance, y el reclamo queda como estaba.
    const fuera = await pedir(USUARIOS.subcontratistaC3, "PATCH", url, { version: 1, bienId: galpon });
    expect(fuera.statusCode).toBe(404);
    expect(fuera.json()).toMatchObject({ codigo: "no-encontrado" });
    expect((await pedir(USUARIOS.concesionario, "GET", url)).json()).toMatchObject({ version: 1, ramal: "c3" });

    const corregido = await pedir(USUARIOS.subcontratistaC3, "PATCH", url, {
      version: 1,
      descripcion: "Durmientes y bulones",
      empresaId: "otra-concesionaria",
    });
    expect(corregido.statusCode, corregido.body).toBe(200);
    expect(corregido.json()).toMatchObject({
      version: 2,
      descripcion: "Durmientes y bulones",
      empresaId: "concesionaria",
    });
    expect((await pedir(USUARIOS.subcontratistaC3, "PATCH", url, { version: 1, descripcion: "Otra" })).statusCode).toBe(
      409,
    );

    // Quien ve toda la línea sí lo mueve: toma la línea y el ramal del bien nuevo y se vuelve a calificar.
    const movido = await pedir(USUARIOS.concesionario, "PATCH", url, { version: 2, bienId: galpon });
    expect(movido.statusCode, movido.body).toBe(200);
    expect(movido.json()).toMatchObject({
      bienId: galpon,
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c14",
      version: 3,
      evaluacion: { calificacion: "deterioro_respecto_del_inicio", estadoAlReclamo: "malo" },
    });
    // Ahora está en el C-14: el subcontratista del C-3 ya no lo ve.
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", url)).statusCode).toBe(404);
    const { rows } = await sql<{ tipo: string; cambios: string[] }>`
      select tipo, datos -> 'cambios' as cambios from eventos.outbox
       where tipo = 'bienes.reclamo-modificado' and datos ->> 'reclamoId' = ${delSubcontratista.id}
       order by (datos ->> 'version')::int`.execute(entorno.dbAdmin);
    expect(rows.map((r) => r.cambios)).toEqual([["descripcion"], ["bienId"]]);
  });

  it("REQ-BIE-007: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer o modificar un reclamo", async () => {
    const propio = await bien({ clase: "incorporado", descripcion: "Garita propia" }, USUARIOS.otraEmpresa);
    const suyo = await reclamoCreado(propio.id, {}, USUARIOS.otraEmpresa);
    const ajenos = (await pedir(USUARIOS.concesionario, "GET", RECLAMOS)).json();
    expect(ajenos.reclamos.length).toBeGreaterThan(0);
    expect(ajenos.reclamos.every((r: { empresaId: string }) => r.empresaId === "concesionaria")).toBe(true);

    const lista = await pedir(USUARIOS.otraEmpresa, "GET", RECLAMOS);
    expect(lista.statusCode).toBe(200);
    expect(lista.json()).toEqual({ reclamos: [suyo], siguiente: null });
    const unoAjeno = ajenos.reclamos[0];
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${RECLAMOS}/${unoAjeno.id}`)).statusCode).toBe(404);
    const modificar = await pedir(USUARIOS.otraEmpresa, "PATCH", `${RECLAMOS}/${unoAjeno.id}`, {
      version: unoAjeno.version,
      descripcion: "Pisado",
    });
    expect(modificar.statusCode).toBe(404);
    // Tampoco puede llevar el suyo a un bien ajeno.
    expect(
      (await pedir(USUARIOS.otraEmpresa, "PATCH", `${RECLAMOS}/${suyo.id}`, { version: 1, bienId: estacion }))
        .statusCode,
    ).toBe(404);

    // El subcontratista del C-3 ve solo los del C-3; el listado pagina por id.
    const delC3 = (await pedir(USUARIOS.subcontratistaC3, "GET", RECLAMOS)).json();
    expect(delC3.reclamos.length).toBeGreaterThan(0);
    expect(delC3.reclamos.every((r: { ramal: string }) => r.ramal === "c3")).toBe(true);
    const primera = (await pedir(USUARIOS.concesionario, "GET", `${RECLAMOS}?limite=1`)).json();
    expect(primera.reclamos).toHaveLength(1);
    expect(primera.siguiente).toBe(primera.reclamos[0].id);
    const porBien = (await pedir(USUARIOS.concesionario, "GET", `${RECLAMOS}?bienId=${incorporado}`)).json();
    expect(porBien.reclamos.map((r: { bienId: string }) => r.bienId)).toEqual([incorporado]);
  });

  it("REQ-BIE-007: pasados los 2 años desde la TdP el reclamo queda fuera de la línea de base", async () => {
    entorno.reloj.avanzar(735 * DIA); // 2029-03-16
    // T1-175: el escudo, con el acta de constatación adjunta y confirmada por otra persona.
    const ultimoDia = await reclamoCreado(estacion, { fecha: "2029-03-09" });
    expect((await conActaConfirmada(ultimoDia.id, "regular", "2029-03-09")).evaluacion).toMatchObject({
      calificacion: "no_sancionable",
    });
    expect((await reclamoCreado(estacion, { fecha: "2029-03-10" })).evaluacion).toMatchObject({
      calificacion: "fuera_de_la_linea_de_base",
      noSancionable: false,
      cita: null,
    });
  });

  it("REQ-BIE-007: el reclamo lleva el estado que constata la AC y, si es peor que el inicial, no queda no sancionable aunque el maestro no cambió", async () => {
    // La estación sigue «regular» en el maestro desde el congelamiento; la AC la constata en «malo».
    const constatado = await reclamoCreado(estacion, { estadoConstatado: "malo" });
    expect(constatado).toMatchObject({
      estadoConstatado: "malo",
      evaluacion: {
        calificacion: "deterioro_respecto_del_inicio",
        noSancionable: false,
        inicial: { estado: "regular" },
        estadoAlReclamo: "regular",
      },
    });
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox
       where tipo = 'bienes.reclamo-registrado' and datos ->> 'reclamoId' = ${constatado.id}`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([
      { datos: expect.objectContaining({ estadoConstatado: "malo", calificacion: "deterioro_respecto_del_inicio" }) },
    ]);
    // Sin constatación, la evaluación avisa que sale solo del estado que cargó el concesionario.
    expect((await reclamoCreado(estacion)).evaluacion.detalle).toContain("sin estado constatado por la AC");
    const invalido = await reclamo(estacion, { estadoConstatado: "pesimo" });
    expect(invalido.statusCode).toBe(422);
    expect(invalido.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["estadoConstatado"]);
  });

  it("REQ-BIE-007: la fecha, la referencia y el estado constatado son datos de la AC y no se editan: moverlos cambiaría la calificación", async () => {
    const creado = await reclamoCreado(galpon, { fecha: "2027-03-11", estadoConstatado: "malo" });
    expect(creado.evaluacion.calificacion).toBe("deterioro_respecto_del_inicio");
    const url = `${RECLAMOS}/${creado.id}`;
    for (const cambio of [{ fecha: "2027-03-10" }, { referencia: "Otra nota" }, { estadoConstatado: "bueno" }]) {
      const respuesta = await pedir(USUARIOS.concesionario, "PATCH", url, { version: 1, ...cambio });
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    }
    // Mandar el mismo valor no es un cambio; la descripción sí se corrige.
    const corregido = await pedir(USUARIOS.concesionario, "PATCH", url, {
      version: 1,
      fecha: "2027-03-11",
      descripcion: "Techo del galpón con filtraciones",
    });
    expect(corregido.statusCode, corregido.body).toBe(200);
    expect(corregido.json()).toMatchObject({
      version: 2,
      fecha: "2027-03-11",
      referencia: "Nota CNRT GI 12/2027",
      estadoConstatado: "malo",
      evaluacion: { calificacion: "deterioro_respecto_del_inicio" },
    });
  });

  it("REQ-BIE-007: un reclamo con el estado constatado por la AC no cambia de bien: la constatación es de ese bien y moverlo cambiaría la línea de base", async () => {
    // El galpón empezó «bueno» y la AC lo constató «malo»; la garita no está en el inventario inicial.
    const creado = await reclamoCreado(galpon, { fecha: "2027-03-12", estadoConstatado: "malo" });
    expect(creado.evaluacion.calificacion).toBe("deterioro_respecto_del_inicio");
    const url = `${RECLAMOS}/${creado.id}`;
    for (const bienId of [incorporado, estacion]) {
      const respuesta = await pedir(USUARIOS.concesionario, "PATCH", url, { version: 1, bienId });
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "reclamo-inmutable", errores: [{ campo: "bienId" }] });
    }
    // Mandar el mismo bien no es un cambio, y el reclamo queda donde la AC lo constató.
    const igual = await pedir(USUARIOS.concesionario, "PATCH", url, { version: 1, bienId: galpon });
    expect(igual.statusCode, igual.body).toBe(200);
    expect((await pedir(USUARIOS.concesionario, "GET", url)).json()).toMatchObject({
      bienId: galpon,
      version: 1,
      estadoConstatado: "malo",
      evaluacion: { calificacion: "deterioro_respecto_del_inicio" },
    });
  });

  it("REQ-BIE-007: sin estado constatado por la AC, el reclamo sobre un bien sin deterioro en el maestro queda pendiente de constatación, no no sancionable", async () => {
    const pendiente = await reclamoCreado(estacion);
    expect(pendiente).toMatchObject({
      estadoConstatado: null,
      evaluacion: {
        calificacion: "pendiente_de_constatacion",
        noSancionable: false,
        cita: expect.stringContaining("Contrato 9.6.7"),
        inicial: { existencia: "verificada", estado: "regular" },
        estadoAlReclamo: "regular",
        detalle: expect.stringContaining("sin estado constatado por la AC"),
      },
    });
    expect((await pedir(USUARIOS.cnrt, "GET", `${RECLAMOS}/${pendiente.id}`)).json()).toEqual(pendiente);
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox
       where tipo = 'bienes.reclamo-registrado' and datos ->> 'reclamoId' = ${pendiente.id}`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([{ datos: expect.objectContaining({ calificacion: "pendiente_de_constatacion" }) }]);
    // La OpenAPI publica la calificación nueva.
    expect(JSON.stringify(entorno.app.swagger())).toContain("pendiente_de_constatacion");
  });
});
