// Lo que la auditoría y el outbox no copian (T1-471; REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 4, 9 y 10; técnico
// 9.2.6): contra PostgreSQL y S3 reales (ADR 0006), por la API. La cadena de auditoría no se puede corregir y sale entera
// en la exportación completa, así que los textos que pueden nombrar a una persona están solo en su tabla, y el valor
// anterior de uno que se edita y el motivo de un acceso, en `textos_de_la_auditoria` (T1-473). El plan de respuesta, campo
// por campo, está en `planSinTextos.test.ts` (T1-456).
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
/** La única empresa cuyos usuarios pueden tener el rol `datos_reservados` (T1-86). */
const CONCESIONARIA = "emp-aud-acceso";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true, empresaConcesionaria: CONCESIONARIA });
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
  it("REQ-SUC-016: ningún texto que las exportaciones reservan, ni su huella, queda en la auditoría mientras esté en su tabla, ni en el outbox", async () => {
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
    expect([...auditoria, ...outbox].filter((fila) => fila.includes("Togado"))).toEqual([]);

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
});

describe("el valor anterior de una edición (T1-473)", () => {
  /** El `antes` y el `despues` de cada edición de un registro, en orden. */
  const ediciones = async (usuario: Usuario, recurso: string) =>
    (await auditadoPor(usuario)).filter((r) => r.recurso === recurso && r.accion === "modificar");

  type Lista = Record<string, unknown>[];

  /**
   * Cómo estaba el registro antes de cada edición, desde la primera: el `antes` auditado con cada texto de
   * `textosGuardados` en su ruta. Lo que sigue «[reservado]» no cambió en esa edición: vale lo del estado siguiente, y
   * después de la última, lo que hay en la tabla (`actual`). `identidad` busca el mismo elemento de una lista.
   */
  async function reconstruir(
    registros: Registro[],
    actual: Record<string, unknown>,
    identidad: (elemento: unknown, lugar: number, siguiente: unknown[]) => unknown,
  ) {
    const estados: Record<string, unknown>[] = [actual];
    for (const { antes } of [...registros].reverse()) {
      const siguiente = estados[0] as Record<string, unknown>;
      const textos = await entorno.textosGuardados(antes);
      const completar = (valor: unknown, ruta: string, delSiguiente: unknown): unknown => {
        if (valor === RESERVADO) return textos[ruta] ?? delSiguiente;
        if (Array.isArray(valor)) {
          return valor.map((elemento, lugar) =>
            completar(elemento, `${ruta}[${lugar}]`, identidad(elemento, lugar, (delSiguiente ?? []) as unknown[])),
          );
        }
        if (valor === null || typeof valor !== "object") return valor;
        const deEse = (delSiguiente ?? {}) as Record<string, unknown>;
        return Object.fromEntries(
          Object.entries(valor).map(([clave, v]) => [
            clave,
            completar(v, ruta ? `${ruta}.${clave}` : clave, deEse[clave]),
          ]),
        );
      };
      const { textosGuardados: _, ...sinIds } = antes as Record<string, unknown>;
      estados.unshift(completar(sinIds, "", siguiente) as Record<string, unknown>);
    }
    return estados;
  }

  const elegir = (registro: Record<string, unknown>, campos: string[]) =>
    Object.fromEntries(campos.map((campo) => [campo, registro[campo]]));

  async function sinRastro(datos: string[]) {
    const { auditoria, outbox } = await rastros();
    for (const dato of datos) {
      // Ni el valor ni su huella: la de un texto corto se adivina.
      for (const buscado of [dato, huellaDe(dato)]) {
        expect(auditoria.filter((fila) => fila.includes(buscado))).toEqual([]);
        expect(outbox.filter((fila) => fila.includes(buscado))).toEqual([]);
      }
    }
  }

  it("REQ-SUC-016: el valor anterior de los textos del suceso queda en su tabla y la auditoría lleva su id; con dos ediciones seguidas se reconstruye cada una, y ninguno está en la auditoría ni en el outbox", async () => {
    const usuario = concesionarioDe("emp-aud-pisa");
    const { id } = await crearCon(usuario)(
      "/sucesos",
      datosDelSuceso({
        otrosDatos: "Lo vio Ana Pisada",
        magnitud: { vagones: [], detalle: "Lo midió Hugo Pisado" },
        noAplica: [
          { dato: "clima", fundamento: "Según Eva Pisada" },
          { dato: "tren", fundamento: "Según Raúl Pisado" },
        ],
      }),
    );
    const leer = () => ok(pedir(usuario, "GET", `/sucesos/${id}`));
    const editar = (cambios: Record<string, unknown>) => ok(pedir(usuario, "PATCH", `/sucesos/${id}`, cambios));
    const estados = [await leer()];
    await editar({
      version: 1,
      otrosDatos: "Lo vio Luis Pisado",
      noAplica: [
        { dato: "tren", fundamento: "Según Raúl Pisado" },
        { dato: "clima", fundamento: "Según Mirta Pisada" },
      ],
    });
    estados.push(await leer());
    await editar({
      version: 2,
      otrosDatos: null,
      magnitud: { vagones: [], detalle: "Lo midió Inés Pisada" },
      noAplica: [{ dato: "tren", fundamento: "Según Raúl Pisado" }],
    });
    estados.push(await leer());

    const registros = await ediciones(usuario, `sucesos.suceso/${id}`);
    expect(await Promise.all(registros.map((r) => entorno.textosGuardados(r.antes)))).toEqual([
      { otrosDatos: "Lo vio Ana Pisada", "noAplica[0].fundamento": "Según Eva Pisada" },
      {
        otrosDatos: "Lo vio Luis Pisado",
        "magnitud.detalle": "Lo midió Hugo Pisado",
        "noAplica[1].fundamento": "Según Mirta Pisada",
      },
    ]);
    expect(registros[0]?.antes).toMatchObject({ version: 1, otrosDatos: RESERVADO });
    expect(registros[0]?.despues).toMatchObject({ version: 2, otrosDatos: RESERVADO });

    const reconstruidos = await reconstruir(registros, estados[2], (elemento, _, siguiente) =>
      (siguiente as Lista).find((s) => s.dato === (elemento as Lista[number]).dato),
    );
    const campos = ["version", "otrosDatos", "magnitud", "noAplica"];
    expect(reconstruidos.map((e) => elegir(e, campos))).toEqual(estados.map((e) => elegir(e, campos)));

    const { rows } = await sql<Record<string, unknown>>`
      select distinct tipo, recurso, suceso_id, empresa_id, registrado_por, conservar_hasta::text
      from sucesos.textos_de_la_auditoria where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([
      {
        tipo: "valor_anterior",
        recurso: `sucesos.suceso/${id}`,
        suceso_id: id,
        empresa_id: null,
        registrado_por: `usuario:${usuario.id}`,
        conservar_hasta: "2087-02-28",
      },
    ]);
    await sinRastro(["Lo vio Ana Pisada", "Según Mirta Pisada", "Pisad"]);
  });

  it("REQ-SUC-016: las causas, las conclusiones y el fundamento de un informe sin firmar, igual, y se conservan lo mismo que el informe", async () => {
    const usuario = concesionarioDe("emp-aud-informe");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso());
    const informe = await crear(`/sucesos/${id}/investigacion`, {
      causas: ["Falló Eva Tachada", "Falló Omar Tachado"],
      conclusiones: "Fue Mirta Tachada",
      fundamentoSinMedidas: "Según Raúl Tachado",
    });
    const leer = () => ok(pedir(usuario, "GET", `/sucesos/investigaciones/${informe.id}`));
    const editar = (cambios: Record<string, unknown>) =>
      ok(pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, cambios));
    // La conservación del informe se extendió: la de sus textos es la misma.
    await sql`update sucesos.informes_de_investigacion set conservar_hasta = '2099-12-31'
      where id = ${informe.id}`.execute(entorno.db);
    const estados = [await leer()];
    await editar({ version: 1, causas: ["Falló Eva Tachada", "Falló Zoe Tachada"], conclusiones: "Fue Hugo Tachado" });
    estados.push(await leer());
    await editar({ version: 2, causas: ["Falló Zoe Tachada"], fundamentoSinMedidas: "Según Inés Tachada" });
    estados.push(await leer());

    const registros = await ediciones(usuario, `sucesos.informe-de-investigacion/${informe.id}`);
    expect(await Promise.all(registros.map((r) => entorno.textosGuardados(r.antes)))).toEqual([
      { "causas[1]": "Falló Omar Tachado", conclusiones: "Fue Mirta Tachada" },
      {
        "causas[0]": "Falló Eva Tachada",
        "causas[1]": "Falló Zoe Tachada",
        fundamentoSinMedidas: "Según Raúl Tachado",
      },
    ]);
    expect(registros.map((r) => r.despues)).toMatchObject([
      { version: 2, causas: [RESERVADO, RESERVADO], conclusiones: RESERVADO, fundamentoSinMedidas: RESERVADO },
      { version: 3, causas: [RESERVADO], conclusiones: RESERVADO, fundamentoSinMedidas: RESERVADO },
    ]);
    const reconstruidos = await reconstruir(registros, estados[2], (_, lugar, siguiente) => siguiente[lugar]);
    const campos = ["version", "causas", "conclusiones", "fundamentoSinMedidas"];
    expect(reconstruidos.map((e) => elegir(e, campos))).toEqual(estados.map((e) => elegir(e, campos)));
    const { rows } = await sql`
      select distinct conservar_hasta::text from sucesos.textos_de_la_auditoria
      where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ conservar_hasta: "2099-12-31" }]);
    await sinRastro(["Falló Eva Tachada", "Tachad"]);
  });

  it("REQ-SUC-022: el padrón y las capacitaciones no dejan legajos ni nombres en la auditoría ni en el outbox, tampoco al corregir un nombre o quitar un asistente", async () => {
    const usuario = concesionarioDe("emp-aud-pre");
    const crear = crearCon(usuario);
    const base = "/sucesos/plan-de-respuesta";
    const alta = { linea: "belgrano", categoria: "operativo" };
    const ana = await crear(`${base}/personal`, { ...alta, legajo: "LEG-88001", nombre: "Ana Padronal" });
    await crear(`${base}/personal`, { ...alta, legajo: "LEG-88002", nombre: "Bruno Padronal" });
    await crear(`${base}/personal`, { ...alta, legajo: "LEG-88003", nombre: "Celia Padronal" });
    const capacitacion = await crear(`${base}/capacitaciones`, {
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE: roles",
      instructor: "Jefe de UP",
      asistentes: ["LEG-88001", "LEG-88002"],
      constancia: "Acta 12/27",
    });
    await ok(pedir(usuario, "PATCH", `${base}/personal/${ana.id}`, { version: 1, activo: false }));
    await ok(pedir(usuario, "PATCH", `${base}/personal/${ana.id}`, { version: 2, nombre: "Ana Corregida" }));
    await ok(pedir(usuario, "PATCH", `${base}/personal/${ana.id}`, { version: 3, nombre: "Ana Padronal Ruiz" }));
    const editar = (version: number, asistentes: string[]) =>
      ok(pedir(usuario, "PATCH", `${base}/capacitaciones/${capacitacion.id}`, { version, asistentes }));
    await editar(1, ["LEG-88003", "LEG-88001"]);
    await editar(2, ["LEG-88003"]);

    const guardados = async (recurso: string) =>
      Promise.all((await ediciones(usuario, recurso)).map((r) => entorno.textosGuardados(r.antes)));
    const recursoDeAna = `sucesos.personal-del-pre/${ana.id}`;
    // La baja no pisó ningún texto: no hay fila, y la auditoría no nombra ninguna.
    expect(await guardados(recursoDeAna)).toEqual([{}, { nombre: "Ana Padronal" }, { nombre: "Ana Corregida" }]);
    expect((await ediciones(usuario, recursoDeAna))[0]?.antes).not.toHaveProperty("textosGuardados");
    expect((await ediciones(usuario, recursoDeAna))[1]).toMatchObject({
      antes: { legajo: RESERVADO, nombre: RESERVADO },
      despues: { legajo: RESERVADO, nombre: RESERVADO },
    });
    const recursoDeLaCapacitacion = `sucesos.capacitacion/${capacitacion.id}`;
    expect(await guardados(recursoDeLaCapacitacion)).toEqual([
      { "asistentes[1]": "LEG-88002" },
      { "asistentes[1]": "LEG-88001" },
    ]);
    // Los que siguen: lo guardado más los del estado siguiente. El orden de los asistentes no dice nada.
    const [primera, segunda] = await ediciones(usuario, recursoDeLaCapacitacion);
    expect(segunda?.antes?.asistentes).toEqual([RESERVADO, RESERVADO]);
    expect(primera?.antes?.asistentes).toEqual([RESERVADO, RESERVADO]);
    expect(primera?.despues.asistentes).toEqual([RESERVADO, RESERVADO]);
    expect(segunda?.despues.asistentes).toEqual([RESERVADO]);

    const { rows } = await sql`
      select distinct suceso_id, empresa_id, linea, ramal from sucesos.textos_de_la_auditoria
      where recurso in (${recursoDeAna}, ${recursoDeLaCapacitacion})`.execute(entorno.db);
    expect(rows).toEqual([{ suceso_id: null, empresa_id: usuario.empresa, linea: "belgrano", ramal: null }]);
    await sinRastro(["LEG-88001", "Ana Padronal", "Padronal", "Corregida", "LEG-88"]);

    // En la exportación general salen las filas de su alcance, sin el texto; de otra empresa o de un ramal, ninguna.
    const exportadas = async (quien: Usuario): Promise<Record<string, string>[]> => {
      const { archivos } = await ok(pedir(quien, "GET", "/sucesos/exportacion?formato=json"));
      const archivo = archivos.find((a: { archivo: string }) => a.archivo === "textos_de_la_auditoria.json");
      expect(JSON.stringify(archivos)).not.toContain("Ana Corregida");
      return JSON.parse(archivo.contenido);
    };
    const propias = await exportadas(usuario);
    expect(propias.map((f) => f.campo).sort()).toEqual(["asistentes[1]", "asistentes[1]", "nombre", "nombre"]);
    for (const fila of propias) expect(fila).not.toHaveProperty("texto");
    const deUnRamal = {
      ...usuario,
      id: "u-aud-pre-c3",
      alcance: { empresas: [usuario.empresa], lineas: ["belgrano"], ramales: ["c3"] },
    } satisfies Usuario;
    expect(await exportadas(deUnRamal)).toEqual([]);
    expect(await exportadas(concesionarioDe("emp-aud-pre-otra"))).toEqual([]);
  });

  it("REQ-SUC-016: el texto, el cambio y la auditoría van en una sola transacción: si algo falla no queda ninguno", async () => {
    const usuario = concesionarioDe("emp-aud-trans");
    const { id } = await crearCon(usuario)("/sucesos", datosDelSuceso({ otrosDatos: "Lo vio Ana Primera" }));
    const foto = async () => {
      const { rows } = await sql`
        select (select otros_datos from sucesos.sucesos where id = ${id}) as otros_datos,
          (select count(*)::int from sucesos.textos_de_la_auditoria where suceso_id = ${id}) as textos,
          (select count(*)::int from auditoria.registro where recurso = ${`sucesos.suceso/${id}`}) as auditados`.execute(
        entorno.db,
      );
      return rows[0];
    };
    const inicial = await foto();
    expect(inicial).toEqual({ otros_datos: "Lo vio Ana Primera", textos: 0, auditados: 1 });
    await sql`create function pg_temp_falla_t473() returns trigger language plpgsql as
      $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
    try {
      // El outbox es lo último que se escribe; la tabla de los textos va antes que la auditoría.
      for (const tabla of ["eventos.outbox", "sucesos.textos_de_la_auditoria"]) {
        const nombre = sql.table(tabla);
        await sql`create trigger falla_t473 before insert on ${nombre}
          for each row execute function pg_temp_falla_t473()`.execute(entorno.db);
        const r = await pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, otrosDatos: "Lo vio Luis" });
        await sql`drop trigger falla_t473 on ${nombre}`.execute(entorno.db);
        expect(r.statusCode, tabla).toBe(500);
        expect(await foto(), tabla).toEqual(inicial);
      }
    } finally {
      await sql`drop function pg_temp_falla_t473() cascade`.execute(entorno.db);
    }
    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, otrosDatos: "Lo vio Luis" }));
    expect(await foto()).toEqual({ otros_datos: "Lo vio Luis", textos: 1, auditados: 2 });
  });

  it("REQ-SUC-016: editar el informe toma primero el suceso y después el informe, como el cierre: a la vez no se traban", async () => {
    const usuario = concesionarioDe("emp-aud-candados");
    const crear = crearCon(usuario);
    const { id } = await crear("/sucesos", datosDelSuceso());
    const informe = await crear(`/sucesos/${id}/investigacion`, { conclusiones: "Fue Ana" });
    let edicion: Promise<LightMyRequestResponse> | undefined;
    // El orden de `cerrarSuceso`: el suceso y después el informe, con la edición esperando en el medio.
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select 1 from sucesos.sucesos where id = ${id} for update`.execute(trx);
      edicion = pedir(usuario, "PATCH", `/sucesos/investigaciones/${informe.id}`, {
        version: 1,
        conclusiones: "Fue Luis",
      });
      await expect
        .poll(async () => {
          const { rows } = await sql`select 1 from pg_locks l join pg_stat_activity a using (pid)
            where not l.granted and a.datname = current_database()`.execute(entorno.db);
          return rows.length;
        })
        .toBeGreaterThan(0);
      await sql`select 1 from sucesos.informes_de_investigacion where id = ${informe.id} for share`.execute(trx);
    });
    const r = await edicion;
    expect(r?.statusCode, r?.body).toBe(200);
  });
});

describe("la autoridad y el motivo de un acceso (T1-473)", () => {
  it("REQ-SUC-017: la autoridad y el motivo de un pedido de expediente y el motivo de una lectura quedan en su tabla, con su id en la auditoría y sin el valor en ningún rastro", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    const { id } = await crearCon(usuario)("/sucesos", datosDelSuceso());
    const conRol = { ...usuario, id: "u-aud-acceso", roles: ["concesionario", "datos_reservados"] } satisfies Usuario;
    const pedido = { autoridad: "Dra. Olga Requirente, fiscal", motivo: "Oficio que firma Olga Requirente" };
    await ok(pedir(usuario, "POST", `/sucesos/${id}/exportacion`, pedido));
    await ok(pedir(conRol, "POST", `/sucesos/${id}/datos-reservados/lecturas`, { motivo: "Lo pidió Olga Requirente" }));

    const [exportada] = (await auditadoPor(usuario)).filter((r) => r.accion === "exportar");
    expect(exportada?.despues).toMatchObject({ autoridad: RESERVADO, motivo: RESERVADO, incluyeReservados: false });
    expect(await entorno.textosGuardados(exportada?.despues)).toEqual(pedido);
    const [leida] = (await auditadoPor(conRol)).filter((r) => r.accion === "leer");
    expect(leida?.despues).toMatchObject({ sucesoId: id, motivo: RESERVADO });
    expect(await entorno.textosGuardados(leida?.despues)).toEqual({ motivo: "Lo pidió Olga Requirente" });

    const { rows } = await sql`
      select distinct tipo, conservar_hasta::text from sucesos.textos_de_la_auditoria
      where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ tipo: "acceso", conservar_hasta: "2087-02-28" }]);
    const { auditoria, outbox } = await rastros();
    for (const dato of ["Requirente", ...Object.values(pedido).map(huellaDe)]) {
      expect([...auditoria, ...outbox].filter((fila) => fila.includes(dato))).toEqual([]);
    }

    // Quién pidió o leyó no es del expediente ni del módulo: esas filas no salen en ninguna de las dos exportaciones.
    for (const respuesta of [
      ok(pedir(conRol, "POST", `/sucesos/${id}/exportacion`, { ...pedido, incluirReservados: true, formato: "json" })),
      ok(pedir(conRol, "GET", "/sucesos/exportacion?formato=json")),
    ]) {
      const { archivos } = await respuesta;
      const tabla = archivos.find((a: { archivo: string }) => a.archivo === "textos_de_la_auditoria.json");
      expect(JSON.parse(tabla.contenido)).toEqual([]);
      expect(JSON.stringify(archivos)).not.toContain("Requirente");
    }
  });

  it("REQ-SUC-017: un motivo con un carácter que la base no guarda responde 422 y no deja nada", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    const conRol = { ...usuario, roles: ["concesionario", "datos_reservados"] } satisfies Usuario;
    const { id } = await crearCon(usuario)("/sucesos", datosDelSuceso());
    const lectura = await pedir(conRol, "POST", `/sucesos/${id}/datos-reservados/lecturas`, { motivo: "a\u0000b" });
    expect(lectura.statusCode, lectura.body).toBe(422);
    const { rows } = await sql`select 1 from sucesos.textos_de_la_auditoria where suceso_id = ${id}`.execute(
      entorno.db,
    );
    expect(rows).toEqual([]);
  });
});

/** SHA-256 de un texto, como lo guarda la validación de la difusión. */
function huellaDe(texto: string) {
  return createHash("sha256").update(texto).digest("hex");
}
