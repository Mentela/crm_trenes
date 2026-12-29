// La constatación de la AC en el reclamo (REQ-BIE-007; contrato 9.6.7 y 34.3; anexo IV 5, regla general; ADR 0017,
// opción A + D; T1-175) contra PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006: sin mocks), con
// `fastify.inject`. El escudo del 9.6.7 solo con el acta de constatación adjunta con su huella (única por reclamo), con
// el estado constatado cargado en el mismo paso y confirmada por otra persona; lo que entra en COMPLIANCE no se borra,
// así que un pedido rechazado no sube nada (el almacén del módulo es el real, con un registro de lo que se sube).
import { createHash } from "node:crypto";
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Trx } from "../aplicacion/comun.ts";
import { cerrarInformeConjunto, editarReclamo } from "../aplicacion/index.ts";
import { calificarReclamo } from "../dominio/lineaDeBase.ts";
import {
  congelarEntreDos,
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`. */
const subidas: string[] = [];

/**
 * Para forzar carreras y fallos después de subir (T1-252): cuánto tarda cada subida, si devuelve otra huella y si el
 * almacén guarda el objeto pero la respuesta se pierde (el `subir` lanza después de escribir).
 */
const doble = { demoraMs: 0, otraHuella: false, perderRespuesta: false };

/** Una promesa que se cumple cuando el test lo dice. */
function promesaAbierta() {
  let cumplir = () => {};
  const promesa = new Promise<void>((listo) => {
    cumplir = listo;
  });
  return { promesa, cumplir };
}

/** La barrera de las subidas (T1-363): `llego` avisa que una subida entró al almacén; no sigue hasta `soltar`. */
let retencion: { llego: () => void; soltada: Promise<void> } | undefined;

const almacenReal = () => (real as NonNullable<typeof real>).almacen;
const almacen: Almacen & Pick<AlmacenS3, "versionesDe"> = {
  prepararBucket: () => almacenReal().prepararBucket(),
  async subir(entrada) {
    subidas.push(entrada.clave);
    if (retencion) {
      retencion.llego();
      await retencion.soltada;
    }
    if (doble.demoraMs > 0) await new Promise((listo) => setTimeout(listo, doble.demoraMs));
    const guardado = await almacenReal().subir(entrada);
    if (doble.perderRespuesta) throw new Error("socket hang up: la respuesta del PutObject no llegó");
    // El objeto ya quedó en COMPLIANCE; el almacén responde con otra huella y el pedido falla después de subir.
    return doble.otraHuella ? { ...guardado, huella: "0".repeat(64) } : guardado;
  },
  leer: (referencia) => almacenReal().leer(referencia),
  urlFirmada: (referencia) => almacenReal().urlFirmada(referencia),
  // T1-372: la verificación mira el historial de cada clave.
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

const RECLAMOS = "/bienes/reclamos";

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH" | "DELETE", url: string, cuerpo?: unknown) {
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

const CONSTATO = { nombre: "Ana Pérez", cargo: "Inspectora de la Gerencia de Infraestructura de la CNRT" };

let actas = 0;
/** El pedido del acta de constatación: el PDF (uno distinto cada vez), el estado que figura en ella y quién constató. */
const pedidoDeConstatacion = (cambios: Record<string, unknown> = {}) => ({
  estadoConstatado: "regular",
  constatadaPor: CONSTATO,
  fechaDeConstatacion: "2027-03-12",
  archivo: comoPdf(`Acta de constatación CNRT N.º ${++actas}`),
  ...cambios,
});

const pedidoDeComunicacion = (cambios: Record<string, unknown> = {}) => ({
  medio: "nota_con_cargo",
  destinatarios: ["cnrt"],
  fechaDeEnvio: "2027-03-12",
  constanciaDeEnvio: comoPdf("Nota con cargo de recepción de la CNRT"),
  ...cambios,
});

const adjuntar = (usuario: Usuario, id: string, cuerpo: Record<string, unknown> = pedidoDeConstatacion()) =>
  pedir(usuario, "POST", `${RECLAMOS}/${id}/constatacion`, cuerpo);
const confirmar = (usuario: Usuario, id: string) =>
  pedir(usuario, "POST", `${RECLAMOS}/${id}/constatacion/confirmacion`);
const comunicar = (usuario: Usuario, id: string, cuerpo: Record<string, unknown> = pedidoDeComunicacion()) =>
  pedir(usuario, "POST", `${RECLAMOS}/${id}/constatacion/comunicaciones`, cuerpo);
const leer = async (id: string, usuario: Usuario = USUARIOS.cnrt) => {
  const respuesta = await pedir(usuario, "GET", `${RECLAMOS}/${id}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
};

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function filas(tabla: string) {
  const { rows } = await sql<{ n: number }>`select count(*)::int as n from ${sql.table(tabla)}`.execute(
    entorno.dbAdmin,
  );
  return rows[0]?.n;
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

/** Todas las claves de un JSON, a cualquier profundidad. */
function claves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(claves);
  if (valor && typeof valor === "object") {
    return Object.entries(valor).flatMap(([clave, hijo]) => [clave, ...claves(hijo)]);
  }
  return [];
}

const ROLES_DEL_CONCESIONARIO = [
  ["concesionario", USUARIOS.concesionario],
  ["subcontratista del ramal", USUARIOS.subcontratistaC3],
  ["operador", USUARIOS.operadorDeLaConcesionaria],
] as const;

describe("constatación de la AC en el reclamo, con el acta adjunta (ADR 0017, A + D)", () => {
  let estacion: string;
  let galpon: string;
  /** Un reclamo por rol, cargado con el estado constatado igual al del maestro y sin acta. */
  const porRol = new Map<string, string>();

  const reclamoNuevo = async (usuario: Usuario = USUARIOS.concesionario, cambios: Record<string, unknown> = {}) =>
    (
      await crear(
        RECLAMOS,
        {
          bienId: estacion,
          fecha: "2027-03-12",
          referencia: "Nota CNRT GI 12/2027",
          descripcion: "Durmientes en mal estado en el andén",
          estadoConstatado: "regular",
          ...cambios,
        },
        usuario,
      )
    ).id as string;

  beforeAll(async () => {
    const bien = (cambios: Record<string, unknown>) =>
      crear("/bienes/inventario", {
        clase: "transferido",
        linea: "belgrano",
        tipo: "estacion",
        descripcion: "Estación del km 20",
        ramal: "c3",
        km: 20,
        estado: "regular",
        ...cambios,
      });
    estacion = (await bien({})).id;
    galpon = (await bien({ tipo: "instalacion", descripcion: "Galpón", ramal: "c14", km: 120, estado: "bueno" })).id;
    for (const bienId of [estacion, galpon]) {
      await crear("/bienes/relevamientos", {
        bienId,
        existencia: "verificada",
        estadoFisico: "Regular",
        estadoJuridico: "Dominio del Estado nacional",
        fecha: "2027-03-05",
        responsable: "Ana Pérez (CNRT)",
      });
    }
    await crear(
      "/bienes/informes-conjuntos",
      { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
      USUARIOS.reservado,
    );
    await congelarPorHttp(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
    });
  });

  it("REQ-BIE-007: un concesionario, un subcontratista del ramal y un operador cargan un reclamo con el estado constatado igual al del maestro, sin deterioro y sin acta, y queda pendiente de constatación", async () => {
    for (const [rol, usuario] of ROLES_DEL_CONCESIONARIO) {
      const id = await reclamoNuevo(usuario);
      porRol.set(rol, id);
      const reclamo = await leer(id);
      expect(reclamo, rol).toMatchObject({
        estadoConstatado: "regular",
        registradoPor: `usuario:${usuario.id}`,
        constatacion: null,
        evaluacion: {
          calificacion: "pendiente_de_constatacion",
          noSancionable: false,
          cita: expect.stringContaining("Contrato 9.6.7"),
          estadoAlReclamo: "regular",
          detalle: expect.stringContaining("sin acta de constatación"),
          constatacion: { apoyo: "sin_acta", huellaDelActa: null },
        },
      });
      expect(reclamo.evaluacion.constatacion.detalle, rol).toContain("sin acta de constatación");
    }
  });

  it("REQ-BIE-007: adjuntar el acta de constatación a un reclamo de otra empresa da 404 sin subir nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413", async () => {
    const id = porRol.get("concesionario") as string;
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.operador, USUARIOS.contratista]) {
      const ajeno = await adjuntar(usuario, id);
      expect(ajeno.statusCode, usuario.id).toBe(404);
    }
    // Fuera de su ramal: el galpón del C-14 no lo ve el subcontratista del C-3.
    const delC14 = await reclamoNuevo(USUARIOS.concesionario, { bienId: galpon, estadoConstatado: null });
    expect((await adjuntar(USUARIOS.subcontratistaC3, delC14)).statusCode).toBe(404);
    expect((await adjuntar(USUARIOS.concesionario, "rac_00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await adjuntar(USUARIOS.cnrt, id)).statusCode).toBe(403);
    const jpeg = { tipo: "image/jpeg", contenido: base64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])) };
    const noPdf = await adjuntar(USUARIOS.concesionario, id, pedidoDeConstatacion({ archivo: jpeg }));
    expect(noPdf.statusCode, noPdf.body).toBe(415);
    const disfrazado = await adjuntar(
      USUARIOS.concesionario,
      id,
      pedidoDeConstatacion({ archivo: { ...jpeg, tipo: "application/pdf" } }),
    );
    expect(disfrazado.statusCode, disfrazado.body).toBe(415);
    const grande = await adjuntar(
      USUARIOS.concesionario,
      id,
      pedidoDeConstatacion({ archivo: comoPdf("x".repeat(TOPE)) }),
    );
    expect(grande.statusCode, grande.body).toBe(413);
    expect(subidas).toEqual([]);
    expect(await filas("bienes.constataciones_de_reclamo")).toBe(0);
  });

  it("REQ-BIE-007: el estado constatado va con el acta: sin el estado el acta no se adjunta (422) y no sube nada, ni se carga el estado después", async () => {
    const id = porRol.get("concesionario") as string;
    const sinEstado = await adjuntar(USUARIOS.concesionario, id, pedidoDeConstatacion({ estadoConstatado: null }));
    expect(sinEstado.statusCode, sinEstado.body).toBe(422);
    expect(sinEstado.json()).toMatchObject({ codigo: "constatacion-incompleta" });
    expect(campos(sinEstado)).toEqual(["estadoConstatado"]);
    const sinNada = await adjuntar(USUARIOS.concesionario, id, {});
    expect(sinNada.statusCode).toBe(422);
    expect(campos(sinNada)).toEqual([
      "estadoConstatado",
      "constatadaPor/nombre",
      "constatadaPor/cargo",
      "fechaDeConstatacion",
      "archivo/contenido",
    ]);
    expect(subidas).toEqual([]);
    // El estado constatado no se carga después en el reclamo: es dato de la AC (422 `reclamo-inmutable`).
    const sinEstadoAlta = await reclamoNuevo(USUARIOS.concesionario, { estadoConstatado: null });
    const despues = await pedir(USUARIOS.concesionario, "PATCH", `${RECLAMOS}/${sinEstadoAlta}`, {
      version: 1,
      estadoConstatado: "regular",
    });
    expect(despues.statusCode, despues.body).toBe(422);
    expect(despues.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    expect((await leer(sinEstadoAlta)).evaluacion.calificacion).toBe("pendiente_de_constatacion");
  });

  it("REQ-BIE-007: un acta fechada antes del reclamo o antes del Acta de TdP da 422 `constatacion-incompleta` con la falta en `fechaDeConstatacion`, junto con las demás, y no sube nada (T1-253)", async () => {
    const antes = subidas.length;
    // Contrato 9.6.7: el acta constata el estado del bien en el reclamo (del 2027-03-12).
    const id = await reclamoNuevo();
    const anteriorAlReclamo = await adjuntar(
      USUARIOS.concesionario,
      id,
      pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-11" }),
    );
    expect(anteriorAlReclamo.statusCode, anteriorAlReclamo.body).toBe(422);
    expect(anteriorAlReclamo.json()).toMatchObject({ codigo: "constatacion-incompleta" });
    expect(campos(anteriorAlReclamo)).toEqual(["fechaDeConstatacion"]);
    expect(anteriorAlReclamo.body).toContain("2027-03-12");
    const conOtrasFaltas = await adjuntar(
      USUARIOS.concesionario,
      id,
      pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-11", estadoConstatado: null, archivo: null }),
    );
    expect(conOtrasFaltas.statusCode, conOtrasFaltas.body).toBe(422);
    expect(campos(conOtrasFaltas)).toEqual(["estadoConstatado", "fechaDeConstatacion", "archivo/contenido"]);
    // Contrato 9.6.7 y 5.4.2: un reclamo del 2027-03-05 y un acta del 2027-03-08, antes del Acta de TdP del 2027-03-10.
    const anteriorALaTdp = await adjuntar(
      USUARIOS.concesionario,
      await reclamoNuevo(USUARIOS.concesionario, { fecha: "2027-03-05" }),
      pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }),
    );
    expect(anteriorALaTdp.statusCode, anteriorALaTdp.body).toBe(422);
    expect(anteriorALaTdp.json()).toMatchObject({ codigo: "constatacion-incompleta" });
    expect(campos(anteriorALaTdp)).toEqual(["fechaDeConstatacion"]);
    expect(anteriorALaTdp.body).toContain("Acta de TdP");
    expect(anteriorALaTdp.body).toContain("2027-03-10");
    expect(subidas).toHaveLength(antes);
    expect((await leer(id)).constatacion).toBeNull();
  });

  it("REQ-BIE-007: el acta se adjunta con su huella y la constancia de quién constató según el acta, encadenada en la auditoría, y sin la confirmación de otra persona el reclamo sigue pendiente", async () => {
    entorno.reloj.avanzar(60 * 60 * 1000); // 16:00 UTC
    for (const [rol, usuario] of ROLES_DEL_CONCESIONARIO) {
      const id = porRol.get(rol) as string;
      const texto = `Acta de constatación del reclamo del ${rol}`;
      const respuesta = await adjuntar(usuario, id, pedidoDeConstatacion({ archivo: comoPdf(texto) }));
      expect(respuesta.statusCode, respuesta.body).toBe(201);
      const reclamo = respuesta.json();
      const bytes = pdf(texto);
      expect(reclamo, rol).toMatchObject({
        registradoPor: `usuario:${usuario.id}`,
        constatacion: {
          estadoConstatado: "regular",
          constatadaPor: CONSTATO,
          fechaDeConstatacion: "2027-03-12",
          archivo: { tamano: bytes.length },
          cargadaPor: `usuario:${usuario.id}`,
          cargadaEn: "2027-03-12T16:00:00.000Z",
          confirmacion: null,
          comunicaciones: [],
        },
        evaluacion: {
          calificacion: "pendiente_de_constatacion",
          noSancionable: false,
          constatacion: { apoyo: "acta_sin_confirmar" },
        },
      });
      const { archivo, registro } = reclamo.constatacion;
      expect(reclamo.evaluacion.constatacion.huellaDelActa).toBe(archivo.huella);
      expect(reclamo.evaluacion.detalle).toContain(archivo.huella);
      // T1-381: la respuesta lleva la huella y el tamaño; dónde está guardado, solo la fila.
      const guardado = await pdfGuardado(entorno.dbAdmin, reclamo.constatacion.id);
      expect(archivo).toEqual({ huella: guardado.huella, tamano: guardado.tamano });
      expect(guardado.clave).toBe(`bienes/concesionaria/reclamos/${id}/constataciones/${reclamo.constatacion.id}.pdf`);
      // Nada se llama «firma» (la «confirmación» es otra cosa: la separación de funciones).
      expect(claves(reclamo).filter((c) => /^firma|Firma/.test(c))).toEqual([]);
      // El PDF está en el almacén con su SHA-256 (que `leer` verifica).
      const leido = await almacenReal().leer({ clave: guardado.clave, version: guardado.version });
      expect(Buffer.from(leido.contenido).equals(Buffer.from(bytes))).toBe(true);
      expect(leido.huella).toBe(archivo.huella);
      // Encadenada: el registro de la auditoría tiene la huella y lo que figura en el acta.
      const { rows } = await sql<{ secuencia: string; huella: string; despues: Record<string, unknown> }>`
        select secuencia, huella, despues from auditoria.registro
         where recurso = ${`bienes.reclamo/${id}`} and accion = 'adjuntar-constatacion'`.execute(entorno.dbAdmin);
      expect(rows).toEqual([
        {
          secuencia: String(registro.secuencia),
          huella: registro.huella,
          despues: expect.objectContaining({ archivo: guardado, estadoConstatado: "regular", constatadaPor: CONSTATO }),
        },
      ]);
    }
    expect(subidas).toHaveLength(3);
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.constatacion-del-reclamo-adjuntada'`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toHaveLength(3);
    expect(eventos[0]?.datos).toMatchObject({ calificacion: "pendiente_de_constatacion", estadoConstatado: "regular" });
  });

  it("REQ-BIE-007: la huella del acta no se repite entre reclamos: adjuntar la misma acta a otro reclamo da 409 sin subir nada ni guardar nada", async () => {
    const otro = await reclamoNuevo(USUARIOS.concesionario);
    const antes = subidas.length;
    const repetida = await adjuntar(
      USUARIOS.colega,
      otro,
      pedidoDeConstatacion({ archivo: comoPdf("Acta de constatación del reclamo del concesionario") }),
    );
    expect(repetida.statusCode, repetida.body).toBe(409);
    expect(subidas).toHaveLength(antes);
    expect(await filas("bienes.constataciones_de_reclamo")).toBe(3);
    expect((await leer(otro)).constatacion).toBeNull();
  });

  it("REQ-BIE-007: confirmar la constatación de un reclamo de otra empresa da 404 y `cnrt` da 403; quien cargó el acta no la confirma (403) y el reclamo sigue pendiente", async () => {
    const id = porRol.get("concesionario") as string;
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.operador, USUARIOS.contratista]) {
      expect((await confirmar(usuario, id)).statusCode, usuario.id).toBe(404);
    }
    expect((await confirmar(USUARIOS.cnrt, id)).statusCode).toBe(403);
    const propia = await confirmar(USUARIOS.concesionario, id);
    expect(propia.statusCode, propia.body).toBe(403);
    expect(propia.json()).toMatchObject({ codigo: "separacion-de-funciones" });
    expect(await leer(id)).toMatchObject({
      constatacion: { confirmacion: null },
      evaluacion: { calificacion: "pendiente_de_constatacion", noSancionable: false },
    });
    expect(await filas("bienes.confirmaciones_de_constatacion")).toBe(0);
    // Sin acta no hay nada que confirmar.
    const sinActa = await reclamoNuevo(USUARIOS.concesionario);
    const nada = await confirmar(USUARIOS.colega, sinActa);
    expect(nada.statusCode, nada.body).toBe(422);
    expect(nada.json()).toMatchObject({ codigo: "constatacion-sin-acta" });
  });

  it("REQ-BIE-007: con el acta adjunta y la confirmación de otra persona, el reclamo de cada rol queda no sancionable con la cita del 9.6.7 y guarda quién confirmó y cuándo", async () => {
    entorno.reloj.avanzar(60 * 60 * 1000); // 17:00 UTC
    for (const [rol, usuario] of ROLES_DEL_CONCESIONARIO) {
      const id = porRol.get(rol) as string;
      const otro = usuario === USUARIOS.concesionario ? USUARIOS.colega : USUARIOS.concesionario;
      const respuesta = await confirmar(otro, id);
      expect(respuesta.statusCode, respuesta.body).toBe(201);
      const reclamo = respuesta.json();
      expect(reclamo, rol).toMatchObject({
        constatacion: {
          cargadaPor: `usuario:${usuario.id}`,
          confirmacion: { confirmadaPor: `usuario:${otro.id}`, confirmadaEn: "2027-03-12T17:00:00.000Z" },
        },
        evaluacion: {
          calificacion: "no_sancionable",
          noSancionable: true,
          cita: expect.stringContaining("Contrato 9.6.7"),
          constatacion: { apoyo: "acta_confirmada", huellaDelActa: reclamo.constatacion.archivo.huella },
        },
      });
      expect(reclamo.evaluacion.detalle).toContain(
        `acta de constatación adjunta (huella ${reclamo.constatacion.archivo.huella})`,
      );
      expect(await leer(id)).toEqual(reclamo);
      const { rows } = await sql<{ accion: string }>`
        select accion from auditoria.registro where recurso = ${`bienes.reclamo/${id}`} order by secuencia`.execute(
        entorno.dbAdmin,
      );
      expect(rows.map((r) => r.accion)).toEqual(["crear", "adjuntar-constatacion", "confirmar-constatacion"]);
    }
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.constatacion-del-reclamo-confirmada'`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toHaveLength(3);
    expect(eventos[0]?.datos).toMatchObject({ calificacion: "no_sancionable" });
  });

  it("REQ-BIE-007: el acta de constatación no se edita ni se borra: un reclamo sin acta la recibe una sola vez, y un segundo intento, cambiarla o borrarla da 422 `reclamo-inmutable`", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario, { estadoConstatado: null });
    const primera = await adjuntar(USUARIOS.concesionario, id);
    expect(primera.statusCode, primera.body).toBe(201);
    const antes = subidas.length;
    const segunda = await adjuntar(USUARIOS.colega, id, pedidoDeConstatacion({ estadoConstatado: "bueno" }));
    expect(segunda.statusCode, segunda.body).toBe(422);
    expect(segunda.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    for (const metodo of ["PATCH", "DELETE"] as const) {
      const respuesta = await pedir(
        USUARIOS.concesionario,
        metodo,
        `${RECLAMOS}/${id}/constatacion`,
        metodo === "PATCH" ? { estadoConstatado: "bueno" } : undefined,
      );
      expect(respuesta.statusCode, `${metodo} ${respuesta.body}`).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    }
    // Con el acta, el reclamo tampoco cambia de bien: la constatación es de ese bien.
    const mover = await pedir(USUARIOS.concesionario, "PATCH", `${RECLAMOS}/${id}`, { version: 1, bienId: galpon });
    expect(mover.statusCode, mover.body).toBe(422);
    expect(mover.json()).toMatchObject({ codigo: "reclamo-inmutable", errores: [{ campo: "bienId" }] });
    // Confirmada una vez, no se confirma otra.
    expect((await confirmar(USUARIOS.colega, id)).statusCode).toBe(201);
    const otraVez = await confirmar(USUARIOS.subcontratistaC3, id);
    expect(otraVez.statusCode, otraVez.body).toBe(422);
    expect(otraVez.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    expect(subidas).toHaveLength(antes);
    expect(await leer(id)).toMatchObject({
      bienId: estacion,
      constatacion: { estadoConstatado: "regular", confirmacion: { confirmadaPor: "usuario:u-colega" } },
    });
  });

  it("REQ-BIE-007: registrar la comunicación de la huella de un reclamo de otra empresa da 404 sin subir nada, `cnrt` da 403, un archivo que no es PDF da 415 y uno que supera el tope da 413; sin acta, 422", async () => {
    const id = porRol.get("concesionario") as string;
    const antes = subidas.length;
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.operador, USUARIOS.contratista]) {
      expect((await comunicar(usuario, id)).statusCode, usuario.id).toBe(404);
    }
    expect((await comunicar(USUARIOS.cnrt, id)).statusCode).toBe(403);
    const png = {
      tipo: "image/png",
      contenido: base64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])),
    };
    const noPdf = await comunicar(USUARIOS.concesionario, id, pedidoDeComunicacion({ constanciaDeEnvio: png }));
    expect(noPdf.statusCode, noPdf.body).toBe(415);
    const grande = await comunicar(
      USUARIOS.concesionario,
      id,
      pedidoDeComunicacion({ constanciaDeEnvio: comoPdf("y".repeat(TOPE)) }),
    );
    expect(grande.statusCode, grande.body).toBe(413);
    const incompleta = await comunicar(USUARIOS.concesionario, id, { medio: "whatsapp", destinatarios: [] });
    expect(incompleta.statusCode).toBe(422);
    expect(campos(incompleta)).toEqual(["medio", "destinatarios", "fechaDeEnvio", "constanciaDeEnvio/contenido"]);
    const sinActa = await reclamoNuevo(USUARIOS.concesionario);
    const sinActaRespuesta = await comunicar(USUARIOS.concesionario, sinActa);
    expect(sinActaRespuesta.statusCode, sinActaRespuesta.body).toBe(422);
    expect(sinActaRespuesta.json()).toMatchObject({ codigo: "constatacion-sin-acta" });
    expect(subidas).toHaveLength(antes);
    expect(await filas("bienes.comunicaciones_de_constatacion")).toBe(0);
  });

  it("REQ-BIE-007: la comunicación fehaciente de la huella del acta queda con su constancia de envío en el almacén y encadenada en la auditoría", async () => {
    const id = porRol.get("concesionario") as string;
    const respuesta = await comunicar(USUARIOS.concesionario, id);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const comunicacion = respuesta.json();
    const reclamo = await leer(id);
    expect(comunicacion).toMatchObject({
      medio: "nota_con_cargo",
      destinatarios: ["cnrt"],
      fechaDeEnvio: "2027-03-12",
      huellaDelActa: reclamo.constatacion.archivo.huella,
      registradaPor: "usuario:u-concesionario",
    });
    expect(reclamo.constatacion.comunicaciones).toEqual([comunicacion]);
    const guardada = await pdfGuardado(entorno.dbAdmin, comunicacion.id);
    expect(comunicacion.constanciaDeEnvio).toEqual({ huella: guardada.huella, tamano: guardada.tamano });
    const leido = await almacenReal().leer({ clave: guardada.clave, version: guardada.version });
    expect(leido.huella).toBe(comunicacion.constanciaDeEnvio.huella);
    const { rows } = await sql<{ secuencia: string; huella: string; despues: Record<string, unknown> }>`
      select secuencia, huella, despues from auditoria.registro
       where recurso = ${`bienes.reclamo/${id}`} and accion = 'comunicar-huella-de-la-constatacion'`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([
      {
        secuencia: String(comunicacion.registro.secuencia),
        huella: comunicacion.registro.huella,
        despues: expect.objectContaining({
          huellaDelActa: reclamo.constatacion.archivo.huella,
          constanciaDeEnvio: guardada,
        }),
      },
    ]);
    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.huella-de-la-constatacion-comunicada'`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toEqual([{ datos: expect.objectContaining({ comunicacionId: comunicacion.id, reclamoId: id }) }]);
  });

  it("REQ-BIE-007: la verificación lee el PDF del almacén y compara el acta, la confirmación y la comunicación con los registros encadenados, y dice qué comprobó sin afirmar quién constató", async () => {
    const id = porRol.get("concesionario") as string;
    const verificar = async () => {
      const respuesta = await pedir(USUARIOS.cnrt, "POST", `${RECLAMOS}/${id}/verificacion`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      return respuesta.json();
    };
    const verificacion = await verificar();
    expect(verificacion).toMatchObject({
      reclamoId: id,
      integro: true,
      quienConstato: expect.stringContaining("lo verifica una persona mirando el PDF"),
    });
    expect(
      verificacion.comprobaciones.map((c: { comprobado: string; contra: string; coincide: boolean }) => [
        c.comprobado,
        c.contra,
        c.coincide,
      ]),
    ).toEqual([
      ["acta-de-constatacion", "almacen", true],
      ["acta-de-constatacion", "registro-de-la-constatacion", true],
      ["confirmacion", "registro-de-la-confirmacion", true],
      ["constancia-de-envio", "almacen", true],
      ["constancia-de-envio", "registro-de-la-comunicacion", true],
    ]);
    // Reescribir el estado constatado de la fila saltando los triggers no coincide con lo encadenado.
    await saltandoTriggers(
      "update bienes.constataciones_de_reclamo set estado_constatado = 'bueno' where reclamo_id = $1",
      [id],
    );
    const tapada = await verificar();
    expect(tapada.integro).toBe(false);
    expect(tapada.comprobaciones).toContainEqual(
      expect.objectContaining({
        contra: "registro-de-la-constatacion",
        coincide: false,
        detalle: expect.stringContaining("estadoConstatado"),
      }),
    );
    // Un reclamo sin acta no tiene nada que comprobar: lo dice.
    const sinActa = await reclamoNuevo(USUARIOS.concesionario);
    const vacia = await pedir(USUARIOS.cnrt, "POST", `${RECLAMOS}/${sinActa}/verificacion`);
    expect(vacia.statusCode, vacia.body).toBe(200);
    expect(vacia.json()).toMatchObject({ integro: false, comprobaciones: [] });
    // Fuera del alcance, 404.
    expect((await pedir(USUARIOS.otraEmpresa, "POST", `${RECLAMOS}/${id}/verificacion`)).statusCode).toBe(404);
  });

  it("REQ-BIE-007: la respuesta de la verificación no nombra la clave ni la versión de los PDF, sanos o alterados: quedan en la auditoría (T1-356)", async () => {
    const id = porRol.get("concesionario") as string;
    const { constatacion } = await leer(id);
    const pdfs = [
      await pdfGuardado(entorno.dbAdmin, constatacion.id),
      await pdfGuardado(entorno.dbAdmin, constatacion.comunicaciones[0].id),
    ] as const;
    const verificar = async () => {
      const respuesta = await pedir(USUARIOS.cnrt, "POST", `${RECLAMOS}/${id}/verificacion`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      for (const { clave, version } of pdfs) {
        expect(respuesta.body).not.toContain(clave);
        expect(respuesta.body).not.toContain(version);
      }
      const { rows } = await sql<{ archivos: unknown[] }>`
        select despues -> 'archivos' as archivos from auditoria.registro
         where accion = 'verificar-constatacion' and recurso = ${`bienes.reclamo/${id}`}
         order by secuencia desc limit 1`.execute(entorno.dbAdmin);
      const delAlmacen = respuesta.json().comprobaciones.filter((c: { contra: string }) => c.contra === "almacen");
      return { delAlmacen, archivos: rows[0]?.archivos };
    };
    const auditado = (problemaDelActa: string | null, clave = pdfs[0].clave) => [
      {
        comprobado: "acta-de-constatacion",
        documentoId: constatacion.id,
        clave,
        version: pdfs[0].version,
        problema: problemaDelActa,
      },
      {
        comprobado: "constancia-de-envio",
        documentoId: constatacion.comunicaciones[0].id,
        clave: pdfs[1].clave,
        version: pdfs[1].version,
        problema: null,
      },
    ];
    const sana = await verificar();
    expect(sana.delAlmacen.map((c: { coincide: boolean }) => c.coincide)).toEqual([true, true]);
    expect(sana.archivos).toEqual(auditado(null));

    const deOtroAlmacen = "exportaciones/bienes/acta.pdf";
    const conLaClave = (clave: string) =>
      saltandoTriggers("update bienes.constataciones_de_reclamo set archivo_clave = $1 where reclamo_id = $2", [
        clave,
        id,
      ]);
    await conLaClave(deOtroAlmacen);
    try {
      const { delAlmacen, archivos } = await verificar();
      const problema = "la clave que guarda la fila es de otro almacén";
      expect(delAlmacen[0]).toMatchObject({
        coincide: false,
        detalle: `Acta de constatación ${constatacion.id}: ${problema}`,
      });
      expect(JSON.stringify(delAlmacen)).not.toContain(deOtroAlmacen);
      expect(archivos).toEqual(auditado(problema, deOtroAlmacen));
    } finally {
      await conLaClave(pdfs[0].clave);
    }
  });

  it("REQ-BIE-007: un acta adjuntada por el concesionario y confirmada por un colega no borra el deterioro declarado en el alta: califica el peor de los dos estados", async () => {
    // El bien estaba «regular» en el inventario inicial; el alta del reclamo declaró «malo» y el acta dice «regular».
    const id = await reclamoNuevo(USUARIOS.concesionario, { estadoConstatado: "malo" });
    expect(await leer(id)).toMatchObject({
      evaluacion: { calificacion: "deterioro_respecto_del_inicio", noSancionable: false },
    });
    const adjunta = await adjuntar(USUARIOS.concesionario, id, pedidoDeConstatacion({ estadoConstatado: "regular" }));
    expect(adjunta.statusCode, adjunta.body).toBe(201);
    const confirmada = await confirmar(USUARIOS.colega, id);
    expect(confirmada.statusCode, confirmada.body).toBe(201);
    const reclamo = confirmada.json();
    expect(reclamo).toMatchObject({
      estadoConstatado: "malo",
      constatacion: { estadoConstatado: "regular", confirmacion: { confirmadaPor: `usuario:${USUARIOS.colega.id}` } },
      evaluacion: {
        calificacion: "deterioro_respecto_del_inicio",
        noSancionable: false,
        constatacion: { apoyo: "acta_confirmada" },
      },
    });
    expect(reclamo.evaluacion.detalle).toContain("declarado en el alta del reclamo: malo");
    expect(await leer(id)).toEqual(reclamo);
  });

  it("REQ-BIE-007: la huella del acta es única por empresa: la misma acta en un reclamo de otra empresa se acepta, y en otro reclamo de la misma empresa da el 409 de siempre", async () => {
    const mismoPdf = () => comoPdf("Acta de constatación compartida entre empresas");
    const nuestro = await reclamoNuevo(USUARIOS.concesionario);
    const primera = await adjuntar(USUARIOS.concesionario, nuestro, pedidoDeConstatacion({ archivo: mismoPdf() }));
    expect(primera.statusCode, primera.body).toBe(201);
    const huella = primera.json().constatacion.archivo.huella;

    const propio = await crear(
      "/bienes/inventario",
      {
        clase: "incorporado",
        linea: "belgrano",
        tipo: "instalacion",
        descripcion: "Garita propia",
        ramal: "c3",
        km: 21,
        estado: "regular",
      },
      USUARIOS.otraEmpresa,
    );
    const deLaOtra = (
      await crear(
        RECLAMOS,
        {
          bienId: propio.id,
          fecha: "2027-03-12",
          referencia: "Nota CNRT GI 13/2027",
          descripcion: "Garita sin puerta",
        },
        USUARIOS.otraEmpresa,
      )
    ).id as string;
    const enLaOtra = await adjuntar(USUARIOS.otraEmpresa, deLaOtra, pedidoDeConstatacion({ archivo: mismoPdf() }));
    expect(enLaOtra.statusCode, enLaOtra.body).toBe(201);
    expect(enLaOtra.json().constatacion.archivo.huella).toBe(huella);

    const otroNuestro = await reclamoNuevo(USUARIOS.concesionario);
    const antes = subidas.length;
    const repetida = await adjuntar(USUARIOS.colega, otroNuestro, pedidoDeConstatacion({ archivo: mismoPdf() }));
    expect(repetida.statusCode, repetida.body).toBe(409);
    expect(subidas).toHaveLength(antes);
    expect((await leer(otroNuestro)).constatacion).toBeNull();
  });
  /** Los registros de la auditoría que nombran la clave en el almacén: ninguna subida queda sin rastro (T1-252). */
  const registrosQueNombran = async (clave: string) => {
    const { rows } = await sql<{ accion: string; despues: Record<string, unknown> }>`
      select accion, despues from auditoria.registro where despues::text like ${`%${clave}%`}
       order by secuencia`.execute(entorno.dbAdmin);
    return rows;
  };

  /** Cuántas sesiones de esta base (propia del archivo) esperan un candado en una consulta que nombra `consulta`. */
  async function esperandoCandado(consulta: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock' and query ilike ${`%${consulta}%`}`.execute(
      entorno.dbAdmin,
    );
    return rows[0]?.n ?? 0;
  }

  /** Mira la base hasta que `condicion` se cumple. El tope no sincroniza nada: solo hace fallar el test si no llega. */
  async function hastaQue(que: string, condicion: () => Promise<boolean>, topeMs = 20_000): Promise<void> {
    const desde = Date.now();
    while (!(await condicion())) {
      // Una vuelta del bucle de eventos (sin plazo), para que los pedidos avancen aunque la condición no toque la base.
      await new Promise((listo) => setImmediate(listo));
      if (Date.now() - desde > topeMs) throw new Error(`No pasó en ${topeMs} ms: ${que}`);
    }
  }

  /**
   * Barrera de los tests de concurrencia (T1-363): `primero` corre con el almacén reteniendo su subida; con la subida
   * retenida (y sus candados tomados) corre `segundo`, si viene, y la subida se suelta recién cuando, desde otra
   * conexión, se ve que el otro pedido espera un candado en una consulta que nombra `espera`. Con plazos holgados,
   * para que ninguno venza mientras tanto.
   */
  async function conLaSubidaRetenida<R, S>(
    espera: string,
    primero: () => Promise<R>,
    segundo: () => Promise<S>,
  ): Promise<[R, S]> {
    const { promesa: soltada, cumplir: soltar } = promesaAbierta();
    let subiendo = false;
    retencion = {
      llego: () => {
        subiendo = true;
      },
      soltada,
    };
    entorno.dependencias.plazosDeLasCargas = { subidaMs: 50_000, esperaDelCandadoMs: 50_000 };
    let enCurso: Promise<[R, S]> | undefined;
    try {
      const uno = primero();
      uno.catch(() => {});
      await hastaQue("la primera subida llega al almacén", async () => subiendo);
      const otro = segundo();
      enCurso = Promise.all([uno, otro]);
      enCurso.catch(() => {});
      await hastaQue(
        `el segundo pedido espera un candado (${espera})`,
        async () => (await esperandoCandado(espera)) > 0,
      );
      soltar();
      return await enCurso;
    } finally {
      soltar();
      await enCurso?.catch(() => {});
      retencion = undefined;
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
  }

  it("REQ-BIE-007: dos pedidos en paralelo adjuntan un acta al mismo reclamo: uno la guarda, el otro recibe el 422 `reclamo-inmutable` de siempre y el almacén recibe un solo PDF", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    const antes = subidas.length;
    const respuestas = await conLaSubidaRetenida(
      "reclamos_de_la_ac",
      () => adjuntar(USUARIOS.concesionario, id),
      () => adjuntar(USUARIOS.colega, id, pedidoDeConstatacion({ estadoConstatado: "bueno" })),
    );
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados, respuestas.map((r) => r.body).join("\n")).toEqual([201, 422]);
    const rechazada = respuestas.find((r) => r.statusCode === 422);
    expect(rechazada?.json()).toMatchObject({ codigo: "reclamo-inmutable" });
    expect(subidas.slice(antes)).toHaveLength(1);
    const reclamo = await leer(id);
    expect((await pdfGuardado(entorno.dbAdmin, reclamo.constatacion.id)).clave).toBe(subidas[antes]);
  });

  it("REQ-BIE-007: dos pedidos en paralelo adjuntan la misma acta a dos reclamos de la misma empresa: uno la guarda, el otro da 409, el almacén recibe un solo PDF y ninguna subida queda sin auditar", async () => {
    const uno = await reclamoNuevo(USUARIOS.concesionario);
    const otro = await reclamoNuevo(USUARIOS.concesionario);
    const misma = () => pedidoDeConstatacion({ archivo: comoPdf("Acta de constatación disputada entre dos reclamos") });
    const antes = subidas.length;
    const respuestas = await conLaSubidaRetenida(
      "pg_advisory_xact_lock",
      () => adjuntar(USUARIOS.concesionario, uno, misma()),
      () => adjuntar(USUARIOS.colega, otro, misma()),
    );
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados, respuestas.map((r) => r.body).join("\n")).toEqual([201, 409]);
    const nuevas = subidas.slice(antes);
    expect(nuevas).toHaveLength(1);
    const conActa = [(await leer(uno)).constatacion, (await leer(otro)).constatacion].filter((c) => c !== null);
    expect(conActa).toHaveLength(1);
    for (const clave of nuevas) {
      expect(
        (await registrosQueNombran(clave)).map((r) => r.accion),
        clave,
      ).toEqual(["adjuntar-constatacion"]);
    }
  });

  it("REQ-BIE-007: si el pedido falla después de subir el acta, el PDF queda en COMPLIANCE y el intento rechazado se audita con su clave, versión, huella y el código del error, sin guardar el acta", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    const texto = "Acta de constatación que el almacén devuelve con otra huella";
    const antes = subidas.length;
    const filasAntes = await filas("bienes.constataciones_de_reclamo");
    doble.otraHuella = true;
    let respuesta: Awaited<ReturnType<typeof adjuntar>>;
    try {
      respuesta = await adjuntar(USUARIOS.concesionario, id, pedidoDeConstatacion({ archivo: comoPdf(texto) }));
    } finally {
      doble.otraHuella = false;
    }
    expect(respuesta.statusCode, respuesta.body).toBe(502);
    expect(respuesta.json()).toMatchObject({ codigo: "huella-del-almacen-no-coincide" });
    const [clave] = subidas.slice(antes);
    expect(subidas.slice(antes)).toHaveLength(1);
    expect(await filas("bienes.constataciones_de_reclamo")).toBe(filasAntes);
    expect((await leer(id)).constatacion).toBeNull();
    const registros = await registrosQueNombran(clave as string);
    expect(registros).toEqual([
      {
        accion: "rechazar-constatacion-del-reclamo",
        despues: expect.objectContaining({
          reclamoId: id,
          archivos: [
            {
              clave,
              version: expect.any(String),
              // La que devolvió el almacén (la del objeto en COMPLIANCE) y, aparte, la de lo que se mandó (T1-363).
              huella: "0".repeat(64),
              huellaEnviada: createHash("sha256").update(pdf(texto)).digest("hex"),
              tamano: pdf(texto).length,
            },
          ],
          error: { codigo: "huella-del-almacen-no-coincide", estado: 502 },
        }),
      },
    ]);
    // El PDF sigue en el almacén: lo que entra en COMPLIANCE no se borra.
    const [{ version }] = (registros[0] as unknown as { despues: { archivos: [{ version: string }] } }).despues
      .archivos;
    const leido = await almacenReal().leer({ clave: clave as string, version });
    expect(leido.contenido.length).toBeGreaterThan(0);
    // Un reintento sin la falla del almacén adjunta el acta.
    expect((await adjuntar(USUARIOS.concesionario, id)).statusCode).toBe(201);
  });

  it("REQ-BIE-007: si registrar la comunicación de la huella falla después de subir la constancia de envío, el intento rechazado se audita con lo subido y no se guarda la comunicación", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    expect((await adjuntar(USUARIOS.concesionario, id)).statusCode).toBe(201);
    const antes = subidas.length;
    const filasAntes = await filas("bienes.comunicaciones_de_constatacion");
    doble.otraHuella = true;
    let respuesta: Awaited<ReturnType<typeof comunicar>>;
    try {
      respuesta = await comunicar(USUARIOS.concesionario, id);
    } finally {
      doble.otraHuella = false;
    }
    expect(respuesta.statusCode, respuesta.body).toBe(502);
    const nuevas = subidas.slice(antes);
    expect(nuevas).toHaveLength(1);
    expect(await filas("bienes.comunicaciones_de_constatacion")).toBe(filasAntes);
    expect(await registrosQueNombran(nuevas[0] as string)).toEqual([
      {
        accion: "rechazar-comunicacion-de-la-constatacion",
        despues: expect.objectContaining({
          reclamoId: id,
          archivos: [expect.objectContaining({ clave: nuevas[0] })],
          error: { codigo: "huella-del-almacen-no-coincide", estado: 502 },
        }),
      },
    ]);
  });

  it("REQ-BIE-007: si el almacén guarda el acta pero su respuesta se pierde, el 502 no afirma que no se guardó nada y el intento se audita con la clave y la huella como subida sin confirmar", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    const texto = "Acta de constatación cuya respuesta del almacén se pierde";
    const antes = subidas.length;
    doble.perderRespuesta = true;
    let respuesta: Awaited<ReturnType<typeof adjuntar>>;
    try {
      respuesta = await adjuntar(USUARIOS.concesionario, id, pedidoDeConstatacion({ archivo: comoPdf(texto) }));
    } finally {
      doble.perderRespuesta = false;
    }
    expect(respuesta.statusCode, respuesta.body).toBe(502);
    expect(respuesta.json()).toMatchObject({ codigo: "archivo-no-subido" });
    expect(respuesta.json().detail).not.toMatch(/no se registró nada/i);
    const nuevas = subidas.slice(antes);
    expect(nuevas).toHaveLength(1);
    const clave = nuevas[0] as string;
    expect((await leer(id)).constatacion).toBeNull();
    expect(await registrosQueNombran(clave)).toEqual([
      {
        accion: "rechazar-constatacion-del-reclamo",
        despues: expect.objectContaining({
          reclamoId: id,
          archivos: [
            {
              clave,
              version: null,
              huella: createHash("sha256").update(pdf(texto)).digest("hex"),
              tamano: pdf(texto).length,
              sinConfirmar: true,
            },
          ],
          error: { codigo: "archivo-no-subido", estado: 502 },
        }),
      },
    ]);
  });

  it("REQ-BIE-007: si el almacén no responde a tiempo, el pedido deja de esperar con 504 y suelta el reclamo, y el intento se audita como subida sin confirmar", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    const antes = subidas.length;
    entorno.dependencias.plazosDeLasCargas = { subidaMs: 200 };
    doble.demoraMs = 3000;
    let respuesta: Awaited<ReturnType<typeof adjuntar>>;
    const inicio = Date.now();
    try {
      respuesta = await adjuntar(USUARIOS.concesionario, id);
    } finally {
      doble.demoraMs = 0;
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
    expect(respuesta.statusCode, respuesta.body).toBe(504);
    expect(respuesta.json()).toMatchObject({ codigo: "subida-sin-respuesta" });
    expect(Date.now() - inicio).toBeLessThan(2500);
    const clave = subidas[antes] as string;
    expect(await registrosQueNombran(clave)).toEqual([
      {
        accion: "rechazar-constatacion-del-reclamo",
        despues: expect.objectContaining({
          reclamoId: id,
          archivos: [expect.objectContaining({ clave, version: null, sinConfirmar: true })],
          error: { codigo: "subida-sin-respuesta", estado: 504 },
        }),
      },
    ]);
    // El reclamo quedó libre: otro pedido adjunta su acta sin esperar a la subida abandonada.
    expect((await adjuntar(USUARIOS.concesionario, id)).statusCode).toBe(201);
  });

  it("REQ-BIE-007: un pedido que espera la fila del reclamo más que el tope responde 409 `reclamo-ocupado` sin subir nada, en vez de retener su conexión hasta que termine la otra subida", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario);
    const antes = subidas.length;
    entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 300 };
    let resultado: Awaited<ReturnType<typeof adjuntar>> | "sigue esperando";
    try {
      // Otra transacción retiene la fila del reclamo, como la de un pedido que está subiendo su PDF.
      resultado = await entorno.dbAdmin.transaction().execute(async (trx) => {
        await sql`select id from bienes.reclamos_de_la_ac where id = ${id} for update`.execute(trx);
        return Promise.race([
          adjuntar(USUARIOS.concesionario, id),
          new Promise<"sigue esperando">((listo) => setTimeout(() => listo("sigue esperando"), 3000)),
        ]);
      });
    } finally {
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
    expect(resultado).not.toBe("sigue esperando");
    const respuesta = resultado as Awaited<ReturnType<typeof adjuntar>>;
    expect(respuesta.statusCode, respuesta.body).toBe(409);
    expect(respuesta.json()).toMatchObject({ codigo: "reclamo-ocupado" });
    expect(subidas).toHaveLength(antes);
    expect((await leer(id)).constatacion).toBeNull();
  });

  it("REQ-BIE-007: editar el bien de un reclamo mientras otro pedido le adjunta el acta da 422 `reclamo-inmutable`: la edición espera la fila y ve el acta ya adjunta", async () => {
    const id = await reclamoNuevo(USUARIOS.concesionario, { estadoConstatado: null });
    // La edición llega cuando el acta ya tomó la fila y está subiendo su PDF.
    const [adjunta, mover] = await conLaSubidaRetenida(
      "reclamos_de_la_ac",
      () => adjuntar(USUARIOS.concesionario, id),
      () => pedir(USUARIOS.colega, "PATCH", `${RECLAMOS}/${id}`, { version: 1, bienId: galpon }),
    );
    expect(adjunta?.statusCode, adjunta?.body).toBe(201);
    expect(mover?.statusCode, mover?.body).toBe(422);
    expect(mover?.json()).toMatchObject({ codigo: "reclamo-inmutable", errores: [{ campo: "bienId" }] });
    expect(await leer(id)).toMatchObject({ bienId: estacion, constatacion: { estadoConstatado: "regular" } });
  });

  describe("la cabeza de la auditoría tomada y la respuesta del COMMIT perdida (T1-363)", () => {
    type Respuesta = Awaited<ReturnType<typeof pedir>>;
    type Pedido = {
      nombre: string;
      rechazo: string;
      registro: string;
      preparar: () => Promise<string>;
      pedir: (id: string) => Promise<Respuesta>;
      guardado: (id: string) => Promise<{ id: string } | null>;
    };

    const PEDIDOS: Pedido[] = [
      {
        nombre: "el acta",
        rechazo: "rechazar-constatacion-del-reclamo",
        registro: "adjuntar-constatacion",
        preparar: () => reclamoNuevo(USUARIOS.concesionario),
        pedir: (id) => adjuntar(USUARIOS.concesionario, id),
        guardado: async (id) => (await leer(id)).constatacion,
      },
      {
        nombre: "la comunicación",
        rechazo: "rechazar-comunicacion-de-la-constatacion",
        registro: "comunicar-huella-de-la-constatacion",
        preparar: async () => {
          const id = await reclamoNuevo(USUARIOS.concesionario);
          expect((await adjuntar(USUARIOS.concesionario, id)).statusCode).toBe(201);
          return id;
        },
        pedir: (id) => comunicar(USUARIOS.concesionario, id),
        guardado: async (id) => (await leer(id)).constatacion.comunicaciones[0] ?? null,
      },
    ];

    type Transaccion = <R>(trabajo: (trx: Trx) => Promise<R>) => Promise<R>;

    /** Corre `pedido` con las transacciones que abre la aplicación, en orden (0 es la que sube y guarda), por `doble`. */
    async function conTransacciones<R>(
      transaccion: (numero: number, real: Transaccion) => Transaccion,
      pedido: () => Promise<R>,
    ): Promise<R> {
      const db = entorno.dependencias.db;
      let numero = 0;
      entorno.dependencias.db = new Proxy(db, {
        get(raiz, propiedad) {
          if (propiedad === "transaction") {
            return () => ({ execute: transaccion(numero++, (trabajo) => raiz.transaction().execute(trabajo)) });
          }
          const valor = Reflect.get(raiz, propiedad, raiz);
          return typeof valor === "function" ? valor.bind(raiz) : valor;
        },
      });
      try {
        return await pedido();
      } finally {
        entorno.dependencias.db = db;
      }
    }

    const conexionPerdida = () => new Error("Connection terminated unexpectedly");

    /** La transacción se confirma y la respuesta del `COMMIT` no llega. */
    const confirmarYPerder =
      (real: Transaccion): Transaccion =>
      async (trabajo) => {
        await real(trabajo);
        throw conexionPerdida();
      };

    it.each(PEDIDOS)(
      "REQ-BIE-007: con la cabeza de la auditoría tomada más que el tope, $nombre responde 503 `auditoria-ocupada` con Retry-After y no `reclamo-ocupado`, y lo subido queda auditado como intento cuando la cabeza se suelta",
      async ({ rechazo, preparar, pedir: hacer, guardado }) => {
        const id = await preparar();
        const antes = subidas.length;
        entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 1_500 };
        let enCurso: Promise<Respuesta> | undefined;
        try {
          await entorno.dbAdmin.transaction().execute(async (trx) => {
            await sql`select secuencia from auditoria.tomar_cabeza()`.execute(trx);
            enCurso = hacer(id);
            enCurso.catch(() => {});
            await hastaQue("el pedido espera la cabeza", async () => (await esperandoCandado("tomar_cabeza")) > 0);
            // Con la espera vencida, la transacción del pedido se revirtió y soltó la fila; recién ahí se suelta la cabeza.
            await hastaQue("el pedido suelta la fila del reclamo", async () => {
              const { rows } = await sql`
                select id from bienes.reclamos_de_la_ac where id = ${id} for update skip locked`.execute(
                entorno.dbAdmin,
              );
              return rows.length > 0;
            });
          });
          const respuesta = (await enCurso) as Respuesta;
          expect(respuesta.statusCode, respuesta.body).toBe(503);
          expect(respuesta.json()).toMatchObject({ codigo: "auditoria-ocupada" });
          expect(respuesta.headers["retry-after"]).toBe("2");
        } finally {
          entorno.dependencias.plazosDeLasCargas = undefined;
          await enCurso?.catch(() => {});
        }
        expect(subidas.slice(antes)).toHaveLength(1);
        expect(await guardado(id)).toBeNull();
        const clave = subidas[antes] as string;
        expect(await registrosQueNombran(clave)).toEqual([
          {
            accion: rechazo,
            despues: expect.objectContaining({
              reclamoId: id,
              archivos: [expect.objectContaining({ clave, version: expect.any(String) })],
              error: { codigo: "auditoria-ocupada", estado: 503 },
            }),
          },
        ]);
        // Con la cabeza libre, el reintento guarda.
        expect((await hacer(id)).statusCode).toBe(201);
      },
    );

    it.each(PEDIDOS)(
      "REQ-BIE-007: si $nombre se confirma y la respuesta del COMMIT se pierde, el pedido devuelve lo guardado y no queda un intento rechazado",
      async ({ registro, preparar, pedir: hacer, guardado }) => {
        const id = await preparar();
        const antes = subidas.length;
        const respuesta = await conTransacciones(
          (numero, real) => (numero === 0 ? confirmarYPerder(real) : real),
          () => hacer(id),
        );
        expect(respuesta.statusCode, respuesta.body).toBe(201);
        const quedo = await guardado(id);
        expect(quedo).not.toBeNull();
        const cuerpo = respuesta.json();
        expect(cuerpo.constatacion ?? cuerpo).toEqual(quedo);
        const registros = await registrosQueNombran(subidas[antes] as string);
        expect(registros.map((r) => r.accion)).toEqual([registro]);
      },
    );

    it("REQ-BIE-007: si la conexión se corta con el COMMIT todavía en curso, la comprobación espera la fila del reclamo y ve el acta: no queda un intento rechazado", async () => {
      const id = await reclamoNuevo(USUARIOS.concesionario);
      const antes = subidas.length;
      const { promesa: confirmar, cumplir: dejarConfirmar } = promesaAbierta();
      let confirmada: Promise<unknown> | undefined;
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 50_000 };
      try {
        const respuesta = conTransacciones(
          (numero, real) =>
            numero > 0
              ? real
              : (trabajo) =>
                  new Promise((_, fallar) => {
                    confirmada = real(async (trx) => {
                      const resultado = await trabajo(trx);
                      // Quien pidió ya recibe el error, y la base todavía no terminó el COMMIT.
                      fallar(conexionPerdida());
                      await confirmar;
                      return resultado;
                    });
                    confirmada.catch(fallar);
                  }),
          () => adjuntar(USUARIOS.concesionario, id),
        );
        respuesta.catch(() => {});
        await hastaQue(
          "la comprobación espera la fila del reclamo",
          async () => (await esperandoCandado("reclamos_de_la_ac")) > 0,
        );
        dejarConfirmar();
        expect((await respuesta).statusCode, (await respuesta).body).toBe(201);
      } finally {
        dejarConfirmar();
        await confirmada?.catch(() => {});
        entorno.dependencias.plazosDeLasCargas = undefined;
      }
      expect((await leer(id)).constatacion).not.toBeNull();
      const registros = await registrosQueNombran(subidas[antes] as string);
      expect(registros.map((r) => r.accion)).toEqual(["adjuntar-constatacion"]);
    });

    it("REQ-BIE-007: con un fallo antes del COMMIT el acta no queda guardada y el intento se audita como rechazado, sin marca de resultado incierto", async () => {
      const id = await reclamoNuevo(USUARIOS.concesionario);
      const antes = subidas.length;
      const respuesta = await conTransacciones(
        (numero, real) =>
          numero > 0
            ? real
            : (trabajo) =>
                real(async (trx) => {
                  await trabajo(trx);
                  throw conexionPerdida();
                }),
        () => adjuntar(USUARIOS.concesionario, id),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(500);
      expect((await leer(id)).constatacion).toBeNull();
      const registros = await registrosQueNombran(subidas[antes] as string);
      expect(registros).toEqual([
        {
          accion: "rechazar-constatacion-del-reclamo",
          despues: expect.objectContaining({ reclamoId: id, error: { codigo: "error-interno", estado: 500 } }),
        },
      ]);
      expect(registros[0]?.despues).not.toHaveProperty("resultadoIncierto");
    });

    it("REQ-BIE-007: si la respuesta del COMMIT se pierde y la comprobación también falla, el intento se audita con `resultadoIncierto` y la respuesta es un 500 que no afirma que no se guardó", async () => {
      const id = await reclamoNuevo(USUARIOS.concesionario);
      const antes = subidas.length;
      const respuesta = await conTransacciones(
        (numero, real) => {
          if (numero === 0) return confirmarYPerder(real);
          if (numero === 1) return async () => Promise.reject(conexionPerdida());
          return real;
        },
        () => adjuntar(USUARIOS.concesionario, id),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(500);
      expect(respuesta.json()).toMatchObject({ codigo: "error-interno" });
      expect(respuesta.body).not.toMatch(/no se (guardó|registró)/i);
      expect((await leer(id)).constatacion).not.toBeNull();
      const registros = await registrosQueNombran(subidas[antes] as string);
      expect(registros.map((r) => r.accion)).toEqual(["adjuntar-constatacion", "rechazar-constatacion-del-reclamo"]);
      expect(registros[1]?.despues).toMatchObject({ resultadoIncierto: true });
    });

    it("REQ-BIE-007: el OpenAPI de las dos rutas que suben un PDF documenta el 503 `auditoria-ocupada` con Retry-After", () => {
      const documento = entorno.app.swagger() as unknown as {
        paths: Record<string, { post?: { responses: Record<string, { description: string }> } }>;
      };
      for (const ruta of ["constatacion", "constatacion/comunicaciones"]) {
        const descripcion = documento.paths[`${RECLAMOS}/{id}/${ruta}`]?.post?.responses["503"]?.description;
        expect(descripcion, ruta).toContain("auditoria-ocupada");
        expect(descripcion, ruta).toContain("Retry-After");
        expect(descripcion, ruta).toContain("almacen-no-configurado");
      }
    });
  });

  describe("la edición y la confirmación con la fila del reclamo tomada por otra transacción (T1-307)", () => {
    /**
     * Cuánto retiene la fila la transacción de los tests si el pedido nunca responde. No es un plazo que el pedido tenga
     * que cumplir: es el que pierde la carrera si el pedido se queda esperando la fila.
     */
    const RETENCION_MAXIMA_MS = 10_000;

    /** Cuántas sesiones esperan un candado que retiene la sesión `pid`. */
    async function esperandoA(pid: number): Promise<number> {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n
        from pg_stat_activity
        where ${pid} = any(pg_blocking_pids(pid))
          and wait_event_type = 'Lock'`.execute(entorno.dbAdmin);
      return rows[0]?.n ?? 0;
    }

    /** La barrera: consulta la base (sin temporizadores) hasta que alguna sesión espera un candado de `pid`. */
    async function esperarBloqueadoPor(pid: number, topeMs = 10_000) {
      const desde = Date.now();
      while ((await esperandoA(pid)) === 0) {
        if (Date.now() - desde > topeMs) {
          throw new Error(`Ningún pedido quedó esperando la fila del reclamo tomada por la sesión ${pid}`);
        }
      }
    }

    type Respuesta = Awaited<ReturnType<typeof pedir>>;

    /**
     * Otra transacción toma la fila del reclamo `FOR UPDATE` y la retiene hasta que `pedido` responde o, si nunca
     * responde, hasta `RETENCION_MAXIMA_MS`. Devuelve qué terminó primero (la carrera contra la transacción que retiene),
     * la respuesta y si alguna sesión llegó a esperar un candado de esa transacción mientras el pedido corría. Con
     * `mientras`, corre en la transacción que retiene apenas el pedido espera la fila (la barrera) y después la suelta.
     */
    async function conLaFilaTomada(
      id: string,
      pedido: () => Promise<Respuesta>,
      mientras?: (trx: Trx) => Promise<void>,
    ): Promise<{ primero: "respondio" | "solto"; respuesta: Respuesta; esperoAlguien: boolean }> {
      let soltar = () => {};
      const suelta = new Promise<void>((listo) => {
        soltar = listo;
      });
      let tomada = (_pid: number) => {};
      const fueTomada = new Promise<number>((listo) => {
        tomada = listo;
      });
      const retenedora = entorno.dbAdmin.transaction().execute(async (trx) => {
        await sql`select id from bienes.reclamos_de_la_ac where id = ${id} for update`.execute(trx);
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
        tomada(rows[0]?.pid as number);
        let plazo: ReturnType<typeof setTimeout> | undefined;
        const vencida = new Promise<void>((listo) => {
          plazo = setTimeout(listo, RETENCION_MAXIMA_MS);
        });
        if (mientras) {
          await esperarBloqueadoPor(rows[0]?.pid as number);
          await mientras(trx);
        } else {
          await Promise.race([suelta, vencida]);
        }
        clearTimeout(plazo);
        return "solto" as const;
      });
      const pid = await fueTomada;
      let respondio = false;
      let esperoAlguien = false;
      const enCurso = pedido().finally(() => {
        respondio = true;
      });
      const vigilancia = (async () => {
        while (!respondio) if ((await esperandoA(pid)) > 0) esperoAlguien = true;
      })();
      const primero = await Promise.race([enCurso.then(() => "respondio" as const), retenedora]);
      soltar();
      await retenedora;
      const respuesta = await enCurso;
      await vigilancia;
      return { primero, respuesta, esperoAlguien };
    }

    const conEspera = async <R>(esperaDelCandadoMs: number, trabajo: () => Promise<R>): Promise<R> => {
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs };
      try {
        return await trabajo();
      } finally {
        entorno.dependencias.plazosDeLasCargas = undefined;
      }
    };

    it("REQ-BIE-007: con la fila de un reclamo tomada, un `PATCH` de un usuario de otra empresa o fuera del alcance responde 404 sin esperar la fila, y uno sin permiso de escritura, 403 sin esperar (T1-307)", async () => {
      const id = await reclamoNuevo(USUARIOS.concesionario, { bienId: galpon, estadoConstatado: null });
      const cambio = { version: 1, descripcion: "Otra descripción" };
      // Con holgura: si el pedido esperara la fila, la espera no vence antes de que la transacción la suelte.
      await conEspera(30_000, async () => {
        for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.subcontratistaC3]) {
          const { primero, respuesta, esperoAlguien } = await conLaFilaTomada(id, () =>
            pedir(usuario, "PATCH", `${RECLAMOS}/${id}`, cambio),
          );
          expect(primero, usuario.id).toBe("respondio");
          expect(esperoAlguien, usuario.id).toBe(false);
          expect(respuesta.statusCode, respuesta.body).toBe(404);
        }
        for (const usuario of [USUARIOS.soloReservado, USUARIOS.cnrt]) {
          const { primero, respuesta, esperoAlguien } = await conLaFilaTomada(id, () =>
            pedir(usuario, "PATCH", `${RECLAMOS}/${id}`, cambio),
          );
          expect(primero, usuario.id).toBe("respondio");
          expect(esperoAlguien, usuario.id).toBe(false);
          expect(respuesta.statusCode, respuesta.body).toBe(403);
        }
        // El caso de uso mismo, sin la ruta: autoriza antes de tomar la fila.
        for (const [usuario, estado] of [
          [USUARIOS.soloReservado, 403],
          [USUARIOS.otraEmpresa, 404],
        ] as const) {
          let error: unknown;
          const { primero, esperoAlguien } = await conLaFilaTomada(id, async () => {
            error = await editarReclamo(entorno.dependencias, usuario, id, cambio).catch((e: unknown) => e);
            return { statusCode: estado } as Respuesta;
          });
          expect(primero, usuario.id).toBe("respondio");
          expect(esperoAlguien, usuario.id).toBe(false);
          expect(error, usuario.id).toMatchObject({ estado });
        }
      });
      expect(await leer(id)).toMatchObject({ version: 1, descripcion: "Durmientes en mal estado en el andén" });
    });

    it("REQ-BIE-007: si el reclamo pasa a un ramal sin permiso mientras el `PATCH` espera la fila, la edición vuelve a autorizar con la fila tomada y responde 404 sin cambiar el reclamo (T1-307)", async () => {
      const id = await reclamoNuevo(USUARIOS.subcontratistaC3, { estadoConstatado: null });
      const { respuesta } = await conEspera(30_000, () =>
        conLaFilaTomada(
          id,
          () => pedir(USUARIOS.subcontratistaC3, "PATCH", `${RECLAMOS}/${id}`, { version: 1, descripcion: "Otra" }),
          // Con el pedido esperando la fila (ya autorizado sin candado), el reclamo pasa al ramal C-14, fuera del alcance
          // del subcontratista del C-3; la versión no cambia, así que solo la segunda autorización lo frena.
          async (trx) => {
            await sql`update bienes.reclamos_de_la_ac set bien_id = ${galpon}, ramal = 'c14' where id = ${id}`.execute(
              trx,
            );
          },
        ),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(404);
      expect(await leer(id)).toMatchObject({
        version: 1,
        ramal: "c14",
        descripcion: "Durmientes en mal estado en el andén",
      });
    });

    it("REQ-BIE-007: con la fila del reclamo tomada más que el tope, un `PATCH` y una confirmación de usuarios autorizados de la misma empresa responden 409 `reclamo-ocupado` sin cambiar nada (T1-307)", async () => {
      const id = await reclamoNuevo(USUARIOS.concesionario, { estadoConstatado: null });
      expect((await adjuntar(USUARIOS.concesionario, id)).statusCode).toBe(201);
      await conEspera(300, async () => {
        const edicion = await conLaFilaTomada(id, () =>
          pedir(USUARIOS.colega, "PATCH", `${RECLAMOS}/${id}`, { version: 1, descripcion: "Otra" }),
        );
        expect(edicion.primero).toBe("respondio");
        expect(edicion.respuesta.statusCode, edicion.respuesta.body).toBe(409);
        expect(edicion.respuesta.json()).toMatchObject({ codigo: "reclamo-ocupado" });
        const confirmacion = await conLaFilaTomada(id, () => confirmar(USUARIOS.colega, id));
        expect(confirmacion.primero).toBe("respondio");
        expect(confirmacion.respuesta.statusCode, confirmacion.respuesta.body).toBe(409);
        expect(confirmacion.respuesta.json()).toMatchObject({ codigo: "reclamo-ocupado" });
      });
      expect(await leer(id)).toMatchObject({
        version: 1,
        descripcion: "Durmientes en mal estado en el andén",
        constatacion: { confirmacion: null },
      });
      // Con la fila libre, la misma confirmación pasa.
      expect((await confirmar(USUARIOS.colega, id)).statusCode).toBe(201);
    });
  });

  describe("la fecha del acta sin Acta de TdP y con el límite movido mientras se espera la fila del reclamo (T1-313)", () => {
    /** Dos bienes del ramal U-1 de Urquiza, una línea sin inventario inicial congelado hasta el último test. */
    let anden: string;
    let paso: string;

    beforeAll(async () => {
      const bien = async (cambios: Record<string, unknown>) =>
        (
          await crear("/bienes/inventario", {
            clase: "transferido",
            linea: "urquiza",
            tipo: "estacion",
            descripcion: "Andén del km 10",
            ramal: "u1",
            km: 10,
            estado: "regular",
            ...cambios,
          })
        ).id as string;
      anden = await bien({});
      paso = await bien({ tipo: "instalacion", descripcion: "Paso a nivel del km 30", km: 30 });
      // Relevados, para que el último test pueda cerrar el informe conjunto y congelar el inventario inicial de Urquiza.
      for (const bienId of [anden, paso]) {
        await crear("/bienes/relevamientos", {
          bienId,
          existencia: "verificada",
          estadoFisico: "Regular",
          estadoJuridico: "Dominio del Estado nacional",
          fecha: "2027-03-05",
          responsable: "Ana Pérez (CNRT)",
        });
      }
    });

    /**
     * La barrera: espera, consultando la base (sin temporizadores), a que otra sesión quede esperando un candado que
     * retiene la sesión `pid`, la que tiene tomada la fila del reclamo. El tope solo evita colgar la suite si no llega.
     */
    async function esperarBloqueadoPor(pid: number, topeMs = 10_000) {
      const desde = Date.now();
      for (;;) {
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n
          from pg_stat_activity
          where ${pid} = any(pg_blocking_pids(pid))
            and wait_event_type = 'Lock'
            and query ilike '%reclamos_de_la_ac%'`.execute(entorno.dbAdmin);
        if ((rows[0]?.n ?? 0) > 0) return;
        if (Date.now() - desde > topeMs) {
          throw new Error(`Ningún pedido quedó esperando la fila del reclamo tomada por la sesión ${pid}`);
        }
      }
    }

    /**
     * Toma la fila del reclamo `FOR UPDATE` en una transacción de la aplicación, lanza el pedido que adjunta el acta y,
     * cuando ese pedido ya pasó la primera comprobación y espera la fila (la barrera), corre `mover` con la fila todavía
     * tomada y confirma antes de soltarla. Devuelve la respuesta del pedido.
     */
    async function adjuntarMoviendoElLimite(
      id: string,
      cuerpo: Record<string, unknown>,
      mover: (trx: Trx) => Promise<void>,
    ) {
      // Con holgura: la espera del pedido dura lo que tarde `mover`, y no tiene que vencer por el tope de T1-252.
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 30_000 };
      let pedido: ReturnType<typeof adjuntar> | undefined;
      try {
        await entorno.db.transaction().execute(async (trx) => {
          await sql`select id from bienes.reclamos_de_la_ac where id = ${id} for update`.execute(trx);
          const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
          pedido = adjuntar(USUARIOS.concesionario, id, cuerpo);
          await esperarBloqueadoPor(rows[0]?.pid as number);
          await mover(trx);
        });
      } finally {
        entorno.dependencias.plazosDeLasCargas = undefined;
      }
      return (await pedido) as Awaited<ReturnType<typeof adjuntar>>;
    }

    /** El 422 de un acta anterior al Acta de TdP del 2027-03-10, sin subir nada y con el reclamo sin constatación. */
    async function rechazadaPorLaTdp(
      id: string,
      respuesta: Awaited<ReturnType<typeof adjuntar>>,
      antes: { subidas: number; constataciones: number | undefined },
    ) {
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "constatacion-incompleta" });
      expect(campos(respuesta)).toEqual(["fechaDeConstatacion"]);
      expect(respuesta.body).toContain("Acta de TdP");
      expect(respuesta.body).toContain("2027-03-10");
      expect(subidas).toHaveLength(antes.subidas);
      expect(await filas("bienes.constataciones_de_reclamo")).toBe(antes.constataciones);
      expect((await leer(id)).constatacion).toBeNull();
    }

    it("REQ-BIE-007: sin inventario inicial congelado en la línea del bien, un acta fechada antes del reclamo da 422 `constatacion-incompleta` que nombra la fecha del reclamo y no la TdP, sin subir nada; una de la misma fecha se adjunta y el reclamo no queda no sancionable (T1-313)", async () => {
      const antes = subidas.length;
      const id = await reclamoNuevo(USUARIOS.concesionario, { bienId: anden });
      expect((await leer(id)).evaluacion.fechaDelActa).toBeNull();
      // Contrato 9.6.7; anexo IV 7: el acta constata el estado del bien en el reclamo (del 2027-03-12).
      const anterior = await adjuntar(
        USUARIOS.concesionario,
        id,
        pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-11" }),
      );
      expect(anterior.statusCode, anterior.body).toBe(422);
      expect(anterior.json()).toMatchObject({ codigo: "constatacion-incompleta" });
      expect(campos(anterior)).toEqual(["fechaDeConstatacion"]);
      expect(anterior.body).toContain("2027-03-12");
      // Sin línea de base no hay Acta de TdP que nombrar: la falta no la inventa.
      expect(anterior.body).not.toContain("TdP");
      expect(subidas).toHaveLength(antes);
      expect((await leer(id)).constatacion).toBeNull();

      const mismaFecha = await adjuntar(
        USUARIOS.concesionario,
        id,
        pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-12" }),
      );
      expect(mismaFecha.statusCode, mismaFecha.body).toBe(201);
      expect(subidas).toHaveLength(antes + 1);
      const confirmada = await confirmar(USUARIOS.colega, id);
      expect(confirmada.statusCode, confirmada.body).toBe(201);
      // Contrato 9.6.7: sin inventario inicial congelado no hay escudo, ni con el acta adjunta y confirmada.
      const sinLineaDeBase = calificarReclamo({ fecha: "2027-03-12", lineaDeBase: null, actual: "regular" });
      expect((await leer(id)).evaluacion).toMatchObject({
        calificacion: sinLineaDeBase.calificacion,
        noSancionable: false,
        fechaDelActa: null,
        inventarioInicialId: null,
        constatacion: { apoyo: "acta_confirmada", huellaDelActa: mismaFecha.json().constatacion.archivo.huella },
      });
    });

    it("REQ-BIE-007: si el bien del reclamo cambia a uno de una línea con Acta de TdP posterior al acta mientras el pedido espera la fila, la segunda comprobación con la fila tomada da 422 `constatacion-incompleta` que nombra la TdP, sin subir nada (T1-313)", async () => {
      // Un reclamo del 2027-03-05 sobre el andén de Urquiza (sin TdP) y un acta del 2027-03-08: la primera comprobación
      // la acepta. El bien pasa a la estación de Belgrano, con Acta de TdP del 2027-03-10.
      const id = await reclamoNuevo(USUARIOS.concesionario, {
        bienId: anden,
        fecha: "2027-03-05",
        estadoConstatado: null,
      });
      expect((await leer(id)).evaluacion.fechaDelActa).toBeNull();
      const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
      const respuesta = await adjuntarMoviendoElLimite(
        id,
        pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }),
        async (trx) => {
          // `editarReclamo` espera la misma fila: lo corre la conexión que la tiene tomada (`enTransaccion` la reusa).
          const movido = await editarReclamo({ ...entorno.dependencias, db: trx }, USUARIOS.concesionario, id, {
            version: 1,
            bienId: estacion,
          });
          expect(movido).toMatchObject({
            bienId: estacion,
            linea: "belgrano",
            evaluacion: { fechaDelActa: "2027-03-10" },
          });
        },
      );
      await rechazadaPorLaTdp(id, respuesta, antes);
      expect(await leer(id)).toMatchObject({ bienId: estacion, linea: "belgrano" });
    });

    describe("el límite es el Acta de TdP de la línea del reclamo, también para un bien dado de alta después del congelamiento (T1-318)", () => {
      /** Un bien de Belgrano dado de alta después de congelar su inventario inicial (Acta de TdP del 2027-03-10). */
      let nuevo: string;

      beforeAll(async () => {
        nuevo = (
          await crear("/bienes/inventario", {
            clase: "transferido",
            linea: "belgrano",
            tipo: "instalacion",
            descripcion: "Garita dada de alta después del Acta de TdP",
            ramal: "c3",
            km: 25,
            estado: "regular",
          })
        ).id as string;
        // Fuera del contenido del inventario inicial: no tiene línea de base propia y la calificación no cambia.
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n
          from bienes.inventarios_iniciales
          where linea = 'belgrano' and contenido -> 'bienes' @> jsonb_build_array(jsonb_build_object('bienId', ${nuevo}::text))`.execute(
          entorno.dbAdmin,
        );
        expect(rows[0]?.n).toBe(0);
      });

      it("REQ-BIE-007: sobre un bien dado de alta después de congelar el inventario inicial de su línea, un acta fechada entre el reclamo y el Acta de TdP de la línea da 422 `constatacion-incompleta` que nombra la TdP, sin subir nada; una fechada en la TdP se adjunta (T1-318)", async () => {
        // Contrato 9.6.7 y 5.4.2: un reclamo del 2027-03-05 sobre la garita de Belgrano, con Acta de TdP del 2027-03-10.
        const id = await reclamoNuevo(USUARIOS.concesionario, {
          bienId: nuevo,
          fecha: "2027-03-05",
          estadoConstatado: null,
        });
        const reclamo = await leer(id);
        expect(reclamo).toMatchObject({
          linea: "belgrano",
          evaluacion: { fechaDelActa: null, inventarioInicialId: null },
        });
        const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
        const anterior = await adjuntar(
          USUARIOS.concesionario,
          id,
          pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }),
        );
        await rechazadaPorLaTdp(id, anterior, antes);

        const enLaTdp = await adjuntar(
          USUARIOS.concesionario,
          id,
          pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-10" }),
        );
        expect(enLaTdp.statusCode, enLaTdp.body).toBe(201);
        expect(subidas).toHaveLength(antes.subidas + 1);
        // La calificación sigue siendo la del bien: sin línea de base propia, sin escudo (solo cambió el límite del acta).
        expect((await leer(id)).evaluacion).toMatchObject({
          calificacion: reclamo.evaluacion.calificacion,
          noSancionable: false,
          fechaDelActa: null,
          inventarioInicialId: null,
        });
      });

      it("REQ-BIE-007: si el bien del reclamo cambia a uno dado de alta después de congelar el inventario inicial de su línea mientras el pedido espera la fila, la segunda comprobación con la fila tomada da 422 `constatacion-incompleta` que nombra la TdP de esa línea, sin subir nada (T1-318)", async () => {
        // Un reclamo del 2027-03-05 sobre el andén de Urquiza (todavía sin TdP) y un acta del 2027-03-08: la primera
        // comprobación la acepta. El reclamo pasa a la garita de Belgrano, fuera del inventario inicial de esa línea.
        const id = await reclamoNuevo(USUARIOS.concesionario, {
          bienId: anden,
          fecha: "2027-03-05",
          estadoConstatado: null,
        });
        const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
        const respuesta = await adjuntarMoviendoElLimite(
          id,
          pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }),
          async (trx) => {
            const movido = await editarReclamo({ ...entorno.dependencias, db: trx }, USUARIOS.concesionario, id, {
              version: 1,
              bienId: nuevo,
            });
            expect(movido).toMatchObject({ bienId: nuevo, linea: "belgrano", evaluacion: { fechaDelActa: null } });
          },
        );
        await rechazadaPorLaTdp(id, respuesta, antes);
        expect(await leer(id)).toMatchObject({ bienId: nuevo, linea: "belgrano" });
      });
    });

    it("REQ-BIE-007: si se congela el inventario inicial de la línea del bien con un Acta de TdP posterior al acta mientras el pedido espera la fila, la segunda comprobación con la fila tomada da 422 `constatacion-incompleta` que nombra la TdP, sin subir nada (T1-313)", async () => {
      // Un reclamo del 2027-03-05 sobre el paso a nivel de Urquiza, todavía sin inventario inicial, y un acta del
      // 2027-03-08: la primera comprobación la acepta. Urquiza se congela con Acta de TdP del 2027-03-10.
      const id = await reclamoNuevo(USUARIOS.concesionario, {
        bienId: paso,
        fecha: "2027-03-05",
        estadoConstatado: null,
      });
      expect((await leer(id)).evaluacion.fechaDelActa).toBeNull();
      await crear(
        "/bienes/informes-conjuntos",
        { linea: "urquiza", motivo: "Cierre del informe inicial de Urquiza (contrato 6.1)" },
        USUARIOS.reservado,
      );
      const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
      const respuesta = await adjuntarMoviendoElLimite(
        id,
        pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }),
        async () => {
          // Congelar no toma la fila del reclamo: corre en otra conexión mientras la fila sigue tomada.
          await congelarEntreDos(entorno.dependencias, USUARIOS.concesionario, {
            linea: "urquiza",
            fechaDelActa: "2027-03-10",
            referenciaDelActa: "Acta de TdP Urquiza N.º 1",
          });
        },
      );
      await rechazadaPorLaTdp(id, respuesta, antes);
      expect((await leer(id)).evaluacion.fechaDelActa).toBe("2027-03-10");
    });

    describe("rige la más tardía entre la TdP de la línea del reclamo y la de la línea de base del bien (revisión de la PR #404, T1-318)", () => {
      // En otra empresa, para no tocar los inventarios iniciales de la concesionaria: Belgrano se congela con Acta de
      // TdP del 2027-03-10 y deja a dos bienes con esa línea de base; Urquiza sigue sin TdP hasta el segundo test, que
      // la congela con Acta del 2027-03-07 y deja al tercer bien con esa línea de base (el tercer test lo usa).
      const otra = USUARIOS.otraEmpresa;
      /** Dos bienes de la otra empresa en el inventario inicial de su Belgrano (línea de base del 2027-03-10). */
      let primero: string;
      let segundo: string;
      /** Un bien de la otra empresa en el ramal U-1 de Urquiza: queda en su inventario inicial (2027-03-07). */
      let tercero: string;

      const bienDeLaOtra = async (cambios: Record<string, unknown>) => {
        const id = (
          await crear(
            "/bienes/inventario",
            {
              clase: "transferido",
              linea: "belgrano",
              tipo: "instalacion",
              descripcion: "Garita de la otra concesionaria",
              ramal: "c3",
              km: 40,
              estado: "regular",
              ...cambios,
            },
            otra,
          )
        ).id as string;
        await crear(
          "/bienes/relevamientos",
          {
            bienId: id,
            existencia: "verificada",
            estadoFisico: "Regular",
            estadoJuridico: "Dominio del Estado nacional",
            fecha: "2027-03-05",
            responsable: "Ana Pérez (CNRT)",
          },
          otra,
        );
        return id;
      };

      /** El bien pasa al ramal U-1 de Urquiza (`PATCH` del maestro): su línea de base sigue siendo la de Belgrano. */
      const pasarAUrquiza = async (bienId: string) => {
        const respuesta = await pedir(otra, "PATCH", `/bienes/inventario/${bienId}`, {
          version: 1,
          linea: "urquiza",
          ramal: "u1",
          km: 40,
        });
        expect(respuesta.statusCode, respuesta.body).toBe(200);
      };

      /** El cierre del informe conjunto pide el rol reservado; la otra empresa no tiene un usuario así en la API. */
      const congelar = async (linea: string, fechaDelActa: string) => {
        const deLaOtra = { ...USUARIOS.reservadoOtraEmpresa, alcance: otra.alcance };
        await cerrarInformeConjunto(entorno.dependencias, deLaOtra, {
          linea,
          motivo: `Cierre del informe inicial de ${linea} de la otra concesionaria (contrato 6.1)`,
        });
        await congelarEntreDos(entorno.dependencias, otra, {
          linea,
          fechaDelActa,
          referenciaDelActa: `Acta de TdP ${linea} de la otra concesionaria`,
        });
      };

      beforeAll(async () => {
        primero = await bienDeLaOtra({});
        segundo = await bienDeLaOtra({ descripcion: "Caseta de la otra concesionaria", km: 45 });
        tercero = await bienDeLaOtra({
          descripcion: "Refugio de la otra concesionaria",
          linea: "urquiza",
          ramal: "u1",
        });
        await congelar("belgrano", "2027-03-10");
      });

      it("REQ-BIE-007: un bien con línea de base en Belgrano (Acta de TdP del 2027-03-10) que pasa a una línea sin TdP: un acta posterior al reclamo pero anterior a esa TdP da 422 `constatacion-incompleta` que la nombra, sin subir nada (revisión de la PR #404, T1-318)", async () => {
        await pasarAUrquiza(primero);
        // Contrato 9.6.7 y 5.4.2: el reclamo es de Urquiza, sin TdP, pero el bien se recibió con la de Belgrano.
        const id = await reclamoNuevo(otra, { bienId: primero, fecha: "2027-03-05", estadoConstatado: null });
        expect(await leer(id)).toMatchObject({ linea: "urquiza", evaluacion: { fechaDelActa: "2027-03-10" } });
        const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
        const respuesta = await adjuntar(otra, id, pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-08" }));
        await rechazadaPorLaTdp(id, respuesta, antes);
      });

      it("REQ-BIE-007: con la TdP de la línea del reclamo (2027-03-07) y la de la línea de base del bien (2027-03-10) distintas, el borde es la más tardía: un acta del día anterior da 422 `constatacion-incompleta` que la nombra, sin subir nada; una del mismo día se adjunta (revisión de la PR #404, T1-318)", async () => {
        // Urquiza de la otra empresa se congela con Acta de TdP del 2027-03-07, y después el segundo bien pasa a ella.
        await congelar("urquiza", "2027-03-07");
        await pasarAUrquiza(segundo);
        const id = await reclamoNuevo(otra, { bienId: segundo, fecha: "2027-03-05", estadoConstatado: null });
        expect(await leer(id)).toMatchObject({ linea: "urquiza", evaluacion: { fechaDelActa: "2027-03-10" } });
        const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
        const anterior = await adjuntar(otra, id, pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-09" }));
        await rechazadaPorLaTdp(id, anterior, antes);

        const enElBorde = await adjuntar(otra, id, pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-10" }));
        expect(enElBorde.statusCode, enElBorde.body).toBe(201);
        expect(subidas).toHaveLength(antes.subidas + 1);
        expect((await leer(id)).constatacion).toMatchObject({ fechaDeConstatacion: "2027-03-10" });
      });

      it("REQ-BIE-007: un bien con línea de base en Urquiza (Acta de TdP del 2027-03-07) que pasa a Belgrano, con TdP posterior (2027-03-10): rige la de la línea del reclamo; un acta del día anterior da 422 `constatacion-incompleta` que la nombra, sin subir nada; una del mismo día se adjunta (revisión de la PR #404, T1-318)", async () => {
        // Contrato 9.6.7 y 5.4.2: el caso 2 (costo aceptado). Las dos TdP existen y la de la línea del reclamo es la más
        // tardía; medir solo contra la línea de base (2027-03-07) aceptaría el acta del 2027-03-09.
        const respuesta = await pedir(otra, "PATCH", `/bienes/inventario/${tercero}`, {
          version: 1,
          linea: "belgrano",
          ramal: "c3",
          km: 40,
        });
        expect(respuesta.statusCode, respuesta.body).toBe(200);
        const id = await reclamoNuevo(otra, { bienId: tercero, fecha: "2027-03-05", estadoConstatado: null });
        expect(await leer(id)).toMatchObject({ linea: "belgrano", evaluacion: { fechaDelActa: "2027-03-07" } });
        const antes = { subidas: subidas.length, constataciones: await filas("bienes.constataciones_de_reclamo") };
        const anterior = await adjuntar(otra, id, pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-09" }));
        await rechazadaPorLaTdp(id, anterior, antes);

        const enElBorde = await adjuntar(otra, id, pedidoDeConstatacion({ fechaDeConstatacion: "2027-03-10" }));
        expect(enElBorde.statusCode, enElBorde.body).toBe(201);
        expect(subidas).toHaveLength(antes.subidas + 1);
        expect((await leer(id)).constatacion).toMatchObject({ fechaDeConstatacion: "2027-03-10" });
      });
    });
  });
});
