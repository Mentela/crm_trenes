// La exportación escribe por partes y no falla por la cantidad de datos (T1-644; REQ-PLA-011; técnico 9.2.6): el archivo
// y su huella son los de siempre, byte a byte, y lo que se lee y se escribe de una vez no crece con las filas.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  condicionDeAlcance,
  exportarEsquema,
  exportarEsquemaCompleto,
  type FormatoDeExportacion,
} from "./exportacion.ts";
import { crearDb, type Kysely, sql } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

// `node:fs/promises` pasa todo al real, salvo que un test pida que el disco falle al llegar a cierta cantidad de bytes.
const disco = vi.hoisted(() => ({ fallaDesde: Number.POSITIVE_INFINITY, escritos: 0 }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...real,
    open: async (...args: Parameters<typeof real.open>) => {
      const archivo = await real.open(...args);
      for (const metodo of ["write", "writeFile", "appendFile"] as const) {
        const original = archivo[metodo].bind(archivo) as (...a: unknown[]) => Promise<unknown>;
        Object.assign(archivo, {
          [metodo]: async (datos: string | Buffer, ...resto: unknown[]) => {
            if (disco.escritos + Buffer.byteLength(datos) > disco.fallaDesde) {
              // Como un disco que se llena: entra una parte y falla.
              await original(Buffer.from(datos).subarray(0, 1000));
              throw Object.assign(new Error("no queda lugar en el disco"), { code: "ENOSPC" });
            }
            disco.escritos += Buffer.byteLength(datos);
            return original(datos, ...resto);
          },
        });
      }
      return archivo;
    },
  };
});

const MB = 1024 * 1024;
/** El texto más largo que admite Node: 2^29 - 24 caracteres. */
const TEXTO_MAXIMO = 2 ** 29 - 24;
const FORMATOS: FormatoDeExportacion[] = ["csv", "json"];

let base: BaseDePrueba;
let db: Kysely<Record<string, never>>;
let temporal: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  db = crearDb(base.pool);
  temporal = await mkdtemp(path.join(tmpdir(), "crm-exportacion-por-partes-"));
});

afterEach(() => {
  disco.fallaDesde = Number.POSITIVE_INFINITY;
  disco.escritos = 0;
});

afterAll(async () => {
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
const carpetaNueva = () => path.join(temporal, `exportacion-${++carpetas}`);

const huellaDe = (contenido: string) => createHash("sha256").update(contenido).digest("hex");

/** La huella de un archivo que puede no entrar en memoria. */
async function huellaDelArchivo(archivo: string): Promise<string> {
  const huella = createHash("sha256");
  for await (const trozo of createReadStream(archivo)) huella.update(trozo as Buffer);
  return huella.digest("hex");
}

type Fila = Record<string, string | null>;

/** El archivo como lo armaba la exportación antes de T1-644: todo en un solo texto. Es la referencia, no se cambia. */
function comoAntes(columnas: string[], filas: Fila[], formato: FormatoDeExportacion): string {
  const campoCsv = (valor: string) =>
    valor === "" || /[",\r\n]/.test(valor) ? `"${valor.replaceAll('"', '""')}"` : valor;
  let texto = formato === "csv" ? `${columnas.map(campoCsv).join(",")}\n` : "[";
  filas.forEach((fila, i) => {
    if (formato === "csv") {
      texto += `${columnas.map((c) => (fila[c] === null ? "" : campoCsv(fila[c] as string))).join(",")}\n`;
    } else {
      const objeto = Object.fromEntries(columnas.map((c) => [c, fila[c] ?? null]));
      texto += `${i === 0 ? "\n" : ",\n"}${JSON.stringify(objeto)}`;
    }
  });
  if (formato === "json") texto += filas.length === 0 ? "]\n" : "\n]\n";
  return texto;
}

describe("exportación por partes: el mismo archivo que antes (T1-644)", () => {
  // Una columna con un número por nombre va primera en un objeto de JavaScript, y así sale en el JSON.
  const PROTO = "__proto__";
  const COLUMNAS = ["id", 'común, con "comillas"', "7", PROTO, "texto"];
  // Un par sustituto en cada límite de 1 Mi caracteres, corrido en uno para que caiga del otro lado.
  const PARES = "😀".repeat(1_200_000);
  const VALORES: (string | null)[] = [
    null,
    "",
    "simple",
    'con "comillas", comas',
    "dos\nlíneas\r\ny \\ barra, tab\t, control \u0001 y separadores \u2028\u2029",
    PARES,
    `a${PARES}`,
    `"${PARES}"`,
    '"'.repeat(3 * MB),
    `${"x".repeat(MB - 1)}"${"\n".repeat(MB)}`,
    "x".repeat(MB),
    "x".repeat(MB + 1),
    "\\",
  ];
  const filas: Fila[] = VALORES.map((valor, i) => {
    const fila = Object.create(null) as Fila;
    fila.id = String(i + 1);
    fila['común, con "comillas"'] = i % 2 ? null : "";
    fila["7"] = String(i * 7);
    fila[PROTO] = i % 3 ? "ñandú" : null;
    fila.texto = valor;
    return fila;
  });

  beforeAll(async () => {
    await sql`
      create schema iguales;
      create table iguales.sin_filas (id int primary key, texto text);
      create table iguales.sin_columnas_que_salgan (dni text);
      comment on column iguales.sin_columnas_que_salgan.dni is 'reservado';
      insert into iguales.sin_columnas_que_salgan values ('1'), ('2');
      create table iguales.varias (
        id int primary key, "común, con ""comillas""" text, "7" text, "__proto__" text, texto text
      );
    `.execute(db);
    for (const fila of filas) {
      await sql`insert into iguales.varias values (${sql.join(COLUMNAS.map((c) => fila[c] ?? null))})`.execute(db);
    }
  });

  for (const formato of FORMATOS) {
    it(`REQ-PLA-011: en ${formato} cada archivo y su huella son los de antes, byte a byte, con textos largos, pares sustitutos, comillas y nulos`, async () => {
      for (const tamanoDeLote of [1, 4, 1000]) {
        const carpeta = carpetaNueva();
        const manifiesto = await exportarEsquemaCompleto(db, {
          esquema: "iguales",
          destino: carpeta,
          formato,
          tamanoDeLote,
        });
        const esperados = {
          sin_columnas_que_salgan: comoAntes([], [{}, {}], formato),
          sin_filas: comoAntes(["id", "texto"], [], formato),
          varias: comoAntes(COLUMNAS, filas, formato),
        };
        for (const [tabla, esperado] of Object.entries(esperados)) {
          const escrito = await readFile(path.join(carpeta, `${tabla}.${formato}`));
          // `toBe` y no `toEqual`: una diferencia en un archivo de varios MB no se imprime entera.
          expect(escrito.equals(Buffer.from(esperado)), `${tabla} con lotes de ${tamanoDeLote}`).toBe(true);
          expect(manifiesto.tablas.find((t) => t.tabla === tabla)?.huella).toBe(huellaDe(esperado));
        }
      }
    });

    it(`REQ-PLA-011: en ${formato} lo que devuelve una regla sale igual que antes, también si es un texto largo`, async () => {
      const carpeta = carpetaNueva();
      const manifiesto = await exportarEsquemaCompleto(db, {
        esquema: "iguales",
        destino: carpeta,
        formato,
        reglas: { "varias.texto": ({ texto }) => (texto ? `[${texto}]` : null) },
      });
      const tratadas = filas.map((f) => {
        const tratada = Object.assign(Object.create(null) as Fila, f);
        tratada.texto = f.texto ? `[${f.texto}]` : null;
        return tratada;
      });
      const esperado = comoAntes(COLUMNAS, tratadas, formato);
      expect((await readFile(path.join(carpeta, `varias.${formato}`))).equals(Buffer.from(esperado))).toBe(true);
      expect(manifiesto.tablas.find((t) => t.tabla === "varias")?.huella).toBe(huellaDe(esperado));
    });
  }
});

describe("exportación por partes: la cantidad de datos no la hace fallar (T1-644)", () => {
  const FILAS = 5;
  const LARGO = 110 * MB;

  beforeAll(async () => {
    await sql`
      create schema grandes;
      create table grandes.contenidos (id int primary key, texto text);
      insert into grandes.contenidos select i, repeat('x', ${sql.lit(LARGO)}) from generate_series(1, ${sql.lit(FILAS)}) i;
      create schema una_fila;
      create table una_fila.contenidos (id int primary key, texto text);
      insert into una_fila.contenidos values (1, repeat('"', ${sql.lit(270 * MB)}));
      create schema medianas;
      create table medianas.contenidos (id int primary key, texto text);
      insert into medianas.contenidos
        select i, case when i = 30 then repeat('x', ${sql.lit(20 * MB)}) when i <= 40 then repeat('x', ${sql.lit(3 * MB)}) else 'corto' end
          from generate_series(1, 2500) i;
      create table medianas.sin_clave (texto text);
      insert into medianas.sin_clave
        select case when i <= 20 then repeat('x', ${sql.lit(3 * MB)}) else i::text end from generate_series(1, 40) i;
    `.execute(db);
  }, 120_000);

  for (const formato of FORMATOS) {
    it(`REQ-PLA-011: en ${formato} exporta un lote que no entra en un solo texto de Node (más de 512 MB)`, async () => {
      expect(FILAS * LARGO).toBeGreaterThan(TEXTO_MAXIMO);
      const carpeta = carpetaNueva();
      const { tablas } = await exportarEsquemaCompleto(db, { esquema: "grandes", destino: carpeta, formato });
      const archivo = path.join(carpeta, `contenidos.${formato}`);
      expect(tablas).toMatchObject([{ tabla: "contenidos", filas: FILAS }]);
      // Lo que rodea a los textos, con textos vacíos en el lugar de los largos (en CSV, `""` son dos caracteres más).
      const cortas = Array.from({ length: FILAS }, (_, i) => ({ id: String(i + 1), texto: "-" }));
      const alrededor = comoAntes(["id", "texto"], cortas, formato).length - FILAS;
      expect((await stat(archivo)).size).toBe(alrededor + FILAS * LARGO);
      expect(tablas[0]?.huella).toBe(await huellaDelArchivo(archivo));
      await rm(carpeta, { recursive: true });
    }, 120_000);

    it(`REQ-PLA-011: en ${formato} exporta una fila que, ya escrita, no entra en un solo texto de Node`, async () => {
      const carpeta = carpetaNueva();
      const { tablas } = await exportarEsquemaCompleto(db, { esquema: "una_fila", destino: carpeta, formato });
      const archivo = path.join(carpeta, `contenidos.${formato}`);
      const { size } = await stat(archivo);
      expect(size).toBeGreaterThan(TEXTO_MAXIMO);
      // Cada comilla sale en dos caracteres, en CSV y en JSON.
      const alrededor = comoAntes(["id", "texto"], [{ id: "1", texto: '"' }], formato).length - 2;
      expect(size).toBe(alrededor + 2 * 270 * MB);
      expect(tablas[0]?.huella).toBe(await huellaDelArchivo(archivo));
      await rm(carpeta, { recursive: true });
    }, 120_000);
  }

  it("REQ-PLA-011: lo que lee de una vez no crece con las filas: hasta 16 MB, o una sola fila si pasa ese tamaño", async () => {
    const lotes: Record<string, number[]> = {};
    const { tablas } = await exportarEsquemaCompleto(db, {
      esquema: "medianas",
      destino: carpetaNueva(),
      alLeerLote: (tabla, filas) => {
        lotes[tabla] = [...(lotes[tabla] ?? []), filas];
      },
    });
    // 3 MB por fila: de a 5. La 30, de 20 MB, sola. Las cortas siguen de a 1000, contando desde la primera fila.
    expect(lotes.contenidos).toEqual([5, 5, 5, 5, 5, 4, 1, 5, 965, 1000, 500]);
    expect(lotes.sin_clave?.reduce((a, b) => a + b, 0)).toBe(40);
    expect(Math.max(...(lotes.sin_clave ?? []))).toBeLessThanOrEqual(25);
    expect(tablas.map((t) => [t.tabla, t.filas])).toEqual([
      ["contenidos", 2500],
      ["sin_clave", 40],
    ]);
  });

  it("REQ-PLA-011: con un filtro, mide y lee las mismas filas", async () => {
    const lotes: number[] = [];
    const condicion = condicionDeAlcance(
      { empresas: ["30", "31", "2500"], lineas: "sin-restriccion", ramales: "sin-restriccion" },
      { empresa: "id" },
    );
    const { tablas } = await exportarEsquema(db, {
      esquema: "medianas",
      destino: carpetaNueva(),
      filtros: { contenidos: { condicion }, sin_clave: { condicion: condicionDeAlcance(null, {}) } },
      alLeerLote: (_, filas) => lotes.push(filas),
    });
    expect(lotes).toEqual([1, 2]);
    expect(tablas.map((t) => t.filas)).toEqual([3, 0]);
  });

  for (const formato of FORMATOS) {
    it(`REQ-PLA-011: en ${formato}, si el disco falla por la mitad, no queda el archivo a medias ni el manifiesto`, async () => {
      const carpeta = carpetaNueva();
      disco.fallaDesde = 30 * MB;
      const intento = exportarEsquemaCompleto(db, { esquema: "medianas", destino: carpeta, formato });
      await expect(intento).rejects.toThrow("no queda lugar en el disco");
      expect(disco.escritos).toBeGreaterThan(0);
      expect(await readdir(carpeta)).toEqual([]);
    });
  }
});
