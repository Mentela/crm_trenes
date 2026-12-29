// Leer el inventario inicial o un reclamo no dice dónde está guardado cada PDF, y el documento se baja por un enlace
// firmado de corta duración (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2 y 9.6.7; Ley 25.326, art. 9), contra
// PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006: sin mocks), con `fastify.inject` y la conexión crm_app.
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

const INVENTARIOS = "/bienes/inventarios-iniciales";
const RECLAMOS = "/bienes/reclamos";
const NO_EXISTE = "00000000-0000-4000-8000-000000000000";
/** El documento de quien firmó: se carga con la constancia y figura en el PDF del acta (T1-499, Ley 25.326). */
const DNI = "DNI 20.123.456";
const TEXTO_DEL_ACTA = `Acta de TdP firmada por ${DNI}`;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let bucket: string;

/** Un documento con PDF: dónde está guardado, qué dice y las rutas que lo leen. */
type Documento = {
  nombre: "acta" | "constancia del inventario" | "constatacion" | "constancia del reclamo";
  id: string;
  texto: string;
  enlace: string;
  recurso: string;
  clave: string;
  version: string;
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

async function anotar(documento: Omit<Documento, "clave" | "version">) {
  const { clave, version } = await pdfGuardado(entorno.dbAdmin, documento.id);
  documentos.push({ ...documento, clave, version });
}

/** Los registros de la auditoría de los enlaces pedidos sobre un recurso, del más viejo al más nuevo. */
async function enlacesAuditados(recurso: string) {
  const { rows } = await sql<{ actor: string; despues: Record<string, unknown> }>`
    select actor, despues from auditoria.registro
     where accion = 'pedir-enlace-al-pdf' and recurso = ${recurso} order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

/** Busca en el texto entero de la respuesta, no campo por campo. */
function sinDondeEsta(cuerpo: string, de: string) {
  expect(cuerpo, de).not.toContain(bucket);
  expect(cuerpo, de).not.toMatch(/"(clave|bucket)"/);
  for (const { clave, version } of documentos) {
    expect(cuerpo, de).not.toContain(clave);
    expect(cuerpo, de).not.toContain(version);
  }
}

const documentoDe = (nombre: Documento["nombre"]) => documentos.find((d) => d.nombre === nombre) as Documento;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  bucket = real.directo.bucket;
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen: real.almacen });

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
    enlace: `${INVENTARIOS}/${inventarioId}/acta/pdf`,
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
    enlace: `${INVENTARIOS}/${inventarioId}/comunicaciones/${delActa.id}/pdf`,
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
    enlace: `${RECLAMOS}/${reclamoId}/constatacion/pdf`,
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
    enlace: `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/${deLaConstatacion.id}/pdf`,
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

/** Leen el registro y no bajan sus PDF, que nombran a quienes firmaron (Ley 25.326; contrato 7.2.10.2). */
const SIN_LOS_PDF: readonly (readonly [string, Usuario, boolean])[] = [
  ["operador de la concesionaria", USUARIOS.operadorDeLaConcesionaria, true],
  ["operador de otra empresa", USUARIOS.operador, true],
  ["subcontratista con la línea entera", USUARIOS.contratista, true],
  ["subcontratista de un ramal", USUARIOS.subcontratistaC3, false],
  ["concesionario de otra empresa con alcance sobre esta", { ...USUARIOS.colega, empresa: "otra-concesionaria" }, true],
  ["cnrt combinado con operador", { ...USUARIOS.cnrt, roles: ["cnrt", "operador"] }, true],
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
      expect(reclamos.json().reclamos[0].constatacion).toEqual(constatacion);
      if (veElInventario) {
        const { acta, comunicaciones } = inventario.json();
        expect(acta.archivo).toEqual(archivo(TEXTO_DEL_ACTA));
        expect(comunicaciones[0].constanciaDeEnvio).toEqual(archivo("Nota del inventario"));
      }
    },
  );

  it("REQ-BIE-007: tampoco lo dicen las respuestas de cargar el acta, la constatación, la confirmación y las comunicaciones", () => {
    expect(documentos).toHaveLength(4);
    expect(altas.length).toBeGreaterThanOrEqual(9);
    for (const cuerpo of altas) sinDondeEsta(cuerpo, cuerpo.slice(0, 80));
  });
});

describe("el enlace de descarga de cada PDF", () => {
  it.each([
    ["cnrt", USUARIOS.cnrt],
    ["concesionario", USUARIOS.concesionario],
  ] as const)(
    "REQ-BIE-007: el rol %s baja cada documento con un enlace firmado de 5 minutos, y cada pedido queda en la auditoría",
    async (_, usuario) => {
      for (const { nombre, id, texto, enlace, recurso, clave, version } of documentos) {
        const antes = await enlacesAuditados(recurso);
        const respuesta = await pedir(usuario, "GET", enlace);
        expect(respuesta.statusCode, respuesta.body).toBe(200);
        expect(respuesta.headers["cache-control"]).toBe("no-store");
        const { url, ...resto } = respuesta.json();
        // Una URL firmada de S3 lleva adentro el objeto que abre: es el único lugar donde aparece.
        expect(resto).toEqual({ expiraEnSegundos: 300 });
        expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("300");
        const bajado = await fetch(url);
        expect(bajado.status, nombre).toBe(200);
        expect(Buffer.from(await bajado.arrayBuffer()).equals(pdf(texto)), nombre).toBe(true);
        // Sin la firma no abre nada.
        const { origin, pathname } = new URL(url);
        expect((await fetch(`${origin}${pathname}`)).status, nombre).toBe(403);

        const auditados = await enlacesAuditados(recurso);
        expect(auditados, nombre).toHaveLength(antes.length + 1);
        expect(auditados.at(-1)).toEqual({
          actor: `usuario:${usuario.id}`,
          despues: {
            documento: nombre.startsWith("constancia") ? "constancia-de-envio" : nombre,
            documentoId: id,
            clave,
            version,
            urlVenceEn: "2027-03-12T15:05:00.000Z",
          },
        });
        expect(JSON.stringify(auditados)).not.toContain("X-Amz-Signature");
      }
    },
  );

  it.each(SIN_LOS_PDF)(
    "REQ-BIE-006 y REQ-BIE-007: %s lee el registro y no recibe el enlace a ningún PDF, que muestra el documento de quien firmó",
    async (_, usuario, veElInventario) => {
      for (const { nombre, enlace, recurso } of documentos) {
        const antes = await enlacesAuditados(recurso);
        const visible = veElInventario || !enlace.startsWith(INVENTARIOS);
        const [registro = ""] = enlace.split(/\/(?:acta|constatacion|comunicaciones)\//);
        expect((await pedir(usuario, "GET", registro)).statusCode, nombre).toBe(visible ? 200 : 404);
        const respuesta = await pedir(usuario, "GET", enlace);
        expect(respuesta.statusCode, `${nombre}: ${respuesta.body}`).toBe(visible ? 403 : 404);
        expect(respuesta.body, nombre).not.toContain("X-Amz");
        sinDondeEsta(respuesta.body, nombre);
        expect(await enlacesAuditados(recurso), nombre).toHaveLength(antes.length);
      }
      // El 403 es el mismo si el documento no existe: no dice qué hay cargado.
      const inexistente = `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/chr_${NO_EXISTE}/pdf`;
      expect((await pedir(usuario, "GET", inexistente)).statusCode).toBe(403);
    },
  );

  it("REQ-BIE-007: fuera del alcance, sin un rol que lea o con un documento de otro registro no hay enlace ni registro en la auditoría", async () => {
    const recursos = [...new Set(documentos.map((d) => d.recurso))];
    const cuantos = async () => (await Promise.all(recursos.map(enlacesAuditados))).flat().length;
    const antes = await cuantos();
    const rechazado = async (usuario: Usuario, url: string, estado: number) => {
      const respuesta = await pedir(usuario, "GET", url);
      expect(respuesta.statusCode, `${usuario.id} ${url}`).toBe(estado);
      sinDondeEsta(respuesta.body, `${usuario.id} ${url}`);
      expect(respuesta.body).not.toContain("X-Amz");
    };
    for (const { enlace } of documentos) {
      await rechazado(USUARIOS.otraEmpresa, enlace, 404);
      await rechazado(USUARIOS.soloUrquiza, enlace, 404);
      await rechazado(USUARIOS.soloReservado, enlace, 403);
      expect((await entorno.app.inject({ method: "GET", url: enlace })).statusCode).toBe(401);
    }
    // El id de una comunicación vale solo dentro de su inventario o de su reclamo.
    const delInventario = documentoDe("constancia del inventario").id;
    const delReclamo = documentoDe("constancia del reclamo").id;
    await rechazado(USUARIOS.cnrt, `${INVENTARIOS}/${inventarioId}/comunicaciones/${delReclamo}/pdf`, 404);
    await rechazado(USUARIOS.cnrt, `${RECLAMOS}/${reclamoId}/constatacion/comunicaciones/${delInventario}/pdf`, 404);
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

  it("REQ-BIE-007: si el pedido no se puede auditar, el enlace no se entrega", async () => {
    await entorno.base.pool.query(`
      create function public.frenar_enlaces() returns trigger language plpgsql as $$
      begin raise exception 'sin auditoría'; end $$;
      create trigger frenar_enlaces before insert on auditoria.registro
        for each row when (new.accion = 'pedir-enlace-al-pdf') execute function public.frenar_enlaces()`);
    try {
      for (const { enlace, nombre } of documentos) {
        const respuesta = await pedir(USUARIOS.concesionario, "GET", enlace);
        expect(respuesta.statusCode, nombre).toBe(500);
        sinDondeEsta(respuesta.body, nombre);
      }
    } finally {
      await entorno.base.pool.query(
        "drop trigger frenar_enlaces on auditoria.registro; drop function public.frenar_enlaces()",
      );
    }
  });

  it("REQ-BIE-007: si la fila guarda una clave que no es de este almacén, 502 sin nombrarla; sin almacén, 503", async () => {
    const { enlace, id, clave } = documentoDe("constatacion");
    const deOtroAlmacen = "exportaciones/bienes/acta.pdf";
    const conLaClave = async (nueva: string) => {
      const cliente = await entorno.base.pool.connect();
      try {
        await cliente.query("set session_replication_role = replica");
        await cliente.query("update bienes.constataciones_de_reclamo set archivo_clave = $1 where id = $2", [
          nueva,
          id,
        ]);
      } finally {
        await cliente.query("reset session_replication_role");
        cliente.release();
      }
    };
    await conLaClave(deOtroAlmacen);
    try {
      const respuesta = await pedir(USUARIOS.cnrt, "GET", enlace);
      expect(respuesta.statusCode, respuesta.body).toBe(502);
      expect(respuesta.json()).toMatchObject({ codigo: "enlace-no-disponible" });
      expect(respuesta.body).not.toContain(deOtroAlmacen);
    } finally {
      await conLaClave(clave);
    }
    const { almacen } = entorno.dependencias;
    delete entorno.dependencias.almacen;
    try {
      const respuesta = await pedir(USUARIOS.cnrt, "GET", enlace);
      expect(respuesta.statusCode, respuesta.body).toBe(503);
      expect(respuesta.json()).toMatchObject({ codigo: "almacen-no-configurado" });
    } finally {
      if (almacen) entorno.dependencias.almacen = almacen;
    }
  });

  it("REQ-BIE-007: el OpenAPI describe el archivo sin la clave ni la versión, y las cuatro rutas del enlace", async () => {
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
  });
});
