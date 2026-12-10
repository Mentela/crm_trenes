// Inspecciones y monitoreo ambiental y social (REQ-AMB-009), desvíos y acciones correctivas con verificación de eficacia
// (REQ-AMB-013): alta con evidencias con huella, desvío del «no conforme», ciclo de la acción (implementada con
// evidencia, cerrada con verificación eficaz, reabierta si no lo fue), alerta de la acción vencida sin implementar y
// autorización por recurso. Contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con `fastify.inject`. Cada escenario usa
// su propia empresa para no depender de lo que cargan los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { ACCION_CORRECTIVA_VENCIDA, crearTareasDeAmbiente } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de la TdP (1/3/2027) y de las inspecciones de los escenarios. */
const HOY = "2027-05-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const INSPECCIONES = "/ambiente/inspecciones";
const DESVIOS = "/ambiente/desvios";
const ACCIONES = "/ambiente/acciones-correctivas";
const LEGAJOS = "/ambiente/legajos";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const foto = () => {
  const bytes = jpegConExif({
    fechaHora: "2027:04:10 10:30:00",
    posicion: { lat: -26.75, lon: -65.2 },
    relleno: ++semilla,
  });
  return { bytes, cuerpo: { tipo: "image/jpeg", contenido: enBase64(bytes) } };
};

const acta = () => {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% acta ${++semilla}\n%%EOF\n`);
  return { bytes, cuerpo: { tipo: "application/pdf", descripcion: "Acta de inspección", contenido: enBase64(bytes) } };
};

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>, estado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

const nuevaInspeccion = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  sitio: "traza",
  realizadaEl: "2027-04-10",
  responsable: "Inspección ambiental de la línea",
  ambito: "obra",
  aspecto: "residuos",
  resultado: "conforme",
  evidencias: [foto().cuerpo],
  ...cambios,
});

const noConforme = (cambios: Record<string, unknown> = {}) =>
  nuevaInspeccion({ resultado: "no_conforme", observaciones: "Residuos fuera del contenedor", ...cambios });

const inspeccionar = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, INSPECCIONES, nuevaInspeccion(cambios));

/** Una inspección «no conforme» y el desvío que abre. */
async function desvio(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const inspeccion = await crear(usuario, INSPECCIONES, noConforme(cambios));
  return { inspeccion, desvio: (await pedir(usuario, "GET", `${DESVIOS}/${inspeccion.desvioId}`)).json() };
}

const nuevaAccion = (desvioId: string, cambios: Record<string, unknown> = {}) => ({
  desvioId,
  analisisDeCausa: "Faltan contenedores en el frente de obra",
  descripcion: "Sumar contenedores y capacitar a la cuadrilla",
  responsable: "Jefatura de obra",
  fechaImplementacion: "2027-05-20",
  ...cambios,
});

async function accion(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const { desvio: origen } = await desvio(usuario);
  return crear(usuario, ACCIONES, nuevaAccion(origen.id, cambios));
}

async function eventos(tipo: string, campo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${campo} = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: Record<string, unknown> }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

/** Corre la tarea programada como el worker: un Kysely sin tipos de tablas sobre el mismo pool, a la hora dada. */
async function correrAlerta(ahora: string) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, reloj: relojFijo(ahora) }).find(
    (t) => t.nombre === ACCION_CORRECTIVA_VENCIDA,
  );
  if (!tarea) throw new Error(`falta la tarea ${ACCION_CORRECTIVA_VENCIDA}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

const ids = (lista: { id: string }[]) => lista.map((x) => x.id);

describe("inspecciones y monitoreo", () => {
  it("REQ-AMB-009: cada inspección registra fecha, responsable, ubicación, ámbito, aspecto del catálogo, resultado y evidencias con huella", async () => {
    const usuario = concesionarioDe("inspecciona-sa");
    const imagen = foto();
    const documento = acta();
    const respuesta = await pedir(
      usuario,
      "POST",
      INSPECCIONES,
      nuevaInspeccion({
        empresaId: "otra",
        sitio: "obrador",
        sitioNombre: "Obrador km 2",
        ambito: "mantenimiento",
        evidencias: [imagen.cuerpo, documento.cuerpo],
      }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const inspeccion = respuesta.json();
    expect(respuesta.headers.location).toBe(`${INSPECCIONES}/${inspeccion.id}`);
    expect(inspeccion).toMatchObject({
      id: expect.stringMatching(/^ins_/),
      empresaId: "inspecciona-sa",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      sitio: "obrador",
      sitioNombre: "Obrador km 2",
      realizadaEl: "2027-04-10",
      responsable: "Inspección ambiental de la línea",
      ambito: "mantenimiento",
      catalogoVersion: 1,
      aspecto: "residuos",
      aspectoNombre: "Residuos",
      resultado: "conforme",
      observaciones: null,
      legajoId: null,
      contratista: null,
      desvioId: null,
      conservarHasta: "2087-02-28",
      version: 1,
      evidencias: [
        {
          id: expect.stringMatching(/^evi_/),
          huella: sha256(imagen.bytes),
          tipo: "image/jpeg",
          clave: expect.stringMatching(new RegExp(`^ambiente/inspecciones/${inspeccion.id}/evi_.*\\.jpg$`)),
        },
        { descripcion: "Acta de inspección", huella: sha256(documento.bytes), tipo: "application/pdf" },
      ],
    });
    const guardado = await entorno.dependencias.almacen.leer({
      clave: inspeccion.evidencias[0].clave,
      version: inspeccion.evidencias[0].version,
    });
    expect(sha256(guardado.contenido)).toBe(sha256(imagen.bytes));
    expect((await pedir(usuario, "GET", `${INSPECCIONES}/${inspeccion.id}`)).json()).toEqual(inspeccion);

    const [auditado] = await auditados(`ambiente.inspeccion/${inspeccion.id}`);
    expect(auditado).toMatchObject({ accion: "crear", actor: "usuario:u-inspecciona-sa" });
    // El responsable puede ser una persona: no viaja en el evento.
    expect(await eventos("ambiente.inspeccion-ambiental-registrada", "inspeccionId", inspeccion.id)).toEqual([
      {
        inspeccionId: inspeccion.id,
        empresaId: "inspecciona-sa",
        linea: "belgrano",
        ramal: "c3",
        km: 2.5,
        sitio: "obrador",
        sitioNombre: "Obrador km 2",
        realizadaEl: "2027-04-10",
        ambito: "mantenimiento",
        catalogoVersion: 1,
        aspecto: "residuos",
        resultado: "conforme",
        observaciones: null,
        legajoId: null,
        desvioId: null,
        evidencias: [
          { evidenciaId: inspeccion.evidencias[0].id, huella: sha256(imagen.bytes) },
          { evidenciaId: inspeccion.evidencias[1].id, huella: sha256(documento.bytes) },
        ],
        conservarHasta: "2087-02-28",
      },
    ]);
  });

  it("REQ-AMB-009: el aspecto sale del catálogo versionado vigente a la fecha; sin evidencias, fuera del eje o en una obra sin nombre no entra", async () => {
    const usuario = concesionarioDe("catalogo-sa");
    const catalogo = await pedir(usuario, "GET", `${INSPECCIONES}/aspectos`);
    expect(catalogo.statusCode, catalogo.body).toBe(200);
    expect(catalogo.json()).toMatchObject({ catalogoVersion: 1 });
    expect(catalogo.json().aspectos.map((a: { codigo: string }) => a.codigo)).toEqual([
      "residuos",
      "derrames",
      "emisiones",
      "ruido",
      "agua",
      "suelo",
      "fauna_y_flora",
      "comunidad",
      "higiene_y_seguridad",
    ]);

    const fuera = await pedir(usuario, "POST", INSPECCIONES, nuevaInspeccion({ aspecto: "olores" }));
    expect(fuera.statusCode).toBe(422);
    expect(fuera.json()).toMatchObject({ codigo: "inspeccion-invalida", errores: [{ campo: "aspecto" }] });
    const incompleta = await pedir(
      usuario,
      "POST",
      INSPECCIONES,
      noConforme({ sitio: "obra", observaciones: " ", evidencias: [], realizadaEl: "2027-05-11" }),
    );
    expect(incompleta.statusCode).toBe(422);
    expect(incompleta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "realizadaEl",
      "sitioNombre",
      "observaciones",
      "evidencias",
    ]);
    const km = await pedir(usuario, "POST", INSPECCIONES, nuevaInspeccion({ km: 40 }));
    expect(km.statusCode).toBe(422);
    expect(km.json()).toMatchObject({ errores: [{ campo: "km" }] });
    const ramal = await pedir(usuario, "POST", INSPECCIONES, nuevaInspeccion({ linea: "urquiza" }));
    expect(ramal.statusCode).toBe(422);
    const sinResultado = await pedir(usuario, "POST", INSPECCIONES, nuevaInspeccion({ resultado: undefined }));
    expect(sinResultado.statusCode).toBe(400);
    const listado = (await pedir(usuario, "GET", INSPECCIONES)).json();
    expect(listado.inspecciones).toEqual([]);
  });

  it("REQ-AMB-009: la inspección de una obra queda como evento para su libro de obra", async () => {
    const usuario = concesionarioDe("libro-de-obra-sa");
    const inspeccion = await inspeccionar(usuario, { sitio: "obra", sitioNombre: "Renovación de vía c3" });
    expect(await eventos("ambiente.inspeccion-ambiental-registrada", "inspeccionId", inspeccion.id)).toEqual([
      expect.objectContaining({ sitio: "obra", sitioNombre: "Renovación de vía c3", ambito: "obra" }),
    ]);
  });

  it("REQ-AMB-009: las inspecciones se filtran por contratista (legajo ambiental), por resultado y por fecha", async () => {
    const usuario = concesionarioDe("contratistas-sa");
    const legajo = await crear(usuario, LEGAJOS, {
      razonSocial: "Vía Norte SA",
      cuit: "30-71234567-1",
      tipo: "contratista",
      linea: "belgrano",
      ramal: "c3",
    });
    const otro = await crear(usuario, LEGAJOS, {
      razonSocial: "Durmientes SRL",
      cuit: "20-12345678-6",
      tipo: "proveedor",
    });
    const delContratista = await inspeccionar(usuario, { legajoId: legajo.id });
    const noConformeDelContratista = await crear(
      usuario,
      INSPECCIONES,
      noConforme({ legajoId: legajo.id, realizadaEl: "2027-05-02" }),
    );
    const delOtro = await inspeccionar(usuario, { legajoId: otro.id });
    const sinContratista = await inspeccionar(usuario);
    expect(delContratista).toMatchObject({
      legajoId: legajo.id,
      contratista: { razonSocial: "Vía Norte SA", cuit: "30712345671", tipo: "contratista" },
    });

    const porContratista = (await pedir(usuario, "GET", `${INSPECCIONES}?legajoId=${legajo.id}`)).json();
    expect(ids(porContratista.inspecciones).sort()).toEqual([delContratista.id, noConformeDelContratista.id].sort());
    const noConformes = (await pedir(usuario, "GET", `${INSPECCIONES}?resultado=no_conforme`)).json();
    expect(ids(noConformes.inspecciones)).toEqual([noConformeDelContratista.id]);
    const desdeMayo = (await pedir(usuario, "GET", `${INSPECCIONES}?desde=2027-05-01`)).json();
    expect(ids(desdeMayo.inspecciones)).toEqual([noConformeDelContratista.id]);
    const todas = (await pedir(usuario, "GET", INSPECCIONES)).json();
    expect(ids(todas.inspecciones).sort()).toEqual(
      [delContratista.id, noConformeDelContratista.id, delOtro.id, sinContratista.id].sort(),
    );

    // El legajo de otra empresa no existe para el usuario.
    const ajeno = await crear(USUARIOS.otraEmpresa, LEGAJOS, {
      razonSocial: "Ajena SA",
      cuit: "30-71234567-1",
      tipo: "contratista",
    });
    const conAjeno = await pedir(usuario, "POST", INSPECCIONES, nuevaInspeccion({ legajoId: ajeno.id }));
    expect(conAjeno.statusCode).toBe(422);
    expect(conAjeno.json()).toMatchObject({ errores: [{ campo: "legajoId" }] });
  });

  it("REQ-AMB-009: el legajo del contratista tiene que estar en el alcance de quien inspecciona", async () => {
    // Un usuario de la misma empresa que el subcontratista, con toda la red, carga un legajo del ramal c14.
    const deLaEmpresa = { ...concesionarioDe("via-norte"), id: "u-via-norte-central" };
    const enC14 = await crear(deLaEmpresa, LEGAJOS, {
      razonSocial: "Señales del Norte SA",
      cuit: "20-12345678-6",
      tipo: "contratista",
      linea: "belgrano",
      ramal: "c14",
    });
    const respuesta = await pedir(
      USUARIOS.subcontratista,
      "POST",
      INSPECCIONES,
      nuevaInspeccion({ legajoId: enC14.id }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ errores: [{ campo: "legajoId" }] });
    const enSuRamal = await crear(deLaEmpresa, LEGAJOS, {
      razonSocial: "Vía Norte SA",
      cuit: "30-71234567-1",
      tipo: "contratista",
      linea: "belgrano",
      ramal: "c3",
    });
    const inspeccion = await inspeccionar(USUARIOS.subcontratista, { legajoId: enSuRamal.id });
    expect(inspeccion).toMatchObject({ empresaId: "via-norte", contratista: { razonSocial: "Vía Norte SA" } });
  });
});

describe("desvíos", () => {
  it("REQ-AMB-013: un resultado «no conforme» abre un desvío, auditado y publicado", async () => {
    const usuario = concesionarioDe("desvio-sa");
    const conforme = await inspeccionar(usuario);
    expect(conforme.desvioId).toBeNull();
    const { inspeccion, desvio: abierto } = await desvio(usuario);
    expect(inspeccion.desvioId).toMatch(/^dsv_/);
    expect(abierto).toMatchObject({
      id: inspeccion.desvioId,
      empresaId: "desvio-sa",
      linea: "belgrano",
      ramal: "c3",
      inspeccionId: inspeccion.id,
      aspecto: "residuos",
      descripcion: "Residuos fuera del contenedor",
      detectadoEl: "2027-04-10",
      estado: "abierto",
      acciones: [],
      version: 1,
    });
    const listado = (await pedir(usuario, "GET", `${DESVIOS}?estado=abierto`)).json();
    expect(ids(listado.desvios)).toEqual([abierto.id]);
    expect((await auditados(`ambiente.desvio/${abierto.id}`))[0]).toMatchObject({ accion: "crear" });
    expect(await eventos("ambiente.desvio-ambiental-abierto", "desvioId", abierto.id)).toEqual([
      {
        desvioId: abierto.id,
        inspeccionId: inspeccion.id,
        empresaId: "desvio-sa",
        linea: "belgrano",
        ramal: "c3",
        aspecto: "residuos",
        detectadoEl: "2027-04-10",
        conservarHasta: "2087-02-28",
      },
    ]);
    expect(await eventos("ambiente.inspeccion-ambiental-registrada", "inspeccionId", inspeccion.id)).toEqual([
      expect.objectContaining({ resultado: "no_conforme", desvioId: abierto.id }),
    ]);
  });
});

describe("acciones correctivas", () => {
  it("REQ-AMB-013: una acción correctiva no se crea sin desvío, análisis de causa, responsable y fecha de implementación", async () => {
    const usuario = concesionarioDe("accion-invalida-sa");
    const { desvio: origen } = await desvio(usuario);
    const sinDesvio = await pedir(usuario, "POST", ACCIONES, nuevaAccion("dsv_00000000-0000-0000-0000-000000000000"));
    expect(sinDesvio.statusCode).toBe(404);
    const { desvioId: _, ...sinOrigen } = nuevaAccion(origen.id);
    expect((await pedir(usuario, "POST", ACCIONES, sinOrigen)).statusCode).toBe(400);
    const { fechaImplementacion: __, ...sinFecha } = nuevaAccion(origen.id);
    expect((await pedir(usuario, "POST", ACCIONES, sinFecha)).statusCode).toBe(400);
    const vacia = await pedir(
      usuario,
      "POST",
      ACCIONES,
      nuevaAccion(origen.id, { analisisDeCausa: " ", responsable: "", fechaImplementacion: "2027-04-01" }),
    );
    expect(vacia.statusCode).toBe(422);
    expect(vacia.json()).toMatchObject({
      codigo: "accion-correctiva-invalida",
      errores: [{ campo: "analisisDeCausa" }, { campo: "responsable" }, { campo: "fechaImplementacion" }],
    });
    expect((await pedir(usuario, "GET", `${DESVIOS}/${origen.id}`)).json().acciones).toEqual([]);
  });

  it("REQ-AMB-013: no pasa a «implementada» sin evidencia ni a «cerrada» sin verificación de eficacia; «no eficaz» la reabre", async () => {
    const usuario = concesionarioDe("ciclo-sa");
    const creada = await accion(usuario);
    expect(creada).toMatchObject({
      id: expect.stringMatching(/^acc_/),
      empresaId: "ciclo-sa",
      linea: "belgrano",
      ramal: "c3",
      analisisDeCausa: "Faltan contenedores en el frente de obra",
      responsable: "Jefatura de obra",
      fechaImplementacion: "2027-05-20",
      estado: "abierta",
      ronda: 1,
      vencida: false,
      evidencias: [],
      verificaciones: [],
      version: 1,
    });
    const url = `${ACCIONES}/${creada.id}`;

    const verificarAbierta = await pedir(usuario, "POST", `${url}/verificacion`, {
      version: 1,
      verificadaEl: "2027-05-05",
      resultado: "eficaz",
    });
    expect(verificarAbierta.statusCode).toBe(409);
    expect(verificarAbierta.json()).toMatchObject({ codigo: "accion-no-implementada" });
    const sinEvidencia = await pedir(usuario, "POST", `${url}/implementacion`, {
      version: 1,
      implementadaEl: "2027-05-01",
      evidencias: [],
    });
    expect(sinEvidencia.statusCode).toBe(422);
    expect(sinEvidencia.json()).toMatchObject({
      codigo: "accion-correctiva-invalida",
      errores: [{ campo: "evidencias" }],
    });

    const evidencia = acta();
    const implementada = await crear(
      usuario,
      `${url}/implementacion`,
      { version: 1, implementadaEl: "2027-05-01", evidencias: [evidencia.cuerpo] },
      200,
    );
    expect(implementada).toMatchObject({
      estado: "implementada",
      implementadaEl: "2027-05-01",
      implementadaPor: "usuario:u-ciclo-sa",
      version: 2,
      evidencias: [{ id: expect.stringMatching(/^eac_/), ronda: 1, huella: sha256(evidencia.bytes) }],
    });
    const editar = await pedir(usuario, "PATCH", url, { version: 2, responsable: "Otro" });
    expect(editar.statusCode).toBe(409);
    expect(editar.json()).toMatchObject({ codigo: "accion-no-abierta" });

    const noEficaz = await crear(
      usuario,
      `${url}/verificacion`,
      { version: 2, verificadaEl: "2027-05-05", resultado: "no_eficaz", observaciones: "Siguen los residuos" },
      200,
    );
    expect(noEficaz).toMatchObject({
      estado: "abierta",
      ronda: 2,
      implementadaEl: null,
      version: 3,
      verificaciones: [
        {
          id: expect.stringMatching(/^vef_/),
          ronda: 1,
          verificadaEl: "2027-05-05",
          verificadaPor: "usuario:u-ciclo-sa",
          resultado: "no_eficaz",
          observaciones: "Siguen los residuos",
        },
      ],
    });
    expect(await eventos("ambiente.eficacia-de-accion-correctiva-verificada", "accionId", creada.id)).toEqual([
      expect.objectContaining({ resultado: "no_eficaz", estado: "abierta", rondaVerificada: 1, ronda: 2, version: 3 }),
    ]);

    // La ronda 2 se implementa con evidencia nueva y se cierra con una verificación eficaz.
    const reabiertaSinEvidencia = await pedir(usuario, "POST", `${url}/implementacion`, {
      version: 3,
      implementadaEl: "2027-05-06",
      evidencias: [],
    });
    expect(reabiertaSinEvidencia.statusCode).toBe(422);
    await crear(
      usuario,
      `${url}/implementacion`,
      { version: 3, implementadaEl: "2027-05-06", evidencias: [foto().cuerpo] },
      200,
    );
    const cerrada = await crear(
      usuario,
      `${url}/verificacion`,
      { version: 4, verificadaEl: "2027-05-09", resultado: "eficaz" },
      200,
    );
    expect(cerrada).toMatchObject({ estado: "cerrada", ronda: 2, version: 5 });
    expect(cerrada.evidencias.map((e: { ronda: number }) => e.ronda)).toEqual([1, 2]);
    expect(cerrada.verificaciones.map((v: { resultado: string }) => v.resultado)).toEqual(["no_eficaz", "eficaz"]);
    expect((await pedir(usuario, "GET", `${DESVIOS}/${creada.desvioId}`)).json()).toMatchObject({
      estado: "cerrado",
      acciones: [{ id: creada.id, estado: "cerrada" }],
    });
    expect((await auditados(`ambiente.accion-correctiva/${creada.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "implementar",
      "verificar",
      "implementar",
      "verificar",
    ]);
    const otraVez = await pedir(usuario, "POST", `${url}/implementacion`, {
      version: 5,
      implementadaEl: "2027-05-09",
      evidencias: [foto().cuerpo],
    });
    expect(otraVez.statusCode).toBe(409);
    const vieja = await pedir(usuario, "POST", `${url}/verificacion`, {
      version: 4,
      verificadaEl: "2027-05-09",
      resultado: "eficaz",
    });
    expect(vieja.statusCode).toBe(409);
  });

  it("REQ-AMB-013: la acción abierta se edita con su versión y queda auditada y publicada", async () => {
    const usuario = concesionarioDe("edita-accion-sa");
    const creada = await accion(usuario);
    const editada = await pedir(usuario, "PATCH", `${ACCIONES}/${creada.id}`, {
      version: 1,
      fechaImplementacion: "2027-06-15",
    });
    expect(editada.statusCode, editada.body).toBe(200);
    expect(editada.json()).toMatchObject({ fechaImplementacion: "2027-06-15", version: 2 });
    expect(await eventos("ambiente.accion-correctiva-actualizada", "accionId", creada.id)).toEqual([
      expect.objectContaining({ cambios: ["fechaImplementacion"], version: 2 }),
    ]);
    const vieja = await pedir(usuario, "PATCH", `${ACCIONES}/${creada.id}`, { version: 1, responsable: "Otro" });
    expect(vieja.statusCode).toBe(409);
    const vacia = await pedir(usuario, "PATCH", `${ACCIONES}/${creada.id}`, { version: 2, analisisDeCausa: " " });
    expect(vacia.statusCode).toBe(422);
  });

  it("REQ-AMB-013: una acción vencida sin implementar genera una alerta, una sola vez por fecha", async () => {
    const usuario = concesionarioDe("alerta-accion-sa");
    const vencida = await accion(usuario, { fechaImplementacion: "2027-05-05" });
    const alDia = await accion(usuario, { fechaImplementacion: "2027-05-10" });
    const implementada = await accion(usuario, { fechaImplementacion: "2027-05-08" });
    await crear(
      usuario,
      `${ACCIONES}/${implementada.id}/implementacion`,
      { version: 1, implementadaEl: "2027-05-07", evidencias: [acta().cuerpo] },
      200,
    );

    expect((await pedir(usuario, "GET", `${ACCIONES}/${vencida.id}`)).json()).toMatchObject({ vencida: true });
    const listado = (await pedir(usuario, "GET", `${ACCIONES}?vencida=true`)).json();
    expect(ids(listado.acciones)).toEqual([vencida.id]);

    await correrAlerta(HOY);
    await correrAlerta(HOY);
    expect(await eventos("ambiente.accion-correctiva-vencida", "accionId", vencida.id)).toEqual([
      {
        accionId: vencida.id,
        desvioId: vencida.desvioId,
        empresaId: "alerta-accion-sa",
        linea: "belgrano",
        ramal: "c3",
        fechaImplementacion: "2027-05-05",
      },
    ]);
    expect(await eventos("ambiente.accion-correctiva-vencida", "accionId", alDia.id)).toEqual([]);
    expect(await eventos("ambiente.accion-correctiva-vencida", "accionId", implementada.id)).toEqual([]);
    const { rows } = await sql<{ accion: string; actor: string }>`
      select r.accion, r.actor from auditoria.registro r
       where r.recurso like 'ambiente.aviso-accion-correctiva/%' and r.despues->>'accionId' = ${vencida.id}`.execute(
      entorno.dbDuena,
    );
    expect(rows).toEqual([{ accion: "avisar", actor: "sistema:ambiente.accion-correctiva-vencida" }]);

    // Al día siguiente vence también la del 10; una fecha nueva que vence vuelve a avisar.
    const reprogramada = await pedir(usuario, "PATCH", `${ACCIONES}/${vencida.id}`, {
      version: 1,
      fechaImplementacion: "2027-05-07",
    });
    expect(reprogramada.statusCode, reprogramada.body).toBe(200);
    await correrAlerta("2027-05-11T09:00:00-03:00");
    expect(
      (await eventos("ambiente.accion-correctiva-vencida", "accionId", vencida.id)).map((a) => a.fechaImplementacion),
    ).toEqual(["2027-05-05", "2027-05-07"]);
    expect(
      (await eventos("ambiente.accion-correctiva-vencida", "accionId", alDia.id)).map((a) => a.fechaImplementacion),
    ).toEqual(["2027-05-10"]);
  });

  it("REQ-AMB-013: la tarea de la alerta corre cada hora en hora argentina", () => {
    const tarea = crearTareasDeAmbiente({ concesion: CONCESION }).find((t) => t.nombre === ACCION_CORRECTIVA_VENCIDA);
    expect(tarea).toMatchObject({ cron: "47 * * * *", zonaHoraria: "America/Argentina/Buenos_Aires" });
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("REQ-AMB-009: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar la inspección, el desvío o la acción correctiva", async () => {
    const { inspeccion: ajena, desvio: desvioAjeno } = await desvio(USUARIOS.concesionario);
    const accionAjena = await crear(USUARIOS.concesionario, ACCIONES, nuevaAccion(desvioAjeno.id));
    const propia = await accion(USUARIOS.otraEmpresa, {});
    const otra = USUARIOS.otraEmpresa;

    const inspecciones = (await pedir(otra, "GET", `${INSPECCIONES}?limite=200`)).json().inspecciones;
    const desvios = (await pedir(otra, "GET", `${DESVIOS}?limite=200`)).json().desvios;
    const acciones = (await pedir(otra, "GET", `${ACCIONES}?limite=200`)).json().acciones;
    for (const lista of [inspecciones, desvios, acciones]) {
      expect(lista.length).toBeGreaterThan(0);
      expect(lista.every((r: { empresaId: string }) => r.empresaId === "operador-ejemplo")).toBe(true);
    }
    expect(ids(acciones)).toContain(propia.id);

    expect((await pedir(otra, "GET", `${INSPECCIONES}/${ajena.id}`)).statusCode).toBe(404);
    expect(
      (await pedir(otra, "PATCH", `${INSPECCIONES}/${ajena.id}`, { version: 1, responsable: "X" })).statusCode,
    ).toBe(404);
    expect((await pedir(otra, "GET", `${DESVIOS}/${desvioAjeno.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "POST", ACCIONES, nuevaAccion(desvioAjeno.id))).statusCode).toBe(404);
    const url = `${ACCIONES}/${accionAjena.id}`;
    expect((await pedir(otra, "GET", url)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", url, { version: 1, responsable: "Intruso" })).statusCode).toBe(404);
    const implementar = await pedir(otra, "POST", `${url}/implementacion`, {
      version: 1,
      implementadaEl: "2027-05-01",
      evidencias: [acta().cuerpo],
    });
    expect(implementar.statusCode).toBe(404);
    const verificar = await pedir(otra, "POST", `${url}/verificacion`, {
      version: 1,
      verificadaEl: "2027-05-05",
      resultado: "eficaz",
    });
    expect(verificar.statusCode).toBe(404);

    expect((await pedir(USUARIOS.concesionario, "GET", url)).json()).toMatchObject({
      responsable: "Jefatura de obra",
      estado: "abierta",
      version: 1,
    });
  });

  it("REQ-AMB-013: la acción es de la empresa del usuario: no la abre sobre el desvío de otra empresa aunque lo vea", async () => {
    const { desvio: delSubcontratista } = await desvio(USUARIOS.subcontratista);
    expect(delSubcontratista).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
    const respuesta = await pedir(USUARIOS.concesionario, "POST", ACCIONES, nuevaAccion(delSubcontratista.id));
    expect(respuesta.statusCode).toBe(404);
    const fuera = await pedir(USUARIOS.subcontratista, "POST", INSPECCIONES, nuevaInspeccion({ ramal: "c14" }));
    expect(fuera.statusCode).toBe(404);
  });

  it("REQ-AMB-009: mover la inspección a un ramal fuera del alcance se rechaza; dentro del alcance, el desvío y sus acciones la siguen", async () => {
    const { inspeccion } = await desvio(USUARIOS.subcontratista);
    const mover = await pedir(USUARIOS.subcontratista, "PATCH", `${INSPECCIONES}/${inspeccion.id}`, {
      version: 1,
      ramal: "c14",
    });
    expect(mover.statusCode).toBe(404);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${INSPECCIONES}/${inspeccion.id}`)).json()).toMatchObject({
      ramal: "c3",
      version: 1,
    });

    const usuario = concesionarioDe("mueve-inspeccion-sa");
    const { inspeccion: suya, desvio: suDesvio } = await desvio(usuario);
    const suAccion = await crear(usuario, ACCIONES, nuevaAccion(suDesvio.id));
    const movida = await pedir(usuario, "PATCH", `${INSPECCIONES}/${suya.id}`, {
      version: 1,
      ramal: "c14",
      km: 3,
      empresaId: "otra",
    });
    expect(movida.statusCode, movida.body).toBe(200);
    expect(movida.json()).toMatchObject({ empresaId: "mueve-inspeccion-sa", ramal: "c14", km: 3, version: 2 });
    expect((await pedir(usuario, "GET", `${DESVIOS}/${suDesvio.id}`)).json()).toMatchObject({
      ramal: "c14",
      version: 2,
    });
    expect((await pedir(usuario, "GET", `${ACCIONES}/${suAccion.id}`)).json()).toMatchObject({
      empresaId: "mueve-inspeccion-sa",
      ramal: "c14",
      version: 2,
    });
    expect(await eventos("ambiente.inspeccion-ambiental-actualizada", "inspeccionId", suya.id)).toEqual([
      expect.objectContaining({ ramal: "c14", cambios: ["ramal", "km"], version: 2 }),
    ]);
    expect(await eventos("ambiente.desvio-ambiental-actualizado", "desvioId", suDesvio.id)).toEqual([
      expect.objectContaining({ ramal: "c14", cambios: ["ramal"], version: 2 }),
    ]);
    expect(await eventos("ambiente.accion-correctiva-actualizada", "accionId", suAccion.id)).toEqual([
      expect.objectContaining({ ramal: "c14", cambios: ["ramal"], version: 2 }),
    ]);
    const listado = (await pedir(usuario, "GET", `${ACCIONES}?ramal=c14`)).json();
    expect(ids(listado.acciones)).toEqual([suAccion.id]);
  });

  it("REQ-AMB-013: la CNRT lee las inspecciones, los desvíos y las acciones pero no los escribe", async () => {
    const usuario = concesionarioDe("cnrt-lee-inspecciones-sa");
    const creada = await accion(usuario);
    expect((await pedir(USUARIOS.cnrt, "GET", `${ACCIONES}/${creada.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "GET", `${DESVIOS}/${creada.desvioId}`)).statusCode).toBe(200);
    const editar = await pedir(USUARIOS.cnrt, "PATCH", `${ACCIONES}/${creada.id}`, { version: 1, responsable: "X" });
    expect(editar.statusCode).toBe(403);
    expect((await pedir(USUARIOS.cnrt, "POST", INSPECCIONES, nuevaInspeccion())).statusCode).toBe(403);
  });
});
