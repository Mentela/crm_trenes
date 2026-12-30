// El código de un error, sin su mensaje (T1-512 y T1-537; Ley 25.326, art. 4): REQ-PLA-003 y REQ-PLA-011.
// Entra por la entrada del paquete, que es la que usan los demás (T1-540 y T1-541).
import { createRequire } from "node:module";
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { codigoDelError, type ResumenDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";
import { describe, expect, it } from "vitest";

const PERSONA = "Juana Pérez, DNI 20111222";

class DatabaseError extends Error {}
class S3ServiceException extends Error {}

describe("codigoDelError", () => {
  it.each([
    ["un error común", new Error(PERSONA), "Error"],
    [
      "un error de la base",
      Object.assign(new DatabaseError(PERSONA), { code: "23505", detail: PERSONA }),
      "DatabaseError 23505",
    ],
    ["un corte de red", Object.assign(new Error(PERSONA), { code: "ECONNREFUSED" }), "Error ECONNREFUSED"],
    ["un nombre que no resuelve", Object.assign(new Error(PERSONA), { code: "ENOTFOUND" }), "Error ENOTFOUND"],
    [
      "un error de Node",
      Object.assign(new TypeError(PERSONA), { code: "ERR_STREAM_PREMATURE_CLOSE" }),
      "TypeError ERR_STREAM_PREMATURE_CLOSE",
    ],
    [
      "un error del almacén",
      Object.assign(new S3ServiceException(PERSONA), { $metadata: { httpStatusCode: 503 } }),
      "S3ServiceException HTTP 503",
    ],
    ["un error de dominio", conflicto(PERSONA), "ErrorDeDominio conflicto"],
  ])("REQ-PLA-003 y REQ-PLA-011: %s da su tipo y su código", (_, error, codigo) => {
    expect(codigoDelError(error)).toBe(codigo);
  });

  it.each([
    ["el nombre", Object.assign(new Error(PERSONA), { name: PERSONA }), "Error"],
    ["un código que no es de Node", Object.assign(new Error(PERSONA), { code: "ESTEBAN" }), "Error"],
    ["un código que no es un SQLSTATE", Object.assign(new DatabaseError(PERSONA), { code: PERSONA }), "DatabaseError"],
    [
      "un estado HTTP que no es un número",
      Object.assign(new Error(PERSONA), { $metadata: { httpStatusCode: PERSONA } }),
      "Error",
    ],
    ["un constructor propio", Object.assign(new Error(PERSONA), { constructor: { name: PERSONA } }), "Error"],
    ["un texto lanzado", PERSONA, "string"],
    ["null", null, "null"],
    ["un objeto sin clase", Object.assign(Object.create(null), { code: PERSONA }), "object"],
  ])("REQ-PLA-003 y REQ-PLA-011: no copia %s", (_, error, codigo) => {
    expect(codigoDelError(error)).toBe(codigo);
  });

  // Los códigos de Fastify (T1-604). Este paquete no depende de Fastify: se leen los de la versión que usa la API. Si una
  // versión nueva trae otros, este test falla y hay que sumarlos a `CODIGOS_DE_FASTIFY`.
  const { errorCodes }: { errorCodes: Record<string, new () => Error & { code: string }> } = createRequire(
    new URL("../../../apps/api/package.json", import.meta.url),
  )("fastify");

  it("REQ-PLA-003: queda el código de cada error que trae Fastify", () => {
    const errores = Object.values(errorCodes).map((Clase) => new Clase());
    expect(errores.map(({ code }) => code)).toContain("FST_ERR_REP_ALREADY_SENT");
    expect(errores.map(codigoDelError)).toEqual(errores.map(({ code }) => `FastifyError ${code}`));
    expect(errores.map((error) => resumenDelError(error).codigo)).toEqual(errores.map(({ code }) => code));
  });

  it("REQ-PLA-003: queda el de validación, que Fastify le pone a un error común", () => {
    expect(codigoDelError(Object.assign(new Error(PERSONA), { code: "FST_ERR_VALIDATION" }))).toBe(
      "Error FST_ERR_VALIDATION",
    );
  });

  it.each([
    "FST_Juana Pérez",
    "FST_JUANA_PEREZ",
    "FST_ERR_JUANA_PEREZ",
    "FST_ERR_20111222",
    "FST_ERR_VALIDATION_JUANA_PEREZ",
    "FST_ERR_VALIDATION\nJuana",
    "JUANA_FST_ERR_VALIDATION",
    "fst_err_validation",
    "FST_ERR_",
    "FST_",
  ])("REQ-PLA-003: no copia un texto que imita un código de Fastify: %j", (code) => {
    const error = Object.assign(new (errorCodes.FST_ERR_VALIDATION as new () => Error)(), { code });
    expect(codigoDelError(error)).toBe("FastifyError");
    expect(resumenDelError(error).codigo).toBeUndefined();
  });
});

// Lo que queda de un error en el log (T1-580; Ley 25.326, arts. 4 y 9). Los datos son inventados.
const NOMBRE = "Persona Inventada";
const PASO =
  /^(?:(?:apps|plataforma|modulos|herramientas|node_modules)\/[^\s()?]+\.[cm]?[jt]sx?|node:[\w/-]+):\d+:\d+$/;

/**
 * Los campos de tres errores reales de PostgreSQL 17 leídos con `pg` 8.23.1 (este paquete no depende de `pg`), con la
 * pila que deja su cliente. Tabla de prueba: personas_de_prueba(id, nombre, edad).
 */
const deLaBase = ({ message, ...campos }: { message: string; code: string } & Record<string, unknown>) => {
  const error = Object.assign(new DatabaseError(message), { name: "error", severity: "ERROR", ...campos });
  error.stack = `error: ${message}
    at /srv/crm/node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/client.js:694:17
    at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
    at async file:///srv/crm/modulos/bienes/src/aplicacion/ocupantes.ts:27:212`;
  return error;
};
const REPETIDO = {
  message: 'duplicate key value violates unique constraint "personas_de_prueba_nombre_unico"',
  length: 259,
  code: "23505",
  detail: "Key (nombre)=(Persona Inventada) already exists.",
  schema: "pg_temp_41",
  table: "personas_de_prueba",
  constraint: "personas_de_prueba_nombre_unico",
  file: "nbtinsert.c",
  line: "666",
  routine: "_bt_check_unique",
};
const MAL_ESCRITO = {
  message: 'invalid input syntax for type integer: "Persona Inventada"',
  length: 160,
  code: "22P02",
  where: "unnamed portal parameter $1 = '...'",
  file: "numutils.c",
  line: "616",
  routine: "pg_strtoint32_safe",
};
const FUERA_DE_RANGO = {
  message: 'new row for relation "personas_de_prueba" violates check constraint "personas_de_prueba_edad_valida"',
  length: 278,
  code: "23514",
  detail: "Failing row contains (3, Persona Inventada, 200).",
  schema: "pg_temp_41",
  table: "personas_de_prueba",
  constraint: "personas_de_prueba_edad_valida",
  file: "execMain.c",
  line: "2034",
  routine: "ExecConstraints",
};
const PILA_DE_LA_BASE = [
  "node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/client.js:694:17",
  "node:internal/process/task_queues:104:5",
  "modulos/bienes/src/aplicacion/ocupantes.ts:27:212",
];

/** Un error con esa pila, como si la hubiera armado V8. */
const conPila = (stack: unknown, message = "") => Object.assign(new Error(message), { stack });
/** Un objeto que falla al leer cualquier cosa. */
const intratable = (objetivo: object, trampas: string[]) =>
  new Proxy(
    objetivo,
    Object.fromEntries(
      trampas.map((trampa) => [
        trampa,
        () => {
          throw new Error(NOMBRE);
        },
      ]),
    ),
  );
const revocado = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

describe("resumenDelError", () => {
  it.each([
    [
      "un valor repetido, citado en el detail",
      REPETIDO,
      { codigo: "23505", restriccion: "personas_de_prueba_nombre_unico", tabla: "personas_de_prueba" },
    ],
    ["un valor mal escrito, citado en el mensaje", MAL_ESCRITO, { codigo: "22P02" }],
    [
      "un control que no se cumple, con la fila entera en el detail",
      FUERA_DE_RANGO,
      { codigo: "23514", restriccion: "personas_de_prueba_edad_valida", tabla: "personas_de_prueba" },
    ],
  ])("REQ-PLA-003: de un error de la base queda dónde fue y no el nombre: %s", (_, campos, queda) => {
    const extra = { hint: NOMBRE, query: `select '${NOMBRE}'`, parameters: [NOMBRE] };
    expect(resumenDelError(Object.assign(deLaBase(campos), extra))).toStrictEqual({
      clase: "DatabaseError",
      ...queda,
      pila: PILA_DE_LA_BASE,
    });
  });

  it.each([
    ["con texto entre comillas", "El nombre no puede ser Persona Inventada"],
    ["de más de 63 letras", "a".repeat(64)],
    ["que son cifras", "20111222"],
    ["con un renglón de más", "personas\n"],
    ["que no es un texto", new String("personas")],
  ])("REQ-PLA-003: la restricción y la tabla no quedan si no son un identificador: %s", (_, valor) => {
    const { restriccion, tabla } = resumenDelError(deLaBase({ ...REPETIDO, constraint: valor, table: valor }));
    expect([restriccion, tabla]).toEqual([undefined, undefined]);
  });

  it("REQ-PLA-003: la restricción y la tabla son solo las de un error de la base", () => {
    expect(resumenDelError({ table: "persona", constraint: "inventada", code: "23505" })).toStrictEqual({
      clase: "Object",
      pila: [],
    });
  });

  it.each([
    ["un corte de red", Object.assign(new Error(NOMBRE), { code: "ECONNREFUSED" }), "ECONNREFUSED"],
    ["un error de dominio", conflicto(NOMBRE), "conflicto"],
    ["un error del almacén", Object.assign(new Error(), { $metadata: { httpStatusCode: 503 } }), "HTTP 503"],
    ["un código con un nombre", Object.assign(new Error(), { code: NOMBRE }), undefined],
    [
      "un documento como estado HTTP",
      Object.assign(new Error(), { $metadata: { httpStatusCode: 20111222 } }),
      undefined,
    ],
    ["un código de dominio con un nombre", new ErrorDeDominio({ codigo: NOMBRE, titulo: "" }), undefined],
    ["un código de dominio con un documento", new ErrorDeDominio({ codigo: "20111222", titulo: "" }), undefined],
    ["un código de dominio sin fin", new ErrorDeDominio({ codigo: "a".repeat(100), titulo: "" }), undefined],
  ])("REQ-PLA-003: el código queda solo si es uno: %s", (_, error, codigo) => {
    expect(resumenDelError(error).codigo).toBe(codigo);
  });

  it("REQ-PLA-003: la clase es la del código, no el name ni un constructor con un texto", () => {
    const conNombre = (name: unknown) => {
      class Rara extends Error {}
      Object.defineProperty(Rara, "name", typeof name === "function" ? { get: name as () => string } : { value: name });
      return new Rara(NOMBRE);
    };
    const clases = [
      Object.assign(new TypeError(NOMBRE), { name: NOMBRE }),
      conNombre(NOMBRE),
      conNombre("A".repeat(200)),
      conNombre({ toString: () => NOMBRE }),
      conNombre(() => {
        throw new Error(NOMBRE);
      }),
    ].map((error) => resumenDelError(error).clase);
    expect(clases).toEqual(["TypeError", "object", "object", "object", "ilegible"]);
  });

  it("REQ-PLA-003: de una pila real queda el lugar de cada paso, sin el nombre de la función", async () => {
    const calculado = { [NOMBRE]: () => new Error(NOMBRE) };
    const conRenglon = { [`x\n    at ${NOMBRE}`]: () => new Error(NOMBRE) };
    class Cosa {
      error = new Error(NOMBRE);
      async falla() {
        await null;
        throw this.error;
      }
    }
    const errores = [
      calculado[NOMBRE]?.(),
      conRenglon[`x\n    at ${NOMBRE}`]?.(),
      new Cosa().error,
      await Promise.all([new Cosa().falla()]).catch((error) => error),
      [1].map(() => new Error(NOMBRE))[0],
    ];
    for (const error of errores) {
      expect(error.stack).toContain(NOMBRE);
      const { pila } = resumenDelError(error);
      expect(pila[0]).toMatch(/^plataforma\/nucleo\/src\/erroresEnRegistros\.test\.ts:\d+:\d+$/);
      for (const paso of pila) expect(paso).toMatch(PASO);
    }
  });

  it("REQ-PLA-003: reconoce las formas de paso que escribe V8 y deja afuera las que no dicen un archivo", () => {
    const pila = `Error: x
    at get x (file:///srv/crm/apps/api/src/app.ts:6:59)
    at new A (/srv/crm/apps/worker/src/log.ts:7:1)
    at async Object.<anonymous> (C:\\Users\\Persona Inventada\\crm\\modulos\\red\\src\\a.mts:8:2)
    at A.${NOMBRE} [as otro] (file:///srv/Persona%20Inventada/plataforma/db/src/a.ts?dato=${encodeURIComponent(NOMBRE)}:9:3)
    at async Promise.all (index 0)
    at Array.map (<anonymous>)
    at eval (eval at f (file:///srv/crm/apps/api/src/app.ts:1:2), <anonymous>:1:1)
    at file:///srv/crm/herramientas/a.mjs:10:4
    at fetch (node:internal/bootstrap/web/exposed-window-or-worker:83:12)
    at Object.openSync (node:fs:625:18)
    at f (/srv/${NOMBRE}/a.ts:1:2)
    at f (https://servidor/Persona:1:2)
    at f (/srv/crm/apps/${NOMBRE}.ts:1:2)
    at f (data:text/javascript,Persona:1:2)`;
    expect(resumenDelError(conPila(pila)).pila).toEqual([
      "apps/api/src/app.ts:6:59",
      "apps/worker/src/log.ts:7:1",
      "modulos/red/src/a.mts:8:2",
      "plataforma/db/src/a.ts:9:3",
      "herramientas/a.mjs:10:4",
      "node:internal/bootstrap/web/exposed-window-or-worker:83:12",
      "node:fs:625:18",
    ]);
  });

  const IMITADO = "    at persona (/srv/apps/inventada.ts:1:2)";
  it.each([
    ["varios renglones", `uno\n${NOMBRE}\ntres`],
    ["un renglón que imita un paso", `uno\n${IMITADO}`],
    ["muchos, y termina en uno", `uno\n${IMITADO}\n${NOMBRE}\n${IMITADO}\n${IMITADO}`],
    ["solo el paso imitado", IMITADO],
    ["retornos de carro", `uno\r\n${IMITADO}\r\n${IMITADO}`],
    ["un retorno de carro suelto", `uno\r${IMITADO}`],
    ["separadores unicode", `uno\u2028${IMITADO}\u2029${IMITADO}\u0085${IMITADO}`],
    ["un renglón vacío al final", `uno\n${IMITADO}\n`],
  ])("REQ-PLA-003: un mensaje que imita la pila no deja texto: %s", (_, mensaje) => {
    const { pila } = resumenDelError(new Error(mensaje));
    expect(pila[0]).toMatch(/^plataforma\/nucleo\/src\/erroresEnRegistros\.test\.ts:/);
    expect(JSON.stringify(pila)).not.toMatch(/inventada/i);
  });

  it("REQ-PLA-003: tampoco un name que imita la pila", () => {
    class Rara extends Error {}
    Rara.prototype.name = `x\n${IMITADO}`;
    for (const error of [new Rara(""), new Rara("y"), Object.assign(new Rara(), { message: "z" })]) {
      expect(JSON.stringify(resumenDelError(error))).not.toMatch(/inventada/i);
    }
  });

  it("REQ-PLA-003: si el mensaje cambió después de armada la pila, el viejo no deja texto", () => {
    const viejo = (mensaje: string, nuevo: string) => {
      const error = new Error(mensaje);
      expect(error.stack).toContain(mensaje);
      error.message = nuevo;
      expect(error.stack).toContain(mensaje);
      return JSON.stringify(resumenDelError(error));
    };
    expect(viejo(`uno\n${NOMBRE}\n    at ${NOMBRE}`, "otro")).not.toMatch(/inventada/i);
    expect(viejo(`uno\n${IMITADO}\n${NOMBRE}`, "otro")).not.toMatch(/inventada/i);
    expect(viejo(`uno\n    at f (/srv/${NOMBRE}.ts:1:2)`, "otro")).not.toMatch(/inventada/i);
    expect(viejo(`uno\n${IMITADO}`, `contexto: uno\n${IMITADO}`)).not.toMatch(/inventada/i);
  });

  it("REQ-PLA-003: una pila que alguien pisó no deja texto", () => {
    const pilas = [NOMBRE, `Error\n${NOMBRE}`, `Error\n${IMITADO}\n${NOMBRE}`, "", undefined, 7, [IMITADO], { a: 1 }];
    for (const pila of pilas) expect(resumenDelError(conPila(pila)).pila).toEqual([]);
    // Sin nombre, el encabezado es solo el mensaje: el primer renglón nunca es un paso.
    expect(resumenDelError(conPila(`${IMITADO}\n    at f (/srv/apps/a.ts:1:1)`)).pila).toEqual(["apps/a.ts:1:1"]);
  });

  it("REQ-PLA-003: una pila gigante queda en sus primeros 30 pasos y un paso sin fin no queda", () => {
    const pasos = Array.from({ length: 1_000 }, (_, i) => `    at f (/srv/apps/a.ts:${i + 1}:1)`);
    const { pila } = resumenDelError(conPila(["Error", ...pasos].join("\n")));
    expect(pila).toHaveLength(30);
    expect(pila[0]).toBe("apps/a.ts:1:1");
    expect(resumenDelError(conPila(`Error\n    at f (/srv/apps/${"a".repeat(5_000)}.ts:1:1)`)).pila).toEqual([]);
  });

  it("REQ-PLA-003: con entradas enormes no se vuelve lento", () => {
    const largo = 2_000_000;
    const entradas = [
      "    at ",
      "\n    at ",
      "/apps/",
      "\n    at (/apps/a.ts?",
      "node:a",
      ":1:1",
      "\n    at f (/apps/a.ts:1:1)",
      "\n",
      "a-",
    ].map((trozo) => trozo.repeat(largo / trozo.length));
    const inicio = performance.now();
    for (const texto of entradas) {
      resumenDelError(new Error(texto));
      resumenDelError(conPila(`Error\n    at ${texto}`));
      resumenDelError(new ErrorDeDominio({ codigo: texto, titulo: texto }));
      resumenDelError(deLaBase({ ...REPETIDO, constraint: texto, table: texto, code: texto }));
    }
    // Lineal, tarda décimas de segundo; una expresión que retrocede de más, minutos.
    expect(performance.now() - inicio).toBeLessThan(20_000);
  }, 60_000);

  it("REQ-PLA-003: de una causa y de un AggregateError queda lo mismo, sin sus mensajes", () => {
    const error = new AggregateError([deLaBase(REPETIDO), NOMBRE], NOMBRE, { cause: deLaBase(MAL_ESCRITO) });
    const resumen = resumenDelError(error);
    expect(resumen).toMatchObject({
      clase: "AggregateError",
      causa: { clase: "DatabaseError", codigo: "22P02", pila: PILA_DE_LA_BASE },
      errores: [
        { clase: "DatabaseError", codigo: "23505", restriccion: "personas_de_prueba_nombre_unico" },
        { clase: "string", pila: [] },
      ],
    });
    expect(JSON.stringify(resumen)).not.toMatch(/inventada/i);
  });

  const contar = (resumen: ResumenDelError): number =>
    1 + [resumen.causa, ...(resumen.errores ?? [])].reduce((suma, otro) => suma + (otro ? contar(otro) : 0), 0);

  it("REQ-PLA-003: los ciclos y los errores anidados tienen tope de cantidad y de profundidad, y se dice cuántos faltan", () => {
    const ciclo = new Error(NOMBRE);
    ciclo.cause = new AggregateError([ciclo], NOMBRE, { cause: ciclo });
    expect(resumenDelError(ciclo)).toMatchObject({ clase: "Error", causa: { clase: "AggregateError", sinMostrar: 2 } });

    const muchos = resumenDelError(new AggregateError(Array.from({ length: 100 }, () => new Error(NOMBRE))));
    expect([contar(muchos), muchos.sinMostrar]).toEqual([10, 91]);

    let hondo: Error = new Error(NOMBRE);
    for (let i = 0; i < 10_000; i++) hondo = new Error(NOMBRE, { cause: hondo });
    expect(contar(resumenDelError(hondo))).toBe(5);

    let ancho: Error = new Error(NOMBRE);
    for (let i = 0; i < 8; i++) ancho = new AggregateError([ancho, new AggregateError([ancho]), new Error()], NOMBRE);
    expect(contar(resumenDelError(ancho))).toBeLessThanOrEqual(10);

    // Una causa nueva en cada lectura no se repite nunca.
    class SinFin extends Error {
      override get cause() {
        return new SinFin();
      }
      get errors() {
        return [new SinFin(), new SinFin()];
      }
    }
    expect(contar(resumenDelError(new SinFin()))).toBeLessThanOrEqual(10);
  });

  it.each([
    ["un texto", NOMBRE, "string"],
    ["null", null, "null"],
    ["undefined", undefined, "undefined"],
    ["un número", 20111222, "number"],
    ["un símbolo", Symbol(NOMBRE), "symbol"],
    ["una función", Object.assign(() => {}, { stack: NOMBRE, table: "persona" }), "function"],
    ["un objeto plano", { message: NOMBRE, detail: NOMBRE, nombre: NOMBRE }, "Object"],
    ["un objeto sin prototipo", Object.assign(Object.create(null), { message: NOMBRE }), "object"],
    ["un arreglo", [NOMBRE], "Array"],
    ["un Proxy revocado", revocado(), "ilegible"],
    ["un Proxy que falla en todo", intratable(new Error(), ["get", "getPrototypeOf", "has", "ownKeys"]), "ilegible"],
    ["un Proxy que falla al leer", intratable(new TypeError(), ["get"]), "TypeError"],
  ])("REQ-PLA-003: con cualquier cosa lanzada devuelve lo que puede: %s", (_, lanzado, clase) => {
    expect(resumenDelError(lanzado)).toStrictEqual({ clase, pila: [] });
  });

  it("REQ-PLA-003: una propiedad que falla al leerse no tapa las demás", () => {
    const falla = {
      get: () => {
        throw new Error(NOMBRE);
      },
    };
    const sin = (...claves: string[]) =>
      resumenDelError(Object.defineProperties(deLaBase(REPETIDO), Object.fromEntries(claves.map((c) => [c, falla]))));
    const entero = resumenDelError(deLaBase(REPETIDO));
    expect(sin("message", "name", "cause", "errors")).toEqual(entero);
    expect(sin("constraint")).toEqual({ ...entero, restriccion: undefined });
    expect(sin("stack")).toEqual({ ...entero, pila: [] });
    expect(sin("code")).toEqual({ ...entero, codigo: undefined });
    expect(sin("code", "stack", "table", "constraint")).toEqual({ clase: "DatabaseError", pila: [] });

    const lista = Object.defineProperty([new Error(), new TypeError()], 0, falla);
    const conLista = resumenDelError(Object.assign(new Error(), { errors: lista }));
    expect(conLista).toMatchObject({ errores: [{ clase: "TypeError" }], sinMostrar: 1 });
    const listas = [intratable([], ["get"]), revocado(), NOMBRE, { length: 3 }];
    for (const errors of listas) {
      const { errores } = resumenDelError(Object.assign(new Error(), { errors }));
      expect(errores).toBeUndefined();
    }
  });

  it("REQ-PLA-003: el resultado se escribe como JSON sin perder nada y no cambia el error", () => {
    const error = new AggregateError([deLaBase(REPETIDO), Symbol(NOMBRE)], NOMBRE, { cause: conflicto(NOMBRE) });
    const antes = Reflect.ownKeys(error);
    const resumen = resumenDelError(Object.freeze(error));
    expect(JSON.parse(JSON.stringify(resumen))).toStrictEqual(resumen);
    expect(Reflect.ownKeys(error)).toEqual(antes);
  });
});
