// ADR 0021 (T1-288): `leerAnclajes()` compartido, con el esquema estricto y la detección de manipulación del almacén
// de anclas (puntos 1 y 3); la antigüedad y la lista vacía después del recorrido (punto 3); el proveedor perezoso en
// `verificarParaTerceros`, antes de la cola y del tope (puntos 5 y 6); el hueco en el registro de ancla y el registro
// de ancla más antiguo (punto 4). Contra PostgreSQL real; el almacén es un doble del puerto `FuenteDeAnclajes`.
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ACCIONES_DE_VERIFICACION_PARA_TERCEROS,
  ACTOR_DEL_ANCLA,
  type Anclaje,
  AnclajesNoDisponibles,
  anclajesAlDia,
  anclarCabeza,
  auditar,
  type FuenteDeAnclajes,
  GENESIS,
  type LecturaDeAnclajes,
  leerAnclajes,
  PERIODO_DE_ANCLAJE_MS,
  primerRegistroDeAncla,
  proveedorDeAnclajes,
  TOPE_DE_VERIFICACION_PARA_TERCEROS,
  type UsuarioQueVerifica,
  type VersionDeAnclajePublicado,
  verificarCadena,
  verificarParaTerceros,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: { cerrar(): Promise<void> }[] = [];

// Cada test cierra las bases que creó al terminar (T1-292: no agotar las conexiones del Postgres de CI).
let abiertasAntes = 0;
beforeEach(() => {
  abiertasAntes = abiertas.length;
});
afterEach(async () => {
  for (const abierta of abiertas.splice(abiertasAntes).reverse()) await abierta.cerrar();
});
afterAll(async () => {
  for (const abierta of abiertas.splice(0).reverse()) await abierta.cerrar();
});

type Db = Kysely<Record<string, never>>;

const DIA = PERIODO_DE_ANCLAJE_MS;
const HUELLA_A = "a".repeat(64);
const HUELLA_B = "b".repeat(64);
const AHORA = new Date("2026-12-15T12:00:00Z");
const hace = (ms: number, desde = AHORA) => new Date(desde.getTime() - ms);

// --- El doble del almacén de anclas -----------------------------------------------------------------------------

type Objeto = {
  clave: string;
  version?: string;
  contenido?: string;
  modificado?: Date;
  marcaDeBorrado?: boolean;
};

/** Un objeto canónico `{ secuencia, huella }` en `auditoria/anclas/<secuencia>.json`. */
const objeto = (secuencia: number, huella: string, modificado = AHORA): Objeto => ({
  clave: `auditoria/anclas/${secuencia}.json`,
  contenido: JSON.stringify({ secuencia, huella }),
  modificado,
});

/** Un doble del puerto que cuenta sus llamadas y puede fallar. Los objetos se pueden cambiar entre llamadas. */
function fuenteDe(objetos: Objeto[]) {
  const estado = {
    objetos,
    listados: 0,
    leidos: [] as string[],
    senales: [] as (AbortSignal | undefined)[],
    fallarAlListar: null as Error | null,
    fallarAlLeer: null as Error | null,
  };
  let n = 0;
  const conVersion = () =>
    estado.objetos.map((o) => ({ ...o, version: o.version ?? `v${++n}`, modificado: o.modificado ?? AHORA }));
  let listados: (Objeto & { version: string; modificado: Date })[] = [];
  const fuente: FuenteDeAnclajes = {
    async listar(opciones) {
      estado.listados++;
      estado.senales.push(opciones?.signal);
      if (estado.fallarAlListar) throw estado.fallarAlListar;
      listados = conVersion();
      return listados.map(
        (o): VersionDeAnclajePublicado => ({
          clave: o.clave,
          version: o.version,
          marcaDeBorrado: o.marcaDeBorrado ?? false,
          modificado: o.modificado,
        }),
      );
    },
    async leer({ clave, version }, opciones) {
      estado.leidos.push(`${clave}@${version}`);
      estado.senales.push(opciones?.signal);
      if (estado.fallarAlLeer) throw estado.fallarAlLeer;
      const encontrado = listados.find((o) => o.clave === clave && o.version === version);
      if (!encontrado || encontrado.contenido === undefined) throw new Error(`no existe ${clave}@${version}`);
      return { contenido: new TextEncoder().encode(encontrado.contenido) };
    },
  };
  return { fuente, estado };
}

async function rechazo(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba un rechazo");
}

async function causaDe(objetos: Objeto[]) {
  const error = await rechazo(leerAnclajes(fuenteDe(objetos).fuente));
  expect(error).toBeInstanceOf(AnclajesNoDisponibles);
  return (error as AnclajesNoDisponibles).causa;
}

/** Objetos que no cumplen el esquema estricto (ADR 0021, punto 3), todos en la clave canónica de la secuencia 3. */
const FUERA_DE_ESQUEMA: [string, string][] = [
  ["propiedad extra", JSON.stringify({ secuencia: 3, huella: HUELLA_A, fecha: "2026-12-15" })],
  ["sin huella", JSON.stringify({ secuencia: 3 })],
  ["secuencia como texto", JSON.stringify({ secuencia: "3", huella: HUELLA_A })],
  ["secuencia decimal", JSON.stringify({ secuencia: 3.5, huella: HUELLA_A })],
  ["secuencia negativa", JSON.stringify({ secuencia: -3, huella: HUELLA_A })],
  ["huella como número", JSON.stringify({ secuencia: 3, huella: 1 })],
  ["huella corta", JSON.stringify({ secuencia: 3, huella: "a".repeat(63) })],
  ["huella en mayúsculas", JSON.stringify({ secuencia: 3, huella: "A".repeat(64) })],
  ["huella no hex", JSON.stringify({ secuencia: 3, huella: "g".repeat(64) })],
  ["un arreglo", JSON.stringify([3, HUELLA_A])],
  ["null", "null"],
  ["JSON inválido", "{ secuencia: 3"],
];

/** Claves del prefijo que no son canónicas (ADR 0021, punto 1): no se ignoran ni se normalizan. */
const NO_CANONICAS = [
  "auditoria/anclas/007.json",
  "auditoria/anclas/7.JSON",
  "auditoria/anclas/7.json.bak",
  "auditoria/anclas/+7.json",
  "auditoria/anclas/-7.json",
  "auditoria/anclas/sub/7.json",
  "auditoria/anclas/7",
  "auditoria/anclas/9007199254740993.json",
];

describe("leerAnclajes: la lectura por versiones (ADR 0021, punto 1)", () => {
  it("REQ-PLA-003: devuelve los anclajes ordenados por secuencia y el LastModified del de mayor secuencia, leyendo cada versión por su VersionId", async () => {
    const { fuente, estado } = fuenteDe([objeto(7, HUELLA_B, hace(DIA)), objeto(3, HUELLA_A, hace(2 * DIA))]);
    const plazo = new AbortController();
    const lectura = await leerAnclajes(fuente, { signal: plazo.signal });
    expect(lectura).toEqual({
      anclajes: [
        { secuencia: 3, huella: HUELLA_A },
        { secuencia: 7, huella: HUELLA_B },
      ],
      ultimaModificacion: hace(DIA),
    });
    expect(estado.leidos.sort()).toEqual(["auditoria/anclas/3.json@v2", "auditoria/anclas/7.json@v1"]);
    // El plazo de la composición llega a cada pedido al almacén.
    expect(estado.senales.every((s) => s === plazo.signal)).toBe(true);
  });

  it("REQ-PLA-003: un objeto reciente con secuencia menor no refresca el LastModified: cuenta el del anclaje de mayor secuencia", async () => {
    const { fuente } = fuenteDe([objeto(9, HUELLA_B, hace(5 * DIA)), objeto(2, HUELLA_A, AHORA)]);
    expect((await leerAnclajes(fuente)).ultimaModificacion).toEqual(hace(5 * DIA));
  });

  it("REQ-PLA-003: con el prefijo vacío devuelve la lista vacía y LastModified null, sin lanzar", async () => {
    expect(await leerAnclajes(fuenteDe([]).fuente)).toEqual({ anclajes: [], ultimaModificacion: null });
  });

  it("REQ-PLA-003: esquema estricto: otra propiedad, otro tipo, una huella que no es SHA-256 en hex minúsculas o un JSON inválido lanzan anclajes no disponibles", async () => {
    for (const [caso, contenido] of FUERA_DE_ESQUEMA) {
      const causa = await causaDe([objeto(1, HUELLA_A), { clave: "auditoria/anclas/3.json", contenido }]);
      expect(causa, caso).toBe("esquema");
    }
  });

  // T1-308: `JSON.parse` normaliza estas formas al mismo valor que el cuerpo canónico; el esquema estricto mira los
  // bytes, no solo el valor.
  const NO_CANONICOS: [string, string][] = [
    ["secuencia -0", `{"secuencia":-0,"huella":"${HUELLA_A}"}`],
    ["secuencia 7.0", `{"secuencia":7.0,"huella":"${HUELLA_A}"}`],
    ["secuencia 7e0", `{"secuencia":7e0,"huella":"${HUELLA_A}"}`],
    ["clave repetida", `{"secuencia":7,"secuencia":7,"huella":"${HUELLA_A}"}`],
  ];
  for (const [caso, contenido] of NO_CANONICOS) {
    it(`REQ-PLA-003: esquema estricto de verdad: ${caso} lanza anclajes no disponibles por esquema`, async () => {
      const clave = caso === "secuencia -0" ? "auditoria/anclas/0.json" : "auditoria/anclas/7.json";
      expect(await causaDe([{ clave, contenido }])).toBe("esquema");
    });
  }

  it("REQ-PLA-003: esquema estricto de verdad: el cuerpo exacto que escribe publicar de @crm/archivos pasa", async () => {
    // `publicar` arma `{ secuencia, huella }` y lo escribe con `JSON.stringify(ancla)` (plataforma/archivos, anclas.ts).
    const contenido = `{"secuencia":7,"huella":"${HUELLA_A}"}`;
    expect(contenido).toBe(JSON.stringify({ secuencia: 7, huella: HUELLA_A }));
    const { fuente } = fuenteDe([{ clave: "auditoria/anclas/7.json", contenido }]);
    expect((await leerAnclajes(fuente)).anclajes).toEqual([{ secuencia: 7, huella: HUELLA_A }]);
    const cero = fuenteDe([{ clave: "auditoria/anclas/0.json", contenido: `{"secuencia":0,"huella":"${HUELLA_A}"}` }]);
    expect((await leerAnclajes(cero.fuente)).anclajes).toEqual([{ secuencia: 0, huella: HUELLA_A }]);
  });

  it("REQ-PLA-003: una secuencia del contenido distinta de la de la clave es manipulación", async () => {
    const causa = await causaDe([
      { clave: "auditoria/anclas/3.json", contenido: JSON.stringify({ secuencia: 4, huella: HUELLA_A }) },
    ]);
    expect(causa).toBe("manipulacion");
  });

  it("REQ-PLA-003: una marca de borrado bajo el prefijo es manipulación, sin leer ningún contenido", async () => {
    const { fuente, estado } = fuenteDe([
      objeto(1, HUELLA_A),
      { clave: "auditoria/anclas/2.json", marcaDeBorrado: true },
    ]);
    const error = await rechazo(leerAnclajes(fuente));
    expect(error).toMatchObject({ causa: "manipulacion" });
    expect(estado.leidos).toEqual([]);
  });

  it("REQ-PLA-003: una segunda versión de una clave es manipulación, con otra huella y también con la misma huella", async () => {
    for (const segunda of [HUELLA_B, HUELLA_A]) {
      const causa = await causaDe([objeto(5, HUELLA_A, hace(3 * DIA)), objeto(5, segunda, AHORA)]);
      expect(causa, segunda).toBe("manipulacion");
    }
  });

  it("REQ-PLA-003: una clave no canónica bajo el prefijo es manipulación, sola o junto a la canónica de la misma secuencia", async () => {
    for (const clave of NO_CANONICAS) {
      const contenido = JSON.stringify({ secuencia: 7, huella: HUELLA_A });
      expect(await causaDe([{ clave, contenido }]), clave).toBe("manipulacion");
      expect(await causaDe([objeto(7, HUELLA_A, hace(3 * DIA)), { clave, contenido }]), clave).toBe("manipulacion");
    }
  });

  it("REQ-PLA-003: dos claves para la misma secuencia (7.json y 007.json, en cualquier orden) son manipulación", async () => {
    const otra = { clave: "auditoria/anclas/007.json", contenido: JSON.stringify({ secuencia: 7, huella: HUELLA_A }) };
    expect(await causaDe([objeto(7, HUELLA_A), otra])).toBe("manipulacion");
    expect(await causaDe([otra, objeto(7, HUELLA_A)])).toBe("manipulacion");
  });

  it("REQ-PLA-003: si el almacén falla al listar o al leer, lanza anclajes no disponibles con la causa del almacén", async () => {
    const listar = fuenteDe([objeto(1, HUELLA_A)]);
    listar.estado.fallarAlListar = new Error("S3 no responde");
    expect(await rechazo(leerAnclajes(listar.fuente))).toMatchObject({ causa: "almacen" });
    const leer = fuenteDe([objeto(1, HUELLA_A)]);
    leer.estado.fallarAlLeer = new Error("plazo de S3 vencido");
    expect(await rechazo(leerAnclajes(leer.fuente))).toMatchObject({ causa: "almacen" });
  });
});

// T1-326 (ADR 0021, punto 1): el listado de `@crm/archivos` marca el tope de páginas con `codigo = "anclas-excedidas"`
// en un `Error` común (T1-325). Un prefijo inundado de versiones, o un servidor que inventa marcadores, es
// manipulación del bucket, no una caída del almacén. Se reconoce por la marca, no por la clase.
describe("leerAnclajes: el tope de páginas del listado es manipulación (T1-326)", () => {
  const conCodigo = (codigo: unknown, base: Error = new Error("tope de páginas del listado de anclas")) =>
    Object.assign(base, { codigo });

  it("REQ-PLA-003: un listar que lanza el error con código anclas-excedidas da anclajes no disponibles por manipulación, con el error original en cause", async () => {
    const { fuente, estado } = fuenteDe([objeto(1, HUELLA_A)]);
    const original = conCodigo("anclas-excedidas");
    estado.fallarAlListar = original;
    const error = await rechazo(leerAnclajes(fuente));
    expect(error).toBeInstanceOf(AnclajesNoDisponibles);
    expect((error as AnclajesNoDisponibles).causa).toBe("manipulacion");
    expect((error as AnclajesNoDisponibles).cause).toBe(original);
    expect(estado.leidos).toEqual([]);
  });

  it("REQ-PLA-003: el código se reconoce por la marca y no por la clase: una subclase de Error con esa marca también es manipulación", async () => {
    class OtroError extends Error {}
    const { fuente, estado } = fuenteDe([objeto(1, HUELLA_A)]);
    estado.fallarAlListar = conCodigo("anclas-excedidas", new OtroError("tope"));
    expect(await rechazo(leerAnclajes(fuente))).toMatchObject({ causa: "manipulacion" });
  });

  it("REQ-PLA-003: un error cualquiera al listar, o uno con otro código, sigue siendo una falla del almacén", async () => {
    const otros: [string, Error][] = [
      ["sin código", new Error("S3 no responde")],
      ["otro código", conCodigo("almacen-caido")],
      ["el código en el mensaje", new Error("anclas-excedidas")],
      ["código en mayúsculas", conCodigo("ANCLAS-EXCEDIDAS")],
      ["código no texto", conCodigo(1)],
    ];
    for (const [caso, original] of otros) {
      const { fuente, estado } = fuenteDe([objeto(1, HUELLA_A)]);
      estado.fallarAlListar = original;
      const error = await rechazo(leerAnclajes(fuente));
      expect(error, caso).toBeInstanceOf(AnclajesNoDisponibles);
      expect((error as AnclajesNoDisponibles).causa, caso).toBe("almacen");
      expect((error as AnclajesNoDisponibles).cause, caso).toBe(original);
    }
  });

  it("REQ-PLA-003: un leer que lanza el error con código anclas-excedidas sigue siendo una falla del almacén (el tope es del listado)", async () => {
    const { fuente, estado } = fuenteDe([objeto(1, HUELLA_A)]);
    estado.fallarAlLeer = conCodigo("anclas-excedidas");
    expect(await rechazo(leerAnclajes(fuente))).toMatchObject({ causa: "almacen" });
  });
});

describe("anclajesAlDia: después del recorrido (ADR 0021, punto 3)", () => {
  const lectura = (ultimaModificacion: Date | null, anclajes: Anclaje[] = [{ secuencia: 1, huella: HUELLA_A }]) => ({
    anclajes,
    ultimaModificacion,
  });

  it("REQ-PLA-003: la lista vacía no alcanza para afirmar íntegra", () => {
    expect(anclajesAlDia({ anclajes: [], ultimaModificacion: null }, AHORA)).toBe("sin-anclajes");
  });

  it("REQ-PLA-003: el anclaje de mayor secuencia vence a más de dos períodos de anclaje", () => {
    expect(anclajesAlDia(lectura(AHORA), AHORA)).toBeNull();
    expect(anclajesAlDia(lectura(hace(2 * DIA)), AHORA)).toBeNull();
    expect(anclajesAlDia(lectura(hace(2 * DIA + 1)), AHORA)).toBe("anclajes-vencidos");
    expect(anclajesAlDia(lectura(null), AHORA)).toBe("anclajes-vencidos");
  });
});

describe("proveedorDeAnclajes: las cachés (ADR 0021, punto 6)", () => {
  const lecturaBuena: LecturaDeAnclajes = { anclajes: [{ secuencia: 1, huella: HUELLA_A }], ultimaModificacion: AHORA };

  /** Un `leer` que cuenta sus llamadas y responde lo que diga `respuestas`, en orden (un Error se lanza). */
  function leerCon(respuestas: (LecturaDeAnclajes | Error)[]) {
    const llamadas = { n: 0 };
    const leer = async () => {
      const respuesta = respuestas[Math.min(llamadas.n++, respuestas.length - 1)];
      if (respuesta instanceof Error) throw respuesta;
      return respuesta as LecturaDeAnclajes;
    };
    return { leer, llamadas };
  }

  it("REQ-PLA-003: la caché negativa no vuelve a llamar al puerto dentro de su plazo y sí después", async () => {
    let reloj = 0;
    const falla = new Error("S3 no responde");
    const { leer, llamadas } = leerCon([falla, falla, lecturaBuena]);
    const proveedor = proveedorDeAnclajes(leer, { cacheNegativaMs: 5_000, reloj: () => reloj });
    await expect(proveedor()).rejects.toBe(falla);
    reloj = 4_999;
    await expect(proveedor()).rejects.toBe(falla);
    expect(llamadas.n).toBe(1);
    reloj = 5_000;
    await expect(proveedor()).rejects.toBe(falla);
    expect(llamadas.n).toBe(2);
    reloj = 10_000;
    expect(await proveedor()).toBe(lecturaBuena);
    expect(llamadas.n).toBe(3);
  });

  it("REQ-PLA-003: la caché positiva reusa la lectura dentro de su plazo, vuelve a leer al vencer y la descarta tras un error", async () => {
    let reloj = 0;
    const otraLectura: LecturaDeAnclajes = { anclajes: [], ultimaModificacion: null };
    const { leer, llamadas } = leerCon([lecturaBuena, new Error("S3 no responde"), otraLectura]);
    const proveedor = proveedorDeAnclajes(leer, { cachePositivaMs: 1_000, cacheNegativaMs: 100, reloj: () => reloj });
    expect(await proveedor()).toBe(lecturaBuena);
    reloj = 999;
    expect(await proveedor()).toBe(lecturaBuena);
    expect(llamadas.n).toBe(1);
    // Vencida, vuelve a leer; la lectura falla y no se devuelve la vieja.
    reloj = 1_000;
    await expect(proveedor()).rejects.toThrow("S3 no responde");
    expect(llamadas.n).toBe(2);
    // Pasada la caché negativa, lee de nuevo: la lectura anterior se descartó con el error.
    reloj = 1_100;
    expect(await proveedor()).toBe(otraLectura);
    expect(llamadas.n).toBe(3);
  });

  it("REQ-PLA-003: lecturas pedidas a la vez comparten la que está en curso", async () => {
    const { leer, llamadas } = leerCon([lecturaBuena]);
    const proveedor = proveedorDeAnclajes(leer, { cachePositivaMs: 0 });
    const [a, b] = await Promise.all([proveedor(), proveedor()]);
    expect(a).toBe(lecturaBuena);
    expect(b).toBe(lecturaBuena);
    expect(llamadas.n).toBe(1);
  });

  it("REQ-PLA-003: la caché positiva no supera el período de anclaje y los plazos inválidos lanzan", () => {
    const { leer } = leerCon([lecturaBuena]);
    expect(() => proveedorDeAnclajes(leer, { cachePositivaMs: PERIODO_DE_ANCLAJE_MS + 1 })).toThrow(/cachePositivaMs/);
    expect(() => proveedorDeAnclajes(leer, { cacheNegativaMs: -1 })).toThrow(/cacheNegativaMs/);
    expect(() => proveedorDeAnclajes(leer, { cacheNegativaMs: Number.NaN })).toThrow(/cacheNegativaMs/);
  });

  // T1-308: con la #315, un `leer` que lanzaba síncrono dejaba `enCurso` con la promesa rechazada para siempre (el
  // `finally` corría antes de guardarla): vencida la caché negativa, cada llamada devolvía esa rechazada sin leer.
  it("REQ-PLA-003: un leer que lanza síncrono no envenena el proveedor: dentro de la caché negativa relanza la misma falla y vencida vuelve a leer", async () => {
    let reloj = 0;
    const falla = new Error("el cliente de S3 no se pudo armar");
    const llamadas = { n: 0 };
    const leer = (): Promise<LecturaDeAnclajes> => {
      llamadas.n++;
      if (llamadas.n === 1) throw falla;
      return Promise.resolve(lecturaBuena);
    };
    const proveedor = proveedorDeAnclajes(leer, { cacheNegativaMs: 5_000, reloj: () => reloj });
    await expect(proveedor()).rejects.toBe(falla);
    reloj = 4_999;
    await expect(proveedor()).rejects.toBe(falla);
    expect(llamadas.n).toBe(1);
    reloj = 5_001;
    expect(await proveedor()).toBe(lecturaBuena);
    expect(llamadas.n).toBe(2);
  });

  // T1-308 (revisión de la #341): un `leer` que nunca se resolvía (sin signal o con un cliente que no la respeta)
  // dejaba `enCurso` colgada para siempre y todos los pedidos esperaban sin 503 y sin volver a leer.
  it("REQ-PLA-003: un leer que nunca se resuelve no cuelga el proveedor: vencido su plazo propio da anclajes no disponibles (almacén), se recuerda en la caché negativa y vencida vuelve a leer", async () => {
    let reloj = 0;
    const llamadas = { n: 0 };
    const leer = (): Promise<LecturaDeAnclajes> => {
      llamadas.n++;
      return llamadas.n === 1 ? new Promise<LecturaDeAnclajes>(() => {}) : Promise.resolve(lecturaBuena);
    };
    const proveedor = proveedorDeAnclajes(leer, { plazoMs: 20, cacheNegativaMs: 5_000, reloj: () => reloj });
    /** Falla rápido si el proveedor sigue colgado, en lugar de esperar el timeout del test. */
    const antesDeUnSegundo = <T>(promesa: Promise<T>) =>
      Promise.race([
        promesa,
        new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error("el proveedor quedó colgado")), 1_000)),
      ]);
    const primera = await rechazo(antesDeUnSegundo(proveedor()));
    expect(primera).toBeInstanceOf(AnclajesNoDisponibles);
    expect((primera as AnclajesNoDisponibles).causa).toBe("almacen");
    // Un pedido simultáneo a la lectura colgada tampoco espera para siempre.
    reloj = 4_999;
    await expect(antesDeUnSegundo(proveedor())).rejects.toBe(primera);
    expect(llamadas.n).toBe(1);
    reloj = 5_001;
    expect(await antesDeUnSegundo(proveedor())).toBe(lecturaBuena);
    expect(llamadas.n).toBe(2);
  });

  // T1-343 (revisión de la #341): al vencer el plazo, el proveedor rechazaba pero la lectura de S3 seguía corriendo
  // porque `leer` no recibía ninguna señal que la cortara.
  it("REQ-PLA-003: vencido su plazo propio, el proveedor aborta la señal que le pasó a leer y rechaza con anclajes no disponibles (almacén)", async () => {
    const recibidas: AbortSignal[] = [];
    const leer = (signal: AbortSignal) => {
      recibidas.push(signal);
      return new Promise<LecturaDeAnclajes>(() => {});
    };
    const proveedor = proveedorDeAnclajes(leer, { plazoMs: 20 });
    const error = await rechazo(proveedor());
    expect(error).toBeInstanceOf(AnclajesNoDisponibles);
    expect((error as AnclajesNoDisponibles).causa).toBe("almacen");
    expect(recibidas).toHaveLength(1);
    const [senal] = recibidas as [AbortSignal];
    expect(senal.aborted).toBe(true);
    // El motivo de la señal es la misma falla con la que rechaza el proveedor: el cliente S3 la ve en su log.
    expect(senal.reason).toBe(error);
  });

  it("REQ-PLA-003: dos pedidos a la vez comparten una sola lectura con una sola señal, y vencido el plazo ambos fallan igual", async () => {
    const recibidas: AbortSignal[] = [];
    const leer = (signal: AbortSignal) => {
      recibidas.push(signal);
      return new Promise<LecturaDeAnclajes>(() => {});
    };
    const proveedor = proveedorDeAnclajes(leer, { plazoMs: 20 });
    const [a, b] = await Promise.all([rechazo(proveedor()), rechazo(proveedor())]);
    expect(recibidas).toHaveLength(1);
    expect(recibidas[0]?.aborted).toBe(true);
    expect(a).toBeInstanceOf(AnclajesNoDisponibles);
    expect(b).toBe(a);
  });

  it("REQ-PLA-003: una lectura que termina a tiempo no ve su señal abortada, ni después de vencido el plazo", async () => {
    const recibidas: AbortSignal[] = [];
    const leer = async (signal: AbortSignal) => {
      recibidas.push(signal);
      return lecturaBuena;
    };
    const proveedor = proveedorDeAnclajes(leer, { plazoMs: 20 });
    expect(await proveedor()).toBe(lecturaBuena);
    await new Promise((resolver) => setTimeout(resolver, 40));
    expect(recibidas).toHaveLength(1);
    expect(recibidas[0]?.aborted).toBe(false);
  });

  it("REQ-PLA-003: lo que leer entregue después de abortada su señal se ignora y la caché negativa no cambia", async () => {
    let reloj = 0;
    let entregar: (lectura: LecturaDeAnclajes) => void = () => {};
    const llamadas = { n: 0 };
    const leer = (_signal: AbortSignal) => {
      llamadas.n++;
      return new Promise<LecturaDeAnclajes>((resolver) => {
        entregar = resolver;
      });
    };
    const proveedor = proveedorDeAnclajes(leer, { plazoMs: 20, cacheNegativaMs: 5_000, reloj: () => reloj });
    const primera = await rechazo(proveedor());
    entregar(lecturaBuena);
    await new Promise((resolver) => setTimeout(resolver, 0));
    reloj = 4_999;
    await expect(proveedor()).rejects.toBe(primera);
    expect(llamadas.n).toBe(1);
  });

  it("REQ-PLA-003: el plazo propio del proveedor es un número de milisegundos positivo y no mayor que el período", () => {
    const { leer } = leerCon([lecturaBuena]);
    expect(() => proveedorDeAnclajes(leer, { plazoMs: 0 })).toThrow(/plazoMs/);
    expect(() => proveedorDeAnclajes(leer, { plazoMs: Number.POSITIVE_INFINITY })).toThrow(/plazoMs/);
    expect(() => proveedorDeAnclajes(leer, { plazoMs: PERIODO_DE_ANCLAJE_MS + 1 })).toThrow(/plazoMs/);
  });
});

// --- verificarParaTerceros con el proveedor perezoso -----------------------------------------------------------

/** Base efímera migrada con `contenidos` registros, y un pool propio como `crm_app` cuyas conexiones se cuentan. */
async function baseConCadena(contenidos = 4) {
  const base = await crearBaseDePrueba();
  abiertas.push(base);
  await base.migrar([{ esquema: "auditoria", carpeta }]);
  for (let i = 0; i < contenidos; i++) {
    await auditar(base.dbApp, {
      actor: "usuario:ana",
      accion: "modificar",
      recurso: "sucesos.suceso/S-1",
      antes: null,
      despues: { estado: `paso ${i}`, ramal: "C", km: 101 },
    });
  }
  const pool = crearPool({ url: base.urlApp, max: 10 });
  const db: Db = crearDb(pool);
  abiertas.push({ cerrar: () => db.destroy() });
  /** Conexiones del pool prestadas ahora mismo. */
  const tomadas = () => pool.totalCount - pool.idleCount;
  return { base, db, tomadas };
}

let siguiente = 0;
const usuario = (roles: readonly string[] = ["cnrt"], empresa = "cnrt"): UsuarioQueVerifica => ({
  id: `a-${process.pid}-${++siguiente}`,
  empresa,
  roles,
});
const actorDe = (u: UsuarioQueVerifica) => `usuario:${u.id}`;

async function registrosDe(base: BaseDePrueba, actor: string) {
  const { rows } = await base.pool.query<{ accion: string; despues: unknown }>(
    "select accion, despues from auditoria.registro where actor = $1 order by secuencia",
    [actor],
  );
  return rows;
}

async function huellaDe(base: BaseDePrueba, secuencia: number) {
  const { rows } = await base.pool.query<{ huella: string }>(
    "select huella from auditoria.registro where secuencia = $1",
    [secuencia],
  );
  const huella = rows[0]?.huella;
  if (!huella) throw new Error(`falta el registro ${secuencia}`);
  return huella;
}

/** Altera el contenido del registro 2 saltando los triggers, como el dueño de las tablas. */
async function romperLaCadena(base: BaseDePrueba) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(`update auditoria.registro set despues = '{"estado":"tapado"}'::jsonb where secuencia = 2`);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

/** Un proveedor sobre el doble, sin caché, que cuenta cuántas veces se lo llamó. */
function proveedorSobre(objetos: Objeto[]) {
  const { fuente, estado } = fuenteDe(objetos);
  const llamadas = { n: 0 };
  const anclajes = () => {
    llamadas.n++;
    return leerAnclajes(fuente);
  };
  return { anclajes, llamadas, estado };
}

/** Un proveedor que siempre falla, como el almacén caído. */
function proveedorQueFalla() {
  const llamadas = { n: 0 };
  const anclajes = async (): Promise<LecturaDeAnclajes> => {
    llamadas.n++;
    throw new AnclajesNoDisponibles("almacen", "S3 no responde");
  };
  return { anclajes, llamadas };
}

const reloj = () => AHORA;

/**
 * Un proveedor al día que no contrasta ningún registro: solo el anclaje del génesis, publicado ahora (T1-308: el
 * proveedor es obligatorio; donde antes no se pasaban anclajes, la cadena íntegra sigue dando `integra`).
 */
const alDiaSinCompararNingunRegistro = async (): Promise<LecturaDeAnclajes> => ({
  anclajes: [{ secuencia: 0, huella: GENESIS }],
  ultimaModificacion: new Date(),
});
const ANCLAJES_NO_DISPONIBLES = { estado: 503, codigo: "anclajes-no-disponibles" };

describe("verificarParaTerceros: anclajes no disponibles antes del recorrido (ADR 0021, puntos 3 y 5)", () => {
  let base: BaseDePrueba;
  let db: Db;
  let objetosBuenos: (secuencia?: number) => Promise<Objeto[]>;
  beforeAll(async () => {
    ({ base, db } = await baseConCadena(4));
    objetosBuenos = async (secuencia = 2) => [objeto(secuencia, await huellaDe(base, secuencia))];
  });

  it("REQ-PLA-003: con un anclaje fuera del esquema estricto da el 503 de anclajes no disponibles (no un error sin código), sin registro y sin contar", async () => {
    const quien = usuario();
    const casos: [string, string][] = [
      ...FUERA_DE_ESQUEMA,
      ["secuencia distinta de la de la clave", JSON.stringify({ secuencia: 4, huella: await huellaDe(base, 3) })],
    ];
    for (const [caso, contenido] of casos) {
      const { anclajes } = proveedorSobre([
        ...(await objetosBuenos()),
        { clave: "auditoria/anclas/3.json", contenido },
      ]);
      const error = await rechazo(verificarParaTerceros(db, quien, {}, { anclajes, ahora: reloj }));
      expect(error, caso).toBeInstanceOf(ErrorDeDominio);
      expect(error, caso).toMatchObject(ANCLAJES_NO_DISPONIBLES);
      // La causa no sale en el mensaje público.
      expect((error as Error).message).not.toMatch(/esquema|secuencia|huella|auditoria\/anclas/);
    }
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: un proveedor que devuelve un anclaje mal formado también da 503, nunca un 500", async () => {
    const quien = usuario();
    const anclajes = async (): Promise<LecturaDeAnclajes> => ({
      anclajes: [{ secuencia: 1, huella: "no-es-una-huella" }],
      ultimaModificacion: AHORA,
    });
    await expect(verificarParaTerceros(db, quien, {}, { anclajes, ahora: reloj })).rejects.toMatchObject(
      ANCLAJES_NO_DISPONIBLES,
    );
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: una manipulación del almacén nunca da íntegra: marca de borrado, secuencia que no coincide, segunda versión (otra huella o la misma), clave no canónica y dos claves por secuencia", async () => {
    const quien = usuario();
    const h2 = await huellaDe(base, 2);
    const h3 = await huellaDe(base, 3);
    const manipulaciones: [string, Objeto[]][] = [
      ["marca de borrado", [objeto(2, h2), { clave: "auditoria/anclas/3.json", marcaDeBorrado: true }]],
      [
        "secuencia que no coincide",
        [{ clave: "auditoria/anclas/3.json", contenido: JSON.stringify({ secuencia: 2, huella: h2 }) }],
      ],
      ["segunda versión con otra huella", [objeto(3, h3, hace(3 * DIA)), objeto(3, HUELLA_B)]],
      ["segunda versión con la misma huella", [objeto(3, h3, hace(3 * DIA)), objeto(3, h3)]],
      [
        "clave no canónica sola",
        [{ clave: "auditoria/anclas/003.json", contenido: JSON.stringify({ secuencia: 3, huella: h3 }) }],
      ],
      [
        "clave no canónica junto a la canónica",
        [
          objeto(3, h3, hace(3 * DIA)),
          { clave: "auditoria/anclas/003.json", contenido: JSON.stringify({ secuencia: 3, huella: h3 }) },
        ],
      ],
    ];
    for (const [caso, objetos] of manipulaciones) {
      const { anclajes } = proveedorSobre(objetos);
      const error = await rechazo(verificarParaTerceros(db, quien, {}, { anclajes, ahora: reloj }));
      expect(error, caso).toMatchObject(ANCLAJES_NO_DISPONIBLES);
    }
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: con los anclajes al día y la cadena íntegra responde íntegra, con su resultado registrado", async () => {
    const quien = usuario();
    const { anclajes, llamadas } = proveedorSobre(await objetosBuenos());
    expect(await verificarParaTerceros(db, quien, { hasta: 4 }, { anclajes, ahora: reloj })).toEqual({
      estado: "integra",
      hasta: 4,
      // El anclaje en 2 de `objetosBuenos()`, contrastado dentro de `hasta` (T1-291).
      ultimoAnclajeContrastado: 2,
    });
    expect(llamadas.n).toBe(1);
    const { iniciada, aceptada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    expect((await registrosDe(base, actorDe(quien))).map((r) => r.accion)).toEqual([iniciada, aceptada]);
  });

  it("REQ-PLA-003: el proveedor se llama sin ninguna conexión tomada", async () => {
    const { db: dbPropia, tomadas } = await baseConCadena(2);
    // Una verificación antes, así el pool ya tiene conexiones ociosas: tomadas tiene que dar 0, no solo «ninguna creada».
    await verificarParaTerceros(dbPropia, usuario(), {}, { anclajes: alDiaSinCompararNingunRegistro });
    const vistas: number[] = [];
    const anclajes = async (): Promise<LecturaDeAnclajes> => {
      vistas.push(tomadas());
      return { anclajes: [], ultimaModificacion: null };
    };
    await expect(verificarParaTerceros(dbPropia, usuario(), {}, { anclajes, ahora: reloj })).rejects.toMatchObject(
      ANCLAJES_NO_DISPONIBLES,
    );
    expect(vistas).toEqual([0]);
  });
});

describe("verificarParaTerceros: la antigüedad y la lista vacía, después del recorrido (ADR 0021, puntos 3 y 5)", () => {
  it("REQ-PLA-003: cadena íntegra con anclajes viejos da 503, con el intento y el resultado sin contraste registrados", async () => {
    const { base, db } = await baseConCadena(4);
    const quien = usuario();
    const { anclajes } = proveedorSobre([objeto(2, await huellaDe(base, 2), hace(2 * DIA + 1))]);
    const error = await rechazo(verificarParaTerceros(db, quien, {}, { anclajes, ahora: reloj }));
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject(ANCLAJES_NO_DISPONIBLES);
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros).toEqual([
      {
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada,
        despues: { autoridad: { roles: ["cnrt"], empresa: "cnrt" } },
      },
      {
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.sinContraste,
        despues: { autoridad: { roles: ["cnrt"], empresa: "cnrt" }, motivo: "anclajes-vencidos", intento: 5 },
      },
    ]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: cadena rota con anclajes viejos da rota con su primer error, registrado como cualquier resultado", async () => {
    const { base, db } = await baseConCadena(4);
    const { anclajes } = proveedorSobre([objeto(1, await huellaDe(base, 1), hace(10 * DIA))]);
    await romperLaCadena(base);
    const quien = usuario();
    const respuesta = await verificarParaTerceros(db, quien, {}, { anclajes, ahora: reloj });
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 2, motivo: "contenido-alterado" },
      ultimoAnclajeContrastado: 1,
    });
    const { iniciada, aceptada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    expect((await registrosDe(base, actorDe(quien))).map((r) => r.accion)).toEqual([iniciada, aceptada]);
  });

  it("REQ-PLA-003: con la lista vacía, la cadena íntegra da 503 (sin-anclajes) y la rota da rota", async () => {
    const { base, db } = await baseConCadena(4);
    const integra = usuario();
    const vacia = () => proveedorSobre([]).anclajes;
    await expect(verificarParaTerceros(db, integra, {}, { anclajes: vacia(), ahora: reloj })).rejects.toMatchObject(
      ANCLAJES_NO_DISPONIBLES,
    );
    expect(await registrosDe(base, actorDe(integra))).toEqual([
      expect.objectContaining({ accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada }),
      {
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.sinContraste,
        despues: { autoridad: { roles: ["cnrt"], empresa: "cnrt" }, motivo: "sin-anclajes", intento: 5 },
      },
    ]);
    await romperLaCadena(base);
    // Hasta el final: los cuatro registros y el intento y el resultado sin contraste de la llamada anterior.
    expect(await verificarParaTerceros(db, usuario(), {}, { anclajes: vacia(), ahora: reloj })).toEqual({
      estado: "rota",
      hasta: 6,
      primerError: { secuencia: 2, motivo: "contenido-alterado" },
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: con anclajes viejos, no-existe también se reemplaza por el 503", async () => {
    const { base, db } = await baseConCadena(3);
    const { anclajes } = proveedorSobre([objeto(1, await huellaDe(base, 1), hace(3 * DIA))]);
    await expect(
      verificarParaTerceros(db, usuario(), { hasta: 1_000 }, { anclajes, ahora: reloj }),
    ).rejects.toMatchObject(ANCLAJES_NO_DISPONIBLES);
  });

  it("REQ-PLA-003: una lectura en caché que envejece entre dos llamadas da íntegra y después 503, sin volver a llamar al puerto", async () => {
    const { base, db, tomadas } = await baseConCadena(4);
    const { fuente, estado } = fuenteDe([objeto(2, await huellaDe(base, 2), AHORA)]);
    // La caché del proveedor usa su propio reloj; lo que avanza es la hora con la que se mira la antigüedad. El
    // proveedor no toma ninguna conexión de la base.
    const vistas: number[] = [];
    const anclajes = proveedorDeAnclajes(() => {
      vistas.push(tomadas());
      return leerAnclajes(fuente);
    });
    let ahora = AHORA;
    const opciones = { anclajes, ahora: () => ahora };
    expect(await verificarParaTerceros(db, usuario(), { hasta: 4 }, opciones)).toEqual({
      estado: "integra",
      hasta: 4,
      ultimoAnclajeContrastado: 2,
    });
    ahora = new Date(AHORA.getTime() + 2 * DIA + 1);
    await expect(verificarParaTerceros(db, usuario(), { hasta: 4 }, opciones)).rejects.toMatchObject(
      ANCLAJES_NO_DISPONIBLES,
    );
    expect(estado.listados).toBe(1);
    expect(vistas).toEqual([0]);
  });
});

describe("verificarParaTerceros: el proveedor perezoso, el rol, el cuerpo y el tope (ADR 0021, puntos 5 y 6)", () => {
  let base: BaseDePrueba;
  let db: Db;
  const { llamadas: tope } = TOPE_DE_VERIFICACION_PARA_TERCEROS;
  beforeAll(async () => {
    ({ base, db } = await baseConCadena(2));
  });
  const accionesDe = async (u: UsuarioQueVerifica) => (await registrosDe(base, actorDe(u))).map((r) => r.accion);

  /** Lleva al usuario hasta el tope con verificaciones (con el rol) o rechazos (sin él) que cuentan. */
  async function llegarAlTope(quien: UsuarioQueVerifica) {
    for (let i = 0; i < tope; i++) {
      await verificarParaTerceros(db, quien, {}, { anclajes: alDiaSinCompararNingunRegistro }).catch(
        (error: unknown) => {
          if (!(error instanceof ErrorDeDominio) || error.estado !== 403) throw error;
        },
      );
    }
  }

  it("REQ-PLA-003: con el proveedor que falla, sin el rol da el 403 auditado sin llamarlo", async () => {
    const quien = usuario(["consulta"], "via-norte");
    const { anclajes, llamadas } = proveedorQueFalla();
    await expect(verificarParaTerceros(db, quien, {}, { anclajes })).rejects.toMatchObject({ estado: 403 });
    expect(llamadas.n).toBe(0);
    expect(await accionesDe(quien)).toEqual([ACCIONES_DE_VERIFICACION_PARA_TERCEROS.rechazada]);
  });

  it("REQ-PLA-003: con el proveedor que falla, un cnrt con cuerpo inválido da 422 sin llamarlo", async () => {
    const quien = usuario();
    const { anclajes, llamadas } = proveedorQueFalla();
    await expect(verificarParaTerceros(db, quien, { hasta: 0 }, { anclajes })).rejects.toMatchObject({
      estado: 422,
      codigo: "verificacion-invalida",
    });
    expect(llamadas.n).toBe(0);
    expect(await accionesDe(quien)).toEqual([]);
  });

  it("REQ-PLA-003: con el proveedor que falla, un cnrt válido recibe 503 sin registro nuevo y sin contar: pasado el tope en fallas, sigue en 503 y no en 429", async () => {
    const quien = usuario();
    const { anclajes, llamadas } = proveedorQueFalla();
    for (let i = 0; i < tope + 2; i++) {
      const error = await rechazo(verificarParaTerceros(db, quien, {}, { anclajes }));
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject(ANCLAJES_NO_DISPONIBLES);
    }
    expect(llamadas.n).toBe(tope + 2);
    expect(await accionesDe(quien)).toEqual([]);
    // No contó: con el almacén de vuelta, verifica.
    const { anclajes: buenos } = proveedorSobre([objeto(1, await huellaDe(base, 1))]);
    expect(await verificarParaTerceros(db, quien, { hasta: 2 }, { anclajes: buenos, ahora: reloj })).toEqual({
      estado: "integra",
      hasta: 2,
      ultimoAnclajeContrastado: 1,
    });
  });

  it("REQ-PLA-003: orden 429 frente a 503: un cnrt que pasó el tope recibe 503 sin registro si el proveedor falla y 429 si responde, también con anclajes viejos", async () => {
    const quien = usuario();
    await llegarAlTope(quien);
    const antes = await accionesDe(quien);
    const { anclajes: falla } = proveedorQueFalla();
    await expect(verificarParaTerceros(db, quien, {}, { anclajes: falla })).rejects.toMatchObject(
      ANCLAJES_NO_DISPONIBLES,
    );
    expect(await accionesDe(quien)).toEqual(antes);
    const { anclajes: viejos } = proveedorSobre([objeto(1, await huellaDe(base, 1), hace(30 * DIA))]);
    await expect(verificarParaTerceros(db, quien, {}, { anclajes: viejos, ahora: reloj })).rejects.toMatchObject({
      estado: 429,
      codigo: "demasiadas-verificaciones",
    });
    expect(await accionesDe(quien)).toEqual([...antes, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.limitada]);
  });

  it("REQ-PLA-003: un usuario sin el rol que pasó el tope recibe 429 sin llamar al proveedor", async () => {
    const quien = usuario(["consulta"], "via-norte");
    await llegarAlTope(quien);
    const { anclajes, llamadas } = proveedorQueFalla();
    await expect(verificarParaTerceros(db, quien, {}, { anclajes })).rejects.toMatchObject({ estado: 429 });
    expect(llamadas.n).toBe(0);
  });
});

// --- anclarCabeza con hueco y el registro de ancla más antiguo ------------------------------------------------

describe("anclarCabeza: el hueco entre anclajes (ADR 0021, punto 4)", () => {
  it("REQ-PLA-003: anclarCabeza con hueco lo deja en el contenido del registro de ancla; lo publicado sigue siendo exactamente { secuencia, huella } y la cadena verifica", async () => {
    const { base } = await baseConCadena(2);
    const publicados: Anclaje[] = [];
    const ultimoAnclajeEn = hace(3 * DIA);
    const anclaje = await anclarCabeza(base.dbApp, async (a) => void publicados.push(a), {
      hueco: { ultimoAnclajeEn, periodos: 3 },
    });
    expect(publicados).toEqual([anclaje]);
    expect(Object.keys(publicados[0] ?? {}).sort()).toEqual(["huella", "secuencia"]);
    const { rows } = await base.pool.query<{ actor: string; despues: Record<string, unknown> }>(
      "select actor, despues from auditoria.registro where secuencia = $1",
      [anclaje.secuencia],
    );
    expect(rows[0]?.actor).toBe(ACTOR_DEL_ANCLA);
    expect(Object.keys(rows[0]?.despues ?? {})).toEqual(["sal", "hueco"]);
    expect(rows[0]?.despues.hueco).toEqual({ ultimoAnclajeEn: ultimoAnclajeEn.toISOString(), periodos: 3 });
    expect(await verificarCadena(base.db, { anclajes: publicados })).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: un hueco mal formado lanza sin agregar el registro de ancla ni publicar", async () => {
    const { base } = await baseConCadena(2);
    const publicados: Anclaje[] = [];
    for (const hueco of [
      { ultimoAnclajeEn: new Date(Number.NaN), periodos: 2 },
      { ultimoAnclajeEn: AHORA, periodos: 0 },
      { ultimoAnclajeEn: AHORA, periodos: Number.POSITIVE_INFINITY },
      { ultimoAnclajeEn: "2026-12-10" as unknown as Date, periodos: 2 },
    ]) {
      await expect(anclarCabeza(base.dbApp, async (a) => void publicados.push(a), { hueco })).rejects.toThrow(/hueco/);
    }
    expect(publicados).toEqual([]);
    expect(await primerRegistroDeAncla(base.dbApp)).toBeNull();
  });
});

describe("primerRegistroDeAncla (ADR 0021, punto 4, «Con la lista vacía»)", () => {
  it("REQ-PLA-003: devuelve null sin registros de ancla y el más antiguo cuando hay varios", async () => {
    const { base } = await baseConCadena(2);
    expect(await primerRegistroDeAncla(base.dbApp)).toBeNull();
    const primero = await anclarCabeza(base.dbApp, async () => {});
    await auditar(base.dbApp, {
      actor: "usuario:ana",
      accion: "modificar",
      recurso: "sucesos.suceso/S-2",
      antes: null,
      despues: { km: 3 },
    });
    await anclarCabeza(base.dbApp, async () => {});
    expect(await primerRegistroDeAncla(base.dbApp)).toEqual(primero);
  });

  it("REQ-PLA-003: acepta el ejecutor de una transacción, para leerlo en la misma foto en la que el worker verificó la cadena", async () => {
    const { base } = await baseConCadena(2);
    const primero = await anclarCabeza(base.dbApp, async () => {});
    // Con el dueño, que puede leer la cabeza que mira `verificarCadena`.
    const leido = await base.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx) => {
        const verificacion = await verificarCadena(trx);
        // Lo que otro confirme después de la foto no cambia lo que se lee en ella.
        await sql`select 1`.execute(trx);
        return { verificacion, ancla: await primerRegistroDeAncla(trx) };
      });
    expect(leido.verificacion).toMatchObject({ integra: true });
    expect(leido.ancla).toEqual(primero);
    await expect(enTransaccion(base.dbApp, (trx) => primerRegistroDeAncla(trx))).resolves.toEqual(primero);
  });
});
