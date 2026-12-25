// Emisión del parte diario y del registro semestral, y constancia de su envío a la CNRT (T1-72; REQ-SUC-014, REQ-SUC-015
// y REQ-SUC-018), contra PostgreSQL y un almacén reales (ADR 0006) con `fastify.inject`. Un documento lleva los sucesos de
// todas las empresas de la línea: los escenarios que miran su contenido se separan por línea o por día (el parte en
// Belgrano, el registro en San Martín y los volúmenes en Urquiza); los demás, por la empresa que emite.
import { randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import { type CargoOcupado, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearRegistroDePlantillas, definirPlantilla } from "@crm/informes";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DOCUMENTOS_MAXIMOS_POR_PERIODO,
  ENVIOS_MAXIMOS_POR_DOCUMENTO,
  emitirDocumentoALaCnrt,
  TAMANO_MAXIMO_DEL_ACUSE,
  verificarDocumentoALaCnrt,
} from "../aplicacion/index.ts";
import {
  type DatosDelRegistroEmitido,
  parteDiarioDeNovedadesV1,
  registroSemestralDeSucesosV1,
} from "../dominio/plantillasALaCnrt.ts";
import {
  CNRT,
  CONCESION,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearTareaDePartesSinEnviar, crearTareaDeRemisionDelRegistro, REMISION_DEL_REGISTRO } from "../worker.ts";

let entorno: Entorno;

// Viernes 10 de septiembre de 2027, mediodía: el semestre 1 cerró el 31/8 y su registro vence el 30/9.
const HOY = "2027-09-10T12:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const FUNDAMENTO = "El acuse del servidor de correo prueba la hora declarada del envío";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});
afterAll(() => entorno?.cerrar());
afterEach(() => {
  entorno.dependencias.reloj = relojFijo(HOY);
});

/** Quien emite: el concesionario con todas las empresas en su alcance (técnico 8.4.1: el documento sale completo). */
const emisorDe = (empresa: string): Usuario => {
  const usuario = concesionarioDe(empresa);
  return { ...usuario, alcance: { ...usuario.alcance, empresas: SIN_RESTRICCION } };
};
const aLas = (hora: string) => {
  entorno.dependencias.reloj = relojFijo(hora);
};
const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}
async function rechaza(respuesta: Promise<LightMyRequestResponse>, estado: number, codigo?: string) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
  return r;
}

const incidente = (dia: string, cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: `${dia}T10:00:00-03:00`,
  horaConocimiento: `${dia}T10:10:00-03:00`,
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

const alta = async (usuario: Usuario, cuerpo: Record<string, unknown>) =>
  (await ok(pedir(usuario, "POST", "/sucesos", cuerpo), 201)) as { id: string; numero: string };

type Pedido = { tipo: "parte_diario" | "registro_semestral"; linea: string; periodo: string; corte: string };
const PARTE: Pedido = {
  tipo: "parte_diario",
  linea: "belgrano",
  periodo: "2027-09-09",
  corte: "2027-09-10T11:00:00-03:00",
};
const REGISTRO: Pedido = { ...PARTE, tipo: "registro_semestral", periodo: "1" };

const emitir = (usuario: Usuario, pedido: Pedido, estado = 201) =>
  ok(pedir(usuario, "POST", DOCUMENTOS, pedido), estado);

const pdfDe = async (usuario: Usuario, id: string) => {
  const r = await pedir(usuario, "GET", `${DOCUMENTOS}/${id}/pdf`);
  expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
  expect(r.headers["content-type"]).toContain("application/pdf");
  expect(r.headers["cache-control"]).toBe("no-store");
  return r.rawPayload;
};

const envioDe = (documento: { huella: string }, cambios: Record<string, unknown> = {}) => ({
  huella: documento.huella,
  enviadoEn: HOY,
  canal: "correo_electronico",
  destinatario: "Ana Gómez <partes@cnrt.example>",
  constancia: "Message-ID 20270910.1@concesionaria.example",
  ...cambios,
});
const enviar = (usuario: Usuario, documento: { id: string; huella: string }, cambios?: Record<string, unknown>) =>
  pedir(usuario, "POST", `${DOCUMENTOS}/${documento.id}/envios`, envioDe(documento, cambios));

const acuse = () => ({
  tipo: "application/pdf",
  contenido: Buffer.concat([new TextEncoder().encode("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
});

const conCargo = (empresa: string, id: string, cargos: CargoOcupado[]): Usuario => ({
  ...emisorDe(empresa),
  id,
  cargos,
});
const jefeDe = (empresa: string) => conCargo(empresa, `u-jefe-${empresa}`, [{ cargo: "jefe_up", linea: "belgrano" }]);
/** El mismo usuario con una sola empresa en su alcance: no ve todo lo que lleva el documento. */
const limitadoA = (empresa: string, usuario: Usuario): Usuario => ({
  ...usuario,
  alcance: { ...usuario.alcance, empresas: [empresa] },
});
const validar = (usuario: Usuario, envioId: string, decision = "aprobada", fundamento = FUNDAMENTO) =>
  pedir(usuario, "POST", `${ENVIOS}/${envioId}/validacion`, { decision, fundamento });

/** Emite el parte del 8 a tiempo y registra su envío un día después del vencimiento, con hora declarada en plazo. */
async function cargadoTarde(empresa: string, cambios: Record<string, unknown> = { archivo: acuse() }) {
  const usuario = emisorDe(empresa);
  aLas("2027-09-09T09:00:00-03:00");
  const parte = await emitir(usuario, {
    ...PARTE,
    periodo: "2027-09-08",
    corte: "2027-09-09T08:00:00-03:00",
  });
  aLas(HOY);
  const envio = await ok(enviar(usuario, parte, { enviadoEn: "2027-09-09T09:30:00-03:00", ...cambios }), 201);
  return { usuario, parte, envio };
}

const datosEmitidos = async (id: string) => {
  const { rows } = await sql<{ datos: string }>`select datos from informes.emitidos where id = ${id}`.execute(
    entorno.db,
  );
  return JSON.parse(rows[0]?.datos ?? "null");
};
const numeros = (lista: { numero: string }[]) => lista.map((n) => n.numero);

/** Copia un suceso con SQL: para los volúmenes que por la API tardarían demasiado. */
async function copiar(id: string, cantidad: number) {
  await sql`insert into sucesos.sucesos
    select (jsonb_populate_record(s, jsonb_build_object(
      'id', 'suc_' || gen_random_uuid(), 'numero', s.numero || '-' || n))).*
      from sucesos.sucesos s, generate_series(1, ${cantidad}::int) n where s.id = ${id}`.execute(entorno.db);
}

describe("emisión del parte diario", () => {
  const empresa = "emp-doc-parte";
  const usuario = emisorDe(empresa);
  const suceso: Record<string, { id: string; numero: string }> = {};

  beforeAll(async () => {
    suceso.delDia = await alta(usuario, incidente("2027-09-09", { interrumpe: true }));
    suceso.anterior = await alta(usuario, incidente("2027-09-05"));
    suceso.siguiente = await alta(usuario, incidente("2027-09-10"));
    suceso.deOtraLinea = await alta(usuario, incidente("2027-09-09", { linea: "san-martin", ramal: "sm1" }));
    suceso.deOtraEmpresa = await alta(concesionarioDe("emp-doc-parte-otra"), {
      ...incidente("2027-09-09"),
      horaSuceso: "2027-09-09T11:00:00-03:00",
      horaConocimiento: "2027-09-09T11:10:00-03:00",
    });
  });

  it("REQ-SUC-018: el parte emitido lleva las novedades del día, las anteriores y los cortes, sin personas ni textos libres", async () => {
    const parte = await emitir(usuario, PARTE);
    expect(parte).toMatchObject({
      id: expect.stringMatching(/^inf_/),
      empresa,
      ...PARTE,
      corte: iso(PARTE.corte),
      plantilla: "parte-diario-de-novedades",
      version: 1,
      sucesos: 3,
      textosReservados: [],
      emitidoEn: iso(HOY),
      emitidoPor: `usuario:${usuario.id}`,
      nuevo: true,
      envios: [],
      // El parte de D vence al terminar D+1.
      remision: { vence: iso("2027-09-10T23:59:59.999-03:00"), estado: "pendiente", cumplidaEn: null },
    });
    const datos = await datosEmitidos(parte.id);
    // Las dos empresas numeran por su cuenta: el de la otra sale con quién lo cargó.
    expect(suceso.deOtraEmpresa?.numero).toBe(suceso.delDia?.numero);
    expect(numeros(datos.novedadesDelDia)).toEqual([
      suceso.delDia?.numero,
      `${suceso.deOtraEmpresa?.numero} (emp-doc-parte-otra)`,
    ]);
    expect(JSON.stringify(datos)).not.toContain(suceso.deOtraLinea?.numero);
    expect(numeros(datos.novedadesAnteriores)).toEqual([suceso.anterior?.numero]);
    expect(numeros(datos.cortesDeVia)).toEqual([suceso.delDia?.numero]);
    expect(JSON.stringify(datos)).not.toMatch(/L-1234|L-5678|Señal transpuesta|Sin pérdida de carga/);
    expect((await pdfDe(usuario, parte.id)).subarray(0, 5).toString()).toBe("%PDF-");

    expect(await entorno.auditados(`sucesos.documento-a-la-cnrt/${parte.id}`)).toEqual([
      { accion: "emitir", actor: `usuario:${usuario.id}` },
    ]);
    expect(await entorno.eventos("sucesos.documento-para-la-cnrt-emitido", "documentoId", parte.id)).toEqual([
      expect.objectContaining({ documento: "parte_diario", periodo: "2027-09-09", huella: parte.huella, sucesos: 3 }),
    ]);
  });

  it("REQ-SUC-018: con más de una página de sucesos, el parte emitido los lleva todos", async () => {
    const deMuchos = emisorDe("emp-doc-muchos");
    const { id } = await alta(deMuchos, incidente("2027-09-09", { linea: "urquiza" }));
    await copiar(id, 1004);
    entorno.dependencias.limitesDeLectura = { sucesosPorPaginaDelParte: 2 };
    try {
      const parte = await emitir(deMuchos, { ...PARTE, linea: "urquiza" });
      expect(parte.sucesos).toBe(1005);
      const { novedadesDelDia } = await datosEmitidos(parte.id);
      expect(new Set(numeros(novedadesDelDia)).size).toBe(1005);
    } finally {
      delete entorno.dependencias.limitesDeLectura;
    }
    // El registro también, aunque lea los detalles de a tandas.
    await sql`update sucesos.sucesos set hora_suceso = '2027-05-10T10:00:00-03:00'
      where empresa_id = 'emp-doc-muchos'`.execute(entorno.db);
    const registro = await emitir(deMuchos, { ...REGISTRO, linea: "urquiza" });
    expect(new Set(numeros((await datosEmitidos(registro.id)).filas)).size).toBe(1005);
  }, 60_000);

  it("REQ-SUC-018: si el corte es anterior al fin del período, dice desde cuándo vale, en hora argentina, y ese corte se acepta", async () => {
    const corto = { ...PARTE, linea: "san-martin", corte: "2027-09-09T23:59:00-03:00" };
    const rechazo = await rechaza(pedir(usuario, "POST", DOCUMENTOS, corto), 422, "periodo-sin-terminar");
    expect(rechazo.json().errores).toEqual([
      {
        campo: "corte",
        mensaje: "Tiene que ser desde el 10/09/2027 00:00, hora argentina: antes, el documento saldría incompleto",
      },
    ]);
    await emitir(usuario, { ...corto, corte: "2027-09-10T00:00:00-03:00" });
  });

  it("REQ-SUC-018: un día sin terminar al corte, futuro o anterior a la concesión, o un corte futuro, no se emiten", async () => {
    const malos: [Partial<Pedido>, string][] = [
      [{ periodo: "2027-09-10" }, "periodo-sin-terminar"],
      [{ corte: "2027-09-09T23:59:59-03:00" }, "periodo-sin-terminar"],
      [{ periodo: "2027-09-11" }, "dia-futuro"],
      [{ periodo: "2027-02-28" }, "dia-anterior-a-la-concesion"],
      [{ periodo: "2027-02-30" }, "dia-invalido"],
      [{ periodo: "1" }, "dia-invalido"],
      [{ corte: "2027-09-10T12:00:01-03:00" }, "corte-futuro"],
    ];
    for (const [cambios, codigo] of malos) {
      await rechaza(pedir(usuario, "POST", DOCUMENTOS, { ...PARTE, ...cambios }), 422, codigo);
    }
    await rechaza(pedir(usuario, "POST", DOCUMENTOS, { ...PARTE, corte: "2027-09-10T11:00:00" }), 400);
    await rechaza(pedir(usuario, "POST", DOCUMENTOS, { ...REGISTRO, periodo: "2" }), 422, "periodo-sin-terminar");
    await rechaza(pedir(usuario, "POST", DOCUMENTOS, { ...REGISTRO, periodo: "2027-09-09" }), 422, "semestre-invalido");
  });

  it("REQ-SUC-018: el parte dice si ese día se remite, y coincide con lo que la emisión acepta: desde el día de la TdP, en las tres líneas", async () => {
    const quien = emisorDe("emp-doc-tdp");
    // La TdP es una sola para la concesión (1/3/2027): ninguna línea tiene la suya ni puede no tenerla.
    for (const linea of ["belgrano", "san-martin", "urquiza"]) {
      for (const [dia, seRemite] of [
        ["2027-02-28", false],
        ["2027-03-01", true],
      ] as const) {
        const deEse = `/sucesos/parte-diario?dia=${dia}&linea=${linea}`;
        expect((await ok(pedir(quien, "GET", deEse))).seRemite, `${linea} ${dia}`).toBe(seRemite);
        const emision = pedir(quien, "POST", DOCUMENTOS, { ...PARTE, linea, periodo: dia });
        if (seRemite) await ok(emision, 201);
        else await rechaza(emision, 422, "dia-anterior-a-la-concesion");
      }
    }
    // Sale de una fecha de la concesión, no de sucesos: se lo dice igual a quien no ve los documentos y a la CNRT.
    for (const otro of [CNRT, limitadoA("emp-doc-tdp", quien), subcontratistaDe("emp-doc-tdp", ["c3"])]) {
      expect((await ok(pedir(otro, "GET", "/sucesos/parte-diario?dia=2027-02-28"))).seRemite).toBe(false);
      expect((await ok(pedir(otro, "GET", "/sucesos/parte-diario?dia=2027-03-01"))).seRemite).toBe(true);
    }
  });

  it("REQ-SUC-014: no hay un semestre anterior a la TdP que elegir ni que emitir; el primero empieza ese día y se remite", async () => {
    const quien = emisorDe("emp-doc-tdp");
    const { semestres } = await ok(pedir(quien, "GET", "/sucesos/registro-semestral/semestres"));
    expect(semestres.at(-1)).toMatchObject({ numero: 1, desde: "2027-03-01", cerrado: true });
    await rechaza(pedir(quien, "POST", DOCUMENTOS, { ...REGISTRO, periodo: "0" }), 400);
    await emitir(quien, REGISTRO);
    aLas("2027-02-28T12:00:00-03:00");
    expect((await ok(pedir(quien, "GET", "/sucesos/registro-semestral/semestres"))).semestres).toEqual([]);
  });
});

describe("línea y tope de la emisión", () => {
  const documentosDe = async (empresa: string) => {
    const { rows } = await sql<{ id: string }>`select id from informes.emitidos where empresa = ${empresa}
      union all select id from sucesos.documentos_a_la_cnrt where empresa_id = ${empresa}`.execute(entorno.db);
    return rows.length;
  };
  /** Cuántos PDF se subieron al almacén mientras corría `trabajo`. */
  async function subidas(trabajo: () => Promise<unknown>) {
    const almacen = entorno.almacen;
    if (!almacen) throw new Error("El entorno no tiene almacén");
    let cantidad = 0;
    entorno.dependencias.almacen = {
      ...almacen,
      subir: (entrada) => {
        cantidad += 1;
        return almacen.subir(entrada);
      },
    };
    try {
      await trabajo();
    } finally {
      entorno.dependencias.almacen = almacen;
    }
    return cantidad;
  }

  it("REQ-SUC-014 y REQ-SUC-018: los dos documentos salen con el nombre de la línea, guardado al emitir, y no con su identificador", async () => {
    const usuario = emisorDe("emp-doc-nombre");
    const corte = new Date(PARTE.corte);
    for (const [linea, nombre] of [
      ["san-martin", "San Martín"],
      ["urquiza", "Urquiza"],
    ] as const) {
      const [parte, registro] = [
        await emitir(usuario, { ...PARTE, linea }),
        await emitir(usuario, { ...REGISTRO, linea }),
      ];
      expect([parte.linea, registro.linea]).toEqual([linea, linea]);
      const [datosDelParte, datosDelRegistro] = [await datosEmitidos(parte.id), await datosEmitidos(registro.id)];
      expect([datosDelParte.linea, datosDelRegistro.linea]).toEqual([nombre, nombre]);
      const subtitulos = [`Línea ${nombre} · Seguridad Operacional`];
      expect(parteDiarioDeNovedadesV1.componer(datosDelParte, { corte }).subtitulos).toEqual(subtitulos);
      expect(registroSemestralDeSucesosV1.componer(datosDelRegistro, { corte }).subtitulos).toEqual(subtitulos);
    }
  });

  it("REQ-SUC-014 y REQ-SUC-018: una línea que no es de la concesión da 422 y no deja documento ni PDF", async () => {
    const empresa = "emp-doc-linea";
    const usuario = emisorDe(empresa);
    const subidos = await subidas(async () => {
      for (const linea of ["san-martn", "sanmartin", "mitre"]) {
        for (const pedido of [PARTE, REGISTRO]) {
          const r = await rechaza(
            pedir(usuario, "POST", DOCUMENTOS, { ...pedido, linea }),
            422,
            "linea-fuera-de-la-concesion",
          );
          expect(r.json().errores).toEqual([expect.objectContaining({ campo: "linea" })]);
        }
      }
    });
    expect(subidos).toBe(0);
    expect(await documentosDe(empresa)).toBe(0);
    // Quien no la tiene en su alcance sigue recibiendo el 404 de siempre.
    const limitado: Usuario = { ...usuario, alcance: { ...usuario.alcance, lineas: ["belgrano"] } };
    await rechaza(pedir(limitado, "POST", DOCUMENTOS, { ...PARTE, linea: "mitre" }), 404);
  });

  /** Deja el período de `documento` con `cantidad` documentos, copiándolo con otros cortes. */
  const llenarHasta = (documento: { id: string }, cantidad: number) =>
    sql`insert into sucesos.documentos_a_la_cnrt
      select (jsonb_populate_record(d, jsonb_build_object(
        'id', 'inf_' || gen_random_uuid(), 'corte', d.corte + n * interval '1 millisecond'))).*
        from sucesos.documentos_a_la_cnrt d, generate_series(2, ${cantidad}::int) n
       where d.id = ${documento.id}`.execute(entorno.db);

  it("REQ-SUC-014 y REQ-SUC-018: un período no admite documentos sin límite; el corte ya emitido se sigue devolviendo", async () => {
    const empresa = "emp-doc-cupo";
    const usuario = emisorDe(empresa);
    const primero = await emitir(usuario, PARTE);
    await llenarHasta(primero, DOCUMENTOS_MAXIMOS_POR_PERIODO);
    const antes = await documentosDe(empresa);
    const subidos = await subidas(async () => {
      await rechaza(pedir(usuario, "POST", DOCUMENTOS, { ...PARTE, corte: HOY }), 409, "demasiados-documentos");
      expect(await emitir(usuario, PARTE, 200)).toMatchObject({ id: primero.id, nuevo: false });
    });
    expect(subidos).toBe(0);
    expect(await documentosDe(empresa)).toBe(antes);

    // El tope es de ese período: otro día, otra línea, el registro y otra empresa siguen.
    await emitir(usuario, { ...PARTE, periodo: "2027-09-08" });
    await emitir(usuario, { ...PARTE, linea: "urquiza" });
    await emitir(usuario, REGISTRO);
    await emitir(emisorDe("emp-doc-cupo-otra"), PARTE);
  });

  it("REQ-SUC-014 y REQ-SUC-018: dos emisiones a la vez con un solo lugar no pasan el tope", async () => {
    const usuario = emisorDe("emp-doc-cupo-carrera");
    await llenarHasta(await emitir(usuario, PARTE), DOCUMENTOS_MAXIMOS_POR_PERIODO - 1);
    // Las dos llegan a subir su PDF, así que las dos pasaron la comprobación previa: decide la de la transacción.
    const almacen = entorno.almacen;
    if (!almacen) throw new Error("El entorno no tiene almacén");
    let llegadas = 0;
    let abrir = () => {};
    const lasDos = new Promise<void>((resolver) => {
      abrir = resolver;
    });
    entorno.dependencias.almacen = {
      ...almacen,
      subir: async (entrada) => {
        llegadas += 1;
        if (llegadas === 2) abrir();
        await lasDos;
        return almacen.subir(entrada);
      },
    };
    try {
      const respuestas = await Promise.all(
        ["2027-09-10T09:00:00-03:00", "2027-09-10T10:00:00-03:00"].map((corte) =>
          pedir(usuario, "POST", DOCUMENTOS, { ...PARTE, corte }),
        ),
      );
      expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
      expect(respuestas.find((r) => r.statusCode === 409)?.json().codigo).toBe("demasiados-documentos");
    } finally {
      entorno.dependencias.almacen = almacen;
    }
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from sucesos.documentos_a_la_cnrt
      where empresa_id = 'emp-doc-cupo-carrera'`.execute(entorno.db);
    expect(rows[0]?.n).toBe(DOCUMENTOS_MAXIMOS_POR_PERIODO);
  });

  it("REQ-SUC-018: repetir un envío ya registrado responde 409 sin subir otro archivo, que no se podría borrar", async () => {
    const usuario = emisorDe("emp-doc-repetido");
    const parte = await emitir(usuario, PARTE);
    const subidos = await subidas(async () => {
      await ok(enviar(usuario, parte, { archivo: acuse() }), 201);
      await rechaza(enviar(usuario, parte, { archivo: acuse() }), 409, "envio-ya-registrado");
    });
    expect(subidos).toBe(1);
  });
});

describe("emisión del registro semestral", () => {
  const empresa = "emp-doc-registro";
  const usuario = emisorDe(empresa);
  const DEL_REGISTRO: Pedido = { ...REGISTRO, linea: "san-martin" };
  const enSanMartin = (dia: string) => incidente(dia, { linea: "san-martin", ramal: "sm1" });
  const suceso: Record<string, { id: string; numero: string }> = {};

  beforeAll(async () => {
    suceso.primero = await alta(usuario, enSanMartin("2027-05-10"));
    suceso.segundo = await alta(usuario, enSanMartin("2027-07-01"));
    await alta(usuario, enSanMartin("2027-09-02"));
    for (const [id, descripcion] of [
      [suceso.primero.id, "Recapacitar al legajo L-1234"],
      [suceso.segundo.id, "Reponer la señal"],
    ]) {
      const medida = await ok(
        pedir(usuario, "POST", `/sucesos/${id}/medidas`, {
          origen: "cnrt",
          descripcion,
          responsable: "Jefe de Vía y Obras",
          vence: "2027-09-30",
        }),
        201,
      );
      await ok(
        pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/evidencias`, {
          archivo: acuse(),
          capturadaEn: "2027-07-02T09:00:00-03:00",
        }),
        201,
      );
      await ok(
        pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/cumplimiento`, {
          cumplidaEn: "2027-07-02T10:00:00-03:00",
          version: 1,
        }),
      );
    }
  });

  it("REQ-SUC-014: con la misma versión y corte da el mismo archivo aunque después cambien los sucesos; la corrección sale con otro corte", async () => {
    const primero = await emitir(usuario, DEL_REGISTRO);
    expect(primero).toMatchObject({ sucesos: 2, version: 1, nuevo: true });
    const pdf = await pdfDe(usuario, primero.id);

    await ok(pedir(usuario, "PATCH", `/sucesos/${suceso.segundo?.id}`, { version: 1, km: 99.5 }));
    await alta(usuario, enSanMartin("2027-06-01"));

    const otraVez = await emitir(usuario, DEL_REGISTRO, 200);
    expect(otraVez).toMatchObject({ id: primero.id, huella: primero.huella, nuevo: false });
    expect((await pdfDe(usuario, primero.id)).equals(pdf)).toBe(true);
    expect(await ok(pedir(usuario, "GET", `${DOCUMENTOS}/${primero.id}/verificacion`))).toEqual({
      coincide: true,
      huellaRegistrada: primero.huella,
      huellaArchivo: primero.huella,
      huellaRegenerada: primero.huella,
    });

    const corregido = await emitir(usuario, { ...DEL_REGISTRO, corte: HOY });
    expect(corregido).toMatchObject({ sucesos: 3, nuevo: true });
    expect(corregido.huella).not.toBe(primero.huella);
    // Los dos quedan.
    const { documentos } = await ok(pedir(usuario, "GET", `${DOCUMENTOS}?tipo=registro_semestral&periodo=1`));
    const propios = documentos.filter((d: { empresa: string }) => d.empresa === empresa);
    expect(propios.map((d: { id: string }) => d.id).sort()).toEqual([primero.id, corregido.id].sort());
  });

  it("REQ-SUC-014: la medida que nombra a una persona del suceso sale «[reservado]» y la emisión avisa cuál", async () => {
    const registro = await emitir(usuario, { ...DEL_REGISTRO, corte: "2027-09-10T10:00:00-03:00" });
    expect(registro.textosReservados).toEqual([{ numero: suceso.primero?.numero, campo: "medidas" }]);
    const datos = await datosEmitidos(registro.id);
    expect(JSON.stringify(datos)).not.toContain("L-1234");
    const medidas = datos.filas.flatMap((f: { medidas: { descripcion: string }[] }) => f.medidas);
    expect(medidas.map((m: { descripcion: string }) => m.descripcion)).toEqual(["[reservado]", "Reponer la señal"]);
  });

  it("REQ-SUC-015: una versión nueva de la plantilla no altera el registro ya emitido, que se regenera con la suya", async () => {
    const corte = "2027-09-10T09:00:00-03:00";
    const conV1 = await emitir(usuario, { ...DEL_REGISTRO, corte });
    const v2 = definirPlantilla<DatosDelRegistroEmitido>({
      ...registroSemestralDeSucesosV1,
      version: 2,
      componer: (datos, contexto) => ({
        ...registroSemestralDeSucesosV1.componer(datos, contexto),
        titulo: "Registro con la forma que dispuso la JST",
      }),
    });
    const plantillas = crearRegistroDePlantillas([parteDiarioDeNovedadesV1, registroSemestralDeSucesosV1, v2]);

    const conV2 = await emitirDocumentoALaCnrt(entorno.dependencias, usuario, { ...DEL_REGISTRO, corte }, plantillas);
    expect(conV2).toMatchObject({ version: 2, nuevo: true });
    expect(conV2.huella).not.toBe(conV1.huella);

    expect(await ok(pedir(usuario, "GET", `${DOCUMENTOS}/${conV1.id}`))).toMatchObject({
      version: 1,
      huella: conV1.huella,
    });
    const verificacion = await verificarDocumentoALaCnrt(entorno.dependencias, usuario, conV1.id, plantillas);
    expect(verificacion).toMatchObject({ coincide: true, huellaRegenerada: conV1.huella });
  });

  it("REQ-SUC-014: dos emisiones simultáneas del mismo período y corte dejan un solo documento, auditado una vez", async () => {
    const pedido = { ...DEL_REGISTRO, corte: "2027-09-10T08:00:00-03:00" };
    const emitidos = await Promise.all(
      Array.from({ length: 4 }, async () => (await pedir(usuario, "POST", DOCUMENTOS, pedido)).json()),
    );
    expect(new Set(emitidos.map((e) => e.id)).size).toBe(1);
    expect(emitidos.filter((e) => e.nuevo)).toHaveLength(1);
    expect(await entorno.auditados(`sucesos.documento-a-la-cnrt/${emitidos[0].id}`)).toHaveLength(1);
    expect(await entorno.eventos("sucesos.documento-para-la-cnrt-emitido", "documentoId", emitidos[0].id)).toHaveLength(
      1,
    );
  });
});

describe("envío con constancia", () => {
  it("REQ-SUC-018: el envío del parte queda con hora, canal, constancia y huella, cumple en plazo y se audita sin datos personales", async () => {
    const empresa = "emp-doc-envio";
    const usuario = emisorDe(empresa);
    const parte = await emitir(usuario, PARTE);
    const archivo = acuse();
    const envio = await ok(enviar(usuario, parte, { archivo }), 201);
    expect(envio).toMatchObject({
      id: expect.stringMatching(/^env_/),
      documentoId: parte.id,
      huella: parte.huella,
      enviadoEn: iso(HOY),
      registradoEn: iso(HOY),
      canal: "correo_electronico",
      destinatario: "Ana Gómez <partes@cnrt.example>",
      registradoPor: `usuario:${usuario.id}`,
      archivo: { tipo: "application/pdf" },
      aValidar: false,
      validacion: null,
      remision: { estado: "cumplida", cumplidaEn: iso(HOY), aValidarEn: null },
    });
    expect(await ok(pedir(usuario, "GET", `${DOCUMENTOS}/${parte.id}`))).toMatchObject({
      remision: { estado: "cumplida" },
      envios: [{ id: envio.id }],
    });

    const { rows } = await sql<{ despues: unknown }>`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${envio.id}`}`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    const eventos = await entorno.eventos("sucesos.documento-enviado-a-la-cnrt", "envioId", envio.id);
    expect(eventos).toEqual([
      expect.objectContaining({ documentoId: parte.id, enviadoEn: iso(HOY), huella: parte.huella }),
    ]);
    expect(JSON.stringify([rows, eventos])).not.toMatch(/Gómez|cnrt\.example|Message-ID/);

    const bajado = await pedir(usuario, "GET", `${ENVIOS}/${envio.id}/archivo`);
    expect(bajado.statusCode).toBe(200);
    expect(bajado.rawPayload.toString("base64")).toBe(archivo.contenido);
    expect(await entorno.auditados(`sucesos.envio-a-la-cnrt/${envio.id}`)).toEqual([
      { accion: "registrar-envio", actor: `usuario:${usuario.id}` },
      { accion: "leer-constancia", actor: `usuario:${usuario.id}` },
    ]);
  });

  it("REQ-SUC-014: si falla el evento, no queda ni el envío ni su auditoría", async () => {
    const usuario = emisorDe("emp-doc-atomico");
    const parte = await emitir(usuario, PARTE);
    await sql`create function eventos.fallar_para_la_prueba() returns trigger language plpgsql as
      $$ begin raise exception 'falla provocada'; end $$`.execute(entorno.db);
    await sql`create trigger fallar_para_la_prueba before insert on eventos.outbox
      for each row when (new.tipo = 'sucesos.documento-enviado-a-la-cnrt')
      execute function eventos.fallar_para_la_prueba()`.execute(entorno.db);
    try {
      expect((await enviar(usuario, parte)).statusCode).toBe(500);
    } finally {
      await sql`drop trigger fallar_para_la_prueba on eventos.outbox`.execute(entorno.db);
      await sql`drop function eventos.fallar_para_la_prueba()`.execute(entorno.db);
    }
    expect((await ok(pedir(usuario, "GET", `${DOCUMENTOS}/${parte.id}`))).envios).toEqual([]);
    const { rows } = await sql`select 1 from auditoria.registro
      where accion = 'registrar-envio' and despues->>'documentoId' = ${parte.id}`.execute(entorno.db);
    expect(rows).toEqual([]);
    await ok(enviar(usuario, parte), 201);
  });

  it("REQ-SUC-014: rechaza otra huella, una hora imposible, un archivo inválido y el mismo envío dos veces", async () => {
    const usuario = emisorDe("emp-doc-malos");
    const parte = await emitir(usuario, PARTE);
    await rechaza(enviar(usuario, parte, { huella: "0".repeat(64) }), 409, "huella-distinta");
    await rechaza(enviar(usuario, parte, { enviadoEn: "2027-09-10T11:59:00-03:00" }), 422, "envio-invalido");
    await rechaza(enviar(usuario, parte, { enviadoEn: "2027-09-10T12:16:00-03:00" }), 422, "envio-invalido");
    await rechaza(enviar(usuario, parte, { enviadoEn: "2027-09-10T12:00:00" }), 422);
    await rechaza(enviar(usuario, parte, { canal: "telefono" }), 400);
    await rechaza(enviar(usuario, parte, { constancia: "  " }), 422, "envio-invalido");
    const noEsPdf = { tipo: "application/pdf", contenido: Buffer.from("hola, mundo").toString("base64") };
    const invalido = await enviar(usuario, parte, { archivo: noEsPdf });
    expect(invalido.statusCode, invalido.body).toBe(415);

    // El archivo más grande que se acepta entra en el cuerpo común de la API; uno más grande, 413.
    const de = (bytes: number) => ({
      tipo: "application/pdf",
      contenido: Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(bytes - 9, 65)]).toString("base64"),
    });
    const justo = { archivo: de(TAMANO_MAXIMO_DEL_ACUSE), destinatario: "justo@cnrt.example" };
    await ok(enviar(usuario, parte, justo), 201);
    await rechaza(enviar(usuario, parte, { archivo: de(TAMANO_MAXIMO_DEL_ACUSE + 1) }), 413);
    await rechaza(enviar(usuario, parte, { archivo: de(TAMANO_MAXIMO_DEL_ACUSE * 2) }), 413);

    const dobles = await Promise.all([enviar(usuario, parte), enviar(usuario, parte)]);
    expect(dobles.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    // Otro envío del mismo documento, a otra mesa, es otra fila.
    await ok(enviar(usuario, parte, { destinatario: "mesa@cnrt.example", canal: "nota" }), 201);
    expect((await ok(pedir(usuario, "GET", `${DOCUMENTOS}/${parte.id}`))).envios).toHaveLength(3);
  });

  it("REQ-SUC-018: un documento no admite envíos sin límite", async () => {
    const usuario = emisorDe("emp-doc-tope");
    const parte = await emitir(usuario, PARTE);
    const envio = await ok(enviar(usuario, parte), 201);
    await sql`insert into sucesos.envios_a_la_cnrt
      select (jsonb_populate_record(e, jsonb_build_object('id', 'env_' || gen_random_uuid()))).*
        from sucesos.envios_a_la_cnrt e, generate_series(2, ${ENVIOS_MAXIMOS_POR_DOCUMENTO}::int) n
       where e.id = ${envio.id}`.execute(entorno.db);
    await rechaza(enviar(usuario, parte, { destinatario: "otra@cnrt.example" }), 409, "demasiados-envios");
  });
});

describe("relojes y alertas", () => {
  const conAlertas = (empresa: string) => ({
    db: entorno.db,
    concesion: { ...CONCESION, obligadasAlPlan: [{ empresa, linea: "belgrano" }] },
  });
  const alertas = async (empresa: string, documento: string) =>
    (await entorno.eventos("sucesos.alerta-de-remision", "empresaId", empresa))
      .filter((a) => a.documento === documento)
      .map((a) => [a.periodo, a.estado]);

  it("REQ-SUC-018: el día con el parte enviado no genera la alerta; emitirlo sin enviarlo, sí", async () => {
    const empresa = "emp-doc-alerta";
    const usuario = emisorDe(empresa);
    const enviado = await emitir(usuario, PARTE);
    await ok(enviar(usuario, enviado), 201);
    await emitir(usuario, { ...PARTE, periodo: "2027-09-08" });

    const tarea = crearTareaDePartesSinEnviar({
      ...conAlertas(empresa),
      reloj: relojFijo("2027-09-11T06:00:00-03:00"),
    });
    await tarea.manejar({ trabajoId: "t", db: entorno.db as never, senal: new AbortController().signal });
    const avisados = (await alertas(empresa, "parte_diario")).map(([periodo]) => periodo);
    expect(avisados).toContain("2027-09-08");
    expect(avisados).not.toContain("2027-09-09");
  });

  it("REQ-SUC-014: el reloj del registro avisa antes de la fecha de remisión y se cumple con el envío", async () => {
    const [sinEnviar, conEnvio] = ["emp-doc-reloj-sin", "emp-doc-reloj-con"];
    const usuario = emisorDe(conEnvio);
    const registro = await emitir(usuario, REGISTRO);
    expect(registro.remision).toMatchObject({ vence: iso("2027-09-30T23:59:59.999-03:00"), estado: "pendiente" });
    const envio = await ok(enviar(usuario, registro, { canal: "tramites_a_distancia" }), 201);
    expect(envio.remision.estado).toBe("cumplida");

    for (const empresa of [sinEnviar, conEnvio]) {
      const tarea = crearTareaDeRemisionDelRegistro({
        ...conAlertas(empresa),
        reloj: relojFijo("2027-09-25T06:00:00-03:00"),
      });
      expect(tarea.nombre).toBe(REMISION_DEL_REGISTRO);
      await tarea.manejar({ trabajoId: "t", db: entorno.db as never, senal: new AbortController().signal });
    }
    expect(await alertas(sinEnviar, "registro_semestral")).toEqual([["1", "por_vencer"]]);
    expect(await alertas(conEnvio, "registro_semestral")).toEqual([]);
  });

  it("REQ-SUC-018: un envío cargado después del plazo con hora en plazo lo valida otra persona; aprobado cumple a la hora declarada", async () => {
    const empresa = "emp-doc-validar";
    const { usuario, parte, envio } = await cargadoTarde(empresa);
    expect(envio).toMatchObject({
      aValidar: true,
      remision: { estado: "a_validar", cumplidaEn: null, aValidarEn: iso("2027-09-09T09:30:00-03:00") },
    });

    // Ni quien lo registró aunque tenga el cargo, ni sin el cargo, ni con el de otra línea o de un solo ramal.
    const mismoConCargo = { ...usuario, cargos: jefeDe(empresa).cargos as CargoOcupado[] };
    await rechaza(validar(mismoConCargo, envio.id), 403);
    await rechaza(validar(conCargo(empresa, "u-sin", []), envio.id), 403);
    await rechaza(validar(conCargo(empresa, "u-sm", [{ cargo: "jefe_up", linea: "san-martin" }]), envio.id), 403);
    await rechaza(
      validar(conCargo(empresa, "u-c3", [{ cargo: "jefe_up", linea: "belgrano", ramal: "c3" }]), envio.id),
      403,
    );
    await rechaza(validar(jefeDe("emp-doc-validar-otra"), envio.id), 403);
    await rechaza(validar(limitadoA("emp-doc-validar-otra", jefeDe("emp-doc-validar-otra")), envio.id), 404);
    await rechaza(validar(jefeDe(empresa), envio.id, "aprobada", "ok"), 422);

    const validado = await ok(validar(jefeDe(empresa), envio.id), 201);
    expect(validado).toMatchObject({
      aValidar: false,
      validacion: { decision: "aprobada", fundamento: FUNDAMENTO },
      remision: { estado: "cumplida", cumplidaEn: iso("2027-09-09T09:30:00-03:00") },
    });
    await rechaza(validar(jefeDe(empresa), envio.id, "rechazada"), 409, "envio-ya-validado");

    // El fundamento lo ven la CNRT y los cargos; quien no tiene cargo ve la decisión.
    const visto = async (u: Usuario) =>
      (await ok(pedir(u, "GET", `${DOCUMENTOS}/${parte.id}`))).envios[0].validacion as { fundamento: string | null };
    expect((await visto(CNRT)).fundamento).toBe(FUNDAMENTO);
    expect(await visto(usuario)).toMatchObject({ decision: "aprobada", fundamento: null });

    const eventos = await entorno.eventos("sucesos.envio-a-la-cnrt-validado", "envioId", envio.id);
    expect(eventos).toEqual([
      expect.objectContaining({ decision: "aprobada", remision: expect.objectContaining({ estado: "cumplida" }) }),
    ]);
    const { rows } = await sql`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${envio.id}`} and accion = 'validar'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify([rows, eventos])).not.toMatch(/acuse del servidor|jefe_up/);
  });

  it("REQ-SUC-018: rechazado cumple tarde, a la hora del registro, y otro envío tardío del día ya no se valida", async () => {
    const empresa = "emp-doc-rechazo";
    const { usuario, parte, envio } = await cargadoTarde(empresa);
    const otro = await ok(
      enviar(usuario, parte, {
        enviadoEn: "2027-09-09T09:20:00-03:00",
        destinatario: "otra@cnrt.example",
        archivo: acuse(),
      }),
      201,
    );
    const rechazado = await ok(validar(jefeDe(empresa), envio.id, "rechazada"), 201);
    expect(rechazado.remision).toMatchObject({ estado: "cumplida_tarde", cumplidaEn: iso(HOY), aValidarEn: null });
    await rechaza(validar(jefeDe(empresa), otro.id), 409, "envio-no-validable");
  });

  it("REQ-SUC-018: sin el archivo que lo prueba, el envío cargado tarde cumple a la hora del registro y no se valida", async () => {
    const empresa = "emp-doc-sin-archivo";
    const { envio } = await cargadoTarde(empresa, {});
    expect(envio).toMatchObject({ aValidar: false, remision: { estado: "cumplida_tarde", cumplidaEn: iso(HOY) } });
    await rechaza(validar(jefeDe(empresa), envio.id), 409, "envio-no-validable");
  });

  it("REQ-SUC-018: el fundamento no lleva datos personales de los sucesos del documento, y dos decisiones a la vez dejan una", async () => {
    const empresa = "emp-doc-fundamento";
    await alta(emisorDe(empresa), incidente("2027-09-08"));
    const { envio } = await cargadoTarde(empresa);
    const jefe = jefeDe(empresa);
    const conLegajo = "El conductor L-1234 confirmó la hora declarada del envío";
    await rechaza(validar(jefe, envio.id, "aprobada", conLegajo), 422, "datos-reservados");
    const dos = await Promise.all([validar(jefe, envio.id), validar(jefe, envio.id, "rechazada")]);
    expect(dos.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  });
});

describe("fundamento sobre sucesos de otras empresas", () => {
  it("REQ-SUC-018: el fundamento no nombra a una persona de un suceso que cargó un subcontratista", async () => {
    const empresa = "emp-doc-fundamento-ajeno";
    const subcontratista = subcontratistaDe("emp-doc-fundamento-sub", ["c3"]);
    const { id } = await alta(subcontratista, incidente("2027-09-08", { conductor: { legajo: "L-7788" } }));
    const { parte, envio } = await cargadoTarde(empresa);
    const { rows } = await sql<{ empresa_id: string }>`select empresa_id from sucesos.sucesos where id = ${id}`.execute(
      entorno.db,
    );
    expect(rows[0]?.empresa_id).not.toBe(parte.empresa);
    const conLegajo = "El conductor L-7788 confirmó la hora declarada del envío";
    await rechaza(validar(jefeDe(empresa), envio.id, "aprobada", conLegajo), 422, "datos-reservados");
    // El mismo texto sin el legajo vale.
    await ok(validar(jefeDe(empresa), envio.id, "aprobada", conLegajo.replace("L-7788 ", "")), 201);
  });
});

describe("quién emite, lee y registra (contrato 7.2.10.2; Ley 25.326)", () => {
  const empresa = "emp-doc-alcance";
  const usuario = emisorDe(empresa);
  let documento: { id: string; huella: string };
  let envio: { id: string };

  beforeAll(async () => {
    entorno.dependencias.reloj = relojFijo(HOY);
    documento = await emitir(usuario, PARTE);
    envio = await ok(enviar(usuario, documento, { archivo: acuse() }), 201);
  });

  const deUnRamal: Usuario = { ...usuario, alcance: { ...usuario.alcance, ramales: ["c3"] } };

  it("REQ-SUC-014: quien no ve todas las empresas y la línea entera recibe 404 en cada ruta y un listado vacío", async () => {
    for (const ajeno of [
      // También el concesionario de esa empresa: el documento lleva los sucesos que cargaron las demás.
      limitadoA(empresa, usuario),
      concesionarioDe("emp-doc-ajena"),
      subcontratistaDe(empresa, ["c3"]),
      operadorDe("op-ajena"),
      deUnRamal,
    ]) {
      const respuestas = await Promise.all([
        pedir(ajeno, "GET", `${DOCUMENTOS}/${documento.id}`),
        pedir(ajeno, "GET", `${DOCUMENTOS}/${documento.id}/pdf`),
        pedir(ajeno, "GET", `${DOCUMENTOS}/${documento.id}/verificacion`),
        enviar(ajeno, documento, { destinatario: "x@cnrt.example" }),
        validar(ajeno, envio.id),
        pedir(ajeno, "GET", `${ENVIOS}/${envio.id}/archivo`),
      ]);
      expect(respuestas.map((r) => r.statusCode)).toEqual([404, 404, 404, 404, 404, 404]);
      expect((await ok(pedir(ajeno, "GET", DOCUMENTOS))).documentos).toEqual([]);
    }
  });

  it("REQ-SUC-018: el listado dice si está vacío porque no hay documentos o porque el usuario no ve todas las empresas", async () => {
    const listar = async (quien: Usuario, periodo: string) =>
      ok(pedir(quien, "GET", `${DOCUMENTOS}?tipo=parte_diario&linea=belgrano&periodo=${periodo}&limite=200`));
    const conDocumento = PARTE.periodo;
    const sinNinguno = "2027-08-15";
    const visto = await listar(usuario, conDocumento);
    expect(visto.veTodasLasEmpresas).toBe(true);
    expect(visto.documentos.map((d: { id: string }) => d.id)).toContain(documento.id);
    expect(await listar(usuario, sinNinguno)).toEqual({ veTodasLasEmpresas: true, documentos: [], siguiente: null });
    // Al que tiene el alcance limitado le responde lo mismo haya o no haya: no se entera de que hay uno.
    for (const limitado of [limitadoA(empresa, usuario), subcontratistaDe(empresa, ["c3"]), deUnRamal]) {
      for (const periodo of [conDocumento, sinNinguno]) {
        expect(await listar(limitado, periodo)).toEqual({ veTodasLasEmpresas: false, documentos: [], siguiente: null });
      }
    }
  });

  it("REQ-SUC-014 y REQ-SUC-018: no emite quien no ve todas las empresas o la línea entera, porque saldría incompleto", async () => {
    for (const limitado of [limitadoA(empresa, usuario), deUnRamal]) {
      // Ni uno nuevo ni el ya emitido.
      for (const pedido of [PARTE, REGISTRO, { ...PARTE, corte: HOY }]) {
        const r = await rechaza(pedir(limitado, "POST", DOCUMENTOS, pedido), 403);
        expect(r.json().detail).toMatch(/todas las empresas.*incompleto/);
      }
    }
    await rechaza(pedir(subcontratistaDe(empresa, ["c3"]), "POST", DOCUMENTOS, PARTE), 403);
  });

  it("REQ-SUC-014: la CNRT lee el documento y sus envíos sin a quién, la constancia ni quién, y no escribe", async () => {
    const visto = await ok(pedir(CNRT, "GET", `${DOCUMENTOS}/${documento.id}`));
    expect(visto).toMatchObject({
      emitidoPor: null,
      envios: [
        { id: envio.id, destinatario: null, constancia: null, registradoPor: null, canal: "correo_electronico" },
      ],
    });
    expect((await pdfDe(CNRT, documento.id)).length).toBeGreaterThan(0);
    await rechaza(pedir(CNRT, "GET", `${ENVIOS}/${envio.id}/archivo`), 403);
    await rechaza(pedir(CNRT, "POST", DOCUMENTOS, PARTE), 403);
    await rechaza(enviar(CNRT, documento), 403);
    await rechaza(validar(CNRT, envio.id), 403);
  });

  it("REQ-SUC-014: un subcontratista que ve la línea entera lee, pero no emite, registra ni valida, ni ve la constancia", async () => {
    const sub: Usuario = { ...subcontratistaDe(empresa, []), alcance: { ...usuario.alcance, lineas: ["belgrano"] } };
    await rechaza(pedir(limitadoA(empresa, sub), "GET", `${DOCUMENTOS}/${documento.id}`), 404);
    const visto = await ok(pedir(sub, "GET", `${DOCUMENTOS}/${documento.id}`));
    expect(visto.envios[0]).toMatchObject({ destinatario: null, constancia: null });
    await rechaza(pedir(sub, "POST", DOCUMENTOS, { ...PARTE, periodo: "2027-09-01" }), 403);
    await rechaza(enviar(sub, documento), 403);
    await rechaza(validar(sub, envio.id), 403);
    await rechaza(pedir(sub, "GET", `${ENVIOS}/${envio.id}/archivo`), 403);
  });

  it("REQ-SUC-014: el listado se pagina sin repetir ni omitir y rechaza un cursor ajeno", async () => {
    const otra = emisorDe("emp-doc-listado");
    const emitidos: string[] = [];
    for (const periodo of ["2027-09-05", "2027-09-06", "2027-09-07"]) {
      emitidos.push((await emitir(otra, { ...PARTE, periodo })).id);
    }
    const vistos: { id: string; empresa: string }[] = [];
    let siguiente: string | null = null;
    do {
      const pagina: { documentos: { id: string; empresa: string }[]; siguiente: string | null } = await ok(
        pedir(otra, "GET", `${DOCUMENTOS}?limite=2${siguiente ? `&despuesDe=${siguiente}` : ""}`),
      );
      vistos.push(...pagina.documentos);
      siguiente = pagina.siguiente;
    } while (siguiente);
    // Ve los de todas las empresas: ninguno se repite y los propios están todos.
    expect(new Set(vistos.map((d) => d.id)).size).toBe(vistos.length);
    const propios = vistos.filter((d) => d.empresa === otra.empresa).map((d) => d.id);
    expect(propios.sort()).toEqual(emitidos.sort());
    await rechaza(pedir(otra, "GET", `${DOCUMENTOS}?despuesDe=no-es-un-cursor`), 400, "cursor-invalido");
  });

  it("REQ-SUC-016: la exportación del módulo lleva los documentos y los envíos, sin a quién, la constancia ni quién", async () => {
    const exportar = async (quien: Usuario) => {
      const r = await pedir(quien, "GET", "/sucesos/exportacion?formato=json");
      expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
      const { archivos } = r.json() as { archivos: { archivo: string; contenido: string }[] };
      const filas = (tabla: string): Record<string, string>[] =>
        JSON.parse(archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "[]");
      return { cuerpo: r.body, filas };
    };
    // De otra empresa, para que haya una validación que la exportación limitada tenga que dejar afuera.
    const conValidacion = "emp-doc-alcance-validado";
    const tardio = await cargadoTarde(conValidacion);
    await ok(validar(jefeDe(conValidacion), tardio.envio.id), 201);

    const { cuerpo, filas } = await exportar(usuario);
    const propias = (tabla: string) => filas(tabla).filter((f) => f.empresa_id === empresa);
    expect(propias("documentos_a_la_cnrt").map((f) => [f.id, f.huella])).toEqual([[documento.id, documento.huella]]);
    expect(propias("documentos_a_la_cnrt")[0]).not.toHaveProperty("emitido_por");
    expect(propias("envios_a_la_cnrt").map((f) => f.id)).toEqual([envio.id]);
    expect(cuerpo).not.toMatch(/Ana Gómez|Message-ID/);

    // Los ids de los sucesos y los números de los textos reservados son también de otras empresas.
    const TABLAS = ["documentos_a_la_cnrt", "envios_a_la_cnrt", "validaciones_de_envio_a_la_cnrt"];
    for (const tabla of TABLAS) {
      expect(filas(tabla).filter((f) => f.empresa_id === conValidacion)).toHaveLength(1);
    }
    for (const limitado of [limitadoA(empresa, usuario), limitadoA(conValidacion, tardio.usuario)]) {
      const limitada = await exportar(limitado);
      for (const tabla of TABLAS) expect(limitada.filas(tabla)).toEqual([]);
    }
  });
});
