// El cierre manual de los PDF del acta del inventario inicial y de sus comunicaciones que quedaron `pendiente` (T1-534;
// REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017), por HTTP, con la app conectada como `crm_app` y contra PostgreSQL y MinIO
// reales (ADR 0006). Cada test con su base: importa qué PDF asentados hay.
import { createHash, randomUUID } from "node:crypto";
import type { AlmacenS3 } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ControlesCercanosSinComprobar } from "../aplicacion/comprobacionDelAlmacen.ts";
import { conciliarPdfsDelActa } from "../aplicacion/conciliacionDePdfsDelActa.ts";
import { cerrarInformeConjunto } from "../aplicacion/index.ts";
import { MAXIMO_DE_CONTROLES_SALTEADOS } from "../dominio/cierreDeFotos.ts";
import {
  congelarPorHttp,
  cruzarRegistros,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  textosDelRegistro,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { acortarElPlazoAlCerrar, servirSinTerminar } from "../lecturaLenta.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";

const HORA = 60 * 60 * 1000;
const CIERRES = "/bienes/cierres-de-pdf";
const PERDIDOS = "/bienes/pdfs-asentados-perdidos";
const SIN_CONCILIAR = "/bienes/pdfs-sin-conciliar";
/** Un motivo que nombra a una persona: no puede salir de la tabla del pedido ni de la reservada. */
const MOTIVO = "Lo subió Raúl Reservado y se cortó";
const MOTIVO_DE_LA_RESPUESTA = "Según Marta Reservada hay que buscarlo";

type Modo = "real" | "caida" | "cortada";
type Linea = "belgrano" | "urquiza";
type Pdf = {
  id: string;
  clave: string;
  huella: string;
  tamano: number;
  inventarioId: string;
  documentoId: string;
  tipo: string;
  subidaEn: string;
};
type Lugar = { usuario?: Usuario; linea?: Linea };

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
let subida: Modo = "real";
/** Lo que la app dejó en el log de error. */
let logDeError: Record<string, unknown>[];
/** Reemplaza `consultar` del almacén de la API mientras no es nulo. */
let consultar: AlmacenS3["consultar"] | null = null;
/** El almacén que usa la API: el real o, con la configuración equivocada, el de otro bucket. */
let deLaConfiguracion: AlmacenS3;
/** El inventario congelado de cada empresa y línea, y cuáles tienen ya el acta. */
let inventarios: Map<string, string>;
let conActa: Set<string>;
const elReal = () => real as NonNullable<typeof real>;
const otroBucket = () => elReal().enOtroBucket(`crm-t1534-${randomUUID()}`);

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  logDeError = [];
  consultar = null;
  inventarios = new Map();
  conActa = new Set();
  const { almacen } = elReal();
  deLaConfiguracion = almacen;
  const deLaApi: AlmacenS3 = {
    ...almacen,
    consultar: (clave) => (consultar ?? deLaConfiguracion.consultar)(clave),
    versionesDe: (...args) => deLaConfiguracion.versionesDe(...args),
    leer: (referencia) => deLaConfiguracion.leer(referencia),
    urlFirmada: (referencia) => deLaConfiguracion.urlFirmada(referencia),
    async subir(entrada) {
      if (subida === "caida") throw new Error("El S3 no responde");
      const guardado = await deLaConfiguracion.subir(entrada);
      if (subida === "cortada") throw new Error("Se cortó la conexión");
      return guardado;
    },
  };
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: deLaApi,
    logger: { level: "error", stream: { write: (linea: string) => void logDeError.push(JSON.parse(linea)) } },
  });
});
afterEach(async () => {
  await entorno?.cerrar();
});
afterAll(async () => {
  await real?.detener();
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}
type Respuesta = Awaited<ReturnType<typeof pedir>>;
const falla = (respuesta: Respuesta, estado: number, codigo?: string) => {
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  if (codigo) expect(respuesta.json<{ codigo: string }>().codigo).toBe(codigo);
};
async function crear(usuario: Usuario, url: string, cuerpo: object) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  falla(respuesta, 201);
  return respuesta.json<{ id: string }>();
}

/** El inventario inicial congelado de la línea, del que cuelgan el acta y sus comunicaciones. */
async function inventarioDe(usuario: Usuario, linea: Linea): Promise<string> {
  const de = `${usuario.empresa}/${linea}`;
  const congelado = inventarios.get(de);
  if (congelado) return congelado;
  const bien = await crear(usuario, "/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: linea === "belgrano" ? "c3" : "u1",
    km: 20,
    estado: "bueno",
  });
  await crear(usuario, "/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Bueno",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  const informe = { linea, motivo: "Cierre del informe (contrato 6.1)" };
  if (usuario.empresa === "concesionaria") await crear(USUARIOS.reservado, "/bienes/informes-conjuntos", informe);
  // Los roles reservados son de la concesionaria (T1-86): el informe de otra empresa no se cierra por HTTP.
  else await cerrarInformeConjunto(entorno.dependencias, USUARIOS.reservadoOtraEmpresa, informe);
  const acta = { linea, fechaDelActa: "2027-03-10", referenciaDelActa: `Acta de TdP ${linea} N.º 1` };
  const { id } = await congelarPorHttp(entorno, acta, usuario);
  inventarios.set(de, id);
  return id;
}

const contenidoDe = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));
const huellaDe = (contenido: Uint8Array) => createHash("sha256").update(contenido).digest("hex");
const CONSTANCIAS = [
  { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
];

/**
 * Carga un PDF un minuto después del anterior: el acta de la línea mientras no haya una asentada y, después, una
 * comunicación de la huella. `real` lo deja asentado; si no, su intención queda pendiente.
 */
async function cargar(modo: Modo, texto: string, lugar: Lugar = {}): Promise<Pdf> {
  const { usuario = USUARIOS.concesionario, linea = "belgrano" } = lugar;
  const inventarioId = await inventarioDe(usuario, linea);
  const de = `${usuario.empresa}/${linea}`;
  entorno.reloj.avanzar(60_000);
  const contenido = contenidoDe(texto);
  const archivo = { tipo: "application/pdf", contenido: Buffer.from(contenido).toString("base64") };
  const [ruta, cuerpo] = conActa.has(de)
    ? [
        "comunicaciones",
        {
          medio: "carta_documento",
          destinatarios: ["cnrt"],
          fechaDeEnvio: "2027-03-12",
          constanciaDeEnvio: archivo,
        },
      ]
    : ["acta", { archivo, constancias: CONSTANCIAS }];
  subida = modo;
  const respuesta = await pedir(usuario, "POST", `/bienes/inventarios-iniciales/${inventarioId}/${ruta}`, cuerpo);
  subida = "real";
  falla(respuesta, modo === "real" ? 201 : 502);
  if (modo === "real") conActa.add(de);
  const fila = await entorno.dbAdmin
    .selectFrom("bienes.intenciones_de_pdf_del_acta")
    .selectAll()
    .where("huella", "=", huellaDe(contenido))
    .where("inventario_id", "=", inventarioId)
    .executeTakeFirstOrThrow();
  return {
    id: fila.id,
    clave: fila.archivo_clave,
    huella: fila.huella,
    tamano: contenido.length,
    inventarioId,
    documentoId: fila.documento_id,
    tipo: fila.tipo,
    subidaEn: entorno.reloj.ahora().toISOString(),
  };
}
const perder = ({ clave }: Pdf) => marcarBorrado(elReal().directo, clave);
/** Pasa el tiempo para que las pendientes ya no puedan tener la subida en curso. */
const esperar = () => entorno.reloj.avanzar(2 * HORA + 60_000);

/** Una pendiente con su control más cercano perdido y un asentado sano de cada lado. */
async function conElControlPerdido({ modo = "caida", delControl = {} }: { modo?: Modo; delControl?: Lugar } = {}) {
  const anterior = await cargar("real", "anterior");
  const control = await cargar("real", "control", delControl);
  const pendiente = await cargar(modo, "pendiente");
  const posterior = await cargar("real", "posterior");
  const ultimo = await cargar("real", "último");
  await perder(control);
  esperar();
  return { anterior, control, pendiente, posterior, ultimo };
}

/** Una pendiente anterior al acta asentada, que se perdió: no hay ninguno sano antes, y después está el último. */
async function sinNingunoSanoAntes(modo: Modo) {
  const pendiente = await cargar(modo, "acta cortada");
  const acta = await cargar("real", "acta");
  await cargar("real", "último");
  await perder(acta);
  esperar();
  return { acta, pendiente };
}

type Pedido = {
  id: string;
  estado: string;
  quedaria: string;
  hallazgo: string;
  encontrado: { version: string; huella: string | null } | null;
  controlesSalteados: { intencionId: string | null; hallazgo: string; subidaEn: string }[];
};
const pedirCierre = ({ id }: Pdf, usuario: Usuario = USUARIOS.concesionario, motivo: string | null = MOTIVO) =>
  pedir(usuario, "POST", CIERRES, { intencionId: id, motivo });
const confirmar = (id: string, usuario: Usuario = USUARIOS.colega) =>
  pedir(usuario, "POST", `${CIERRES}/${id}/confirmacion`);
const terminar = (
  id: string,
  que: "rechazo" | "retiro",
  usuario: Usuario = que === "rechazo" ? USUARIOS.colega : USUARIOS.concesionario,
  motivo: string | null = MOTIVO_DE_LA_RESPUESTA,
) => pedir(usuario, "POST", `${CIERRES}/${id}/${que}`, { motivo });
async function pedido(pdf: Pdf, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedirCierre(pdf, usuario);
  falla(respuesta, 201);
  return respuesta.json<Pedido>();
}
async function leer<R>(url: string, usuario: Usuario = USUARIOS.concesionario): Promise<R> {
  const respuesta = await pedir(usuario, "GET", url);
  falla(respuesta, 200);
  return respuesta.json<R>();
}
const perdidos = (usuario?: Usuario, consulta = "") =>
  leer<{ pdfs: Record<string, unknown>[]; siguiente: string | null }>(`${PERDIDOS}${consulta}`, usuario);

async function estados(...pdfs: Pdf[]) {
  const { rows } = await entorno.base.pool.query<{ id: string; estado: string }>(
    "select id, estado from bienes.intenciones_de_pdf_del_acta",
  );
  return pdfs.map(({ id }) => rows.find((fila) => fila.id === id)?.estado);
}
type Registro = { actor: string; accion: string; recurso: string; antes: unknown; despues: Record<string, unknown> };
async function auditoria() {
  const { rows } = await entorno.base.pool.query<Registro>(
    `select actor, accion, recurso, antes, despues from auditoria.registro
      where accion like '%cierre-de-pdf' or accion in ('cerrar-pdf-pendiente', 'registrar-pdf-asentado-perdido')
      order by secuencia`,
  );
  return rows;
}
async function eventos() {
  const { rows } = await entorno.base.pool.query<{ tipo: string; datos: Record<string, unknown> }>(
    `select tipo, datos from eventos.outbox
      where tipo like 'bienes.cierre-de-pdf%' or tipo = 'bienes.pdf-asentado-perdido' order by seq`,
  );
  return rows;
}
/** Ni un pedido, ni un PDF cerrado, ni un perdido, ni un registro ni un evento. */
async function nadaCambio(...pendientes: Pdf[]) {
  expect(await estados(...pendientes)).toEqual(pendientes.map(() => "pendiente"));
  const { rows } = await entorno.base.pool.query(
    `select (select count(*)::int from bienes.pedidos_de_cierre_de_pdf) as pedidos,
            (select count(*)::int from bienes.pdfs_asentados_perdidos) as perdidos`,
  );
  expect(rows).toEqual([{ pedidos: 0, perdidos: 0 }]);
  expect(await auditoria()).toEqual([]);
  expect(await eventos()).toEqual([]);
}
const conciliar = () => conciliarPdfsDelActa({ db: entorno.db, almacen: elReal().almacen, reloj: entorno.reloj });

describe("la pendiente cuyo control también se perdió, de punta a punta (T1-534)", () => {
  it("REQ-BIE-006: se cierra con el asentado siguiente de cada lado, el control perdido queda registrado y la conciliación siguiente termina bien", async () => {
    const { anterior, control, pendiente, posterior, ultimo } = await conElControlPerdido();
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    const datos = {
      intencionId: pendiente.id,
      inventarioId: pendiente.inventarioId,
      tipo: "constancia-de-envio",
      documentoId: pendiente.documentoId,
      huella: pendiente.huella,
      tamano: pendiente.tamano,
      registradaEn: pendiente.subidaEn,
    };
    expect(await leer(SIN_CONCILIAR)).toEqual({
      pdfs: [{ ...datos, linea: "belgrano", pedidoDeCierreId: null }],
      siguiente: null,
    });

    const respuesta = await pedirCierre(pendiente);
    falla(respuesta, 201);
    const creado = respuesta.json<Pedido>();
    expect(respuesta.headers.location).toBe(`${CIERRES}/${creado.id}`);
    const esperado = {
      id: creado.id,
      empresaId: "concesionaria",
      linea: "belgrano",
      estado: "abierto",
      motivo: MOTIVO,
      pdf: { ...datos, estado: "pendiente" },
      hallazgo: "archivo-ausente",
      quedaria: "fallida",
      encontrado: null,
      controlesSalteados: [
        {
          intencionId: control.id,
          inventarioId: control.inventarioId,
          documentoId: control.documentoId,
          hallazgo: "archivo-ausente",
          subidaEn: control.subidaEn,
        },
      ],
      pedidoPor: "usuario:u-concesionario",
      pedidoEn: entorno.reloj.ahora().toISOString(),
      respondidoPor: null,
      respondidoEn: null,
      motivoDeLaRespuesta: null,
    };
    expect(creado).toEqual(esperado);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await leer(SIN_CONCILIAR)).toMatchObject({ pdfs: [{ pedidoDeCierreId: creado.id }] });
    expect(await leer(`${CIERRES}/${creado.id}`, USUARIOS.colega)).toEqual(esperado);
    // Quien lo pidió no lo ve entre los que puede responder, ni lo confirma.
    expect(await leer(`${CIERRES}?porResponder=true`)).toEqual({ cierres: [], siguiente: null });
    expect(await leer(`${CIERRES}?porResponder=true`, USUARIOS.colega)).toEqual({
      cierres: [esperado],
      siguiente: null,
    });
    falla(await confirmar(creado.id, USUARIOS.concesionario), 403, "separacion-de-funciones");
    expect(await estados(pendiente)).toEqual(["pendiente"]);

    entorno.reloj.avanzar(60_000);
    const confirmado = await confirmar(creado.id);
    falla(confirmado, 200);
    expect(confirmado.json()).toEqual({
      ...esperado,
      estado: "confirmado",
      pdf: { ...datos, estado: "fallida" },
      respondidoPor: "usuario:u-colega",
      respondidoEn: entorno.reloj.ahora().toISOString(),
    });
    // El asentado que se perdió no se marca solo: queda dicho que falta.
    expect(await estados(pendiente, control)).toEqual(["fallida", "asentada"]);
    expect(await perdidos()).toEqual({
      pdfs: [
        {
          intencionId: control.id,
          inventarioId: control.inventarioId,
          linea: "belgrano",
          tipo: "constancia-de-envio",
          documentoId: control.documentoId,
          huella: control.huella,
          tamano: control.tamano,
          registradaEn: control.subidaEn,
          hallazgo: "archivo-ausente",
          perdidoDesde: esperado.pedidoEn,
        },
      ],
      siguiente: null,
    });

    const registros = await auditoria();
    expect(registros.map((r) => [r.actor, r.accion, r.recurso])).toEqual([
      ["usuario:u-concesionario", "registrar-pdf-asentado-perdido", `bienes.pdf-del-acta/${control.id}`],
      ["usuario:u-concesionario", "pedir-cierre-de-pdf", `bienes.cierre-de-pdf/${creado.id}`],
      ["usuario:u-colega", "confirmar-cierre-de-pdf", `bienes.cierre-de-pdf/${creado.id}`],
      ["usuario:u-colega", "cerrar-pdf-pendiente", `bienes.pdf-del-acta/${pendiente.id}`],
    ]);
    expect(registros[0]?.despues).toMatchObject({
      intencionId: control.id,
      clave: control.clave,
      hallazgo: "archivo-ausente",
    });
    for (const { despues } of registros.slice(1, 3)) {
      expect(despues.controlesSalteados).toMatchObject([
        { id: control.id, clave: control.clave, hallazgo: "archivo-ausente" },
      ]);
      // Los controles son el más reciente y uno sano de cada lado, sin el que se perdió.
      expect((despues.pdfsDeControl as { id: string }[]).map((c) => c.id)).toEqual([
        ultimo.id,
        anterior.id,
        posterior.id,
      ]);
    }
    expect(registros[3]?.despues).toMatchObject({
      estadoAnterior: "pendiente",
      estado: "fallida",
      cierreId: creado.id,
      pedidoPor: "usuario:u-concesionario",
      confirmadoPor: "usuario:u-colega",
    });
    const publicados = await eventos();
    expect(publicados.map((e) => e.tipo)).toEqual([
      "bienes.pdf-asentado-perdido",
      "bienes.cierre-de-pdf-pedido",
      "bienes.cierre-de-pdf-confirmado",
    ]);
    expect(publicados[2]?.datos).toEqual({
      cierreId: creado.id,
      empresaId: "concesionaria",
      linea: "belgrano",
      estado: "confirmado",
      intencionId: pendiente.id,
      inventarioId: pendiente.inventarioId,
      tipo: "constancia-de-envio",
      hallazgo: "archivo-ausente",
      quedaria: "fallida",
      pedidoPor: "usuario:u-concesionario",
      en: entorno.reloj.ahora().toISOString(),
      autor: "usuario:u-colega",
    });
    expect(await conciliar()).toEqual({ asentadas: [], huerfanas: [], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-006: el motivo del pedido y el de la respuesta quedan en la tabla reservada, y no en la auditoría ni en los eventos (Ley 25.326)", async () => {
    const { pendiente } = await conElControlPerdido();
    const primero = await pedido(pendiente);
    const rechazado = await terminar(primero.id, "rechazo");
    falla(rechazado, 200);
    expect(rechazado.json()).toMatchObject({ estado: "rechazado", motivoDeLaRespuesta: MOTIVO_DE_LA_RESPUESTA });
    const segundo = await pedido(pendiente);
    falla(await terminar(segundo.id, "retiro"), 200);
    const registros = await auditoria();
    expect(registros.map((r) => r.accion)).toEqual([
      "registrar-pdf-asentado-perdido",
      "pedir-cierre-de-pdf",
      "rechazar-cierre-de-pdf",
      "pedir-cierre-de-pdf",
      "retirar-cierre-de-pdf",
    ]);
    expect(JSON.stringify([registros, await eventos()])).not.toMatch(/Reservad[oa]/);
    expect(await textosDelRegistro(entorno.dbAdmin, registros[1]?.despues)).toEqual({ motivo: MOTIVO });
    expect(await textosDelRegistro(entorno.dbAdmin, registros[2]?.despues)).toEqual({
      motivo: MOTIVO,
      motivoDeLaRespuesta: MOTIVO_DE_LA_RESPUESTA,
    });
    expect((await eventos()).map((e) => e.tipo)).toEqual([
      "bienes.pdf-asentado-perdido",
      "bienes.cierre-de-pdf-pedido",
      "bienes.cierre-de-pdf-rechazado",
      "bienes.cierre-de-pdf-pedido",
      "bienes.cierre-de-pdf-retirado",
    ]);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
  });

  it("REQ-BIE-006: si no se puede publicar el evento, no queda el pedido, ni el perdido, ni el PDF cerrado, ni su auditoría", async () => {
    const { pendiente } = await conElControlPerdido();
    const { pool } = entorno.base;
    await pool.query(`
      create function eventos.falla_de_prueba() returns trigger language plpgsql as $$
      begin raise exception 'sin outbox'; end $$`);
    const cortar = () =>
      pool.query(`create trigger falla_de_prueba before insert on eventos.outbox
                  for each row when (new.tipo like 'bienes.cierre-de-pdf%') execute function eventos.falla_de_prueba()`);
    await cortar();
    falla(await pedirCierre(pendiente), 500);
    await nadaCambio(pendiente);
    await pool.query("drop trigger falla_de_prueba on eventos.outbox");
    const { id } = await pedido(pendiente);
    const antes = (await auditoria()).length;
    await cortar();
    falla(await confirmar(id), 500);
    await pool.query("drop trigger falla_de_prueba on eventos.outbox");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await auditoria()).toHaveLength(antes);
    expect(await leer(`${CIERRES}/${id}`)).toMatchObject({ estado: "abierto" });
  });
});

describe("un PDF que está en el almacén pero no se puede asentar, con su control perdido (T1-534)", () => {
  it("REQ-BIE-006: el huérfano sale como huérfano, con dos personas y sin tocar el archivo, y la conciliación siguiente termina bien", async () => {
    const { control, pendiente } = await conElControlPerdido({ modo: "cortada" });
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    const antes = await elReal().almacen.consultar(pendiente.clave);
    const creado = await pedido(pendiente);
    expect(creado).toMatchObject({
      hallazgo: "sin-fila-que-lo-nombre",
      quedaria: "huerfana",
      encontrado: { version: antes?.version, huella: pendiente.huella },
      controlesSalteados: [{ intencionId: control.id }],
    });
    falla(await confirmar(creado.id, USUARIOS.concesionario), 403, "separacion-de-funciones");
    deLaConfiguracion = await otroBucket();
    falla(await confirmar(creado.id), 503, "almacen-sin-comprobar");
    deLaConfiguracion = elReal().almacen;
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente, control)).toEqual(["huerfana", "asentada"]);
    expect(await elReal().almacen.consultar(pendiente.clave)).toEqual(antes);
    expect(await conciliar()).toEqual({ asentadas: [], huerfanas: [], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-006: el huérfano anterior a la primera acta asentada sale también, aunque no haya ninguno sano antes; el que falta, no", async () => {
    // La primera toma de posesión: la subida del acta se corta, se carga de nuevo y ese PDF después se pierde.
    const falta = await cargar("caida", "acta que falta");
    const huerfana = await cargar("cortada", "acta cortada");
    const acta = await cargar("real", "acta");
    await cargar("real", "última");
    await perder(acta);
    esperar();
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    falla(await pedirCierre(falta), 503, "almacen-sin-comprobar");
    const creado = await pedido(huerfana);
    // Que se haya salteado el acta se dice igual.
    expect(creado).toMatchObject({ quedaria: "huerfana", controlesSalteados: [{ intencionId: acta.id }] });
    falla(await confirmar(creado.id), 200);
    expect(await estados(falta, huerfana, acta)).toEqual(["pendiente", "huerfana", "asentada"]);
  });

  it("REQ-BIE-006: el huérfano no se cierra si el PDF asentado más reciente también se perdió", async () => {
    const huerfana = await cargar("cortada", "acta cortada");
    const acta = await cargar("real", "acta");
    await perder(acta);
    esperar();
    falla(await pedirCierre(huerfana), 503, "almacen-sin-comprobar");
    await nadaCambio(huerfana);
  });

  it("REQ-BIE-006: con otro contenido en su clave queda huella-distinta", async () => {
    const { pendiente, control } = await conElControlPerdido();
    const otro = contenidoDe("otra cosa");
    const version = await escribirDirecto(elReal().directo, pendiente.clave, otro, { tipo: "application/pdf" });
    const distinto = await pedido(pendiente);
    expect(distinto).toMatchObject({
      hallazgo: "otra-huella",
      quedaria: "huella-distinta",
      encontrado: { version, huella: huellaDe(otro) },
    });
    falla(await confirmar(distinto.id), 200);
    expect(await estados(pendiente, control)).toEqual(["huella-distinta", "asentada"]);
  });

  it("REQ-BIE-006: con otro contenido en su clave y ninguno sano antes no se cierra: lo que hay no prueba que el almacén sea el suyo", async () => {
    const { pendiente } = await sinNingunoSanoAntes("caida");
    await escribirDirecto(elReal().directo, pendiente.clave, contenidoDe("otra cosa"), { tipo: "application/pdf" });
    falla(await pedirCierre(pendiente), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente);
  });

  it("REQ-BIE-006: tapado por una marca de borrado, con el contenido registrado y ninguno sano antes, sale igual", async () => {
    const { acta, pendiente } = await sinNingunoSanoAntes("cortada");
    await perder(pendiente);
    const creado = await pedido(pendiente);
    expect(creado).toMatchObject({
      hallazgo: "marca-de-borrado",
      quedaria: "borrada-con-retencion",
      encontrado: { huella: pendiente.huella },
      controlesSalteados: [{ intencionId: acta.id }],
    });
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente, acta)).toEqual(["borrada-con-retencion", "asentada"]);
  });

  it("REQ-BIE-006: tapado por una marca de borrado queda borrada-con-retencion, con la versión retenida en el pedido", async () => {
    const { pendiente } = await conElControlPerdido({ modo: "cortada" });
    const antes = await elReal().almacen.consultar(pendiente.clave);
    await perder(pendiente);
    const creado = await pedido(pendiente);
    expect(creado).toMatchObject({
      hallazgo: "marca-de-borrado",
      quedaria: "borrada-con-retencion",
      encontrado: { version: antes?.version, huella: pendiente.huella },
    });
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente)).toEqual(["borrada-con-retencion"]);
    expect(await conciliar()).toEqual({ asentadas: [], huerfanas: [], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-006: uno que un acta o una comunicación nombra no se cierra a mano, y nunca se da por asentado", async () => {
    const pendiente = await cargar("cortada", "acta cortada");
    await cargar("real", "acta");
    esperar();
    // Un documento que lo nombra con esa versión, sin que su intención haya pasado a `asentada`.
    const { version } = (await elReal().almacen.consultar(pendiente.clave)) as { version: string };
    await entorno.base.pool.query("alter table bienes.comunicaciones_de_la_huella disable trigger user");
    await entorno.base.pool.query("alter table bienes.actas_de_inventario_inicial disable trigger user");
    await entorno.base.pool.query(
      `update bienes.actas_de_inventario_inicial set id = $1, archivo_clave = $2, archivo_version = $3,
         archivo_huella = $4, archivo_tamano = $5`,
      [pendiente.documentoId, pendiente.clave, version, pendiente.huella, pendiente.tamano],
    );
    falla(await pedirCierre(pendiente), 422, "pdf-bien-guardado");
    await nadaCambio(pendiente);
  });
});

describe("el tope de tamaño configurado es menor que un PDF que ya se había aceptado (T1-533)", () => {
  /** La API vuelve a arrancar con un tope de un byte menos que ese PDF. */
  const bajarElTope = ({ tamano }: Pdf) => {
    entorno.dependencias.tamanoMaximoDeArchivo = tamano - 1;
  };
  const alertas = () => logDeError.filter((l) => String(l.msg).includes("posible manipulación del almacén"));

  it("REQ-BIE-006: con el tope ya bajado al pedir y al confirmar, el PDF legítimo sale como huérfano, sin alerta", async () => {
    const { pendiente } = await conElControlPerdido({ modo: "cortada" });
    bajarElTope(pendiente);
    const creado = await pedido(pendiente);
    expect(creado).toMatchObject({
      hallazgo: "sin-fila-que-lo-nombre",
      quedaria: "huerfana",
      encontrado: { huella: pendiente.huella },
    });
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente)).toEqual(["huerfana"]);
    expect(alertas()).toEqual([]);
  });

  it("REQ-BIE-006: si el tope se baja entre el pedido y la confirmación, se confirma lo mismo que se pidió", async () => {
    const { pendiente } = await conElControlPerdido({ modo: "cortada" });
    const { id } = await pedido(pendiente);
    bajarElTope(pendiente);
    falla(await confirmar(id), 200);
    expect(await estados(pendiente)).toEqual(["huerfana"]);
    expect(alertas()).toEqual([]);
  });

  it("REQ-BIE-006: el anterior a la primera acta asentada también sale: su contenido sigue probando que el almacén es el suyo", async () => {
    const { pendiente } = await sinNingunoSanoAntes("cortada");
    bajarElTope(pendiente);
    const creado = await pedido(pendiente);
    expect(creado.quedaria).toBe("huerfana");
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente)).toEqual(["huerfana"]);
  });

  it("REQ-BIE-006: uno más grande que el configurado y que el registrado queda huella-distinta, con su alerta al confirmar", async () => {
    const { pendiente } = await conElControlPerdido();
    const grande = new Uint8Array(pendiente.tamano + 1).fill(0x20);
    grande.set(contenidoDe("pendiente"));
    const version = await escribirDirecto(elReal().directo, pendiente.clave, grande, {
      tipo: "application/pdf",
      sha256: pendiente.huella,
    });
    bajarElTope(pendiente);
    const creado = await pedido(pendiente);
    expect(creado).toMatchObject({
      hallazgo: "tamano-distinto",
      quedaria: "huella-distinta",
      encontrado: { version, huella: null },
    });
    falla(await confirmar(creado.id), 200);
    expect(await estados(pendiente)).toEqual(["huella-distinta"]);
    expect(alertas()).toMatchObject([{ intencionId: pendiente.id, tamanoEncontrado: grande.length }]);
  });
});

describe("la huella de un PDF sin metadato y más largo que el registrado (T1-565)", () => {
  it("REQ-BIE-006: el pedido y la auditoría llevan la huella y el tamaño del archivo entero; si pasa el máximo, su tamaño y el tope, sin huella", async () => {
    const { pendiente } = await conElControlPerdido();
    const maximo = pendiente.tamano + 50;
    entorno.dependencias.tamanoMaximoDeArchivo = maximo;
    for (const [largo, entero] of [
      [maximo + 1, false],
      [maximo, true],
    ] as const) {
      const otro = new Uint8Array(largo).fill(0x20);
      otro.set(contenidoDe("pendiente"));
      const version = await escribirDirecto(elReal().directo, pendiente.clave, otro, { tipo: "application/pdf" });
      const huella = entero ? huellaDe(otro) : null;
      const creado = await pedido(pendiente);
      expect(creado).toMatchObject({
        hallazgo: "tamano-distinto",
        quedaria: "huella-distinta",
        encontrado: { version, huella },
      });
      const accion = entero ? "confirmar-cierre-de-pdf" : "rechazar-cierre-de-pdf";
      falla(entero ? await confirmar(creado.id) : await terminar(creado.id, "rechazo"), 200);
      const registros = (await auditoria()).filter((r) => r.recurso === `bienes.cierre-de-pdf/${creado.id}`);
      expect(registros.map((r) => r.accion)).toEqual(["pedir-cierre-de-pdf", accion]);
      expect(registros[0]?.despues.respuestaDelAlmacen).toEqual({
        motivo: "tamano-distinto",
        tamanoDeLaIntencion: pendiente.tamano,
        encontrado: {
          version,
          tamano: largo,
          huella,
          huellaDelMetadato: null,
          ...(entero ? {} : { topeDeLectura: maximo }),
        },
      });
    }
    expect(await estados(pendiente)).toEqual(["huella-distinta"]);
  });

  it("REQ-BIE-006: si no se termina de bajar en el plazo se cierra por su tamaño, y se confirma si después se lee entero, pero no con otro tamaño", async () => {
    const { pendiente } = await conElControlPerdido();
    const otro = new Uint8Array(pendiente.tamano + 50).fill(0x20);
    const version = await escribirDirecto(elReal().directo, pendiente.clave, otro, { tipo: "application/pdf" });
    const sinTerminar = await servirSinTerminar();
    const plazo = acortarElPlazoAlCerrar();
    const lento = (largo: number) => {
      deLaConfiguracion = { ...elReal().almacen, urlFirmada: async () => sinTerminar.url(largo) };
    };
    try {
      lento(otro.length);
      const creado = await pedido(pendiente);
      expect(creado).toMatchObject({
        hallazgo: "tamano-distinto",
        quedaria: "huella-distinta",
        encontrado: { version, huella: null },
      });
      lento(otro.length + 1);
      falla(await confirmar(creado.id), 409, "pdf-con-otro-hallazgo");
      deLaConfiguracion = elReal().almacen;
      falla(await confirmar(creado.id), 200);
      expect(await estados(pendiente)).toEqual(["huella-distinta"]);
      const registros = (await auditoria()).filter((r) => r.recurso === `bienes.cierre-de-pdf/${creado.id}`);
      const visto = { version, tamano: otro.length, huellaDelMetadato: null };
      expect(registros.map((r) => (r.despues.respuestaDelAlmacen as { encontrado: object }).encontrado)).toEqual([
        { ...visto, huella: null, lecturaIncompleta: "plazo-vencido" },
        { ...visto, huella: huellaDe(otro) },
      ]);
    } finally {
      plazo.mockRestore();
      await sinTerminar.cerrar();
    }
  });
});

describe("con el almacén equivocado no se cierra nada (T1-534)", () => {
  it("REQ-BIE-006: con la API apuntando a otro bucket no se pide ni se confirma ninguno, y no se registra ningún perdido", async () => {
    const { pendiente } = await conElControlPerdido();
    deLaConfiguracion = await otroBucket();
    falla(await pedirCierre(pendiente), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente);
    deLaConfiguracion = elReal().almacen;
    const { id } = await pedido(pendiente);
    const antes = await auditoria();
    deLaConfiguracion = await otroBucket();
    falla(await confirmar(id), 503, "almacen-sin-comprobar");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await auditoria()).toEqual(antes);
  });

  it("REQ-BIE-006: el asentado más reciente no se saltea: si se perdió, no se cierra nada", async () => {
    const { pendiente, ultimo } = await conElControlPerdido();
    await perder(ultimo);
    falla(await pedirCierre(pendiente), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente);
  });

  it("REQ-BIE-006: con el último en el bucket nuevo y los de antes en el viejo, el que falta en el nuevo no se cierra", async () => {
    await cargar("real", "anterior");
    const subido = await cargar("cortada", "subido al bucket viejo");
    await cargar("real", "posterior");
    deLaConfiguracion = await otroBucket();
    await cargar("real", "último, en el bucket nuevo");
    esperar();
    falla(await pedirCierre(subido), 503, "almacen-sin-comprobar");
    await nadaCambio(subido);
  });

  it("REQ-BIE-006: sin un asentado sano de cada lado no se cierra uno que falta", async () => {
    const primera = await cargar("caida", "antes de todos");
    const control = await cargar("real", "acta");
    await cargar("real", "último");
    await perder(control);
    esperar();
    falla(await pedirCierre(primera), 503, "almacen-sin-comprobar");
    await nadaCambio(primera);
  });

  it(`REQ-BIE-006: con más de ${MAXIMO_DE_CONTROLES_SALTEADOS} asentados seguidos perdidos de un lado no se cierra nada: es otro almacén`, async () => {
    await cargar("real", "sano");
    const perdidosSeguidos: Pdf[] = [];
    for (let n = 0; n <= MAXIMO_DE_CONTROLES_SALTEADOS; n++)
      perdidosSeguidos.push(await cargar("real", `perdido ${n}`));
    const pendiente = await cargar("caida", "pendiente");
    const huerfano = await cargar("cortada", "huérfano");
    await cargar("real", "último");
    for (const pdf of perdidosSeguidos) await perder(pdf);
    esperar();
    falla(await pedirCierre(pendiente), 503, "almacen-sin-comprobar");
    falla(await pedirCierre(huerfano), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente, huerfano);
  });

  it(`REQ-BIE-006: con ${MAXIMO_DE_CONTROLES_SALTEADOS} perdidos de un lado, justo el tope, y ninguno sano de ese lado, el huérfano se cierra`, async () => {
    const perdidosSeguidos: Pdf[] = [];
    for (let n = 0; n < MAXIMO_DE_CONTROLES_SALTEADOS; n++) perdidosSeguidos.push(await cargar("real", `perdido ${n}`));
    const huerfano = await cargar("cortada", "huérfano");
    await cargar("real", "último");
    for (const pdf of perdidosSeguidos) await perder(pdf);
    esperar();
    const { controlesSalteados } = await pedido(huerfano);
    expect(controlesSalteados.map((c) => c.intencionId)).toEqual(perdidosSeguidos.map((p) => p.id));
  });

  it("REQ-BIE-006: si el almacén no responde por el PDF, 503 sin decir más y sin escribir nada", async () => {
    const { pendiente } = await conElControlPerdido();
    consultar = async (clave) => {
      if (clave === pendiente.clave) throw new Error("credenciales secretas del almacén");
      return elReal().almacen.consultar(clave);
    };
    const respuesta = await pedirCierre(pendiente);
    falla(respuesta, 503, "almacen-sin-comprobar");
    expect(respuesta.body).not.toMatch(/secretas/);
    await nadaCambio(pendiente);
  });
});

describe("lo que confirma la segunda persona es lo que dice el pedido (T1-534)", () => {
  it("REQ-BIE-006: si al confirmar falta otro asentado y no queda uno sano de ese lado, 503: no se cierra y ese no queda registrado", async () => {
    const { anterior, control, pendiente } = await conElControlPerdido({});
    const { id } = await pedido(pendiente);
    // El anterior al que se perdió pasa a faltar también, y no hay otro antes: no se puede comprobar.
    await perder(anterior);
    falla(await confirmar(id), 503, "almacen-sin-comprobar");
    expect(await estados(pendiente, control)).toEqual(["pendiente", "asentada"]);
    // Sin uno sano de cada lado no se sabe si se perdió o si el almacén es otro: queda solo en el log.
    expect((await perdidos()).pdfs.map((p) => p.intencionId)).toEqual([control.id]);
  });

  it("REQ-BIE-006: con otro sano más allá del que ahora falta, 409 controles-distintos, y el que falta queda registrado igual", async () => {
    await cargar("real", "más anterior");
    const { anterior, control, pendiente } = await conElControlPerdido();
    const primero = await pedido(pendiente);
    await perder(anterior);
    falla(await confirmar(primero.id), 409, "controles-distintos");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await leer(`${CIERRES}/${primero.id}`)).toMatchObject({
      estado: "abierto",
      controlesSalteados: [{ intencionId: control.id }],
    });
    expect(new Set((await perdidos()).pdfs.map((p) => p.intencionId))).toEqual(new Set([control.id, anterior.id]));
    falla(await terminar(primero.id, "rechazo"), 200);
    const segundo = await pedido(pendiente);
    expect(segundo.controlesSalteados.map((c) => c.intencionId)).toEqual([anterior.id, control.id]);
    falla(await confirmar(segundo.id), 200);
    expect(await estados(pendiente)).toEqual(["fallida"]);
  });

  it("REQ-BIE-006: si el PDF aparece entre el pedido y la confirmación, 409 pdf-con-otro-hallazgo y no se cierra", async () => {
    const { pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    await elReal().almacen.subir({
      clave: pendiente.clave,
      tipo: "application/pdf",
      contenido: contenidoDe("pendiente"),
    });
    falla(await confirmar(id), 409, "pdf-con-otro-hallazgo");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await leer(`${CIERRES}/${id}`)).toMatchObject({ estado: "abierto" });
  });

  it("REQ-BIE-006: con el mismo hallazgo pero otra versión del archivo, tampoco se cierra", async () => {
    const { pendiente } = await conElControlPerdido();
    const poner = (texto: string) =>
      escribirDirecto(elReal().directo, pendiente.clave, contenidoDe(texto), { tipo: "application/pdf" });
    await poner("otra más larga 1234");
    const { id, hallazgo } = await pedido(pendiente);
    expect(hallazgo).toBe("tamano-distinto");
    await poner("otra más larga 5678");
    falla(await confirmar(id), 409, "pdf-con-otro-hallazgo");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
  });

  it("REQ-BIE-006: huérfano al pedir y tapado por una marca de borrado al confirmar: es la misma versión, pero otro hallazgo, y no se cierra", async () => {
    const { pendiente } = await conElControlPerdido({ modo: "cortada" });
    const { id, hallazgo } = await pedido(pendiente);
    expect(hallazgo).toBe("sin-fila-que-lo-nombre");
    const antes = await auditoria();
    await perder(pendiente);
    falla(await confirmar(id), 409, "pdf-con-otro-hallazgo");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await leer(`${CIERRES}/${id}`)).toMatchObject({ estado: "abierto" });
    expect(await auditoria()).toEqual(antes);
  });

  it("REQ-BIE-006: si otra operación lo deja fallido mientras se mira el almacén, 409 y no se audita un segundo cierre", async () => {
    const { pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    const antes = [await auditoria(), await eventos()];
    // Entre que se comprobó que sigue pendiente y la transacción que lo cierra: queda igual que como lo dejaría el pedido.
    consultar = async (clave) => {
      if (clave === pendiente.clave) {
        await entorno.base.pool.query(
          "update bienes.intenciones_de_pdf_del_acta set estado = 'fallida' where id = $1 and estado = 'pendiente'",
          [pendiente.id],
        );
      }
      return elReal().almacen.consultar(clave);
    };
    falla(await confirmar(id), 409, "pdf-no-pendiente");
    expect(await estados(pendiente)).toEqual(["fallida"]);
    expect(await leer(`${CIERRES}/${id}`)).toMatchObject({ estado: "abierto" });
    expect([await auditoria(), await eventos()]).toEqual(antes);
  });

  it("REQ-BIE-006: al confirmar uno tapado por una marca de borrado se alerta la posible manipulación del almacén, una vez", async () => {
    const { pendiente } = await conElControlPerdido({ modo: "cortada" });
    await perder(pendiente);
    const { id, encontrado } = await pedido(pendiente);
    const alertas = () => logDeError.filter((l) => String(l.msg).includes("posible manipulación del almacén"));
    expect(alertas()).toEqual([]);
    falla(await confirmar(id), 200);
    expect(alertas()).toMatchObject([
      { intencionId: pendiente.id, clave: pendiente.clave, versionRetenida: encontrado?.version },
    ]);
  });

  it("REQ-BIE-006: dos pedidos a la vez con un asentado perdido en común salen los dos, y cada perdido se registra una vez", async () => {
    await cargar("real", "sano");
    // Los perdidos se registran en orden de id: el que comparten los dos pedidos tiene que ir después del otro.
    let [soloDeUno, comun] = [await cargar("real", "control 0"), await cargar("real", "control 1")];
    for (let n = 2; comun.id < soloDeUno.id; n++) [soloDeUno, comun] = [comun, await cargar("real", `control ${n}`)];
    const deUno = await cargar("caida", "de uno");
    const delOtro = await cargar("caida", "del otro");
    await cargar("real", "último");
    esperar();
    // El cruce: el colega registra el común y no sigue hasta que el concesionario, que ya registró el suyo, llega al común.
    const { pool } = entorno.base;
    await pool.query(`
      create schema cruce;
      create sequence cruce.el_colega_registro;
      create sequence cruce.el_concesionario_llego;
      create function cruce.avisar() returns trigger language plpgsql security definer as $$
      begin
        perform nextval('cruce.el_concesionario_llego');
        return new;
      end $$;
      create function cruce.esperar() returns trigger language plpgsql security definer as $$
      begin
        perform nextval('cruce.el_colega_registro');
        for i in 1..2000 loop
          if (select is_called from cruce.el_concesionario_llego) then return null; end if;
          perform pg_sleep(0.01);
        end loop;
        raise exception 'El otro pedido no llegó';
      end $$;
      create trigger cruce_avisar before insert on bienes.pdfs_asentados_perdidos for each row
        when (new.registrada_por = 'usuario:u-concesionario' and new.intencion_id = '${comun.id}')
        execute function cruce.avisar();
      create trigger cruce_esperar after insert on bienes.pdfs_asentados_perdidos for each row
        when (new.registrada_por = 'usuario:u-colega') execute function cruce.esperar()`);
    await perder(comun);
    const delColega = pedirCierre(delOtro, USUARIOS.colega);
    await expect
      .poll(async () => (await pool.query("select is_called from cruce.el_colega_registro")).rows, { timeout: 15_000 })
      .toEqual([{ is_called: true }]);
    await perder(soloDeUno);
    const respuestas = await Promise.all([pedirCierre(deUno), delColega]);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(respuestas.map((r) => r.json<Pedido>().controlesSalteados.map((c) => c.intencionId))).toEqual([
      [soloDeUno.id, comun.id],
      [comun.id],
    ]);
    const registrados = (await auditoria()).filter((r) => r.accion === "registrar-pdf-asentado-perdido");
    expect(registrados.map((r) => [r.actor, r.despues.intencionId])).toEqual([
      ["usuario:u-colega", comun.id],
      ["usuario:u-concesionario", soloDeUno.id],
    ]);
    expect((await eventos()).filter((e) => e.tipo === "bienes.pdf-asentado-perdido")).toHaveLength(2);
  });

  it("REQ-BIE-006: dos pedidos a la vez que saltean los mismos asentados en orden inverso no se traban entre sí: 201 los dos (T1-536)", async () => {
    await cargar("real", "primero");
    const elQueLoPrecede = await cargar("real", "perdido 0");
    const deAntes = await cargar("caida", "de antes");
    const perdidos = [elQueLoPrecede, await cargar("real", "perdido 1"), await cargar("real", "perdido 2")];
    // El de antes los encuentra en este orden (su control, y después hacia adelante), y el de después, en el inverso.
    const deDespues = await cargar("caida", "de después");
    await cargar("real", "último");
    for (const perdido of perdidos) await perder(perdido);
    esperar();
    await cruzarRegistros(entorno.base.pool, "pdfs_asentados_perdidos");
    const respuestas = await Promise.all([pedirCierre(deAntes), pedirCierre(deDespues, USUARIOS.colega)]);
    expect(respuestas.map((r) => [r.statusCode, r.statusCode === 201 ? "" : r.body])).toEqual([
      [201, ""],
      [201, ""],
    ]);
    const ids = perdidos.map((p) => p.id).sort();
    const registrados = (await auditoria()).filter((r) => r.accion === "registrar-pdf-asentado-perdido");
    expect(registrados.map((r) => r.despues.intencionId).sort()).toEqual(ids);
    expect((await eventos()).filter((e) => e.tipo === "bienes.pdf-asentado-perdido")).toHaveLength(3);
  });

  it("REQ-BIE-006: dos confirmaciones a la vez cierran una sola, y la otra recibe 409", async () => {
    const { pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    const respuestas = await Promise.all([confirmar(id), confirmar(id, USUARIOS.reservado)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await auditoria()).filter((r) => r.accion === "cerrar-pdf-pendiente")).toHaveLength(1);
  });

  it("REQ-BIE-006: dos pedidos a la vez del mismo PDF: queda uno solo", async () => {
    const { pendiente } = await conElControlPerdido();
    const respuestas = await Promise.all([pedirCierre(pendiente), pedirCierre(pendiente, USUARIOS.colega)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const rechazada = respuestas.find((r) => r.statusCode === 409) as Respuesta;
    falla(rechazada, 409, "pdf-con-pedido-abierto");
  });

  it("REQ-BIE-006: mientras otra operación tiene tomado el PDF, 409 pdf-ocupado y no queda nada a medias", async () => {
    const { pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select 1 from bienes.intenciones_de_pdf_del_acta where id = $1 for update", [pendiente.id]);
      falla(await confirmar(id), 409, "pdf-ocupado");
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    falla(await confirmar(id), 200);
  });
});

describe("qué se puede pedir y cómo termina un pedido (T1-534)", () => {
  it("REQ-BIE-006: el motivo es obligatorio para pedir, rechazar y retirar, hasta 1000 caracteres", async () => {
    const { pendiente } = await conElControlPerdido();
    for (const motivo of [null, "", "  \n", "x".repeat(1001), "con un nulo \u0000 adentro"]) {
      falla(await pedirCierre(pendiente, USUARIOS.concesionario, motivo), 422, "cierre-incompleto");
    }
    await nadaCambio(pendiente);
    const { id } = await pedido(pendiente);
    falla(await terminar(id, "rechazo", USUARIOS.colega, null), 422, "cierre-incompleto");
    falla(await terminar(id, "retiro", USUARIOS.concesionario, " "), 422, "cierre-incompleto");
    expect(await leer(`${CIERRES}/${id}`)).toMatchObject({ estado: "abierto" });
  });

  it("REQ-BIE-006: no se pide uno que puede tener la carga en curso, uno que ya no está pendiente ni uno con otro pedido abierto", async () => {
    const sano = await cargar("real", "sano");
    const pendiente = await cargar("caida", "pendiente");
    await cargar("real", "último");
    falla(await pedirCierre(pendiente), 409, "pdf-con-carga-en-curso");
    falla(await pedirCierre(sano), 409, "pdf-no-pendiente");
    expect(await leer(SIN_CONCILIAR)).toEqual({ pdfs: [], siguiente: null });
    esperar();
    const { id, controlesSalteados } = await pedido(pendiente);
    expect(controlesSalteados).toEqual([]);
    falla(await pedirCierre(pendiente, USUARIOS.colega), 409, "pdf-con-pedido-abierto");
    // La conciliación lo puede resolver con el pedido abierto: ya no se confirma, pero se puede soltar.
    expect((await conciliar()).fallidas).toEqual([pendiente.id]);
    falla(await confirmar(id), 409, "pdf-no-pendiente");
    falla(await terminar(id, "rechazo"), 200);
  });

  it("REQ-BIE-006: responde una sola vez otra persona, retira solo quien pidió, y después el PDF se puede volver a pedir", async () => {
    const { pendiente } = await conElControlPerdido();
    const primero = await pedido(pendiente);
    falla(await terminar(primero.id, "rechazo", USUARIOS.concesionario), 403, "separacion-de-funciones");
    falla(await terminar(primero.id, "retiro", USUARIOS.colega), 403, "no-es-quien-pidio");
    falla(await terminar(primero.id, "rechazo"), 200);
    falla(await confirmar(primero.id), 409, "cierre-ya-respondido");
    falla(await terminar(primero.id, "retiro"), 409, "cierre-ya-respondido");
    const segundo = await pedido(pendiente);
    falla(await terminar(segundo.id, "retiro"), 200);
    falla(await confirmar(segundo.id), 409, "cierre-retirado");
    const { cierres } = await leer<{ cierres: Pedido[] }>(`${CIERRES}?estado=retirado`);
    expect(cierres.map((c) => c.id)).toEqual([segundo.id]);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
  });

  it("REQ-BIE-006: la base también impide que lo confirme o lo rechace quien pidió, y que lo retire otra persona", async () => {
    const { pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    const { poolApp } = entorno.base;
    const responder = (estado: string, quien: string, motivo: string | null) =>
      poolApp.query(
        `update bienes.pedidos_de_cierre_de_pdf set estado = $2, respondido_por = $3, respondido_en = now(),
           motivo_de_la_respuesta = $4 where id = $1`,
        [id, estado, quien, motivo],
      );
    const cliente = await poolApp.connect();
    try {
      await cliente.query("begin");
      await cliente.query("update bienes.intenciones_de_pdf_del_acta set estado = 'fallida' where id = $1", [
        pendiente.id,
      ]);
      await expect(
        cliente.query(
          `update bienes.pedidos_de_cierre_de_pdf set estado = 'confirmado', respondido_por = 'usuario:u-concesionario',
             respondido_en = now() where id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({ constraint: "responde_otra_persona" });
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    await expect(responder("rechazado", "usuario:u-concesionario", "No")).rejects.toMatchObject({
      constraint: "responde_otra_persona",
    });
    await expect(responder("retirado", "usuario:u-colega", "No")).rejects.toMatchObject({
      constraint: "retira_quien_pidio",
    });
    // El tamaño es de un archivo que está, y no es negativo (T1-565). Otro pedido igual, con lo encontrado cambiado.
    const conTamano = (version: string | null, tamano: number) =>
      poolApp.query(
        `insert into bienes.pedidos_de_cierre_de_pdf (id, intencion_id, empresa_id, linea, motivo, hallazgo, quedaria,
           version_encontrada, tamano_encontrado, pedido_por, pedido_en)
         select 'cpd_00000000-0000-4000-8000-000000000001', intencion_id, empresa_id, linea, motivo, $2, $3, $4, $5, pedido_por, pedido_en
           from bienes.pedidos_de_cierre_de_pdf where id = $1`,
        [id, ...(version ? ["tamano-distinto", "huella-distinta"] : ["archivo-ausente", "fallida"]), version, tamano],
      );
    await expect(conTamano(null, 10)).rejects.toMatchObject({ constraint: "tamano_de_lo_encontrado" });
    await expect(conTamano("v1", -1)).rejects.toMatchObject({
      constraint: "pedidos_de_cierre_de_pdf_tamano_encontrado_check",
    });
    // Confirmado sin cerrar el PDF, tampoco.
    await expect(responder("confirmado", "usuario:u-colega", null)).rejects.toMatchObject({ code: "23514" });
  });
});

describe("quién lo ve y qué se ve de otra empresa (T1-534; contrato 7.2.10.2)", () => {
  it("REQ-BIE-006: el perdido de otra empresa se cuenta sin sus ids, y ella lo ve en su lista sin saber quién pidió ni qué", async () => {
    const { control, pendiente } = await conElControlPerdido({ delControl: { usuario: USUARIOS.otraEmpresa } });
    const respuesta = await pedirCierre(pendiente);
    falla(respuesta, 201);
    const creado = respuesta.json<Pedido>();
    expect(creado.controlesSalteados).toEqual([
      {
        intencionId: null,
        inventarioId: null,
        documentoId: null,
        hallazgo: "archivo-ausente",
        subidaEn: control.subidaEn,
      },
    ]);
    const confirmado = await confirmar(creado.id);
    falla(confirmado, 200);
    for (const cuerpo of [respuesta.body, confirmado.body]) {
      expect(cuerpo).not.toContain(control.id);
      expect(cuerpo).not.toContain(control.documentoId);
      expect(cuerpo).not.toContain("otra-concesionaria");
    }
    expect((await perdidos()).pdfs).toEqual([]);
    const deLaOtra = await perdidos(USUARIOS.otraEmpresa);
    expect(deLaOtra.pdfs.map((p) => p.intencionId)).toEqual([control.id]);
    // El registro de la pérdida es de la otra empresa: no nombra el pedido ni el PDF por los que se supo.
    const registro = (await auditoria()).find((r) => r.accion === "registrar-pdf-asentado-perdido");
    const evento = (await eventos()).find((e) => e.tipo === "bienes.pdf-asentado-perdido");
    expect(evento?.datos).toEqual({
      intencionId: control.id,
      inventarioId: control.inventarioId,
      tipo: "acta",
      documentoId: control.documentoId,
      empresaId: "otra-concesionaria",
      linea: "belgrano",
      hallazgo: "archivo-ausente",
      en: expect.any(String),
    });
    const deLaPerdida = JSON.stringify([registro?.despues, evento, deLaOtra]);
    for (const ajeno of [creado.id, pendiente.id, "u-concesionario"]) expect(deLaPerdida).not.toContain(ajeno);
  });

  it("REQ-BIE-006: solo el concesionario, de su empresa y con la línea en su alcance: 403 o 404, y en las listas no está", async () => {
    const { control, pendiente } = await conElControlPerdido();
    const { id } = await pedido(pendiente);
    for (const usuario of [USUARIOS.cnrt, USUARIOS.subcontratistaC3, USUARIOS.operadorDeLaConcesionaria]) {
      falla(await pedirCierre(pendiente, usuario), 403);
      falla(await confirmar(id, usuario), 403);
      falla(await terminar(id, "rechazo", usuario), 403);
      falla(await terminar(id, "retiro", usuario), 403);
      for (const url of [CIERRES, `${CIERRES}/${id}`, PERDIDOS, SIN_CONCILIAR]) {
        falla(await pedir(usuario, "GET", url), 403);
      }
    }
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.soloUrquiza]) {
      falla(await pedirCierre(pendiente, usuario), 404);
      falla(await confirmar(id, usuario), 404);
      falla(await terminar(id, "rechazo", usuario), 404);
      falla(await pedir(usuario, "GET", `${CIERRES}/${id}`), 404);
      expect(await leer(CIERRES, usuario)).toEqual({ cierres: [], siguiente: null });
      expect(await leer(PERDIDOS, usuario)).toEqual({ pdfs: [], siguiente: null });
      expect(await leer(SIN_CONCILIAR, usuario)).toEqual({ pdfs: [], siguiente: null });
    }
    // Alcance sobre la empresa no alcanza: el pedido es de la empresa del usuario (contrato 7.2.10.2).
    const conLasDos: Usuario = {
      ...USUARIOS.otraEmpresa,
      alcance: { ...USUARIOS.otraEmpresa.alcance, empresas: ["otra-concesionaria", "concesionaria"] },
    };
    falla(await confirmar(id, conLasDos), 404);
    expect(await leer(CIERRES, conLasDos)).toEqual({ cierres: [], siguiente: null });
    expect(await leer(PERDIDOS, conLasDos)).toEqual({ pdfs: [], siguiente: null });
    expect(await leer(SIN_CONCILIAR, conLasDos)).toEqual({ pdfs: [], siguiente: null });
    expect(await estados(pendiente, control)).toEqual(["pendiente", "asentada"]);
    expect((await entorno.app.inject({ method: "GET", url: CIERRES })).statusCode).toBe(401);
    falla(await pedir(USUARIOS.colega, "GET", `${CIERRES}/cpd_no-existe`), 404);
  });
});

describe("los listados (T1-534)", () => {
  it("REQ-BIE-006: los tres se paginan por id y filtran por línea", async () => {
    const deBelgrano: Pdf[] = [];
    const deUrquiza: Pdf[] = [];
    await cargar("real", "primero");
    const perdidosDeBelgrano = [await cargar("real", "p 1"), await cargar("real", "p 2")];
    for (let n = 0; n < 2; n++) {
      deBelgrano.push(await cargar("caida", `b ${n}`));
      deUrquiza.push(await cargar("caida", `u ${n}`, { linea: "urquiza" }));
    }
    await cargar("real", "último");
    for (const pdf of perdidosDeBelgrano) await perder(pdf);
    esperar();
    const cierres: string[] = [];
    for (const pdf of [...deBelgrano, ...deUrquiza]) cierres.push((await pedido(pdf)).id);
    const todas = async (url: string, campo: string, id: string, extra = "") => {
      const vistos: string[] = [];
      let despuesDe = "";
      for (;;) {
        const pagina = await leer<Record<string, Record<string, string>[]> & { siguiente: string | null }>(
          `${url}?limite=1${extra}${despuesDe}`,
        );
        const filas = pagina[campo] as Record<string, string>[];
        expect(filas.length).toBeLessThanOrEqual(1);
        vistos.push(...filas.map((f) => String(f[id])));
        if (pagina.siguiente === null) return vistos;
        expect(pagina.siguiente).toBe(vistos.at(-1));
        despuesDe = `&despuesDe=${pagina.siguiente}`;
      }
    };
    const ids = (pdfs: Pdf[]) => pdfs.map((p) => p.id).sort();
    expect(await todas(SIN_CONCILIAR, "pdfs", "intencionId")).toEqual(ids([...deBelgrano, ...deUrquiza]));
    expect(await todas(SIN_CONCILIAR, "pdfs", "intencionId", "&linea=urquiza")).toEqual(ids(deUrquiza));
    expect(await todas(PERDIDOS, "pdfs", "intencionId")).toEqual(ids(perdidosDeBelgrano));
    expect(await todas(PERDIDOS, "pdfs", "intencionId", "&linea=urquiza")).toEqual([]);
    expect(await todas(CIERRES, "cierres", "id")).toEqual([...cierres].sort());
    expect(await todas(CIERRES, "cierres", "id", "&linea=belgrano")).toEqual(cierres.slice(0, 2).sort());
  });

  /** Con `sinRetencion`, el almacén contesta que el control está con su versión y sin COMPLIANCE. */
  async function conHallazgos(...orden: ("archivo-ausente" | "sin-retencion-compliance")[]) {
    const { anterior, control, pendiente } = await conElControlPerdido();
    const { rows } = await entorno.base.pool.query<{ version: string }>(
      "select constancia_version as version from bienes.comunicaciones_de_la_huella where id = $1",
      [control.documentoId],
    );
    const desde: string[] = [];
    for (const hallazgo of orden) {
      entorno.reloj.avanzar(60_000);
      desde.push(entorno.reloj.ahora().toISOString());
      consultar =
        hallazgo === "archivo-ausente"
          ? null
          : async (clave) => {
              const visto = await elReal().almacen.consultar(clave === control.clave ? anterior.clave : clave);
              return visto && clave === control.clave
                ? { ...visto, version: String(rows[0]?.version), modoBloqueo: null }
                : visto;
            };
      falla(await terminar((await pedido(pendiente)).id, "rechazo"), 200);
    }
    return { control, desde };
  }

  it("REQ-BIE-006: si el que estaba sin la retención después no está, la lista muestra que falta; repetir uno ya registrado no la cambia", async () => {
    const { control, desde } = await conHallazgos(
      "sin-retencion-compliance",
      "archivo-ausente",
      "sin-retencion-compliance",
    );
    expect((await perdidos()).pdfs).toMatchObject([
      { intencionId: control.id, hallazgo: "archivo-ausente", perdidoDesde: desde[1] },
    ]);
    expect((await auditoria()).filter((r) => r.accion === "registrar-pdf-asentado-perdido")).toHaveLength(2);
  });

  it("REQ-BIE-006: y al revés, si el que no estaba aparece sin la retención, muestra ese hallazgo, que es el último nuevo", async () => {
    const { control, desde } = await conHallazgos("archivo-ausente", "sin-retencion-compliance", "archivo-ausente");
    expect((await perdidos()).pdfs).toMatchObject([
      { intencionId: control.id, hallazgo: "sin-retencion-compliance", perdidoDesde: desde[1] },
    ]);
  });
});

describe("lo que promete el OpenAPI (T1-534)", () => {
  it("REQ-BIE-006: la confirmación avisa que un solo salteado ya es señal de otro almacén, que ninguno no lo descarta y qué queda registrado", async () => {
    const { paths } = entorno.app.swagger() as {
      paths: Record<string, { post?: { description?: string; responses?: Record<string, { description: string }> } }>;
    };
    const confirmacion = paths[`${CIERRES}/{id}/confirmacion`]?.post;
    expect(confirmacion?.description).toMatch(/Uno solo alcanza para sospechar/);
    expect(confirmacion?.description).toMatch(/vacía no descarta otro almacén/);
    expect(confirmacion?.description).toMatch(/Ningún archivo del almacén se borra/);
    expect(confirmacion?.responses?.["409"]?.description).toMatch(/pdf-con-otro-hallazgo/);
    expect(confirmacion?.responses?.["409"]?.description).toMatch(/controles-distintos/);
    expect(paths[CIERRES]?.post?.responses?.["422"]?.description).toMatch(/sigue pendiente/);
  });
});
