// Congelar el inventario inicial marca las constataciones ya adjuntas con fecha anterior a la TdP que pasa a regir
// (REQ-BIE-006 y REQ-BIE-007; contrato 9.6.7 y 5.4.2; ADR 0017; T1-369), por HTTP contra PostgreSQL real y el MinIO de
// `@crm/archivos/pruebas` (ADR 0006). La aplicación corre con crm_app. Las carreras van con barrera: se espera, consultando
// la base, a que una transacción quede esperando a la otra.
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { darDeAltaLinea } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDeLasConstataciones } from "../aplicacion/candadoDeLasConstataciones.ts";
import { confirmarCongelamiento } from "../aplicacion/index.ts";
import { EVENTOS_DE_BIENES } from "../contratos.ts";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RECLAMOS = "/bienes/reclamos";
const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INVENTARIOS = "/bienes/inventarios-iniciales";
const MARCAS = sql.table("bienes.constataciones_anteriores_a_la_tdp");
const { concesionario, colega, cnrt, otraEmpresa } = USUARIOS;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let subidas = 0;
/** La barrera de las subidas: `llego` avisa que una entró al almacén, y no sigue hasta `soltada`. */
let retencion: { llego: () => void; soltada: Promise<void> } | undefined;

const almacenReal = () => (real as NonNullable<typeof real>).almacen;
const almacen: Almacen & Pick<AlmacenS3, "versionesDe"> = {
  prepararBucket: () => almacenReal().prepararBucket(),
  async subir(entrada) {
    subidas++;
    if (retencion) {
      retencion.llego();
      await retencion.soltada;
    }
    return almacenReal().subir(entrada);
  },
  leer: (referencia) => almacenReal().leer(referencia),
  urlFirmada: (referencia) => almacenReal().urlFirmada(referencia),
  versionesDe: (clave, opciones) => almacenReal().versionesDe(clave, opciones),
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function hacer(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  const respuesta = await pedir(usuario, metodo, url, cuerpo);
  expect([200, 201], respuesta.body).toContain(respuesta.statusCode);
  return respuesta.json();
}

let lineas = 0;
/** Una línea propia de cada caso: el inventario inicial es uno por empresa y línea. */
async function lineaNueva(): Promise<string> {
  const codigo = `linea-${++lineas}`;
  await entorno.dbAdmin.transaction().execute((trx) => darDeAltaLinea(trx, { codigo, nombre: codigo }));
  return codigo;
}

/** Un vehículo relevado, en estado regular: no lleva ramal, así que cambia de línea sin más. */
async function bienEn(linea: string, usuario: Usuario = concesionario): Promise<string> {
  const { id } = await hacer(usuario, "POST", "/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "vehiculo",
    descripcion: "Camioneta de vía",
    estado: "regular",
  });
  await hacer(usuario, "POST", "/bienes/relevamientos", {
    bienId: id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-01",
    responsable: "Ana Pérez (CNRT)",
  });
  return id;
}

const pasarA = (bienId: string, linea: string) =>
  hacer(concesionario, "PATCH", `/bienes/inventario/${bienId}`, { version: 1, linea });

const cerrarInforme = (linea: string) =>
  hacer(USUARIOS.reservado, "POST", "/bienes/informes-conjuntos", {
    linea,
    motivo: "Cierre del informe inicial (contrato 6.1)",
  });

const pedirCongelar = async (linea: string, fechaDelActa: string) =>
  (await hacer(concesionario, "POST", PEDIDOS, { linea, fechaDelActa, referenciaDelActa: `Acta de TdP de ${linea}` }))
    .id as string;

/** Congela la línea entre dos personas y devuelve la respuesta de la confirmación. */
const congelar = async (linea: string, fechaDelActa: string, confirma: Usuario = colega) =>
  hacer(confirma, "POST", `${PEDIDOS}/${await pedirCongelar(linea, fechaDelActa)}/confirmacion`);

let actas = 0;
const pedidoDeConstatacion = (fechaDeConstatacion: string) => ({
  estadoConstatado: "regular",
  constatadaPor: { nombre: "Ana Pérez", cargo: "Inspectora de la CNRT" },
  fechaDeConstatacion,
  archivo: {
    tipo: "application/pdf",
    contenido: Buffer.from(`%PDF-1.7\nActa de constatación N.º ${++actas}\n%%EOF\n`).toString("base64"),
  },
});

const reclamoSobre = async (bienId: string, usuario: Usuario = concesionario, cambios: Record<string, unknown> = {}) =>
  (
    await hacer(usuario, "POST", RECLAMOS, {
      bienId,
      fecha: "2027-03-05",
      referencia: "Nota CNRT GI 12/2027",
      descripcion: "Paragolpes roto",
      ...cambios,
    })
  ).id as string;

const adjuntar = (reclamoId: string, fecha: string, usuario: Usuario = concesionario) =>
  pedir(usuario, "POST", `${RECLAMOS}/${reclamoId}/constatacion`, pedidoDeConstatacion(fecha));

/** Un reclamo del 2027-03-05 sobre el bien, con su acta de `fecha` adjunta. */
async function reclamoConActa(
  bienId: string,
  fecha: string,
  usuario: Usuario = concesionario,
  cambios: Record<string, unknown> = {},
): Promise<{ reclamoId: string; constatacionId: string }> {
  const reclamoId = await reclamoSobre(bienId, usuario, cambios);
  const respuesta = await adjuntar(reclamoId, fecha, usuario);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return { reclamoId, constatacionId: respuesta.json().constatacion.id };
}

const confirmarActa = (reclamoId: string) =>
  hacer(colega, "POST", `${RECLAMOS}/${reclamoId}/constatacion/confirmacion`);

const leer = (reclamoId: string, usuario: Usuario = cnrt) => hacer(usuario, "GET", `${RECLAMOS}/${reclamoId}`);

/** Las constataciones que marcó un inventario inicial, según la tabla, la auditoría y el outbox. */
async function loQueMarco(inventarioId: string) {
  const { rows: marcas } = await sql<{
    constatacion_id: string;
    fecha_de_la_tdp: string;
    marcada_por: string;
    cita: string;
    auditoria_secuencia: string;
    auditoria_huella: string;
  }>`select constatacion_id, fecha_de_la_tdp::text, marcada_por, cita, auditoria_secuencia::text, auditoria_huella
       from ${MARCAS} where inventario_id = ${inventarioId} order by constatacion_id`.execute(entorno.dbAdmin);
  const { rows: registros } = await sql<{
    secuencia: string;
    huella: string;
    recurso: string;
    actor: string;
    despues: Record<string, unknown>;
  }>`
    select secuencia::text, huella, recurso, actor, despues from auditoria.registro
     where accion = 'marcar-constatacion-anterior-a-la-tdp' and despues ->> 'inventarioInicialId' = ${inventarioId}
     order by despues ->> 'constatacionId'`.execute(entorno.dbAdmin);
  const { rows: eventos } = await sql<{ version: number; datos: Record<string, unknown> }>`
    select version, datos from eventos.outbox
     where tipo = 'bienes.constatacion-anterior-a-la-tdp-marcada' and datos ->> 'inventarioInicialId' = ${inventarioId}
     order by datos ->> 'constatacionId'`.execute(entorno.dbAdmin);
  return { marcas, registros, eventos };
}

/** El último registro de la auditoría y los eventos del reclamo, en el orden en que quedaron. */
async function loAsentado(reclamoId: string) {
  const { rows: registros } = await sql<{
    accion: string;
    antes: Record<string, unknown> | null;
    despues: Record<string, unknown>;
  }>`select accion, antes, despues from auditoria.registro
      where recurso = ${`bienes.reclamo/${reclamoId}`} order by secuencia desc limit 1`.execute(entorno.dbAdmin);
  const { rows: eventos } = await sql<{ tipo: string; calificacion: string }>`
    select tipo, datos ->> 'calificacion' as calificacion from eventos.outbox
     where datos ->> 'reclamoId' = ${reclamoId} order by seq`.execute(entorno.dbAdmin);
  return { ultimo: registros[0], eventos };
}

const editar = (reclamoId: string, cambios: Record<string, unknown>) =>
  pedir(concesionario, "PATCH", `${RECLAMOS}/${reclamoId}`, { version: 1, ...cambios });

const ordenados = (ids: string[]) => [...ids].sort();

describe("un reclamo con escudo, y se congela la línea del reclamo con una TdP posterior al acta (T1-369)", () => {
  /** La línea del reclamo; los bienes tienen línea de base en otra, con TdP del 2027-03-01. */
  let linea: string;
  let anterior: Awaited<ReturnType<typeof reclamoConActa>>;
  let enLaTdp: Awaited<ReturnType<typeof reclamoConActa>>;
  let conDeterioro: Awaited<ReturnType<typeof reclamoConActa>>;
  let antes: Record<string, unknown>;
  let confirmado: Record<string, unknown> & { inventarioId: string };

  beforeAll(async () => {
    const deBase = await lineaNueva();
    linea = await lineaNueva();
    const bienes = [await bienEn(deBase), await bienEn(deBase), await bienEn(deBase)] as const;
    await cerrarInforme(deBase);
    await congelar(deBase, "2027-03-01");
    // El informe de la línea del reclamo se cierra antes de que lleguen: no están en su contenido.
    await bienEn(linea);
    await cerrarInforme(linea);
    for (const bien of bienes) await pasarA(bien, linea);
    anterior = await reclamoConActa(bienes[0], "2027-03-08");
    enLaTdp = await reclamoConActa(bienes[1], "2027-03-10");
    conDeterioro = await reclamoConActa(bienes[2], "2027-03-08", concesionario, { estadoConstatado: "malo" });
    for (const { reclamoId } of [anterior, enLaTdp, conDeterioro]) await confirmarActa(reclamoId);
    antes = await hacer(cnrt, "POST", `${RECLAMOS}/${enLaTdp.reclamoId}/verificacion`);
    for (const { reclamoId } of [anterior, enLaTdp]) {
      expect((await leer(reclamoId)).evaluacion).toMatchObject({ calificacion: "no_sancionable", noSancionable: true });
    }
    confirmado = await congelar(linea, "2027-03-10");
  });

  it("REQ-BIE-007: el acta anterior a la TdP que pasa a regir pierde el escudo del 9.6.7, y la lectura del reclamo muestra la marca con la fecha de la TdP (T1-369)", async () => {
    const reclamo = await leer(anterior.reclamoId);
    expect(reclamo.evaluacion).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      fechaDelActa: "2027-03-01",
      detalle: expect.stringContaining("anterior al Acta de TdP que rige (2027-03-10), para revisión"),
      constatacion: {
        apoyo: "acta_confirmada",
        anteriorALaTdp: "2027-03-10",
        detalle: expect.stringContaining("anterior al Acta de TdP que rige (2027-03-10), para revisión"),
      },
    });
    // El listado dice lo mismo que la lectura.
    const { reclamos } = await hacer(cnrt, "GET", `${RECLAMOS}?bienId=${reclamo.bienId}`);
    expect(reclamos[0].evaluacion).toEqual(reclamo.evaluacion);
  });

  it("REQ-BIE-007: un acta con la misma fecha que la TdP no se marca: sigue el escudo, la lectura no muestra ninguna marca y la verificación da lo mismo que antes (T1-369)", async () => {
    const { evaluacion } = await leer(enLaTdp.reclamoId);
    expect(evaluacion).toMatchObject({ calificacion: "no_sancionable", noSancionable: true });
    expect(evaluacion.constatacion).not.toHaveProperty("anteriorALaTdp");
    expect(JSON.stringify(evaluacion)).not.toContain("para revisión");
    expect(antes).toMatchObject({ integro: true });
    expect(await hacer(cnrt, "POST", `${RECLAMOS}/${enLaTdp.reclamoId}/verificacion`)).toEqual(antes);
  });

  it("REQ-BIE-007: la marca no borra un deterioro ya declarado: el reclamo sigue sancionable por el deterioro (contrato 9.6.7; T1-369)", async () => {
    expect((await leer(conDeterioro.reclamoId)).evaluacion).toMatchObject({
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
      constatacion: { anteriorALaTdp: "2027-03-10" },
    });
  });

  it("REQ-BIE-007: la confirmación del congelamiento dice cuántas marcó y cuáles, y cada una queda en la tabla con su registro de auditoría y un evento con la calificación nueva (T1-369)", async () => {
    const marcadas = [anterior, conDeterioro];
    const { constatacionesAnterioresALaTdp: respuesta } = confirmado as unknown as {
      constatacionesAnterioresALaTdp: { total: number; constataciones: { constatacionId: string }[] };
    };
    expect(respuesta.total).toBe(2);
    expect(respuesta.constataciones).toHaveLength(2);
    expect(respuesta.constataciones).toEqual(
      expect.arrayContaining(marcadas.map((m) => ({ ...m, fechaDeConstatacion: "2027-03-08" }))),
    );

    const { marcas, registros, eventos } = await loQueMarco(confirmado.inventarioId);
    const ids = ordenados(marcadas.map((m) => m.constatacionId));
    expect(marcas.map((m) => m.constatacion_id)).toEqual(ids);
    for (const [i, marca] of marcas.entries()) {
      const { reclamoId } = marcadas.find((m) => m.constatacionId === marca.constatacion_id) as typeof anterior;
      expect(marca).toMatchObject({
        fecha_de_la_tdp: "2027-03-10",
        marcada_por: "usuario:u-colega",
        cita: "Contrato 9.6.7 y 5.4.2",
      });
      expect(registros[i]).toMatchObject({
        secuencia: marca.auditoria_secuencia,
        huella: marca.auditoria_huella,
        recurso: `bienes.reclamo/${reclamoId}`,
        actor: "usuario:u-colega",
        despues: {
          constatacionId: marca.constatacion_id,
          reclamoId,
          fechaDeConstatacion: "2027-03-08",
          fechaDeLaTdp: "2027-03-10",
          cita: "Contrato 9.6.7 y 5.4.2",
        },
      });
    }
    // Contrato 9.6.7: la calificación de cada reclamo, con todas las marcas puestas.
    const bienId = (await leer(anterior.reclamoId)).bienId;
    expect(eventos).toHaveLength(2);
    expect(eventos.find((e) => e.datos.reclamoId === anterior.reclamoId)).toEqual({
      version: EVENTOS_DE_BIENES.constatacionAnteriorALaTdpMarcada.version,
      datos: {
        ...anterior,
        bienId,
        empresaId: "concesionaria",
        linea,
        ramal: null,
        inventarioInicialId: confirmado.inventarioId,
        fechaDeConstatacion: "2027-03-08",
        fechaDeLaTdp: "2027-03-10",
        calificacion: "pendiente_de_constatacion",
        en: "2027-03-12T15:00:00.000Z",
        autor: "usuario:u-colega",
      },
    });
    expect(eventos.find((e) => e.datos.reclamoId === conDeterioro.reclamoId)?.datos.calificacion).toBe(
      "deterioro_respecto_del_inicio",
    );
    // Ley 25.326: quién constató y qué reclama la AC no salen en la marca.
    expect(JSON.stringify([registros, eventos])).not.toMatch(/Ana Pérez|Inspectora|Paragolpes/);
  });

  it("REQ-BIE-006: el inventario que marcó constataciones sigue íntegro, con la huella de su pedido (contrato 5.4.2; T1-369)", async () => {
    const verificado = await hacer(cnrt, "POST", `${INVENTARIOS}/${confirmado.inventarioId}/verificacion`);
    expect(verificado).toMatchObject({
      integro: true,
      huella: confirmado.huella,
      huellaRecalculada: confirmado.huella,
    });
  });

  it("REQ-BIE-007: la verificación del reclamo marcado sigue íntegra: la marca no cambia el acta ni su registro (T1-369)", async () => {
    const verificado = await hacer(cnrt, "POST", `${RECLAMOS}/${anterior.reclamoId}/verificacion`);
    expect(verificado.integro).toBe(true);
  });

  it("REQ-BIE-007: confirmar después un acta marcada no da el escudo (T1-369)", async () => {
    const deBase = await lineaNueva();
    const delReclamo = await lineaNueva();
    const bien = await bienEn(deBase);
    await cerrarInforme(deBase);
    await congelar(deBase, "2027-03-01");
    await bienEn(delReclamo);
    await cerrarInforme(delReclamo);
    await pasarA(bien, delReclamo);
    const { reclamoId } = await reclamoConActa(bien, "2027-03-08");
    await congelar(delReclamo, "2027-03-10");
    expect((await confirmarActa(reclamoId)).evaluacion).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      constatacion: { apoyo: "acta_confirmada", anteriorALaTdp: "2027-03-10" },
    });
  });

  it("REQ-BIE-007: la marca no cambia ni se borra, tampoco como dueña; la aplicación solo lee y agrega, y el worker lo mismo, que hereda de ella (ADR 0018; T1-369)", async () => {
    for (const db of [entorno.db, entorno.dbAdmin]) {
      for (const cambio of [
        sql`update ${MARCAS} set fecha_de_la_tdp = '2027-03-11'`,
        sql`delete from ${MARCAS}`,
        sql`truncate ${MARCAS} cascade`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    const { rows } = await sql<{ rol: string; permiso: string }>`
      select r as rol, p as permiso
        from unnest(array['crm_app', 'crm_worker']) r,
             unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
       where has_table_privilege(r, 'bienes.constataciones_anteriores_a_la_tdp', p)`.execute(entorno.dbAdmin);
    expect(rows).toEqual([
      { rol: "crm_app", permiso: "select" },
      { rol: "crm_app", permiso: "insert" },
      { rol: "crm_worker", permiso: "select" },
      { rol: "crm_worker", permiso: "insert" },
    ]);
  });

  it("REQ-BIE-007: la base rechaza marcar un acta que no es anterior a la TdP, una de otra empresa y marcar dos veces la misma (T1-369)", async () => {
    const marcar = (constatacionId: string) =>
      sql`insert into ${MARCAS} (constatacion_id, inventario_id, fecha_de_la_tdp, marcada_por, marcada_en,
            auditoria_secuencia, auditoria_huella)
          values (${constatacionId}, ${confirmado.inventarioId}, '2027-03-10', 'usuario:u', now(), 1, ${"a".repeat(64)})`.execute(
        entorno.db,
      );
    const ajena = await reclamoConActa(await bienEn(linea, otraEmpresa), "2027-03-08", otraEmpresa);
    await expect(marcar(enLaTdp.constatacionId)).rejects.toMatchObject({ code: "23514" });
    await expect(marcar(ajena.constatacionId)).rejects.toMatchObject({ code: "23514" });
    await expect(marcar(anterior.constatacionId)).rejects.toMatchObject({ code: "23505" });
  });
});

describe("los bienes del contenido que se congela y lo que queda afuera (T1-369)", () => {
  it("REQ-BIE-007: marca el acta de un bien del contenido sin línea de base previa, también si el reclamo es de otra línea; el total las cuenta a las dos y la lista solo muestra la que puede leer quien congela. No marca la de otra empresa ni la de otra línea con un bien fuera del contenido. Un congelamiento posterior no vuelve a marcar la misma (T1-369)", async () => {
    const linea = await lineaNueva();
    const otraLinea = await lineaNueva();
    const [queda, seVa] = [await bienEn(linea), await bienEn(linea)];
    await cerrarInforme(linea);
    await pasarA(seVa, otraLinea);
    const afuera = await bienEn(otraLinea);
    const deLaLinea = await reclamoConActa(queda, "2027-03-08");
    const deOtraLinea = await reclamoConActa(seVa, "2027-03-08");
    const ajena = await reclamoConActa(await bienEn(linea, otraEmpresa), "2027-03-08", otraEmpresa);
    const fueraDelContenido = await reclamoConActa(afuera, "2027-03-08");

    // Contrato 7.2.10.2: quien congela solo lee la línea que congela.
    const soloLaLinea: Usuario = {
      ...colega,
      id: "u-solo-la-linea",
      alcance: { ...colega.alcance, lineas: [linea] },
    };
    expect((await pedir(soloLaLinea, "GET", `${RECLAMOS}/${deOtraLinea.reclamoId}`)).statusCode).toBe(404);
    const primero = await congelar(linea, "2027-03-10", soloLaLinea);
    expect(primero.constatacionesAnterioresALaTdp).toEqual({
      total: 2,
      constataciones: [{ ...deLaLinea, fechaDeConstatacion: "2027-03-08" }],
    });
    const { marcas, registros, eventos } = await loQueMarco(primero.inventarioId);
    const ids = ordenados([deLaLinea.constatacionId, deOtraLinea.constatacionId]);
    expect(marcas.map((m) => m.constatacion_id)).toEqual(ids);
    expect(registros.map((r) => r.despues.constatacionId)).toEqual(ids);
    // Contrato 9.6.7: el reclamo es anterior a la TdP; la calificación ya no daba el escudo.
    expect(eventos.map((e) => [e.datos.constatacionId, e.datos.calificacion])).toEqual(
      ids.map((id) => [id, "fuera_de_la_linea_de_base"]),
    );
    for (const { reclamoId } of [deLaLinea, deOtraLinea]) {
      expect((await leer(reclamoId)).evaluacion.constatacion).toMatchObject({ anteriorALaTdp: "2027-03-10" });
    }
    for (const { reclamoId } of [ajena, fueraDelContenido]) {
      expect((await leer(reclamoId)).evaluacion.constatacion).not.toHaveProperty("anteriorALaTdp");
    }

    // Se congela la otra línea, con una TdP más tardía: la ya marcada no se marca de nuevo, y pasa a regir esa TdP.
    await cerrarInforme(otraLinea);
    const segundo = await congelar(otraLinea, "2027-03-11");
    expect(segundo.constatacionesAnterioresALaTdp).toEqual({
      total: 1,
      constataciones: [{ ...fueraDelContenido, fechaDeConstatacion: "2027-03-08" }],
    });
    expect((await leer(deOtraLinea.reclamoId)).evaluacion.constatacion.anteriorALaTdp).toBe("2027-03-11");
    expect((await loQueMarco(primero.inventarioId)).marcas).toEqual(marcas);
  });

  it("REQ-BIE-006: congelar sin nada que marcar responde total 0 y lista vacía, y no publica ninguna marca (T1-369)", async () => {
    const linea = await lineaNueva();
    const bien = await bienEn(linea);
    await cerrarInforme(linea);
    await reclamoSobre(bien);
    await reclamoConActa(bien, "2027-03-11");
    const confirmado = await congelar(linea, "2027-03-10");
    expect(confirmado.constatacionesAnterioresALaTdp).toEqual({ total: 0, constataciones: [] });
    expect(await loQueMarco(confirmado.inventarioId)).toEqual({ marcas: [], registros: [], eventos: [] });
  });
});

describe("el orden en que se congelan las líneas de un bien no decide su escudo (contrato 9.6.7 y 5.4.2; T1-369)", () => {
  /**
   * Un bien en los informes cerrados de dos líneas, con un reclamo del 2027-03-06 y su acta del 2027-03-08. El reclamo es
   * de `segunda` o, si `enOtra`, de una tercera línea a la que pasó el bien, con el informe cerrado sin él.
   */
  async function enDosInformes({ confirmada = true, enOtra = false } = {}) {
    const [primera, segunda] = [await lineaNueva(), await lineaNueva()];
    const bien = await bienEn(primera);
    await cerrarInforme(primera);
    await pasarA(bien, segunda);
    await cerrarInforme(segunda);
    let tercera = "";
    if (enOtra) {
      tercera = await lineaNueva();
      await bienEn(tercera);
      await cerrarInforme(tercera);
      await hacer(concesionario, "PATCH", `/bienes/inventario/${bien}`, { version: 2, linea: tercera });
    }
    const acta = await reclamoConActa(bien, "2027-03-08", concesionario, { fecha: "2027-03-06" });
    if (confirmada) await confirmarActa(acta.reclamoId);
    return { ...acta, bien, primera, segunda, tercera };
  }

  const totalDe = (confirmado: { constatacionesAnterioresALaTdp: { total: number } }) =>
    confirmado.constatacionesAnterioresALaTdp.total;

  /** La evaluación sin lo que cambia de un reclamo a otro: el id del inventario y la huella del acta. */
  async function comparable(reclamoId: string) {
    const { evaluacion } = await leer(reclamoId);
    const { inventarioInicialId, constatacion, ...resto } = evaluacion;
    expect(inventarioInicialId).toEqual(expect.any(String));
    return JSON.parse(JSON.stringify({ ...resto, constatacion }).replaceAll(constatacion.huellaDelActa, "<huella>"));
  }

  const CON_ESCUDO = { calificacion: "no_sancionable", noSancionable: true, fechaDelActa: "2027-03-05" };

  it("REQ-BIE-007: congelar primero la línea con la TdP del 10/03 o la del 05/03 da el mismo resultado: rige la del 05/03, el acta del 08/03 no es anterior y el reclamo es no sancionable, igual en la calificación, los textos, la lectura y el listado (T1-369)", async () => {
    const tardeAntes = await enDosInformes();
    const conLaTarde = await congelar(tardeAntes.primera, "2027-03-10");
    expect(totalDe(conLaTarde)).toBe(1);
    // Entre los dos congelamientos rige la del 10/03: el acta es anterior.
    expect((await leer(tardeAntes.reclamoId)).evaluacion.constatacion).toMatchObject({ anteriorALaTdp: "2027-03-10" });
    expect(totalDe(await congelar(tardeAntes.segunda, "2027-03-05"))).toBe(0);

    const tempranaAntes = await enDosInformes();
    expect(totalDe(await congelar(tempranaAntes.segunda, "2027-03-05"))).toBe(0);
    // Con la del 05/03 ya congelada, la TdP que rige no cambia: no hay nada que marcar.
    const despues = await congelar(tempranaAntes.primera, "2027-03-10");
    expect(totalDe(despues)).toBe(0);
    expect(await loQueMarco(despues.inventarioId)).toEqual({ marcas: [], registros: [], eventos: [] });

    const resultado = await comparable(tardeAntes.reclamoId);
    expect(resultado).toMatchObject(CON_ESCUDO);
    expect(resultado).toEqual(await comparable(tempranaAntes.reclamoId));
    expect(resultado.constatacion).not.toHaveProperty("anteriorALaTdp");
    expect(JSON.stringify(resultado)).not.toMatch(/2027-03-10|para revisión/);
    for (const { bien, reclamoId } of [tardeAntes, tempranaAntes]) {
      const { reclamos } = await hacer(cnrt, "GET", `${RECLAMOS}?bienId=${bien}`);
      expect(reclamos).toEqual([await leer(reclamoId)]);
    }
    // El registro de lo que pasó no cambia: la marca sigue en la tabla, la auditoría y el outbox, con la TdP de entonces.
    const { marcas, registros, eventos } = await loQueMarco(conLaTarde.inventarioId);
    expect(marcas).toMatchObject([{ constatacion_id: tardeAntes.constatacionId, fecha_de_la_tdp: "2027-03-10" }]);
    expect(registros).toMatchObject([{ despues: { fechaDeLaTdp: "2027-03-10" } }]);
    expect(eventos).toMatchObject([{ datos: { fechaDeLaTdp: "2027-03-10" } }]);
  });

  it("REQ-BIE-007: confirmar el acta o editar el reclamo después del segundo congelamiento asienta el escudo que corresponde en la respuesta, la auditoría y el evento (T1-369)", async () => {
    const { reclamoId, primera, segunda } = await enDosInformes({ confirmada: false });
    await congelar(primera, "2027-03-10");
    await congelar(segunda, "2027-03-05");
    expect((await leer(reclamoId)).evaluacion).toMatchObject({ calificacion: "pendiente_de_constatacion" });
    // Le falta la confirmación, no la TdP.
    expect((await leer(reclamoId)).evaluacion.detalle).not.toContain("para revisión");

    const confirmado = await confirmarActa(reclamoId);
    expect(confirmado.evaluacion).toMatchObject(CON_ESCUDO);
    expect(confirmado.evaluacion.constatacion).not.toHaveProperty("anteriorALaTdp");
    expect((await loAsentado(reclamoId)).eventos.at(-1)).toEqual({
      tipo: "bienes.constatacion-del-reclamo-confirmada",
      calificacion: "no_sancionable",
    });

    const editado = await editar(reclamoId, { descripcion: "Paragolpes y faro rotos" });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json().evaluacion).toEqual(confirmado.evaluacion);
    const { ultimo, eventos } = await loAsentado(reclamoId);
    expect(ultimo).toMatchObject({
      accion: "modificar",
      antes: { version: 1, calificacion: "no_sancionable" },
      despues: { version: 2, calificacion: "no_sancionable" },
    });
    expect(eventos.at(-1)).toEqual({ tipo: "bienes.reclamo-modificado", calificacion: "no_sancionable" });
  });

  it("REQ-BIE-007: si la TdP que pasa a regir sigue siendo posterior al acta, la marca sigue valiendo y muestra la fecha de esa TdP, no la de cuando se marcó (T1-369)", async () => {
    const { reclamoId, primera, segunda } = await enDosInformes();
    const { inventarioId } = await congelar(primera, "2027-03-11");
    expect(totalDe(await congelar(segunda, "2027-03-09"))).toBe(0);
    const { evaluacion } = await leer(reclamoId);
    expect(evaluacion).toMatchObject({ noSancionable: false, constatacion: { anteriorALaTdp: "2027-03-09" } });
    expect(evaluacion.detalle).toContain("anterior al Acta de TdP que rige (2027-03-09), para revisión");
    expect(JSON.stringify(evaluacion)).not.toContain("2027-03-11");
    expect((await loQueMarco(inventarioId)).marcas).toMatchObject([{ fecha_de_la_tdp: "2027-03-11" }]);
  });

  it("REQ-BIE-007: un congelamiento que no cambia la TdP que rige deja la marca y la evaluación como estaban (T1-369)", async () => {
    const { reclamoId, primera, segunda, tercera } = await enDosInformes({ enOtra: true });
    await congelar(primera, "2027-03-01");
    expect(totalDe(await congelar(tercera, "2027-03-10"))).toBe(1);
    const antes = (await leer(reclamoId)).evaluacion;
    expect(antes).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      constatacion: { anteriorALaTdp: "2027-03-10" },
    });
    expect(totalDe(await congelar(segunda, "2027-03-05"))).toBe(0);
    expect((await leer(reclamoId)).evaluacion).toEqual(antes);
  });

  it("REQ-BIE-007: un tercer congelamiento que vuelve a dejar anterior un acta ya marcada no falla ni la marca otra vez, y el reclamo vuelve a perder el escudo con la fecha de la TdP que rige (T1-369)", async () => {
    const { reclamoId, constatacionId, primera, segunda, tercera } = await enDosInformes({ enOtra: true });
    const { inventarioId } = await congelar(primera, "2027-03-10");
    await congelar(segunda, "2027-03-05");
    expect((await leer(reclamoId)).evaluacion).toMatchObject(CON_ESCUDO);
    const ultimo = await congelar(tercera, "2027-03-09");
    expect(totalDe(ultimo)).toBe(0);
    expect(await loQueMarco(ultimo.inventarioId)).toEqual({ marcas: [], registros: [], eventos: [] });
    expect((await leer(reclamoId)).evaluacion).toMatchObject({
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      constatacion: { anteriorALaTdp: "2027-03-09" },
    });
    const { marcas, registros, eventos } = await loQueMarco(inventarioId);
    expect(marcas).toMatchObject([{ constatacion_id: constatacionId, fecha_de_la_tdp: "2027-03-10" }]);
    expect([registros.length, eventos.length]).toEqual([1, 1]);
  });

  it("REQ-BIE-007: un acta anterior a la TdP que nadie marcó, como las de lo que se congeló antes de la 0027, se lee como antes: solo la marca quita el escudo (T1-369)", async () => {
    const { reclamoId, constatacionId, primera, tercera } = await enDosInformes({ enOtra: true });
    await congelar(primera, "2027-03-01");
    await congelar(tercera, "2027-03-10");
    expect((await leer(reclamoId)).evaluacion.calificacion).toBe("pendiente_de_constatacion");
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      // Sin los triggers, solo en esta transacción: la base queda como si el congelamiento no hubiera marcado.
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`delete from ${MARCAS} where constatacion_id = ${constatacionId}`.execute(trx);
    });
    const { evaluacion } = await leer(reclamoId);
    expect(evaluacion).toMatchObject({ calificacion: "no_sancionable", noSancionable: true });
    expect(evaluacion.constatacion).not.toHaveProperty("anteriorALaTdp");
  });
});

describe("adjuntar un acta y congelar a la vez (T1-369)", () => {
  /**
   * La barrera: espera, consultando la base, a que `sigue` termine o a que otra sesión (o `cuantas`) quede esperando un
   * candado de la sesión `pid` (o de cualquiera, sin ella), y con `ms`, a que lleve ese tiempo esperando según la base. El
   * tope solo evita colgar la suite.
   */
  async function hastaQueEspere(sigue: Promise<unknown>, pid: number | null, cuantas = 1, ms = 0) {
    let termino = false;
    const marcar = () => {
      termino = true;
    };
    sigue.then(marcar, marcar);
    const desde = Date.now();
    while (!termino) {
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from pg_stat_activity
         where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
           and clock_timestamp() - query_start >= ${`${ms} ms`}::interval
           and (${pid}::int is null or ${pid}::int = any(pg_blocking_pids(pid)))`.execute(entorno.dbAdmin);
      if ((rows[0]?.n ?? 0) >= cuantas) return;
      if (Date.now() - desde > 10_000) throw new Error("Nadie quedó esperando el candado");
    }
  }

  /**
   * Con el congelamiento hecho y sin confirmar en la base, manda `pedido` y espera a que quede esperándolo; devuelve la
   * respuesta que da después. El pedido va por HTTP, con la conexión de crm_app de la aplicación.
   */
  async function mientrasSeCongela(linea: string, fechaDelActa: string, pedido: () => ReturnType<typeof pedir>) {
    const congelamiento = await pedirCongelar(linea, fechaDelActa);
    // Con holgura: la espera dura lo que tarde el congelamiento, y no tiene que vencer.
    entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 30_000 };
    try {
      const { enCurso } = await entorno.db.transaction().execute(async (trx) => {
        await confirmarCongelamiento({ ...entorno.dependencias, db: trx }, colega, congelamiento);
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
        const enCurso = pedido();
        await hastaQueEspere(enCurso, rows[0]?.pid as number);
        return { enCurso };
      });
      return await enCurso;
    } finally {
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
  }

  const adjuntarMientrasSeCongela = (reclamoId: string, linea: string) =>
    mientrasSeCongela(linea, "2027-03-10", () => adjuntar(reclamoId, "2027-03-08"));

  /** Corre `pedido` con el candado de quien congela tomado y un tope corto: la fila y la auditoría están libres. */
  async function conElTopeVencido(pedido: () => ReturnType<typeof pedir>) {
    entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 200 };
    try {
      return await entorno.db.transaction().execute(async (trx) => {
        await candadoDeLasConstataciones(trx, concesionario.empresa, "exclusivo");
        return await pedido();
      });
    } finally {
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
  }

  async function rechazadaSinSubir(reclamoId: string, respuesta: Awaited<ReturnType<typeof adjuntar>>, antes: number) {
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "constatacion-incompleta" });
    expect(respuesta.body).toContain("2027-03-10");
    expect(subidas).toBe(antes);
    expect((await leer(reclamoId)).constatacion).toBeNull();
  }

  it("REQ-BIE-007: con el congelamiento de la línea del reclamo sin confirmar, un acta anterior a su TdP espera y después da 422, sin subir nada (T1-369)", async () => {
    const linea = await lineaNueva();
    await bienEn(linea);
    await cerrarInforme(linea);
    // El bien no está en el contenido: solo cuenta la línea del reclamo.
    const reclamoId = await reclamoSobre(await bienEn(linea));
    const antes = subidas;
    const respuesta = await adjuntarMientrasSeCongela(reclamoId, linea);
    await rechazadaSinSubir(reclamoId, respuesta, antes);
  });

  it("REQ-BIE-007: con un bien del contenido sin línea de base previa y un reclamo de otra línea, el acta también espera al congelamiento y da 422, sin subir nada (T1-369)", async () => {
    const [linea, otraLinea] = [await lineaNueva(), await lineaNueva()];
    const bien = await bienEn(linea);
    await cerrarInforme(linea);
    await pasarA(bien, otraLinea);
    const reclamoId = await reclamoSobre(bien);
    const antes = subidas;
    const respuesta = await adjuntarMientrasSeCongela(reclamoId, linea);
    await rechazadaSinSubir(reclamoId, respuesta, antes);
  });

  it("REQ-BIE-007: si el congelamiento tarda más que el tope de la espera, adjuntar da 409 `reclamo-ocupado` sin subir nada (T1-369)", async () => {
    const reclamoId = await reclamoSobre(await bienEn(await lineaNueva()));
    const antes = subidas;
    const respuesta = await conElTopeVencido(() => adjuntar(reclamoId, "2027-03-08"));
    expect(respuesta.statusCode, respuesta.body).toBe(409);
    expect(respuesta.json()).toMatchObject({ codigo: "reclamo-ocupado" });
    expect(subidas).toBe(antes);
  });

  it("REQ-BIE-007: con el acta subiéndose, el congelamiento espera a que quede guardada y la marca (T1-369)", async () => {
    const linea = await lineaNueva();
    const bien = await bienEn(linea);
    await cerrarInforme(linea);
    const reclamoId = await reclamoSobre(bien);
    const pedido = await pedirCongelar(linea, "2027-03-10");
    let soltar = () => {};
    const soltada = new Promise<void>((listo) => {
      soltar = listo;
    });
    let llego = () => {};
    const subiendo = new Promise<void>((listo) => {
      llego = listo;
    });
    retencion = { llego, soltada };
    let adjunto: ReturnType<typeof adjuntar> | undefined;
    let congelado: ReturnType<typeof pedir> | undefined;
    try {
      adjunto = adjuntar(reclamoId, "2027-03-08");
      await Promise.race([subiendo, adjunto]);
      congelado = pedir(colega, "POST", `${PEDIDOS}/${pedido}/confirmacion`);
      await hastaQueEspere(congelado, null);
    } finally {
      retencion = undefined;
      soltar();
    }
    const [conActa, confirmado] = await Promise.all([adjunto, congelado]);
    expect(conActa.statusCode, conActa.body).toBe(201);
    expect(confirmado.statusCode, confirmado.body).toBe(200);
    expect(confirmado.json().constatacionesAnterioresALaTdp).toEqual({
      total: 1,
      constataciones: [
        { constatacionId: conActa.json().constatacion.id, reclamoId, fechaDeConstatacion: "2027-03-08" },
      ],
    });
    expect((await leer(reclamoId)).evaluacion.constatacion.anteriorALaTdp).toBe("2027-03-10");
  });

  /** Un reclamo con el escudo y la línea a la que pasó su bien, con el informe cerrado y lista para congelar. */
  async function conEscudo({ confirmada = true } = {}) {
    const [deBase, linea] = [await lineaNueva(), await lineaNueva()];
    const bien = await bienEn(deBase);
    await cerrarInforme(deBase);
    await congelar(deBase, "2027-03-01");
    await bienEn(linea);
    await cerrarInforme(linea);
    await pasarA(bien, linea);
    const { reclamoId } = await reclamoConActa(bien, "2027-03-08");
    if (confirmada) {
      expect((await confirmarActa(reclamoId)).evaluacion.calificacion).toBe("no_sancionable");
    }
    return { reclamoId, linea };
  }

  const PENDIENTE = {
    calificacion: "pendiente_de_constatacion",
    noSancionable: false,
    constatacion: { anteriorALaTdp: "2027-03-10" },
  };
  const MARCADA = { tipo: "bienes.constatacion-anterior-a-la-tdp-marcada", calificacion: "pendiente_de_constatacion" };

  it("REQ-BIE-007: con el congelamiento sin confirmar, editar el reclamo que marca espera, y ni la respuesta, ni la auditoría, ni el último evento dicen que es no sancionable (contrato 9.6.7; T1-369)", async () => {
    const { reclamoId, linea } = await conEscudo();
    const respuesta = await mientrasSeCongela(linea, "2027-03-10", () =>
      editar(reclamoId, { descripcion: "Paragolpes y faro rotos" }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ version: 2, evaluacion: PENDIENTE });
    expect((await leer(reclamoId)).evaluacion).toEqual(respuesta.json().evaluacion);
    const { ultimo, eventos } = await loAsentado(reclamoId);
    expect(ultimo).toMatchObject({
      accion: "modificar",
      antes: { version: 1, calificacion: "pendiente_de_constatacion" },
      despues: { version: 2, calificacion: "pendiente_de_constatacion" },
    });
    expect(eventos.slice(-2)).toEqual([
      MARCADA,
      { tipo: "bienes.reclamo-modificado", calificacion: "pendiente_de_constatacion" },
    ]);
  });

  it("REQ-BIE-007: con el congelamiento sin confirmar, pasar un reclamo sin acta a un bien de esa línea espera, y se asienta con la línea de base nueva (contrato 9.6.7; T1-369)", async () => {
    const linea = await lineaNueva();
    const delContenido = await bienEn(linea);
    await cerrarInforme(linea);
    const reclamoId = await reclamoSobre(await bienEn(await lineaNueva()), concesionario, { fecha: "2027-03-12" });
    const respuesta = await mientrasSeCongela(linea, "2027-03-10", () => editar(reclamoId, { bienId: delContenido }));
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ linea, evaluacion: { calificacion: "pendiente_de_constatacion" } });
    const { ultimo, eventos } = await loAsentado(reclamoId);
    expect(ultimo).toMatchObject({
      accion: "modificar",
      antes: { calificacion: "sin_linea_de_base" },
      despues: { calificacion: "pendiente_de_constatacion" },
    });
    expect(eventos.at(-1)).toEqual({
      tipo: "bienes.reclamo-modificado",
      calificacion: "pendiente_de_constatacion",
    });
  });

  it("REQ-BIE-007: con el congelamiento sin confirmar, el alta de un reclamo espera, y se asienta con la línea de base nueva (contrato 9.6.7; T1-369)", async () => {
    const linea = await lineaNueva();
    const bienId = await bienEn(linea);
    await cerrarInforme(linea);
    const respuesta = await mientrasSeCongela(linea, "2027-03-10", () =>
      pedir(concesionario, "POST", RECLAMOS, {
        bienId,
        fecha: "2027-03-12",
        referencia: "Nota CNRT GI 12/2027",
        descripcion: "Paragolpes roto",
      }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const { id, evaluacion } = respuesta.json();
    expect(evaluacion).toMatchObject({ calificacion: "pendiente_de_constatacion", fechaDelActa: "2027-03-10" });
    expect((await leer(id)).evaluacion).toEqual(evaluacion);
    const { ultimo, eventos } = await loAsentado(id);
    expect(ultimo).toMatchObject({ accion: "crear", despues: { calificacion: "pendiente_de_constatacion" } });
    expect(eventos).toEqual([{ tipo: "bienes.reclamo-registrado", calificacion: "pendiente_de_constatacion" }]);
  });

  it("REQ-BIE-007: con el congelamiento sin confirmar, confirmar el acta que marca espera en la auditoría, y ni la respuesta ni el último evento dan el escudo (contrato 9.6.7; T1-369)", async () => {
    const { reclamoId, linea } = await conEscudo({ confirmada: false });
    const respuesta = await mientrasSeCongela(linea, "2027-03-10", () =>
      pedir(colega, "POST", `${RECLAMOS}/${reclamoId}/constatacion/confirmacion`),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json().evaluacion).toMatchObject(PENDIENTE);
    const { eventos } = await loAsentado(reclamoId);
    expect(eventos.slice(-2)).toEqual([
      MARCADA,
      { tipo: "bienes.constatacion-del-reclamo-confirmada", calificacion: "pendiente_de_constatacion" },
    ]);
  });

  it("REQ-BIE-007: si el congelamiento tarda más que el tope, editar un reclamo y darlo de alta responden 409 `reclamo-ocupado`, que dice que se está congelando un inventario inicial, sin cambiar nada (T1-369)", async () => {
    const bienId = await bienEn(await lineaNueva());
    const reclamoId = await reclamoSobre(bienId);
    const antes = await loAsentado(reclamoId);
    const edicion = await conElTopeVencido(() => editar(reclamoId, { descripcion: "Otra" }));
    const alta = await conElTopeVencido(() =>
      pedir(concesionario, "POST", RECLAMOS, {
        bienId,
        fecha: "2027-03-05",
        referencia: "Nota CNRT GI 13/2027",
        descripcion: "Faro roto",
      }),
    );
    for (const respuesta of [edicion, alta]) {
      expect(respuesta.statusCode, respuesta.body).toBe(409);
      expect(respuesta.json()).toMatchObject({
        codigo: "reclamo-ocupado",
        title: "Se está congelando un inventario inicial de la empresa",
        detail: expect.stringContaining("volvé a intentarlo"),
      });
    }
    expect(await loAsentado(reclamoId)).toEqual(antes);
    const { reclamos } = await hacer(cnrt, "GET", `${RECLAMOS}?bienId=${bienId}`);
    expect(reclamos).toMatchObject([{ id: reclamoId, version: 1, descripcion: "Paragolpes roto" }]);
  });

  it("REQ-BIE-007: el tope de la espera vale solo para esperar al congelamiento: después, el alta y la edición esperan la cabeza de la auditoría más que ese tope y se guardan (T1-369)", async () => {
    const bienId = await bienEn(await lineaNueva());
    const reclamoId = await reclamoSobre(bienId);
    const nuevo = { bienId, fecha: "2027-03-05", referencia: "Nota CNRT GI 13/2027", descripcion: "Faro roto" };
    const TOPE_MS = 200;
    for (const [pedido, estado] of [
      [() => pedir(concesionario, "POST", RECLAMOS, nuevo), 201],
      [() => editar(reclamoId, { descripcion: "Otra" }), 200],
    ] as const) {
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: TOPE_MS };
      try {
        const { enCurso } = await entorno.dbAdmin.transaction().execute(async (trx) => {
          await sql`select secuencia from auditoria.tomar_cabeza()`.execute(trx);
          const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
          const enCurso = pedido();
          // Si `lock_timeout` no volviera a su valor, el pedido fallaría al llegar al tope.
          await hastaQueEspere(enCurso, rows[0]?.pid as number, 1, TOPE_MS * 3);
          return { enCurso };
        });
        const respuesta = await enCurso;
        expect(respuesta.statusCode, respuesta.body).toBe(estado);
      } finally {
        entorno.dependencias.plazosDeLasCargas = undefined;
      }
    }
  });

  it("REQ-BIE-007: con un acta subiéndose, un congelamiento esperándola y una edición esperando al congelamiento, terminan los tres en ese orden, sin trabarse (T1-369)", async () => {
    const { reclamoId, linea } = await conEscudo();
    const otro = await reclamoSobre(await bienEn(await lineaNueva()));
    const congelamiento = await pedirCongelar(linea, "2027-03-10");
    let soltar = () => {};
    const soltada = new Promise<void>((listo) => {
      soltar = listo;
    });
    let llego = () => {};
    const subiendo = new Promise<void>((listo) => {
      llego = listo;
    });
    entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 30_000, subidaMs: 30_000 };
    retencion = { llego, soltada };
    const pedidos: ReturnType<typeof pedir>[] = [];
    try {
      pedidos.push(adjuntar(otro, "2027-03-08"));
      await Promise.race([subiendo, pedidos[0]]);
      pedidos.push(pedir(colega, "POST", `${PEDIDOS}/${congelamiento}/confirmacion`));
      await hastaQueEspere(pedidos[1] as Promise<unknown>, null);
      pedidos.push(editar(reclamoId, { descripcion: "Paragolpes y faro rotos" }));
      await hastaQueEspere(pedidos[2] as Promise<unknown>, null, 2);
    } finally {
      retencion = undefined;
      soltar();
      await Promise.allSettled(pedidos);
      entorno.dependencias.plazosDeLasCargas = undefined;
    }
    const respuestas = await Promise.all(pedidos);
    expect(
      respuestas.map((r) => r.statusCode),
      respuestas.map((r) => r.body).join("\n"),
    ).toEqual([201, 200, 200]);
    expect(respuestas[2]?.json().evaluacion).toMatchObject(PENDIENTE);
    expect((await loAsentado(reclamoId)).eventos.slice(-2)).toEqual([
      MARCADA,
      { tipo: "bienes.reclamo-modificado", calificacion: "pendiente_de_constatacion" },
    ]);
  });
});
