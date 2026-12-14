// Límites del registro de auditoría (T0-44, revisión adversarial de la PR #45): lo que entra a la cadena se acota
// antes de tomar la cabeza, que es un lock global de todas las escrituras auditadas, y la hora queda en
// milisegundos, que es lo que cubre la huella.
import { fileURLToPath } from "node:url";
import { enTransaccion } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { auditar, huellaDeRegistro, LIMITES_DE_AUDITORIA, type RegistroDeAuditoria, verificarCadena } from "./index.ts";
import { bytesDeJsonb } from "./limites.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: BaseDePrueba[] = [];

async function baseMigrada() {
  const base = await crearBaseDePrueba();
  abiertas.push(base);
  await base.migrar([{ esquema: "auditoria", carpeta }]);
  return base;
}

// Cada test cierra las bases que creó al terminar, en serie, y las de beforeAll se cierran al final: acumularlas
// hasta el afterAll agotaba las conexiones del Postgres de CI (max_connections por omisión, 100) mientras corren
// otros archivos (T1-292).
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

const { profundidad: N, bytes: M } = LIMITES_DE_AUDITORIA;

/** `niveles` arreglos anidados: `[[[…]]]`. */
const anidado = (niveles: number): unknown => JSON.parse(`${"[".repeat(niveles)}${"]".repeat(niveles)}`);

/** Un texto cuyo JSON (con las comillas) ocupa `n` bytes. */
const deBytes = (n: number) => "x".repeat(n - 2);

const INSERTAR = `insert into auditoria.registro
  (secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella)
  values ($1, $2::timestamptz, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`;

const aJsonb = (valor: unknown) => (valor === null || valor === undefined ? null : JSON.stringify(valor));

/** Parámetros de INSERTAR para `r`; `registradoEn` puede ir como texto para probar precisiones que Date no tiene. */
const parametros = (r: RegistroDeAuditoria, registradoEn: Date | string = r.registradoEn) => [
  r.secuencia,
  registradoEn,
  r.actor,
  r.accion,
  r.recurso,
  aJsonb(r.antes),
  aJsonb(r.despues),
  r.huellaAnterior,
  r.huella,
];

/** El registro que sigue a `anterior`, con su huella bien calculada, como lo armaría un INSERT directo prolijo. */
function siguiente(anterior: RegistroDeAuditoria, cambios: { antes?: unknown; despues?: unknown } = {}) {
  const contenido = {
    secuencia: anterior.secuencia + 1,
    registradoEn: anterior.registradoEn,
    actor: "usuario:directo",
    accion: "modificar",
    recurso: "x/1",
    antes: null,
    despues: { estado: "directo" },
    huellaAnterior: anterior.huella,
    ...cambios,
  };
  return { ...contenido, huella: huellaDeRegistro(contenido) };
}

/** Lo que el intento necesita de la conexión con la transacción abierta. */
type Cliente = Pick<BaseDePrueba["pool"], "query">;

const codigoDe = (error: unknown) => (error as { code?: string }).code;

/**
 * Corre `intento` dentro de una transacción que queda abierta mientras otra audita. Si `intento` hubiera tomado la
 * cabeza, la otra esperaría al fin de la primera; tiene que terminar antes de que se suelte.
 */
async function otraAuditaMientras(base: BaseDePrueba, intento: (cliente: Cliente) => Promise<void>) {
  const cliente = await base.pool.connect();
  let reloj: NodeJS.Timeout | undefined;
  try {
    await cliente.query("begin");
    await intento(cliente);
    const otra = auditar(base.db, { actor: "usuario:b", accion: "crear", recurso: "x/otra", despues: { ok: true } });
    const espera = new Promise<never>((_, rechazar) => {
      reloj = setTimeout(() => rechazar(new Error("la otra transacción quedó esperando la cabeza")), 5_000);
    });
    expect((await Promise.race([otra, espera])).recurso).toBe("x/otra");
  } finally {
    clearTimeout(reloj);
    await cliente.query("rollback");
    cliente.release();
  }
}

/**
 * Como `otraAuditaMientras`, pero `intento` recibe la transacción de Kysely para llamar a `auditar(trx, …)` en ella, y
 * esa transacción sigue abierta mientras la otra audita (T1-107). `auditar()` usa la transacción que recibe sin
 * savepoint, así que si el rechazo de `intento` pasara después de tomar la cabeza, la cabeza seguiría tomada y la otra
 * quedaría esperando hasta el timeout. Con `base.db` el rechazo revertía su propia transacción y soltaba la cabeza
 * antes de que la otra arrancara: el test pasaba aunque `acotar()` corriera después de `tomar_cabeza()`.
 */
async function otraAuditaDuranteLaTransaccion(base: BaseDePrueba, intento: (trx: BaseDePrueba["db"]) => Promise<void>) {
  let reloj: NodeJS.Timeout | undefined;
  try {
    await enTransaccion(base.db, async (trx) => {
      await intento(trx);
      const otra = auditar(base.db, { actor: "usuario:b", accion: "crear", recurso: "x/otra", despues: { ok: true } });
      const espera = new Promise<never>((_, rechazar) => {
        reloj = setTimeout(() => rechazar(new Error("la otra transacción quedó esperando la cabeza")), 2_000);
      });
      expect((await Promise.race([otra, espera])).recurso).toBe("x/otra");
    });
  } finally {
    clearTimeout(reloj);
  }
}

describe("límites de antes y despues, antes de tomar la cabeza", () => {
  it("REQ-PLA-003: los límites son holgados para los registros reales: 32 niveles y 128 KiB por campo", () => {
    expect(LIMITES_DE_AUDITORIA).toEqual({ profundidad: 32, bytes: 131_072 });
  });

  it("REQ-PLA-003: auditar() rechaza rápido un antes o despues de 700 niveles con un error del núcleo, sin tomar la cabeza", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });

    await otraAuditaDuranteLaTransaccion(base, async (trx) => {
      for (const campo of ["antes", "despues"] as const) {
        const inicio = performance.now();
        const error = await auditar(trx, {
          actor: "usuario:a",
          accion: "modificar",
          recurso: "x/1",
          [campo]: anidado(700),
        }).catch((e: unknown) => e);
        expect(performance.now() - inicio, campo).toBeLessThan(1_000);
        expect(error, campo).toBeInstanceOf(ErrorDeDominio);
        expect(aProblema(error), campo).toMatchObject({
          type: "https://crm-ferroviario.ar/problemas/auditoria-fuera-de-limite",
          status: 422,
          codigo: "auditoria-fuera-de-limite",
          errores: [{ campo, mensaje: expect.stringMatching(/más de 32 niveles/) }],
        });
      }
    });
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });

  it("REQ-PLA-003: auditar() rechaza rápido un antes o despues de M+1 bytes sin tomar la cabeza", async () => {
    const base = await baseMigrada();
    expect(Buffer.byteLength(JSON.stringify(deBytes(M + 1)))).toBe(M + 1);

    await otraAuditaDuranteLaTransaccion(base, async (trx) => {
      for (const campo of ["antes", "despues"] as const) {
        const inicio = performance.now();
        const error = await auditar(trx, {
          actor: "usuario:a",
          accion: "modificar",
          recurso: "x/1",
          [campo]: deBytes(M + 1),
        }).catch((e: unknown) => e);
        expect(performance.now() - inicio, campo).toBeLessThan(1_000);
        expect(aProblema(error), campo).toMatchObject({
          status: 422,
          codigo: "auditoria-fuera-de-limite",
          errores: [{ campo, mensaje: expect.stringMatching(/más de 131072 bytes/) }],
        });
      }
      // Los bytes se cuentan en UTF-8: «ñ» ocupa dos.
      await expect(
        auditar(trx, { actor: "usuario:a", accion: "crear", recurso: "x/1", despues: "ñ".repeat(M / 2) }),
      ).rejects.toThrow(/131072 bytes/);
      // Un millón de números, el caso de la revisión, también se corta antes de llegar a la base.
      await expect(
        auditar(trx, { actor: "usuario:a", accion: "crear", recurso: "x/1", despues: Array(1_000_000).fill(7) }),
      ).rejects.toThrow(/131072 bytes/);
    });
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });

  it("REQ-PLA-003: un antes de 32 niveles y un despues de M bytes justos se auditan y verifican", async () => {
    const base = await baseMigrada();
    const registro = await auditar(base.db, {
      actor: "usuario:a",
      accion: "crear",
      recurso: "x/1",
      antes: anidado(N),
      despues: deBytes(M),
    });
    expect(registro.secuencia).toBe(1);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });

  it("REQ-PLA-003: los corchetes y llaves dentro de un texto no cuentan como anidamiento", async () => {
    const base = await baseMigrada();
    const registro = await auditar(base.db, {
      actor: "usuario:a",
      accion: "crear",
      recurso: "x/1",
      despues: { nota: `${"[{".repeat(100)}\\"]`, lista: [{ a: [1] }] },
    });
    expect(registro.secuencia).toBe(1);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });

  it("REQ-PLA-003: la base rechaza con check_violation, sin tomar la cabeza, un INSERT directo con más de 32 niveles o más de 2·M bytes", async () => {
    const base = await baseMigrada();
    const primero = await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });

    const casos: { antes?: unknown; despues?: unknown }[] = [
      { antes: anidado(700) },
      { despues: anidado(700) },
      { despues: { a: anidado(N) } },
      { antes: deBytes(2 * M + 1) },
      { despues: Array(M).fill(1) }, // "[1, 1, …]" en el texto de jsonb: 3·M bytes
    ];
    for (const cambios of casos) {
      await otraAuditaMientras(base, async (cliente) => {
        const error = await cliente.query(INSERTAR, parametros(siguiente(primero, cambios))).catch((e: unknown) => e);
        expect(codigoDe(error), Object.keys(cambios).join()).toBe("23514");
        expect(String(error)).toMatch(/(antes|despues) tiene más de (32 niveles de anidamiento|262144 bytes)/);
      });
    }
    // En el límite de la base (32 niveles, 2·M bytes) el INSERT directo encadena.
    const ultimo = await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/2" });
    await base.pool.query(INSERTAR, parametros(siguiente(ultimo, { antes: anidado(N), despues: deBytes(2 * M) })));
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 + casos.length });
  });
});

describe("registrado_en en milisegundos", () => {
  it("REQ-PLA-003: un INSERT directo con microsegundos se rechaza con check_violation: la huella solo cubre milisegundos", async () => {
    const base = await baseMigrada();
    const primero = await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });
    const r = siguiente(primero);
    const conMicrosegundos = `${r.registradoEn.toISOString().slice(0, 23)}123+00`;

    const error = await base.pool.query(INSERTAR, parametros(r, conMicrosegundos)).catch((e: unknown) => e);
    expect(codigoDe(error)).toBe("23514");
    expect(String(error)).toMatch(/registrado_en .* tiene precisión menor al milisegundo/);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });

    // El mismo registro en milisegundos encadena.
    await base.pool.query(INSERTAR, parametros(r));
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });
});

describe("el texto de jsonb, que mide la base, antes de tomar la cabeza (revisión de la PR #112)", () => {
  // La base mide el texto de jsonb (números sin exponente, separadores ", " y ": "): lo que pasa el control de JS
  // no puede llegar a la base y caerse ahí con un check_violation crudo (500), con la cabeza ya tomada.
  const valores: [string, unknown][] = [
    ["números con exponente grande", [1e300, -1.5e300, 1.2345e21, 1e21, 123e-20]],
    ["números con exponente chico", [1e-300, -1e-7, 1.2345e-7, 5e-324, Number.MIN_VALUE]],
    ["negativos y decimales", [-1, -0, 0, 0.5, -0.000001, 3.25, 1.7976931348623157e308, -123456789.125]],
    ["enteros grandes", [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 1e20, 2 ** 70]],
    ["textos con escapes", ['comillas " y barra \\', "\n\r\t\b\f", "\u0001\u001f\u007f", "</script>", "a/b"]],
    ["UTF-8 multibyte", ["ñandú", "€", "𝄞 clave de sol", "日本語", "  "]],
    ["objetos anidados", { b: { a: [1, { c: null, d: true }], e: [] }, a: {}, 'clave con "comillas"': [[[]]] }],
    ["escalares", null],
    ["un booleano", false],
    ["un texto", "hola"],
    ["un número", 1e300],
    ["vacíos", [[], {}, ""]],
  ];

  it("REQ-PLA-003: la estimación del texto de jsonb nunca es menor que lo que mide la base (octet_length)", async () => {
    const base = await baseMigrada();
    for (const [nombre, valor] of valores) {
      const { rows } = await base.pool.query<{ bytes: number }>(
        "select octet_length($1::jsonb::text)::integer as bytes",
        [JSON.stringify(valor)],
      );
      const [fila] = rows;
      expect(bytesDeJsonb(valor), nombre).toBeGreaterThanOrEqual(fila?.bytes ?? Number.POSITIVE_INFINITY);
    }
  });

  it("REQ-PLA-003: auditar() rechaza con 422, sin tomar la cabeza, mil números que el texto de jsonb lleva a más de 2·M bytes", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });

    await otraAuditaDuranteLaTransaccion(base, async (trx) => {
      for (const numero of [1e300, 1e-300]) {
        const valor = Array(1_000).fill(numero);
        // Pasa el control del JSON de JS: el problema es solo el texto de jsonb.
        expect(Buffer.byteLength(JSON.stringify(valor))).toBeLessThan(M);
        for (const campo of ["antes", "despues"] as const) {
          const error = await auditar(trx, {
            actor: "usuario:a",
            accion: "modificar",
            recurso: "x/1",
            [campo]: valor,
          }).catch((e: unknown) => e);
          expect(error, `${numero} ${campo}`).toBeInstanceOf(ErrorDeDominio);
          expect(aProblema(error), `${numero} ${campo}`).toMatchObject({
            status: 422,
            codigo: "auditoria-fuera-de-limite",
            errores: [{ campo, mensaje: expect.stringMatching(/más de 262144 bytes en el texto de jsonb/) }],
          });
        }
      }
    });
    // El primero y el de la otra transacción.
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });

  it("REQ-PLA-003: auditar() rechaza con 422, sin tomar la cabeza, textos y claves con U+0000 o un surrogate sin pareja, que la base no admite en jsonb", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });
    const invalidos: [string, unknown][] = [
      ["U+0000 en un texto", { nota: "a\u0000b" }],
      ["surrogate alto suelto", { nota: "\ud800" }],
      ["surrogate bajo suelto", ["a\udc00"]],
      ["U+0000 en una clave", { "cla\u0000ve": 1 }],
      ["surrogate suelto en una clave anidada", { a: [{ "\ud83d": true }] }],
    ];
    // La base los rechaza al convertirlos a jsonb: llegarían al INSERT con la cabeza ya tomada.
    for (const [nombre, valor] of invalidos) {
      await expect(base.pool.query("select $1::jsonb", [JSON.stringify(valor)]), nombre).rejects.toThrow();
    }

    await otraAuditaDuranteLaTransaccion(base, async (trx) => {
      for (const [nombre, valor] of invalidos) {
        const error = await auditar(trx, {
          actor: "usuario:a",
          accion: "modificar",
          recurso: "x/1",
          despues: valor,
        }).catch((e: unknown) => e);
        expect(error, nombre).toBeInstanceOf(ErrorDeDominio);
        expect(aProblema(error), nombre).toMatchObject({
          status: 422,
          codigo: "auditoria-fuera-de-limite",
          errores: [{ campo: "despues", mensaje: expect.stringMatching(/U\+0000 o un surrogate sin pareja/) }],
        });
      }
    });
    // Un emoji bien formado (par de surrogates) sí se audita.
    await auditar(base.db, { actor: "usuario:a", accion: "modificar", recurso: "x/1", despues: { nota: "🚆" } });
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 });
  });

  it("REQ-PLA-003: con la cabeza tomada por otra transacción, auditar() rechaza rápido un valor fuera de límite en vez de esperar el lock", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });

    const fueraDeLimite: [string, unknown][] = [
      ["700 niveles", anidado(700)],
      ["M+1 bytes", deBytes(M + 1)],
      ["mil números de 1e300", Array(1_000).fill(1e300)],
    ];
    const cliente = await base.pool.connect();
    const pendientes: Promise<unknown>[] = [];
    try {
      await cliente.query("begin");
      await cliente.query("select * from auditoria.tomar_cabeza()");
      for (const [nombre, valor] of fueraDeLimite) {
        const intento = auditar(base.db, { actor: "usuario:a", accion: "modificar", recurso: "x/1", despues: valor });
        const resultado = intento.catch((e: unknown) => e);
        pendientes.push(resultado);
        let reloj: NodeJS.Timeout | undefined;
        const espera = new Promise<string>((resolver) => {
          reloj = setTimeout(() => resolver("quedó esperando la cabeza"), 2_000);
        });
        const error = await Promise.race([resultado, espera]).finally(() => clearTimeout(reloj));
        expect(error, nombre).toBeInstanceOf(ErrorDeDominio);
        expect(aProblema(error), nombre).toMatchObject({ status: 422, codigo: "auditoria-fuera-de-limite" });
      }
    } finally {
      await cliente.query("rollback");
      cliente.release();
      await Promise.all(pendientes);
    }
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });
});
