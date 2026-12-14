// Qué almacén recibe cada módulo del punto de composición (ADR 0009 §2): uno solo, el `crearAlmacen` de
// composicion.ts. Las fábricas de los plugins se envuelven con un espía que llama a la real, para ver con qué puertos
// las llama registro.ts; la base es la efímera migrada (nunca mocks de la base) y el almacén no se toca (sin MinIO).

import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import type { Almacen } from "@crm/archivos";
import { crearDb } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { relojDelSistema } from "@crm/nucleo";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada } from "./pruebas.test-utils.ts";
import { modulos, type Puertos } from "./registro.ts";

vi.mock("@crm/red-ferroviaria/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/red-ferroviaria/http")>();
  return { ...real, crearPluginDeRedFerroviaria: vi.fn(real.crearPluginDeRedFerroviaria) };
});
vi.mock("@crm/ambiente/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/ambiente/http")>();
  return { ...real, crearPluginDeAmbiente: vi.fn(real.crearPluginDeAmbiente) };
});

const redFerroviaria = vi.mocked(crearPluginDeRedFerroviaria);
const ambiente = vi.mocked(crearPluginDeAmbiente);

/** El almacén que recibió la última llamada a una fábrica. */
const almacenDe = (fabrica: typeof redFerroviaria | typeof ambiente) => fabrica.mock.lastCall?.[0]?.almacen;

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
  redFerroviaria.mockClear();
  ambiente.mockClear();
});

describe("el almacén de archivos en registro.ts (ADR 0009 §2; ADR 0017, A + D)", () => {
  it("REQ-RED-023: red ferroviaria recibe el almacén de los puertos para las actas de conformidad del informe inicial", () => {
    const almacen = almacenDePrueba();
    const configuracion = leerConfiguracionDeLosModulos({});
    const puertos: Puertos = {
      db: <Tablas>() => crearDb<Tablas>(base.pool),
      almacen,
      almacenDeExportaciones: { existe: async () => false, urlFirmada: async () => "" },
      concesion: configuracion.concesion,
      reloj: relojDelSistema,
      concesionDeLaRed: { tomaDePosesion: "2024-12-31", empresaConcesionaria: "trenes-del-litoral" },
      consultasDeRed: crearConsultasDeRed(),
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
