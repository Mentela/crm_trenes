// La red del log que comparten la API y el worker (T1-592; REQ-PLA-003; Ley 25.326, arts. 4 y 9): qué recibe pino cuando
// alguien le pasa un error entero. Los datos son inventados.
import { runInNewContext } from "node:vm";
import { resumenDelError, sinErroresEnteros } from "@crm/nucleo/errores-en-registros";
import { describe, expect, it } from "vitest";

const NOMBRE = "Persona Inventada";
const SIN_TEXTO = "error sin descripción";

class DatabaseError extends Error {}

/** Con la forma de los de PostgreSQL leídos con `pg`: el nombre está en el mensaje y en el detalle. */
const deLaBase = () =>
  Object.assign(new DatabaseError(`invalid input syntax for type integer: "${NOMBRE}"`), {
    name: "error",
    severity: "ERROR",
    code: "23505",
    detail: `Key (nombre)=(${NOMBRE}) already exists.`,
    table: "personas_de_prueba",
    constraint: "personas_de_prueba_nombre_unico",
  });
const QUEDA = {
  clase: "DatabaseError",
  codigo: "23505",
  restriccion: "personas_de_prueba_nombre_unico",
  tabla: "personas_de_prueba",
};

/** Todo lo que hay en un valor, también lo que JSON no escribe de un Error. */
function textoDe(valor: unknown): string {
  if (Array.isArray(valor)) return valor.map(textoDe).join("\n");
  if (typeof valor !== "object" || valor === null) return String(valor);
  return Reflect.ownKeys(valor)
    .map((clave) => `${String(clave)}: ${textoDe(Reflect.get(valor, clave))}`)
    .join("\n");
}

describe("sinErroresEnteros", () => {
  const error = deLaBase();
  const falla = resumenDelError(error);

  it("el error de la prueba trae el nombre y su resumen no", () => {
    expect(error.message).toContain(NOMBRE);
    expect(error.detail).toContain(NOMBRE);
    expect(textoDe([error]).split(NOMBRE).length).toBeGreaterThan(2);
    expect(falla).toMatchObject(QUEDA);
    expect(falla.pila[0]).toContain("plataforma/nucleo/src/sinErroresEnteros.test.ts:");
  });

  it.each<[string, unknown[], unknown[]]>([
    ["como primer argumento", [error, "falló"], [{ falla }, "falló"]],
    ["como primer argumento, con datos del texto", [error, "falló %s", 7], [{ falla }, "falló %s", 7]],
    ["como primer argumento, sin texto", [error], [{ falla }, SIN_TEXTO]],
    ["como primer argumento, con su mensaje de texto", [error, error.message], [{ falla }, SIN_TEXTO]],
    ["en err", [{ err: error, id: "7" }, "falló"], [{ id: "7", falla }, "falló"]],
    ["en err, sin texto", [{ err: error }], [{ falla }, SIN_TEXTO]],
    ["en err, con su mensaje de texto", [{ err: error }, error.message], [{ falla }, SIN_TEXTO]],
    ["en err, con su mensaje en msg", [{ err: error, msg: error.message }], [{ falla }, SIN_TEXTO]],
    ["en err, con su mensaje en msg y otro texto", [{ err: error, msg: error.message }, "falló"], [{ falla }, "falló"]],
    ["en err, con otro texto en msg", [{ err: error, msg: "falló" }], [{ msg: "falló", falla }]],
    ["en otra clave", [{ error, otro: 1 }, "falló"], [{ error: falla, otro: 1 }, "falló"]],
    ["en otra clave, sin texto", [{ error }], [{ error: falla }, SIN_TEXTO]],
    ["en otra clave, con su mensaje de texto", [{ error }, error.message], [{ error: falla }, SIN_TEXTO]],
    ["en err y en otra clave", [{ err: error, otra: error }, "falló"], [{ otra: falla, falla }, "falló"]],
    ["en otra clave, con err vacío", [{ err: undefined, otra: error }, "falló"], [{ otra: falla }, "falló"]],
    ["en una lista", [{ fallas: [error, "texto", 1] }, "falló"], [{ fallas: [falla, "texto", 1] }, "falló"]],
    ["en una lista, sin texto", [{ fallas: [error] }], [{ fallas: [falla] }, SIN_TEXTO]],
    ["en una lista, con su mensaje de texto", [{ fallas: [error] }, error.message], [{ fallas: [falla] }, SIN_TEXTO]],
    ["entre los datos del texto", ["falló: %s", error], ["falló: %s", "DatabaseError 23505"]],
    [
      "entre los datos del texto, después de un objeto",
      [{ id: "7" }, "falló: %s", error],
      [{ id: "7" }, "falló: %s", "DatabaseError 23505"],
    ],
    ["en el lugar del texto", [{ err: error }, error], [{ falla }, "DatabaseError 23505"]],
    [
      "en una lista entre los datos",
      ["falló: %j", [error, "texto", 1]],
      ["falló: %j", ["DatabaseError 23505", "texto", 1]],
    ],
    [
      "en un objeto entre los datos",
      ["falló: %j", { err: error, otra: error, fallas: [error, 1], id: "7" }],
      [
        "falló: %j",
        { err: "DatabaseError 23505", otra: "DatabaseError 23505", fallas: ["DatabaseError 23505", 1], id: "7" },
      ],
    ],
  ])("REQ-PLA-003: un error de la base %s deja su resumen y no el nombre", (_, argumentos, queda) => {
    const resultado = sinErroresEnteros(argumentos);
    expect(resultado).toStrictEqual(queda);
    expect(textoDe(resultado)).not.toContain(NOMBRE);
  });

  it.each<[string, unknown, string]>([
    ["un objeto", { message: NOMBRE, detail: NOMBRE }, "Object"],
    ["un texto", NOMBRE, "string"],
    ["un número", 20111222, "number"],
  ])("REQ-PLA-003: en err, algo lanzado que no es un Error también queda resumido: %s", (_, err, clase) => {
    const queda = { falla: { clase, pila: [] } };
    expect(sinErroresEnteros([{ err }, "falló"])).toStrictEqual([queda, "falló"]);
    expect(sinErroresEnteros([{ err }])).toStrictEqual([queda, SIN_TEXTO]);
  });

  it("REQ-PLA-003: el mensaje de un objeto lanzado tampoco queda como texto de la línea", () => {
    const err = { message: NOMBRE };
    const queda = [{ falla: { clase: "Object", pila: [] } }, SIN_TEXTO];
    expect(sinErroresEnteros([{ err }, NOMBRE])).toStrictEqual(queda);
    expect(sinErroresEnteros([{ err, msg: NOMBRE }])).toStrictEqual(queda);
  });

  it("REQ-PLA-003: un texto lanzado no queda ni en err entre los datos ni repetido como texto de la línea", () => {
    expect(sinErroresEnteros(["falló: %j", { err: NOMBRE }])).toStrictEqual(["falló: %j", { err: "string" }]);
    expect(sinErroresEnteros([{ err: NOMBRE }, NOMBRE])).toStrictEqual([
      { falla: { clase: "string", pila: [] } },
      SIN_TEXTO,
    ]);
  });

  it.each<[string, unknown]>([
    ["creado en otro contexto", runInNewContext(`new Error(${JSON.stringify(NOMBRE)})`)],
    ["que solo tiene el prototipo", Object.create(Error.prototype, { message: { value: NOMBRE, enumerable: true } })],
  ])("REQ-PLA-003: también queda resumido un error %s", (_, raro) => {
    const resultado = sinErroresEnteros([{ error: raro }, "falló: %s", raro]);
    expect(resultado).toMatchObject([{ error: { clase: "Error" } }, "falló: %s", "Error"]);
    expect(textoDe(resultado)).not.toContain(NOMBRE);
  });

  it("REQ-PLA-003: un error que falla al leerse entre los datos del texto no impide escribir la línea", () => {
    const ilegible = Object.defineProperty(new Error(NOMBRE), "code", {
      get: () => {
        throw new Error(NOMBRE);
      },
    });
    const resultado = sinErroresEnteros(["falló: %s", ilegible]);
    expect(resultado).toStrictEqual(["falló: %s", expect.any(String)]);
    expect(textoDe(resultado)).not.toContain(NOMBRE);
  });

  it("REQ-PLA-003: un mensaje que falla al leerse no impide escribir la línea", () => {
    const ilegible = Object.defineProperty(new Error(), "message", {
      get: () => {
        throw new Error(NOMBRE);
      },
    });
    const resultado = sinErroresEnteros([ilegible]);
    expect(resultado).toMatchObject([{ falla: { clase: "Error" } }, SIN_TEXTO]);
    expect(textoDe(resultado)).not.toContain(NOMBRE);
  });

  // Un dato que no se puede leer (T1-604).
  const queFalla = (): never => {
    throw new Error(NOMBRE);
  };
  /** `objeto` con esas claves cambiadas por un getter que lanza. */
  const conGetter = <T extends object>(objeto: T, ...claves: PropertyKey[]): T => {
    for (const clave of claves) Object.defineProperty(objeto, clave, { get: queFalla, enumerable: true });
    return objeto;
  };
  const revocado = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const sinClaves = () => new Proxy({}, { ownKeys: queFalla });
  const ILEGIBLE = { clase: "ilegible", pila: [] };

  it.each<[string, unknown, unknown]>([
    ["un getter", conGetter({ id: "7", ruta: "/a" }, "id"), { id: "ilegible", ruta: "/a" }],
    ["un getter junto a un error", conGetter({ otra: error }, "id"), { id: "ilegible", otra: "DatabaseError 23505" }],
    ["un getter en err", conGetter({ id: "7" }, "err"), { err: "ilegible", id: "7" }],
    ["un elemento de una lista", conGetter([0, error, "a"], 0), ["ilegible", "DatabaseError 23505", "a"]],
    [
      "un elemento de una lista en una clave",
      { fallas: conGetter([0, error, "a"], 0), id: "7" },
      { fallas: ["ilegible", "DatabaseError 23505", "a"], id: "7" },
    ],
    ["un Proxy revocado", revocado(), "ilegible"],
    ["un Proxy revocado en una clave", { a: revocado(), id: "7" }, { a: "ilegible", id: "7" }],
    ["un objeto que no da sus claves", sinClaves(), "ilegible"],
  ])(
    "REQ-PLA-003: entre los datos del texto, lo que falla al leerse queda ilegible y lo demás se escribe: %s",
    (_, dato, queda) => {
      const resultado = sinErroresEnteros(["falló: %j %s", dato, "b"]);
      expect(resultado).toStrictEqual(["falló: %j %s", queda, "b"]);
      expect(textoDe(resultado)).not.toContain(NOMBRE);
    },
  );

  it.each<[string, unknown[], unknown[]]>([
    ["un getter", [conGetter({ id: "7", ruta: "/a" }, "id"), "hola"], [{ id: "ilegible", ruta: "/a" }, "hola"]],
    ["un getter, sin texto", [conGetter({ ruta: "/a" }, "id")], [{ id: "ilegible", ruta: "/a" }]],
    [
      "un getter junto a un error",
      [conGetter({ err: error, otra: error, ruta: "/a" }, "id"), error.message],
      [{ id: "ilegible", otra: falla, ruta: "/a", falla }, SIN_TEXTO],
    ],
    ["un getter en err", [conGetter({ id: "7" }, "err"), "falló"], [{ id: "7", falla: ILEGIBLE }, "falló"]],
    ["un getter en err, sin texto", [conGetter({ id: "7" }, "err")], [{ id: "7", falla: ILEGIBLE }, SIN_TEXTO]],
    [
      "un elemento de una lista, con el mensaje de otro como texto",
      [{ fallas: conGetter([0, error, "a"], 0) }, error.message],
      [{ fallas: ["ilegible", falla, "a"] }, SIN_TEXTO],
    ],
    ["un Proxy revocado en una clave", [{ a: revocado(), id: "7" }, "hola"], [{ a: "ilegible", id: "7" }, "hola"]],
    ["un Proxy revocado", [revocado(), "hola"], [{ falla: ILEGIBLE }, "hola"]],
    ["un objeto que no da sus claves", [sinClaves(), "hola"], [{ falla: { clase: "Object", pila: [] } }, "hola"]],
  ])(
    "REQ-PLA-003: en el primer argumento, lo que falla al leerse queda ilegible y lo demás se escribe: %s",
    (_, argumentos, queda) => {
      const resultado = sinErroresEnteros(argumentos);
      expect(resultado).toStrictEqual(queda);
      expect(textoDe(resultado)).not.toContain(NOMBRE);
    },
  );

  it("REQ-PLA-003: un getter que falla recién en la segunda lectura no impide escribir la línea", () => {
    const deUnaVez = () => {
      let lecturas = 0;
      return Object.defineProperty({ err: error }, "id", {
        get: () => (lecturas++ ? queFalla() : "7"),
        enumerable: true,
      });
    };
    expect(sinErroresEnteros([deUnaVez(), "falló"])).toStrictEqual([{ id: "7", falla }, "falló"]);
    expect(sinErroresEnteros(["%j", deUnaVez()])).toStrictEqual(["%j", { err: "DatabaseError 23505", id: "7" }]);
  });

  it.each<[string, unknown[]]>([
    ["solo texto", ["hola"]],
    ["texto con datos", ["hola %s %d", "a", 2]],
    ["un objeto sin texto", [{ migraciones: 3, ruta: null }]],
    ["err sin definir", [{ err: undefined }, "sin error"]],
    ["err sin definir y sin texto", [{ err: undefined }]],
    ["err en null", [{ err: null }, "sin error"]],
    ["err en null y sin texto", [{ err: null }]],
    ["un objeto con un código en una clave cualquiera", [{ error: { codigo: "x" } }, "con %s", "datos"]],
    ["datos del texto sin errores", ["con %j", { err: undefined, error: { codigo: "x" } }, ["texto", { codigo: "x" }]]],
    ["una lista sin errores", [{ fallas: [{ codigo: "x" }, "texto"] }, "falló"]],
    ["null", [null, "hola"]],
    ["undefined", [undefined]],
  ])("lo que no es un error se escribe igual: %s", (_, argumentos) => {
    const resultado = sinErroresEnteros(argumentos);
    expect(resultado).toStrictEqual(argumentos);
    // El mismo objeto, no una copia.
    expect(resultado[0]).toBe(argumentos[0]);
    for (const [i, dato] of argumentos.entries()) expect(resultado[i]).toBe(dato);
  });

  it("no cambia el objeto ni la lista que recibe", () => {
    const fallas = [error];
    const objeto = { err: error, fallas, msg: error.message };
    sinErroresEnteros([objeto, "falló"]);
    expect(objeto).toStrictEqual({ err: error, fallas: [error], msg: error.message });
    expect(fallas[0]).toBe(error);
    expect(objeto.err).toBe(error);
  });
});
