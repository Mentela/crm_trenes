// Revisar los sucesos registrados antes de cargar la red (T1-442; REQ-RED-001; circular 5, C62; contrato 24.3): por la API y
// como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). La red es la de memoria del módulo: «cargarla» es agregarle
// un tramo después de registrar los sucesos. Los nombres son inventados.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { TramoDeLaUbicacion } from "@crm/red-ferroviaria/contratos";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { documentoDePrueba } from "../db/documentosALaCnrt.test-utils.ts";
import type { CausaDeAnulacion } from "../dominio/remisionALaCnrt.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

const RUTA = "/sucesos/revision-de-ubicaciones";
const MOTIVO = "La red de Belgrano se cargó después; lo avisó Hermenegilda Motivos";
const RESERVADO = "[reservado]";
const C3 = tramo("c3", 0, 600);
/** La única empresa cuyos usuarios pueden tener el rol de datos reservados. */
const CONCESIONARIA = "emp-revision-concesionaria";

const tramos: TramoDeLaUbicacion[] = [];
let entorno: Entorno;
let numero = 0;
let A: Usuario;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo("2027-07-08T12:00:00-03:00"),
    red: crearRedEnMemoria(tramos),
    empresaConcesionaria: CONCESIONARIA,
    conAlmacen: true,
  });
  // La API atiende con la credencial de la aplicación; las inspecciones van con la dueña (`entorno.db`).
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

beforeEach(() => {
  // Cada test con su empresa y sin red cargada.
  A = concesionarioDe(`emp-revision-${++numero}`);
  tramos.length = 0;
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (cambios: Record<string, unknown> = {}, usuario = A) =>
  ok(
    entorno.pedir(usuario, "POST", "/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "accidente",
      categoria: "descarrilamiento",
      gravedad: "accidente_leve",
      interrumpe: true,
      ...cambios,
    }),
    201,
  );

/** Con las mismas líneas y todas las empresas a la vista: los documentos a la CNRT los ve solo quien las tiene todas. */
const conTodasLasEmpresas = (usuario: Usuario) =>
  como(usuario, { empresas: SIN_RESTRICCION }, `${usuario.id}-todas-las-empresas`);

const revisar = (usuario = A, consulta = "linea=belgrano") => entorno.pedir(usuario, "GET", `${RUTA}?${consulta}`);
type Visto = { id: string; version: number; tramoId: string };
const visto = (s: { id: string; version: number }, tramoId = C3.tramoId): Visto => ({
  id: s.id,
  version: s.version,
  tramoId,
});
const confirmar = (sucesos: Visto[], usuario = A, motivo: unknown = MOTIVO) =>
  entorno.pedir(usuario, "POST", RUTA, { motivo, sucesos });

const como = (usuario: Usuario, alcance: Partial<Usuario["alcance"]>, id: string): Usuario => ({
  ...usuario,
  id,
  alcance: { ...usuario.alcance, ...alcance },
});

/** Todo lo que una escritura podría tocar: si algo cambió o se guardó a medias, se ve acá. */
async function foto() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(s) order by s.id) from sucesos.sucesos s) as sucesos,
      (select jsonb_agg(to_jsonb(r) order by r.id) from sucesos.relojes_del_suceso r) as relojes,
      (select jsonb_agg(to_jsonb(c) order by c.id) from sucesos.comunicaciones_del_suceso c) as comunicaciones,
      (select jsonb_agg(to_jsonb(d) order by d.id) from sucesos.documentos_a_la_cnrt d) as documentos,
      (select count(*)::int from sucesos.textos_de_la_auditoria) as textos,
      (select count(*)::int from sucesos.correcciones_de_ubicacion) as correcciones,
      (select count(*)::int from auditoria.registro) as auditados,
      (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.db);
  return rows[0] as Record<string, unknown>;
}

/**
 * Emite un documento a la CNRT que lleva el suceso. `documentoDePrueba` no lleva sucesos: el que lo lleva se inserta igual que
 * ese, con el id adentro.
 */
async function emitir(
  id: string,
  tipo: "parte_diario" | "registro_semestral",
  periodo: string,
  envio: "vale" | "anulado" | null,
  causa: CausaDeAnulacion = "rebotado",
) {
  const base = await documentoDePrueba(entorno.db, {
    empresa: A.empresa,
    linea: "belgrano",
    tipo,
    periodo,
    emitidoEn: "2027-07-09T08:00:00-03:00",
  });
  const nuevo = `inf_${crypto.randomUUID()}`;
  await sql`insert into sucesos.documentos_a_la_cnrt
    select (jsonb_populate_record(d, jsonb_build_object('id', ${nuevo}::text, 'version_plantilla', 2,
      'sucesos', jsonb_build_array(${id}::text)))).* from sucesos.documentos_a_la_cnrt d
    where d.id = ${base.documento_id}`.execute(entorno.db);
  if (!envio) return;
  const envioId = `env_${crypto.randomUUID()}`;
  await entorno.db
    .insertInto("sucesos.envios_a_la_cnrt")
    .values({
      id: envioId,
      empresa_id: A.empresa,
      linea: "belgrano",
      tipo,
      periodo,
      ...base,
      documento_id: nuevo,
      enviado_en: "2027-07-09T09:00:00-03:00",
      registrado_por: "usuario:so",
      conservar_hasta: "2087-02-28",
    })
    .execute();
  if (envio === "vale") return;
  await entorno.db
    .insertInto("sucesos.anulaciones_de_envio_a_la_cnrt")
    .values({
      id: `ane_${crypto.randomUUID()}`,
      envio_id: envioId,
      validacion_id: null,
      empresa_id: A.empresa,
      linea: "belgrano",
      causa,
      motivo: "El correo rebotó",
      anulado_por: "usuario:so",
      anulado_en: "2027-07-11T09:00:00-03:00",
      conservar_hasta: "2087-02-28",
    })
    .execute();
}

/** Lo demás en lo que puede figurar un suceso, uno de cada uno, más una comunicación sin enviar. */
async function presentarYComunicar(id: string) {
  for (const [tipo, enviada] of [
    ["hecho_relevante", "2027-07-08T10:00:00-03:00"],
    ["aseguradora", null],
  ] as const) {
    await sql`insert into sucesos.comunicaciones_del_suceso
      (id, suceso_id, tipo, destinatario, canal, asunto, texto, huella, enviada_en, conservar_hasta, registrado_por)
      values (${`com_${crypto.randomUUID()}`}, ${id}, ${tipo}, 'Mesa de entradas', 'nota', 'Aviso', 'Texto',
        ${"a".repeat(64)}, ${enviada}, '2087-02-28', 'usuario:so')`.execute(entorno.db);
  }
  await sql`insert into sucesos.avisos_del_suceso
    (id, suceso_id, tipo, destino, motivo, norma, obligatorio, destinatario, canal, enviado_en, conservar_hasta, registrado_por)
    values (${`avi_${crypto.randomUUID()}`}, ${id}, 'derivacion', 'cnrt', 'Accidente', 'SO-PE-001 V.2', true, 'Guardia',
      'telefono', now(), '2087-02-28', 'usuario:so')`.execute(entorno.db);
  const vinculo = `vcp_${crypto.randomUUID()}`;
  await sql`insert into sucesos.vinculos_con_convenio (id, suceso_id, convenio, tren, conservar_hasta, registrado_por)
    values (${vinculo}, ${id}, 'salta-2025', 'Tren 101', '2087-02-28', 'usuario:so')`.execute(entorno.db);
  await sql`insert into sucesos.demandas_del_suceso
    (id, suceso_id, vinculo_id, tipo, referencia, recibida_en, plazo, conservar_hasta, registrado_por, aviso_enviado_en,
      aviso_medio, aviso_destinatario, copia_nombre, copia_huella, constancia_referencia, constancia_huella,
      aviso_registrado_por, aviso_registrado_en)
    values (${`dem_${crypto.randomUUID()}`}, ${id}, ${vinculo}, 'demanda', 'Expte. 1/2027', '2027-07-08T09:00:00-03:00',
      '2_dias_habiles', '2087-02-28', 'usuario:legales', '2027-07-08T10:00:00-03:00', 'carta_documento', 'Mesa de entradas',
      'demanda.pdf', ${"a".repeat(64)}, 'CD 1', ${"b".repeat(64)}, 'usuario:legales', now())`.execute(entorno.db);
  await sql`insert into sucesos.expedientes_del_suceso
    (id, suceso_id, presentado_en, presentado_por, conservar_hasta, registrado_por)
    values (${`exp_${crypto.randomUUID()}`}, ${id}, now(), 'usuario:so', '2087-02-28', 'usuario:so')`.execute(
    entorno.db,
  );
}

type FilaExportada = Record<string, string | null>;
/** Las filas de una tabla de una exportación en JSON. */
const filasDe = (paquete: { archivos: { archivo: string; contenido: string }[] }, tabla: string): FilaExportada[] =>
  JSON.parse(paquete.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null");
const expediente = (id: string, usuario: Usuario, incluirReservados = false) =>
  ok(
    entorno.pedir(usuario, "POST", `/sucesos/${id}/exportacion`, {
      autoridad: "Junta de Seguridad en el Transporte",
      motivo: "Nota 442",
      formato: "json",
      incluirReservados,
    }),
  );

const cerrar = (id: string) =>
  sql`update sucesos.sucesos set estado = 'cerrado', cerrado_en = now(), cerrado_por = 'usuario:so' where id = ${id}`.execute(
    entorno.db,
  );

it("REQ-RED-001: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("la vista previa", () => {
  it("REQ-RED-001: muestra solo los que cambiarían, con el valor de ahora y el propuesto, y no escribe nada", async () => {
    const cambia = await alta();
    await alta({ km: 700 });
    expect(cambia).toMatchObject({ fueraDeLaConcesion: true, tramoId: null });
    expect(await ok(revisar())).toEqual({ sucesos: [], revisados: 2, siguiente: null });

    tramos.push(C3);
    const yaAdentro = await alta();
    expect(yaAdentro.fueraDeLaConcesion).toBe(false);
    const antes = await foto();
    entorno.red.consultas.length = 0;
    const previa = await ok(revisar());
    expect(previa).toEqual({
      sucesos: [
        {
          id: cambia.id,
          numero: cambia.numero,
          empresaId: A.empresa,
          linea: "belgrano",
          ramal: "c3",
          km: 210.5,
          horaSuceso: cambia.horaSuceso,
          estado: "registrado",
          version: 1,
          actual: { fueraDeLaConcesion: true, tramoId: null },
          propuesto: { fueraDeLaConcesion: false, tramoId: C3.tramoId },
          tramo: { linea: "belgrano", ramal: "c3", kmDesde: 0, kmHasta: 600 },
          impedimento: null,
          figuraEn: [],
          noSeMuestran: ["parte_diario", "registro_semestral"],
        },
      ],
      revisados: 2,
      siguiente: null,
    });
    // Se ubica como el alta: por el puerto de la red, a la fecha del suceso y en la transacción.
    expect(entorno.red.consultas.map(({ km, fecha, enTransaccion }) => ({ km, fecha, enTransaccion }))).toEqual(
      expect.arrayContaining([
        { km: 210.5, fecha: "2027-07-08", enTransaccion: true },
        { km: 700, fecha: "2027-07-08", enTransaccion: true },
      ]),
    );
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: cargar la red no corrige nada por su cuenta, y un tramo que empezó después del suceso no lo mete en la concesión", async () => {
    const { id } = await alta();
    tramos.push({ ...C3, vigenteDesde: "2027-07-09" });
    expect(await ok(revisar())).toMatchObject({ sucesos: [], revisados: 1 });
    tramos.splice(0, 1, C3);
    expect(await ok(entorno.pedir(A, "GET", `/sucesos/${id}`))).toMatchObject({ fueraDeLaConcesion: true, version: 1 });
  });

  it("REQ-RED-001: va por páginas; una página sin nada para cambiar igual dice si hay otra", async () => {
    const sucesos = [await alta({ km: 700 }), await alta({ km: 10 }), await alta({ km: 20 })];
    tramos.push(C3);
    const vistos: string[] = [];
    let revisados = 0;
    let consulta = "linea=belgrano&limite=1";
    for (let paginas = 0; paginas < 3; paginas++) {
      const pagina = await ok(revisar(A, consulta));
      revisados += pagina.revisados;
      vistos.push(...pagina.sucesos.map((s: { id: string }) => s.id));
      if (paginas === 2) expect(pagina.siguiente).toBeNull();
      else expect(pagina.siguiente).toMatch(/^suc_/);
      consulta = `linea=belgrano&limite=1&despuesDe=${pagina.siguiente}`;
    }
    expect(revisados).toBe(3);
    expect(vistos).toEqual([sucesos[1].id, sucesos[2].id].sort());
    expect((await revisar(A, "linea=belgrano&limite=51")).statusCode).toBe(400);
    expect((await revisar(A, "")).statusCode).toBe(400);
  });

  it("REQ-RED-001: dice en qué documentos presentados o comunicaciones figura cada suceso", async () => {
    const { id } = await alta();
    await alta();
    await emitir(id, "parte_diario", "2027-07-08", "vale");
    await emitir(id, "parte_diario", "2027-07-09", null);
    await emitir(id, "registro_semestral", "1", "anulado");
    await presentarYComunicar(id);
    await ok(
      entorno.pedir(A, "POST", `/sucesos/${id}/exportacion`, { autoridad: "Junta de Seguridad", motivo: "Nota 442" }),
    );
    tramos.push(C3);
    const { sucesos: deLaLinea } = await ok(revisar(conTodasLasEmpresas(A)));
    const sucesos = deLaLinea.filter((s: { empresaId: string }) => s.empresaId === A.empresa);
    const figuraEn = Object.fromEntries(sucesos.map((s: { id: string; figuraEn: unknown }) => [s.id, s.figuraEn]));
    expect(Object.values(figuraEn)).toContainEqual([]);
    expect(figuraEn[id]).toEqual([
      { documento: "aviso", cantidad: 1, enviados: 1 },
      { documento: "aviso_de_demanda", cantidad: 1, enviados: 1 },
      { documento: "comunicacion", cantidad: 1, enviados: 1 },
      { documento: "expediente_presentado", cantidad: 1, enviados: 1 },
      { documento: "parte_diario", cantidad: 2, enviados: 1 },
      { documento: "pedido_de_autoridad", cantidad: 1, enviados: null },
      { documento: "registro_semestral", cantidad: 1, enviados: 0 },
    ]);
    // Ni el destinatario, ni la autoridad, ni el motivo del pedido.
    expect(JSON.stringify(sucesos)).not.toMatch(/Mesa de entradas|Junta de Seguridad|Nota 442/);

    // Corregirlo no cambia ninguno.
    const antes = await foto();
    await ok(confirmar([visto({ id, version: 1 })]));
    const despues = await foto();
    for (const que of ["comunicaciones", "documentos", "relojes"]) expect(despues[que], que).toEqual(antes[que]);
    expect(sucesos).toHaveLength(2);
  });
});

describe("lo que no se ve en el resto del módulo", () => {
  const DOCUMENTOS_A_LA_CNRT = ["parte_diario", "registro_semestral"];
  const LOS_QUE_VE_QUIEN_LEE_EL_SUCESO = [
    { documento: "aviso", cantidad: 1, enviados: 1 },
    { documento: "aviso_de_demanda", cantidad: 1, enviados: 1 },
    { documento: "comunicacion", cantidad: 1, enviados: 1 },
    { documento: "expediente_presentado", cantidad: 1, enviados: 1 },
  ];
  const subcontratista = (empresa: string) =>
    como(subcontratistaDe(empresa, []), { ramales: SIN_RESTRICCION }, `u-sub-linea-${empresa}`);

  it.each([
    ["operador", operadorDe],
    ["subcontratista", subcontratista],
    ["concesionario limitado a su empresa", concesionarioDe],
  ])(
    "REQ-RED-001: a un %s no le dice si hay partes diarios o registros semestrales con su suceso: la respuesta es la misma con y sin ellos",
    async (_rol, usuarioDe) => {
      const usuario = usuarioDe(A.empresa);
      const { id } = await alta({}, usuario);
      tramos.push(C3);
      const sin = await revisar(usuario);
      expect((await ok(Promise.resolve(sin))).sucesos).toMatchObject([
        { id, figuraEn: [], noSeMuestran: expect.arrayContaining(DOCUMENTOS_A_LA_CNRT) },
      ]);
      await emitir(id, "parte_diario", "2027-07-08", "vale");
      await emitir(id, "parte_diario", "2027-07-09", null);
      await emitir(id, "registro_semestral", "1", "anulado");
      const con = await revisar(usuario);
      expect(con.statusCode).toBe(200);
      expect(con.body).toBe(sin.body);
      // La misma regla que las rutas de esos documentos: un listado vacío.
      expect(
        (await ok(entorno.pedir(usuario, "GET", "/sucesos/documentos-a-la-cnrt?linea=belgrano"))).documentos,
      ).toEqual([]);
    },
  );

  it.each([
    ["operador", operadorDe],
    ["subcontratista", subcontratista],
    [
      "concesionario de otra empresa con la línea entera",
      (e: string) => conTodasLasEmpresas(concesionarioDe(`${e}-otra`)),
    ],
  ])(
    "REQ-RED-001: a un %s no le dice si una autoridad pidió el expediente: la respuesta es la misma antes y después",
    async (_rol, usuarioDe) => {
      const usuario = usuarioDe(A.empresa);
      const { id } = await alta();
      tramos.push(C3);
      const delSuceso = async () =>
        (await ok(revisar(usuario))).sucesos.find((s: { id: string }) => s.id === id) as Record<string, unknown>;
      const sin = await delSuceso();
      expect(sin).toMatchObject({ figuraEn: [], noSeMuestran: expect.arrayContaining(["pedido_de_autoridad"]) });
      const pedido = { autoridad: "Junta de Seguridad", motivo: "Nota 442" };
      // Es la regla de la exportación: el expediente para la autoridad es del concesionario del suceso (contrato 7.6.4.2).
      expect((await entorno.pedir(usuario, "POST", `/sucesos/${id}/exportacion`, pedido)).statusCode).toBe(403);
      await ok(entorno.pedir(A, "POST", `/sucesos/${id}/exportacion`, pedido));
      expect(await delSuceso()).toEqual(sin);
      expect((await ok(revisar())).sucesos).toMatchObject([
        { figuraEn: [{ documento: "pedido_de_autoridad", cantidad: 1, enviados: null }] },
      ]);
    },
  );

  it.each([
    ["operador", operadorDe],
    ["subcontratista", subcontratista],
  ])(
    "REQ-RED-001: un %s ve las comunicaciones, los avisos, los avisos de demanda y el expediente presentado, como en sus rutas",
    async (_rol, usuarioDe) => {
      const usuario = usuarioDe(A.empresa);
      const { id } = await alta({}, usuario);
      await presentarYComunicar(id);
      tramos.push(C3);
      const leer = async (ruta: string) => ok(entorno.pedir(usuario, "GET", ruta));
      expect((await leer("/sucesos/comunicaciones")).comunicaciones).toHaveLength(2);
      expect((await leer("/sucesos/avisos")).avisos).toHaveLength(1);
      expect((await leer("/sucesos/demandas")).demandas).toHaveLength(1);
      expect((await leer(`/sucesos/${id}/expediente`)).presentadoEn).not.toBeNull();
      expect((await ok(revisar(usuario))).sucesos).toMatchObject([
        {
          figuraEn: LOS_QUE_VE_QUIEN_LEE_EL_SUCESO,
          noSeMuestran: ["parte_diario", "pedido_de_autoridad", "registro_semestral"],
        },
      ]);
    },
  );

  it.each([
    ["operador", operadorDe],
    ["subcontratista", subcontratista],
  ])(
    "REQ-SUC-014 y REQ-SUC-018: a un %s que ve todas las empresas le cuenta solo los partes y registros con un envío registrado, también anulado",
    async (_rol, usuarioDe) => {
      const usuario = conTodasLasEmpresas(usuarioDe(A.empresa));
      const interno = conTodasLasEmpresas(A);
      const { id } = await alta();
      tramos.push(C3);
      const figuraEn = async (quien: Usuario) =>
        (await ok(revisar(quien))).sucesos.find((s: { id: string }) => s.id === id)?.figuraEn;
      expect(await figuraEn(usuario)).toEqual([]);
      await emitir(id, "parte_diario", "2027-07-08", null);
      await emitir(id, "registro_semestral", "1", null);
      expect(await figuraEn(usuario)).toEqual([]);
      // El concesionario los sigue viendo desde que se emiten.
      expect(await figuraEn(interno)).toEqual([
        { documento: "parte_diario", cantidad: 1, enviados: 0 },
        { documento: "registro_semestral", cantidad: 1, enviados: 0 },
      ]);
      await emitir(id, "parte_diario", "2027-07-09", "vale");
      await emitir(id, "registro_semestral", "2", "anulado");
      expect(await figuraEn(usuario)).toEqual([
        { documento: "parte_diario", cantidad: 1, enviados: 1 },
        { documento: "registro_semestral", cantidad: 1, enviados: 0 },
      ]);
      // T1-553: con el envío anulado porque ese documento no se mandó, no; por otra causa, sí.
      await emitir(id, "parte_diario", "2027-07-10", "anulado", "cargado_por_error");
      await emitir(id, "registro_semestral", "3", "anulado", "documento_equivocado");
      expect(await figuraEn(usuario)).toEqual([
        { documento: "parte_diario", cantidad: 1, enviados: 1 },
        { documento: "registro_semestral", cantidad: 1, enviados: 0 },
      ]);
      await emitir(id, "parte_diario", "2027-07-11", "anulado", "otra");
      expect(await figuraEn(usuario)).toEqual([
        { documento: "parte_diario", cantidad: 2, enviados: 1 },
        { documento: "registro_semestral", cantidad: 1, enviados: 0 },
      ]);
      expect(await figuraEn(interno)).toEqual([
        { documento: "parte_diario", cantidad: 4, enviados: 1 },
        { documento: "registro_semestral", cantidad: 3, enviados: 0 },
      ]);
    },
  );

  it("REQ-RED-001: una lectura de los datos reservados no se cuenta ni se dice, tampoco a quien los puede leer", async () => {
    A = concesionarioDe(CONCESIONARIA);
    const reservados: Usuario = { ...A, id: `${A.id}-res`, roles: ["concesionario", "datos_reservados"] };
    const { id } = await alta({ km: 40 });
    tramos.push(C3);
    const antes = (await ok(revisar(reservados))).sucesos;
    await ok(
      entorno.pedir(reservados, "POST", `/sucesos/${id}/datos-reservados/lecturas`, { motivo: "Lo pidió Legales" }),
    );
    expect((await ok(revisar(reservados))).sucesos).toEqual(antes);
  });

  it("REQ-RED-001: de un pedido de autoridad no afirma que se entregó: uno entregado y uno rechazado salen igual, con `enviados` en null", async () => {
    const [entregado, rechazado] = [await alta(), await alta({ km: 20 })];
    for (const { id } of [entregado, rechazado]) {
      await ok(
        entorno.pedir(A, "POST", `/sucesos/${id}/evidencias`, {
          archivo: {
            tipo: "image/png",
            contenido: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64"),
          },
          capturadaEn: "2027-07-08T06:30:00-03:00",
          origenDeCaptura: "dispositivo",
          autor: "dispositivo:camara-12",
        }),
        201,
      );
    }
    // Alguien cambió la huella registrada saltando los triggers: la evidencia no coincide y no se entrega nada.
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query("update sucesos.evidencias_del_suceso set huella = $1 where suceso_id = $2", [
        "0".repeat(64),
        rechazado.id,
      ]);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    const exportar = (id: string) =>
      entorno.pedir(A, "POST", `/sucesos/${id}/exportacion`, { autoridad: "Junta de Seguridad", motivo: "Nota 442" });
    await ok(exportar(entregado.id));
    const r = await exportar(rechazado.id);
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json()).toMatchObject({ codigo: "evidencia-alterada" });
    tramos.push(C3);
    const { sucesos } = await ok(revisar());
    expect(sucesos).toHaveLength(2);
    for (const { figuraEn } of sucesos) {
      expect(figuraEn).toEqual([{ documento: "pedido_de_autoridad", cantidad: 1, enviados: null }]);
    }
  });
});

it("REQ-RED-001: en un mismo pedido no pregunta dos veces por el mismo ramal, km y fecha, ni en la vista previa ni al confirmar", async () => {
  const sucesos = [await alta(), await alta(), await alta({ km: 20 })];
  sucesos.push(await alta({ horaSuceso: "2027-07-07T06:00:00-03:00", horaConocimiento: "2027-07-07T06:10:00-03:00" }));
  tramos.push(C3);
  const preguntas = () =>
    entorno.red.consultas
      .splice(0)
      .map(({ ramal, km, fecha }) => `${ramal} ${km} ${fecha}`)
      .sort();
  const distintas = ["c3 20 2027-07-08", "c3 210.5 2027-07-07", "c3 210.5 2027-07-08"];
  preguntas();
  expect((await ok(revisar())).sucesos).toHaveLength(4);
  expect(preguntas()).toEqual(distintas);
  expect((await ok(confirmar(sucesos.map((s) => visto(s))))).corregidos).toHaveLength(4);
  expect(preguntas()).toEqual(distintas);
});

const filaDe = async (id: string) =>
  (await sql<Record<string, unknown>>`select * from sucesos.sucesos where id = ${id}`.execute(entorno.db)).rows[0];

describe("la fila entera del suceso", () => {
  it("REQ-RED-001: la vista previa la deja idéntica", async () => {
    const { id } = await alta();
    tramos.push(C3);
    const antes = await filaDe(id);
    expect((await ok(revisar())).sucesos).toHaveLength(1);
    expect(await filaDe(id)).toEqual(antes);
  });

  it("REQ-RED-001: la confirmación cambia solo la marca, el tramo, la versión y la hora de actualización: el ramal, el km y todo lo demás quedan idénticos", async () => {
    const { id } = await alta({ clima: "Lluvia", tren: "Tren 101", otrosDatos: "Cerco roto" });
    tramos.push(C3);
    const antes = await filaDe(id);
    expect(antes).toMatchObject({
      ramal: "c3",
      km: "210.500",
      fuera_de_la_concesion: true,
      tramo_id: null,
      version: 1,
    });
    await ok(confirmar([visto({ id, version: 1 })]));
    const despues = await filaDe(id);
    expect(despues).toEqual({
      ...antes,
      fuera_de_la_concesion: false,
      tramo_id: C3.tramoId,
      version: 2,
      actualizado_en: expect.any(Date),
    });
    expect(Number(despues?.actualizado_en)).toBeGreaterThan(Number(antes?.actualizado_en));
  });
});

describe("la confirmación", () => {
  it("REQ-RED-001: corrige los que se vieron; quedan el valor anterior, el nuevo, quién y cuándo, y el motivo solo en su tabla", async () => {
    const [uno, otro] = [await alta(), await alta({ km: 20 })];
    const sinPedir = await alta({ km: 30 });
    tramos.push(C3);
    const antes = await foto();
    const { sucesos } = await ok(revisar());
    expect(sucesos).toHaveLength(3);
    const elegidos = sucesos.filter((s: { id: string }) => s.id !== sinPedir.id);
    const respuesta = await ok(
      confirmar(
        elegidos.map((s: { id: string; version: number; propuesto: { tramoId: string } }) =>
          visto(s, s.propuesto.tramoId),
        ),
      ),
    );
    const cambio = {
      anterior: { fueraDeLaConcesion: true, tramoId: null },
      nuevo: { fueraDeLaConcesion: false, tramoId: C3.tramoId },
    };
    expect(respuesta.corregidos).toHaveLength(2);
    expect(respuesta.corregidos).toEqual(
      expect.arrayContaining([uno, otro].map(({ id, numero }) => ({ id, numero, version: 2, ...cambio }))),
    );
    for (const { id } of [uno, otro]) {
      expect(await ok(entorno.pedir(A, "GET", `/sucesos/${id}`))).toMatchObject({ ...cambio.nuevo, version: 2 });
      const { rows } = await sql<{ actor: string; antes: object; despues: Record<string, unknown>; en: Date }>`
        select actor, antes, despues from auditoria.registro
        where recurso = ${`sucesos.suceso/${id}`} and accion = 'modificar'`.execute(entorno.db);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor: `usuario:${A.id}`,
        antes: { ...cambio.anterior, version: 1 },
        despues: { ...cambio.nuevo, version: 2, motivo: RESERVADO },
      });
      expect(await entorno.textosGuardados(rows[0]?.despues)).toEqual({ motivo: MOTIVO });
      const eventos = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id);
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toMatchObject({ fueraDeLaConcesion: false, cambios: ["fueraDeLaConcesion", "tramoId"] });
      expect(eventos[0]).not.toHaveProperty("motivo");
    }
    expect(await ok(entorno.pedir(A, "GET", `/sucesos/${sinPedir.id}`))).toMatchObject({
      fueraDeLaConcesion: true,
      version: 1,
    });
    // Ningún plazo se mueve ni se abre.
    expect((await foto()).relojes).toEqual(antes.relojes);

    const { rows: textos } = await sql`
      select tipo, recurso, suceso_id, registrado_por, conservar_hasta::text from sucesos.textos_de_la_auditoria
      where suceso_id = ${uno.id}`.execute(entorno.db);
    expect(textos).toEqual([
      {
        tipo: "motivo_de_correccion",
        recurso: `sucesos.suceso/${uno.id}`,
        suceso_id: uno.id,
        registrado_por: `usuario:${A.id}`,
        conservar_hasta: uno.conservarHasta,
      },
    ]);
    const { rows: rastro } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
    const huella = createHash("sha256").update(MOTIVO).digest("hex");
    expect(rastro.filter(({ fila }) => fila.includes("Hermenegilda") || fila.includes(huella))).toEqual([]);
  });

  it.each(["informado", "normalizado", "en_investigacion"])(
    "REQ-RED-001: uno %s también se corrige, y de su fila cambian solo la marca, el tramo, la versión y la hora de actualización",
    async (estado) => {
      const { id } = await alta({ clima: "Lluvia", tren: "Tren 101", otrosDatos: "Cerco roto" });
      await sql`update sucesos.sucesos set estado = ${estado}, datos_faltantes = '{}' where id = ${id}`.execute(
        entorno.db,
      );
      tramos.push(C3);
      const antes = await filaDe(id);
      expect(antes).toMatchObject({ estado, ramal: "c3", km: "210.500", fuera_de_la_concesion: true, version: 1 });
      expect((await ok(revisar())).sucesos).toMatchObject([{ estado, impedimento: null }]);
      await ok(confirmar([visto({ id, version: 1 })]));
      expect(await filaDe(id)).toEqual({
        ...antes,
        fuera_de_la_concesion: false,
        tramo_id: C3.tramoId,
        version: 2,
        actualizado_en: expect.any(Date),
      });
      expect(await ok(entorno.pedir(A, "GET", `/sucesos/${id}`))).toMatchObject({ estado, fueraDeLaConcesion: false });
    },
  );

  it("REQ-RED-001: uno cerrado y uno de un ramal de otra línea se muestran con su impedimento y no se corrigen", async () => {
    const [cerrado, deOtraLinea] = [await alta(), await alta({ ramal: "u1", km: 5 })];
    await cerrar(cerrado.id);
    const U1 = tramo("u1", 0, 10, { linea: "urquiza" });
    tramos.push(C3, U1);
    const { sucesos } = await ok(revisar());
    expect(Object.fromEntries(sucesos.map((s: Record<string, string>) => [s.id, s.impedimento]))).toEqual({
      [cerrado.id]: "cerrado",
      [deOtraLinea.id]: "ramal_de_otra_linea",
    });
    const antes = await foto();
    for (const pedido of [visto(cerrado), visto(deOtraLinea, U1.tramoId)]) {
      const r = await confirmar([pedido]);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json()).toMatchObject({ codigo: "revision-desactualizada", errores: [{ campo: "sucesos/0" }] });
    }
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: si uno cambió desde la vista previa responde 409, dice cuál y no corrige ninguno", async () => {
    const [igual, editado] = [await alta(), await alta({ km: 20 })];
    tramos.push(C3);
    await ok(entorno.pedir(A, "PATCH", `/sucesos/${editado.id}`, { version: 1, clima: "Lluvia" }));
    const antes = await foto();
    const r = await confirmar([visto(igual), visto(editado)]);
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json()).toMatchObject({ codigo: "revision-desactualizada", errores: [{ campo: "sucesos/1" }] });
    expect(r.json().errores).toHaveLength(1);
    // La red también pudo cambiar: el tramo que se vio no es el que contiene hoy la ubicación, o ya no la contiene.
    tramos.splice(0, 1, { ...C3, tramoId: "tra-c3-nuevo" });
    expect((await confirmar([visto(igual)])).statusCode).toBe(409);
    tramos.length = 0;
    expect((await confirmar([visto(igual)])).statusCode).toBe(409);
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: repetir la confirmación no cambia nada", async () => {
    const suceso = await alta();
    tramos.push(C3);
    await ok(confirmar([visto(suceso)]));
    const antes = await foto();
    expect((await confirmar([visto(suceso)])).statusCode).toBe(409);
    // Ni con la versión nueva: ya no está marcado fuera de la concesión.
    expect((await confirmar([visto({ ...suceso, version: 2 })])).statusCode).toBe(409);
    expect(await foto()).toEqual(antes);
    expect(await ok(revisar())).toEqual({ sucesos: [], revisados: 0, siguiente: null });
  });

  it("REQ-RED-001: con dos confirmaciones a la vez, en orden cruzado, entra una y la otra responde 409 sin pisar el valor anterior", async () => {
    const [uno, otro] = [await alta(), await alta({ km: 20 })];
    tramos.push(C3);
    const B = { ...A, id: `${A.id}-otra` };
    const primero = [uno.id, otro.id].sort()[0];
    let ambas: Promise<LightMyRequestResponse[]> | undefined;
    // Las dos llegan con un suceso tomado por otra conexión: ninguna puede leer lo que dejó la otra antes de esperarla.
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select 1 from sucesos.sucesos where id = ${primero} for update`.execute(trx);
      ambas = Promise.all([
        confirmar([visto(uno), visto(otro)], A, "Motivo de la primera"),
        confirmar([visto(otro), visto(uno)], B, "Motivo de la segunda"),
      ]);
      await expect
        .poll(async () => {
          const { rows } = await sql`select distinct pid from pg_locks l join pg_stat_activity a using (pid)
            where not l.granted and a.datname = current_database()`.execute(entorno.db);
          return rows.length;
        })
        .toBe(2);
    });
    const respuestas = (await ambas) ?? [];
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const gano = respuestas[0]?.statusCode === 200 ? A : B;
    for (const { id } of [uno, otro]) {
      const { rows } = await sql`
        select actor, antes->'fueraDeLaConcesion' as antes, despues->'fueraDeLaConcesion' as despues
        from auditoria.registro where recurso = ${`sucesos.suceso/${id}`} and accion = 'modificar'`.execute(entorno.db);
      expect(rows).toEqual([{ actor: `usuario:${gano.id}`, antes: true, despues: false }]);
    }
  });

  it("REQ-RED-001: la corrección, su fila en `correcciones_de_ubicacion`, el motivo, la auditoría y el evento van en una sola transacción: si uno falla no queda ninguno", async () => {
    const sucesos = [await alta(), await alta({ km: 20 })];
    tramos.push(C3);
    const antes = await foto();
    await sql`create function sucesos.falla_t442() returns trigger language plpgsql as
      $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
    try {
      for (const tabla of [
        "eventos.outbox",
        "auditoria.registro",
        "sucesos.textos_de_la_auditoria",
        "sucesos.correcciones_de_ubicacion",
      ]) {
        await sql`create trigger falla_t442 before insert on ${sql.table(tabla)}
          for each row execute function sucesos.falla_t442()`.execute(entorno.db);
        const r = await confirmar(sucesos.map((s) => visto(s)));
        await sql`drop trigger falla_t442 on ${sql.table(tabla)}`.execute(entorno.db);
        expect(r.statusCode, tabla).toBe(500);
        expect(r.body).not.toContain("Hermenegilda");
        expect(await foto(), tabla).toEqual(antes);
      }
    } finally {
      await sql`drop function sucesos.falla_t442() cascade`.execute(entorno.db);
    }
    await ok(confirmar(sucesos.map((s) => visto(s))));
    expect((await foto()).correcciones).toBe((antes.correcciones as number) + 2);
  });

  it("REQ-RED-001: sin motivo, sin sucesos, con uno repetido o con más de 50 no corrige nada", async () => {
    const suceso = await alta();
    tramos.push(C3);
    const antes = await foto();
    for (const motivo of ["", "   ", null, "con un nulo \u0000"]) {
      const r = await confirmar([visto(suceso)], A, motivo);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().errores).toMatchObject([{ campo: "motivo" }]);
    }
    expect((await entorno.pedir(A, "POST", RUTA, { sucesos: [visto(suceso)] })).statusCode).toBe(400);
    expect((await confirmar([])).statusCode).toBe(400);
    expect((await confirmar(Array.from({ length: 51 }, () => visto(suceso)))).statusCode).toBe(400);
    expect((await confirmar([visto(suceso), { ...visto(suceso), version: 2 }])).statusCode).toBe(422);
    expect(await foto()).toEqual(antes);
  });

  it("REQ-SUC-017: el expediente de un suceso corregido dice el valor anterior, el nuevo y la fecha también sin los datos reservados, y esa fila no dice quién ni por qué; el motivo sale solo con ellos", async () => {
    A = concesionarioDe(CONCESIONARIA);
    const reservados: Usuario = { ...A, id: `${A.id}-res`, roles: ["concesionario", "datos_reservados"] };
    const suceso = await alta();
    tramos.push(C3);
    // El que se entregó antes de corregir no lleva ninguna corrección.
    expect(filasDe(await expediente(suceso.id, A), "correcciones_de_ubicacion")).toEqual([]);
    await ok(confirmar([visto(suceso)]));
    const { rows } = await sql<{ en: Date }>`
      select actualizado_en as en from sucesos.sucesos where id = ${suceso.id}`.execute(entorno.db);
    for (const [usuario, incluirReservados] of [
      [A, false],
      [reservados, false],
      [reservados, true],
    ] as const) {
      const paquete = await expediente(suceso.id, usuario, incluirReservados);
      const correcciones = filasDe(paquete, "correcciones_de_ubicacion");
      // Todas las columnas: ni quién corrigió ni el motivo.
      expect(correcciones).toEqual([
        {
          id: expect.stringMatching(/^cdu_/),
          suceso_id: suceso.id,
          version: "2",
          fuera_de_la_concesion_anterior: "true",
          fuera_de_la_concesion_nueva: "false",
          tramo_anterior: null,
          tramo_nuevo: C3.tramoId,
          corregido_en: expect.any(String),
          conservar_hasta: suceso.conservarHasta,
        },
      ]);
      expect(new Date(correcciones[0]?.corregido_en ?? "")).toEqual(rows[0]?.en);
      const [fila, ...resto] = filasDe(paquete, "textos_de_la_auditoria");
      expect(resto).toEqual([]);
      expect(fila).toMatchObject({ tipo: "motivo_de_correccion", campo: "motivo", suceso_id: suceso.id });
      expect(fila?.texto).toBe(incluirReservados ? MOTIVO : undefined);
      expect(JSON.stringify(paquete).includes("Hermenegilda")).toBe(incluirReservados);
    }
  });

  it("REQ-SUC-016: la corrección sale en la exportación general con el alcance del suceso, y otra empresa no la recibe por ninguna de las dos", async () => {
    A = concesionarioDe(CONCESIONARIA);
    const suceso = await alta();
    const ajeno = concesionarioDe(`${A.empresa}-ajena`);
    const delAjeno = await alta({}, ajeno);
    tramos.push(C3);
    await ok(confirmar([visto(suceso)]));
    await ok(confirmar([visto(delAjeno)], ajeno));
    const general = async (usuario: Usuario) =>
      filasDe(
        await ok(entorno.pedir(usuario, "GET", "/sucesos/exportacion?formato=json")),
        "correcciones_de_ubicacion",
      ).map((c) => c.suceso_id);
    expect(await general(A)).toContain(suceso.id);
    expect(await general(A)).not.toContain(delAjeno.id);
    expect(await general(ajeno)).toEqual([delAjeno.id]);
    // Por el ramal, como las demás tablas del suceso.
    expect(await general(como(A, { ramales: ["c14"] }, "u-revision-c14"))).toEqual([]);

    const correcciones = filasDe(await expediente(delAjeno.id, ajeno), "correcciones_de_ubicacion");
    expect(correcciones.map((c) => c.suceso_id)).toEqual([delAjeno.id]);
    const r = await entorno.pedir(ajeno, "POST", `/sucesos/${suceso.id}/exportacion`, {
      autoridad: "Junta de Seguridad en el Transporte",
      motivo: "Nota 442",
    });
    expect(r.statusCode, r.body).toBe(404);
  });
});

describe("quién puede", () => {
  it("REQ-RED-001: sin permiso responde 403; otra empresa u otra línea, 404 sin decir que existe; y nadie corrige", async () => {
    const suceso = await alta();
    tramos.push(C3);
    const antes = await foto();
    for (const r of [await revisar(CNRT), await confirmar([visto(suceso)], CNRT)]) expect(r.statusCode).toBe(403);

    const otraEmpresa = concesionarioDe(`${A.empresa}-ajena`);
    expect(await ok(revisar(otraEmpresa))).toEqual({ sucesos: [], revisados: 0, siguiente: null });
    const otraLinea = como(A, { lineas: ["urquiza"] }, "u-otra-linea");
    const respuestas = [await revisar(otraLinea)];
    const ajenas = [
      await confirmar([visto(suceso)], otraEmpresa),
      await confirmar([visto(suceso)], otraLinea),
      // Uno que no existe, pedido por quien sí puede: la misma respuesta.
      await confirmar([visto({ id: `suc_${crypto.randomUUID()}`, version: 1 })]),
    ];
    for (const r of [...respuestas, ...ajenas]) expect(r.statusCode, r.body).toBe(404);
    const [primera, ...otras] = ajenas.map((r) =>
      JSON.stringify({ ...r.json(), instance: undefined }).replace(/suc_[0-9a-f-]{36}/g, "suc_x"),
    );
    for (const otra of otras) expect(otra).toBe(primera);
    // Un suceso ajeno mezclado con uno propio tampoco pasa.
    const propio = await alta({ km: 700 }, otraEmpresa);
    expect((await confirmar([visto(propio), visto(suceso)], otraEmpresa)).statusCode).toBe(404);
    const { sucesos, ...resto } = await foto();
    expect((sucesos as { id: string }[]).filter((s) => s.id !== propio.id)).toEqual(antes.sucesos);
    expect(resto.textos).toBe(antes.textos);
  });

  it("REQ-RED-001: pide el alcance sobre toda la línea: quien solo tiene un ramal no revisa ni corrige", async () => {
    const suceso = await alta();
    tramos.push(C3);
    const delRamal = subcontratistaDe(A.empresa, ["c3"]);
    expect((await revisar(delRamal)).statusCode).toBe(404);
    expect((await confirmar([visto(suceso)], delRamal)).statusCode).toBe(404);
  });

  it("REQ-RED-001: quien no tiene el suceso en su alcance recibe el 404 sin esperar a quien lo está editando", async () => {
    const suceso = await alta();
    tramos.push(C3);
    const otraEmpresa = concesionarioDe(`${A.empresa}-ajena`);
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select 1 from sucesos.sucesos where id = ${suceso.id} for update`.execute(trx);
      const sinEsperar = await Promise.race([
        confirmar([visto(suceso)], otraEmpresa).then((r) => r.statusCode),
        new Promise((resolver) => setTimeout(resolver, 5000, "esperó")),
      ]);
      expect(sinEsperar).toBe(404);
    });
  });
});

it("REQ-RED-001: el OpenAPI publica las dos operaciones con sus errores", () => {
  const { paths } = entorno.app.swagger() as unknown as {
    paths: Record<string, Record<string, { responses: object; description: string }>>;
  };
  const ruta = paths[RUTA];
  expect(Object.keys(ruta?.get?.responses ?? {})).toEqual(["200", "400", "401", "403", "404"]);
  expect(Object.keys(ruta?.post?.responses ?? {})).toEqual(["200", "400", "401", "403", "404", "409", "422"]);
  expect(ruta?.get?.description).toContain("No cambia nada");
  // Lo que `figuraEn` no afirma o no mira se dice en el contrato.
  const publicado = JSON.stringify(ruta?.get?.responses);
  expect(publicado).toContain("no se sabe si se entregó");
  expect(publicado).toContain("esta vista no lo consulta");
  expect(publicado).toContain("anteriores a la migración 0033");
  // Lo cerrado no cambia por decisión nuestra: el técnico 8.3 no lo dice.
  expect(publicado).not.toContain("8.3");
  expect(ruta?.post?.description).toContain("`correcciones_de_ubicacion`");
});
