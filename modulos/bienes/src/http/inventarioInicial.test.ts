// Inventario inicial del Acta de TdP (REQ-BIE-006; contrato 5.4.2 y 1.1.1.158) y línea de base de un bien (REQ-BIE-007;
// contrato 9.6.7) contra PostgreSQL real (ADR 0006), con `fastify.inject`: se congela con la huella de su contenido,
// encadenada en la auditoría y sin nada que diga que alguien firmó (ADR 0017: el acta se firma fuera del sistema y su
// PDF se carga después, `actaDelInventario.test.ts`), sale del informe conjunto cerrado con los bienes en discrepancia,
// no cambia (los cambios son versiones nuevas del inventario vivo) y la verificación detecta una alteración; el estado
// inicial y el actual de un bien a una fecha, con el deterioro respecto del inicio. Autorización por empresa, línea y
// ramal.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDeContenido } from "../dominio/huella.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const DIA = 24 * 60 * 60 * 1000;
const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OBSERVACIONES = "/bienes/observaciones";
const INFORMES = "/bienes/informes-conjuntos";
const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";
const PEDIDOS = "/bienes/pedidos-de-congelamiento";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const bien = (cambios: Record<string, unknown> = {}) =>
  crear(INVENTARIO, {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    ...cambios,
  });

const relevar = (bienId: string) =>
  crear(RELEVAMIENTOS, {
    bienId,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });

const acta = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  fechaDelActa: "2027-03-10",
  referenciaDelActa: "Acta de TdP Belgrano N.º 1",
  ...cambios,
});

/** Lo que un cliente de T1-77 todavía mandaba: el servidor ya no lo guarda ni arma firmas con eso (ADR 0017). */
const FIRMAS_DE_ANTES = [
  { parte: "concesionario", firmante: "Juan Gómez", representacion: "Apoderado", fecha: "2027-03-10" },
  { parte: "concedente", firmante: "Laura Díaz", representacion: "Ministerio de Transporte", fecha: "2027-03-10" },
  { parte: "bcyl", firmante: "Pedro Ruiz", representacion: "Gerente de BCyL", fecha: "2027-03-10" },
];

/** Todas las claves de un JSON, a cualquier profundidad. */
function claves(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(claves);
  if (valor && typeof valor === "object") {
    return Object.entries(valor).flatMap(([clave, hijo]) => [clave, ...claves(hijo)]);
  }
  return [];
}

const pedirCongelar = (usuario: Usuario, cuerpo: Record<string, unknown> = acta()) =>
  pedir(usuario, "POST", PEDIDOS, cuerpo);

const lineaDeBase = (usuario: Usuario, bienId: string, fecha?: string) =>
  pedir(usuario, "GET", `${INVENTARIO}/${bienId}/linea-de-base${fecha ? `?fecha=${fecha}` : ""}`);

/** Los inventarios y los pedidos de congelarlos. */
async function guardados() {
  const { rows } = await sql<{ inventarios: number; pedidos: number }>`
    select (select count(*)::int from bienes.inventarios_iniciales) as inventarios,
           (select count(*)::int from bienes.pedidos_de_congelamiento) as pedidos`.execute(entorno.dbAdmin);
  return rows[0];
}
const NADA = { inventarios: 0, pedidos: 0 };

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

type BienCongelado = { bienId: string; enDiscrepancia: boolean; estado: string | null; version: number };

describe("inventario inicial de Belgrano para el Acta de TdP", () => {
  let estacion: string;
  let galpon: string;
  let deUrquiza: string;
  let inventario: {
    id: string;
    huella: string;
    contenido: { bienes: BienCongelado[] };
    registro: { secuencia: number; huella: string };
  };

  beforeAll(async () => {
    estacion = (await bien({ estado: "regular" })).id;
    galpon = (await bien({ tipo: "instalacion", descripcion: "Galpón de cargas", ramal: "c14", km: 120 })).id;
    deUrquiza = (await bien({ linea: "urquiza", ramal: "u1", km: 10, estado: "bueno" })).id;
    await crear(OBSERVACIONES, {
      bienId: galpon,
      texto: "El techo está caído",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
    });
    await relevar(estacion);
    await relevar(galpon);
    const cierre = await pedir(USUARIOS.reservado, "POST", INFORMES, {
      linea: "belgrano",
      motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)",
    });
    expect(cierre.statusCode, cierre.body).toBe(201);
  });

  it("REQ-BIE-006: sin el informe conjunto cerrado de la línea no hay inventario inicial", async () => {
    const respuesta = await pedirCongelar(USUARIOS.concesionario, acta({ linea: "urquiza" }));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "informe-conjunto-abierto" });
    expect(await guardados()).toEqual(NADA);
  });

  it("REQ-BIE-006: sin la fecha y la referencia del acta no se congela nada", async () => {
    // Reemplaza a «sin la firma de las tres partes no se congela nada» (ADR 0017): las tres partes se exigen al cargar
    // el acta firmada (`actaDelInventario.test.ts`, 422 con todas las faltas), no en el congelamiento.
    const respuesta = await pedirCongelar(USUARIOS.concesionario, acta({ fechaDelActa: null, referenciaDelActa: " " }));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({
      codigo: "acta-invalida",
      errores: [{ campo: "fechaDelActa" }, { campo: "referenciaDelActa" }],
    });
    expect(await guardados()).toEqual(NADA);
  });

  it("REQ-BIE-006: el inventario se congela fechado, con la huella de su contenido encadenada en la auditoría, sin firmas armadas por el servidor y con los bienes en discrepancia", async () => {
    // El inventario es de la línea entera: quien solo ve un ramal no lo congela, y otra empresa no tiene informe.
    // El subcontratista, que además es de un solo ramal, no lo pide: es del concesionario (T1-476).
    const deUnRamal: Usuario = { ...USUARIOS.concesionario, alcance: USUARIOS.subcontratistaC3.alcance };
    expect((await pedirCongelar(deUnRamal)).statusCode).toBe(404);
    expect((await pedirCongelar(USUARIOS.subcontratistaC3)).statusCode).toBe(403);
    expect((await pedirCongelar(USUARIOS.otraEmpresa)).statusCode).toBe(422);
    expect(await guardados()).toEqual(NADA);

    // La empresa es la del usuario: un `empresaId` en el cuerpo se descarta. Las «firmas» de T1-77, también.
    const pedido = await pedirCongelar(USUARIOS.concesionario, {
      ...acta(),
      empresaId: "otra-concesionaria",
      firmas: FIRMAS_DE_ANTES,
    });
    expect(pedido.statusCode, pedido.body).toBe(201);
    expect(pedido.headers.location).toBe(`${PEDIDOS}/${pedido.json().id}`);
    expect(await guardados()).toEqual({ inventarios: 0, pedidos: 1 });
    const confirmado = await pedir(USUARIOS.colega, "POST", `${PEDIDOS}/${pedido.json().id}/confirmacion`);
    expect(confirmado.statusCode, confirmado.body).toBe(200);
    expect(await guardados()).toEqual({ inventarios: 1, pedidos: 1 });
    const creada = await pedir(
      USUARIOS.concesionario,
      "GET",
      `${INVENTARIOS_INICIALES}/${confirmado.json().inventarioId}`,
    );
    expect(creada.statusCode, creada.body).toBe(200);
    inventario = creada.json();
    expect(inventario).toMatchObject({
      empresaId: "concesionaria",
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      finDeLaLineaDeBase: "2029-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
      bienes: 2,
      enDiscrepancia: 1,
      congeladoPor: "usuario:u-colega",
      pedidoPor: "usuario:u-concesionario",
      pedidoId: pedido.json().id,
    });
    // La huella del pedido y la del inventario son la misma: se da para imprimirla en el acta; nada dice que alguien firmó (ADR 0017, A).
    expect(inventario.huella).toBe(huellaDeContenido(inventario.contenido));
    expect(inventario).toMatchObject({ acta: null, comunicaciones: [] });
    expect(pedido.json().huella).toBe(inventario.huella);
    for (const respuesta of [pedido, confirmado, creada]) {
      expect(claves(respuesta.json()).filter((c) => /firma/i.test(c))).toEqual([]);
      expect(respuesta.body).not.toContain("Juan Gómez");
    }
    // En orden de id del bien; el de Urquiza no es de esta línea.
    expect(inventario.contenido.bienes).toHaveLength(2);
    expect(inventario.contenido.bienes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ bienId: estacion, enDiscrepancia: false, estado: "regular", version: 1 }),
        expect.objectContaining({ bienId: galpon, enDiscrepancia: true, estado: null, version: 1 }),
      ]),
    );
    const enDiscrepancia = inventario.contenido.bienes.filter((b) => b.enDiscrepancia).map((b) => b.bienId);
    expect(enDiscrepancia).toEqual([galpon]);

    const { rows: eventos } = await sql<{ version: number; datos: Record<string, unknown> }>`
      select version, datos from eventos.outbox where tipo = 'bienes.inventario-inicial-congelado'`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toEqual([
      {
        version: 2,
        datos: expect.objectContaining({
          inventarioId: inventario.id,
          huella: inventario.huella,
          bienesEnDiscrepancia: [galpon],
        }),
      },
    ]);
    expect(eventos[0]?.datos).not.toHaveProperty("partes");
    // ADR 0017 (D): el congelamiento queda encadenado en la auditoría y el inventario guarda su secuencia y su huella.
    const { rows: auditoria } = await sql<{ accion: string; secuencia: string; huella: string; despues: unknown }>`
      select accion, secuencia, huella, despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventario.id}`}`.execute(entorno.dbAdmin);
    expect(auditoria).toEqual([
      {
        accion: "congelar",
        secuencia: String(inventario.registro.secuencia),
        huella: inventario.registro.huella,
        despues: expect.objectContaining({ id: inventario.id, huella: inventario.huella }),
      },
    ]);
  });

  it("REQ-BIE-006: después de congelado no se modifica: otro congelamiento es 409 y un cambio del bien es una versión nueva del inventario vivo", async () => {
    for (const usuario of [USUARIOS.concesionario, USUARIOS.colega]) {
      const otra = await pedirCongelar(usuario);
      expect([otra.statusCode, otra.json().codigo]).toEqual([409, "conflicto"]);
    }
    expect(await guardados()).toEqual({ inventarios: 1, pedidos: 1 });
    entorno.reloj.avanzar(DIA); // 2027-03-11
    const cambio = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${estacion}`, {
      version: 1,
      estado: "malo",
    });
    expect(cambio.statusCode, cambio.body).toBe(200);
    expect(cambio.json()).toMatchObject({ version: 2, estado: "malo" });

    const leido = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIOS_INICIALES}/${inventario.id}`);
    expect(leido.statusCode).toBe(200);
    expect(leido.json()).toEqual(inventario);
    const verificacion = await pedir(USUARIOS.cnrt, "POST", `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`);
    expect(verificacion.statusCode, verificacion.body).toBe(200);
    // Sin el acta cargada, la verificación compara contra la huella guardada y el registro del congelamiento, y dice
    // que falta el acta y la comunicación de la huella.
    expect(verificacion.json()).toEqual({
      inventarioId: inventario.id,
      huella: inventario.huella,
      huellaRecalculada: inventario.huella,
      integro: true,
      comprobaciones: [
        { comprobado: "contenido", contra: "huella-guardada", coincide: true, detalle: expect.any(String) },
        {
          comprobado: "contenido",
          contra: "registro-del-congelamiento",
          coincide: true,
          detalle: expect.stringContaining(`registro ${inventario.registro.secuencia}`),
        },
      ],
      actaCargada: false,
      comunicadaA: [],
      faltaComunicarA: ["cnrt", "concedente", "bcyl"],
      autoria: expect.stringContaining("lo verifica una persona mirando el PDF"),
    });
  });

  it("REQ-BIE-006: sin el almacén (la API todavía no se lo pasa al plugin, T1-136) cargar el acta firmada responde 503", async () => {
    const pdf = Buffer.from("%PDF-1.7\nActa de TdP\n%%EOF\n").toString("base64");
    const respuesta = await pedir(USUARIOS.concesionario, "POST", `${INVENTARIOS_INICIALES}/${inventario.id}/acta`, {
      archivo: { tipo: "application/pdf", contenido: pdf },
      constancias: [
        { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
        { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-10" },
        { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-10" },
      ],
    });
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.json()).toMatchObject({ codigo: "almacen-no-configurado" });
  });

  it("REQ-BIE-007: dados un bien y una fecha se obtienen su estado inicial y el actual, y solo uno peor es deterioro respecto del inicio", async () => {
    const antes = await lineaDeBase(USUARIOS.concesionario, estacion, "2027-03-10");
    expect(antes.statusCode, antes.body).toBe(200);
    expect(antes.json()).toEqual({
      bienId: estacion,
      fecha: "2027-03-10",
      inventarioInicial: { id: inventario.id, fechaDelActa: "2027-03-10", finDeLaLineaDeBase: "2029-03-10" },
      dentroDeLaLineaDeBase: true,
      inicial: { existencia: "verificada", estado: "regular", version: 1 },
      actual: { estado: "regular", version: 1 },
      comparable: true,
      deterioro: false,
    });
    // Por omisión, hoy (2027-03-11): el estado malo de la versión 2 es peor que el regular del inicio.
    expect((await lineaDeBase(USUARIOS.concesionario, estacion)).json()).toMatchObject({
      fecha: "2027-03-11",
      actual: { estado: "malo", version: 2 },
      comparable: true,
      deterioro: true,
    });
    entorno.reloj.avanzar(DIA); // 2027-03-12: vuelve a bueno, mejor que el inicio
    const mejora = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${estacion}`, {
      version: 2,
      estado: "bueno",
    });
    expect(mejora.statusCode, mejora.body).toBe(200);
    expect((await lineaDeBase(USUARIOS.concesionario, estacion, "2027-03-12")).json()).toMatchObject({
      actual: { estado: "bueno", version: 3 },
      deterioro: false,
    });
    expect((await lineaDeBase(USUARIOS.concesionario, estacion, "2027-03-11")).json()).toMatchObject({
      actual: { estado: "malo", version: 2 },
      deterioro: true,
    });
    // Sin estado inicial no hay comparación; un bien fuera del inventario inicial no tiene línea de base.
    expect((await lineaDeBase(USUARIOS.concesionario, galpon)).json()).toMatchObject({
      inicial: { existencia: "verificada", estado: null },
      comparable: false,
      deterioro: false,
    });
    expect((await lineaDeBase(USUARIOS.concesionario, deUrquiza)).json()).toMatchObject({
      inventarioInicial: null,
      dentroDeLaLineaDeBase: false,
      inicial: null,
      actual: { estado: "bueno", version: 1 },
      comparable: false,
      deterioro: false,
    });
    // Antes de que el bien existiera no tiene estado; una fecha imposible es 422.
    expect((await lineaDeBase(USUARIOS.concesionario, estacion, "2027-03-01")).json()).toMatchObject({ actual: null });
    expect((await lineaDeBase(USUARIOS.concesionario, estacion, "2027-13-01")).statusCode).toBe(422);
  });

  it("REQ-BIE-006: otra empresa no ve nada ajeno y recibe 404 al leer o verificar; quien ve un ramal no lee el inventario de la línea", async () => {
    const ajeno = await pedir(USUARIOS.otraEmpresa, "GET", INVENTARIOS_INICIALES);
    expect(ajeno.statusCode).toBe(200);
    expect(ajeno.json()).toEqual({ inventarios: [], siguiente: null });
    for (const [metodo, url] of [
      ["GET", `${INVENTARIOS_INICIALES}/${inventario.id}`],
      ["POST", `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`],
      ["GET", `${INVENTARIO}/${estacion}/linea-de-base`],
    ] as const) {
      const respuesta = await pedir(USUARIOS.otraEmpresa, metodo, url);
      expect(respuesta.statusCode, url).toBe(404);
      expect(respuesta.body).not.toContain(inventario.huella);
    }
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", INVENTARIOS_INICIALES)).json()).toEqual({
      inventarios: [],
      siguiente: null,
    });
    expect(
      (await pedir(USUARIOS.subcontratistaC3, "GET", `${INVENTARIOS_INICIALES}/${inventario.id}`)).statusCode,
    ).toBe(404);
    expect((await pedir(USUARIOS.soloUrquiza, "GET", INVENTARIOS_INICIALES)).json()).toEqual({
      inventarios: [],
      siguiente: null,
    });
    // La línea de base de un bien se autoriza por el bien: el subcontratista ve la del C-3, no la del C-14.
    expect((await lineaDeBase(USUARIOS.subcontratistaC3, estacion)).statusCode).toBe(200);
    expect((await lineaDeBase(USUARIOS.subcontratistaC3, galpon)).statusCode).toBe(404);
    const propio = await pedir(USUARIOS.cnrt, "GET", `${INVENTARIOS_INICIALES}?linea=belgrano`);
    expect(propio.json()).toMatchObject({ inventarios: [{ id: inventario.id, huella: inventario.huella }] });
    expect(propio.json().inventarios[0]).not.toHaveProperty("contenido");
  });

  it("REQ-BIE-006: la verificación recalcula la huella y detecta una alteración aunque salten los triggers", async () => {
    await saltandoTriggers(
      `update bienes.inventarios_iniciales
          set contenido = jsonb_set(contenido, '{bienes,0,estado}', '"bueno"')
        where id = $1`,
      [inventario.id],
    );
    const alterado = await pedir(
      USUARIOS.concesionario,
      "POST",
      `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`,
    );
    expect(alterado.statusCode).toBe(200);
    expect(alterado.json()).toMatchObject({ huella: inventario.huella, integro: false });
    expect(alterado.json().huellaRecalculada).not.toBe(inventario.huella);
    // Reescribir también la huella no alcanza: no coincide con el registro del congelamiento en la auditoría.
    const recalculada = alterado.json().huellaRecalculada;
    await saltandoTriggers("update bienes.inventarios_iniciales set huella = $1 where id = $2", [
      recalculada,
      inventario.id,
    ]);
    const tapado = (
      await pedir(USUARIOS.concesionario, "POST", `${INVENTARIOS_INICIALES}/${inventario.id}/verificacion`)
    ).json();
    expect(tapado).toMatchObject({ huella: recalculada, huellaRecalculada: recalculada, integro: false });
    expect(tapado.comprobaciones).toEqual([
      expect.objectContaining({ contra: "huella-guardada", coincide: true }),
      expect.objectContaining({ contra: "registro-del-congelamiento", coincide: false }),
    ]);
    const { rows } = await sql<{ despues: { integro: boolean } }>`
      select despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventario.id}`} and accion = 'verificar' order by secuencia`.execute(
      entorno.dbAdmin,
    );
    expect(rows.map((r) => r.despues.integro)).toEqual([true, false, false]);
  });
});
