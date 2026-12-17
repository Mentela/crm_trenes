// Integración contra PostgreSQL real (base efímera) y S3 real (MinIO con bloqueo de objetos en Docker), sin mocks.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen, huellaSha256 } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { auditar } from "@crm/auditoria";
import { crearDb, type Kysely, migrar, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { publicar, type TablasDeEventos } from "@crm/eventos";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AlRegistrarInforme, crearInformes, type InformeEmitido, type Informes } from "./informes.ts";
import { leerMetadatos } from "./pdf.ts";
import { datosDeEjemplo } from "./plantillas/parte-diario.ejemplo.ts";
import { parteDiarioV1 } from "./plantillas/parte-diario.ts";
import { crearRegistroDePlantillas, definirPlantilla } from "./plantillas.ts";
import type { TablasDeInformes } from "./tablas.ts";

const s3DePrueba = await levantarS3DePrueba();
afterAll(() => s3DePrueba.detener());
const almacen = crearAlmacen(
  configuracionDesdeEntorno({
    ARCHIVOS_S3_ENDPOINT: s3DePrueba.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3DePrueba.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3DePrueba.secretAccessKey,
    ARCHIVOS_S3_BUCKET: "crm-pruebas-informes",
    ARCHIVOS_RETENCION_DIAS: "1",
  }),
);

let base: BaseDePrueba;
let db: Kysely<TablasDeInformes>;
let informes: Informes;
const reloj = relojFijo("2027-03-02T03:10:00.000Z");
const plantillas = crearRegistroDePlantillas([parteDiarioV1]);
const corte = new Date("2027-03-02T02:59:59.000Z");
let empresaSeq = 0;
const nuevaEmpresa = () => `emp_prueba_${++empresaSeq}`;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await migrar(base.pool, [{ esquema: "informes", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  db = crearDb<TablasDeInformes>(base.pool);
  await almacen.prepararBucket();
  informes = crearInformes({ db, almacen, plantillas, reloj });
});

afterAll(async () => {
  await base?.cerrar();
});

async function errorDe(promesa: Promise<unknown>): Promise<unknown> {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba que la operación fallara");
}

describe("emitir", () => {
  it("REQ-PLA-009: guarda el PDF en archivos con su huella, la versión de plantilla y la fecha de corte", async () => {
    const empresa = nuevaEmpresa();
    const emitido = await informes.emitir({
      empresa,
      linea: "belgrano",
      plantilla: "parte-diario",
      corte,
      datos: datosDeEjemplo,
    });

    expect(emitido).toMatchObject({
      id: expect.stringMatching(/^inf_[0-9a-f-]{36}$/),
      nuevo: true,
      empresa,
      linea: "belgrano",
      plantilla: "parte-diario",
      version: 1,
      corte,
      emitidoEn: reloj.ahora(),
      archivo: { clave: `informes/parte-diario/v1/${emitido.id}.pdf`, version: expect.any(String) },
    });
    const archivo = await almacen.leer(emitido.archivo);
    expect(archivo.huella).toBe(emitido.huella);
    expect(huellaSha256(archivo.contenido)).toBe(emitido.huella);
    expect(archivo.tamano).toBe(emitido.tamano);
    expect(await leerMetadatos(archivo.contenido)).toMatchObject({
      plantilla: "parte-diario",
      version: 1,
      corte,
      huellaDatos: emitido.huellaDatos,
    });
    expect(await informes.obtener({ empresa, id: emitido.id })).toEqual({ ...emitido, nuevo: undefined });
  });

  it("REQ-PLA-009: regenerarlo con la misma versión y corte da el mismo PDF (misma huella)", async () => {
    const empresa = nuevaEmpresa();
    const emitido = await informes.emitir({
      empresa,
      plantilla: "parte-diario",
      version: 1,
      corte,
      datos: datosDeEjemplo,
    });

    const verificacion = await informes.verificar({ empresa, id: emitido.id });

    expect(verificacion).toEqual({
      coincide: true,
      huellaRegistrada: emitido.huella,
      huellaArchivo: emitido.huella,
      huellaRegenerada: emitido.huella,
    });
  });

  it("REQ-PLA-009: emitir otra vez los mismos datos con el mismo corte devuelve el informe ya emitido", async () => {
    const empresa = nuevaEmpresa();
    const primero = await informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: datosDeEjemplo });
    const otraVez = await informes.emitir({
      empresa,
      plantilla: "parte-diario",
      corte: new Date(corte),
      datos: structuredClone(datosDeEjemplo),
    });

    expect(otraVez).toEqual({ ...primero, nuevo: false });
    const filas = await db.selectFrom("informes.emitidos").select("id").where("empresa", "=", empresa).execute();
    expect(filas).toHaveLength(1);
  });

  it("otro corte u otros datos son otro informe", async () => {
    const empresa = nuevaEmpresa();
    const a = await informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: datosDeEjemplo });
    const b = await informes.emitir({
      empresa,
      plantilla: "parte-diario",
      corte: new Date("2027-03-03T02:59:59.000Z"),
      datos: datosDeEjemplo,
    });
    const c = await informes.emitir({
      empresa,
      plantilla: "parte-diario",
      corte,
      datos: { ...datosDeEjemplo, linea: "San Martín" },
    });

    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(new Set([a.huella, b.huella, c.huella]).size).toBe(3);
  });

  it("rechaza datos inválidos o una plantilla desconocida sin guardar nada", async () => {
    const empresa = nuevaEmpresa();
    const invalidos = await errorDe(
      informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: { dia: "ayer" } }),
    );
    const desconocida = await errorDe(informes.emitir({ empresa, plantilla: "inventario", corte, datos: {} }));
    const sinVersion = await errorDe(
      informes.emitir({ empresa, plantilla: "parte-diario", version: 9, corte, datos: datosDeEjemplo }),
    );

    expect(invalidos).toMatchObject({ codigo: "datos-invalidos", estado: 400 });
    expect(desconocida).toMatchObject({ codigo: "plantilla-desconocida", estado: 404 });
    expect(sinVersion).toMatchObject({ codigo: "plantilla-desconocida", estado: 404 });
    const filas = await db.selectFrom("informes.emitidos").select("id").where("empresa", "=", empresa).execute();
    expect(filas).toEqual([]);
  });
});

describe("obtener y verificar", () => {
  it("un informe de otra empresa responde 404, igual que uno que no existe", async () => {
    const propia = nuevaEmpresa();
    const emitido = await informes.emitir({ empresa: propia, plantilla: "parte-diario", corte, datos: datosDeEjemplo });

    for (const intento of [
      () => informes.obtener({ empresa: nuevaEmpresa(), id: emitido.id }),
      () => informes.verificar({ empresa: nuevaEmpresa(), id: emitido.id }),
      () => informes.obtener({ empresa: propia, id: "inf_no-existe" }),
    ]) {
      const error = await errorDe(intento());
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "no-encontrado", estado: 404 });
    }
  });

  it("REQ-PLA-009: detecta que la versión registrada ya no produce el mismo PDF", async () => {
    const empresa = nuevaEmpresa();
    const emitido = await informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: datosDeEjemplo });
    // Alguien «corrige» la versión 1 en el código en lugar de crear la 2.
    const alterada = definirPlantilla({
      ...parteDiarioV1,
      componer: (datos, contexto) => ({ ...parteDiarioV1.componer(datos, contexto), titulo: "Parte corregido" }),
    });
    const conPlantillaAlterada = crearInformes({
      db,
      almacen,
      plantillas: crearRegistroDePlantillas([alterada]),
      reloj,
    });

    const verificacion = await conPlantillaAlterada.verificar({ empresa, id: emitido.id });

    expect(verificacion.coincide).toBe(false);
    expect(verificacion.huellaRegistrada).toBe(emitido.huella);
    expect(verificacion.huellaArchivo).toBe(emitido.huella);
    expect(verificacion.huellaRegenerada).not.toBe(emitido.huella);
  });

  it("verificar sin la versión de la plantilla en el código es un error, no un «no coincide»", async () => {
    const empresa = nuevaEmpresa();
    const emitido = await informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: datosDeEjemplo });
    const sinPlantillas = crearInformes({ db, almacen, plantillas: crearRegistroDePlantillas([]), reloj });

    expect(await errorDe(sinPlantillas.verificar({ empresa, id: emitido.id }))).toMatchObject({
      codigo: "plantilla-desconocida",
    });
  });
});

describe("tabla de informes emitidos", () => {
  it("REQ-PLA-009: la base rechaza modificar o borrar un informe emitido", async () => {
    const empresa = nuevaEmpresa();
    const emitido = await informes.emitir({ empresa, plantilla: "parte-diario", corte, datos: datosDeEjemplo });

    const actualizar = await errorDe(
      sql`update informes.emitidos set huella = ${"0".repeat(64)} where id = ${emitido.id}`.execute(db),
    );
    const borrar = await errorDe(sql`delete from informes.emitidos where id = ${emitido.id}`.execute(db));

    expect(String(actualizar)).toMatch(/inalterable/);
    expect(String(borrar)).toMatch(/inalterable/);
    expect((await informes.obtener({ empresa, id: emitido.id })).huella).toBe(emitido.huella);
  });
});

// Emisión en la transacción del llamador (T1-143; contrato fijado por modulos/sucesos en T1-144, su SPEC.md
// «Emisión transaccional de informes»). Base propia migrada como crm_migrador con informes, auditoría y eventos, y
// `crearInformes` sobre la conexión de la aplicación (`dbApp`): la emisión, la auditoría y la publicación confirman
// juntas con la credencial de crm_app, o no queda nada.
describe("emitir en la transacción del llamador", () => {
  type Tablas = TablasDeInformes & TablasDeEventos;
  let baseApp: BaseDePrueba<Tablas>;
  let informesApp: Informes;
  const migraciones = (paquete: string) => path.resolve(import.meta.dirname, "../..", paquete, "db/migraciones");

  beforeAll(async () => {
    baseApp = await crearBaseDePrueba<Tablas>();
    await baseApp.migrar([
      { esquema: "auditoria", carpeta: migraciones("auditoria") },
      { esquema: "eventos", carpeta: migraciones("eventos") },
      { esquema: "informes", carpeta: migraciones("informes") },
    ]);
    informesApp = crearInformes({ db: baseApp.dbApp, almacen, plantillas, reloj });
  });

  afterAll(async () => {
    await baseApp?.cerrar();
  });

  /** Lo que haría un módulo: auditar la emisión y publicar su evento, en la `trx` que registra el informe. */
  const auditarYPublicar: AlRegistrarInforme = async (trx, informe) => {
    await auditar(trx, {
      actor: "sistema:prueba",
      accion: "emitir",
      recurso: `pruebas.informe/${informe.id}`,
      despues: { empresa: informe.empresa, corte: informe.corte.toISOString() },
    });
    await publicar(trx, { tipo: "pruebas.informe-emitido", version: 1, datos: { informeId: informe.id } });
  };

  /** Lo que quedó confirmado de una empresa, visto como dueña: informes, auditorías y eventos. */
  async function confirmado(empresa: string) {
    const emitidos = await baseApp.db
      .selectFrom("informes.emitidos")
      .select("id")
      .where("empresa", "=", empresa)
      .execute();
    const auditorias = (
      await sql<{ recurso: string }>`select recurso from auditoria.registro
        where recurso like 'pruebas.informe/%' and despues->>'empresa' = ${empresa}`.execute(baseApp.db)
    ).rows;
    const eventos = await baseApp.db
      .selectFrom("eventos.outbox")
      .select("datos")
      .where("tipo", "=", "pruebas.informe-emitido")
      .where(sql<boolean>`datos->>'informeId' in (${sql.join([...emitidos.map((e) => e.id), "-"])})`)
      .execute();
    return { emitidos, auditorias, eventos };
  }

  const emitirCon = (empresa: string, alRegistrar?: AlRegistrarInforme) =>
    informesApp.emitir({
      empresa,
      linea: "belgrano",
      plantilla: "parte-diario",
      corte,
      datos: datosDeEjemplo,
      alRegistrar,
    });

  it("REQ-PLA-009: como crm_app, registra el informe nuevo y corre alRegistrar en la misma transacción, que audita y publica", async () => {
    const empresa = nuevaEmpresa();
    const recibidos: { esTransaccion: boolean; informe: InformeEmitido }[] = [];

    const emitido = await emitirCon(empresa, async (trx, informe) => {
      recibidos.push({ esTransaccion: trx.isTransaction, informe });
      // Dentro de la transacción la fila ya está, aunque nadie más la vea todavía.
      const enTrx = await (trx as Transaction<TablasDeInformes>)
        .selectFrom("informes.emitidos")
        .select("id")
        .where("id", "=", informe.id)
        .execute();
      expect(enTrx).toEqual([{ id: informe.id }]);
      await auditarYPublicar(trx, informe);
    });

    expect(emitido).toMatchObject({ nuevo: true, registradoEnTransaccion: true, empresa, corte });
    const { nuevo: _nuevo, registradoEnTransaccion: _enTrx, ...informe } = emitido;
    expect(recibidos).toEqual([{ esTransaccion: true, informe }]);
    expect(await informesApp.obtener({ empresa, id: emitido.id })).toEqual(informe);
    expect(await confirmado(empresa)).toEqual({
      emitidos: [{ id: emitido.id }],
      auditorias: [{ recurso: `pruebas.informe/${emitido.id}` }],
      eventos: [{ datos: { informeId: emitido.id } }],
    });
  });

  it("REQ-PLA-009: si alRegistrar falla, no queda fila en informes.emitidos ni auditoría ni evento, el error se propaga y el PDF subido queda huérfano", async () => {
    const empresa = nuevaEmpresa();
    const falla = new Error("falla al auditar");
    let subido: InformeEmitido["archivo"] | undefined;

    const error = await errorDe(
      emitirCon(empresa, async (trx, informe) => {
        subido = informe.archivo;
        await auditarYPublicar(trx, informe);
        throw falla;
      }),
    );

    expect(error).toBe(falla);
    expect(await confirmado(empresa)).toEqual({ emitidos: [], auditorias: [], eventos: [] });
    // Documentado: el PDF se sube antes y fuera de la transacción, así que queda en el almacén sin informe que lo
    // registre (ocupa lugar, pero no es un informe: nadie lo obtiene ni lo verifica).
    expect(subido).toBeDefined();
    const huerfano = await almacen.leer(subido as InformeEmitido["archivo"]);
    expect(huerfano.tamano).toBeGreaterThan(0);

    // La falla no deja nada que trabe la emisión siguiente: el mismo corte se emite como nuevo.
    const reintento = await emitirCon(empresa, auditarYPublicar);
    expect(reintento).toMatchObject({ nuevo: true, registradoEnTransaccion: true });
    expect(reintento.archivo.clave).not.toBe(subido?.clave);
    expect(await confirmado(empresa)).toEqual({
      emitidos: [{ id: reintento.id }],
      auditorias: [{ recurso: `pruebas.informe/${reintento.id}` }],
      eventos: [{ datos: { informeId: reintento.id } }],
    });
  });

  it("REQ-PLA-009: emitir otra vez lo mismo devuelve el ya emitido con nuevo: false, sin volver a llamar a alRegistrar: un registro, una auditoría y un evento", async () => {
    const empresa = nuevaEmpresa();
    let llamadas = 0;
    const contando: AlRegistrarInforme = async (trx, informe) => {
      llamadas++;
      await auditarYPublicar(trx, informe);
    };

    const primero = await emitirCon(empresa, contando);
    const segundo = await emitirCon(empresa, contando);

    expect(primero).toMatchObject({ nuevo: true, registradoEnTransaccion: true });
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect(llamadas).toBe(1);
    expect(await confirmado(empresa)).toEqual({
      emitidos: [{ id: primero.id }],
      auditorias: [{ recurso: `pruebas.informe/${primero.id}` }],
      eventos: [{ datos: { informeId: primero.id } }],
    });
  });

  it("REQ-PLA-009: dos emisiones idénticas a la vez: la que pierde la carrera del onConflict devuelve nuevo: false sin llamar a alRegistrar", async () => {
    const empresa = nuevaEmpresa();
    let llamadas = 0;
    // La primera que registra retiene su transacción hasta que la otra espera el índice único: así las dos pasaron la
    // búsqueda previa sin encontrar nada y la decide el `on conflict do nothing`.
    const reteniendo: AlRegistrarInforme = async (trx, informe) => {
      llamadas++;
      await hastaQueOtraEspereUnBloqueo(baseApp.db);
      await auditarYPublicar(trx, informe);
    };

    const emitidos = await Promise.all([emitirCon(empresa, reteniendo), emitirCon(empresa, reteniendo)]);

    expect(llamadas).toBe(1);
    expect(new Set(emitidos.map((e) => e.id)).size).toBe(1);
    expect(emitidos.map((e) => e.nuevo).sort()).toEqual([false, true]);
    expect(emitidos.every((e) => e.registradoEnTransaccion === true)).toBe(true);
    expect(await confirmado(empresa)).toEqual({
      emitidos: [{ id: emitidos[0]?.id }],
      auditorias: [{ recurso: `pruebas.informe/${emitidos[0]?.id}` }],
      eventos: [{ datos: { informeId: emitidos[0]?.id } }],
    });
  });

  it("REQ-PLA-009: si la que ganó la carrera falla en alRegistrar, la otra registra el informe como nuevo y corre el suyo", async () => {
    const empresa = nuevaEmpresa();
    const falla = new Error("falla de la primera");
    let llamadas = 0;
    const primeraFalla: AlRegistrarInforme = async (trx, informe) => {
      llamadas++;
      if (llamadas === 1) {
        await hastaQueOtraEspereUnBloqueo(baseApp.db);
        throw falla;
      }
      await auditarYPublicar(trx, informe);
    };

    const [a, b] = await Promise.allSettled([emitirCon(empresa, primeraFalla), emitirCon(empresa, primeraFalla)]);
    const resultados = [a, b];

    expect(llamadas).toBe(2);
    expect(resultados.filter((r) => r.status === "rejected").map((r) => r.reason)).toEqual([falla]);
    const exito = resultados.find((r) => r.status === "fulfilled")?.value;
    expect(exito).toMatchObject({ nuevo: true, registradoEnTransaccion: true });
    expect(await confirmado(empresa)).toEqual({
      emitidos: [{ id: exito?.id }],
      auditorias: [{ recurso: `pruebas.informe/${exito?.id}` }],
      eventos: [{ datos: { informeId: exito?.id } }],
    });
  });

  it("REQ-PLA-009: como crm_app, sin alRegistrar emite como antes y no declara registradoEnTransaccion", async () => {
    const empresa = nuevaEmpresa();

    const primero = await emitirCon(empresa);
    const segundo = await emitirCon(empresa);

    expect(primero.nuevo).toBe(true);
    expect("registradoEnTransaccion" in primero).toBe(false);
    expect(segundo).toEqual({ ...primero, nuevo: false });
    expect("registradoEnTransaccion" in segundo).toBe(false);
    expect((await confirmado(empresa)).emitidos).toEqual([{ id: primero.id }]);
  });
});

/** Espera a que otra conexión de la base quede esperando un bloqueo (la emisión que pierde la carrera). */
async function hastaQueOtraEspereUnBloqueo<Esquema>(db: Kysely<Esquema>) {
  for (let intento = 0; intento < 400; intento++) {
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`.execute(db);
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((listo) => setTimeout(listo, 25));
  }
  throw new Error("la otra emisión no llegó a esperar el índice único");
}
