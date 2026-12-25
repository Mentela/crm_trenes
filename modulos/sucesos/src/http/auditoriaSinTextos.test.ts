// Lo que la auditoría y el outbox no copian (T1-471; REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 4, 9 y 10; técnico
// 9.2.6): contra PostgreSQL y S3 reales (ADR 0006), por la API. La cadena de auditoría no se puede corregir y sale entera
// en la exportación completa, así que los textos que pueden nombrar a una persona están solo en su tabla. Falta un caso en el
// outbox: el evento `sucesos.medida-registrada` publica la autoridad de una medida de «otra autoridad», y lo saca T1-456.
import { createHash, randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import type { Cargo, Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const RESERVADO = "[reservado]";
const MARCA = "Nómbrez";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
}, 120_000);

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const crearCon = (usuario: Usuario) => (url: string, cuerpo: unknown) => ok(pedir(usuario, "POST", url, cuerpo), 201);

const datosDelSuceso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-08T06:00:00-03:00",
  horaConocimiento: "2027-07-08T06:10:00-03:00",
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  ...cambios,
});

type Registro = {
  accion: string;
  recurso: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown>;
};

/** Lo auditado por una persona, en orden. */
const auditadoPor = async (usuario: Usuario) =>
  (
    await sql<Registro>`
      select accion, recurso, antes, despues from auditoria.registro
      where actor = ${`usuario:${usuario.id}`} order by secuencia`.execute(entorno.db)
  ).rows;

/** Toda la auditoría y todo el outbox como texto, cada uno por su lado. */
async function rastros() {
  const { rows: auditoria } = await sql<{ fila: string }>`
    select row_to_json(r)::text as fila from auditoria.registro r`.execute(entorno.db);
  const { rows: outbox } = await sql<{ fila: string }>`
    select row_to_json(o)::text as fila from eventos.outbox o`.execute(entorno.db);
  expect(auditoria.length).toBeGreaterThan(0);
  expect(outbox.length).toBeGreaterThan(0);
  return { auditoria: auditoria.map((r) => r.fila), outbox: outbox.map((r) => r.fila) };
}

describe("documentos del expediente", () => {
  it("REQ-SUC-017: el /02 y el /05, su corrección y sus firmas no dejan ningún nombre, legajo, motivo ni huella en la auditoría ni en el outbox, y con lo auditado se llega a la versión exacta", async () => {
    const usuario = concesionarioDe("emp-aud-doc");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso());
    await crear(`/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    const formularios: { tipo: string; firmante: Cargo; contenido: Record<string, string> }[] = [
      {
        tipo: "informe_descarrilamiento",
        firmante: "jefe_mecanica",
        contenido: { jefe_de_tren: "Eufemia Barrientos, LEG-70222", conductor: "Zoilo Quiroga, legajo LEG-70221" },
      },
      {
        tipo: "informe_incidente",
        firmante: "referente_so",
        contenido: { conductor: "Anacleto Maidana", legajo_conductor: "LEG-70551" },
      },
    ];
    const motivo = "Lo pidió Hilaria Sosa, LEG-70552";
    const datos = ["Barrientos", "Quiroga", "Maidana", "Ledesma", "Hilaria", "LEG-70"];
    for (const { tipo, firmante, contenido } of formularios) {
      const documento = await crear(`/sucesos/${id}/expediente/documentos`, { tipo, contenido });
      const corregido = { ...contenido, guarda: "Cirilo Ledesma, LEG-70223" };
      await crear(`/sucesos/documentos/${documento.id}/versiones`, { contenido: corregido, motivo });
      const quien: Usuario = { ...usuario, id: `${usuario.id}-${firmante}`, cargos: [{ cargo: firmante }] };
      const firma = await ok(
        pedir(quien, "POST", `/sucesos/documentos/${documento.id}/firmas`, { firmante, version: 2 }),
        201,
      );

      const { rows } = await sql<Registro>`
        select accion, recurso, antes, despues from auditoria.registro
        where recurso in (${`sucesos.documento/${documento.id}`}, ${`sucesos.firma/${firma.id}`})
        order by secuencia`.execute(entorno.db);
      const comun = { id: documento.id, sucesoId: id, tipo, reservado: false };
      const primera = {
        ...comun,
        versionId: documento.versionId,
        version: 1,
        claves: Object.keys(contenido).sort(),
      };
      expect(rows[0]).toMatchObject({ accion: "crear", antes: null });
      expect(rows[0]?.despues).toEqual(primera);
      expect(rows[1]).toMatchObject({ accion: "corregir" });
      expect(rows[1]?.antes).toEqual(primera);
      const segunda = rows[1]?.despues as { versionId: string };
      expect(segunda).toEqual({
        ...comun,
        versionId: firma.versionId,
        version: 2,
        claves: Object.keys(corregido).sort(),
      });
      expect(rows[2]?.despues).toMatchObject({ id: firma.id, versionId: segunda.versionId, version: 2, firmante });
      expect(rows[2]?.despues).not.toHaveProperty("huella");

      // El contenido, la huella y el motivo están en la versión que la auditoría nombra.
      const versiones = await sql<{ contenido: unknown; huella: string; motivo: string | null }>`
        select contenido, huella, motivo from sucesos.versiones_de_documento
        where id in (${primera.versionId}, ${segunda.versionId}) order by numero`.execute(entorno.db);
      expect(versiones.rows).toEqual([
        { contenido, huella: expect.stringMatching(/^[0-9a-f]{64}$/), motivo: null },
        { contenido: corregido, huella: firma.huella, motivo },
      ]);
      datos.push(...versiones.rows.map((v) => v.huella));
    }
    const { auditoria, outbox } = await rastros();
    for (const dato of datos) {
      expect(auditoria.filter((fila) => fila.includes(dato))).toEqual([]);
      expect(outbox.filter((fila) => fila.includes(dato))).toEqual([]);
    }
  });

  it("REQ-SUC-017: la versión que nombra la auditoría no se borra", async () => {
    const usuario = concesionarioDe("emp-aud-borrar");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso());
    await crear(`/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    const documento = await crear(`/sucesos/${id}/expediente/documentos`, {
      tipo: "informe_incidente",
      contenido: { conductor: "Anacleto Maidana" },
    });
    await expect(
      sql`delete from sucesos.versiones_de_documento where id = ${documento.versionId}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-SUC-017: la auditoría de un documento reservado lleva las mismas claves y ningún valor", async () => {
    const usuario = concesionarioDe("emp-aud-res");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso());
    await crear(`/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    const denuncia = await crear(`/sucesos/${id}/expediente/documentos`, {
      tipo: "denuncia",
      contenido: { numero: "4411", comisaria: "Comisaría 3ra", fecha: "2027-07-08" },
    });
    const registro = (await auditadoPor(usuario)).find((r) => r.recurso === `sucesos.documento/${denuncia.id}`);
    expect(registro?.despues).toEqual({
      id: denuncia.id,
      sucesoId: id,
      tipo: "denuncia",
      reservado: true,
      versionId: denuncia.versionId,
      version: 1,
      claves: ["comisaria", "fecha", "numero"],
    });
  });
});

describe("los demás textos reservados", () => {
  it("REQ-SUC-016: ningún texto que las exportaciones reservan, ni su huella, queda en la auditoría mientras esté en su tabla, ni en el outbox salvo la autoridad de una medida de otra autoridad (T1-456)", async () => {
    const usuario = concesionarioDe("emp-aud-textos");
    const crear = crearCon(usuario);
    /** Un texto distinto con un nombre adentro. */
    const texto = (de: string) => `${de}: Ramón ${MARCA}, DNI 20.111.222`;
    const { id } = await crear("/sucesos", {
      ...datosDelSuceso({ danosViaM: 3 }),
      conductor: { legajo: "L-1234" },
      jefeTren: { legajo: "L-5678" },
      origen: "Tucumán",
      destino: "Rosario",
      afectaViaPrincipal: true,
      accesoVehicular: true,
      magnitud: { vagones: [], detalle: texto("magnitud") },
      otrosDatos: texto("otros datos"),
      noAplica: [
        { dato: "clima", fundamento: texto("clima") },
        { dato: "tren", fundamento: texto("tren") },
      ],
    });
    const { comunicaciones } = await ok(pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`));
    const hecho = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante");
    const { envios } = await crear(`/sucesos/${id}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella: hecho.huella,
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:30:00-03:00",
      envios: [
        { destino: "concedente", destinatario: texto("concedente"), constancia: texto("constancia") },
        { destino: "cnrt", destinatario: texto("cnrt") },
      ],
    });
    const aviso = await crear(`/sucesos/${id}/avisos`, {
      tipo: "derivacion",
      destino: "policia",
      destinatario: texto("aviso"),
      canal: "telefono",
      enviadoEn: "2027-07-08T06:20:00-03:00",
      texto: "Pedrada al tren",
    });
    await crear(`/sucesos/${id}/validaciones-de-difusion`, {
      destino: "operadores_ramal",
      texto: "Difusión del corte",
    });
    const archivo = () => ({
      tipo: "application/pdf",
      contenido: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
    });
    const evidencia = await crear(`/sucesos/${id}/evidencias`, {
      archivo: archivo(),
      capturadaEn: "2027-07-08T06:30:00-03:00",
      autor: `testigo:${MARCA}_20.111.222`,
      nombreDeArchivo: texto("archivo"),
      descripcion: texto("evidencia"),
    });
    const dano = await crear(`/sucesos/${id}/dano`, { descripcion: texto("daño") });
    await crear(`/sucesos/danos/${dano.id}/bienes`, { tipo: "cerco", descripcion: texto("bien"), km: 210.5 });
    await crear(`/sucesos/${id}/convenio-de-pasajeros`, { convenio: "salta-2025", tren: "Tren 101" });
    const demanda = await crear(`/sucesos/${id}/demandas`, {
      tipo: "reclamo",
      referencia: texto("carátula"),
      recibidaEn: "2027-07-08T09:00:00-03:00",
    });
    await crear(`/sucesos/demandas/${demanda.id}/aviso`, {
      enviadoEn: "2027-07-08T10:00:00-03:00",
      medio: "carta_documento",
      destinatario: texto("operador"),
      copia: { nombre: texto("copia"), huella: "a".repeat(64) },
      constancia: { referencia: texto("carta"), huella: "b".repeat(64) },
    });
    const informe = await crear(`/sucesos/${id}/investigacion`, {
      causas: [texto("causa")],
      conclusiones: texto("conclusiones"),
    });
    await crear(`/sucesos/${id}/medidas`, {
      origen: "investigacion",
      descripcion: texto("cronograma"),
      responsable: texto("responsable del cronograma"),
      vence: "2027-08-31",
    });
    // Suma una causa: las demás siguen guardadas, y el cronograma ya tiene la medida.
    await ok(
      pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, {
        causas: [texto("causa"), texto("otra causa")],
        version: 1,
      }),
    );
    const firmado = await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 2 }));
    const medida = await crear(`/sucesos/${id}/medidas`, {
      origen: "cnrt",
      descripcion: texto("medida"),
      responsable: texto("responsable"),
      vence: "2027-08-31",
    });
    await crear(`/sucesos/medidas/${medida.id}/evidencias`, {
      archivo: archivo(),
      capturadaEn: "2027-07-08T09:00:00-03:00",
    });
    await ok(
      pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/cumplimiento`, {
        cumplidaEn: "2027-07-08T10:00:00-03:00",
        version: 1,
      }),
    );
    await ok(
      pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/verificacion`, {
        verificadaEn: "2027-07-08T11:00:00-03:00",
        evaluacionDeEficacia: texto("eficacia"),
        version: 2,
      }),
    );
    // La autoridad sigue en el evento de la medida (T1-456), así que se mira aparte y solo en la auditoría.
    const autoridad = "Juzgado a cargo de Eufrasia Togado";
    const deOtraAutoridad = await crear(`/sucesos/${id}/medidas`, {
      origen: "otra_autoridad",
      autoridad,
      descripcion: texto("medida de otra autoridad"),
      responsable: texto("responsable de la otra medida"),
      vence: "2027-08-31",
    });
    expect(deOtraAutoridad.autoridad).toBe(autoridad);
    const editado = await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, destino: "Retiro" }));
    const informado = await ok(pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: editado.version }));
    await crear(`/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-08T08:00:00-03:00",
      version: informado.version,
      sinPrecaucion: { fundamento: texto("sin precaución") },
    });

    const huellas = [hecho.huella, aviso.huella, firmado.huella, huellaDe("Difusión del corte")];
    for (const huella of huellas) expect(huella).toMatch(/^[0-9a-f]{64}$/);
    const { auditoria, outbox } = await rastros();
    for (const dato of [MARCA, "20.111.222", ...huellas]) {
      expect(auditoria.filter((fila) => fila.includes(dato))).toEqual([]);
      expect(outbox.filter((fila) => fila.includes(dato))).toEqual([]);
    }
    expect(auditoria.filter((fila) => fila.includes("Togado"))).toEqual([]);

    // Cada registro sigue diciendo que el texto estaba, y el valor está en su tabla, por el id del recurso.
    const registros = await auditadoPor(usuario);
    const de = (recurso: string, accion: string) =>
      registros.find((r) => r.recurso === recurso && r.accion === accion)?.despues;
    expect(de(`sucesos.comunicacion/${envios[0].id}`, "enviar")).toMatchObject({
      destino: "concedente",
      enviadaEn: new Date("2027-07-08T11:30:00-03:00").toISOString(),
      destinatario: RESERVADO,
      asunto: RESERVADO,
      constancia: RESERVADO,
      huella: RESERVADO,
    });
    expect(de(`sucesos.comunicacion/${envios[1].id}`, "enviar")).toMatchObject({ constancia: null });
    expect(de(`sucesos.evidencia/${evidencia.id}`, "crear")).toMatchObject({
      autor: RESERVADO,
      cargadaPor: `usuario:${usuario.id}`,
      huella: evidencia.huella,
      largoDeDescripcion: texto("evidencia").length,
    });
    expect(de(`sucesos.medida/${medida.id}`, "verificar")).toMatchObject({
      estado: "verificada",
      descripcion: RESERVADO,
      evaluacionDeEficacia: RESERVADO,
    });
    expect(de(`sucesos.medida/${deOtraAutoridad.id}`, "crear")).toMatchObject({
      origen: "otra_autoridad",
      autoridad: RESERVADO,
    });
    const { rows } = await sql<Record<string, string>>`
      select c.destinatario, c.huella, i.conclusiones, m.evaluacion_de_eficacia as eficacia
      from sucesos.comunicaciones_del_suceso c
      join sucesos.informes_de_investigacion i on i.id = ${informe.id}
      join sucesos.medidas_del_suceso m on m.id = ${medida.id}
      where c.id = ${envios[0].id}`.execute(entorno.db);
    expect(rows).toEqual([
      {
        destinatario: texto("concedente"),
        huella: hecho.huella,
        conclusiones: texto("conclusiones"),
        eficacia: texto("eficacia"),
      },
    ]);
  });

  it("REQ-SUC-016: el texto que una edición pisa queda en `antes`, porque la auditoría es su única copia, y el nuevo no", async () => {
    const usuario = concesionarioDe("emp-aud-pisa");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso({ otrosDatos: "Lo vio Ana Pisada" }));
    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, otrosDatos: "Lo vio Luis Vigente" }));
    const informe = await crear(`/sucesos/${id}/investigacion`, {
      causas: ["Falló Eva Pisada"],
      conclusiones: "Sigue",
      fundamentoSinMedidas: "Según Mirta Vigente",
    });
    await ok(
      pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, { causas: ["Falló Raúl Vigente"], version: 1 }),
    );

    const registros = await auditadoPor(usuario);
    const modificado = (recurso: string) => registros.find((r) => r.recurso === recurso && r.accion === "modificar");
    const suceso = modificado(`sucesos.suceso/${id}`);
    expect(suceso?.antes).toMatchObject({ otrosDatos: "Lo vio Ana Pisada", version: 1 });
    expect(suceso?.despues).toMatchObject({ otrosDatos: RESERVADO, version: 2 });
    const investigacion = modificado(`sucesos.informe-de-investigacion/${informe.id}`);
    expect(investigacion?.antes).toMatchObject({ causas: ["Falló Eva Pisada"], conclusiones: RESERVADO });
    expect(investigacion?.despues).toMatchObject({
      causas: [RESERVADO],
      conclusiones: RESERVADO,
      fundamentoSinMedidas: RESERVADO,
    });
    const { auditoria } = await rastros();
    expect(auditoria.filter((fila) => fila.includes("Vigente"))).toEqual([]);
  });

  it("REQ-SUC-022: el padrón y las capacitaciones no dejan legajos ni nombres en la auditoría, salvo el que una edición pisa", async () => {
    const usuario = concesionarioDe("emp-aud-pre");
    const crear = crearCon(usuario);
    const base = "/sucesos/plan-de-respuesta";
    const alta = { linea: "belgrano", categoria: "operativo" };
    const ana = await crear(`${base}/personal`, { ...alta, legajo: "LEG-88001", nombre: "Ana Padronal" });
    await crear(`${base}/personal`, { ...alta, legajo: "LEG-88002", nombre: "Bruno Padronal" });
    const capacitacion = await crear(`${base}/capacitaciones`, {
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE: roles",
      instructor: "Jefe de UP",
      asistentes: ["LEG-88001", "LEG-88002"],
      constancia: "Acta 12/27",
    });
    await ok(pedir(usuario, "PATCH", `${base}/personal/${ana.id}`, { version: 1, activo: false }));
    let { auditoria } = await rastros();
    for (const dato of ["Padronal", "LEG-88"]) {
      expect(auditoria.filter((fila) => fila.includes(dato))).toEqual([]);
    }

    // Sacar un asistente y corregir un nombre: lo que se pisa no está en ninguna otra parte.
    await ok(
      pedir(usuario, "PATCH", `${base}/capacitaciones/${capacitacion.id}`, { version: 1, asistentes: ["LEG-88001"] }),
    );
    await ok(pedir(usuario, "PATCH", `${base}/personal/${ana.id}`, { version: 2, nombre: "Ana Corregida" }));
    const registros = await auditadoPor(usuario);
    const ultimo = (recurso: string) => registros.filter((r) => r.recurso === recurso).at(-1);
    expect(ultimo(`sucesos.capacitacion/${capacitacion.id}`)).toMatchObject({
      antes: { asistentes: [RESERVADO, "LEG-88002"] },
      despues: { asistentes: [RESERVADO] },
    });
    expect(ultimo(`sucesos.personal-del-pre/${ana.id}`)).toMatchObject({
      antes: { legajo: RESERVADO, nombre: "Ana Padronal" },
      despues: { legajo: RESERVADO, nombre: RESERVADO },
    });
    ({ auditoria } = await rastros());
    for (const dato of ["LEG-88001", "Corregida", "Bruno"]) {
      expect(auditoria.filter((fila) => fila.includes(dato))).toEqual([]);
    }
  });
});

/** SHA-256 de un texto, como lo guarda la validación de la difusión. */
function huellaDe(texto: string) {
  return createHash("sha256").update(texto).digest("hex");
}
