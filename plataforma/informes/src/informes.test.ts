// Integración contra PostgreSQL real (base efímera) y S3 real (MinIO con bloqueo de objetos en Docker), sin mocks.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen, huellaSha256 } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { crearDb, type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearInformes, type Informes } from "./informes.ts";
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
