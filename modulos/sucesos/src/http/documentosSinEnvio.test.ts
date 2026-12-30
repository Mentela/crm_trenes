// Un documento emitido para la CNRT y sin ningún envío registrado, o con todos anulados porque nunca se mandó (T1-553), lo ve
// solo el concesionario (T1-495; REQ-SUC-014 y REQ-SUC-018; contrato 7.6.5.1; Ley 25.326, art. 4). Por la API, atendida con `crm_app` (ADR 0011) y contra PostgreSQL y un almacén reales (ADR
// 0006). Se recorre cada ruta que muestra un documento, su contenido o que existe.
import { randomUUID } from "node:crypto";
import { sql } from "@crm/db";
import { type ConsultaAuditable, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerDocumentoALaCnrt, listarDocumentosALaCnrt } from "../aplicacion/index.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

const HOY = "2027-09-10T12:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const EMPRESA = "emp-sin-envio";
const TODO = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

const concesionario: Usuario = { ...concesionarioDe(EMPRESA), alcance: TODO };
/** Los roles que no son del concesionario, con el alcance más amplio: el que ya les dejaba ver todos los documentos. */
const EXTERNOS: [string, Usuario][] = [
  ["la CNRT", CNRT],
  ["un subcontratista", { ...subcontratistaDe(EMPRESA, []), alcance: TODO }],
  ["un operador", { ...operadorDe(EMPRESA), alcance: TODO }],
];

type Documento = { id: string; huella: string; periodo: string; corte: string };

let entorno: Entorno;
const consultas: ConsultaAuditable[] = [];

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    conAlmacen: true,
    auditarConsulta: async (consulta) => {
      consultas.push(consulta);
    },
  });
  entorno.dependencias.db = entorno.base.dbApp;
});
afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body.slice(0, 500)).toBe(estado);
  return r.json();
}

// Cada documento, de un día distinto: así un listado por período mira uno solo.
let dia = 0;
const proximoDia = () => new Date(Date.UTC(2027, 2, 1 + dia++)).toISOString().slice(0, 10);
const emitir = (cambios: Record<string, string> = {}): Promise<Documento> =>
  ok(
    pedir(concesionario, "POST", DOCUMENTOS, {
      tipo: "parte_diario",
      linea: "belgrano",
      periodo: proximoDia(),
      corte: "2027-09-10T11:00:00-03:00",
      ...cambios,
    }),
    201,
  );
const cuerpoDelEnvio = (huella: string) => ({
  huella,
  enviadoEn: HOY,
  canal: "correo_electronico",
  destinatario: "partes@cnrt.example",
  constancia: "Message-ID 1@concesionaria.example",
});
const enviar = (d: Documento): Promise<{ id: string }> =>
  ok(pedir(concesionario, "POST", `${DOCUMENTOS}/${d.id}/envios`, cuerpoDelEnvio(d.huella)), 201);
/** Las causas que dicen que ese documento no se mandó, y las que no lo dicen (T1-553). */
const NUNCA_SE_MANDO = ["cargado_por_error", "documento_equivocado"] as const;
const PUDO_MANDARSE = ["rebotado", "otra"] as const;
const anular = (envioId: string, causa: string) =>
  ok(
    pedir(concesionario, "POST", `${ENVIOS}/${envioId}/anulacion`, {
      causa,
      motivo: "Se mandó el parte de otro día",
    }),
    201,
  );
/** Un documento con un envío por causa, todos anulados. */
async function anuladoPor(...causas: string[]) {
  const documento = await emitir();
  const envios: string[] = [];
  for (const causa of causas) {
    const { id } = await enviar(documento);
    await anular(id, causa);
    envios.push(id);
  }
  return { documento, envios };
}
const listar = (quien: Usuario, consulta: string) => ok(pedir(quien, "GET", `${DOCUMENTOS}?${consulta}`));
const ids = (pagina: { documentos: Documento[] }) => pagina.documentos.map((d) => d.id);
const RUTAS = ["", "/pdf", "/verificacion"];

/** El envío en plazo según la hora declarada, cargado tarde con su acuse: lo decide un Jefe de UP. */
const JEFE: Usuario = { ...concesionario, id: "u-jefe-sin-envio", cargos: [{ cargo: "jefe_up", linea: "belgrano" }] };
const siguiente = (dia: string) => new Date(Date.parse(dia) + 86_400_000).toISOString().slice(0, 10);
/** Emitido en plazo, al día siguiente del parte. */
async function emitirEnPlazo(periodo: string, hora: string) {
  const corte = `${siguiente(periodo)}T${hora}:00-03:00`;
  entorno.dependencias.reloj = relojFijo(corte);
  try {
    return await emitir({ periodo, corte });
  } finally {
    entorno.dependencias.reloj = relojFijo(HOY);
  }
}
const tardio = ({ huella, periodo }: Documento) => ({
  ...cuerpoDelEnvio(huella),
  enviadoEn: `${siguiente(periodo)}T12:00:00-03:00`,
  archivo: { tipo: "application/pdf", contenido: Buffer.from(`%PDF-1.7\n${randomUUID()}`).toString("base64") },
});
async function rechazadoYAnulado(causa: string) {
  const documento = await emitirEnPlazo(proximoDia(), "08:00");
  const { id } = await ok(pedir(concesionario, "POST", `${DOCUMENTOS}/${documento.id}/envios`, tardio(documento)), 201);
  const decision = { decision: "rechazada", fundamento: "El acuse no trae la hora del servidor de correo" };
  const { validacion } = await ok(pedir(JEFE, "POST", `${ENVIOS}/${id}/validacion`, decision), 201);
  await ok(
    pedir(concesionario, "POST", `${ENVIOS}/${id}/anulacion`, {
      causa,
      motivo: "Se cargó el acuse de otro parte",
      validacionId: validacion.id,
    }),
    201,
  );
  return { documento, envio: id as string, rechazo: validacion.id as string };
}

const exportar = async (quien: Usuario) => {
  const r = await pedir(quien, "GET", "/sucesos/exportacion?formato=json");
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  const { archivos } = r.json() as { archivos: { archivo: string; contenido: string }[] };
  const de = (tabla: string): Record<string, string>[] =>
    JSON.parse(archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null");
  return {
    cuerpo: r.body,
    documentos: de("documentos_a_la_cnrt").map((f) => f.id),
    informes: de("informes_registrados").map((f) => f.informe_id),
    envios: de("envios_a_la_cnrt").map((f) => f.id),
    validaciones: de("validaciones_de_envio_a_la_cnrt").map((f) => f.envio_id),
    anulaciones: de("anulaciones_de_envio_a_la_cnrt").map((f) => f.envio_id),
  };
};

/** Todo lo que se puede comparar de una respuesta, con el id pedido y el número de pedido (`traceId`) tapados. */
const sinElId = (r: LightMyRequestResponse, id: string) => {
  const { date: _date, ...encabezados } = r.headers;
  const cuerpo = r.body.replaceAll(id, "<id>").replace(/"traceId":"[^"]*"/, '"traceId":"<pedido>"');
  return { estado: r.statusCode, cuerpo, encabezados };
};

it("REQ-SUC-014: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe.each(EXTERNOS)("%s", (_quien, externo) => {
  it("REQ-SUC-018: un documento emitido y sin envío no figura en su listado, que responde como si no hubiera ninguno; el concesionario lo ve", async () => {
    const documento = await emitir();
    const delDia = `tipo=parte_diario&linea=belgrano&periodo=${documento.periodo}`;
    expect(await listar(externo, delDia)).toEqual({ veTodasLasEmpresas: true, documentos: [], siguiente: null });
    expect(ids(await listar(externo, "limite=200"))).not.toContain(documento.id);
    expect(ids(await listar(concesionario, delDia))).toEqual([documento.id]);
    for (const ruta of RUTAS) {
      expect((await pedir(concesionario, "GET", `${DOCUMENTOS}/${documento.id}${ruta}`)).statusCode, ruta).toBe(200);
    }
  });

  it.each<readonly [string, readonly string[]]>([
    ["sin envío", []],
    ...NUNCA_SE_MANDO.map((causa) => [`con su envío anulado por ${causa}`, [causa]] as const),
    ["con un envío anulado por cada una de esas causas", NUNCA_SE_MANDO],
  ])(
    "REQ-SUC-014: pedido por su id, %s responde igual que uno que no existe, y la consulta se audita igual",
    async (_caso, causas) => {
      const { documento } = await anuladoPor(...causas);
      const inexistente = `inf_${randomUUID()}`;
      const conSuConsulta = async (id: string, ruta: string) => {
        const antes = consultas.length;
        const r = await pedir(externo, "GET", `${DOCUMENTOS}/${id}${ruta}`);
        const auditadas = consultas
          .slice(antes)
          .map(({ traceId: _traceId, momento: _momento, ...c }) => ({ ...c, url: c.url.replaceAll(id, "<id>") }));
        return { respuesta: sinElId(r, id), auditadas };
      };
      for (const ruta of RUTAS) {
        const emitido = await conSuConsulta(documento.id, ruta);
        expect(emitido.respuesta.estado, ruta).toBe(404);
        expect(emitido, ruta).toEqual(await conSuConsulta(inexistente, ruta));
        expect(emitido.auditadas, ruta).toHaveLength(externo === CNRT ? 1 : 0);
      }
      // Registrar un envío tampoco los distingue.
      const registrar = async (id: string) =>
        sinElId(await pedir(externo, "POST", `${DOCUMENTOS}/${id}/envios`, cuerpoDelEnvio(documento.huella)), id);
      const alEmitido = await registrar(documento.id);
      expect(alEmitido.estado).toBe(externo === CNRT ? 403 : 404);
      expect(alEmitido).toEqual(await registrar(inexistente));
      // Es otro tipo de informe, pero está en la misma tabla de informes emitidos.
      const comoEstado = async (id: string) =>
        sinElId(await pedir(externo, "GET", `/sucesos/estado-de-situacion/${id}?empresa=${EMPRESA}`), id);
      expect((await comoEstado(documento.id)).estado).toBe(404);
      expect(await comoEstado(documento.id)).toEqual(await comoEstado(inexistente));
    },
  );

  it.each(PUDO_MANDARSE)(
    "REQ-SUC-014: con un envío registrado lo ve y lo baja, y lo sigue viendo si ese envío se anula por %s",
    async (causa) => {
      const documento = await emitir();
      const envio = await enviar(documento);
      const loVe = async () => {
        const visto = await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`));
        expect(visto.envios.map((e: { id: string }) => e.id)).toEqual([envio.id]);
        expect(ids(await listar(externo, `periodo=${documento.periodo}`))).toEqual([documento.id]);
        const pdf = await pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}/pdf`);
        expect(pdf.statusCode).toBe(200);
        expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
        expect((await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}/verificacion`))).coincide).toBe(true);
        return visto;
      };
      expect((await loVe()).envios[0].anulacion).toBeNull();
      await anular(envio.id, causa);
      expect((await loVe()).envios[0].anulacion).toMatchObject({ causa });
    },
  );

  it.each(NUNCA_SE_MANDO)(
    "REQ-SUC-014: si su único envío se anula por %s deja de verlo en el listado, y el concesionario lo ve con su envío; si después se manda, lo vuelve a ver",
    async (causa) => {
      const { documento, envios } = await anuladoPor(causa);
      const delDia = `periodo=${documento.periodo}`;
      expect(await listar(externo, delDia)).toEqual({ veTodasLasEmpresas: true, documentos: [], siguiente: null });
      expect(ids(await listar(concesionario, delDia))).toEqual([documento.id]);
      const suyo = await ok(pedir(concesionario, "GET", `${DOCUMENTOS}/${documento.id}`));
      expect(suyo.envios).toMatchObject([{ id: envios[0], anulacion: { causa } }]);
      for (const ruta of RUTAS) {
        expect((await pedir(concesionario, "GET", `${DOCUMENTOS}/${documento.id}${ruta}`)).statusCode, ruta).toBe(200);
      }
      const otro = await enviar(documento);
      expect(ids(await listar(externo, delDia))).toEqual([documento.id]);
      // Enviado, se ve con todo su historial.
      const visto = await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`));
      expect(visto.envios.map((e: { id: string }) => e.id).sort()).toEqual([...envios, otro.id].sort());
    },
  );

  it.each(PUDO_MANDARSE.flatMap((pudo) => NUNCA_SE_MANDO.map((nunca) => [pudo, nunca] as const)))(
    "REQ-SUC-014: con un envío anulado por %s y otro por %s lo sigue viendo",
    async (pudo, nunca) => {
      const { documento, envios } = await anuladoPor(nunca, pudo);
      expect(ids(await listar(externo, `periodo=${documento.periodo}`))).toEqual([documento.id]);
      for (const ruta of RUTAS) {
        expect((await pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}${ruta}`)).statusCode, ruta).toBe(200);
      }
      const { envios: suyos, anulaciones } = await exportar(externo);
      expect(suyos).toEqual(expect.arrayContaining(envios));
      expect(anulaciones).toEqual(expect.arrayContaining(envios));
    },
  );

  it.each(NUNCA_SE_MANDO)(
    "REQ-SUC-014: el envío anulado por %s, pedido por su id, responde igual que uno que no existe",
    async (causa) => {
      const { envios } = await anuladoPor(causa);
      const responde = async (id: string) =>
        Promise.all(
          [
            pedir(externo, "GET", `${ENVIOS}/${id}/archivo`),
            pedir(externo, "POST", `${ENVIOS}/${id}/anulacion`, { causa, motivo: "Se cargó en el parte de otro día" }),
            pedir(externo, "POST", `${ENVIOS}/${id}/validacion`, {
              decision: "aprobada",
              fundamento: "El acuse lo prueba",
            }),
          ].map(async (r) => sinElId(await r, id)),
        );
      const alAnulado = await responde(envios[0] as string);
      expect(alAnulado.map((r) => r.estado)).toEqual(externo === CNRT ? [404, 403, 403] : [404, 404, 404]);
      expect(alAnulado).toEqual(await responde(`env_${randomUUID()}`));
    },
  );

  it("REQ-SUC-014: de dos cortes del mismo período ve solo el enviado, y el listado paginado no cuenta los otros", async () => {
    const enviado = await emitir();
    await enviar(enviado);
    const { periodo } = enviado;
    const otro = await emitir({ periodo, corte: "2027-09-10T11:30:00-03:00" });
    expect(await listar(externo, `periodo=${periodo}&limite=1`)).toMatchObject({
      documentos: [{ id: enviado.id }],
      siguiente: null,
    });
    expect((await pedir(externo, "GET", `${DOCUMENTOS}/${otro.id}`)).statusCode).toBe(404);
    const delConcesionario = await listar(concesionario, `periodo=${periodo}&limite=1`);
    expect(delConcesionario.siguiente).not.toBeNull();
    // Con todos los días: seguir los cursores da los que ve, sin huecos ni un documento sin envío.
    const vistos: string[] = [];
    let siguiente: string | null = null;
    do {
      const pagina: { documentos: Documento[]; siguiente: string | null } = await listar(
        externo,
        `limite=2${siguiente ? `&despuesDe=${siguiente}` : ""}`,
      );
      expect(pagina.documentos.length).toBeGreaterThan(0);
      if (pagina.siguiente) expect(pagina.documentos).toHaveLength(2);
      vistos.push(...ids(pagina));
      siguiente = pagina.siguiente;
    } while (siguiente);
    // T1-553: tampoco los que tienen todos sus envíos anulados porque no se mandaron.
    const { rows } = await sql<{ id: string }>`
      select distinct e.documento_id as id from sucesos.envios_a_la_cnrt e
      left join sucesos.anulaciones_de_envio_a_la_cnrt a on a.envio_id = e.id
      where a.id is null or a.causa in ('rebotado', 'otra')`.execute(entorno.db);
    expect(vistos.sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it("REQ-SUC-016: su exportación del módulo no lleva el documento sin envío ni que se emitió; la del concesionario, sí", async () => {
    const documento = await emitir();
    // Otro informe registrado, que no es un documento para la CNRT: sale igual que antes.
    const estado = await ok(
      pedir(concesionario, "POST", "/sucesos/estado-de-situacion", {
        linea: "belgrano",
        corte: `${documento.periodo}T23:00:00-03:00`,
      }),
      201,
    );
    const sin = await exportar(externo);
    expect(sin.cuerpo).not.toContain(documento.id);
    expect(sin.cuerpo).not.toContain(documento.huella);
    expect(sin.informes).toContain(estado.id);
    const delConcesionario = await exportar(concesionario);
    expect(delConcesionario.documentos).toContain(documento.id);
    expect(delConcesionario.informes).toContain(documento.id);

    await anular((await enviar(documento)).id, "rebotado");
    const con = await exportar(externo);
    expect(con.documentos).toContain(documento.id);
    expect(con.informes).toContain(documento.id);
  });

  it.each(NUNCA_SE_MANDO)(
    "REQ-SUC-016: con su envío anulado por %s, su exportación no lleva el documento, su emisión, el envío, su decisión ni su anulación; la del concesionario, sí",
    async (causa) => {
      const { documento, envios } = await anuladoPor(causa);
      const [envio] = envios as [string];
      // Con la decisión de un Jefe de UP: es la tercera tabla de los envíos.
      const { envio: decidido, documento: otro } = await rechazadoYAnulado(causa);
      const suya = await exportar(externo);
      for (const dato of [documento.id, documento.huella, envio, otro.id, decidido])
        expect(suya.cuerpo).not.toContain(dato);
      const { cuerpo: _, ...todo } = await exportar(concesionario);
      expect(todo).toEqual({
        documentos: expect.arrayContaining([documento.id, otro.id]),
        informes: expect.arrayContaining([documento.id, otro.id]),
        envios: expect.arrayContaining([envio, decidido]),
        validaciones: expect.arrayContaining([decidido]),
        anulaciones: expect.arrayContaining([envio, decidido]),
      });
    },
  );

  it.each(NUNCA_SE_MANDO)(
    "REQ-SUC-014: si el envío rechazado se anuló por %s y se mandó otro corte, ve que hubo un rechazo sin que se le nombre el documento",
    async (causa) => {
      const { documento, envio, rechazo } = await rechazadoYAnulado(causa);
      const corregido = await emitirEnPlazo(documento.periodo, "09:00");
      const nuevo = await ok(
        pedir(concesionario, "POST", `${DOCUMENTOS}/${corregido.id}/envios`, tardio(corregido)),
        201,
      );
      const visto = await pedir(externo, "GET", `${DOCUMENTOS}/${corregido.id}`);
      expect(visto.statusCode).toBe(200);
      expect(visto.json().envios).toMatchObject([
        { id: nuevo.id, aValidar: true, rechazoAnterior: { id: rechazo, envioId: null, documentoId: null } },
      ]);
      for (const dato of [documento.id, documento.huella, envio]) expect(visto.body).not.toContain(dato);
      const delJefe = await ok(pedir(JEFE, "GET", `${DOCUMENTOS}/${corregido.id}`));
      expect(delJefe.envios).toMatchObject([
        { puedeValidar: true, rechazoAnterior: { id: rechazo, envioId: envio, documentoId: documento.id } },
      ]);
    },
  );

  it("REQ-SUC-018: mientras el envío no se confirma no lo ve ni espera; confirmado, lo ve con su envío", async () => {
    const documento = await emitir();
    const delDia = `periodo=${documento.periodo}`;
    const envioId = `env_${randomUUID()}`;
    await entorno.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("sucesos.envios_a_la_cnrt")
        .values({
          id: envioId,
          empresa_id: EMPRESA,
          linea: "belgrano",
          tipo: "parte_diario",
          periodo: documento.periodo,
          documento_id: documento.id,
          huella: documento.huella,
          enviado_en: HOY,
          canal: "correo_electronico",
          destinatario: "partes@cnrt.example",
          constancia: "Acuse",
          registrado_por: `usuario:${concesionario.id}`,
          registrado_en: HOY,
          conservar_hasta: "2087-02-28",
        })
        .execute();
      expect(ids(await listar(externo, delDia))).toEqual([]);
      expect((await pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`)).statusCode).toBe(404);
    });
    expect((await listar(externo, delDia)).documentos).toMatchObject([
      { id: documento.id, remision: { cumplidaEn: new Date(HOY).toISOString() } },
    ]);
    const visto = await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`));
    expect(visto.envios.map((e: { id: string }) => e.id)).toEqual([envioId]);
  });
});

// El verificador ya rechaza estos usuarios; si uno llegara igual, se lo trata como externo y no como interno.
it.each([
  ["concesionario y CNRT", ["concesionario", "cnrt"]],
  ["concesionario y operador", ["concesionario", "operador"]],
  ["ningún rol del concesionario", ["operador", "subcontratista"]],
] as const)("REQ-SUC-014: con %s no ve un documento sin envío", async (_nombre, roles) => {
  const documento = await emitir();
  const mezclado: Usuario = { ...concesionario, roles };
  await expect(leerDocumentoALaCnrt(entorno.dependencias, mezclado, documento.id)).rejects.toMatchObject({
    estado: 404,
  });
  const { documentos } = await listarDocumentosALaCnrt(entorno.dependencias, mezclado, { periodo: documento.periodo });
  expect(documentos).toEqual([]);
});

it("REQ-SUC-014: el OpenAPI dice con qué causas la anulación deja el documento solo para el concesionario", () => {
  const { paths } = entorno.app.swagger() as {
    paths: Record<string, Record<string, { description?: string }>>;
  };
  const DE_UNO = ["", "/pdf", "/verificacion"].map((ruta) => [`${DOCUMENTOS}/{id}${ruta}`, "get"] as const);
  for (const [ruta, metodo] of [[DOCUMENTOS, "get"], ...DE_UNO, [`${ENVIOS}/{id}/anulacion`, "post"]] as const) {
    for (const causa of NUNCA_SE_MANDO) expect(paths[ruta]?.[metodo]?.description, ruta).toContain(`\`${causa}\``);
  }
});
