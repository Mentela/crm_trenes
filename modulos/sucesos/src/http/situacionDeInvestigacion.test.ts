// La investigación del suceso, aparte de su estado (T1-384; REQ-SUC-009 y REQ-SUC-012), por las rutas y contra
// PostgreSQL real (ADR 0006). Cada escenario usa su propia empresa. La presentación del informe conjunto a la CNRT se
// carga en la base: la ruta que la registra es de T1-74.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// La hora avanza con cada firma: `ahora` la fija el test.
let ahora = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: { ahora: () => new Date(ahora) } });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-06T10:00:00-03:00",
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Señal transpuesta" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

const alta = async (usuario: Usuario, cambios: Record<string, unknown> = {}): Promise<string> =>
  (await ok(pedir(usuario, "POST", "/sucesos", incidente(cambios)), 201)).id;

const abrirInforme = (usuario: Usuario, id: string) =>
  ok(
    pedir(usuario, "POST", `/sucesos/${id}/investigacion`, {
      causas: ["Lámpara quemada"],
      fundamentoSinMedidas: "La lámpara ya se reemplazó",
    }),
    201,
  );

const firmarInforme = (usuario: Usuario, informe: { id: string; version: number }) =>
  ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: informe.version }));

const abrirExpediente = (usuario: Usuario, id: string, conOperador: boolean, empresaOperadora?: string) =>
  ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
      conOperador,
      conDanos: false,
      pasoANivel: null,
      ...(empresaOperadora ? { empresaOperadora } : {}),
    }),
    201,
  );

async function vincular(usuario: Usuario, id: string) {
  const { convenios } = await ok(pedir(usuario, "GET", "/sucesos/convenios-de-pasajeros"));
  const convenio = convenios.find((c: { lineas: string[] }) => c.lineas.includes("belgrano"));
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, { convenio: convenio.id, tren: "Tren 301" }),
    201,
  );
}

/** Lo que dicen del suceso el detalle, el listado y el tablero: tienen que decir lo mismo. */
async function situacion(usuario: Usuario, id: string) {
  const detalle = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
  const { sucesos } = await ok(pedir(usuario, "GET", "/sucesos?limite=200"));
  const enElListado = sucesos.find((s: { id: string }) => s.id === id);
  expect(enElListado).toMatchObject({ estado: detalle.estado, investigacion: detalle.investigacion });
  if (detalle.estado !== "cerrado") {
    const tablero = await ok(pedir(usuario, "GET", "/sucesos/tablero?limite=200"));
    expect(tablero.sucesos.find((s: { id: string }) => s.id === id)).toMatchObject({
      estado: detalle.estado,
      investigacion: detalle.investigacion,
    });
  }
  return { estado: detalle.estado, investigacion: detalle.investigacion };
}

/** La comunicación con la que T1-74 va a registrar la presentación (0002-suceso.sql y 0016). */
async function comunicar(sucesoId: string, enviadaEn: string | null, tipo = "informe_conjunto", destino = "cnrt") {
  await entorno.db
    .insertInto("sucesos.comunicaciones_del_suceso")
    .values({
      id: `com_${crypto.randomUUID()}`,
      suceso_id: sucesoId,
      tipo: tipo as "informe_conjunto",
      destinatario: "Mesa de entradas",
      canal: "nota",
      asunto: "Informe conjunto final",
      texto: "Se presenta el informe conjunto final",
      huella: "a".repeat(64),
      destino,
      papel: "destinatario",
      enviada_en: enviadaEn,
      conservar_hasta: "2087-02-28",
      registrado_por: "usuario:prueba",
    })
    .execute();
}

describe("la investigación, aparte del estado", () => {
  it("REQ-SUC-009: sin abrir al registrarlo, en curso desde que se abre el informe sin normalizar, y concluida al firmarlo si no hubo operador (contrato 7.6.4.1 y 7.6.4.3)", async () => {
    const usuario = concesionarioDe("emp-sit-simple");
    const id = await alta(usuario);
    await abrirExpediente(usuario, id, false);
    expect(await situacion(usuario, id)).toEqual({ estado: "registrado", investigacion: "sin_abrir" });

    const informe = await abrirInforme(usuario, id);
    // El inmediatamente anterior a concluir: abierto, con sus causas, sin firmar.
    expect(await situacion(usuario, id)).toEqual({ estado: "registrado", investigacion: "en_curso" });

    await firmarInforme(usuario, informe);
    expect(await situacion(usuario, id)).toEqual({ estado: "registrado", investigacion: "concluida" });
  });

  it("REQ-SUC-009: la normalización no cambia la investigación, y abrir el informe después de normalizar no cambia el estado", async () => {
    const usuario = concesionarioDe("emp-sit-normalizado");
    const id = await alta(usuario);
    await abrirExpediente(usuario, id, false);
    const informado = await ok(pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: 1 }));
    expect(informado.investigacion).toBe("sin_abrir");
    await ok(
      pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, {
        normalizadoEn: "2027-07-06T11:00:00-03:00",
        version: informado.version,
      }),
      201,
    );
    expect(await situacion(usuario, id)).toEqual({ estado: "normalizado", investigacion: "sin_abrir" });
    const informe = await abrirInforme(usuario, id);
    expect(await situacion(usuario, id)).toEqual({ estado: "normalizado", investigacion: "en_curso" });
    await firmarInforme(usuario, informe);
    expect(await situacion(usuario, id)).toEqual({ estado: "normalizado", investigacion: "concluida" });
  });

  it("REQ-SUC-009: sin expediente todavía no consta si hubo un operador: con el informe firmado sigue en curso", async () => {
    const usuario = concesionarioDe("emp-sit-sin-exp");
    const id = await alta(usuario);
    await firmarInforme(usuario, await abrirInforme(usuario, id));
    expect((await situacion(usuario, id)).investigacion).toBe("en_curso");
    await abrirExpediente(usuario, id, false);
    expect((await situacion(usuario, id)).investigacion).toBe("concluida");
  });

  it("REQ-SUC-012: con operador, concluye recién con el informe conjunto firmado por las dos partes y presentado a la CNRT", async () => {
    const usuario = conCargos(concesionarioDe("emp-sit-operador"), { cargo: "responsable_concesionario" });
    const operador = conCargos(operadorDe("op-sit"), { cargo: "responsable_operador" });
    const id = await alta(usuario);
    await abrirExpediente(usuario, id, true, "op-sit");
    await firmarInforme(usuario, await abrirInforme(usuario, id));
    const investigacion = async () => (await situacion(usuario, id)).investigacion;
    // El informe interno firmado y el conjunto pendiente.
    expect(await investigacion()).toBe("en_curso");

    const documento = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
        tipo: "informe_conjunto_final",
        contenido: { causas: "Lámpara quemada", responsables: "Vía y Obras", medidas: "Reemplazo" },
      }),
      201,
    );
    const firmar = (quien: Usuario, firmante: string, version: number) =>
      ok(pedir(quien, "POST", `/sucesos/documentos/${documento.id}/firmas`, { firmante, version }), 201);
    ahora = "2027-07-09T10:00:00-03:00";
    await firmar(usuario, "concesionario", 1);
    // Presentado con una sola firma: no concluye, y tampoco cuando el operador firma después.
    await comunicar(id, "2027-07-09T11:00:00-03:00");
    expect(await investigacion()).toBe("en_curso");
    ahora = "2027-07-09T12:00:00-03:00";
    await firmar(operador, "operador", 1);
    expect(await investigacion()).toBe("en_curso");

    // Ni la comunicación sin enviar, ni la de otro tipo, ni la que fue a otro destino lo presentan a la CNRT.
    await comunicar(id, "2027-07-10T09:00:00-03:00", "hecho_relevante");
    await comunicar(id, "2027-07-10T09:00:00-03:00", "informe_conjunto", "concedente");
    expect(await investigacion()).toBe("en_curso");

    // El inmediatamente anterior ya pasó (firmado por las dos partes, sin presentar): presentado, concluye.
    const otro = await presentadoDespuesDeFirmar(usuario, operador);
    expect(otro.antes).toBe("en_curso");
    expect(otro.sinEnviar).toBe("en_curso");
    expect(otro.despues).toBe("concluida");

    // Corregir el informe conjunto deja una versión sin firmar: la investigación vuelve a estar en curso.
    await ok(
      pedir(usuario, "POST", `/sucesos/documentos/${otro.documentoId}/versiones`, {
        contenido: { causas: "Otra causa", responsables: "Vía y Obras", medidas: "Reemplazo" },
        motivo: "Se corrige la causa",
        version: 1,
      }),
      201,
    );
    expect((await situacion(usuario, otro.id)).investigacion).toBe("en_curso");
  });

  it.each([
    ["sin responsables ni medidas", { causas: "Lámpara quemada" }],
    ["con las medidas en blanco", { causas: "Lámpara quemada", responsables: "Vía y Obras", medidas: " \n\t" }],
  ])(
    "REQ-SUC-012: un informe conjunto %s no concluye la investigación aunque esté firmado y presentado",
    async (_caso, contenido) => {
      const usuario = conCargos(concesionarioDe("emp-sit-incompleto"), { cargo: "responsable_concesionario" });
      const operador = conCargos(operadorDe("op-sit"), { cargo: "responsable_operador" });
      const incompleto = await presentadoDespuesDeFirmar(usuario, operador, { contenido });
      expect(incompleto.despues).toBe("en_curso");
    },
  );

  it("REQ-SUC-009, REQ-SUC-012: con operador, el conjunto firmado y presentado no concluye hasta firmar el informe interno", async () => {
    const usuario = conCargos(concesionarioDe("emp-sit-sin-interno"), { cargo: "responsable_concesionario" });
    const operador = conCargos(operadorDe("op-sit"), { cargo: "responsable_operador" });
    const suceso = await presentadoDespuesDeFirmar(usuario, operador, { firmaElInterno: false });
    expect(suceso.despues).toBe("en_curso");
    await firmarInforme(usuario, suceso.informe);
    expect((await situacion(usuario, suceso.id)).investigacion).toBe("concluida");
  });

  it("REQ-SUC-012, REQ-SUC-028: vinculado a un convenio de pasajeros, con el expediente «sin operador» no concluye sin el informe conjunto; el filtro dice lo mismo", async () => {
    const usuario = concesionarioDe("emp-sit-convenio");
    const id = await alta(usuario);
    await abrirExpediente(usuario, id, false);
    await firmarInforme(usuario, await abrirInforme(usuario, id));
    expect((await situacion(usuario, id)).investigacion).toBe("concluida");
    await vincular(usuario, id);
    // El detalle, el listado y el tablero (`situacion`), y el filtro de los dos.
    expect((await situacion(usuario, id)).investigacion).toBe("en_curso");
    for (const ruta of ["/sucesos", "/sucesos/tablero"]) {
      const filtrados = async (valor: string) =>
        (await ok(pedir(usuario, "GET", `${ruta}?investigacion=${valor}`))).sucesos.map((s: { id: string }) => s.id);
      expect(await filtrados("en_curso"), ruta).toEqual([id]);
      expect(await filtrados("concluida"), ruta).toEqual([]);
    }
  });

  it("REQ-SUC-012, REQ-SUC-028: vinculado a un convenio, concluye con el informe conjunto firmado por las dos partes y presentado", async () => {
    const usuario = conCargos(concesionarioDe("emp-sit-convenio-ok"), { cargo: "responsable_concesionario" });
    const operador = conCargos(operadorDe("op-sit"), { cargo: "responsable_operador" });
    const suceso = await presentadoDespuesDeFirmar(usuario, operador);
    await vincular(usuario, suceso.id);
    expect((await situacion(usuario, suceso.id)).investigacion).toBe("concluida");
  });
});

/** Un suceso con operador y su informe conjunto firmado por las dos partes; después se envía a la CNRT. */
async function presentadoDespuesDeFirmar(
  usuario: Usuario,
  operador: Usuario,
  {
    contenido = { causas: "Lámpara quemada", responsables: "Vía y Obras", medidas: "Reemplazo" },
    firmaElInterno = true,
  }: { contenido?: Record<string, string>; firmaElInterno?: boolean } = {},
) {
  const id = await alta(usuario, { km: 220 });
  await abrirExpediente(usuario, id, true, "op-sit");
  const informe = await abrirInforme(usuario, id);
  if (firmaElInterno) await firmarInforme(usuario, informe);
  const documento = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "informe_conjunto_final",
      contenido,
    }),
    201,
  );
  for (const [quien, firmante] of [
    [usuario, "concesionario"],
    [operador, "operador"],
  ] as const) {
    await ok(pedir(quien, "POST", `/sucesos/documentos/${documento.id}/firmas`, { firmante, version: 1 }), 201);
  }
  const investigacion = async () => (await situacion(usuario, id)).investigacion;
  const antes = await investigacion();
  await comunicar(id, null, "informe_conjunto", "cnrt");
  const sinEnviar = await investigacion();
  await entorno.db
    .updateTable("sucesos.comunicaciones_del_suceso")
    .set({ enviada_en: ahora })
    .where("suceso_id", "=", id)
    .execute();
  return { id, informe, documentoId: documento.id as string, antes, sinEnviar, despues: await investigacion() };
}

describe("el listado y el filtro", () => {
  it("REQ-SUC-009: GET /sucesos y el tablero filtran por investigación y paginan lo filtrado", async () => {
    const usuario = concesionarioDe("emp-sit-filtro");
    const ids: Record<string, string[]> = { sin_abrir: [], en_curso: [], concluida: [] };
    for (let i = 0; i < 2; i++) {
      ids.sin_abrir?.push(await alta(usuario, { km: 10 + i }));
      const abierto = await alta(usuario, { km: 20 + i });
      await abrirInforme(usuario, abierto);
      ids.en_curso?.push(abierto);
      const firmado = await alta(usuario, { km: 30 + i });
      await abrirExpediente(usuario, firmado, false);
      await firmarInforme(usuario, await abrirInforme(usuario, firmado));
      ids.concluida?.push(firmado);
    }
    for (const ruta of ["/sucesos", "/sucesos/tablero"]) {
      for (const [investigacion, esperados] of Object.entries(ids)) {
        const vistos: { id: string; investigacion: string }[] = [];
        let cursor = "";
        do {
          const pagina = await ok(
            pedir(usuario, "GET", `${ruta}?investigacion=${investigacion}&limite=1${cursor && `&despuesDe=${cursor}`}`),
          );
          expect(pagina.sucesos.length).toBeLessThanOrEqual(1);
          vistos.push(...pagina.sucesos);
          cursor = pagina.siguiente ? encodeURIComponent(pagina.siguiente) : "";
        } while (cursor);
        expect(vistos.map((s) => s.id).sort(), `${ruta} ${investigacion}`).toEqual([...esperados].sort());
        expect(new Set(vistos.map((s) => s.investigacion))).toEqual(new Set([investigacion]));
      }
      expect((await pedir(usuario, "GET", `${ruta}?investigacion=cerrada`)).statusCode).toBe(400);
    }
  });

  it("REQ-SUC-009: el listado trae la investigación sin una consulta por suceso", async () => {
    const usuario = concesionarioDe("emp-sit-lote");
    const contar = async (ruta: string) => {
      const { db } = entorno.dependencias;
      let consultas = 0;
      entorno.dependencias.db = db.withPlugin({
        transformQuery: ({ node }) => node,
        // Una vez por consulta ejecutada (`transformQuery` también corre por cada subconsulta).
        transformResult: async ({ result }) => {
          consultas++;
          return result;
        },
      });
      try {
        await ok(pedir(usuario, "GET", ruta));
      } finally {
        entorno.dependencias.db = db;
      }
      return consultas;
    };
    await alta(usuario);
    expect(await contar("/sucesos")).toBe(1);
    const delTablero = await contar("/sucesos/tablero");
    for (let i = 0; i < 4; i++) await abrirInforme(usuario, await alta(usuario, { km: 50 + i }));
    expect(await contar("/sucesos")).toBe(1);
    expect(await contar("/sucesos/tablero")).toBe(delTablero);
  });

  it("REQ-SUC-009: otra empresa u otro ramal no se enteran de la investigación; la CNRT la ve", async () => {
    const usuario = concesionarioDe("emp-sit-alcance");
    const id = await alta(usuario);
    await abrirInforme(usuario, id);
    for (const ajeno of [
      concesionarioDe("emp-sit-ajena"),
      operadorDe("op-sit-ajena"),
      subcontratistaDe("emp-sit-alcance", ["c14"]),
    ]) {
      const detalle = await pedir(ajeno, "GET", `/sucesos/${id}`);
      expect(detalle.statusCode).toBe(404);
      expect(detalle.body).not.toContain("en_curso");
      for (const ruta of ["/sucesos", "/sucesos/tablero"]) {
        for (const filtro of ["sin_abrir", "en_curso", "concluida"]) {
          expect((await ok(pedir(ajeno, "GET", `${ruta}?investigacion=${filtro}`))).sucesos, ajeno.id).toEqual([]);
        }
      }
    }
    expect((await situacion(CNRT, id)).investigacion).toBe("en_curso");
  });
});

describe("en_investigacion deja de ser un estado que se ofrece", () => {
  it("REQ-SUC-009: OpenAPI no lo nombra, el filtro lo rechaza y publica la investigación aparte", async () => {
    const documento = entorno.app.swagger();
    expect(JSON.stringify(documento)).not.toContain("en_investigacion");
    for (const ruta of ["/sucesos", "/sucesos/tablero"]) {
      const operacion = documento.paths?.[ruta]?.get as { parameters: { name: string; schema: unknown }[] } | undefined;
      expect(operacion?.parameters.find((p) => p.name === "investigacion")?.schema).toMatchObject({
        enum: ["sin_abrir", "en_curso", "concluida"],
      });
    }
    const usuario = concesionarioDe("emp-sit-estado");
    expect((await pedir(usuario, "GET", "/sucesos?estado=en_investigacion")).statusCode).toBe(400);
  });

  it("REQ-SUC-009: ninguna ruta lo asigna: ni la edición con ese estado, ni abrir o firmar el informe, ni el código que escribe", async () => {
    const usuario = concesionarioDe("emp-sit-asigna");
    const id = await alta(usuario);
    await pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, estado: "en_investigacion", clima: "Lluvia" });
    await firmarInforme(usuario, await abrirInforme(usuario, id));
    expect((await situacion(usuario, id)).estado).toBe("registrado");
    // Ningún suceso de este archivo, con todas sus rutas, quedó en ese estado.
    const enBase = await entorno.db
      .selectFrom("sucesos.sucesos")
      .select("id")
      .where("estado", "=", "en_investigacion")
      .execute();
    expect(enBase).toEqual([]);
    // Lo que escribe (casos de uso, rutas y worker) no lo nombra: solo lo leen el contrato, el tipo de la base y el cierre.
    const src = path.resolve(import.meta.dirname, "..");
    const nombran = (readdirSync(src, { recursive: true, encoding: "utf8" }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !/\.test(-utils)?\.tsx?$/.test(f))
      .filter((f) => /["']en_investigacion["']/.test(readFileSync(path.join(src, f), "utf8")))
      .map((f) => f.split(path.sep).join("/"))
      .sort();
    expect(nombran).toEqual(["contratos.ts", "db/esquema.ts", "dominio/investigacion.ts"]);
    // La restricción de la base lo sigue admitiendo, para no romper a quien ya lo lee.
    const { rows } = await sql`select 1 from pg_constraint
      where conrelid = 'sucesos.sucesos'::regclass
        and pg_get_constraintdef(oid) like '%en_investigacion%'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
  });
});
