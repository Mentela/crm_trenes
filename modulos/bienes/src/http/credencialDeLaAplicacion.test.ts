// Las rutas que escriben, de punta a punta con la credencial de la aplicación (ADR 0011, T1-234): la API atiende como
// crm_app, no como la dueña de la base, así que un privilegio que falte (en `bienes`, `red`, `auditoria` o `eventos`)
// solo se ve si el plugin corre con esa conexión. Cada test pide por HTTP y, con la credencial dueña (la única que lee
// `eventos.outbox`), comprueba que el caso de uso escribió en la tabla del módulo, auditó y publicó en una sola
// transacción: todo lo nuevo en la auditoría y el outbox lleva el mismo `xmin`, y la tabla tiene una fila con ese `xmin`
// (REQ-PLA-004, ADR 0003). Los tests van en orden y se apoyan en lo que escribió el anterior, como un recorrido: el
// maestro, la importación, el relevamiento, la ocupación y las observaciones antes del cierre del informe conjunto; el
// inventario inicial, su acta y los reclamos de la AC después. El almacén es el MinIO real de `@crm/archivos/pruebas`.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { darDeAltaLinea } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen: real.almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

const INVENTARIO = "/bienes/inventario";
const IMPORTACIONES = "/bienes/importaciones";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OCUPACIONES = "/bienes/ocupaciones";
const OBSERVACIONES = "/bienes/observaciones";
const CIERRES = "/bienes/cierres-de-fotos";
const CIERRES_DE_PDF = "/bienes/cierres-de-pdf";
const INFORMES = "/bienes/informes-conjuntos";
const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";
const PEDIDOS_DE_CONGELAMIENTO = "/bienes/pedidos-de-congelamiento";
const RECLAMOS = "/bienes/reclamos";

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
/** Una foto JPEG (empieza con la firma del formato) distinta para cada letra. */
const foto = (letra: string) => ({
  tipo: "image/jpeg",
  contenido: base64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)])),
  nombre: `foto-${letra}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});
/** Un PDF (empieza con `%PDF-`) distinto para cada texto. */
const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: base64(new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`))),
});

async function pedir(usuario: Usuario, metodo: "POST" | "PATCH", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

type Cuerpo = { id: string; version: number } & Record<string, unknown>;

/** Hasta dónde llegan el outbox y la auditoría, leídos con la credencial dueña. */
async function marcas() {
  const { rows } = await entorno.base.pool.query<{ seq: string; secuencia: string }>(
    `select (select coalesce(max(seq), 0) from eventos.outbox)::text as seq,
            (select coalesce(max(secuencia), 0) from auditoria.registro)::text as secuencia`,
  );
  const [fila] = rows;
  if (!fila) throw new Error("sin marcas");
  return fila;
}

type Esperado = {
  estado: 200 | 201;
  /** Tabla de `bienes` en la que la ruta escribe. */
  tabla: string;
  /** Recurso auditado; si depende de lo que devuelve la ruta, una función de la respuesta. */
  recurso: string | ((cuerpo: Cuerpo) => string);
  evento: string;
  /** Quién pide; por omisión, el concesionario. */
  usuario?: Usuario;
};

/**
 * Pide por HTTP y comprueba con la credencial dueña la escritura del caso de uso: la fila del módulo, el registro de
 * auditoría con su actor y el evento en `eventos.outbox`, todos con el mismo `xmin` (una sola transacción).
 */
async function escribir(metodo: "POST" | "PATCH", url: string, cuerpo: object | undefined, esperado: Esperado) {
  const usuario = esperado.usuario ?? USUARIOS.concesionario;
  const antes = await marcas();
  const respuesta = await pedir(usuario, metodo, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(esperado.estado);
  const escrito = respuesta.json<Cuerpo>();
  const recurso = typeof esperado.recurso === "function" ? esperado.recurso(escrito) : esperado.recurso;

  const eventos = await entorno.base.pool.query<{ xmin: string; tipo: string }>(
    "select xmin::text as xmin, tipo from eventos.outbox where seq > $1 order by seq",
    [antes.seq],
  );
  const auditoria = await entorno.base.pool.query<{ xmin: string; recurso: string; actor: string }>(
    "select xmin::text as xmin, recurso, actor from auditoria.registro where secuencia > $1 order by secuencia",
    [antes.secuencia],
  );
  // La transacción del evento de la ruta tiene también la auditoría y la fila del módulo. Las rutas que cargan archivos
  // registran la intención de carga en otra transacción, antes de subir (ADR 0017): esa no publica.
  const publicado = eventos.rows.find((e) => e.tipo === esperado.evento);
  expect(publicado, `sin ${esperado.evento} en el outbox`).toBeDefined();
  const transaccion = publicado?.xmin;
  expect(auditoria.rows).toContainEqual({ xmin: transaccion, recurso, actor: `usuario:${usuario.id}` });
  // Y ningún evento nuevo salió sin su auditoría en la misma transacción.
  for (const evento of eventos.rows) expect(auditoria.rows.map((a) => a.xmin)).toContain(evento.xmin);
  const { rows } = await entorno.base.pool.query<{ filas: number }>(
    `select count(*)::int as filas from bienes.${esperado.tabla} where xmin::text = $1`,
    [transaccion],
  );
  expect(rows[0]?.filas).toBeGreaterThan(0);
  return escrito;
}

describe("la conexión de los tests", () => {
  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    // Y crm_app no lee el outbox: por eso las inspecciones van con la credencial dueña.
    await expect(sql`select 1 from eventos.outbox`.execute(entorno.dependencias.db)).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("las rutas que escriben, como crm_app", () => {
  let bien: Cuerpo;
  let inmueble: Cuerpo;
  let relevamiento: Cuerpo;
  let ocupacion: Cuerpo;
  let observacion: Cuerpo;
  let inventario: Cuerpo;
  let pedido: Cuerpo;
  let reclamo: Cuerpo;

  it("REQ-PLA-004, REQ-BIE-001: POST /bienes/inventario escribe el bien, lo audita y publica en una sola transacción", async () => {
    bien = await escribir(
      "POST",
      INVENTARIO,
      {
        clase: "transferido",
        linea: "belgrano",
        tipo: "estacion",
        descripcion: "Estación del km 20",
        ramal: "c3",
        km: 20,
        estado: "regular",
      },
      { estado: 201, tabla: "bienes", recurso: (b) => `bienes.bien/${b.id}`, evento: "bienes.bien-registrado" },
    );
    inmueble = await escribir(
      "POST",
      INVENTARIO,
      {
        clase: "transferido",
        linea: "belgrano",
        tipo: "inmueble",
        descripcion: "Terreno aledaño a la estación",
        ramal: "c3",
        km: 25,
      },
      { estado: 201, tabla: "bienes", recurso: (b) => `bienes.bien/${b.id}`, evento: "bienes.bien-registrado" },
    );
  });

  it("REQ-PLA-004, REQ-BIE-001: PATCH /bienes/inventario/:id escribe la versión nueva, la audita y publica en una sola transacción", async () => {
    bien = await escribir(
      "PATCH",
      `${INVENTARIO}/${bien.id}`,
      { version: bien.version, descripcion: "Estación del km 20, con andén alto" },
      {
        estado: 200,
        tabla: "versiones_bien",
        recurso: `bienes.bien/${bien.id}`,
        evento: "bienes.bien-modificado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-002: POST /bienes/importaciones escribe los bienes del anexo, audita la importación y publica en una sola transacción", async () => {
    const contenido = await readFile(
      path.resolve(import.meta.dirname, "../../fixtures/anexos/belgrano-anexo2-p97.csv"),
      "utf8",
    );
    await escribir(
      "POST",
      IMPORTACIONES,
      // En Urquiza: los bienes importados quedan sin relevar y no traban el cierre del informe de Belgrano.
      { linea: "urquiza", anexo: 2, archivo: "PBCP Belgrano anexo 2.pdf", contenido },
      {
        estado: 201,
        tabla: "bienes",
        recurso: (informe) => `bienes.importacion/${informe.importacionId}`,
        evento: "bienes.anexo-importado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-003: POST /bienes/relevamientos escribe el relevamiento, lo audita y publica en una sola transacción", async () => {
    relevamiento = await escribir(
      "POST",
      RELEVAMIENTOS,
      {
        bienId: bien.id,
        existencia: "verificada",
        estadoFisico: "Regular",
        estadoJuridico: "Dominio del Estado nacional",
        fecha: "2027-03-05",
        responsable: "Ana Pérez (CNRT)",
      },
      {
        estado: 201,
        tabla: "relevamientos",
        recurso: (r) => `bienes.relevamiento/${r.id}`,
        evento: "bienes.relevamiento-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-003: POST /bienes/relevamientos también releva el inmueble, para poder cerrar el informe de la línea", async () => {
    await escribir(
      "POST",
      RELEVAMIENTOS,
      {
        bienId: inmueble.id,
        existencia: "verificada",
        estadoFisico: "Bueno",
        estadoJuridico: "Dominio del Estado nacional",
        fecha: "2027-03-05",
        responsable: "Ana Pérez (CNRT)",
      },
      {
        estado: 201,
        tabla: "relevamientos",
        recurso: (r) => `bienes.relevamiento/${r.id}`,
        evento: "bienes.relevamiento-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-003: PATCH /bienes/relevamientos/:id escribe el cambio, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${RELEVAMIENTOS}/${relevamiento.id}`,
      { version: relevamiento.version, estadoFisico: "Regular, con filtraciones" },
      {
        estado: 200,
        tabla: "relevamientos",
        recurso: `bienes.relevamiento/${relevamiento.id}`,
        evento: "bienes.relevamiento-modificado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-004: POST /bienes/ocupaciones escribe la ocupación, la audita y publica en una sola transacción", async () => {
    ocupacion = await escribir(
      "POST",
      OCUPACIONES,
      {
        bienId: inmueble.id,
        zona: {
          poligono: [
            { lat: -24.78, lon: -65.41 },
            { lat: -24.78, lon: -65.4 },
            { lat: -24.79, lon: -65.4 },
          ],
        },
        caracter: "usurpacion",
        detalle: "Viviendas precarias sobre el lote",
        desde: "2026-12-01",
      },
      {
        estado: 201,
        tabla: "ocupaciones",
        recurso: (o) => `bienes.ocupacion/${o.id}`,
        evento: "bienes.ocupacion-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-004: PATCH /bienes/ocupaciones/:id escribe el cambio, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${OCUPACIONES}/${ocupacion.id}`,
      { version: ocupacion.version, liberadaEl: "2027-03-01" },
      {
        estado: 200,
        tabla: "ocupaciones",
        recurso: `bienes.ocupacion/${ocupacion.id}`,
        evento: "bienes.ocupacion-modificada",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/observaciones escribe la observación con su foto, la audita y publica en una sola transacción", async () => {
    observacion = await escribir(
      "POST",
      OBSERVACIONES,
      {
        bienId: inmueble.id,
        texto: "El alambrado perimetral falta en 40 m",
        datoDelAnexo: { campo: "estado", valor: "Bueno" },
        fotos: [foto("a")],
      },
      {
        estado: 201,
        tabla: "observaciones",
        recurso: (o) => `bienes.observacion/${o.id}`,
        evento: "bienes.observacion-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/observaciones/:id/fotos escribe las fotos, las audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${OBSERVACIONES}/${observacion.id}/fotos`,
      { fotos: [foto("b")] },
      {
        estado: 200,
        tabla: "fotos_de_observacion",
        recurso: `bienes.observacion/${observacion.id}`,
        evento: "bienes.observacion-ampliada",
      },
    );
  });

  /** Una foto pendiente desde hace dos horas cuyo archivo nunca llegó al almacén (T1-398). */
  async function fotoPerdida(letra: string) {
    const id = `fob_${randomUUID()}`;
    await entorno.base.pool.query(
      `insert into bienes.fotos_de_observacion (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en,
         registrada_por, registrada_en, archivo_clave, tipo, tamano)
       values ($1, $2, 'concesionaria', $3, 'perdida.jpg', 'Ana Pérez', $4, 'usuario:u-concesionario', $4, $5,
         'image/jpeg', 10)`,
      [id, observacion.id, letra.repeat(64), new Date(entorno.reloj.ahora().getTime() - 2 * 60 * 60 * 1000), `p/${id}`],
    );
    return id;
  }
  let cierre: Cuerpo;

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/cierres-de-fotos escribe el pedido, lo audita y publica en una sola transacción", async () => {
    cierre = await escribir(
      "POST",
      CIERRES,
      { motivo: "Se perdieron con el teléfono", fotos: [await fotoPerdida("a")] },
      {
        estado: 201,
        tabla: "pedidos_de_cierre_de_fotos",
        recurso: (c) => `bienes.cierre-de-fotos/${c.id}`,
        evento: "bienes.cierre-de-fotos-pedido",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/cierres-de-fotos/:id/confirmacion cierra las fotos, lo audita y publica en una sola transacción", async () => {
    await escribir("POST", `${CIERRES}/${cierre.id}/confirmacion`, undefined, {
      estado: 200,
      tabla: "fotos_de_observacion",
      recurso: `bienes.cierre-de-fotos/${cierre.id}`,
      evento: "bienes.cierre-de-fotos-confirmado",
      // Separación de funciones: confirma otra persona que la que pidió.
      usuario: USUARIOS.colega,
    });
  });

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/cierres-de-fotos/:id/rechazo escribe el rechazo, lo audita y publica en una sola transacción", async () => {
    const otro = await pedir(USUARIOS.concesionario, "POST", CIERRES, {
      motivo: "Se perdieron con el teléfono",
      fotos: [await fotoPerdida("b")],
    });
    expect(otro.statusCode, otro.body).toBe(201);
    const { id } = otro.json<Cuerpo>();
    await escribir(
      "POST",
      `${CIERRES}/${id}/rechazo`,
      { motivo: "Falta buscarla en la copia del teléfono" },
      {
        estado: 200,
        tabla: "pedidos_de_cierre_de_fotos",
        recurso: `bienes.cierre-de-fotos/${id}`,
        evento: "bienes.cierre-de-fotos-rechazado",
        usuario: USUARIOS.colega,
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-005: POST /bienes/cierres-de-fotos/:id/retiro escribe el retiro, lo audita y publica en una sola transacción", async () => {
    const otro = await pedir(USUARIOS.concesionario, "POST", CIERRES, {
      motivo: "Se perdieron con el teléfono",
      fotos: [await fotoPerdida("c")],
    });
    expect(otro.statusCode, otro.body).toBe(201);
    const { id } = otro.json<Cuerpo>();
    await escribir(
      "POST",
      `${CIERRES}/${id}/retiro`,
      { motivo: "Se pidió por error" },
      {
        estado: 200,
        tabla: "pedidos_de_cierre_de_fotos",
        recurso: `bienes.cierre-de-fotos/${id}`,
        evento: "bienes.cierre-de-fotos-retirado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-003: POST /bienes/informes-conjuntos escribe el informe cerrado, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      INFORMES,
      { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
      {
        estado: 201,
        tabla: "informes_conjuntos",
        recurso: (i) => `bienes.informe-conjunto/${i.id}`,
        evento: "bienes.informe-conjunto-cerrado",
        usuario: USUARIOS.reservado,
      },
    );
  });

  const DEL_PEDIDO = {
    tabla: "pedidos_de_congelamiento",
    recurso: (p: Cuerpo) => `bienes.pedido-de-congelamiento/${p.id}`,
  };
  const pedirCongelar = (linea: string) =>
    escribir(
      "POST",
      PEDIDOS_DE_CONGELAMIENTO,
      { linea, fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" },
      { ...DEL_PEDIDO, estado: 201, evento: "bienes.congelamiento-pedido" },
    );

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/pedidos-de-congelamiento escribe el pedido, lo audita y publica en una sola transacción", async () => {
    pedido = await pedirCongelar("belgrano");
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/pedidos-de-congelamiento/:id/rechazo escribe el rechazo, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${PEDIDOS_DE_CONGELAMIENTO}/${pedido.id}/rechazo`,
      { motivo: "La fecha del acta está mal" },
      { ...DEL_PEDIDO, estado: 200, evento: "bienes.congelamiento-rechazado", usuario: USUARIOS.colega },
    );
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/pedidos-de-congelamiento/:id/retiro escribe el retiro, lo audita y publica en una sola transacción", async () => {
    const { id } = await pedirCongelar("belgrano");
    await escribir(
      "POST",
      `${PEDIDOS_DE_CONGELAMIENTO}/${id}/retiro`,
      { motivo: "Falta la firma" },
      { ...DEL_PEDIDO, estado: 200, evento: "bienes.congelamiento-retirado" },
    );
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/pedidos-de-congelamiento/:id/confirmacion congela el inventario, lo audita y publica en una sola transacción", async () => {
    // En otra línea: Belgrano se congela en el test que sigue, que mira el inventario.
    const linea = "con-dos-personas";
    await entorno.dbAdmin.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: linea, nombre: linea }));
    const camioneta = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, {
      clase: "transferido",
      linea,
      tipo: "vehiculo",
      descripcion: "Camioneta",
    });
    await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, {
      bienId: camioneta.json().id,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    await pedir(USUARIOS.reservado, "POST", INFORMES, { linea, motivo: "Cierre del informe (contrato 6.1)" });
    const { id } = await pedirCongelar(linea);
    await escribir("POST", `${PEDIDOS_DE_CONGELAMIENTO}/${id}/confirmacion`, undefined, {
      ...DEL_PEDIDO,
      estado: 200,
      evento: "bienes.congelamiento-confirmado",
      usuario: USUARIOS.colega,
    });
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/pedidos-de-congelamiento/:id/confirmacion escribe el inventario congelado, lo audita y publica en una sola transacción; en un solo paso no hay ruta (T1-478)", async () => {
    const enUnPaso = await pedir(USUARIOS.concesionario, "POST", INVENTARIOS_INICIALES, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP N.º 1",
    });
    expect(enUnPaso.statusCode, enUnPaso.body).toBe(404);
    const { id } = await pedirCongelar("belgrano");
    const confirmado = await escribir("POST", `${PEDIDOS_DE_CONGELAMIENTO}/${id}/confirmacion`, undefined, {
      estado: 200,
      tabla: "inventarios_iniciales",
      recurso: (p) => `bienes.inventario-inicial/${p.inventarioId}`,
      evento: "bienes.inventario-inicial-congelado",
      usuario: USUARIOS.colega,
    });
    inventario = { ...confirmado, id: confirmado.inventarioId as string };
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/inventarios-iniciales/:id/acta escribe el acta, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${INVENTARIOS_INICIALES}/${inventario.id}/acta`,
      {
        archivo: comoPdf("Acta de TdP Belgrano N.º 1, firmada"),
        constancias: [
          { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
          { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
          { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
        ],
      },
      {
        estado: 201,
        tabla: "actas_de_inventario_inicial",
        recurso: `bienes.inventario-inicial/${inventario.id}`,
        evento: "bienes.acta-del-inventario-cargada",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/inventarios-iniciales/:id/comunicaciones escribe la comunicación, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${INVENTARIOS_INICIALES}/${inventario.id}/comunicaciones`,
      {
        medio: "carta_documento",
        destinatarios: ["cnrt", "concedente", "bcyl"],
        fechaDeEnvio: "2027-03-12",
        constanciaDeEnvio: comoPdf("Carta documento CD 123456789 AR, con aviso de recepción"),
      },
      {
        estado: 201,
        tabla: "comunicaciones_de_la_huella",
        recurso: `bienes.inventario-inicial/${inventario.id}`,
        evento: "bienes.huella-del-inventario-comunicada",
      },
    );
  });

  /** Un PDF pendiente desde hace dos horas que está en el almacén y ningún documento nombra (T1-534). */
  async function pdfHuerfano(texto: string) {
    const documento = `chi_${randomUUID()}`;
    const clave = `bienes/pruebas/${documento}.pdf`;
    const contenido = new Uint8Array(Buffer.from(comoPdf(texto).contenido, "base64"));
    if (!real) throw new Error("falta el almacén");
    const { huella } = await real.almacen.subir({ clave, tipo: "application/pdf", contenido });
    const id = `ipa_${randomUUID()}`;
    await entorno.base.pool.query(
      `insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
         archivo_clave, huella, tamano, registrada_por, registrada_en)
       values ($1, $2, 'concesionaria', 'belgrano', 'constancia-de-envio', $3, $4, $5, $6, 'usuario:u-concesionario', $7)`,
      [
        id,
        inventario.id,
        documento,
        clave,
        huella,
        contenido.length,
        new Date(entorno.reloj.ahora().getTime() - 2 * 60 * 60 * 1000),
      ],
    );
    return id;
  }
  let cierreDePdf: Cuerpo;
  const pedirElCierreDePdf = async (texto: string) =>
    escribir(
      "POST",
      CIERRES_DE_PDF,
      { motivo: "Se cortó la carga", intencionId: await pdfHuerfano(texto) },
      {
        estado: 201,
        tabla: "pedidos_de_cierre_de_pdf",
        recurso: (c) => `bienes.cierre-de-pdf/${c.id}`,
        evento: "bienes.cierre-de-pdf-pedido",
      },
    );

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/cierres-de-pdf escribe el pedido, lo audita y publica en una sola transacción", async () => {
    cierreDePdf = await pedirElCierreDePdf("cortado 1");
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/cierres-de-pdf/:id/confirmacion cierra el PDF, lo audita y publica en una sola transacción", async () => {
    await escribir("POST", `${CIERRES_DE_PDF}/${cierreDePdf.id}/confirmacion`, undefined, {
      estado: 200,
      tabla: "intenciones_de_pdf_del_acta",
      recurso: `bienes.cierre-de-pdf/${cierreDePdf.id}`,
      evento: "bienes.cierre-de-pdf-confirmado",
      usuario: USUARIOS.colega,
    });
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/cierres-de-pdf/:id/rechazo escribe el rechazo, lo audita y publica en una sola transacción", async () => {
    const { id } = await pedirElCierreDePdf("cortado 2");
    await escribir(
      "POST",
      `${CIERRES_DE_PDF}/${id}/rechazo`,
      { motivo: "Falta buscarlo" },
      {
        estado: 200,
        tabla: "pedidos_de_cierre_de_pdf",
        recurso: `bienes.cierre-de-pdf/${id}`,
        evento: "bienes.cierre-de-pdf-rechazado",
        usuario: USUARIOS.colega,
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-006: POST /bienes/cierres-de-pdf/:id/retiro escribe el retiro, lo audita y publica en una sola transacción", async () => {
    const { id } = await pedirElCierreDePdf("cortado 3");
    await escribir(
      "POST",
      `${CIERRES_DE_PDF}/${id}/retiro`,
      { motivo: "Se pidió por error" },
      {
        estado: 200,
        tabla: "pedidos_de_cierre_de_pdf",
        recurso: `bienes.cierre-de-pdf/${id}`,
        evento: "bienes.cierre-de-pdf-retirado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-007: POST /bienes/reclamos escribe el reclamo, lo audita y publica en una sola transacción", async () => {
    reclamo = await escribir(
      "POST",
      RECLAMOS,
      {
        bienId: bien.id,
        fecha: "2027-03-12",
        referencia: "Nota CNRT GI 12/2027",
        descripcion: "Durmientes en mal estado en el andén",
        estadoConstatado: "regular",
      },
      {
        estado: 201,
        tabla: "reclamos_de_la_ac",
        recurso: (r) => `bienes.reclamo/${r.id}`,
        evento: "bienes.reclamo-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-007: PATCH /bienes/reclamos/:id escribe el cambio, lo audita y publica en una sola transacción", async () => {
    reclamo = await escribir(
      "PATCH",
      `${RECLAMOS}/${reclamo.id}`,
      { version: reclamo.version, descripcion: "Durmientes podridos en el andén" },
      {
        estado: 200,
        tabla: "reclamos_de_la_ac",
        recurso: `bienes.reclamo/${reclamo.id}`,
        evento: "bienes.reclamo-modificado",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-007: POST /bienes/reclamos/:id/constatacion escribe el acta de constatación, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${RECLAMOS}/${reclamo.id}/constatacion`,
      {
        estadoConstatado: "regular",
        constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la Gerencia de Infraestructura de la CNRT" },
        fechaDeConstatacion: "2027-03-12",
        archivo: comoPdf("Acta de constatación CNRT N.º 1"),
      },
      {
        estado: 201,
        tabla: "constataciones_de_reclamo",
        recurso: `bienes.reclamo/${reclamo.id}`,
        evento: "bienes.constatacion-del-reclamo-adjuntada",
      },
    );
  });

  it("REQ-PLA-004, REQ-BIE-007: POST /bienes/reclamos/:id/constatacion/confirmacion escribe la confirmación, la audita y publica en una sola transacción", async () => {
    await escribir("POST", `${RECLAMOS}/${reclamo.id}/constatacion/confirmacion`, undefined, {
      estado: 201,
      tabla: "confirmaciones_de_constatacion",
      recurso: `bienes.reclamo/${reclamo.id}`,
      evento: "bienes.constatacion-del-reclamo-confirmada",
      // Separación de funciones: confirma otra persona que quien cargó el acta.
      usuario: USUARIOS.colega,
    });
  });

  it("REQ-PLA-004, REQ-BIE-007: POST /bienes/reclamos/:id/constatacion/comunicaciones escribe la comunicación, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${RECLAMOS}/${reclamo.id}/constatacion/comunicaciones`,
      {
        medio: "nota_con_cargo",
        destinatarios: ["cnrt"],
        fechaDeEnvio: "2027-03-12",
        constanciaDeEnvio: comoPdf("Nota con cargo de recepción de la CNRT"),
      },
      {
        estado: 201,
        tabla: "comunicaciones_de_constatacion",
        recurso: `bienes.reclamo/${reclamo.id}`,
        evento: "bienes.huella-de-la-constatacion-comunicada",
      },
    );
  });
});
