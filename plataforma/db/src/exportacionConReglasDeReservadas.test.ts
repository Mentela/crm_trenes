// T1-563: una columna que la migración marca `reservado` puede salir en parte, con una regla declarada aparte de las de
// las columnas comunes (Ley 25.326, art. 4; técnico 9.2.6; REQ-PLA-011). El esquema lo crea el migrador y lo exporta
// crm_exportacion, como en la entrega final (ADR 0015).
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  condicionDeAlcance,
  ErrorDeExportacion,
  exportarEsquema,
  exportarEsquemaCompleto,
  type FilaDeTexto,
  type ReglaDeColumna,
  verificarExportacion,
} from "./exportacion.ts";
import { crearDb, type Kysely } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

type Reglas = Record<string, ReglaDeColumna>;
type Opciones = Partial<Parameters<typeof exportarEsquemaCompleto>[1]>;

let base: BaseDePrueba;
let lectura: pg.Pool;
let db: Kysely<unknown>;
let temporal: string;

const NOMBRE = "Ana Quiroga";
const MOTIVO = "denuncia de Ruiz";
const SECRETO = "s3creto";

const MIGRACION = `
create table actas (
  id int primary key,
  titulo text not null,
  contenido jsonb,
  km numeric(9, 3),
  motivo text,
  clave text,
  relevador text generated always as (contenido ->> 'relevador') stored
);
comment on column actas.contenido is 'reservado: nombra a quien relevó (Ley 25.326)';
comment on column actas.motivo is 'reservado';
comment on column actas.clave is 'credencial';
comment on column actas.relevador is 'reservado';
insert into actas (id, titulo, contenido, km, motivo, clave) values
  (2, 'segunda', '{"relevador": "Ana Quiroga", "largo": 12.50}', 3.5, 'denuncia de Ruiz', 's3creto'),
  (1, 'primera, "vieja"', '{"relevador": "Ana Quiroga"}', 12.125, null, 's3creto'),
  (3, '', null, null, 'denuncia de Ruiz', null);
create table notas (id int primary key, texto text);
insert into notas values (1, 'común');
create table testigos (id int primary key, dni text, nombre text);
comment on table testigos is 'reservado';
comment on column testigos.nombre is 'reservado';
insert into testigos values (1, '20111222', 'Ana Quiroga');
create table turnos (dia date, dni text, nota text, primary key (dia, dni));
comment on column turnos.dia is 'reservado';
comment on column turnos.dni is 'reservado';
insert into turnos values ('2026-12-25', '20111222', 'b');
create table raras (id int primary key, constructor text, "toString" text);
comment on column raras.constructor is 'reservado';
comment on column raras."toString" is 'reservado';
insert into raras values (1, 'Ana Quiroga', 'denuncia de Ruiz');
create table cerradas (id int primary key, texto text);
comment on column cerradas.texto is 'reservado';
insert into cerradas values (1, 'Ana Quiroga');
create view vista as select id, contenido from actas;
comment on column vista.contenido is 'reservado';
`;

beforeAll(async () => {
  temporal = await mkdtemp(path.join(tmpdir(), "crm-exportacion-reservadas-"));
  const carpeta = path.join(temporal, "migraciones");
  await mkdir(carpeta);
  await writeFile(path.join(carpeta, "0001-tapados.sql"), MIGRACION);
  base = await crearBaseDePrueba();
  await base.migrar([{ esquema: "tapados", carpeta }]);
  // Como una tabla de un dueño ajeno (T1-152): la exportación la saltea y la lista.
  await base.pool.query("revoke select on tapados.cerradas from crm_exportacion");
  lectura = new pg.Pool({ connectionString: base.urlExportacion, max: 2 });
  db = crearDb(lectura);
});

afterAll(async () => {
  await lectura?.end();
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
const carpetaNueva = () => path.join(temporal, `exportacion-${++carpetas}`);
const leerTodo = async (carpeta: string) => {
  const archivos = (await readdir(carpeta)).sort();
  return Object.fromEntries(
    await Promise.all(archivos.map(async (a) => [a, await readFile(path.join(carpeta, a), "utf8")] as const)),
  );
};

const exportarCon = async (reglasDeReservadas: Reglas, opciones: Opciones = {}) => {
  const carpeta = carpetaNueva();
  const manifiesto = await exportarEsquemaCompleto(db, {
    esquema: "tapados",
    destino: carpeta,
    reglasDeReservadas,
    ...opciones,
  });
  return { carpeta, manifiesto, paquete: await leerTodo(carpeta) };
};

/** Tapa el nombre y deja el resto, como la regla que va a usar T1-509. */
const taparRelevador: ReglaDeColumna = ({ contenido }) =>
  contenido?.replace(/("relevador": )"[^"]*"/, '$1"[reservado]"') ?? null;

/** Lo que salía con el código anterior a T1-563, pegado acá: no se regenera desde el código. */
const ACTAS_SIN_RESERVADOS = `id,titulo,km
1,"primera, ""vieja""",12.125
2,segunda,3.500
3,"",
`;
const ACTAS_CON_RESERVADOS = `id,titulo,contenido,km,motivo,relevador
1,"primera, ""vieja""","{""relevador"": ""Ana Quiroga""}",12.125,,Ana Quiroga
2,segunda,"{""largo"": 12.50, ""relevador"": ""Ana Quiroga""}",3.500,denuncia de Ruiz,Ana Quiroga
3,"",,,denuncia de Ruiz,
`;
const EXCLUIDAS = [
  "actas.contenido",
  "actas.motivo",
  "actas.relevador",
  "cerradas.texto",
  "raras.constructor",
  "raras.toString",
  "turnos.dia",
  "turnos.dni",
];

describe("exportación con una regla para una columna reservada", () => {
  it("REQ-PLA-011: sin la opción, o vacía, las columnas marcadas siguen afuera enteras", async () => {
    const { manifiesto, paquete } = await exportarCon({});
    const sinOpcion = carpetaNueva();
    await exportarEsquemaCompleto(db, { esquema: "tapados", destino: sinOpcion });
    expect(paquete).toEqual(await leerTodo(sinOpcion));
    expect(paquete["actas.csv"]).toBe(ACTAS_SIN_RESERVADOS);
    expect(manifiesto.excluidos.columnas).toEqual(EXCLUIDAS);
    expect(manifiesto).not.toHaveProperty("columnasTratadas");
  });

  it("REQ-PLA-011: sale lo que devuelve la regla, en el lugar de la columna, y las otras reservadas de la tabla siguen afuera", async () => {
    const { paquete } = await exportarCon({ "actas.contenido": taparRelevador });
    expect(paquete["actas.csv"]).toBe(`id,titulo,contenido,km
1,"primera, ""vieja""","{""relevador"": ""[reservado]""}",12.125
2,segunda,"{""largo"": 12.50, ""relevador"": ""[reservado]""}",3.500
3,"",,
`);
    for (const valor of [NOMBRE, MOTIVO, SECRETO, "20111222"]) expect(JSON.stringify(paquete)).not.toContain(valor);
  });

  it("REQ-PLA-011: en JSON también, con el texto vacío y el nulo distintos", async () => {
    const { paquete } = await exportarCon(
      { "actas.motivo": ({ motivo }) => (motivo === null ? null : "") },
      { formato: "json" },
    );
    expect(paquete["actas.json"]).toBe(`[
{"id":"1","titulo":"primera, \\"vieja\\"","km":"12.125","motivo":null},
{"id":"2","titulo":"segunda","km":"3.500","motivo":""},
{"id":"3","titulo":"","km":null,"motivo":""}
]
`);
  });

  it("REQ-PLA-011: el manifiesto la lista en columnasTratadas y entre las de su tabla, no en excluidos.columnas, y las huellas verifican", async () => {
    const { carpeta, manifiesto, paquete } = await exportarCon(
      { "actas.contenido": taparRelevador },
      { reglas: { "notas.texto": () => "tratada" } },
    );
    expect(manifiesto.columnasTratadas).toEqual(["actas.contenido", "notas.texto"]);
    expect(manifiesto.excluidos.columnas).toEqual(EXCLUIDAS.filter((c) => c !== "actas.contenido"));
    expect(manifiesto.excluidos.credenciales).toEqual(["actas.clave"]);
    expect(manifiesto.excluidos.tablas).toEqual(["testigos"]);
    expect(manifiesto.incluyeReservados).toBe(false);
    expect(manifiesto.tablas.find((t) => t.tabla === "actas")).toMatchObject({
      filas: 3,
      columnas: ["id", "titulo", "contenido", "km"],
    });
    expect(JSON.parse(paquete["manifiesto.json"] ?? "")).toEqual(manifiesto);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: cada regla recibe su columna y las comunes, y ninguna otra reservada, tampoco la que tiene su regla", async () => {
    const vistas: Record<string, FilaDeTexto> = {};
    const mirar =
      (nombre: string): ReglaDeColumna =>
      (fila) => {
        if (fila.id === "2") vistas[nombre] = { ...fila };
        for (const columna of Object.keys(fila)) fila[columna] = "pisado";
        return nombre;
      };
    const { paquete } = await exportarCon(
      { "actas.contenido": mirar("contenido"), "actas.motivo": mirar("motivo") },
      { reglas: { "actas.titulo": mirar("titulo") } },
    );
    const comunes = { id: "2", titulo: "segunda", km: "3.500" };
    expect(vistas).toEqual({
      contenido: { ...comunes, contenido: '{"largo": 12.50, "relevador": "Ana Quiroga"}' },
      motivo: { ...comunes, motivo: MOTIVO },
      titulo: comunes,
    });
    expect(paquete["actas.csv"]?.split("\n")[2]).toBe("2,titulo,contenido,3.500,motivo");
  });

  it("REQ-PLA-011: una columna generada, o con el nombre de algo que todo objeto hereda, se trata como las demás", async () => {
    const { manifiesto, paquete } = await exportarCon({
      "actas.relevador": ({ relevador }) => relevador && "tapado",
      "raras.constructor": (fila) => (Object.hasOwn(fila, "toString") ? "ve otra reservada" : "tapado"),
    } as Reglas);
    expect(paquete["actas.csv"]?.split("\n").slice(0, 3)).toEqual([
      "id,titulo,km,relevador",
      '1,"primera, ""vieja""",12.125,tapado',
      "2,segunda,3.500,tapado",
    ]);
    expect(paquete["raras.csv"]).toBe("id,constructor\n1,tapado\n");
    expect(JSON.stringify(paquete)).not.toContain(NOMBRE);
    expect(manifiesto.columnasTratadas).toEqual(["actas.relevador", "raras.constructor"]);
  });

  it("REQ-PLA-011: los mismos datos dan el mismo paquete, con cualquier tamaño de lote", async () => {
    const reglas = { "actas.contenido": taparRelevador };
    const { paquete } = await exportarCon(reglas);
    for (const tamanoDeLote of [1, 2]) {
      expect((await exportarCon(reglas, { tamanoDeLote })).paquete).toEqual(paquete);
    }
  });

  it("REQ-PLA-011: si el rol no puede leer la tabla, la columna sigue en excluidos.columnas y no se lista como tratada", async () => {
    let llamadas = 0;
    const { manifiesto, paquete } = await exportarCon({
      "cerradas.texto": () => {
        llamadas++;
        return "";
      },
    });
    expect(llamadas).toBe(0);
    expect(paquete).not.toHaveProperty(["cerradas.csv"]);
    expect(manifiesto.excluidos.tablasSinPermiso?.map((t) => t.tabla)).toEqual(["cerradas"]);
    expect(manifiesto.excluidos.columnas).toEqual(EXCLUIDAS);
    expect(manifiesto).not.toHaveProperty("columnasTratadas");
  });
});

describe("exportación con los datos reservados y una regla para una columna reservada", () => {
  it("REQ-PLA-011: el paquete es byte por byte el de siempre, la regla no se llama y el manifiesto no la nombra", async () => {
    for (const formato of ["csv", "json"] as const) {
      const sinRegla = carpetaNueva();
      await exportarEsquemaCompleto(db, {
        esquema: "tapados",
        destino: sinRegla,
        incluirReservados: true,
        formato,
      });
      let llamadas = 0;
      const { manifiesto, paquete } = await exportarCon(
        {
          "actas.contenido": () => {
            llamadas++;
            throw new Error("no se tenía que llamar");
          },
        },
        { incluirReservados: true, formato },
      );
      expect(llamadas).toBe(0);
      expect(paquete).toEqual(await leerTodo(sinRegla));
      if (formato === "csv") expect(paquete["actas.csv"]).toBe(ACTAS_CON_RESERVADOS);
      expect(manifiesto).not.toHaveProperty("columnasTratadas");
      expect(manifiesto.excluidos).toMatchObject({ tablas: [], columnas: [] });
    }
  });
});

describe("exportación con una regla que falla sobre una columna reservada", () => {
  const fallarCon = async (regla: unknown) => {
    const carpeta = carpetaNueva();
    const escrito: unknown[][] = [];
    const espias = (["log", "info", "warn", "error", "debug"] as const).map((metodo) =>
      vi.spyOn(console, metodo).mockImplementation((...args) => {
        escrito.push(args);
      }),
    );
    try {
      const error = await exportarEsquemaCompleto(db, {
        esquema: "tapados",
        destino: carpeta,
        tamanoDeLote: 1,
        reglasDeReservadas: { "actas.contenido": regla as ReglaDeColumna },
      }).then(
        () => undefined,
        (e: unknown) => e,
      );
      return { error, carpeta, escrito };
    } finally {
      for (const espia of espias) espia.mockRestore();
    }
  };

  for (const [caso, regla, mensaje] of [
    [
      "lanza",
      ({ id, contenido }: FilaDeTexto) => {
        if (id === "2") throw new Error(`no entiendo ${contenido}`, { cause: contenido });
        return null;
      },
      'La regla de la columna "actas.contenido" falló en la fila 2 de la exportación',
    ],
    ...(
      [
        ["devuelve undefined", () => undefined],
        ["devuelve un objeto", ({ contenido }: FilaDeTexto) => ({ contenido })],
        ["devuelve un número", () => 7],
        ["devuelve un String que no es un texto primitivo", ({ contenido }: FilaDeTexto) => Object(contenido)],
        [
          "es asincrónica y falla",
          async ({ contenido }: FilaDeTexto) => {
            throw new Error(`no entiendo ${contenido}`);
          },
        ],
        ["devuelve un texto que no se puede escribir en UTF-8", ({ contenido }: FilaDeTexto) => `${contenido}\ud800`],
      ] as const
    ).map(
      ([caso, regla]) =>
        [
          caso,
          regla,
          'La regla de la columna "actas.contenido" no devolvió un texto ni null en la fila 1 de la exportación',
        ] as const,
    ),
  ] as const) {
    it(`REQ-PLA-011: si la regla ${caso}, la exportación falla sin citar el valor, sin causa y sin archivos a medias`, async () => {
      const { error, carpeta, escrito } = await fallarCon(regla);
      expect(error).toBeInstanceOf(ErrorDeExportacion);
      expect((error as Error).message).toBe(mensaje);
      expect((error as Error).cause).toBeUndefined();
      expect(inspect(error, { depth: null, showHidden: true })).not.toContain(NOMBRE);
      expect(escrito).toEqual([]);
      // `actas` es la primera tabla: no queda ni su archivo ni el manifiesto.
      expect(await readdir(carpeta)).toEqual([]);
    });
  }
});

describe("reglas de reservadas que no se pueden aplicar", () => {
  const tapar = () => "[reservado]";
  for (const [caso, columna, mensaje, opciones] of [
    ["una tabla que no existe", "acta.contenido", /"acta\.contenido" no existe/],
    ["una columna que no existe", "actas.contenidos", /"actas\.contenidos" no existe/],
    ["un nombre con algo de más", "actas.contenido.relevador", /"actas\.contenido\.relevador" no existe/],
    ["un nombre sin columna", "actas", /"actas" no existe/],
    ["un nombre que todo objeto hereda", "constructor", /"constructor" no existe/],
    ["__proto__", "__proto__", /"__proto__" no existe/],
    ["la columna de una vista", "vista.contenido", /"vista\.contenido" no existe/],
    ["una columna que la migración no marca", "notas.texto", /"notas\.texto" no está marcada/],
    [
      "una columna que solo reservó el llamador",
      "notas.texto",
      /"notas\.texto" no está marcada/,
      { reservados: { columnas: ["notas.texto"] } },
    ],
    [
      "una columna marcada que el llamador también reservó entera",
      "actas.contenido",
      /"actas\.contenido" .*reservados\.columnas/,
      { reservados: { columnas: ["actas.contenido"] } },
    ],
    ["una credencial", "actas.clave", /"actas\.clave" es una credencial/],
    [
      "una columna marcada que el llamador declaró credencial",
      "actas.motivo",
      /"actas\.motivo" es una credencial/,
      { credenciales: ["actas.motivo"] },
    ],
    ["la primera columna de la clave primaria", "turnos.dia", /"turnos\.dia" es parte de la clave primaria/],
    ["la segunda columna de la clave primaria", "turnos.dni", /"turnos\.dni" es parte de la clave primaria/],
    ["una columna de una tabla reservada", "testigos.dni", /"testigos\.dni" .*tabla reservada/],
    ["una columna marcada de una tabla reservada", "testigos.nombre", /"testigos\.nombre" .*tabla reservada/],
    [
      "una columna de una tabla que reservó el llamador",
      "actas.contenido",
      /"actas\.contenido" .*tabla reservada/,
      { reservados: { tablas: ["actas"] } },
    ],
    [
      "una columna que está también en reglas",
      "actas.contenido",
      /"actas\.contenido" está también en `reglas`/,
      { reglas: { "actas.contenido": tapar } },
    ],
  ] as readonly (readonly [string, string, RegExp, Opciones?])[]) {
    it(`REQ-PLA-011: una regla de reservadas para ${caso} falla antes de escribir nada, con o sin los datos reservados`, async () => {
      for (const incluirReservados of [false, true]) {
        const carpeta = carpetaNueva();
        const intento = exportarEsquemaCompleto(db, {
          esquema: "tapados",
          destino: carpeta,
          incluirReservados,
          // Una regla que sí vale no alcanza para que pase la otra.
          reglasDeReservadas: { "raras.constructor": tapar, [columna]: tapar },
          ...opciones,
        });
        await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
        await expect(intento).rejects.toThrow(mensaje);
        await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
      }
    });
  }

  it("REQ-PLA-011: una regla de reservadas que no es una función falla antes de escribir nada", async () => {
    const carpeta = carpetaNueva();
    const intento = exportarEsquemaCompleto(db, {
      esquema: "tapados",
      destino: carpeta,
      reglasDeReservadas: { "actas.contenido": "[reservado]" as unknown as ReglaDeColumna },
    });
    await expect(intento).rejects.toThrow(/"actas\.contenido" no es una función/);
    await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
  });

  it("REQ-PLA-011: `reglas` sigue fallando sobre una columna reservada, aunque otra de la tabla tenga su regla de reservadas", async () => {
    const carpeta = carpetaNueva();
    const intento = exportarEsquemaCompleto(db, {
      esquema: "tapados",
      destino: carpeta,
      reglasDeReservadas: { "actas.contenido": tapar },
      reglas: { "actas.motivo": tapar },
    });
    await expect(intento).rejects.toThrow('"actas.motivo" ya está reservada');
    await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
  });

  it("REQ-PLA-011: la exportación con filtros no admite reglas de reservadas y falla antes de escribir nada", async () => {
    const carpeta = carpetaNueva();
    const condicion = condicionDeAlcance(null, {});
    const opciones = {
      esquema: "tapados",
      destino: carpeta,
      filtros: Object.fromEntries(["actas", "cerradas", "notas", "raras", "turnos"].map((t) => [t, { condicion }])),
      reglasDeReservadas: { "actas.contenido": tapar },
    };
    await expect(exportarEsquema(db, opciones)).rejects.toThrow(/solo .*exportarEsquemaCompleto/);
    await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
  });
});
