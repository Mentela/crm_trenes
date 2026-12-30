// Que se registró un envío y se anuló lo ve también quien dejó de ver el documento (T1-633; REQ-SUC-014 y REQ-SUC-016;
// contrato 7.6.5.1 y 24), sin nada que lo nombre (Ley 25.326, art. 4). Por la API, atendida con `crm_app` (ADR 0011) y contra
// PostgreSQL y un almacén reales (ADR 0006). Qué documento ve cada uno está en `documentosSinEnvio.test.ts` (T1-553).
import { createHash, randomUUID } from "node:crypto";
import { sql } from "@crm/db";
import { type ConsultaAuditable, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarPartesSinEnviar } from "../aplicacion/index.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

const REGISTRADO = "2027-09-10T12:00:00-03:00";
const ANULADO = "2027-09-10T15:20:00-03:00";
const CORTE = "2027-09-10T11:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const ANULADOS = `${ENVIOS}/anulados`;
const ARCHIVO = "envios_anulados_sin_documento.json";
const EMPRESA = "emp-envio-anulado";
const DESTINATARIO = "partes-anulados@cnrt.example";
const CONSTANCIA = "Message-ID 633@concesionaria.example";
const MOTIVO = "Se mandó el parte de otro día";
const TODO = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

const concesionario: Usuario = { ...concesionarioDe(EMPRESA), alcance: TODO };
const EXTERNOS: [string, Usuario][] = [
  ["la CNRT", CNRT],
  ["un subcontratista", { ...subcontratistaDe(EMPRESA, []), alcance: TODO }],
  ["un operador", { ...operadorDe(EMPRESA), alcance: TODO }],
];
/** Las causas con las que el documento deja de verse, y las que no (T1-553). */
const NUNCA_SE_MANDO = ["cargado_por_error", "documento_equivocado"] as const;
const PUDO_MANDARSE = ["rebotado", "otra"] as const;

type Documento = { id: string; huella: string; tipo: string; linea: string; periodo: string; corte: string };

let entorno: Entorno;
const consultas: ConsultaAuditable[] = [];

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(REGISTRADO),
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

let dia = 0;
const proximoDia = () => new Date(Date.UTC(2027, 2, 1 + dia++)).toISOString().slice(0, 10);
const emitir = (cambios: Record<string, string> = {}): Promise<Documento> =>
  ok(
    pedir(concesionario, "POST", DOCUMENTOS, {
      tipo: "parte_diario",
      linea: "belgrano",
      periodo: proximoDia(),
      corte: CORTE,
      ...cambios,
    }),
    201,
  );
const enviar = (d: Documento): Promise<{ id: string }> =>
  ok(
    pedir(concesionario, "POST", `${DOCUMENTOS}/${d.id}/envios`, {
      huella: d.huella,
      enviadoEn: REGISTRADO,
      canal: "correo_electronico",
      destinatario: DESTINATARIO,
      constancia: CONSTANCIA,
    }),
    201,
  );
async function anular(envioId: string, causa: string) {
  entorno.dependencias.reloj = relojFijo(ANULADO);
  try {
    await ok(pedir(concesionario, "POST", `${ENVIOS}/${envioId}/anulacion`, { causa, motivo: MOTIVO }), 201);
  } finally {
    entorno.dependencias.reloj = relojFijo(REGISTRADO);
  }
}
/** Un documento con su único envío anulado. */
async function anuladoPor(causa: string, cambios: Record<string, string> = {}) {
  const documento = await emitir(cambios);
  const envio = (await enviar(documento)).id;
  await anular(envio, causa);
  return { documento, envio };
}

const consulta = ({ tipo, linea, periodo }: Pick<Documento, "tipo" | "linea" | "periodo">) =>
  `tipo=${tipo}&linea=${linea}&periodo=${periodo}`;
const anulados = (quien: Usuario, d: Documento) => pedir(quien, "GET", `${ANULADOS}?${consulta(d)}`);
const documentosDe = async (quien: Usuario, d: Documento): Promise<string[]> =>
  (await ok(pedir(quien, "GET", `${DOCUMENTOS}?${consulta(d)}`))).documentos.map((x: Documento) => x.id);

/** Lo único que se muestra de un envío anulado. */
const rastro = ({ tipo, linea, periodo }: Documento, causa: string) => ({
  tipo,
  linea,
  periodo,
  registradoEn: new Date(REGISTRADO).toISOString(),
  anuladoEn: new Date(ANULADO).toISOString(),
  causa,
});
const NINGUNO = { veTodasLasEmpresas: true, envios: [] };

async function anulacionDe(envio: string): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select id from sucesos.anulaciones_de_envio_a_la_cnrt where envio_id = ${envio}`.execute(entorno.db);
  return rows[0]?.id as string;
}

/** Nada de esto puede salir: el documento, el envío, la anulación, a quién, la constancia, el motivo, quién ni el corte. */
async function sinNombrarlo(cuerpo: string, { documento, envio }: { documento: Documento; envio: string }) {
  const uuids = [documento.id, envio, await anulacionDe(envio)].map((id) => id.replace(/^[a-z]+_/, ""));
  const actor = concesionario.id;
  // Como sale en una respuesta y como lo escriben las tablas de la exportación.
  const corte = new Date(documento.corte).toISOString();
  const enTabla = corte.replace("T", " ").replace(".000Z", "+00");
  for (const dato of [...uuids, documento.huella, DESTINATARIO, CONSTANCIA, MOTIVO, actor, corte, enTabla]) {
    expect(cuerpo).not.toContain(dato);
  }
}

async function exportar(quien: Usuario, formato = "json") {
  const r = await pedir(quien, "GET", `/sucesos/exportacion?formato=${formato}`);
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  const { archivos, manifiesto } = r.json() as {
    archivos: { archivo: string; contenido: string }[];
    manifiesto: { archivos: { archivo: string; huella: string; tipo: string }[] };
  };
  const contenido = archivos.find((a) => a.archivo === ARCHIVO)?.contenido ?? "null";
  return {
    contenido,
    envios: JSON.parse(contenido) as ReturnType<typeof rastro>[] | null,
    enElManifiesto: manifiesto.archivos.find((a) => a.archivo === ARCHIVO),
  };
}

/** La exportación entera después de que corrió la alerta del día sin parte, y sus filas de `alertas_de_remision`. */
async function exportarConAlertas(quien: Usuario, formato = "json") {
  await avisarPartesSinEnviar(entorno.dependencias);
  const r = await pedir(quien, "GET", `/sucesos/exportacion?formato=${formato}`);
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  const { archivos } = r.json() as { archivos: { archivo: string; contenido: string }[] };
  const de = (archivo: string) => archivos.find((a) => a.archivo === archivo)?.contenido ?? "";
  const alertas = de(`alertas_de_remision.${formato}`);
  return {
    /** Todos los archivos del paquete, con el manifiesto. */
    todo: archivos.map((a) => `${a.archivo}\n${a.contenido}`).join("\n"),
    cuantos: archivos.length,
    alertas,
    alertaDe: ({ periodo }: Documento) =>
      (JSON.parse(alertas) as Record<string, string | null>[]).filter((a) => a.periodo === periodo),
    manifiesto: JSON.parse(de("manifiesto.json")) as {
      tablas: { tabla: string; huella: string }[];
      columnasTratadas?: string[];
    },
  };
}
/** Un corte que no comparte con ningún documento a la vista. */
let segundo = 0;
const corteUnico = () => `2027-09-10T09:30:${String(segundo++).padStart(2, "0")}-03:00`;

it("REQ-SUC-014: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe.each(EXTERNOS)("%s", (_quien, externo) => {
  it.each(NUNCA_SE_MANDO)(
    "REQ-SUC-014: anulado el único envío por %s, ve que se registró, cuándo, cuándo se anuló y la causa, sin nada que nombre el documento, que sigue en 404",
    async (causa) => {
      const caso = await anuladoPor(causa);
      const { documento } = caso;
      expect(await documentosDe(externo, documento)).toEqual([]);
      const antes = consultas.length;
      const r = await anulados(externo, documento);
      expect(await ok(Promise.resolve(r))).toEqual({ veTodasLasEmpresas: true, envios: [rastro(documento, causa)] });
      expect(consultas.length - antes).toBe(externo === CNRT ? 1 : 0);
      await sinNombrarlo(r.body, caso);
      await sinNombrarlo(JSON.stringify(r.headers), caso);
      for (const ruta of ["", "/pdf", "/verificacion"]) {
        expect((await pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}${ruta}`)).statusCode, ruta).toBe(404);
      }
    },
  );

  it.each(PUDO_MANDARSE)(
    "REQ-SUC-014: anulado por %s, el documento sigue a la vista con su envío y su causa, y no figura entre los que perdieron el documento",
    async (causa) => {
      const { documento, envio } = await anuladoPor(causa);
      expect(await ok(anulados(externo, documento))).toEqual(NINGUNO);
      expect(await documentosDe(externo, documento)).toEqual([documento.id]);
      const visto = await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`));
      expect(visto.envios).toMatchObject([
        {
          id: envio,
          registradoEn: new Date(REGISTRADO).toISOString(),
          anulacion: { causa, anuladoEn: new Date(ANULADO).toISOString(), motivo: null, anuladoPor: null },
        },
      ]);
      expect((await exportar(externo)).envios).not.toContainEqual(rastro(documento, causa));
    },
  );

  it("REQ-SUC-014: con otro corte enviado en el período ve los dos: el documento enviado y el envío anulado del otro", async () => {
    const caso = await anuladoPor("documento_equivocado");
    const { periodo } = caso.documento;
    const correcto = await emitir({ periodo, corte: "2027-09-10T11:30:00-03:00" });
    await enviar(correcto);
    expect(await documentosDe(externo, correcto)).toEqual([correcto.id]);
    const r = await anulados(externo, correcto);
    expect(r.json().envios).toEqual([rastro(correcto, "documento_equivocado")]);
    await sinNombrarlo(r.body, caso);
  });

  it("REQ-SUC-014: si el mismo documento se vuelve a enviar, el anulado se ve en el documento y no dos veces", async () => {
    const { documento, envio } = await anuladoPor("cargado_por_error");
    const { id: otro } = await enviar(documento);
    expect(await ok(anulados(externo, documento))).toEqual(NINGUNO);
    const visto = await ok(pedir(externo, "GET", `${DOCUMENTOS}/${documento.id}`));
    expect(visto.envios.map((e: { id: string }) => e.id).sort()).toEqual([envio, otro].sort());
  });

  it("REQ-SUC-018: de un documento emitido y sin envío responde igual que de un período sin ninguno", async () => {
    const emitido = await emitir();
    const respuesta = await ok(anulados(externo, emitido));
    expect(respuesta).toEqual(NINGUNO);
    expect(respuesta).toEqual(await ok(anulados(externo, { ...emitido, periodo: "2026-01-01" })));
  });

  it("REQ-SUC-014: también de un registro semestral", async () => {
    // Con otro corte por cada uno: el registro del semestre es uno solo.
    const minuto = 10 + EXTERNOS.findIndex(([, e]) => e === externo);
    const corte = `2027-09-10T10:${minuto}:00-03:00`;
    const { documento } = await anuladoPor("documento_equivocado", { tipo: "registro_semestral", periodo: "1", corte });
    const { envios } = await ok(anulados(externo, documento));
    expect(envios).toHaveLength(minuto - 9);
    expect(envios).toContainEqual(rastro(documento, "documento_equivocado"));
  });

  it.each(["json", "csv"])(
    "REQ-SUC-016: su exportación del módulo en %s lleva los mismos datos, con su huella en el manifiesto, sin nombrar el documento",
    async (formato) => {
      const porError = await anuladoPor("cargado_por_error");
      const equivocado = await anuladoPor("documento_equivocado");
      const { contenido, envios, enElManifiesto } = await exportar(externo, formato);
      expect(envios).toEqual(
        expect.arrayContaining([
          rastro(porError.documento, "cargado_por_error"),
          rastro(equivocado.documento, "documento_equivocado"),
        ]),
      );
      for (const fila of envios ?? []) {
        expect(Object.keys(fila)).toEqual(["tipo", "linea", "periodo", "registradoEn", "anuladoEn", "causa"]);
      }
      expect(enElManifiesto).toEqual({
        archivo: ARCHIVO,
        huella: createHash("sha256").update(contenido).digest("hex"),
        tipo: "envios_anulados",
      });
      for (const caso of [porError, equivocado]) await sinNombrarlo(contenido, caso);
    },
  );

  it.each(NUNCA_SE_MANDO.flatMap((causa) => (["json", "csv"] as const).map((formato) => [causa, formato] as const)))(
    "REQ-SUC-014: anulado por %s y dada la alerta del día sin parte, ningún archivo de su exportación en %s nombra el documento, el envío ni la anulación",
    async (causa, formato) => {
      const caso = await anuladoPor(causa, { corte: corteUnico() });
      const { todo, cuantos, alertas, manifiesto } = await exportarConAlertas(externo, formato);
      expect(cuantos).toBeGreaterThan(30);
      // La alerta sale igual, con la empresa, que no nombra el documento.
      const periodo = new RegExp(`[",]${caso.documento.periodo}[",]`);
      const suya = alertas.split("\n").filter((fila) => periodo.test(fila));
      expect(suya).toHaveLength(1);
      expect(suya[0]).toContain(EMPRESA);
      await sinNombrarlo(todo, caso);
      expect(manifiesto.tablas.find((t) => t.tabla === "alertas_de_remision")?.huella).toBe(
        createHash("sha256").update(alertas).digest("hex"),
      );
    },
  );

  it.each(PUDO_MANDARSE)(
    "REQ-SUC-014: anulado por %s, la alerta de su exportación nombra la anulación, que lee en el documento; sin ver el documento, no",
    async (causa) => {
      const { documento, envio } = await anuladoPor(causa);
      const anulacion = await anulacionDe(envio);
      expect((await exportarConAlertas(externo)).alertaDe(documento)).toMatchObject([{ anulacion_id: anulacion }]);
      const limitado = { ...externo, alcance: { ...TODO, empresas: [EMPRESA] } };
      const suya = await exportarConAlertas(limitado);
      expect(suya.alertaDe(documento)).toMatchObject([{ empresa_id: EMPRESA, anulacion_id: null }]);
      expect(suya.todo).not.toContain(anulacion);
    },
  );

  it("REQ-SUC-014: sin la línea, las empresas o los ramales en su alcance no ve que se anuló, ni en la exportación", async () => {
    const { documento } = await anuladoPor("cargado_por_error");
    const conAlcance = (alcance: Partial<Usuario["alcance"]>): Usuario => ({
      ...externo,
      alcance: { ...TODO, ...alcance },
    });
    // Como el listado de documentos: a quien tiene el alcance limitado se le dice, haya o no alguno.
    for (const [quien, respuesta] of [
      [conAlcance({ lineas: ["urquiza"] }), NINGUNO],
      [conAlcance({ empresas: [EMPRESA] }), { veTodasLasEmpresas: false, envios: [] }],
      [conAlcance({ ramales: ["c3"] }), { veTodasLasEmpresas: false, envios: [] }],
    ] as const) {
      expect(await ok(anulados(quien, documento))).toEqual(respuesta);
      expect((await exportar(quien)).envios).toEqual([]);
    }
    expect((await ok(anulados(conAlcance({ lineas: ["belgrano"] }), documento))).envios).toHaveLength(1);
  });
});

it("REQ-SUC-014: el concesionario ve el documento con su envío anulado: no lo recibe aparte", async () => {
  const { documento, envio } = await anuladoPor("cargado_por_error");
  expect(await ok(anulados(concesionario, documento))).toEqual(NINGUNO);
  const visto = await ok(pedir(concesionario, "GET", `${DOCUMENTOS}/${documento.id}`));
  expect(visto.envios).toMatchObject([{ id: envio, anulacion: { causa: "cargado_por_error", motivo: MOTIVO } }]);
  expect((await exportar(concesionario)).envios).toEqual([]);
});

it.each([
  ["todas las empresas", concesionario],
  ["solo la suya", { ...concesionario, alcance: { ...TODO, empresas: [EMPRESA] } }],
])(
  "REQ-SUC-014: al concesionario con %s en su alcance la alerta le nombra la anulación, con cualquier causa",
  async (_alcance, quien) => {
    for (const causa of [...NUNCA_SE_MANDO, ...PUDO_MANDARSE]) {
      const { documento, envio } = await anuladoPor(causa);
      const { alertaDe, manifiesto } = await exportarConAlertas(quien);
      expect(alertaDe(documento), causa).toMatchObject([
        { empresa_id: EMPRESA, anulacion_id: await anulacionDe(envio) },
      ]);
      expect(manifiesto).not.toHaveProperty("columnasTratadas");
    }
  },
);

it("REQ-SUC-014: un pedido mal hecho responde 400 y no nombra el documento, el envío ni a quién se mandó", async () => {
  const caso = await anuladoPor("cargado_por_error");
  const { periodo } = caso.documento;
  for (const mala of [
    "",
    `linea=belgrano&periodo=${periodo}`,
    `tipo=parte_diario&periodo=${periodo}`,
    "tipo=parte_diario&linea=belgrano",
    `tipo=otro&linea=belgrano&periodo=${periodo}`,
    "tipo=parte_diario&linea=belgrano&periodo=ayer",
  ]) {
    const r = await pedir(CNRT, "GET", `${ANULADOS}?${mala}`);
    expect(r.statusCode, mala).toBe(400);
    await sinNombrarlo(r.body, caso);
  }
  // Con el id del envío anulado o con uno inventado, la misma respuesta.
  const porId = async (id: string) => {
    const r = await pedir(CNRT, "GET", `${ENVIOS}/${id}/archivo`);
    return [r.statusCode, r.body.replaceAll(id, "<id>").replace(/"traceId":"[^"]*"/, "")];
  };
  expect(await porId(caso.envio)).toEqual(await porId(`env_${randomUUID()}`));
});

it("REQ-SUC-014: el OpenAPI declara solo lo que se muestra de un envío anulado, y dice qué pasa con las otras causas", () => {
  type Esquema = { properties: Record<string, Esquema & { items: Esquema }> };
  const { paths } = entorno.app.swagger() as unknown as {
    paths: Record<
      string,
      { get: { description: string; responses: Record<string, { content: Record<string, { schema: Esquema }> }> } }
    >;
  };
  const ruta = paths[ANULADOS]?.get;
  const pagina = ruta?.responses["200"]?.content["application/json"]?.schema;
  expect(Object.keys(pagina?.properties ?? {})).toEqual(["veTodasLasEmpresas", "envios"]);
  expect(Object.keys(pagina?.properties.envios?.items.properties ?? {})).toEqual([
    "tipo",
    "linea",
    "periodo",
    "registradoEn",
    "anuladoEn",
    "causa",
  ]);
  for (const causa of [...NUNCA_SE_MANDO, ...PUDO_MANDARSE]) expect(ruta?.description).toContain(`\`${causa}\``);
});
