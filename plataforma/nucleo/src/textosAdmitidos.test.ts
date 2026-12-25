import { describe, expect, it } from "vitest";
import {
  aProblema,
  camposNoAdmitidos,
  MAXIMO_DE_TEXTOS_INFORMADOS,
  revisarEsquemaDeTextos,
  textoNoAdmitido,
} from "./index.ts";

const texto = { type: "string" };
const nulo = { type: "null" };
const esquema = {
  type: "object",
  properties: {
    nombre: texto,
    datos: { type: "object", properties: { acto: texto } },
    notas: { type: "array", items: texto },
    firmas: { type: "array", items: { type: "object", properties: { quien: texto } } },
  },
};
const NULO = "No puede contener el carácter nulo (U+0000)";
const SUELTO = "No puede contener un surrogate UTF-16 sin pareja";
const CLAVE_NULA = "La clave no puede contener el carácter nulo (U+0000)";
const objeto = (properties: Record<string, unknown>) => ({ type: "object", properties });
const campos = (valor: unknown, segun: unknown) => camposNoAdmitidos(valor, segun).map((e) => e.campo);

describe("textos que la base no admite", () => {
  it("REQ-PLA-003: nombra cada campo, también en objetos anidados y en listas", () => {
    const entrada = {
      nombre: "a\u0000",
      datos: { acto: "\udc00b" },
      notas: ["bien", "mal\u0000"],
      firmas: [{ quien: "bien" }, { quien: "mal\ud800" }],
    };
    expect(camposNoAdmitidos(entrada, esquema)).toEqual([
      { campo: "nombre", mensaje: NULO },
      { campo: "datos.acto", mensaje: SUELTO },
      { campo: "notas[1]", mensaje: NULO },
      { campo: "firmas[1].quien", mensaje: SUELTO },
    ]);
  });

  it("REQ-PLA-003: no marca un texto bien formado, un valor ausente ni lo que el esquema no declara", () => {
    expect(camposNoAdmitidos({ nombre: "Ñandú 🚂", datos: null, notas: [1, true], otra: "\u0000" }, esquema)).toEqual(
      [],
    );
    expect(camposNoAdmitidos(undefined, esquema)).toEqual([]);
    expect(camposNoAdmitidos({ nombre: "a\u0000" }, undefined)).toEqual([]);
    // Una propiedad del prototipo no es un campo recibido.
    expect(camposNoAdmitidos(Object.create({ nombre: "a\u0000" }), esquema)).toEqual([]);
  });

  it("REQ-PLA-003: un cuerpo que es solo un texto no nombra un campo vacío", () => {
    for (const entero of ["a\u0000", ["a\u0000"]]) {
      expect(camposNoAdmitidos(entero, esquema)).toEqual([]);
      expect(camposNoAdmitidos(entero, texto)).toEqual([]);
    }
    expect(campos(["bien", "a\u0000"], { type: "array", items: texto })).toEqual(["[1]"]);
  });

  it("REQ-PLA-003: una lista de un elemento donde no se pide una lista se mira como el elemento", () => {
    expect(campos({ nombre: ["a\u0000"], datos: [{ acto: "a\u0000" }] }, esquema)).toEqual(["nombre", "datos.acto"]);
    // Un solo nivel y un solo elemento, como la validación: lo demás responde 400.
    expect(campos({ nombre: [["a\u0000"]] }, esquema)).toEqual([]);
    expect(campos({ nombre: ["a\u0000", "b"] }, esquema)).toEqual([]);
    expect(campos({ notas: [["a\u0000"]] }, esquema)).toEqual(["notas[0]"]);
  });

  it("REQ-PLA-003: marca el texto aunque el esquema pida otro tipo, porque va antes de la validación", () => {
    const otros = objeto({ km: { type: "number" }, vigente: { const: true }, lista: { type: "array", items: texto } });
    const mal = "a\u0000";
    expect(campos({ km: mal, vigente: mal, lista: mal }, otros)).toEqual(["km", "vigente", "lista"]);
  });
});

describe("combinaciones del esquema", () => {
  const acto = objeto({ acto: texto });
  const NULABLE = ["oneOf", "anyOf", "allOf"] as const;

  it.each(NULABLE)("REQ-PLA-003: recorre las alternativas de %s y nombra cada campo una sola vez", (combinacion) => {
    const segun = objeto({
      suelto: { [combinacion]: [texto, nulo] },
      objeto: { [combinacion]: [acto, objeto({ acto: texto, nota: texto }), nulo] },
    });
    const mal = "a\u0000";
    expect(campos({ suelto: mal, objeto: { acto: mal, nota: mal } }, segun)).toEqual([
      "suelto",
      "objeto.acto",
      "objeto.nota",
    ]);
    expect(campos({ suelto: null, objeto: null }, segun)).toEqual([]);
  });

  it("REQ-PLA-003: suma lo de la combinación a lo que el esquema declara al lado, también anidada", () => {
    const segun = {
      ...objeto({ nombre: texto }),
      anyOf: [{ required: ["nombre"] }, { oneOf: [objeto({ alias: texto }), objeto({ apodo: texto })] }],
    };
    expect(campos({ nombre: "\u0000", alias: "\u0000", apodo: "\u0000" }, segun)).toEqual(["nombre", "alias", "apodo"]);
  });

  it("REQ-PLA-003: con varias alternativas mira tantos niveles de lista como la validación puede sacar", () => {
    // ajv, con `coerceTypes: "array"`, saca un nivel por alternativa: `[["x"]]` llega como `"x"` con dos.
    const segun = objeto({ dato: { anyOf: [{ type: "number" }, texto] } });
    expect(campos({ dato: [["a\u0000"]] }, segun)).toEqual(["dato"]);
    expect(campos({ dato: [[["a\u0000"]]] }, segun)).toEqual([]);
  });
});

describe("listas en una combinación", () => {
  const lista = { type: "array", items: texto };
  const MEZCLA = "combina una lista con algo que no lo es";

  // ajv, al probar la otra alternativa, saca un nivel de lista: `[["b","t"]]` llega entero al caso de uso, y a qué
  // profundidad queda el texto depende del orden. Se declara `type: ["array", "null"]`.
  it.each(["oneOf", "anyOf", "allOf"])("REQ-PLA-003: falla si %s mezcla una lista con otra cosa", (combinacion) => {
    for (const otra of [nulo, texto, { type: "number" }, objeto({ a: texto }), { type: ["string", "null"] }]) {
      for (const dato of [
        { [combinacion]: [otra, lista] },
        { [combinacion]: [lista, otra] },
        { [combinacion]: [{ anyOf: [otra] }, lista] },
      ]) {
        expect(() => revisarEsquemaDeTextos(objeto({ dato })), JSON.stringify(dato)).toThrow(MEZCLA);
      }
    }
    // También si la mezcla está en una clave que declaran dos alternativas.
    const enUnaClave = { [combinacion]: [objeto({ dato: lista }), objeto({ dato: texto })] };
    expect(() => revisarEsquemaDeTextos(enUnaClave)).toThrow(MEZCLA);
  });

  it("REQ-PLA-003: una lista que admite `null`, o que solo suma condiciones, se recorre entera", () => {
    const mal = "a\u0000";
    for (const dato of [
      { type: ["array", "null"], items: texto },
      { ...lista, anyOf: [{ minItems: 2 }, { maxItems: 1 }] },
      { allOf: [lista, { type: "array", items: { type: "string", maxLength: 9 } }] },
    ]) {
      expect(campos({ dato: ["b", mal] }, objeto({ dato }))).toEqual(["dato[1]"]);
      expect(campos({ dato: null }, objeto({ dato }))).toEqual([]);
    }
  });
});

describe("objetos cuyas claves son datos del usuario", () => {
  const formulario = objeto({ contenido: { type: "object", additionalProperties: texto } });

  it("REQ-PLA-001: nombra el campo por su posición, sin repetir la clave recibida", () => {
    const errores = camposNoAdmitidos({ contenido: { hora: "bien", "Rosa Razón": "a\u0000" } }, formulario);
    expect(errores).toEqual([{ campo: "contenido[clave 2]", mensaje: NULO }]);
    expect(camposNoAdmitidos({ Rosa: "a\ud800" }, { type: "object", additionalProperties: texto })).toEqual([
      { campo: "[clave 1]", mensaje: SUELTO },
    ]);
  });

  it("REQ-PLA-003: una clave con uno de esos caracteres también cuenta, aunque su valor no sea un texto", () => {
    const contenido = { "Rosa\u0000": "a\ud800", "\udc00": 1, bien: "bien" };
    expect(camposNoAdmitidos({ contenido }, formulario)).toEqual([
      { campo: "contenido[clave 1]", mensaje: CLAVE_NULA },
      { campo: "contenido[clave 1]", mensaje: SUELTO },
      { campo: "contenido[clave 2]", mensaje: "La clave no puede contener un surrogate UTF-16 sin pareja" },
    ]);
  });

  it("REQ-PLA-003: con claves declaradas y libres, cada una se mira con su esquema", () => {
    // La forma del valor de una capa (modulos/red-ferroviaria, `datosDeCapa`).
    const capa = {
      ...objeto({ clase: texto }),
      additionalProperties: { anyOf: [texto, { type: "number" }, nulo, objeto({ texto })] },
    };
    const mal = "a\u0000";
    expect(campos({ clase: mal, riel: { texto: mal }, durmiente: mal, balasto: 3 }, capa)).toEqual([
      "clase",
      "[clave 2].texto",
      "[clave 3]",
    ]);
    // Una clave que declara una alternativa puede ser libre en la otra: vale lo que diga cualquiera de las dos.
    const dos = { anyOf: [objeto({ dato: { type: "number" } }), { type: "object", additionalProperties: capa }] };
    expect(campos({ dato: { clase: mal } }, dos)).toEqual(["dato.clase"]);
  });
});

describe("esquema que el control no sabe recorrer", () => {
  it.each([
    ["$ref", { $ref: "#/$defs/persona" }],
    ["$defs", { type: "string", $defs: {} }],
    ["patternProperties", { type: "object", patternProperties: { "^x": texto } }],
    ["prefixItems", { type: "array", prefixItems: [texto], items: texto }],
    ["if", { ...objeto({ a: texto }), if: { required: ["a"] }, else: objeto({ b: texto }) }],
    ["not", { type: "string", not: { const: "x" } }],
    ["content", { content: { "application/json": { schema: texto } } }],
  ])("REQ-PLA-003: falla con un error que nombra el lugar y la palabra: %s", (palabra, dentro) => {
    const segun = objeto({ datos: { type: "array", items: objeto({ quien: dentro }) } });
    const mensaje = `esquema.properties.datos.items.properties.quien: usa \`${palabra}\``;
    expect(() => revisarEsquemaDeTextos(segun)).toThrow(mensaje);
    // Sin la revisión al arrancar tampoco pasa en silencio, aunque el pedido no traiga ese campo.
    expect(() => camposNoAdmitidos({}, segun)).toThrow(mensaje);
  });

  it.each([
    ["un objeto sin sus claves", { type: ["object", "null"] }, "no declara las claves del objeto"],
    [
      "una alternativa que es un objeto sin sus claves",
      { anyOf: [objeto({ a: texto }), { type: "object" }] },
      "anyOf[1]",
    ],
    ["claves libres sin forma", { ...objeto({ a: texto }), additionalProperties: true }, "additionalProperties"],
    ["una lista sin sus elementos", { type: "array" }, "no declara los elementos de la lista"],
    ["elementos sin forma", { type: "array", items: true }, "items"],
    ["una lista con un esquema por posición", { type: "array", items: [texto] }, "items"],
    ["un esquema vacío", {}, "no dice qué admite"],
    // Sin `type`, ajv admite cualquier forma: con claves declaradas pasa también una lista, y al revés.
    ["claves sin decir que es un objeto", { properties: { a: texto } }, "no dice qué admite"],
    ["elementos sin decir que es una lista", { maxLength: 5, items: texto }, "no dice qué admite"],
    ["una alternativa con claves y sin tipo", { anyOf: [texto, { properties: { a: texto } }] }, "anyOf[1]"],
    ["una alternativa vacía", { anyOf: [texto, { description: "lo que sea" }] }, "no dice qué admite"],
  ])("REQ-PLA-003: falla si el esquema admite algo sin declararlo: %s", (_caso, dentro, mensaje) => {
    expect(() => revisarEsquemaDeTextos(objeto({ dato: dentro }))).toThrow(mensaje);
  });

  it("REQ-PLA-003: un esquema que se contiene a sí mismo falla, no se cuelga", () => {
    const arbol: { type: string; properties: Record<string, unknown> } = objeto({ nombre: texto });
    arbol.properties.hijo = arbol;
    expect(() => revisarEsquemaDeTextos(arbol)).toThrow("se contiene a sí mismo");
    const combinado: { anyOf: unknown[] } = { anyOf: [texto] };
    combinado.anyOf.push(combinado);
    expect(() => revisarEsquemaDeTextos(combinado)).toThrow("se contiene a sí mismo");
  });

  it("REQ-PLA-003: acepta lo que no abre lugar a un texto sin mirar, y una ruta sin esquema", () => {
    const segun = {
      type: "object",
      description: "Un formulario",
      required: ["contenido"],
      additionalProperties: false,
      properties: {
        contenido: {
          type: "object",
          maxProperties: 60,
          propertyNames: { pattern: "^[a-z]+$", maxLength: 60 },
          additionalProperties: { type: "string", maxLength: 8000 },
        },
        dia: { type: ["string", "null"], pattern: "^\\d+$", format: "date", default: null },
        vacio: { type: "object", additionalProperties: false },
        clase: { enum: ["I", "II", null] },
        archivo: { type: "string", contentEncoding: "base64" },
        prohibida: false,
      },
    };
    expect(() => revisarEsquemaDeTextos(segun)).not.toThrow();
    expect(() => revisarEsquemaDeTextos(undefined)).not.toThrow();
  });
});

describe("costo", () => {
  it("REQ-PLA-003: informa hasta un máximo de campos y lo dice, aunque el cuerpo traiga muchos más", () => {
    const errores = camposNoAdmitidos({ notas: new Array(200_000).fill("\u0000") }, esquema);
    expect(errores).toHaveLength(MAXIMO_DE_TEXTOS_INFORMADOS);
    const error = textoNoAdmitido([...errores, ...errores]);
    expect(error.errores).toHaveLength(MAXIMO_DE_TEXTOS_INFORMADOS);
    expect(error.message).toMatch(/; puede haber más$/);
  });

  it("REQ-PLA-003: no baja por lo recibido más allá de lo que declara el esquema", () => {
    const profundo = (hoja: unknown, envolver: (dentro: unknown) => unknown) => {
      let valor = hoja;
      for (let i = 0; i < 200_000; i++) valor = envolver(valor);
      return valor;
    };
    const segun = objeto({
      nombre: texto,
      datos: objeto({ acto: texto }),
      notas: { type: "array", items: texto },
      libre: { type: "object", additionalProperties: { anyOf: [texto, objeto({ acto: texto })] } },
    });
    const listas = profundo("\u0000", (dentro) => [dentro]);
    const objetos = profundo("\u0000", (acto) => ({ acto }));
    for (const valor of [listas, objetos]) {
      expect(camposNoAdmitidos({ nombre: valor, datos: valor, notas: valor, libre: { x: valor } }, segun)).toEqual([]);
    }
  });
});

describe("error 422 texto-no-admitido", () => {
  it("REQ-PLA-001: lleva los campos y no el texto recibido", () => {
    const error = textoNoAdmitido(camposNoAdmitidos({ nombre: "Rosa Razón\u0000" }, esquema));
    expect(aProblema(error)).toEqual({
      type: "https://crm-ferroviario.ar/problemas/texto-no-admitido",
      title: "Un texto tiene un carácter que no se puede guardar",
      status: 422,
      detail: `nombre: ${NULO}`,
      codigo: "texto-no-admitido",
      errores: [{ campo: "nombre", mensaje: NULO }],
    });
  });
});
