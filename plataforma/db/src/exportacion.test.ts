import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { lstat, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type AlcanceDeExportacion,
  condicionDeAlcance,
  ErrorDeExportacion,
  exportarEsquema,
  exportarEsquemaCompleto,
  type FiltroDeTabla,
  type Manifiesto,
  verificarExportacion,
} from "./exportacion.ts";
import { crearDb, type Kysely, sql } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

// T1-246: `node:fs/promises` pasa todo al real; los tests de la carrera entre `lstat` y `mkdir` registran las rutas y
// hacen aparecer el destino justo después del `lstat` que dio ENOENT.
const espiaFs = vi.hoisted(() => ({
  llamadas: [] as { operacion: string; ruta: string }[],
  trasLstatAusente: null as null | { ruta: string; crear: () => void },
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const registrar = (operacion: string, ruta: unknown) => espiaFs.llamadas.push({ operacion, ruta: String(ruta) });
  return {
    ...real,
    lstat: async (...args: Parameters<typeof real.lstat>) => {
      registrar("lstat", args[0]);
      try {
        return await real.lstat(...args);
      } catch (error) {
        const pendiente = espiaFs.trasLstatAusente;
        if ((error as NodeJS.ErrnoException).code === "ENOENT" && pendiente && pendiente.ruta === String(args[0])) {
          espiaFs.trasLstatAusente = null;
          pendiente.crear();
        }
        throw error;
      }
    },
    mkdir: (...args: Parameters<typeof real.mkdir>) => {
      registrar("mkdir", args[0]);
      return real.mkdir(...args);
    },
    readdir: (...args: Parameters<typeof real.readdir>) => {
      registrar("readdir", args[0]);
      return real.readdir(...args);
    },
    open: (...args: Parameters<typeof real.open>) => {
      registrar("open", args[0]);
      return real.open(...args);
    },
    rm: (...args: Parameters<typeof real.rm>) => {
      registrar("rm", args[0]);
      return real.rm(...args);
    },
  };
});

let base: BaseDePrueba;
let db: Kysely<Record<string, never>>;
let temporal: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  db = crearDb(base.pool);
  temporal = await mkdtemp(path.join(tmpdir(), "crm-exportacion-"));
  await sql`
    create schema expo;
    create table expo.sucesos (
      id int primary key,
      empresa_id text not null,
      linea text,
      ramal text,
      titulo text,
      ocurrido_en timestamptz
    );
    create table expo.notas (
      id int primary key,
      suceso_id int not null references expo.sucesos (id),
      texto text
    );
    create table expo.adjuntos (
      id int primary key,
      nota_id int not null references expo.notas (id),
      nombre text
    );
    create table expo.testigos (
      id int primary key,
      suceso_id int not null references expo.sucesos (id),
      dni text
    );
    comment on table expo.testigos is 'reservado: Ley 25.326';
    alter table expo.sucesos add column denunciante text;
    comment on column expo.sucesos.denunciante is 'reservado';
    alter table expo.sucesos add column telefono text;

    insert into expo.sucesos values
      (1, 'concesionaria', 'belgrano', 'C3', 'Arrollamiento, "km 12"', '2026-01-02 03:04:05+00', 'Juan Pérez', '111'),
      (2, 'concesionaria', 'belgrano', 'C14', 'Descarrilamiento', null, 'Ana Gómez', '222'),
      (3, 'via-norte', 'belgrano', 'C3', 'Paso a nivel', '2026-02-03 00:00:00+00', null, null),
      (4, 'concesionaria', null, null, 'Sin ubicación', null, null, null),
      (5, 'concesionaria', 'belgrano', 'C3', '', null, null, null);
    insert into expo.notas values (10, 1, 'nota de la concesionaria'), (11, 3, 'nota de vía norte'), (12, 2, null);
    insert into expo.adjuntos values (100, 10, 'foto.jpg'), (101, 11, 'acta.pdf');
    insert into expo.testigos values (1000, 1, '20111222');
  `.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
const carpetaNueva = () => path.join(temporal, `exportacion-${++carpetas}`);

const alcanceDe = (alcance: AlcanceDeExportacion): Record<string, FiltroDeTabla> => {
  const raiz = condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea", ramal: "ramal" });
  return {
    sucesos: { condicion: raiz },
    notas: { camino: [{ tabla: "sucesos", columna: "suceso_id" }], condicion: raiz },
    adjuntos: {
      camino: [
        { tabla: "notas", columna: "nota_id" },
        { tabla: "sucesos", columna: "suceso_id" },
      ],
      condicion: raiz,
    },
    testigos: { camino: [{ tabla: "sucesos", columna: "suceso_id" }], condicion: raiz },
  };
};

const soloConcesionaria = alcanceDe({
  empresas: ["concesionaria"],
  lineas: "sin-restriccion",
  ramales: "sin-restriccion",
});

const leerJson = async (carpeta: string, archivo: string) =>
  JSON.parse(await readFile(path.join(carpeta, archivo), "utf8")) as Record<string, string | null>[];

const tablaDe = (manifiesto: Manifiesto, tabla: string) => manifiesto.tablas.find((t) => t.tabla === tabla);

describe("condicionDeAlcance", () => {
  // Mismos casos que `dentroDeAlcance` de @crm/identidad (permisos.test.ts): una dimensión restringida exige que
  // el recurso la tenga y esté en la lista; sin restricción, entra aunque no la tenga.
  const subcontratistaC3: AlcanceDeExportacion = {
    empresas: ["via-norte", "concesionaria"],
    lineas: ["belgrano"],
    ramales: ["C3"],
  };
  const cnrt: AlcanceDeExportacion = {
    empresas: "sin-restriccion",
    lineas: "sin-restriccion",
    ramales: "sin-restriccion",
  };
  const casos: [string, AlcanceDeExportacion, [string, string | null, string | null], boolean][] = [
    ["recurso de su ramal y su empresa", subcontratistaC3, ["via-norte", "belgrano", "C3"], true],
    ["recurso de otro ramal", subcontratistaC3, ["concesionaria", "belgrano", "C14"], false],
    ["recurso de otra empresa", subcontratistaC3, ["operador-dos", "belgrano", "C3"], false],
    ["recurso de otra línea", subcontratistaC3, ["concesionaria", "san-martin", "C3"], false],
    [
      "recurso de toda la línea (ramal NULL) con ramales restringidos",
      subcontratistaC3,
      ["concesionaria", "belgrano", null],
      false,
    ],
    ["recurso sin línea ni ramal con ambas restringidas", subcontratistaC3, ["concesionaria", null, null], false],
    ["sin restricción, entra aunque no tenga línea ni ramal", cnrt, ["operador-dos", null, null], true],
  ];

  for (const [nombre, alcance, [empresa, linea, ramal], esperado] of casos) {
    it(`REQ-PLA-011: ${nombre} → ${esperado ? "entra" : "queda fuera"}, como dentroDeAlcance`, async () => {
      const condicion = condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea", ramal: "ramal" });
      const { rows } = await sql<{ entra: boolean }>`
        select ${condicion.enAlias("r")} as entra
        from (values (${empresa}::text, ${linea}::text, ${ramal}::text)) as r (empresa_id, linea, ramal)
      `.execute(db);
      expect(rows[0]?.entra).toBe(esperado);
    });
  }

  it("REQ-PLA-011: una dimensión restringida sin columna en la tabla deja fuera la fila", async () => {
    const condicion = condicionDeAlcance(
      { empresas: ["concesionaria"], lineas: "sin-restriccion", ramales: ["C3"] },
      { empresa: "empresa_id" },
    );
    const { rows } = await sql<{ entra: boolean }>`
      select ${condicion.enAlias("r")} as entra from (values ('concesionaria'::text)) as r (empresa_id)
    `.execute(db);
    expect(rows[0]?.entra).toBe(false);
  });

  it("REQ-PLA-011: sin permiso (filtroDeAlcance devolvió null) no entra nada", async () => {
    const condicion = condicionDeAlcance(null, { empresa: "empresa_id" });
    const { rows } = await sql<{ entra: boolean }>`
      select ${condicion.enAlias("r")} as entra from (values ('concesionaria'::text)) as r (empresa_id)
    `.execute(db);
    expect(rows[0]?.entra).toBe(false);
  });
});

describe("exportarEsquema: filtro obligatorio por tabla", () => {
  it("REQ-PLA-011: con dos empresas no sale ninguna fila de la otra, tampoco en las tablas hijas", async () => {
    const carpeta = carpetaNueva();
    const manifiesto = await exportarEsquema(db, {
      esquema: "expo",
      destino: carpeta,
      formato: "json",
      filtros: soloConcesionaria,
    });

    const sucesos = await leerJson(carpeta, "sucesos.json");
    expect(sucesos.map((s) => s.empresa_id)).toEqual([
      "concesionaria",
      "concesionaria",
      "concesionaria",
      "concesionaria",
    ]);
    expect((await leerJson(carpeta, "notas.json")).map((n) => n.id)).toEqual(["10", "12"]);
    expect((await leerJson(carpeta, "adjuntos.json")).map((a) => a.id)).toEqual(["100"]);
    expect(tablaDe(manifiesto, "notas")?.filas).toBe(2);
    expect(tablaDe(manifiesto, "adjuntos")?.filas).toBe(1);
  });

  it("REQ-PLA-011: el alcance por ramal deja fuera los sucesos sin ramal", async () => {
    const carpeta = carpetaNueva();
    await exportarEsquema(db, {
      esquema: "expo",
      destino: carpeta,
      formato: "json",
      filtros: alcanceDe({ empresas: "sin-restriccion", lineas: "sin-restriccion", ramales: ["C3"] }),
    });
    expect((await leerJson(carpeta, "sucesos.json")).map((s) => s.id)).toEqual(["1", "3", "5"]);
  });

  it("REQ-PLA-011: una tabla sin filtro hace fallar la exportación y no escribe nada", async () => {
    const carpeta = carpetaNueva();
    const { adjuntos: _sinFiltro, ...filtros } = soloConcesionaria;
    const intento = exportarEsquema(db, { esquema: "expo", destino: carpeta, filtros });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/adjuntos/);
    await expect(readFile(path.join(carpeta, "manifiesto.json"))).rejects.toThrow();
  });

  it("REQ-PLA-011: un filtro para una tabla que no existe hace fallar la exportación", async () => {
    const intento = exportarEsquema(db, {
      esquema: "expo",
      destino: carpetaNueva(),
      filtros: { ...soloConcesionaria, sucesoss: soloConcesionaria.sucesos as FiltroDeTabla },
    });
    await expect(intento).rejects.toThrow(/sucesoss/);
  });

  it("REQ-PLA-011: exportarEsquemaCompleto exporta todas las filas sin filtro", async () => {
    const carpeta = carpetaNueva();
    const manifiesto = await exportarEsquemaCompleto(db, { esquema: "expo", destino: carpeta, formato: "json" });
    expect(tablaDe(manifiesto, "sucesos")?.filas).toBe(5);
    expect(tablaDe(manifiesto, "notas")?.filas).toBe(3);
    expect(tablaDe(manifiesto, "adjuntos")?.filas).toBe(2);
  });
});

describe("exportarEsquema: manifiesto y verificación", () => {
  it("REQ-PLA-011: el manifiesto lista cada tabla con sus filas y la huella SHA-256 de su archivo", async () => {
    const carpeta = carpetaNueva();
    const manifiesto = await exportarEsquema(db, { esquema: "expo", destino: carpeta, filtros: soloConcesionaria });

    expect(manifiesto.formato).toBe("csv");
    expect(manifiesto.tablas.map((t) => t.tabla)).toEqual(["adjuntos", "notas", "sucesos"]);
    for (const tabla of manifiesto.tablas) {
      expect(tabla.archivo).toBe(`${tabla.tabla}.csv`);
      expect(tabla.huella).toMatch(/^[0-9a-f]{64}$/);
    }
    const enDisco = JSON.parse(await readFile(path.join(carpeta, "manifiesto.json"), "utf8"));
    expect(enDisco).toEqual(manifiesto);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: el CSV distingue NULL de texto vacío y escapa comillas y comas", async () => {
    const carpeta = carpetaNueva();
    await exportarEsquema(db, { esquema: "expo", destino: carpeta, filtros: soloConcesionaria });
    const lineas = (await readFile(path.join(carpeta, "sucesos.csv"), "utf8")).split("\n");
    expect(lineas[0]).toBe("id,empresa_id,linea,ramal,titulo,ocurrido_en,telefono");
    expect(lineas[1]).toBe('1,concesionaria,belgrano,C3,"Arrollamiento, ""km 12""",2026-01-02 03:04:05+00,111');
    expect(lineas[3]).toBe("4,concesionaria,,,Sin ubicación,,");
    expect(lineas[4]).toBe('5,concesionaria,belgrano,C3,"",,');
  });

  it("REQ-PLA-011: la verificación detecta un archivo alterado y uno faltante", async () => {
    const carpeta = carpetaNueva();
    await exportarEsquema(db, { esquema: "expo", destino: carpeta, filtros: soloConcesionaria });
    const archivo = path.join(carpeta, "notas.csv");
    await writeFile(archivo, (await readFile(archivo, "utf8")).replace("concesionaria", "concesionarix"));
    await rm(path.join(carpeta, "adjuntos.csv"));

    expect(await verificarExportacion(carpeta)).toEqual({
      valida: false,
      alterados: ["notas.csv"],
      faltantes: ["adjuntos.csv"],
    });
  });
});

describe("exportarEsquema: datos personales reservados", () => {
  it("REQ-PLA-011: sin la opción, las tablas y columnas marcadas `reservado` no salen y el manifiesto las lista", async () => {
    const carpeta = carpetaNueva();
    const manifiesto = await exportarEsquema(db, {
      esquema: "expo",
      destino: carpeta,
      formato: "json",
      filtros: soloConcesionaria,
      reservados: { columnas: ["sucesos.telefono"] },
    });

    const sucesos = await leerJson(carpeta, "sucesos.json");
    expect(Object.keys(sucesos[0] ?? {})).toEqual(["id", "empresa_id", "linea", "ramal", "titulo", "ocurrido_en"]);
    expect(JSON.stringify(sucesos)).not.toContain("Juan Pérez");
    expect(tablaDe(manifiesto, "testigos")).toBeUndefined();
    await expect(readFile(path.join(carpeta, "testigos.json"))).rejects.toThrow();
    expect(manifiesto.incluyeReservados).toBe(false);
    expect(manifiesto.excluidos).toEqual({
      tablas: ["testigos"],
      columnas: ["sucesos.denunciante", "sucesos.telefono"],
    });
  });

  it("REQ-PLA-011: una tabla reservada no necesita filtro si queda fuera", async () => {
    const { testigos: _reservada, ...filtros } = soloConcesionaria;
    const manifiesto = await exportarEsquema(db, { esquema: "expo", destino: carpetaNueva(), filtros });
    expect(manifiesto.excluidos.tablas).toEqual(["testigos"]);
  });

  it("REQ-PLA-011: con incluirReservados salen, y el manifiesto lo dice", async () => {
    const carpeta = carpetaNueva();
    const manifiesto = await exportarEsquema(db, {
      esquema: "expo",
      destino: carpeta,
      formato: "json",
      filtros: soloConcesionaria,
      incluirReservados: true,
    });
    expect((await leerJson(carpeta, "sucesos.json"))[0]?.denunciante).toBe("Juan Pérez");
    expect((await leerJson(carpeta, "testigos.json")).map((t) => t.dni)).toEqual(["20111222"]);
    expect(manifiesto.incluyeReservados).toBe(true);
    expect(manifiesto.excluidos).toEqual({ tablas: [], columnas: [] });
  });

  it("REQ-PLA-011: una columna reservada que pasa el llamador tiene que existir", async () => {
    const intento = exportarEsquema(db, {
      esquema: "expo",
      destino: carpetaNueva(),
      filtros: soloConcesionaria,
      reservados: { columnas: ["sucesos.no_existe"] },
    });
    await expect(intento).rejects.toThrow(/sucesos\.no_existe/);
  });
});

describe("exportarEsquema: determinismo y lotes", () => {
  it("REQ-PLA-011: dos exportaciones de los mismos datos dan las mismas huellas aunque cambie el orden físico", async () => {
    const primera = await exportarEsquema(db, { esquema: "expo", destino: carpetaNueva(), filtros: soloConcesionaria });
    // Un UPDATE de ida y vuelta deja la fila al final del heap: sin ORDER BY cambiaría el orden del archivo.
    await sql`update expo.sucesos set titulo = 'x' where id = 1`.execute(db);
    await sql`update expo.sucesos set titulo = 'Arrollamiento, "km 12"' where id = 1`.execute(db);
    const segunda = await exportarEsquema(db, { esquema: "expo", destino: carpetaNueva(), filtros: soloConcesionaria });
    expect(segunda.tablas).toEqual(primera.tablas);
  });

  it("REQ-PLA-011: lee por lotes del tamaño pedido, sin traer la tabla entera de una vez", async () => {
    const lotes: [string, number][] = [];
    const manifiesto = await exportarEsquemaCompleto(db, {
      esquema: "expo",
      destino: carpetaNueva(),
      tamanoDeLote: 2,
      alLeerLote: (tabla, filas) => lotes.push([tabla, filas]),
    });
    expect(lotes.filter(([t]) => t === "sucesos").map(([, n]) => n)).toEqual([2, 2, 1]);
    expect(lotes.every(([, n]) => n <= 2)).toBe(true);
    expect(tablaDe(manifiesto, "sucesos")?.filas).toBe(5);
  });
});

describe("exportación: el paquete no se pisa ni sigue enlaces (T1-220)", () => {
  beforeAll(async () => {
    await sql`
      create schema paquete;
      create table paquete.manifiesto (id int primary key, texto text);
      insert into paquete.manifiesto values (1, 'no soy el manifiesto');
      create schema enlaces;
      create table enlaces.a_primera (id int primary key);
      create table enlaces.b_segunda (id int primary key);
      insert into enlaces.a_primera values (1), (2);
      insert into enlaces.b_segunda values (1);
    `.execute(db);
  });

  const carpetaVacia = () => mkdtemp(path.join(temporal, "vacia-"));

  it("REQ-PLA-011: una tabla «manifiesto» en JSON choca con manifiesto.json y no se escribe nada", async () => {
    const carpeta = await carpetaVacia();
    const intento = exportarEsquemaCompleto(db, { esquema: "paquete", destino: carpeta, formato: "json" });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/paquete\.manifiesto/);
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("REQ-PLA-011: una tabla «manifiesto» en JSON también choca en la exportación filtrada", async () => {
    const carpeta = await carpetaVacia();
    const intento = exportarEsquema(db, {
      esquema: "paquete",
      destino: carpeta,
      formato: "json",
      filtros: { manifiesto: { condicion: condicionDeAlcance(null, {}) } },
    });
    await expect(intento).rejects.toThrow(/paquete\.manifiesto/);
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("REQ-PLA-011: la misma tabla en CSV se exporta: manifiesto.csv no choca con manifiesto.json", async () => {
    const carpeta = await carpetaVacia();
    const manifiesto = await exportarEsquemaCompleto(db, { esquema: "paquete", destino: carpeta, formato: "csv" });
    expect(tablaDe(manifiesto, "manifiesto")).toMatchObject({ archivo: "manifiesto.csv", filas: 1 });
    expect((await readdir(carpeta)).sort()).toEqual(["manifiesto.csv", "manifiesto.json"]);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: un destino con un archivo da error y el archivo queda con su contenido", async () => {
    const carpeta = await carpetaVacia();
    await writeFile(path.join(carpeta, "a_primera.csv"), "lo que ya estaba");
    const intento = exportarEsquemaCompleto(db, { esquema: "enlaces", destino: carpeta });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    expect(await readdir(carpeta)).toEqual(["a_primera.csv"]);
    expect(await readFile(path.join(carpeta, "a_primera.csv"), "utf8")).toBe("lo que ya estaba");
  });

  it("REQ-PLA-011: un destino que es un enlace simbólico a otra carpeta da error y esa carpeta queda igual", async () => {
    const afuera = await carpetaVacia();
    const enlace = path.join(temporal, `enlace-${++carpetas}`);
    await symlink(afuera, enlace, "dir");
    const intento = exportarEsquemaCompleto(db, { esquema: "enlaces", destino: enlace });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    // Con barra final, `lstat` seguiría el enlace si la ruta no se normaliza.
    const conBarra = exportarEsquemaCompleto(db, { esquema: "enlaces", destino: `${enlace}${path.sep}` });
    await expect(conBarra).rejects.toThrow(/enlace simbólico/);
    expect(await readdir(afuera)).toEqual([]);
    expect((await lstat(enlace)).isSymbolicLink()).toBe(true);
  });

  it("REQ-PLA-011: un destino que es un archivo da error y el archivo queda igual", async () => {
    const archivo = path.join(temporal, `archivo-${++carpetas}`);
    await writeFile(archivo, "no soy una carpeta");
    await expect(exportarEsquemaCompleto(db, { esquema: "enlaces", destino: archivo })).rejects.toBeInstanceOf(
      ErrorDeExportacion,
    );
    expect(await readFile(archivo, "utf8")).toBe("no soy una carpeta");
  });

  it("REQ-PLA-011: un destino nuevo se crea, también con carpetas intermedias", async () => {
    const carpeta = path.join(carpetaNueva(), "datos", "enlaces");
    const manifiesto = await exportarEsquemaCompleto(db, { esquema: "enlaces", destino: carpeta });
    expect(manifiesto.tablas.map((t) => t.filas)).toEqual([2, 1]);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: un enlace con el nombre de una tabla que aparece durante la exportación no se sigue y el archivo de afuera queda intacto", async () => {
    const carpeta = await carpetaVacia();
    const afuera = await carpetaVacia();
    const victima = path.join(afuera, "victima.txt");
    await writeFile(victima, "dato de afuera");
    const intento = exportarEsquemaCompleto(db, {
      esquema: "enlaces",
      destino: carpeta,
      // Entre el control del destino y la apertura de la segunda tabla, alguien deja un enlace con su nombre.
      alLeerLote: (tabla) => {
        if (tabla === "a_primera") symlinkSync(victima, path.join(carpeta, "b_segunda.csv"));
      },
    });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    await expect(intento).rejects.toThrow(/b_segunda\.csv/);
    expect(await readFile(victima, "utf8")).toBe("dato de afuera");
    expect((await lstat(path.join(carpeta, "b_segunda.csv"))).isSymbolicLink()).toBe(true);
    // Lo que no creó, no lo borra: el enlace sigue y el manifiesto no se escribió.
    expect((await readdir(carpeta)).sort()).toEqual(["a_primera.csv", "b_segunda.csv"]);
  });

  it("REQ-PLA-011: un manifiesto.json que aparece durante la exportación no se pisa", async () => {
    const carpeta = await carpetaVacia();
    const intento = exportarEsquemaCompleto(db, {
      esquema: "enlaces",
      destino: carpeta,
      alLeerLote: (tabla) => {
        if (tabla === "b_segunda") writeFileSync(path.join(carpeta, "manifiesto.json"), "ajeno");
      },
    });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
    expect(await readFile(path.join(carpeta, "manifiesto.json"), "utf8")).toBe("ajeno");
  });
});

describe("exportación: el destino se crea sin carrera y con la ruta ya resuelta (T1-246)", () => {
  beforeAll(async () => {
    await sql`
      create schema carrera;
      create table carrera.a_primera (id int primary key);
      create table carrera.b_segunda (id int primary key);
      insert into carrera.a_primera values (1), (2);
      insert into carrera.b_segunda values (1);
    `.execute(db);
  });

  const carpetaVacia = () => mkdtemp(path.join(temporal, "carrera-"));
  /** Exporta registrando las llamadas a `node:fs/promises` que hace la exportación, y solo esas. */
  const exportarRegistrando = async (destino: string, alLeerLote?: (tabla: string) => void) => {
    espiaFs.llamadas = [];
    try {
      return { manifiesto: await exportarEsquemaCompleto(db, { esquema: "carrera", destino, alLeerLote }) };
    } catch (error) {
      return { error };
    } finally {
      espiaFs.trasLstatAusente = null;
    }
  };
  const llamadas = () => espiaFs.llamadas.map((l) => ({ ...l }));

  it("REQ-PLA-011: un enlace a una carpeta que aparece en el destino después del lstat da error, no escribe afuera ni borra el enlace", async () => {
    const afuera = await carpetaVacia();
    const destino = carpetaNueva();
    espiaFs.trasLstatAusente = { ruta: destino, crear: () => symlinkSync(afuera, destino, "dir") };
    const { error } = await exportarRegistrando(destino);
    expect(error).toBeInstanceOf(ErrorDeExportacion);
    expect(String(error)).toMatch(/apareció/);
    expect(await readdir(afuera)).toEqual([]);
    expect((await lstat(destino)).isSymbolicLink()).toBe(true);
  });

  it("REQ-PLA-011: una carpeta con un archivo que aparece en el destino después del lstat da error y queda igual", async () => {
    const destino = carpetaNueva();
    espiaFs.trasLstatAusente = {
      ruta: destino,
      crear: () => {
        mkdirSync(destino);
        writeFileSync(path.join(destino, "ajeno.txt"), "dato ajeno");
      },
    };
    const { error } = await exportarRegistrando(destino);
    expect(error).toBeInstanceOf(ErrorDeExportacion);
    expect(await readdir(destino)).toEqual(["ajeno.txt"]);
    expect(await readFile(path.join(destino, "ajeno.txt"), "utf8")).toBe("dato ajeno");
  });

  it("REQ-PLA-011: un destino nuevo con carpetas intermedias se crea (las intermedias aparte, el destino sin recursive) y verifica", async () => {
    const destino = path.join(carpetaNueva(), "datos", "carrera");
    const { manifiesto, error } = await exportarRegistrando(destino);
    expect(error).toBeUndefined();
    expect(manifiesto?.tablas.map((t) => t.filas)).toEqual([2, 1]);
    expect(llamadas().filter((l) => l.operacion === "mkdir")).toEqual([
      { operacion: "mkdir", ruta: path.dirname(destino) },
      { operacion: "mkdir", ruta: destino },
    ]);
    expect(await verificarExportacion(destino)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: con un destino relativo, lstat, readdir y cada open reciben la ruta absoluta ya resuelta", async () => {
    const carpeta = await carpetaVacia();
    const relativo = `${path.relative(process.cwd(), carpeta)}${path.sep}`;
    expect(path.isAbsolute(relativo)).toBe(false);
    const { manifiesto, error } = await exportarRegistrando(relativo);
    expect(error).toBeUndefined();
    expect(manifiesto?.tablas).toHaveLength(2);
    expect(llamadas()).toEqual([
      { operacion: "lstat", ruta: carpeta },
      { operacion: "readdir", ruta: carpeta },
      { operacion: "open", ruta: path.join(carpeta, "a_primera.csv") },
      { operacion: "open", ruta: path.join(carpeta, "b_segunda.csv") },
      { operacion: "open", ruta: path.join(carpeta, "manifiesto.json") },
    ]);
  });

  it("REQ-PLA-011: con un destino relativo nuevo, mkdir y el rm del camino de error reciben la ruta absoluta ya resuelta", async () => {
    const carpeta = carpetaNueva();
    const relativo = path.relative(process.cwd(), carpeta);
    expect(path.isAbsolute(relativo)).toBe(false);
    const { error } = await exportarRegistrando(relativo, (tabla) => {
      if (tabla === "b_segunda") throw new Error("falla a mitad de la tabla");
    });
    expect(error).toEqual(new Error("falla a mitad de la tabla"));
    expect(llamadas()).toEqual([
      { operacion: "lstat", ruta: carpeta },
      { operacion: "mkdir", ruta: path.dirname(carpeta) },
      { operacion: "mkdir", ruta: carpeta },
      { operacion: "open", ruta: path.join(carpeta, "a_primera.csv") },
      { operacion: "open", ruta: path.join(carpeta, "b_segunda.csv") },
      { operacion: "rm", ruta: path.join(carpeta, "b_segunda.csv") },
    ]);
    expect(await readdir(carpeta)).toEqual(["a_primera.csv"]);
  });
});
