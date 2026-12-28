// La auditoría y los eventos sin datos de personas en claro (T1-499; REQ-PLA-003; Ley 25.326, arts. 4, 9 y 10; técnico
// 9.2.6; ADR 0015), por HTTP, contra PostgreSQL y el almacén reales (ADR 0006) y con `crm_app`, la credencial de la API.
// Se carga y se edita por la API cada campo que puede nombrar a una persona y se busca su valor en toda la auditoría y en
// todo el outbox: la auditoría lleva «[reservado]» y el id de la fila de `bienes.textos_de_la_auditoria`; los eventos, nada.
import type { Almacen } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conciliarFotosPendientes } from "../aplicacion/conciliacionDeFotos.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

const RESERVADO = "[reservado]";
const HORA = 60 * 60 * 1000;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
/** Cómo responde la subida de una foto: `caida`, sin llegar al almacén; `cortada`, llega pero no responde. */
let subida: "real" | "caida" | "cortada" = "real";

async function pedir(
  usuario: Usuario,
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: object,
  estado?: number,
) {
  const respuesta = await entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
  if (estado !== undefined) expect(respuesta.statusCode, `${method} ${url}: ${respuesta.body}`).toBe(estado);
  return respuesta;
}
const crear = async (url: string, cuerpo: object, usuario: Usuario = USUARIOS.concesionario, estado = 201) =>
  (await pedir(usuario, "POST", url, cuerpo, estado)).json();
const editar = async (url: string, cuerpo: object, usuario: Usuario = USUARIOS.colega) =>
  (await pedir(usuario, "PATCH", url, cuerpo, 200)).json();

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: base64(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`)),
});
const foto = (letra: string, nombre: string, autor: string) => ({
  tipo: "image/jpeg",
  contenido: base64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)])),
  nombre,
  autor,
  capturadaEn: "2027-03-09T10:30:00-03:00",
});

type Guardado = { campo: string; id: string };
type Auditado = Record<string, unknown> & { textosGuardados?: Guardado[] };
type Registro = { accion: string; recurso: string; antes: Auditado | null; despues: Auditado | null };

const auditoria = async (recurso = "%") =>
  (
    await sql<Registro>`select accion, recurso, antes, despues from auditoria.registro
                         where recurso like ${recurso} order by secuencia`.execute(entorno.dbAdmin)
  ).rows;
/** Todo lo que quedó en la cadena de auditoría y en el outbox, como texto. */
const todoLoGuardado = async () => {
  const { rows } = await sql<{ t: string }>`
    select r::text as t from auditoria.registro r union all select o::text from eventos.outbox o`.execute(
    entorno.dbAdmin,
  );
  return rows.map((r) => r.t).join("\n");
};
const textos = async () =>
  (
    await sql<{ id: string; recurso: string; campo: string; texto: string }>`
      select id, recurso, campo, texto from bienes.textos_de_la_auditoria`.execute(entorno.db)
  ).rows;

/** Lo que decía cada texto reservado de un `antes` o un `despues`, buscado por el id que lleva la auditoría. */
async function reconstruido(auditado: Auditado | null | undefined) {
  const filas = await textos();
  return Object.fromEntries(
    (auditado?.textosGuardados ?? []).map(({ campo, id }) => [campo, filas.find((f) => f.id === id)?.texto]),
  );
}

const nuevoBien = async (cambios: object = {}) =>
  (
    await crear("/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "inmueble",
      descripcion: "Inmueble del km 20",
      ramal: "c3",
      km: 20,
      estado: "bueno",
      ...cambios,
    })
  ).id as string;

const relevado = (bienId: string, cambios: object = {}) => ({
  bienId,
  existencia: "verificada",
  estadoFisico: "Bueno",
  estadoJuridico: "En litigio con Raúl Litigante",
  contratosYGravamenes: [
    { tipo: "contrato", descripcion: "Alquiler a Inés Inquilina", referencia: "Expte. de Omar Expediente" },
    { tipo: "gravamen", descripcion: "Servidumbre de paso", referencia: null },
  ],
  fecha: "2027-03-05",
  responsable: "Ana Relevadora",
  ...cambios,
});

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  const delReal = real.almacen;
  const almacen: Almacen = Object.assign(Object.create(delReal) as Almacen, {
    async subir(entrada: Parameters<Almacen["subir"]>[0]) {
      if (subida === "caida") throw new Error("El S3 no responde");
      const guardado = await delReal.subir(entrada);
      if (subida === "cortada") throw new Error("Se cortó la conexión");
      return guardado;
    },
  });
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

describe("cada campo que puede nombrar a una persona, cargado por la API", () => {
  /** Lo que se carga y no puede estar en la auditoría ni en los eventos; tiene que estar en la tabla de los textos. */
  const RESERVADOS = [
    "Ana Relevadora",
    "Pedro Reemplazo",
    "En litigio con Raúl Litigante",
    "Desalojo contra Mario Desalojado",
    "Alquiler a Inés Inquilina",
    "Expte. de Omar Expediente",
    "Vive la familia Ocupante",
    "La casa es de Elsa Casera",
    "Motivo por Hugo Consultado",
    "Cierre por Irma Cerradora",
    "Documento para Delia Destinataria",
    "Félix Fotógrafo",
    "Gina Fotógrafa",
    "Celso Cortado",
    "dni-de-nora.jpg",
    "casa-de-oscar.jpg",
    "celso.jpg",
    "DNI 20111222",
    "Reclama por Ulises Vecino",
    "Reclama por Vera Vecina",
    "Anexo 3 de Zulma Importadora.csv",
    "No la encuentra Wanda Pedidora",
    "Que la busque Ximena Buscadora",
    "La tiene Yago Hallador",
  ];
  /** Tampoco pueden estar, y su único lugar es la tabla de donde salen (la foto pendiente, el ocupante). */
  const EN_SU_TABLA = ["Lidia Perdida", "perdida-de-lidia.jpg", "Juan Carlos Pereyra"];
  /** Lo que la decisión deja en claro: quién firma y quién constata, con su cargo. */
  const EN_CLARO = ["Juan Gómez", "Apoderado", "Laura Díaz", "Ana Constatadora", "Inspectora de la CNRT"];

  const respuestas: string[] = [];
  let importacionId: string;

  beforeAll(async () => {
    const importacion = await crear("/bienes/importaciones", {
      // De otra línea que el informe conjunto de más abajo, que pide todos los bienes relevados.
      linea: "urquiza",
      anexo: 3,
      archivo: "Anexo 3 de Zulma Importadora.csv",
      contenido: [
        "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad",
        "103;1;VEHICULOS DE CALLE;ZZ 111 ZZ;FORD;F100;1990;CAMIONETA;",
        "103;2;VEHICULOS DE CALLE;ZZ 222 ZZ;FORD;F100;1990;CAMIONETA;",
      ].join("\n"),
    });
    importacionId = importacion.importacionId;
    // Quien importa lo ve igual que siempre: lo que cambia es lo que se audita y se publica.
    expect(importacion).toMatchObject({ archivo: "Anexo 3 de Zulma Importadora.csv", filas: { cargadas: 2 } });

    const bienId = await nuevoBien();
    const relevamiento = await crear("/bienes/relevamientos", relevado(bienId));
    await editar(`/bienes/relevamientos/${relevamiento.id}`, {
      version: 1,
      responsable: "Pedro Reemplazo",
      estadoJuridico: "Desalojo contra Mario Desalojado",
    });

    const ocupacion = await crear("/bienes/ocupaciones", {
      bienId,
      zona: { tramo: { ramal: "c3", kmDesde: 20, kmHasta: 20.1 } },
      caracter: "usurpacion",
      detalle: "Vive la familia Ocupante",
      ocupante: "Juan Carlos Pereyra",
    });
    await editar(`/bienes/ocupaciones/${ocupacion.id}`, { version: 1, detalle: "La casa es de Elsa Casera" });
    const lectura = `/bienes/ocupaciones/${ocupacion.id}/ocupante/lecturas`;
    await crear(lectura, { motivo: "Motivo por Hugo Consultado" }, USUARIOS.reservado, 200);

    const datos = { bienId, texto: "Techo con filtraciones", datoDelAnexo: { campo: "estado", valor: "Bueno" } };
    const observacion = await crear("/bienes/observaciones", {
      ...datos,
      fotos: [foto("a", "dni-de-nora.jpg", "Félix Fotógrafo")],
    });
    const fotos = `/bienes/observaciones/${observacion.id}/fotos`;
    await crear(fotos, { fotos: [foto("b", "casa-de-oscar.jpg", "Gina Fotógrafa")] }, USUARIOS.colega, 200);
    // Una que asienta el worker y otra que se pierde, con la que se pide y se rechaza el cierre a mano.
    subida = "cortada";
    await crear(fotos, { fotos: [foto("c", "celso.jpg", "Celso Cortado")] }, USUARIOS.colega, 502);
    entorno.reloj.avanzar(2 * HORA);
    const conciliada = await conciliarFotosPendientes({
      db: entorno.db,
      almacen: (real as NonNullable<typeof real>).almacen,
      reloj: entorno.reloj,
    });
    expect(conciliada.guardadas).toHaveLength(1);
    subida = "caida";
    await crear(fotos, { fotos: [foto("d", "perdida-de-lidia.jpg", "Lidia Perdida")] }, USUARIOS.colega, 502);
    subida = "real";
    entorno.reloj.avanzar(2 * HORA);
    const { rows } = await sql<{ id: string }>`
      select id from bienes.fotos_de_observacion where estado = 'pendiente'`.execute(entorno.db);
    const pedidoDeCierre = { motivo: "No la encuentra Wanda Pedidora", fotos: rows.map((f) => f.id) };
    const cierres = "/bienes/cierres-de-fotos";
    const rechazado = await crear(cierres, pedidoDeCierre);
    await crear(
      `${cierres}/${rechazado.id}/rechazo`,
      { motivo: "Que la busque Ximena Buscadora" },
      USUARIOS.colega,
      200,
    );
    const retirado = await crear(cierres, pedidoDeCierre);
    await crear(`${cierres}/${retirado.id}/retiro`, { motivo: "La tiene Yago Hallador" }, undefined, 200);
    const confirmado = await crear(cierres, pedidoDeCierre);
    await pedir(USUARIOS.colega, "POST", `${cierres}/${confirmado.id}/confirmacion`, undefined, 200);

    const informe = await crear(
      "/bienes/informes-conjuntos",
      { linea: "belgrano", motivo: "Cierre por Irma Cerradora" },
      USUARIOS.reservado,
    );
    const documento = { motivo: "Documento para Delia Destinataria" };
    await crear(`/bienes/informes-conjuntos/${informe.id}/documento`, documento, USUARIOS.reservado, 200);

    const inventario = await congelarPorHttp(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP N.º 1",
    });
    const parte = { cargo: "Apoderado", fecha: "2027-03-10" };
    const deInventario = `/bienes/inventarios-iniciales/${inventario.id}`;
    const acta = await pedir(
      USUARIOS.concesionario,
      "POST",
      `${deInventario}/acta`,
      {
        archivo: comoPdf("Acta firmada"),
        constancias: [
          { ...parte, parte: "concesionario", representante: "Juan Gómez", documento: "DNI 20111222" },
          { ...parte, parte: "concedente", representante: "Laura Díaz" },
          { ...parte, parte: "bcyl", representante: "Pedro Ruiz" },
        ],
      },
      201,
    );
    const verificado = await crear(`${deInventario}/verificacion`, {}, USUARIOS.cnrt, 200);
    expect(verificado).toMatchObject({ integro: true, actaCargada: true });
    respuestas.push(acta.body, (await pedir(USUARIOS.cnrt, "GET", deInventario, undefined, 200)).body);

    const reclamo = await crear("/bienes/reclamos", {
      bienId,
      fecha: "2027-03-11",
      referencia: "Nota CNRT GI 12/2027",
      descripcion: "Reclama por Ulises Vecino",
    });
    const deReclamo = `/bienes/reclamos/${reclamo.id}`;
    await editar(deReclamo, { version: 1, descripcion: "Reclama por Vera Vecina" });
    await crear(`${deReclamo}/constatacion`, {
      estadoConstatado: "bueno",
      constatadaPor: { nombre: "Ana Constatadora", cargo: "Inspectora de la CNRT" },
      fechaDeConstatacion: "2027-03-12",
      archivo: comoPdf("Acta de constatación"),
    });
    await pedir(USUARIOS.colega, "POST", `${deReclamo}/constatacion/confirmacion`, undefined, 201);
    const constatado = await crear(`${deReclamo}/verificacion`, {}, USUARIOS.cnrt, 200);
    expect(constatado).toMatchObject({ integro: true });
  });

  it("REQ-PLA-003: ninguno queda en la auditoría ni en los eventos; cada uno está en la tabla y la auditoría lleva su id", async () => {
    const guardado = await todoLoGuardado();
    const filas = await textos();
    for (const valor of [...RESERVADOS, ...EN_SU_TABLA]) expect.soft(guardado, valor).not.toContain(valor);
    for (const valor of RESERVADOS) {
      const suyas = filas.filter((f) => f.texto === valor);
      expect.soft(suyas.length, valor).toBeGreaterThan(0);
      for (const { id } of suyas) expect.soft(guardado, valor).toContain(id);
    }
    // Cada fila está nombrada en la auditoría del registro que dice, y ninguna más se guardó.
    const registros = await auditoria();
    for (const { id, recurso } of filas) {
      const queLaNombran = registros.filter((r) => JSON.stringify(r).includes(id));
      expect.soft(new Set(queLaNombran.map((r) => r.recurso)), id).toEqual(new Set([recurso]));
    }
    expect([...new Set(filas.map((f) => f.campo))].sort()).toEqual([
      "archivo",
      "constancias[].documento",
      "contratosYGravamenes[].descripcion",
      "contratosYGravamenes[].referencia",
      "descripcion",
      "detalle",
      "estadoJuridico",
      "fotos[].autor",
      "fotos[].nombre",
      "motivo",
      // T1-536: los del cierre manual de las fotos.
      "motivoDelRechazo",
      "motivoDelRetiro",
      "responsable",
    ]);
  });

  it("REQ-PLA-003: el nombre del archivo de una importación se guarda una vez, y cada bien lleva el id de la importación", async () => {
    const recurso = `bienes.importacion/${importacionId}`;
    const [importacion] = await auditoria(recurso);
    expect(importacion?.despues?.archivo).toBe(RESERVADO);
    expect(await reconstruido(importacion?.despues)).toEqual({ archivo: "Anexo 3 de Zulma Importadora.csv" });
    expect((await textos()).filter((f) => f.campo === "archivo")).toHaveLength(1);
    const bienes = importacion?.despues?.bienes as { bienId: string }[];
    expect(bienes).toHaveLength(2);
    for (const { bienId } of bienes) {
      const [alta] = await auditoria(`bienes.bien/${bienId}`);
      // El texto de la fila es la transcripción del anexo público: queda en claro.
      expect(alta?.despues).toMatchObject({
        importacionId,
        origen: { origen_anexo: 3, origen_archivo: RESERVADO, origen_texto: expect.stringContaining("FORD;F100") },
      });
      // En la base sigue el nombre: la marca de la columna lo saca de la exportación sin los reservados.
      const { rows } = await sql`select origen_archivo from bienes.bienes where id = ${bienId}`.execute(entorno.db);
      expect(rows).toEqual([{ origen_archivo: "Anexo 3 de Zulma Importadora.csv" }]);
    }
    const { rows } = await sql<{ version: number; archivo: string }>`
      select version, datos->>'archivo' as archivo from eventos.outbox
       where tipo = 'bienes.anexo-importado'`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ version: 1, archivo: RESERVADO }]);
  });

  it("REQ-PLA-003: quien firma el acta y quien constata quedan en la auditoría con nombre, cargo y a quién representan, sin el documento", async () => {
    const [carga] = (await auditoria("bienes.inventario-inicial/%")).filter((r) => r.accion === "cargar-acta");
    const id = expect.stringMatching(/^tau_/);
    expect(carga?.despues?.constancias).toEqual([
      { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10", documentoId: id },
      { parte: "concedente", representante: "Laura Díaz", cargo: "Apoderado", fecha: "2027-03-10" },
      { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Apoderado", fecha: "2027-03-10" },
    ]);
    const [constatacion] = (await auditoria("bienes.reclamo/%")).filter((r) => r.accion === "adjuntar-constatacion");
    expect(constatacion?.despues?.constatadaPor).toEqual({
      nombre: "Ana Constatadora",
      cargo: "Inspectora de la CNRT",
    });
    const guardado = await todoLoGuardado();
    for (const valor of EN_CLARO) expect(guardado).toContain(valor);
    // Ninguna ruta devuelve el documento.
    for (const cuerpo of respuestas) expect(cuerpo).not.toContain("20111222");
  });
});

describe("al editar, no se pierde lo que decía", () => {
  it("REQ-PLA-003: el antes y el después se reconstruyen con los ids que lleva la auditoría, y lo que no cambió repite su id", async () => {
    const bienId = await nuevoBien({ linea: "urquiza", ramal: "u1" });
    const { id } = await crear("/bienes/relevamientos", relevado(bienId, { responsable: "Primera Persona" }));
    await editar(`/bienes/relevamientos/${id}`, { version: 1, responsable: "Segunda Persona" });
    await editar(`/bienes/relevamientos/${id}`, { version: 2, responsable: null, existencia: "no_relevada" });
    const [alta, edicion, borrado] = await auditoria(`bienes.relevamiento/${id}`);
    const comunes = {
      estadoJuridico: "En litigio con Raúl Litigante",
      "contratosYGravamenes[0].descripcion": "Alquiler a Inés Inquilina",
      "contratosYGravamenes[0].referencia": "Expte. de Omar Expediente",
      "contratosYGravamenes[1].descripcion": "Servidumbre de paso",
    };
    const primera = { responsable: "Primera Persona", ...comunes };
    const segunda = { responsable: "Segunda Persona", ...comunes };
    expect(alta?.antes).toBeNull();
    expect(await reconstruido(alta?.despues)).toEqual(primera);
    expect(await reconstruido(edicion?.antes)).toEqual(primera);
    expect(await reconstruido(edicion?.despues)).toEqual(segunda);
    expect(await reconstruido(borrado?.antes)).toEqual(segunda);
    expect(await reconstruido(borrado?.despues)).toEqual(comunes);
    expect(borrado?.despues?.responsable).toBeNull();
    expect(alta?.despues).toMatchObject({
      estadoFisico: "Bueno",
      estadoJuridico: RESERVADO,
      responsable: RESERVADO,
      contratosYGravamenes: [
        { tipo: "contrato", descripcion: RESERVADO, referencia: RESERVADO },
        { tipo: "gravamen", descripcion: RESERVADO, referencia: null },
      ],
    });
    expect(edicion?.antes?.textosGuardados).toEqual(alta?.despues?.textosGuardados);
    // La lectura por la API sigue devolviendo lo cargado: lo que cambia es lo que se audita.
    const leido = await pedir(USUARIOS.concesionario, "GET", `/bienes/relevamientos/${id}`, undefined, 200);
    expect(leido.json()).toMatchObject({ estadoJuridico: comunes.estadoJuridico, responsable: null });
    // Un solo guardado por valor distinto.
    expect((await textos()).filter((f) => f.recurso === `bienes.relevamiento/${id}`)).toHaveLength(6);
  });

  it("REQ-PLA-003: si la auditoría falla, tampoco queda el texto guardado", async () => {
    const bienId = await nuevoBien({ linea: "urquiza", ramal: "u1" });
    await sql`create function public.rechazar_de_prueba() returns trigger language plpgsql as
      $$ begin raise exception 'auditoría caída'; end; $$`.execute(entorno.dbAdmin);
    await sql`create trigger rechazar_de_prueba before insert on auditoria.registro
      for each row execute function public.rechazar_de_prueba()`.execute(entorno.dbAdmin);
    try {
      const pedido = relevado(bienId, { responsable: "Nadie Guardado" });
      await pedir(USUARIOS.concesionario, "POST", "/bienes/relevamientos", pedido, 500);
    } finally {
      await sql`drop trigger rechazar_de_prueba on auditoria.registro`.execute(entorno.dbAdmin);
      await sql`drop function public.rechazar_de_prueba()`.execute(entorno.dbAdmin);
    }
    expect((await textos()).filter((f) => f.texto === "Nadie Guardado")).toEqual([]);
  });

  it("REQ-BIE-004: un motivo de lectura que la base no puede guardar es un 422, y no se lee nada", async () => {
    const bienId = await nuevoBien({ linea: "urquiza", ramal: "u1" });
    const ocupacion = await crear("/bienes/ocupaciones", {
      bienId,
      zona: { tramo: { ramal: "u1", kmDesde: 20, kmHasta: 20.1 } },
      caracter: "usurpacion",
      ocupante: "Juan Carlos Pereyra",
    });
    const url = `/bienes/ocupaciones/${ocupacion.id}/ocupante/lecturas`;
    const respuesta = await pedir(USUARIOS.reservado, "POST", url, { motivo: "Motivo \u0000" }, 422);
    expect(respuesta.json()).toMatchObject({ codigo: "validacion", errores: [{ campo: "motivo" }] });
    expect(respuesta.body).not.toContain("Pereyra");
  });
});

describe("la ayuda de cada campo", () => {
  it("REQ-PLA-003: el OpenAPI pide no escribir datos de personas en lo que queda en claro, y el documento va en su campo", async () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody: { content: Record<string, { schema: unknown }> } }>>;
    };
    const cuerpo = (ruta: string, metodo = "post") => {
      const schema = paths[ruta]?.[metodo]?.requestBody.content["application/json"]?.schema;
      expect(schema, `${metodo} ${ruta}`).toBeDefined();
      return schema as Esquema;
    };
    type Esquema = { description?: string; properties: Record<string, Esquema>; items: Esquema };
    const campo = (esquema: Esquema, camino: string) =>
      camino.split(".").reduce((e, paso) => (paso === "[]" ? e.items : e.properties[paso]) as Esquema, esquema);
    const AYUDA = /no escribas nombres ni datos de personas/i;
    const enClaro: [string, string[], string?][] = [
      ["/bienes/inventario", ["descripcion", "actoDeAfectacion.referencia"]],
      ["/bienes/inventario/{id}", ["descripcion"], "patch"],
      ["/bienes/importaciones", ["contenido"]],
      ["/bienes/relevamientos", ["estadoFisico"]],
      ["/bienes/relevamientos/{id}", ["estadoFisico"], "patch"],
      ["/bienes/observaciones", ["texto", "datoDelAnexo.campo", "datoDelAnexo.valor"]],
      ["/bienes/pedidos-de-congelamiento", ["referenciaDelActa"]],
      ["/bienes/reclamos", ["referencia"]],
    ];
    for (const [ruta, campos, metodo] of enClaro) {
      for (const c of campos) expect.soft(campo(cuerpo(ruta, metodo), c).description, `${ruta} ${c}`).toMatch(AYUDA);
    }
    expect(campo(cuerpo("/bienes/importaciones"), "archivo").description).toMatch(/reservad/i);
    // T1-536: los motivos del cierre manual de las fotos ya no quedan en claro.
    for (const ruta of ["", "/{id}/rechazo", "/{id}/retiro"]) {
      expect(campo(cuerpo(`/bienes/cierres-de-fotos${ruta}`), "motivo").description, ruta).toMatch(/reservad/i);
    }
    const constancia = campo(cuerpo("/bienes/inventarios-iniciales/{id}/acta"), "constancias.[]");
    expect(constancia.properties.representante?.description).toMatch(/solo el nombre/i);
    expect(constancia.properties.documento?.description).toMatch(/reservad/i);
    const constatadaPor = campo(cuerpo("/bienes/reclamos/{id}/constatacion"), "constatadaPor");
    expect(constatadaPor.properties.nombre?.description).toMatch(/solo el nombre/i);
    for (const persona of [constancia, constatadaPor]) {
      expect(persona.properties.cargo?.description).toMatch(/sin documento/i);
    }
  });
});
