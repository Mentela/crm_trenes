// T1-479: reservar una parte de una columna con una regla del llamador (Ley 25.326, arts. 4 y 10; técnico 9.2.6;
// REQ-PLA-011). La tabla `eventos` imita a `eventos.outbox`: datos comunes y reservados en el mismo objeto.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  condicionDeAlcance,
  ErrorDeExportacion,
  exportarEsquema,
  exportarEsquemaCompleto,
  type FilaDeTexto,
  type ReglaDeColumna,
  verificarExportacion,
} from "./exportacion.ts";
import { crearDb, type Kysely, sql } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let base: BaseDePrueba;
let db: Kysely<Record<string, never>>;
let temporal: string;

const LEGAJO = "LEG-77123";

beforeAll(async () => {
  base = await crearBaseDePrueba();
  db = crearDb(base.pool);
  temporal = await mkdtemp(path.join(tmpdir(), "crm-exportacion-reglas-"));
  await sql`
    create schema reglas;
    create table reglas.eventos (
      seq bigint primary key,
      tipo text not null,
      datos jsonb,
      reservados text[] not null default '{}',
      conductor text,
      secreto text
    );
    comment on column reglas.eventos.conductor is 'reservado';
    comment on column reglas.eventos.secreto is 'credencial';
    insert into reglas.eventos values
      (1, 'arrollamiento', '{"km": 12.50, "legajo": "LEG-77123", "n": 12345678901234567890}', '{legajo}', 'Ana', 's1'),
      (2, 'aviso, "leve"', '{"km": 3}', '{}', null, 's2'),
      (3, 'vacío', null, '{}', '', 's3'),
      (4, '', '{"legajo": "LEG-77123"}', '{legajo}', null, null),
      (5, 'cierre', '{}', '{}', null, null);
    create table reglas.notas (id int primary key, texto text);
    insert into reglas.notas values (2, 'segunda'), (1, null);
    create table reglas.testigos (id int primary key, dni text);
    comment on table reglas.testigos is 'reservado: Ley 25.326';
    insert into reglas.testigos values (1, '20111222');
    create schema claves;
    create table claves.personas (dni text primary key, legajo text not null unique, nota text);
    insert into claves.personas values ('20111222', 'LEG-77123', 'a');
    create table claves.turnos (dia date, dni text, nota text, primary key (dia, dni));
    insert into claves.turnos values ('2026-12-25', '20111222', 'b');
  `.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

let carpetas = 0;
const carpetaNueva = () => path.join(temporal, `exportacion-${++carpetas}`);
const leer = (carpeta: string, archivo: string) => readFile(path.join(carpeta, archivo), "utf8");
const leerTodo = async (carpeta: string) => {
  const archivos = (await readdir(carpeta)).sort();
  return Object.fromEntries(await Promise.all(archivos.map(async (a) => [a, await leer(carpeta, a)] as const)));
};

/** Como la de `eventos.outbox.datos`: si la fila declara reservados, el objeto entero sale reservado. */
const reservarDatos: ReglaDeColumna = (fila) => (fila.reservados === "{}" ? fila.datos : '"[reservado]"') ?? null;

const exportarCon = async (reglas: Record<string, ReglaDeColumna>, opciones: { formato?: "csv" | "json" } = {}) => {
  const carpeta = carpetaNueva();
  const manifiesto = await exportarEsquemaCompleto(db, { esquema: "reglas", destino: carpeta, reglas, ...opciones });
  return { carpeta, manifiesto };
};

/** El paquete que salía con el código anterior a T1-479, pegado acá: no se regenera desde el código. */
const PAQUETE_CSV = {
  "eventos.csv": `seq,tipo,datos,reservados
1,arrollamiento,"{""n"": 12345678901234567890, ""km"": 12.50, ""legajo"": ""LEG-77123""}",{legajo}
2,"aviso, ""leve""","{""km"": 3}",{}
3,vacío,,{}
4,"","{""legajo"": ""LEG-77123""}",{legajo}
5,cierre,{},{}
`,
  "manifiesto.json": `{
  "esquema": "reglas",
  "formato": "csv",
  "incluyeReservados": false,
  "tablas": [
    {
      "tabla": "eventos",
      "archivo": "eventos.csv",
      "filas": 5,
      "huella": "cf338881decff6f20c90c4f3609d510f08344e9bcd96d37934751efccd747bcf",
      "columnas": [
        "seq",
        "tipo",
        "datos",
        "reservados"
      ]
    },
    {
      "tabla": "notas",
      "archivo": "notas.csv",
      "filas": 2,
      "huella": "1328aa3ded9a29238ffab1f15658531e044408677976ab7293de4804558935b4",
      "columnas": [
        "id",
        "texto"
      ]
    }
  ],
  "excluidos": {
    "tablas": [
      "testigos"
    ],
    "columnas": [
      "eventos.conductor"
    ],
    "credenciales": [
      "eventos.secreto"
    ],
    "tablasSinPermiso": []
  }
}
`,
  "notas.csv": `id,texto
1,
2,segunda
`,
};

const PAQUETE_JSON = {
  "eventos.json": `[
{"seq":"1","tipo":"arrollamiento","datos":"{\\"n\\": 12345678901234567890, \\"km\\": 12.50, \\"legajo\\": \\"LEG-77123\\"}","reservados":"{legajo}"},
{"seq":"2","tipo":"aviso, \\"leve\\"","datos":"{\\"km\\": 3}","reservados":"{}"},
{"seq":"3","tipo":"vacío","datos":null,"reservados":"{}"},
{"seq":"4","tipo":"","datos":"{\\"legajo\\": \\"LEG-77123\\"}","reservados":"{legajo}"},
{"seq":"5","tipo":"cierre","datos":"{}","reservados":"{}"}
]
`,
  "manifiesto.json": `{
  "esquema": "reglas",
  "formato": "json",
  "incluyeReservados": false,
  "tablas": [
    {
      "tabla": "eventos",
      "archivo": "eventos.json",
      "filas": 5,
      "huella": "c778e9ff361b2e8515a90c5ff6d94ee33869ae434524ccd9904d97feee769bb0",
      "columnas": [
        "seq",
        "tipo",
        "datos",
        "reservados"
      ]
    },
    {
      "tabla": "notas",
      "archivo": "notas.json",
      "filas": 2,
      "huella": "0980abaf6d8cedd9ab2330cde90bcc4e851b6e0f76ddb92eda888a6bc2dc94d2",
      "columnas": [
        "id",
        "texto"
      ]
    }
  ],
  "excluidos": {
    "tablas": [
      "testigos"
    ],
    "columnas": [
      "eventos.conductor"
    ],
    "credenciales": [
      "eventos.secreto"
    ],
    "tablasSinPermiso": []
  }
}
`,
  "notas.json": `[
{"id":"1","texto":null},
{"id":"2","texto":"segunda"}
]
`,
};

describe("exportación sin reglas", () => {
  it("REQ-PLA-011: sin reglas, el paquete sale byte por byte como antes, en CSV y en JSON", async () => {
    for (const [formato, esperado] of [
      ["csv", PAQUETE_CSV],
      ["json", PAQUETE_JSON],
    ] as const) {
      const sinOpcion = carpetaNueva();
      await exportarEsquemaCompleto(db, { esquema: "reglas", destino: sinOpcion, formato });
      expect(await leerTodo(sinOpcion)).toEqual(esperado);
      const { carpeta } = await exportarCon({}, { formato });
      expect(await leerTodo(carpeta)).toEqual(esperado);
    }
  });
});

describe("exportación con una regla para una columna", () => {
  it("REQ-PLA-011: sale lo que devuelve la regla, el valor reservado no está en ningún archivo y el resto no cambia", async () => {
    const { carpeta } = await exportarCon({ "eventos.datos": reservarDatos });
    const paquete = await leerTodo(carpeta);
    expect(paquete["eventos.csv"]).toBe(`seq,tipo,datos,reservados
1,arrollamiento,"""[reservado]""",{legajo}
2,"aviso, ""leve""","{""km"": 3}",{}
3,vacío,,{}
4,"","""[reservado]""",{legajo}
5,cierre,{},{}
`);
    expect(paquete["notas.csv"]).toBe(PAQUETE_CSV["notas.csv"]);
    expect(JSON.stringify(paquete)).not.toContain(LEGAJO);
  });

  it("REQ-PLA-011: en JSON también sale lo que devuelve la regla, con NULL como null", async () => {
    const { carpeta } = await exportarCon({ "eventos.datos": reservarDatos }, { formato: "json" });
    const eventos = JSON.parse(await leer(carpeta, "eventos.json")) as FilaDeTexto[];
    expect(eventos.map((e) => e.datos)).toEqual(['"[reservado]"', '{"km": 3}', null, '"[reservado]"', "{}"]);
    expect(await leer(carpeta, "notas.json")).toBe(PAQUETE_JSON["notas.json"]);
  });

  it("REQ-PLA-011: la regla que devuelve el valor de la fila deja el archivo byte por byte igual, también los números largos", async () => {
    const { carpeta } = await exportarCon({ "eventos.datos": (fila) => fila.datos ?? null });
    expect(await leer(carpeta, "eventos.csv")).toBe(PAQUETE_CSV["eventos.csv"]);
  });

  it("REQ-PLA-011: el manifiesto lista las columnas tratadas y las huellas verifican sobre lo que sale", async () => {
    const { carpeta, manifiesto } = await exportarCon({
      "notas.texto": () => "",
      "eventos.datos": reservarDatos,
    });
    expect(manifiesto.columnasTratadas).toEqual(["eventos.datos", "notas.texto"]);
    // Se tratan, no se excluyen: siguen entre las columnas de su tabla.
    expect(manifiesto.tablas[0]?.columnas).toContain("datos");
    expect(manifiesto.tablas[0]?.huella).not.toBe(JSON.parse(PAQUETE_CSV["manifiesto.json"]).tablas[0].huella);
    expect(JSON.parse(await leer(carpeta, "manifiesto.json"))).toEqual(manifiesto);
    expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
  });

  it("REQ-PLA-011: con incluirReservados la columna sale completa, la regla no se llama y el manifiesto no la nombra", async () => {
    const completa = carpetaNueva();
    await exportarEsquemaCompleto(db, { esquema: "reglas", destino: completa, incluirReservados: true });
    const conRegla = carpetaNueva();
    let llamadas = 0;
    const manifiesto = await exportarEsquemaCompleto(db, {
      esquema: "reglas",
      destino: conRegla,
      incluirReservados: true,
      reglas: {
        "eventos.datos": () => {
          llamadas++;
          return null;
        },
      },
    });
    expect(llamadas).toBe(0);
    expect(await leerTodo(conRegla)).toEqual(await leerTodo(completa));
    expect(await leer(conRegla, "eventos.csv")).toContain(LEGAJO);
    expect(manifiesto).not.toHaveProperty("columnasTratadas");
  });

  it("REQ-PLA-011: la regla recibe los textos de la fila, sin las columnas reservadas ni las credenciales", async () => {
    const vistas: FilaDeTexto[] = [];
    await exportarCon({
      "eventos.datos": (fila) => {
        vistas.push(fila);
        return null;
      },
    });
    expect(vistas).toHaveLength(5);
    expect(vistas[1]).toEqual({ seq: "2", tipo: 'aviso, "leve"', datos: '{"km": 3}', reservados: "{}" });
  });

  it("REQ-PLA-011: la regla recibe una copia: no cambia otras columnas ni lo que ve otra regla de la misma fila", async () => {
    const vistas: (string | null | undefined)[] = [];
    const { carpeta } = await exportarCon({
      "eventos.datos": (fila) => {
        fila.tipo = "pisado";
        fila.datos = "pisado";
        fila.reservados = "pisado";
        return "D";
      },
      "eventos.reservados": (fila) => {
        vistas.push(fila.datos);
        fila.tipo = "pisado";
        return "R";
      },
    });
    const paquete = await leer(carpeta, "eventos.csv");
    expect(paquete).not.toContain("pisado");
    expect(paquete.split("\n")[1]).toBe("1,arrollamiento,D,R");
    expect(vistas[1]).toBe('{"km": 3}');
  });

  it("REQ-PLA-011: también se aplica en la exportación con filtros", async () => {
    const carpeta = carpetaNueva();
    const todo = {
      condicion: condicionDeAlcance(
        { empresas: "sin-restriccion", lineas: "sin-restriccion", ramales: "sin-restriccion" },
        {},
      ),
    };
    const manifiesto = await exportarEsquema(db, {
      esquema: "reglas",
      destino: carpeta,
      filtros: { eventos: todo, notas: todo },
      reglas: { "eventos.datos": reservarDatos },
    });
    expect(JSON.stringify(await leerTodo(carpeta))).not.toContain(LEGAJO);
    expect(manifiesto.columnasTratadas).toEqual(["eventos.datos"]);
  });
});

describe("exportación con una regla: determinismo y lotes", () => {
  it("REQ-PLA-011: los mismos datos dan el mismo paquete, con cualquier tamaño de lote", async () => {
    const paquetes: Record<string, string>[] = [];
    for (const tamanoDeLote of [1, 2, 1000]) {
      const carpeta = carpetaNueva();
      await exportarEsquemaCompleto(db, {
        esquema: "reglas",
        destino: carpeta,
        tamanoDeLote,
        reglas: { "eventos.datos": reservarDatos },
      });
      paquetes.push(await leerTodo(carpeta));
    }
    expect(paquetes[1]).toEqual(paquetes[0]);
    expect(paquetes[2]).toEqual(paquetes[0]);
  });

  it("REQ-PLA-011: la regla se aplica lote por lote, sin juntar la tabla en memoria", async () => {
    const pasos: string[] = [];
    await exportarEsquemaCompleto(db, {
      esquema: "reglas",
      destino: carpetaNueva(),
      tamanoDeLote: 2,
      alLeerLote: (tabla, filas) => tabla === "eventos" && pasos.push(`lote de ${filas}`),
      reglas: {
        "eventos.datos": (fila) => {
          pasos.push(`fila ${fila.seq}`);
          return null;
        },
      },
    });
    expect(pasos).toEqual(["lote de 2", "fila 1", "fila 2", "lote de 2", "fila 3", "fila 4", "lote de 1", "fila 5"]);
  });
});

describe("exportación con una regla que falla", () => {
  /** El error de la exportación y la carpeta donde quedó lo que se alcanzó a escribir. */
  const fallarCon = async (regla: unknown) => {
    const carpeta = carpetaNueva();
    const error = await exportarEsquemaCompleto(db, {
      esquema: "reglas",
      destino: carpeta,
      tamanoDeLote: 1,
      reglas: { "eventos.datos": regla as ReglaDeColumna },
    }).then(
      () => undefined,
      (e: unknown) => e,
    );
    return { error, carpeta };
  };

  it("REQ-PLA-011: si la regla lanza, la exportación falla sin archivo de la tabla ni manifiesto, y el error no lleva el valor", async () => {
    const { error, carpeta } = await fallarCon((fila: FilaDeTexto) => {
      if (fila.seq === "4") throw new Error(`no entiendo ${fila.datos}`, { cause: fila });
      return null;
    });
    expect(error).toBeInstanceOf(ErrorDeExportacion);
    expect((error as Error).message).toBe(
      'La regla de la columna "eventos.datos" falló en la fila 4 de la exportación',
    );
    // Tampoco por la causa, que un log puede escribir.
    expect((error as Error).cause).toBeUndefined();
    expect((error as Error).stack).not.toContain(LEGAJO);
    expect(await readdir(carpeta)).toEqual([]);
  });

  for (const [caso, valor] of [
    ["undefined", undefined],
    ["un objeto", { legajo: LEGAJO }],
    ["un número", 7],
    ["un bigint", 7n],
    ["una función", () => LEGAJO],
    ["una promesa", Promise.resolve(LEGAJO)],
    ["un texto que no se puede escribir en UTF-8", `${LEGAJO}\ud800`],
  ] as const) {
    it(`REQ-PLA-011: si la regla devuelve ${caso}, la exportación falla y el error no lleva el valor`, async () => {
      const { error, carpeta } = await fallarCon(() => valor);
      expect(error).toBeInstanceOf(ErrorDeExportacion);
      expect((error as Error).message).toBe(
        'La regla de la columna "eventos.datos" no devolvió un texto ni null en la fila 1 de la exportación',
      );
      expect(await readdir(carpeta)).toEqual([]);
    });
  }

  for (const [caso, columna, mensaje] of [
    ["una tabla que no existe", "evento.datos", /"evento\.datos" no existe/],
    ["una columna que no existe", "eventos.dato", /"eventos\.dato" no existe/],
    ["un nombre con algo de más", "eventos.datos.legajo", /"eventos\.datos\.legajo" no existe/],
    ["un nombre sin columna", "eventos", /"eventos" no existe/],
    ["una columna reservada", "eventos.conductor", /"eventos\.conductor" .*reservada/],
    ["una columna de una tabla reservada", "testigos.dni", /"testigos\.dni" .*reservada/],
    ["una columna que reservó el llamador", "notas.texto", /"notas\.texto" .*reservada/],
    ["una credencial", "eventos.secreto", /"eventos\.secreto" .*credencial/],
  ] as const) {
    it(`REQ-PLA-011: una regla para ${caso} falla antes de escribir nada, con o sin los datos reservados`, async () => {
      for (const incluirReservados of [false, true]) {
        const carpeta = carpetaNueva();
        const intento = exportarEsquemaCompleto(db, {
          esquema: "reglas",
          destino: carpeta,
          incluirReservados,
          reservados: { columnas: ["notas.texto"] },
          reglas: { [columna]: () => null },
        });
        await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
        await expect(intento).rejects.toThrow(mensaje);
        await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
      }
    });
  }

  it("REQ-PLA-011: una regla que no es una función falla antes de escribir nada", async () => {
    const { error, carpeta } = await fallarCon(undefined);
    expect(error).toBeInstanceOf(ErrorDeExportacion);
    expect((error as Error).message).toMatch(/"eventos\.datos" no es una función/);
    await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
  });
});

describe("exportación con una regla sobre una tabla que el rol no puede leer", () => {
  it("REQ-PLA-011: la tabla se saltea y se lista en tablasSinPermiso, sin decir que la columna se trató", async () => {
    const rol = `${base.nombre}_lector`;
    await sql`
      create role ${sql.id(rol)};
      grant usage on schema reglas to ${sql.id(rol)};
      grant select on reglas.notas to ${sql.id(rol)};
    `.execute(db);
    try {
      const manifiesto = await db
        .transaction()
        .setIsolationLevel("repeatable read")
        .setAccessMode("read only")
        .execute(async (trx) => {
          await sql`set local role ${sql.id(rol)}`.execute(trx);
          return exportarEsquemaCompleto(trx, {
            esquema: "reglas",
            destino: carpetaNueva(),
            reglas: { "eventos.datos": reservarDatos, "notas.texto": () => null },
          });
        });
      expect(manifiesto.excluidos.tablasSinPermiso?.map((t) => t.tabla)).toEqual(["eventos", "testigos"]);
      expect(manifiesto.columnasTratadas).toEqual(["notas.texto"]);
    } finally {
      await sql`drop owned by ${sql.id(rol)}; drop role ${sql.id(rol)}`.execute(db);
    }
  });
});

// T1-488: en un proceso aparte, porque lo que se controla es lo que hace Node con un rechazo sin atender: escribir el
// error, que cita el valor, y terminar con código 1. Dentro de Vitest lo atiende Vitest.
describe("exportación con una regla que devuelve una promesa", () => {
  const PROGRAMA = `
    const [modulo, conexion, destino, fuente] = process.argv.slice(1);
    const { crearDb, crearPool, exportarEsquemaCompleto } = await import(modulo);
    const pool = crearPool({ url: conexion });
    const regla = new Function("return " + fuente)();
    const resultado = await exportarEsquemaCompleto(crearDb(pool), {
      esquema: "reglas", destino, reglas: { "eventos.datos": regla },
    }).then(() => "exportó", (error) => error.name + ": " + error.message);
    await new Promise((seguir) => setTimeout(seguir, 100));
    await pool.end();
    console.log(resultado);
  `;

  for (const [caso, regla] of [
    ["una promesa que se rechaza", "async (fila) => { throw new Error(fila.datos); }"],
    [
      "una promesa que se rechaza después de que la exportación falló",
      "(fila) => new Promise((_, rechazar) => setTimeout(() => rechazar(new Error(fila.datos)), 50))",
    ],
    [
      "un objeto con then que no es una promesa y se rechaza",
      `(fila) => {
        const interna = Promise.reject(new Error(fila.datos));
        return { then: (cumplir, rechazar) => interna.then(cumplir, rechazar) };
      }`,
    ],
    ["un objeto cuyo then lanza", "(fila) => ({ then() { throw new Error(fila.datos); } })"],
    ["un objeto cuyo then es asincrónico y falla", "(fila) => ({ async then() { throw new Error(fila.datos); } })"],
    ["un objeto que lanza al leerle el then", "(fila) => ({ get then() { throw new Error(fila.datos); } })"],
  ] as const) {
    it(`REQ-PLA-011: si la regla devuelve ${caso}, la exportación falla y el valor no llega a la consola ni termina el proceso`, async () => {
      const carpeta = carpetaNueva();
      const modulo = new URL("./index.ts", import.meta.url).href;
      const hijo = spawn(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "-e", PROGRAMA, modulo, base.url, carpeta, regla],
        { cwd: import.meta.dirname, stdio: ["ignore", "pipe", "pipe"] },
      );
      const [salida, errores, codigo] = await Promise.all([
        text(hijo.stdout),
        text(hijo.stderr),
        new Promise<number | null>((resolver, rechazar) => hijo.once("error", rechazar).once("close", resolver)),
      ]);
      expect(salida + errores).not.toContain(LEGAJO);
      expect({ salida, errores, codigo }).toEqual({
        salida:
          'ErrorDeExportacion: La regla de la columna "eventos.datos" no devolvió un texto ni null en la fila 1 de la exportación\n',
        errores: "",
        codigo: 0,
      });
      expect(await readdir(carpeta)).toEqual([]);
    });
  }
});

describe("exportación con una regla sobre la clave primaria", () => {
  for (const [caso, columna] of [
    ["la clave primaria", "personas.dni"],
    ["la primera columna de una clave compuesta", "turnos.dia"],
    ["la segunda columna de una clave compuesta", "turnos.dni"],
  ] as const) {
    it(`REQ-PLA-011: una regla para ${caso} falla antes de escribir nada, con o sin los datos reservados`, async () => {
      for (const incluirReservados of [false, true]) {
        const carpeta = carpetaNueva();
        const intento = exportarEsquemaCompleto(db, {
          esquema: "claves",
          destino: carpeta,
          incluirReservados,
          reglas: { "personas.nota": () => null, [columna]: () => "[reservado]" },
        });
        await expect(intento).rejects.toBeInstanceOf(ErrorDeExportacion);
        await expect(intento).rejects.toThrow(`La columna con regla "${columna}" es parte de la clave primaria`);
        await expect(readdir(carpeta)).rejects.toThrow(/ENOENT/);
      }
    });
  }

  it("REQ-PLA-011: las demás columnas de esas tablas admiten una regla, también una única", async () => {
    const manifiesto = await exportarEsquemaCompleto(db, {
      esquema: "claves",
      destino: carpetaNueva(),
      reglas: { "personas.legajo": () => null, "turnos.nota": () => null },
    });
    expect(manifiesto.columnasTratadas).toEqual(["personas.legajo", "turnos.nota"]);
  });
});
