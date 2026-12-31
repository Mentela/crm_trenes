// Qué almacén recibe cada módulo del punto de composición (ADR 0009 §2): uno solo, el `crearAlmacen` de
// composicion.ts. Las fábricas de los plugins se envuelven con un espía que llama a la real, para ver con qué puertos
// las llama registro.ts; la base es la efímera migrada (nunca mocks de la base) y el almacén no se toca (sin MinIO).
// `crearAlmacen` también se envuelve: devuelve el almacén real sin conectarlo, y el test compara contra ese.

import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import { type Almacen, crearAlmacen } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { relojDelSistema } from "@crm/nucleo";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";
import { modulos, type Puertos } from "./registro.ts";

vi.mock("@crm/red-ferroviaria/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/red-ferroviaria/http")>();
  return { ...real, crearPluginDeRedFerroviaria: vi.fn(real.crearPluginDeRedFerroviaria) };
});
vi.mock("@crm/ambiente/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/ambiente/http")>();
  return { ...real, crearPluginDeAmbiente: vi.fn(real.crearPluginDeAmbiente) };
});

vi.mock("@crm/bienes/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/bienes/http")>();
  return { ...real, crearPluginDeBienes: vi.fn(real.crearPluginDeBienes) };
});
vi.mock("@crm/sucesos/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/sucesos/http")>();
  return { ...real, crearPluginDeSucesos: vi.fn(real.crearPluginDeSucesos) };
});
vi.mock("@crm/archivos", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/archivos")>();
  return { ...real, crearAlmacen: vi.fn(real.crearAlmacen) };
});

const redFerroviaria = vi.mocked(crearPluginDeRedFerroviaria);
const ambiente = vi.mocked(crearPluginDeAmbiente);
const bienes = vi.mocked(crearPluginDeBienes);
const sucesos = vi.mocked(crearPluginDeSucesos);
const almacenes = vi.mocked(crearAlmacen);

type Fabrica = typeof redFerroviaria | typeof ambiente | typeof bienes | typeof sucesos;

/** El almacén que recibió la última llamada a una fábrica. */
const almacenDe = (fabrica: Fabrica) => fabrica.mock.lastCall?.[0]?.almacen;

/** Un almacén de prueba: ninguna de estas pruebas sube ni lee un archivo. */
function almacenDePrueba(): Almacen {
  const noSeUsa = () => Promise.reject(new Error("el almacén de prueba no se usa"));
  return { prepararBucket: noSeUsa, subir: noSeUsa, leer: noSeUsa, urlFirmada: noSeUsa };
}

let base: BaseDePrueba;

beforeAll(async () => {
  base = await baseMigrada();
}, 60_000);

afterAll(async () => {
  await base?.cerrar();
});

beforeEach(() => {
  for (const espia of [redFerroviaria, ambiente, bienes, sucesos, almacenes]) espia.mockClear();
});

describe("el almacén de archivos en registro.ts (ADR 0009 §2; ADR 0017, A + D)", () => {
  it("REQ-RED-023: red ferroviaria recibe el almacén de los puertos para las actas de conformidad del informe inicial", () => {
    const almacen = almacenDePrueba();
    const configuracion = leerConfiguracionDeLosModulos({});
    const puertos: Puertos = {
      db: <Tablas>() => crearDb<Tablas>(base.pool),
      almacen,
      tamanoMaximoDeArchivo: configuracion.archivos.tamanoMaximo,
      almacenDeExportaciones: { existe: async () => false, urlFirmada: async () => "" },
      concesion: configuracion.concesion,
      reloj: relojDelSistema,
      concesionDeLaRed: { tomaDePosesion: "2024-12-31", empresaConcesionaria: "trenes-del-litoral" },
      consultasDeRed: crearConsultasDeRed(),
      actaDeBienes: async () => null,
      actaDeLaRed: async () => null,
    };
    for (const modulo of modulos) modulo.plugin(puertos);

    expect(redFerroviaria).toHaveBeenCalledTimes(1);
    expect(almacenDe(redFerroviaria)).toBe(almacen);
    // La concesión de la red sigue llegando como antes (T1-99).
    expect(redFerroviaria.mock.lastCall?.[0]).toMatchObject({
      tomaDePosesion: "2024-12-31",
      empresaConcesionaria: "trenes-del-litoral",
    });
  });

  it("REQ-RED-023: componerModulos le pasa a red ferroviaria el mismo almacén que a ambiente, un solo crearAlmacen", () => {
    componerModulos({ pool: base.pool, configuracion: leerConfiguracionDeLosModulos({}) });

    expect(redFerroviaria).toHaveBeenCalledTimes(1);
    expect(ambiente).toHaveBeenCalledTimes(1);
    const deLaRed = almacenDe(redFerroviaria);
    expect(deLaRed).toBeDefined();
    expect(deLaRed).toBe(almacenDe(ambiente));
  });
});

describe("el almacén y su tamaño máximo en bienes y sucesos (ADR 0009 §2; T1-136)", () => {
  /** Los puertos con un almacén de prueba y un tamaño máximo propio. */
  function puertosDePrueba(almacen: Almacen, tamanoMaximoDeArchivo: number): Puertos {
    const configuracion = leerConfiguracionDeLosModulos({});
    return {
      db: <Tablas>() => crearDb<Tablas>(base.pool),
      almacen,
      tamanoMaximoDeArchivo,
      almacenDeExportaciones: { existe: async () => false, urlFirmada: async () => "" },
      concesion: configuracion.concesion,
      reloj: relojDelSistema,
      concesionDeLaRed: { tomaDePosesion: "2024-12-31", empresaConcesionaria: "trenes-del-litoral" },
      consultasDeRed: crearConsultasDeRed(),
      actaDeBienes: async () => null,
      actaDeLaRed: async () => null,
    };
  }

  it("REQ-BIE-005, REQ-SUC-010: bienes, sucesos y ambiente reciben el almacén de los puertos; bienes y sucesos, su tamaño máximo", () => {
    const almacen = almacenDePrueba();
    for (const modulo of modulos) modulo.plugin(puertosDePrueba(almacen, 3 * 1024 * 1024));

    for (const fabrica of [bienes, sucesos, ambiente]) {
      expect(fabrica).toHaveBeenCalledTimes(1);
      expect(almacenDe(fabrica)).toBe(almacen);
    }
    expect(bienes.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(3 * 1024 * 1024);
    expect(sucesos.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(3 * 1024 * 1024);
  });

  it("REQ-BIE-005, REQ-SUC-010: componerModulos arma un solo almacén y se lo pasa a bienes, sucesos y ambiente con el tamaño de la configuración", () => {
    const configuracion = leerConfiguracionDeLosModulos({ ARCHIVOS_TAMANO_MAXIMO_MB: "2" });
    componerModulos({ pool: base.pool, configuracion });

    expect(almacenes).toHaveBeenCalledTimes(1);
    expect(almacenes.mock.lastCall?.[0]).toBe(configuracion.archivos);
    const unico = almacenes.mock.results[0]?.value;
    expect(unico).toBeDefined();
    for (const fabrica of [bienes, sucesos, ambiente, redFerroviaria]) {
      expect(fabrica).toHaveBeenCalledTimes(1);
      expect(almacenDe(fabrica)).toBe(unico);
    }
    expect(configuracion.archivos.tamanoMaximo).toBe(2 * 1024 * 1024);
    expect(bienes.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(configuracion.archivos.tamanoMaximo);
    expect(sucesos.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(configuracion.archivos.tamanoMaximo);
  });

  it("REQ-PLA-003: ambiente recibe el tamaño máximo de los puertos y, por componerModulos, el de la configuración", () => {
    for (const modulo of modulos) modulo.plugin(puertosDePrueba(almacenDePrueba(), 3 * 1024 * 1024));
    expect(ambiente.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(3 * 1024 * 1024);

    const configuracion = leerConfiguracionDeLosModulos({ ARCHIVOS_TAMANO_MAXIMO_MB: "2" });
    componerModulos({ pool: base.pool, configuracion });
    expect(ambiente).toHaveBeenCalledTimes(2);
    expect(ambiente.mock.lastCall?.[0]?.tamanoMaximoDeArchivo).toBe(2 * 1024 * 1024);
  });

  it("REQ-SUC-010: con ARCHIVOS_TAMANO_MAXIMO_MB bajo, una evidencia de sucesos por encima de ese tamaño responde 413", async () => {
    const { verificar, emisor } = await identidadDePrueba();
    const app = crearApp({
      db: base.db,
      verificar,
      modulos: componerModulos({
        pool: base.pool,
        configuracion: leerConfiguracionDeLosModulos({ ARCHIVOS_TAMANO_MAXIMO_MB: "1" }),
      }),
    });
    try {
      await app.ready();
      // 2 MiB en base64 (unos 2,7 MiB de cuerpo): pasa el `bodyLimit` de 1 MiB de archivo y queda muy por debajo del
      // de 50 MiB por omisión, así que solo da 413 si la API le pasó a sucesos el tamaño de la configuración.
      const cuerpo = JSON.stringify({
        archivo: { tipo: "application/pdf", contenido: Buffer.alloc(2 * 1024 * 1024, 1).toString("base64") },
        capturadaEn: "2027-03-10T12:00:00-03:00",
      });
      const respuesta = await app.inject({
        method: "POST",
        url: "/sucesos/00000000-0000-4000-8000-000000000001/evidencias",
        headers: {
          authorization: `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}`,
          "content-type": "application/json",
        },
        payload: cuerpo,
      });
      expect(respuesta.statusCode).toBe(413);
    } finally {
      await app.close();
    }
  });
});
