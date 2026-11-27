import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
