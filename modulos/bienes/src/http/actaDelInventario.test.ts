// Acta del inventario inicial firmada fuera del sistema, con su PDF y la huella comunicada y encadenada (REQ-BIE-006;
// contrato 5.4.2, 6.1 y 34.3; ADR 0017, opción A + D; T1-167) contra PostgreSQL real y el MinIO de
// `@crm/archivos/pruebas` (ADR 0006: sin mocks), con `fastify.inject`. El almacén del módulo es el real, con un registro
// de lo que se sube para comprobar que un pedido rechazado no sube nada (lo que entra en COMPLIANCE no se borra).
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  congelarPorHttp,
  type Entorno,
  idDeTexto,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`. */
const subidas: string[] = [];

const almacenReal = () => (real as NonNullable<typeof real>).almacen;
const almacen: Almacen & Pick<AlmacenS3, "versionesDe"> = {
  prepararBucket: () => almacenReal().prepararBucket(),
  async subir(entrada) {
    subidas.push(entrada.clave);
    return almacenReal().subir(entrada);
  },
  leer: (referencia) => almacenReal().leer(referencia),
  urlFirmada: (referencia) => almacenReal().urlFirmada(referencia),
  // T1-356: la verificación mira el historial de cada clave.
  versionesDe: (clave, opciones) => almacenReal().versionesDe(clave, opciones),
};

/** El tope de las cargas de bienes en este entorno: chico, para probar el 413 sin mandar 50 MB. */
const TOPE = 4096;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen, tamanoMaximoDeArchivo: TOPE });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

/** Un PDF (empieza con `%PDF-`) distinto para cada texto. */
const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const comoPdf = (texto: string) => ({ tipo: "application/pdf", contenido: base64(pdf(texto)) });

const CONSTANCIAS = [
  {
    parte: "concesionario",
    representante: "Juan Gómez",
    documento: "DNI 20111222",
    cargo: "Apoderado",
    fecha: "2027-03-10",
  },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
];

/** Las mismas, como quedan en el acta y en la auditoría: el id con que se guardó el documento, en su lugar (T1-499). */
const conDocumentoGuardado = () =>
  CONSTANCIAS.map(({ documento, ...c }) => (documento === undefined ? c : { ...c, documentoId: idDeTexto() }));

const pedidoDeActa = (cambios: Record<string, unknown> = {}) => ({
  archivo: comoPdf("Acta de TdP Belgrano N.º 1, firmada"),
  constancias: CONSTANCIAS,
  ...cambios,
});

const pedidoDeComunicacion = (cambios: Record<string, unknown> = {}) => ({
  medio: "carta_documento",
  destinatarios: ["cnrt", "concedente", "bcyl"],
  fechaDeEnvio: "2027-03-12",
  constanciaDeEnvio: comoPdf("Carta documento CD 123456789 AR, con aviso de recepción"),
  ...cambios,
});

const cargarActa = (usuario: Usuario, id: string, cuerpo: Record<string, unknown> = pedidoDeActa()) =>
  pedir(usuario, "POST", `${INVENTARIOS_INICIALES}/${id}/acta`, cuerpo);

const comunicar = (usuario: Usuario, id: string, cuerpo: Record<string, unknown> = pedidoDeComunicacion()) =>
  pedir(usuario, "POST", `${INVENTARIOS_INICIALES}/${id}/comunicaciones`, cuerpo);

const verificar = async (id: string, usuario: Usuario = USUARIOS.cnrt) => {
  const respuesta = await pedir(usuario, "POST", `${INVENTARIOS_INICIALES}/${id}/verificacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
};

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

/** Todas las claves de un JSON, a cualquier profundidad. */
function claves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(claves);
  if (valor && typeof valor === "object") {
    return Object.entries(valor).flatMap(([clave, hijo]) => [clave, ...claves(hijo)]);
  }
  return [];
}

/** Corre `sentencia` como dueño de la base con los triggers apagados: lo que haría quien quiera tapar algo. */
async function saltandoTriggers(sentencia: string, parametros: unknown[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(sentencia, parametros);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

async function filas(tabla: string) {
  const { rows } = await sql<{ n: number }>`select count(*)::int as n from ${sql.table(tabla)}`.execute(
    entorno.dbAdmin,
  );
  return rows[0]?.n;
}

describe("acta del inventario inicial de Belgrano firmada fuera del sistema (ADR 0017, A + D)", () => {
  let inventario: { id: string; huella: string; registro: { secuencia: number; huella: string } };

  beforeAll(async () => {
    const bien = await crear("/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
      estado: "bueno",
    });
    await crear("/bienes/relevamientos", {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Bueno",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    await crear(
      "/bienes/informes-conjuntos",
      { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
      USUARIOS.reservado,
    );
    inventario = await congelarPorHttp(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
    });
  });

  it("REQ-BIE-006: registrar la comunicación antes de cargar el acta da 422 y no sube nada", async () => {
    const respuesta = await comunicar(USUARIOS.concesionario, inventario.id);
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "acta-sin-cargar" });
    expect(subidas).toEqual([]);
  });

  it("REQ-BIE-006: sin las tres partes en la constancia, o sin el PDF, el acta no se carga: 422 con todas las faltas", async () => {
    const sinPartes = await cargarActa(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeActa({ archivo: null, constancias: [CONSTANCIAS[0], { ...CONSTANCIAS[1], cargo: " " }] }),
    );
    expect(sinPartes.statusCode, sinPartes.body).toBe(422);
    expect(sinPartes.json()).toMatchObject({ codigo: "acta-incompleta" });
    expect(campos(sinPartes)).toEqual(["constancias/1/cargo", "constancias/bcyl", "archivo/contenido"]);
    const sinNada = await cargarActa(USUARIOS.concesionario, inventario.id, {});
    expect(sinNada.statusCode).toBe(422);
    expect(campos(sinNada)).toEqual([
      "constancias/concesionario",
      "constancias/concedente",
      "constancias/bcyl",
      "archivo/contenido",
    ]);
    // Una fecha del acta anterior a la del Acta de TdP tampoco: la constancia es de lo que figura en el acta.
    const antes = await cargarActa(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeActa({ constancias: [{ ...CONSTANCIAS[0], fecha: "2027-03-09" }, CONSTANCIAS[1], CONSTANCIAS[2]] }),
    );
    expect(campos(antes)).toEqual(["constancias/0/fecha"]);
    expect(subidas).toEqual([]);
    expect(await filas("bienes.actas_de_inventario_inicial")).toBe(0);
  });

  it("REQ-BIE-006: cargar el acta de un inventario de otra empresa da 404 sin subir nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413", async () => {
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.contratista, USUARIOS.operador, USUARIOS.subcontratistaC3]) {
      const ajeno = await cargarActa(usuario, inventario.id);
      expect(ajeno.statusCode, usuario.id).toBe(404);
      expect(ajeno.body).not.toContain(inventario.huella);
    }
    expect((await cargarActa(USUARIOS.cnrt, inventario.id)).statusCode).toBe(403);
    const jpeg = { tipo: "image/jpeg", contenido: base64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])) };
    const noPdf = await cargarActa(USUARIOS.concesionario, inventario.id, pedidoDeActa({ archivo: jpeg }));
    expect(noPdf.statusCode, noPdf.body).toBe(415);
    // Declarado PDF pero sin la firma del formato: tampoco.
    const disfrazado = await cargarActa(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeActa({ archivo: { ...jpeg, tipo: "application/pdf" } }),
    );
    expect(disfrazado.statusCode, disfrazado.body).toBe(415);
    const grande = await cargarActa(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeActa({ archivo: comoPdf("x".repeat(TOPE)) }),
    );
    expect(grande.statusCode, grande.body).toBe(413);
    expect(subidas).toEqual([]);
    expect(await filas("bienes.actas_de_inventario_inicial")).toBe(0);
  });

  it("REQ-BIE-006: el acta firmada se carga con su PDF en el almacén y la constancia de quién firmó según el acta, encadenada en la auditoría; no se carga otra", async () => {
    const respuesta = await cargarActa(USUARIOS.concesionario, inventario.id);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const acta = respuesta.json();
    const bytes = pdf("Acta de TdP Belgrano N.º 1, firmada");
    expect(acta).toMatchObject({
      huellaDelContenido: inventario.huella,
      archivo: { tamano: bytes.length },
      constancias: conDocumentoGuardado(),
      cargadaPor: "usuario:u-concesionario",
      cargadaEn: "2027-03-12T15:00:00.000Z",
    });
    // Ningún campo la llama «firma» ni dice que una parte firmó en el sistema.
    expect(claves(acta).filter((c) => /firma/i.test(c))).toEqual([]);
    // T1-381: la respuesta lleva la huella y el tamaño; dónde está guardado, solo la fila.
    const guardado = await pdfGuardado(entorno.dbAdmin, acta.id);
    expect(acta.archivo).toEqual({ huella: guardado.huella, tamano: guardado.tamano });
    expect(subidas).toEqual([guardado.clave]);
    expect(guardado.clave).toBe(`bienes/concesionaria/inventarios-iniciales/${inventario.id}/actas/${acta.id}.pdf`);
    // El PDF está en el almacén con su SHA-256 (que `leer` verifica).
    const leido = await almacenReal().leer({ clave: guardado.clave, version: guardado.version });
    expect(Buffer.from(leido.contenido).equals(Buffer.from(bytes))).toBe(true);
    expect(leido.huella).toBe(acta.archivo.huella);

    // Encadenada: el registro de la auditoría tiene las tres cosas y el acta guarda su secuencia y su huella.
    const { rows } = await sql<{ secuencia: string; huella: string; despues: Record<string, unknown> }>`
      select secuencia, huella, despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventario.id}`} and accion = 'cargar-acta'`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([
      {
        secuencia: String(acta.registro.secuencia),
        huella: acta.registro.huella,
        despues: expect.objectContaining({
          huellaDelContenido: inventario.huella,
          archivo: guardado,
          constancias: conDocumentoGuardado(),
        }),
      },
    ]);
    // T1-499: el documento de quien firmó está solo en la tabla reservada, con el id que llevan el acta y su registro.
    const { rows: documentos } = await sql<{ id: string; texto: string }>`
      select id, texto from bienes.textos_de_la_auditoria where campo = 'constancias[].documento'`.execute(
      entorno.dbAdmin,
    );
    expect(documentos).toEqual([{ id: acta.constancias[0].documentoId, texto: "DNI 20111222" }]);
    expect(JSON.stringify([acta, rows])).not.toContain("20111222");
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.acta-del-inventario-cargada'`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([
      {
        datos: expect.objectContaining({
          actaId: acta.id,
          huellaDelContenido: inventario.huella,
          huellaDelActa: acta.archivo.huella,
          partes: ["concesionario", "concedente", "bcyl"],
        }),
      },
    ]);
    const leidoPorId = await pedir(USUARIOS.cnrt, "GET", `${INVENTARIOS_INICIALES}/${inventario.id}`);
    expect(leidoPorId.json()).toMatchObject({ acta, comunicaciones: [] });

    // El acta cargada no se edita ni se reemplaza.
    const otra = await cargarActa(USUARIOS.colega, inventario.id, pedidoDeActa({ archivo: comoPdf("Otra acta") }));
    expect(otra.statusCode, otra.body).toBe(409);
    expect(subidas).toHaveLength(1);
  });

  it("REQ-BIE-006: registrar la comunicación de un inventario de otra empresa da 404 sin subir nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413", async () => {
    const antes = subidas.length;
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.contratista, USUARIOS.subcontratistaC3]) {
      expect((await comunicar(usuario, inventario.id)).statusCode, usuario.id).toBe(404);
    }
    expect((await comunicar(USUARIOS.cnrt, inventario.id)).statusCode).toBe(403);
    const png = {
      tipo: "image/png",
      contenido: base64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])),
    };
    const noPdf = await comunicar(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeComunicacion({ constanciaDeEnvio: png }),
    );
    expect(noPdf.statusCode, noPdf.body).toBe(415);
    const grande = await comunicar(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeComunicacion({ constanciaDeEnvio: comoPdf("y".repeat(TOPE)) }),
    );
    expect(grande.statusCode, grande.body).toBe(413);
    const incompleta = await comunicar(USUARIOS.concesionario, inventario.id, {
      medio: "whatsapp",
      destinatarios: [],
      fechaDeEnvio: "2027-03-09",
    });
    expect(incompleta.statusCode).toBe(422);
    expect(campos(incompleta)).toEqual(["medio", "destinatarios", "fechaDeEnvio", "constanciaDeEnvio/contenido"]);
    expect(subidas).toHaveLength(antes);
    expect(await filas("bienes.comunicaciones_de_la_huella")).toBe(0);
  });

  it("REQ-BIE-006: la comunicación fehaciente de la huella queda con su constancia de envío en el almacén y encadenada en la auditoría", async () => {
    const respuesta = await comunicar(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeComunicacion({ destinatarios: ["cnrt", "bcyl"] }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const comunicacion = respuesta.json();
    const { acta } = (await pedir(USUARIOS.concesionario, "GET", `${INVENTARIOS_INICIALES}/${inventario.id}`)).json();
    expect(comunicacion).toMatchObject({
      medio: "carta_documento",
      destinatarios: ["cnrt", "bcyl"],
      fechaDeEnvio: "2027-03-12",
      huellaDelContenido: inventario.huella,
      huellaDelActa: acta.archivo.huella,
      registradaPor: "usuario:u-concesionario",
    });
    const guardada = await pdfGuardado(entorno.dbAdmin, comunicacion.id);
    expect(comunicacion.constanciaDeEnvio).toEqual({ huella: guardada.huella, tamano: guardada.tamano });
    const leido = await almacenReal().leer({ clave: guardada.clave, version: guardada.version });
    expect(leido.huella).toBe(comunicacion.constanciaDeEnvio.huella);
    const { rows } = await sql<{ secuencia: string; huella: string; despues: Record<string, unknown> }>`
      select secuencia, huella, despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventario.id}`} and accion = 'comunicar-huella'`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([
      {
        secuencia: String(comunicacion.registro.secuencia),
        huella: comunicacion.registro.huella,
        despues: expect.objectContaining({
          huellaDelContenido: inventario.huella,
          huellaDelActa: acta.archivo.huella,
          constanciaDeEnvio: guardada,
        }),
      },
    ]);
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.huella-del-inventario-comunicada'`.execute(entorno.dbAdmin);
    expect(eventos).toEqual([{ datos: expect.objectContaining({ comunicacionId: comunicacion.id }) }]);
    // Falta el Concedente: una nota con cargo después.
    entorno.reloj.avanzar(24 * 60 * 60 * 1000);
    const nota = await comunicar(
      USUARIOS.concesionario,
      inventario.id,
      pedidoDeComunicacion({
        medio: "nota_con_cargo",
        destinatarios: ["concedente"],
        fechaDeEnvio: "2027-03-13",
        constanciaDeEnvio: comoPdf("Nota con cargo de recepción del Ministerio"),
      }),
    );
    expect(nota.statusCode, nota.body).toBe(201);
  });

  it("REQ-BIE-006: la verificación recalcula la huella, lee los PDF del almacén y compara todo contra los registros encadenados, y dice qué comprobó sin afirmar una firma", async () => {
    const verificacion = await verificar(inventario.id);
    expect(verificacion).toMatchObject({
      inventarioId: inventario.id,
      huella: inventario.huella,
      huellaRecalculada: inventario.huella,
      integro: true,
      actaCargada: true,
      comunicadaA: ["cnrt", "bcyl", "concedente"],
      faltaComunicarA: [],
      autoria: expect.stringContaining("lo verifica una persona mirando el PDF"),
    });
    expect(
      verificacion.comprobaciones.map((c: { comprobado: string; contra: string; coincide: boolean }) => [
        c.comprobado,
        c.contra,
        c.coincide,
      ]),
    ).toEqual([
      ["contenido", "huella-guardada", true],
      ["contenido", "registro-del-congelamiento", true],
      ["pdf-del-acta", "almacen", true],
      ["pdf-del-acta", "registro-de-la-carga-del-acta", true],
      ["constancia-de-envio", "almacen", true],
      ["constancia-de-envio", "registro-de-la-comunicacion", true],
      ["constancia-de-envio", "almacen", true],
      ["constancia-de-envio", "registro-de-la-comunicacion", true],
    ]);
    expect(JSON.stringify(verificacion)).not.toMatch(/firmó (el|la) (concesionario|concedente|bcyl)/i);
    expect(claves(verificacion).filter((c) => /firma/i.test(c))).toEqual([]);
  });

  it("REQ-BIE-006: reescribir contenido, huella y constancias de la fila con un rol con permiso de UPDATE, saltando los triggers, da no íntegro porque no coincide con el registro encadenado", async () => {
    // Primero solo las constancias de quién firmó según el acta: la fila dice otro representante.
    await saltandoTriggers(
      `update bienes.actas_de_inventario_inicial
          set constancias = jsonb_set(constancias, '{0,representante}', '"Otro apoderado"')
        where inventario_id = $1`,
      [inventario.id],
    );
    const constanciasTapadas = await verificar(inventario.id, USUARIOS.concesionario);
    expect(constanciasTapadas.integro).toBe(false);
    expect(constanciasTapadas.comprobaciones).toContainEqual(
      expect.objectContaining({
        contra: "registro-de-la-carga-del-acta",
        coincide: false,
        detalle: expect.stringContaining("constancias"),
      }),
    );

    // Después el contenido y su huella, recalculada para que la fila sea coherente consigo misma.
    await saltandoTriggers(
      `update bienes.inventarios_iniciales
          set contenido = jsonb_set(contenido, '{bienes,0,estado}', '"regular"')
        where id = $1`,
      [inventario.id],
    );
    const { rows } = await sql<{ contenido: unknown }>`
      select contenido from bienes.inventarios_iniciales where id = ${inventario.id}`.execute(entorno.dbAdmin);
    const tapada = huellaDeContenido(rows[0]?.contenido);
    await saltandoTriggers(`update bienes.inventarios_iniciales set huella = $1 where id = $2;`, [
      tapada,
      inventario.id,
    ]);
    await saltandoTriggers(
      "update bienes.actas_de_inventario_inicial set huella_del_contenido = $1 where inventario_id = $2",
      [tapada, inventario.id],
    );
    const todoTapado = await verificar(inventario.id);
    expect(todoTapado).toMatchObject({ huella: tapada, huellaRecalculada: tapada, integro: false });
    const porContra = Object.fromEntries(
      todoTapado.comprobaciones.map((c: { contra: string; coincide: boolean }) => [c.contra, c.coincide]),
    );
    // La fila es coherente consigo misma y los PDF siguen en el almacén; no coincide con lo encadenado.
    expect(porContra).toEqual({
      "huella-guardada": true,
      almacen: true,
      "registro-del-congelamiento": false,
      "registro-de-la-carga-del-acta": false,
      "registro-de-la-comunicacion": false,
    });
    const { rows: verificaciones } = await sql<{ despues: { integro: boolean } }>`
      select despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventario.id}`} and accion = 'verificar' order by secuencia`.execute(
      entorno.dbAdmin,
    );
    expect(verificaciones.map((r) => r.despues.integro)).toEqual([true, false, false]);
  });
});
