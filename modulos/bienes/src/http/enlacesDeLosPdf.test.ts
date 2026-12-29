// Leer el inventario inicial o un reclamo no dice dónde está guardado cada PDF, y el documento lo entrega la API, con la
// sesión de siempre (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2 y 9.6.7; Ley 25.326, arts. 4 y 9), contra
// PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006: sin mocks), con `fastify.inject` y la conexión crm_app.
// El archivo conserva el nombre con que se creó: renombrar un test cuenta como borrarlo.
import { configuracionDesdeEntorno, crearAlmacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { escribirDirecto } from "../s3Directo.test-utils.ts";

const INVENTARIOS = "/bienes/inventarios-iniciales";
const RECLAMOS = "/bienes/reclamos";
const NO_EXISTE = "00000000-0000-4000-8000-000000000000";
/** El documento de quien firmó: se carga con la constancia y figura en el PDF del acta (T1-499, Ley 25.326). */
const DNI = "DNI 20.123.456";
const TEXTO_DEL_ACTA = `Acta de TdP firmada por ${DNI}`;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let bucket: string;
/** Todo lo que la app escribió en el log, con los errores enteros: más de lo que escribe `apps/api`, que los resume. */
const log: string[] = [];

/** Un documento con PDF: dónde está guardado, qué dice y las rutas que lo leen. */
type Documento = {
  nombre: "acta" | "constancia del inventario" | "constatacion" | "constancia del reclamo";
  id: string;
  texto: string;
  ruta: string;
  recurso: string;
  clave: string;
  version: string;
  huella: string;
};
const documentos: Documento[] = [];
let inventarioId: string;
let reclamoId: string;
/** Lo que respondieron las rutas que cargan cada PDF. */
const altas: string[] = [];

const pdf = (texto: string) => Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`);
const comoPdf = (texto: string) => ({ tipo: "application/pdf", contenido: pdf(texto).toString("base64") });

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
}

async function crear(url: string, cuerpo?: object, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  altas.push(respuesta.body);
  return respuesta.json();
}

async function anotar(documento: Omit<Documento, "clave" | "version" | "huella">) {
  const { clave, version, huella } = await pdfGuardado(entorno.dbAdmin, documento.id);
  documentos.push({ ...documento, clave, version, huella });
}

/** Los registros de la auditoría de los PDF entregados sobre un recurso, del más viejo al más nuevo. */
async function descargasAuditadas(recurso: string) {
  const { rows } = await sql<{ actor: string; despues: Record<string, unknown> }>`
    select actor, despues from auditoria.registro
     where accion = 'descargar-pdf' and recurso = ${recurso} order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

/** Busca en el texto entero de la respuesta, no campo por campo. */
function sinDondeEsta(cuerpo: string, de: string) {
  expect(cuerpo, de).not.toContain(bucket);
  expect(cuerpo, de).not.toMatch(/"(clave|bucket)":"/);
  expect(cuerpo, de).not.toContain(new URL((real as NonNullable<typeof real>).directo.endpoint).host);
  expect(cuerpo, de).not.toContain("X-Amz");
  for (const { clave, version } of documentos) {
    expect(cuerpo, de).not.toContain(clave);
    expect(cuerpo, de).not.toContain(version);
  }
}

type Respuesta = Awaited<ReturnType<typeof pedir>>;

/** Un rechazo: ni un byte de un PDF, ni dónde está guardado, en el cuerpo, en los encabezados ni en el log. */
function sinEntregar(respuesta: Respuesta, estado: number, de: string) {
  expect(respuesta.statusCode, `${de}: ${respuesta.body}`).toBe(estado);
  expect(respuesta.headers["content-type"], de).toContain("application/problem+json");
  expect(respuesta.headers["content-disposition"], de).toBeUndefined();
  expect(respuesta.body, de).not.toContain("%PDF");
  sinDondeEsta(respuesta.body, de);
  sinDondeEsta(JSON.stringify(respuesta.headers), de);
  sinDondeEsta(log.join(""), de);
}

/** Reescribe la fila de la constatación salteando sus triggers, como quien tiene la dueña de la base. */
async function reescribirLaConstatacion(
  columna: "archivo_clave" | "archivo_version" | "archivo_huella",
  valor: string,
) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(`update bienes.constataciones_de_reclamo set ${columna} = $1 where id = $2`, [
      valor,
      documentoDe("constatacion").id,
    ]);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

/** Pide un PDF que no se puede entregar: el error, y ningún registro que diga que se entregó. */
async function noSeEntrega(documento: Documento, estado: number, codigo: string) {
  const antes = await descargasAuditadas(documento.recurso);
  const respuesta = await pedir(USUARIOS.concesionario, "GET", documento.ruta);
  sinEntregar(respuesta, estado, documento.nombre);
  expect(respuesta.json()).toMatchObject({ codigo });
  expect(respuesta.headers["cache-control"]).toBe("no-store");
  expect(await descargasAuditadas(documento.recurso)).toEqual(antes);
  return respuesta;
}

const documentoDe = (nombre: Documento["nombre"]) => documentos.find((d) => d.nombre === nombre) as Documento;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  bucket = real.directo.bucket;
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    almacen: real.almacen,
    logger: { level: "trace", stream: { write: (linea: string) => void log.push(linea) } },
    alFallar: (error, delPedido) =>
      delPedido.error({ err: error, causa: error instanceof Error ? error.cause : null }, "solicitud rechazada"),
  });

  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    estado: "regular",
  });
  await crear("/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await crear(
    "/bienes/informes-conjuntos",
    { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
    USUARIOS.reservado,
  );
  inventarioId = (
    await congelarPorHttp(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
    })
  ).id;

  const delInventario = `bienes.inventario-inicial/${inventarioId}`;
  const acta = await crear(`${INVENTARIOS}/${inventarioId}/acta`, {
    archivo: comoPdf(TEXTO_DEL_ACTA),
    constancias: ["concesionario", "concedente", "bcyl"].map((parte) => ({
      parte,
      representante: `Representante de ${parte}`,
      cargo: "Apoderado",
      fecha: "2027-03-10",
      documento: DNI,
    })),
  });
  await anotar({
    nombre: "acta",
    id: acta.id,
    texto: TEXTO_DEL_ACTA,
    ruta: `${INVENTARIOS}/${inventarioId}/acta/pdf`,
    recurso: delInventario,
  });
  const comunicacion = (texto: string) => ({
    medio: "nota_con_cargo",
    destinatarios: ["cnrt"],
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: comoPdf(texto),
  });
  const delActa = await crear(`${INVENTARIOS}/${inventarioId}/comunicaciones`, comunicacion("Nota del inventario"));
  await anotar({
    nombre: "constancia del inventario",
    id: delActa.id,
    texto: "Nota del inventario",
    ruta: `${INVENTARIOS}/${inventarioId}/comunicaciones/${delActa.id}/pdf`,
    recurso: delInventario,
  });

  reclamoId = (
    await crear(RECLAMOS, {
      bienId: bien.id,
      fecha: "2027-03-12",
      referencia: "Nota CNRT GI 12/2027",
      descripcion: "Durmientes en mal estado en el andén",
    })
  ).id;
  const delReclamo = `bienes.reclamo/${reclamoId}`;
  const { constatacion } = await crear(`${RECLAMOS}/${reclamoId}/constatacion`, {
    estadoConstatado: "regular",
    constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
    fechaDeConstatacion: "2027-03-12",
    archivo: comoPdf("Acta de constatación"),
  });
  await anotar({
    nombre: "constatacion",
    id: constatacion.id,
    texto: "Acta de constatación",
    ruta: `${RECLAMOS}/${reclamoId}/constatacion/pdf`,
    recurso: delReclamo,
  });
  const deLaConstatacion = await crear(
    `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones`,
    comunicacion("Nota del reclamo"),
  );
  await anotar({
    nombre: "constancia del reclamo",
    id: deLaConstatacion.id,
    texto: "Nota del reclamo",
    ruta: `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/${deLaConstatacion.id}/pdf`,
    recurso: delReclamo,
  });
  // La confirmación responde el reclamo entero, con su acta y sus comunicaciones.
  await crear(`${RECLAMOS}/${reclamoId}/constatacion/confirmacion`, undefined, USUARIOS.colega);
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

/** Los roles que leen, y qué ve cada uno: el inventario es de la línea entera y el subcontratista C-3 tiene un ramal. */
const LECTORES = [
  ["cnrt", USUARIOS.cnrt, true],
  ["concesionario", USUARIOS.concesionario, true],
  ["operador", USUARIOS.operadorDeLaConcesionaria, true],
  ["subcontratista", USUARIOS.subcontratistaC3, false],
  ["subcontratista con la línea entera", USUARIOS.contratista, true],
] as const;

const CONSTANCIAS: readonly Documento["nombre"][] = ["constancia del inventario", "constancia del reclamo"];
const ACTAS: readonly Documento["nombre"][] = ["acta", "constatacion"];

/**
 * Qué baja cada uno (Ley 25.326, arts. 4, 5, 9 y 11; contrato 5.4.2, 7.2.10.2 y 9.6.7): el concesionario de la empresa, los
 * cuatro; la CNRT, las dos actas y no las constancias de envío, que pueden nombrar a personas de cualquier destinatario.
 */
const DESCARGAN = [
  ["concesionario", USUARIOS.concesionario, [...ACTAS, ...CONSTANCIAS]],
  ["cnrt", USUARIOS.cnrt, ACTAS],
] as const satisfies readonly (readonly [string, Usuario, readonly Documento["nombre"][]])[];

/** Leen el registro y no bajan ninguno de sus PDF, tampoco combinando roles (Ley 25.326; contrato 7.2.10.2). */
const SIN_LOS_PDF: readonly (readonly [string, Usuario, boolean])[] = [
  ["operador de la concesionaria", USUARIOS.operadorDeLaConcesionaria, true],
  ["operador de otra empresa", USUARIOS.operador, true],
  ["subcontratista con la línea entera", USUARIOS.contratista, true],
  ["subcontratista de un ramal", USUARIOS.subcontratistaC3, false],
  ["concesionario de otra empresa con alcance sobre esta", { ...USUARIOS.colega, empresa: "otra-concesionaria" }, true],
  ["cnrt combinado con operador", { ...USUARIOS.cnrt, roles: ["cnrt", "operador"] }, true],
  ["cnrt combinado con subcontratista", { ...USUARIOS.cnrt, roles: ["cnrt", "subcontratista"] }, true],
];

/** El concesionario no se combina con estos roles: con los dos no pasa la entrada de ninguna ruta (contrato 7.2.10.2). */
const MAL_COMBINADOS: readonly (readonly [string, Usuario])[] = [
  ["operador", { ...USUARIOS.colega, roles: ["concesionario", "operador"] }],
  ["subcontratista", { ...USUARIOS.colega, roles: ["concesionario", "subcontratista"] }],
  ["cnrt", { ...USUARIOS.colega, roles: ["concesionario", "cnrt"] }],
];

describe("la lectura del inventario y del reclamo no dice dónde está guardado cada PDF", () => {
  it.each(LECTORES)(
    "REQ-BIE-007: el rol %s lee el inventario y el reclamo sin la clave, la versión ni el bucket de ningún PDF, con su huella y su tamaño",
    async (rol, usuario, veElInventario) => {
      const inventario = await pedir(usuario, "GET", `${INVENTARIOS}/${inventarioId}`);
      expect(inventario.statusCode, inventario.body).toBe(veElInventario ? 200 : 404);
      const reclamo = await pedir(usuario, "GET", `${RECLAMOS}/${reclamoId}`);
      expect(reclamo.statusCode, reclamo.body).toBe(200);
      const inventarios = await pedir(usuario, "GET", INVENTARIOS);
      const reclamos = await pedir(usuario, "GET", RECLAMOS);
      expect(reclamos.json().reclamos).toHaveLength(1);
      for (const respuesta of [inventario, reclamo, inventarios, reclamos]) {
        sinDondeEsta(respuesta.body, rol);
        sinDondeEsta(JSON.stringify(respuesta.headers), rol);
        // T1-499: del documento de quien firmó sale solo el id.
        expect(respuesta.body, rol).not.toContain(DNI);
      }

      const archivo = (texto: string) => ({
        huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        tamano: pdf(texto).length,
      });
      const { constatacion } = reclamo.json();
      expect(constatacion.archivo).toEqual(archivo("Acta de constatación"));
      expect(constatacion.comunicaciones[0].constanciaDeEnvio).toEqual(archivo("Nota del reclamo"));
      // Quien no baja la constancia igual ve que la comunicación existe, con su fecha y su huella (contrato 9.6.7).
      expect(constatacion.comunicaciones[0]).toMatchObject({ fechaDeEnvio: "2027-03-12", medio: "nota_con_cargo" });
      expect(reclamos.json().reclamos[0].constatacion).toEqual(constatacion);
      if (veElInventario) {
        const { acta, comunicaciones } = inventario.json();
        expect(acta.archivo).toEqual(archivo(TEXTO_DEL_ACTA));
        expect(comunicaciones[0].constanciaDeEnvio).toEqual(archivo("Nota del inventario"));
        expect(comunicaciones[0]).toMatchObject({ fechaDeEnvio: "2027-03-12", medio: "nota_con_cargo" });
      }
    },
  );

  it("REQ-BIE-007: tampoco lo dicen las respuestas de cargar el acta, la constatación, la confirmación y las comunicaciones", () => {
    expect(documentos).toHaveLength(4);
    expect(altas.length).toBeGreaterThanOrEqual(9);
    for (const cuerpo of altas) sinDondeEsta(cuerpo, cuerpo.slice(0, 80));
  });
});

/** El nombre con que se guarda cada uno: fijo, sin datos de personas ni el id. */
const NOMBRE_DEL_ARCHIVO: Record<Documento["nombre"], string> = {
  acta: "acta-del-inventario-inicial.pdf",
  constatacion: "acta-de-constatacion.pdf",
  "constancia del inventario": "constancia-de-envio.pdf",
  "constancia del reclamo": "constancia-de-envio.pdf",
};

describe("la descarga de cada PDF, por la API", () => {
  it.each(DESCARGAN)(
    "REQ-BIE-007: el rol %s baja byte por byte lo que se subió, solo de los documentos que le tocan, y cada entrega queda en la auditoría",
    async (_, usuario, suyos) => {
      for (const documento of documentos) {
        const { nombre, id, texto, ruta, recurso, huella } = documento;
        const antes = await descargasAuditadas(recurso);
        const respuesta = await pedir(usuario, "GET", ruta);
        if (!suyos.some((suyo) => suyo === nombre)) {
          sinEntregar(respuesta, 403, nombre);
          expect(await descargasAuditadas(recurso), nombre).toEqual(antes);
          continue;
        }
        expect(respuesta.statusCode, nombre).toBe(200);
        expect(respuesta.rawPayload.equals(pdf(texto)), nombre).toBe(true);
        expect(respuesta.headers).toMatchObject({
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="${NOMBRE_DEL_ARCHIVO[nombre]}"`,
          "content-length": String(pdf(texto).length),
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
        sinDondeEsta(respuesta.body, nombre);
        sinDondeEsta(JSON.stringify(respuesta.headers), nombre);

        const auditadas = await descargasAuditadas(recurso);
        expect(auditadas, nombre).toHaveLength(antes.length + 1);
        // Que el usuario lo recibió no se puede saber: dice que lo entregó la API.
        expect(auditadas.at(-1)).toEqual({
          actor: `usuario:${usuario.id}`,
          despues: {
            documento: nombre.startsWith("constancia") ? "constancia-de-envio" : nombre,
            documentoId: id,
            huella,
            entrega: "entregado por la API",
          },
        });
        sinDondeEsta(JSON.stringify(auditadas), nombre);
      }
      sinDondeEsta(log.join(""), usuario.id);
    },
  );

  it.each(SIN_LOS_PDF)(
    "REQ-BIE-006 y REQ-BIE-007: %s lee el registro y no baja ningún PDF, que muestra el documento de quien firmó",
    async (_, usuario, veElInventario) => {
      for (const { nombre, ruta, recurso } of documentos) {
        const antes = await descargasAuditadas(recurso);
        const visible = veElInventario || !ruta.startsWith(INVENTARIOS);
        const [registro = ""] = ruta.split(/\/(?:acta|constatacion|comunicaciones)\//);
        expect((await pedir(usuario, "GET", registro)).statusCode, nombre).toBe(visible ? 200 : 404);
        sinEntregar(await pedir(usuario, "GET", ruta), visible ? 403 : 404, nombre);
        expect(await descargasAuditadas(recurso), nombre).toHaveLength(antes.length);
      }
      // El 403 es el mismo si el documento no existe: no dice qué hay cargado.
      const inexistente = `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/chr_${NO_EXISTE}/pdf`;
      expect((await pedir(usuario, "GET", inexistente)).statusCode).toBe(403);
    },
  );

  it.each(MAL_COMBINADOS)(
    "REQ-BIE-007: el concesionario combinado con %s no baja ningún PDF ni deja un registro de entrega",
    async (_, usuario) => {
      for (const { nombre, ruta, recurso } of documentos) {
        const antes = await descargasAuditadas(recurso);
        sinEntregar(await pedir(usuario, "GET", ruta), 403, nombre);
        expect(await descargasAuditadas(recurso), nombre).toEqual(antes);
      }
    },
  );

  it("REQ-BIE-007: fuera del alcance, sin un rol que lea o con un documento de otro registro no hay PDF ni registro en la auditoría", async () => {
    const recursos = [...new Set(documentos.map((d) => d.recurso))];
    const cuantos = async () => (await Promise.all(recursos.map(descargasAuditadas))).flat().length;
    const antes = await cuantos();
    const rechazado = async (usuario: Usuario, url: string, estado: number) => {
      sinEntregar(await pedir(usuario, "GET", url), estado, `${usuario.id} ${url}`);
    };
    for (const { ruta } of documentos) {
      await rechazado(USUARIOS.otraEmpresa, ruta, 404);
      await rechazado(USUARIOS.soloUrquiza, ruta, 404);
      await rechazado(USUARIOS.soloReservado, ruta, 403);
      expect((await entorno.app.inject({ method: "GET", url: ruta })).statusCode).toBe(401);
    }
    // El id de una comunicación vale solo dentro de su inventario o de su reclamo.
    const delInventario = documentoDe("constancia del inventario").id;
    const delReclamo = documentoDe("constancia del reclamo").id;
    await rechazado(USUARIOS.concesionario, `${INVENTARIOS}/${inventarioId}/comunicaciones/${delReclamo}/pdf`, 404);
    await rechazado(
      USUARIOS.concesionario,
      `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/${delInventario}/pdf`,
      404,
    );
    await rechazado(USUARIOS.cnrt, `${INVENTARIOS}/bii_${NO_EXISTE}/acta/pdf`, 404);
    await rechazado(USUARIOS.cnrt, `${RECLAMOS}/rac_${NO_EXISTE}/constatacion/pdf`, 404);
    // Un reclamo que existe y todavía no tiene su acta de constatación.
    const { bienId } = (await pedir(USUARIOS.cnrt, "GET", `${RECLAMOS}/${reclamoId}`)).json();
    const sinActa = await crear(RECLAMOS, {
      bienId,
      fecha: "2027-03-12",
      referencia: "Nota CNRT GI 13/2027",
      descripcion: "Alambrado caído",
    });
    await rechazado(USUARIOS.cnrt, `${RECLAMOS}/${sinActa.id}/constatacion/pdf`, 404);
    expect(await cuantos()).toBe(antes);
  });

  it("REQ-BIE-007: si la entrega no se puede auditar, no sale ni un byte del PDF", async () => {
    await entorno.base.pool.query(`
      create function public.frenar_descargas() returns trigger language plpgsql as $$
      begin raise exception 'sin auditoría'; end $$;
      create trigger frenar_descargas before insert on auditoria.registro
        for each row when (new.accion = 'descargar-pdf') execute function public.frenar_descargas()`);
    try {
      for (const documento of documentos) await noSeEntrega(documento, 500, "error-interno");
    } finally {
      await entorno.base.pool.query(
        "drop trigger frenar_descargas on auditoria.registro; drop function public.frenar_descargas()",
      );
    }
  });

  it("REQ-BIE-007: si la huella de la fila no es la del archivo guardado, 502 sin un byte y sin registro de la entrega", async () => {
    const documento = documentoDe("constatacion");
    await reescribirLaConstatacion("archivo_huella", "0".repeat(64));
    try {
      const respuesta = await noSeEntrega(documento, 502, "pdf-no-coincide");
      expect(respuesta.json().detail).toBe("El almacén tiene otro archivo, con otra huella que la registrada");
    } finally {
      await reescribirLaConstatacion("archivo_huella", documento.huella);
    }
    expect((await pedir(USUARIOS.cnrt, "GET", documento.ruta)).rawPayload.equals(pdf(documento.texto))).toBe(true);
  });

  it("REQ-BIE-007: si el almacén tiene otro contenido en la versión de la fila, 502 y queda en el log qué documento es", async () => {
    const documento = documentoDe("constatacion");
    const { directo } = real as NonNullable<typeof real>;
    // Con el metadato de su propio contenido, para el almacén está sano; con el de la fila, no.
    const otro = pdf("Otra acta");
    for (const metadato of [huellaSha256(otro), documento.huella]) {
      const otraVersion = await escribirDirecto(directo, documento.clave, otro, { sha256: metadato });
      await reescribirLaConstatacion("archivo_version", otraVersion);
      try {
        const desde = log.length;
        const respuesta = await noSeEntrega(documento, 502, "pdf-no-coincide");
        expect(respuesta.body).not.toContain(otraVersion);
        const escrito = log.slice(desde).join("");
        expect(escrito).toContain(`"documentoId":"${documento.id}"`);
        expect(escrito).not.toContain(otraVersion);
      } finally {
        await reescribirLaConstatacion("archivo_version", documento.version);
      }
    }
  });

  it("REQ-BIE-007: si la fila guarda una clave que no es de este almacén o una versión que no existe, 502 sin nombrarlas", async () => {
    const documento = documentoDe("constatacion");
    // Que no esté no prueba que alguien lo cambió: también pasa con el almacén mal configurado.
    for (const [columna, valor, original, codigo] of [
      ["archivo_clave", "exportaciones/bienes/acta.pdf", documento.clave, "pdf-no-coincide"],
      ["archivo_clave", "bienes/concesionaria/no-esta.pdf", documento.clave, "pdf-no-encontrado"],
      ["archivo_version", NO_EXISTE, documento.version, "pdf-no-encontrado"],
    ] as const) {
      await reescribirLaConstatacion(columna, valor);
      try {
        const desde = log.length;
        const respuesta = await noSeEntrega(documento, 502, codigo);
        expect(respuesta.body).not.toContain(valor);
        expect(log.slice(desde).join("")).not.toContain(valor);
      } finally {
        await reescribirLaConstatacion(columna, original);
      }
    }
  });

  it("REQ-BIE-007: con el almacén caído, 502; sin almacén configurado, 503; ninguno dice dónde está el PDF", async () => {
    const { almacen } = entorno.dependencias;
    // Un puerto donde no escucha nadie, con el mismo bucket.
    entorno.dependencias.almacen = crearAlmacen(
      configuracionDesdeEntorno({
        ARCHIVOS_S3_ENDPOINT: "http://127.0.0.1:1",
        ARCHIVOS_S3_ACCESS_KEY_ID: "acceso-de-prueba",
        ARCHIVOS_S3_SECRET_ACCESS_KEY: "secreto-de-prueba",
        ARCHIVOS_S3_BUCKET: bucket,
      }),
    );
    try {
      const desde = log.length;
      for (const documento of documentos) {
        const respuesta = await noSeEntrega(documento, 502, "pdf-no-disponible");
        expect(respuesta.body).not.toContain("127.0.0.1");
      }
      const escrito = log.slice(desde).join("");
      expect(escrito).toContain("ECONNREFUSED");
      expect(escrito).not.toContain("127.0.0.1:1");
      expect(escrito).not.toContain("acceso-de-prueba");
      delete entorno.dependencias.almacen;
      for (const documento of documentos) await noSeEntrega(documento, 503, "almacen-no-configurado");
    } finally {
      if (almacen) entorno.dependencias.almacen = almacen;
    }
  });

  it("REQ-BIE-007: con un bucket que no existe, 502 «no se encontró», sin decir que el PDF es otro", async () => {
    const { almacen } = entorno.dependencias;
    const { directo } = real as NonNullable<typeof real>;
    const otroBucket = "crm-bucket-que-no-existe";
    entorno.dependencias.almacen = crearAlmacen(
      configuracionDesdeEntorno({
        ARCHIVOS_S3_ENDPOINT: directo.endpoint,
        ARCHIVOS_S3_ACCESS_KEY_ID: directo.accessKeyId,
        ARCHIVOS_S3_SECRET_ACCESS_KEY: directo.secretAccessKey,
        ARCHIVOS_S3_BUCKET: otroBucket,
      }),
    );
    try {
      const desde = log.length;
      for (const documento of documentos) {
        const respuesta = await noSeEntrega(documento, 502, "pdf-no-encontrado");
        expect(respuesta.json()).toMatchObject({
          title: "No se encontró el PDF registrado",
          detail: "El almacén no lo tiene o está mal configurado: avisale a quien administra el sistema",
        });
        expect(respuesta.body).not.toContain(otroBucket);
      }
      expect(log.slice(desde).join("")).not.toContain(otroBucket);
    } finally {
      if (almacen) entorno.dependencias.almacen = almacen;
    }
  });

  it("REQ-BIE-007: un HEAD no entrega nada, así que no existe ni deja un registro de entrega", async () => {
    for (const { ruta, recurso } of documentos) {
      const antes = await descargasAuditadas(recurso);
      const authorization = `Bearer ${await entorno.token(USUARIOS.concesionario)}`;
      const respuesta = await entorno.app.inject({ method: "HEAD", url: ruta, headers: { authorization } });
      expect(respuesta.statusCode, ruta).toBe(404);
      expect(await descargasAuditadas(recurso), ruta).toEqual(antes);
    }
  });

  it("REQ-BIE-007: el OpenAPI describe el archivo sin la clave ni la versión, y las cuatro rutas que entregan un PDF", async () => {
    // Los nombres de las propiedades de los esquemas de respuesta, a cualquier profundidad.
    const propiedades = (esquema: unknown): string[] => {
      if (Array.isArray(esquema)) return esquema.flatMap(propiedades);
      if (!esquema || typeof esquema !== "object") return [];
      const propias = (esquema as { properties?: object }).properties;
      return [...Object.keys(propias ?? {}), ...Object.values(esquema).flatMap(propiedades)];
    };
    const { paths } = (
      entorno.app as unknown as { swagger(): { paths: Record<string, Record<string, unknown>> } }
    ).swagger();
    const deEstasRutas = Object.entries(paths).filter(([r]) => r.startsWith(INVENTARIOS) || r.startsWith(RECLAMOS));
    for (const [ruta, metodos] of deEstasRutas) {
      for (const [metodo, operacion] of Object.entries(metodos)) {
        const { responses } = operacion as { responses?: unknown };
        expect(propiedades(responses), `${metodo} ${ruta}`).not.toContain("clave");
        expect(propiedades(responses), `${metodo} ${ruta}`).not.toContain("url");
      }
    }
    expect(
      deEstasRutas
        .map(([ruta]) => ruta)
        .filter((ruta) => ruta.endsWith("/pdf"))
        .sort(),
    ).toEqual([
      `${INVENTARIOS}/{id}/acta/pdf`,
      `${INVENTARIOS}/{id}/comunicaciones/{comunicacionId}/pdf`,
      `${RECLAMOS}/{id}/constatacion/comunicaciones/{comunicacionId}/pdf`,
      `${RECLAMOS}/{id}/constatacion/pdf`,
    ]);
    const descargas = deEstasRutas.filter(([ruta]) => ruta.endsWith("/pdf"));
    expect(descargas).toHaveLength(4);
    for (const [ruta, metodos] of descargas) {
      const { responses, description } = metodos.get as {
        responses: Record<string, { content: Record<string, unknown> }>;
        description: string;
      };
      expect(responses[200]?.content, ruta).toEqual({
        "application/pdf": { schema: { type: "string", format: "binary" } },
      });
      expect(Object.keys(responses), ruta).toEqual(expect.arrayContaining(["403", "404", "502", "503"]));
      expect(description, ruta).toContain("ARCHIVOS_TAMANO_MAXIMO_MB");
    }
  });
});
