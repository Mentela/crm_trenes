import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodigoDeProblema } from "./cadena.ts";
import {
  ACCIONES_DE_VERIFICACION_PARA_TERCEROS,
  AnclajesNoDisponibles,
  auditar,
  type FuenteDeAnclajes,
  GENESIS,
  leerAnclajes,
  type PedidoDeVerificacionParaTerceros,
  RECURSO_DE_VERIFICACION_PARA_TERCEROS,
  TOPE_DE_VERIFICACION_PARA_TERCEROS,
  type UsuarioQueVerifica,
  VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS,
  verificarCadena,
  verificarParaTerceros,
} from "./index.ts";
import { motivoParaTercerosDe, verificarParaTercerosConListaFija } from "./terceros.ts";

/**
 * Envoltorios de `leerLote` y de `auditar` (T1-269): llaman a las funciones reales y dejan que un test cuente los
 * lotes, haga algo antes o después de uno (abortar el plazo, forzar un `statement_timeout`, mirar la base con otra
 * conexión) o haga fallar el registro de una acción. Sin `ganchos` puestos, se comportan como las reales.
 */
const ganchos = vi.hoisted(() => ({
  lotes: 0,
  antesDelLote: null as null | ((trx: unknown, cursor: unknown) => Promise<void>),
  despuesDelLote: null as null | ((n: number) => Promise<void> | void),
  fallarAlAuditar: null as null | string,
}));

vi.mock("./cadena.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("./cadena.ts")>();
  return {
    ...real,
    leerLote: async (...args: Parameters<typeof real.leerLote>) => {
      await ganchos.antesDelLote?.(args[0], args[1]);
      const filas = await real.leerLote(...args);
      const n = ++ganchos.lotes;
      await ganchos.despuesDelLote?.(n);
      return filas;
    },
  };
});

vi.mock("./auditar.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("./auditar.ts")>();
  return {
    ...real,
    auditar: (...args: Parameters<typeof real.auditar>) => {
      if (ganchos.fallarAlAuditar !== null && args[1].accion === ganchos.fallarAlAuditar) {
        return Promise.reject(new Error(`falla forzada al auditar ${args[1].accion}`));
      }
      return real.auditar(...args);
    },
  };
});

/** Pone los ganchos en cero antes de un test que los usa. */
function sinGanchos() {
  ganchos.lotes = 0;
  ganchos.antesDelLote = null;
  ganchos.despuesDelLote = null;
  ganchos.fallarAlAuditar = null;
}

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: { cerrar(): Promise<void> }[] = [];

// Cada test cierra las bases que creó al terminar, en serie, y las de beforeAll se cierran al final: acumularlas
// hasta el afterAll agotaba las conexiones del Postgres de CI (max_connections por omisión, 100) mientras corren
// otros archivos (T1-292).
let abiertasAntesDelTest = 0;
beforeEach(() => {
  abiertasAntesDelTest = abiertas.length;
});
afterEach(async () => {
  for (const abierta of abiertas.splice(abiertasAntesDelTest).reverse()) await abierta.cerrar();
});
afterAll(async () => {
  for (const abierta of abiertas.splice(0).reverse()) await abierta.cerrar();
});

type Db = Kysely<Record<string, never>>;

/**
 * Base efímera migrada, con la cadena de `contenidos` registrada, y una conexión como `crm_app` que anota cada
 * sentencia que manda: así un test sabe si la función leyó la cadena o no.
 */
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
      despues: {
        autoridad: "JST",
        motivo: `Nota JST ${i}: investigación del descarrilamiento`,
        solicitante: { nombre: "Investigadora a cargo" },
      },
    });
  }
  const sentencias: string[] = [];
  const pool = crearPool({ url: base.urlApp, max: 40 });
  pool.on("connect", (cliente) => {
    const original = cliente.query.bind(cliente) as (...args: unknown[]) => unknown;
    (cliente as unknown as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]) => {
      const [primero] = args;
      const texto = typeof primero === "string" ? primero : (primero as { text?: string } | undefined)?.text;
      if (texto) sentencias.push(texto);
      return original(...args);
    };
  });
  const db: Db = crearDb(pool);
  abiertas.push({ cerrar: () => db.destroy() });
  return { base, db, sentencias };
}

/** Alguna sentencia leyó registros de la cadena (las del recorrido traen `huella_anterior` en un SELECT). */
const leyoLaCadena = (sentencias: readonly string[]) =>
  sentencias.some((s) => /select[\s\S]*huella_anterior[\s\S]*from auditoria\.registro/i.test(s));

let siguiente = 0;
/** Un usuario autenticado nuevo por test: el tope es por usuario y no se cruza entre tests. */
const usuario = (roles: readonly string[] = ["cnrt"], empresa = "cnrt"): UsuarioQueVerifica => ({
  id: `u-${process.pid}-${++siguiente}`,
  empresa,
  roles,
});

type FilaDeRegistro = { secuencia: string; actor: string; accion: string; recurso: string; despues: unknown };

/** Los registros de un actor, leídos con otra conexión (la del administrador de la base de prueba). */
async function registrosDe(base: BaseDePrueba, actor: string) {
  const { rows } = await base.pool.query<FilaDeRegistro>(
    "select secuencia, actor, accion, recurso, despues from auditoria.registro where actor = $1 order by secuencia",
    [actor],
  );
  return rows;
}

const actorDe = (u: UsuarioQueVerifica) => `usuario:${u.id}`;

async function rechazo(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba un rechazo");
}

/** Campos de un registro de la auditoría que nunca salen en la respuesta. */
const CAMPOS_DEL_REGISTRO = [
  "antes",
  "despues",
  "actor",
  "recurso",
  "accion",
  "huella",
  "huellaAnterior",
  "huella_anterior",
  "registradoEn",
  "registrado_en",
];

/** El JSON de la respuesta, completo: no trae ningún campo ni valor de un registro. */
function sinNadaDeLaCadena(respuesta: unknown, huellas: readonly string[]) {
  const json = JSON.stringify(respuesta);
  for (const campo of CAMPOS_DEL_REGISTRO) expect(json).not.toContain(`"${campo}"`);
  for (const huella of huellas) expect(json).not.toContain(huella);
  expect(json).not.toMatch(/[0-9a-f]{64}/);
  expect(json).not.toContain("JST");
  expect(json).not.toContain("usuario:");
}

async function huellasDe(base: BaseDePrueba) {
  const { rows } = await base.pool.query<{ huella: string }>("select huella from auditoria.registro");
  return rows.map((r) => r.huella);
}

describe("verificarParaTerceros: solo el estado", () => {
  let base: BaseDePrueba;
  let db: Db;
  beforeAll(async () => {
    ({ base, db } = await baseConCadena(4));
  });

  it("REQ-PLA-003: con la cadena íntegra devuelve solo el estado, hasta la última secuencia, sin ningún campo de registro", async () => {
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), {});
    // Cuatro registros de la carga: el intento de esta llamada (T1-269) se registra después de tomar la última
    // secuencia, y el resultado, después de leer.
    expect(respuesta).toEqual({ estado: "integra", hasta: 4, ultimoAnclajeContrastado: null });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
  });

  it("REQ-PLA-003: verifica hasta la secuencia pedida", async () => {
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), { hasta: 2 });
    expect(respuesta).toEqual({ estado: "integra", hasta: 2, ultimoAnclajeContrastado: null });
  });

  it("REQ-PLA-003: una secuencia posterior al final de la cadena da no-existe, sin decir dónde termina", async () => {
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), { hasta: 1_000_000 });
    expect(respuesta).toEqual({ estado: "no-existe", hasta: 1_000_000 });
  });

  it("REQ-PLA-003: compara contra los anclajes publicados que le pasa la composición, no contra una huella del pedido", async () => {
    const { rows } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = 3",
    );
    const anclaje = { secuencia: 3, huella: rows[0]?.huella ?? "" };
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes: [anclaje] })).toEqual({
      estado: "integra",
      hasta: 4,
      ultimoAnclajeContrastado: 3,
    });
    const distinto = { secuencia: 3, huella: "f".repeat(64) };
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes: [distinto] });
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "anclaje-distinto" },
      ultimoAnclajeContrastado: 3,
    });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
    // Un anclaje posterior al final de la cadena: la cadena se recortó.
    const posterior = { secuencia: 1_000_000, huella: GENESIS };
    expect(await verificarParaTercerosConListaFija(db, usuario(), {}, { anclajes: [posterior] })).toMatchObject({
      estado: "rota",
      primerError: { motivo: "cadena-recortada" },
    });
  });

  it("REQ-PLA-003: no hay parámetro para comparar una huella candidata ni para elegir la autoridad: el pedido con otra propiedad se rechaza sin leer ni auditar", async () => {
    const { base: otra, db: dbOtra, sentencias } = await baseConCadena(2);
    const quien = usuario();
    for (const pedido of [
      { hasta: 2, huella: "a".repeat(64) },
      { secuencia: 2, huella: "a".repeat(64) },
      { autoridad: "JST" },
      { anclajes: [{ secuencia: 1, huella: "a".repeat(64) }] },
      { hasta: 0 },
      { hasta: 1.5 },
      { hasta: "2" },
    ]) {
      const error = await rechazo(
        verificarParaTercerosConListaFija(dbOtra, quien, pedido as unknown as PedidoDeVerificacionParaTerceros),
      );
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 422, codigo: "verificacion-invalida" });
    }
    expect(sentencias).toEqual([]);
    expect(await registrosDe(otra, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: la autoridad auditada es la del usuario autenticado aunque el pedido traiga otra", async () => {
    const quien = usuario(["cnrt"], "cnrt");
    const pedido = { hasta: 2, autoridad: "JST", empresa: "otra" } as unknown as PedidoDeVerificacionParaTerceros;
    await expect(verificarParaTercerosConListaFija(db, quien, pedido)).rejects.toMatchObject({ estado: 422 });
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);

    await verificarParaTercerosConListaFija(db, quien, { hasta: 2 });
    const registros = await registrosDe(base, actorDe(quien));
    // El intento y el resultado (T1-269), los dos con la autoridad del usuario.
    expect(registros).toHaveLength(2);
    for (const registro of registros) {
      expect(registro.despues).toMatchObject({ autoridad: { roles: ["cnrt"], empresa: "cnrt" } });
    }
    expect(JSON.stringify(registros)).not.toContain("JST");
    expect(JSON.stringify(registros)).not.toContain("otra");
  });

  it("REQ-PLA-003: la llamada aceptada queda auditada con quién, la autoridad, hasta qué secuencia y el resultado", async () => {
    const quien = usuario(["cnrt", "consulta"], "cnrt");
    const antes = await verificarCadena(base.db);
    const respuesta = await verificarParaTercerosConListaFija(db, quien, { hasta: 3 });
    expect(respuesta).toEqual({ estado: "integra", hasta: 3, ultimoAnclajeContrastado: null });
    const registros = await registrosDe(base, actorDe(quien));
    // Primero el intento (T1-269), sin datos de la cadena; después el resultado, que lo referencia.
    expect(registros).toEqual([
      {
        secuencia: String(antes.registros + 1),
        actor: actorDe(quien),
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: { autoridad: { roles: ["cnrt", "consulta"], empresa: "cnrt" } },
      },
      {
        secuencia: String(antes.registros + 2),
        actor: actorDe(quien),
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: {
          autoridad: { roles: ["cnrt", "consulta"], empresa: "cnrt" },
          hasta: 3,
          // T1-314: el resultado auditado trae la secuencia del último anclaje contrastado, igual que la respuesta.
          resultado: { estado: "integra", hasta: 3, ultimoAnclajeContrastado: null },
          intento: antes.registros + 1,
        },
      },
    ]);
    // El registro de la llamada sigue la cadena.
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: exige la conexión raíz: con una transacción el rechazo se desharía con ella", async () => {
    await expect(enTransaccion(db, (trx) => verificarParaTercerosConListaFija(trx, usuario(), {}))).rejects.toThrow(
      /conexión raíz/,
    );
  });
});

describe("verificarParaTerceros: cadena alterada", () => {
  it("REQ-PLA-003: con un registro alterado devuelve la secuencia del primer error y un motivo genérico, sin ningún campo de registro", async () => {
    const { base, db } = await baseConCadena(4);
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(
        `update auditoria.registro set despues = '{"motivo":"Nota JST tapada"}'::jsonb where secuencia = 2`,
      );
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), {});
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 2, motivo: "contenido-alterado" },
      ultimoAnclajeContrastado: null,
    });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
    // Hasta antes del registro alterado, íntegra.
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 1 })).toEqual({
      estado: "integra",
      hasta: 1,
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: un registro borrado se informa como secuencia irregular", async () => {
    const { base, db } = await baseConCadena(4);
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query("delete from auditoria.registro where secuencia = 3");
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    expect(await verificarParaTercerosConListaFija(db, usuario(), {})).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "secuencia-irregular" },
      ultimoAnclajeContrastado: null,
    });
  });
});

describe("verificarParaTerceros: rol cnrt", () => {
  let base: BaseDePrueba;
  let db: Db;
  let sentencias: string[];
  beforeAll(async () => {
    ({ base, db, sentencias } = await baseConCadena(3));
  });

  it("REQ-PLA-003: sin el rol cnrt da 403 sin leer la cadena", async () => {
    for (const roles of [[], ["concesionario"], ["consulta", "operador"], ["CNRT"]]) {
      sentencias.length = 0;
      const error = await rechazo(verificarParaTercerosConListaFija(db, usuario(roles, "via-norte"), {}));
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 403, codigo: "prohibido" });
      expect(leyoLaCadena(sentencias)).toBe(false);
    }
  });

  it("REQ-PLA-003: el rechazo por falta de rol queda auditado en su propia transacción, aunque la del pedido se deshaga", async () => {
    const quien = usuario(["concesionario"], "via-norte");
    // El pedido (por ejemplo, el handler de la ruta) corre en su transacción, que el 403 deshace.
    await expect(
      enTransaccion(db, async (trx) => {
        await sql`select 1`.execute(trx);
        await verificarParaTercerosConListaFija(db, quien, {});
      }),
    ).rejects.toMatchObject({ estado: 403 });
    // Otra conexión ve el registro del rechazo, con el actor y el motivo.
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros).toEqual([
      expect.objectContaining({
        actor: actorDe(quien),
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.rechazada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: {
          autoridad: { roles: ["concesionario"], empresa: "via-norte" },
          motivo: "falta el rol cnrt",
        },
      }),
    ]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });
});

describe("verificarParaTerceros: tope de llamadas", () => {
  let base: BaseDePrueba;
  let db: Db;
  let sentencias: string[];
  const { llamadas } = TOPE_DE_VERIFICACION_PARA_TERCEROS;
  beforeAll(async () => {
    ({ base, db, sentencias } = await baseConCadena(2));
  });

  const accionesDe = async (u: UsuarioQueVerifica) => (await registrosDe(base, actorDe(u))).map((r) => r.accion);

  it("REQ-PLA-003: pasado el tope da 429 sin leer la cadena, y el 429 se audita a lo sumo una vez por ventana", async () => {
    const quien = usuario();
    for (let i = 0; i < llamadas; i++) {
      expect(await verificarParaTercerosConListaFija(db, quien, {})).toMatchObject({ estado: "integra" });
    }
    for (let i = 0; i < 3; i++) {
      sentencias.length = 0;
      const error = await rechazo(verificarParaTercerosConListaFija(db, quien, {}));
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 429, codigo: "demasiadas-verificaciones" });
      expect(leyoLaCadena(sentencias)).toBe(false);
    }
    const { iniciada, aceptada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    // Cada llamada deja su intento y su resultado (T1-269); el 429, una vez.
    expect(await accionesDe(quien)).toEqual([...Array(llamadas).fill([iniciada, aceptada]).flat(), limitada]);
  });

  it("REQ-PLA-003: los rechazos por falta de rol cuentan para el tope: el siguiente da 429", async () => {
    const quien = usuario(["consulta"], "via-norte");
    for (let i = 0; i < llamadas; i++) {
      await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 403 });
    }
    await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    const { rechazada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    expect(await accionesDe(quien)).toEqual([...Array(llamadas).fill(rechazada), limitada]);
  });

  it("REQ-PLA-003: el tope es por usuario autenticado: A llega al tope y B, con el mismo pedido, sigue recibiendo 200", async () => {
    // Misma empresa y mismo cuerpo: lo único que los distingue es el usuario.
    const a = usuario(["consulta"], "cnrt");
    const b = usuario(["cnrt"], "cnrt");
    const pedido = { hasta: 1 };
    for (let i = 0; i < llamadas; i++) {
      await expect(verificarParaTercerosConListaFija(db, a, pedido)).rejects.toMatchObject({ estado: 403 });
    }
    await expect(verificarParaTercerosConListaFija(db, a, pedido)).rejects.toMatchObject({ estado: 429 });
    for (let i = 0; i < 3; i++) {
      expect(await verificarParaTercerosConListaFija(db, b, pedido)).toEqual({
        estado: "integra",
        hasta: 1,
        ultimoAnclajeContrastado: null,
      });
    }
    await expect(verificarParaTercerosConListaFija(db, a, pedido)).rejects.toMatchObject({ estado: 429 });
  });

  it("REQ-PLA-003: con pedidos en paralelo del mismo actor no se pasa el tope", async () => {
    for (const roles of [["cnrt"], ["consulta"]]) {
      const quien = usuario(roles);
      const n = llamadas + 15;
      const resultados = await Promise.allSettled(
        Array.from({ length: n }, () => verificarParaTercerosConListaFija(db, quien, {})),
      );
      const estados = resultados.map((r) => (r.status === "fulfilled" ? 200 : (r.reason as ErrorDeDominio).estado));
      expect(estados.filter((e) => e !== 429)).toHaveLength(llamadas);
      expect(estados.filter((e) => e === 429)).toHaveLength(n - llamadas);
      for (const e of estados) expect([200, 403, 429]).toContain(e);
      // Los que cuentan para el tope (intentos y rechazos) son exactamente el tope, y el 429 se audita una vez.
      const { iniciada, aceptada, rechazada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
      const acciones = (await registrosDe(base, actorDe(quien))).map((r) => r.accion);
      expect(acciones.filter((a) => a === iniciada || a === rechazada)).toHaveLength(llamadas);
      expect(acciones.filter((a) => a === aceptada)).toHaveLength(roles.includes("cnrt") ? llamadas : 0);
      expect(acciones.filter((a) => a === limitada)).toHaveLength(1);
      expect(acciones.length).toBeLessThanOrEqual(2 * llamadas + 1);
    }
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });
});

describe("verificarParaTerceros: el pool compartido", () => {
  it("REQ-PLA-003: pedidos en paralelo no toman todo el pool mientras dura un recorrido: una consulta ajena no espera", async () => {
    // El pool de la API es chico (`crearPool`, max 10); acá, 3. Con lote 1 cada recorrido son cientos de lecturas.
    const base = await crearBaseDePrueba();
    abiertas.push(base);
    await base.migrar([{ esquema: "auditoria", carpeta }]);
    for (let i = 0; i < 150; i++) {
      await auditar(base.dbApp, {
        actor: "usuario:ana",
        accion: "modificar",
        recurso: "sucesos.suceso/S-1",
        antes: null,
        despues: { i },
      });
    }
    const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3 }));
    abiertas.push({ cerrar: () => db.destroy() });
    const a = usuario();
    const b = usuario();
    let terminadas = 0;
    const pedidos = [a, b].flatMap((quien) =>
      Array.from({ length: 6 }, () =>
        verificarParaTercerosConListaFija(db, quien, {}, { lote: 1 }).finally(() => {
          terminadas++;
        }),
      ),
    );
    // Sin reloj: se espera a ver, desde otra conexión, los turnos del proceso tomados (cada verificación en curso
    // tiene su candado `advisory` en esta base) y recién ahí corre la consulta ajena.
    let vioLosTurnosTomados = false;
    while (terminadas < pedidos.length) {
      const { rows } = await base.pool.query<{ candados: string }>(
        `select count(*) as candados from pg_locks
          where locktype = 'advisory' and granted
            and database = (select oid from pg_database where datname = current_database())`,
      );
      if (Number(rows[0]?.candados) >= VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS) {
        vioLosTurnosTomados = true;
        break;
      }
      await new Promise((listo) => setImmediate(listo));
    }
    expect(vioLosTurnosTomados).toBe(true);
    await sql`select 1`.execute(db);
    const pendientesAlResponder = pedidos.length - terminadas;
    const resultados = await Promise.all(pedidos);
    for (const r of resultados) expect(r).toMatchObject({ estado: "integra" });
    // La consulta ajena consiguió conexión sin esperar a que se vaciara la cola de verificaciones.
    expect(pendientesAlResponder).toBeGreaterThanOrEqual(pedidos.length - 2);
  });
});

/** Registra llamadas de verificación ya hechas por un actor (en la ventana), sin recorrer la cadena. */
async function llamadasPrevias(base: BaseDePrueba, quien: UsuarioQueVerifica, cuantas: number) {
  for (let i = 0; i < cuantas; i++) {
    await auditar(base.dbApp, {
      actor: actorDe(quien),
      accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada,
      recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
      antes: null,
      despues: { autoridad: { roles: [...quien.roles], empresa: quien.empresa }, previa: i },
    });
  }
}

describe("verificarParaTerceros: el candado del tope, sin la cola del proceso", () => {
  it("REQ-PLA-003: dos procesos de la API con el mismo usuario en el tope menos uno: uno da 200 y el otro 429, y no se pasa el tope", async () => {
    // Cadena larga y lote 1: el recorrido dura lo bastante para que los dos pedidos cuenten antes de que alguno
    // audite. Sin el `pg_advisory_xact_lock`, los dos verían tope - 1 y los dos darían 200.
    const { base } = await baseConCadena(300);
    const quien = usuario();
    const { llamadas } = TOPE_DE_VERIFICACION_PARA_TERCEROS;
    await llamadasPrevias(base, quien, llamadas - 1);

    // Dos copias independientes del módulo: cada una con su cola por usuario y sus turnos, como dos procesos.
    const copias: typeof import("./terceros.ts")[] = [];
    for (let i = 0; i < 2; i++) {
      vi.resetModules();
      copias.push(await import("./terceros.ts"));
    }
    expect(copias[0]?.verificarParaTerceros).not.toBe(copias[1]?.verificarParaTerceros);
    const pedidos = copias.map((copia) => {
      const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3 }));
      abiertas.push({ cerrar: () => db.destroy() });
      return copia.verificarParaTercerosConListaFija(db, quien, {}, { lote: 1 });
    });
    const resultados = await Promise.allSettled(pedidos);
    const estados = resultados
      .map((r) => (r.status === "fulfilled" ? 200 : (r.reason as { estado?: number }).estado))
      .sort();
    expect(estados).toEqual([200, 429]);

    // Cuentan las previas (sin referencia a un intento) y el único intento nuevo: exactamente el tope.
    const { iniciada, aceptada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros.filter((r) => r.accion === iniciada)).toHaveLength(1);
    expect(
      registros.filter((r) => r.accion === aceptada && (r.despues as { intento?: number }).intento === undefined),
    ).toHaveLength(llamadas - 1);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });
});

describe("verificarParaTerceros: el cuerpo se valida solo con el rol, y antes de la base", () => {
  it("REQ-PLA-003: sin el rol cnrt, un cuerpo inválido da 403 (no 422) y el rechazo queda auditado", async () => {
    const { base, db } = await baseConCadena(2);
    const quien = usuario(["concesionario"], "via-norte");
    const pedido = { huella: "a".repeat(64) } as unknown as PedidoDeVerificacionParaTerceros;
    const error = await rechazo(verificarParaTercerosConListaFija(db, quien, pedido));
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 403, codigo: "prohibido" });
    // Otra conexión ve el registro del rechazo.
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros).toEqual([
      expect.objectContaining({
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.rechazada,
        despues: { autoridad: { roles: ["concesionario"], empresa: "via-norte" }, motivo: "falta el rol cnrt" },
      }),
    ]);
    expect(JSON.stringify(registros)).not.toContain("a".repeat(64));
  });

  it("REQ-PLA-003: sin el rol cnrt y en el tope, un cuerpo inválido da 429", async () => {
    const { base, db } = await baseConCadena(2);
    const quien = usuario(["consulta"]);
    await llamadasPrevias(base, quien, TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas);
    const pedido = { hasta: "x" } as unknown as PedidoDeVerificacionParaTerceros;
    await expect(verificarParaTercerosConListaFija(db, quien, pedido)).rejects.toMatchObject({ estado: 429 });
  });

  it("REQ-PLA-003: con el rol cnrt y ya en el tope, un cuerpo inválido da 422 sin ninguna sentencia y sin registro nuevo", async () => {
    const { base, db, sentencias } = await baseConCadena(2);
    const quien = usuario();
    await llamadasPrevias(base, quien, TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas);
    const antes = await registrosDe(base, actorDe(quien));
    sentencias.length = 0;
    const error = await rechazo(
      verificarParaTercerosConListaFija(db, quien, {
        hasta: 0,
        huella: "a".repeat(64),
      } as unknown as PedidoDeVerificacionParaTerceros),
    );
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 422, codigo: "verificacion-invalida" });
    expect(sentencias).toEqual([]);
    expect(await registrosDe(base, actorDe(quien))).toEqual(antes);
  });
});

describe("verificarParaTerceros: el motivo genérico sale de un código", () => {
  it("REQ-PLA-003: cada código de problemaDe tiene su motivo genérico", () => {
    const esperados: Record<CodigoDeProblema, string> = {
      repetido: "secuencia-irregular",
      faltante: "secuencia-irregular",
      enlace: "enlace-roto",
      "tiempo-retrocede": "secuencia-irregular",
      "contenido-alterado": "contenido-alterado",
    };
    for (const [codigo, motivo] of Object.entries(esperados)) {
      expect(motivoParaTercerosDe(codigo as CodigoDeProblema)).toBe(motivo);
    }
  });

  it("REQ-PLA-003: un registrado_en que retrocede se informa como secuencia irregular", async () => {
    const { base, db } = await baseConCadena(4);
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(
        `update auditoria.registro
            set registrado_en = (select registrado_en from auditoria.registro where secuencia = 2) - interval '1 minute'
          where secuencia = 3`,
      );
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 })).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "secuencia-irregular" },
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: un enlace roto se informa como enlace-roto", async () => {
    const { base, db } = await baseConCadena(4);
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(`update auditoria.registro set huella_anterior = repeat('e', 64) where secuencia = 3`);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 })).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "enlace-roto" },
      ultimoAnclajeContrastado: null,
    });
  });
});

describe("verificarParaTerceros: el borde de cadena-recortada", () => {
  /** La última secuencia y su huella, leídas con otra conexión. */
  async function final(base: BaseDePrueba) {
    const { rows } = await base.pool.query<{ secuencia: string; huella: string }>(
      "select secuencia, huella from auditoria.registro order by secuencia desc limit 1",
    );
    return { secuencia: Number(rows[0]?.secuencia ?? 0), huella: rows[0]?.huella ?? GENESIS };
  }

  it("REQ-PLA-003: un anclaje publicado en la última secuencia da la cadena íntegra", async () => {
    const { base, db } = await baseConCadena(4);
    const ultimo = await final(base);
    expect(await verificarParaTercerosConListaFija(db, usuario(), {}, { anclajes: [ultimo] })).toEqual({
      estado: "integra",
      hasta: ultimo.secuencia,
      ultimoAnclajeContrastado: ultimo.secuencia,
    });
  });

  it("REQ-PLA-003: un anclaje publicado en la siguiente a la última da rota en esa secuencia, cadena-recortada", async () => {
    const { base, db } = await baseConCadena(4);
    const ultimo = await final(base);
    const anclaje = { secuencia: ultimo.secuencia + 1, huella: "c".repeat(64) };
    expect(await verificarParaTercerosConListaFija(db, usuario(), {}, { anclajes: [anclaje] })).toEqual({
      estado: "rota",
      hasta: ultimo.secuencia,
      primerError: { secuencia: ultimo.secuencia + 1, motivo: "cadena-recortada" },
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: con la cadena vacía y un anclaje en 1, rota en 1 por cadena-recortada", async () => {
    const base = await crearBaseDePrueba();
    abiertas.push(base);
    await base.migrar([{ esquema: "auditoria", carpeta }]);
    const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3 }));
    abiertas.push({ cerrar: () => db.destroy() });
    expect(
      await verificarParaTercerosConListaFija(
        db,
        usuario(),
        {},
        { anclajes: [{ secuencia: 1, huella: "c".repeat(64) }] },
      ),
    ).toEqual({
      estado: "rota",
      hasta: 0,
      primerError: { secuencia: 1, motivo: "cadena-recortada" },
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: con hasta anterior al final y un anclaje posterior, responde solo por el tramo pedido: íntegra", async () => {
    const { base, db } = await baseConCadena(4);
    const ultimo = await final(base);
    const anclaje = { secuencia: ultimo.secuencia + 50, huella: "c".repeat(64) };
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 2 }, { anclajes: [anclaje] })).toEqual({
      estado: "integra",
      hasta: 2,
      ultimoAnclajeContrastado: null,
    });
  });
});

describe("verificarParaTerceros: el intento, el plazo y el corte (T1-269)", () => {
  afterEach(sinGanchos);
  const { iniciada, aceptada, cortada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
  const { llamadas } = TOPE_DE_VERIFICACION_PARA_TERCEROS;
  const autoridadCnrt = { roles: ["cnrt"], empresa: "cnrt" };

  const vencido = () => {
    const controlador = new AbortController();
    controlador.abort();
    return controlador.signal;
  };

  /** El registro del intento y el del corte que se esperan, con la acción y el detalle exactos. */
  function intentoYCorte(registros: FilaDeRegistro[]) {
    const intento = Number(registros[0]?.secuencia);
    expect(registros.map((r) => ({ accion: r.accion, recurso: r.recurso, despues: r.despues }))).toEqual([
      { accion: iniciada, recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS, despues: { autoridad: autoridadCnrt } },
      {
        accion: cortada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: { autoridad: autoridadCnrt, motivo: "tiempo agotado", intento },
      },
    ]);
  }

  it("REQ-PLA-003: el intento se ve con otra conexión antes del primer lote, con la acción y el detalle exactos", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(3);
    const quien = usuario();
    let vistoAntesDelLote: FilaDeRegistro[] | null = null;
    ganchos.antesDelLote = async () => {
      vistoAntesDelLote ??= await registrosDe(base, actorDe(quien));
    };
    await verificarParaTercerosConListaFija(db, quien, { hasta: 3 });
    expect(vistoAntesDelLote).toEqual([
      expect.objectContaining({
        accion: iniciada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: { autoridad: autoridadCnrt },
      }),
    ]);
  });

  it("REQ-PLA-003: con el plazo ya vencido da 503 sin leer ningún lote, con el intento y el corte auditados y sin verificar-cadena", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(3);
    const quien = usuario();
    const error = await rechazo(verificarParaTercerosConListaFija(db, quien, { hasta: 2 }, { plazo: vencido() }));
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 503, codigo: "verificacion-cortada" });
    expect(ganchos.lotes).toBe(0);
    const registros = await registrosDe(base, actorDe(quien));
    intentoYCorte(registros);
    expect(registros.some((r) => r.accion === aceptada)).toBe(false);
    // Nada de la cadena en el corte: ni secuencias verificadas, ni huellas, ni el hasta pedido.
    expect(JSON.stringify(registros[1]?.despues)).not.toMatch(/hasta|huella|resultado/);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: el plazo que vence después del lote N corta tras exactamente N lotes; sin vencer, el mismo pedido termina", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(8);
    const n = 3;
    const quien = usuario();
    const controlador = new AbortController();
    ganchos.despuesDelLote = (lote) => {
      if (lote === n) controlador.abort();
    };
    const error = await rechazo(
      verificarParaTercerosConListaFija(db, quien, {}, { lote: 1, plazo: controlador.signal }),
    );
    expect(error).toMatchObject({ estado: 503, codigo: "verificacion-cortada" });
    expect(ganchos.lotes).toBe(n);
    intentoYCorte(await registrosDe(base, actorDe(quien)));

    sinGanchos();
    const otro = usuario();
    const nunca = new AbortController().signal;
    const resultado = await verificarParaTercerosConListaFija(db, otro, { hasta: 8 }, { lote: 1, plazo: nunca });
    expect(resultado).toEqual({ estado: "integra", hasta: 8, ultimoAnclajeContrastado: null });
    expect(ganchos.lotes).toBeGreaterThan(n);
    const registros = await registrosDe(base, actorDe(otro));
    expect(registros.map((r) => r.accion)).toEqual([iniciada, aceptada]);
    expect(registros[1]?.despues).toEqual({
      autoridad: autoridadCnrt,
      hasta: 8,
      // T1-314: el resultado auditado trae la secuencia del último anclaje contrastado, igual que la respuesta.
      resultado: { estado: "integra", hasta: 8, ultimoAnclajeContrastado: null },
      intento: Number(registros[0]?.secuencia),
    });
  });

  it("REQ-PLA-003: si falla el registro del corte o el del resultado, se lanza ese fallo y el intento cuenta igual para el tope", async () => {
    for (const accion of [cortada, aceptada]) {
      sinGanchos();
      const { base, db } = await baseConCadena(2);
      const quien = usuario();
      await llamadasPrevias(base, quien, llamadas - 1);
      ganchos.fallarAlAuditar = accion;
      const plazo = accion === cortada ? vencido() : undefined;
      const error = await rechazo(verificarParaTercerosConListaFija(db, quien, {}, { plazo }));
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect(String((error as Error).message)).toContain(`falla forzada al auditar ${accion}`);
      ganchos.fallarAlAuditar = null;
      // Las previas no llevan intento: de este pedido queda solo el intento, sin resultado.
      const nuevos = (await registrosDe(base, actorDe(quien))).filter(
        (r) => r.accion !== aceptada || (r.despues as { intento?: number }).intento !== undefined,
      );
      expect(nuevos.map((r) => ({ accion: r.accion, despues: r.despues }))).toEqual([
        { accion: iniciada, despues: { autoridad: autoridadCnrt } },
      ]);
      await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    }
  });

  it("REQ-PLA-003: un statement_timeout (57014) en un lote se propaga sin registrar el corte ni el resultado, y el intento cuenta", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(4);
    const quien = usuario();
    await llamadasPrevias(base, quien, llamadas - 1);
    ganchos.antesDelLote = async (trx) => {
      if (ganchos.lotes === 1) {
        // Antes del lote 2: un lote que tarda más que el statement_timeout de la transacción.
        await sql`set local statement_timeout = '50ms'`.execute(trx as Db);
        await sql`select pg_sleep(2)`.execute(trx as Db);
      }
    };
    const error = await rechazo(verificarParaTercerosConListaFija(db, quien, {}, { lote: 1 }));
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ code: "57014" });
    sinGanchos();
    const registros = await registrosDe(base, actorDe(quien));
    const nuevos = registros.filter(
      (r) => r.accion !== aceptada || (r.despues as { intento?: number }).intento !== undefined,
    );
    expect(nuevos.map((r) => ({ accion: r.accion, despues: r.despues }))).toEqual([
      { accion: iniciada, despues: { autoridad: autoridadCnrt } },
    ]);
    await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
  });

  it("REQ-PLA-003: un 57014 esperando el candado del tope se propaga sin intento y sin leer ningún lote", async () => {
    sinGanchos();
    const { base } = await baseConCadena(2);
    const quien = usuario();
    const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3, statement_timeout: 200 }));
    abiertas.push({ cerrar: () => db.destroy() });
    // Otro pedido del mismo actor (acá, otra conexión) retiene el candado del tope más que el statement_timeout.
    const otro = await base.pool.connect();
    try {
      await otro.query("select pg_advisory_lock(hashtextextended($1, 0))", [
        `auditoria.verificacion-para-terceros/${quien.id}`,
      ]);
      const error = await rechazo(verificarParaTercerosConListaFija(db, quien, {}));
      expect(error).toMatchObject({ code: "57014" });
    } finally {
      await otro.query("select pg_advisory_unlock_all()");
      otro.release();
    }
    expect(ganchos.lotes).toBe(0);
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: los intentos cortados, terminados o con error cuentan para el tope: el siguiente da 429", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(3);
    const quien = usuario();
    for (let i = 0; i < llamadas; i++) {
      const caso = i % 3;
      if (caso === 0) {
        await expect(verificarParaTercerosConListaFija(db, quien, {}, { plazo: vencido() })).rejects.toMatchObject({
          estado: 503,
        });
      } else if (caso === 1) {
        expect(await verificarParaTercerosConListaFija(db, quien, {})).toMatchObject({ estado: "integra" });
      } else {
        ganchos.fallarAlAuditar = aceptada;
        await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toThrow(/falla forzada/);
        ganchos.fallarAlAuditar = null;
      }
    }
    await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    const acciones = (await registrosDe(base, actorDe(quien))).map((r) => r.accion);
    expect(acciones.filter((a) => a === iniciada)).toHaveLength(llamadas);
    expect(acciones.filter((a) => a === limitada)).toHaveLength(1);
  });

  it("REQ-PLA-003: dos procesos a una llamada del tope, en paralelo: uno registra su intento y el otro da 429", async () => {
    sinGanchos();
    const { base } = await baseConCadena(50);
    const quien = usuario();
    await llamadasPrevias(base, quien, llamadas - 1);
    const copias: typeof import("./terceros.ts")[] = [];
    for (let i = 0; i < 2; i++) {
      vi.resetModules();
      copias.push(await import("./terceros.ts"));
    }
    const resultados = await Promise.allSettled(
      copias.map((copia, i) => {
        const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3 }));
        abiertas.push({ cerrar: () => db.destroy() });
        // Una con el plazo vencido (corta) y otra que termina: gane la que gane, el intento cuenta.
        return copia.verificarParaTercerosConListaFija(
          db,
          quien,
          {},
          { lote: 1, plazo: i === 0 ? vencido() : undefined },
        );
      }),
    );
    const estados = resultados.map((r) => (r.status === "fulfilled" ? 200 : (r.reason as { estado?: number }).estado));
    expect(estados.filter((e) => e === 429)).toHaveLength(1);
    expect(estados.filter((e) => e === 200 || e === 503)).toHaveLength(1);
    const acciones = (await registrosDe(base, actorDe(quien))).map((r) => r.accion);
    expect(acciones.filter((a) => a === iniciada)).toHaveLength(1);
  });

  it("REQ-PLA-003: los verificar-cadena sin referencia a un intento (anteriores a T1-269) siguen contando para el tope", async () => {
    sinGanchos();
    const { base, db } = await baseConCadena(2);
    const quien = usuario();
    await llamadasPrevias(base, quien, llamadas);
    await expect(verificarParaTercerosConListaFija(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    expect(ganchos.lotes).toBe(0);
    const intentos = (await registrosDe(base, actorDe(quien))).filter((r) => r.accion === iniciada);
    expect(intentos).toEqual([]);
  });

  it("REQ-PLA-003: dos procesos del mismo usuario por debajo del tope registran los dos su intento, pero recorren de a uno", async () => {
    sinGanchos();
    const { base } = await baseConCadena(5);
    const quien = usuario();
    const intentosDe = async () =>
      (await registrosDe(base, actorDe(quien))).filter((r) => r.accion === iniciada).length;
    const terminadosDe = async () =>
      (await registrosDe(base, actorDe(quien))).filter((r) => r.accion === aceptada).length;
    let recorridos = 0;
    let terminadosAlEmpezarElSegundo: number | null = null;
    ganchos.antesDelLote = async (_trx, cursor) => {
      if (cursor !== null) return;
      recorridos++;
      if (recorridos === 1) {
        // El primer recorrido no sigue hasta que el otro proceso confirmó su intento: el candado del tope ya se
        // soltó, pero el del recorrido lo retiene este.
        while ((await intentosDe()) < 2) await new Promise((listo) => setTimeout(listo, 10));
      } else {
        terminadosAlEmpezarElSegundo = await terminadosDe();
      }
    };
    const copias: typeof import("./terceros.ts")[] = [];
    for (let i = 0; i < 2; i++) {
      vi.resetModules();
      copias.push(await import("./terceros.ts"));
    }
    const resultados = await Promise.all(
      copias.map((copia) => {
        const db: Db = crearDb(crearPool({ url: base.urlApp, max: 3 }));
        abiertas.push({ cerrar: () => db.destroy() });
        return copia.verificarParaTercerosConListaFija(db, quien, {});
      }),
    );
    for (const r of resultados) expect(r).toMatchObject({ estado: "integra" });
    expect(recorridos).toBe(2);
    // El segundo recorrido empezó cuando la transacción del primero ya había confirmado su resultado.
    expect(terminadosAlEmpezarElSegundo).toBe(1);
    expect(await intentosDe()).toBe(2);
  });
});

describe("verificarParaTerceros: la secuencia del último anclaje contrastado (T1-291)", () => {
  /** La huella del registro `secuencia`, leída con otra conexión: la que publica `anclarCabeza()`. */
  async function anclajeEn(base: BaseDePrueba, secuencia: number) {
    const { rows } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = $1",
      [secuencia],
    );
    return { secuencia, huella: rows[0]?.huella ?? "" };
  }

  let base: BaseDePrueba;
  let db: Db;
  let anclajes: { secuencia: number; huella: string }[];
  beforeAll(async () => {
    // La cadena llega al menos a la 4: un anclaje en 4 contrasta un registro, no delata un recorte.
    ({ base, db } = await baseConCadena(4));
    anclajes = [await anclajeEn(base, 2), await anclajeEn(base, 4)];
  });

  it("REQ-PLA-003: con anclajes en 2 y 4 y hasta 4, íntegra trae el 4, sin ninguna huella", async () => {
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes });
    expect(respuesta).toEqual({ estado: "integra", hasta: 4, ultimoAnclajeContrastado: 4 });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
  });

  it("REQ-PLA-003: con hasta 3, el anclaje en 4 no cuenta: íntegra trae el 2", async () => {
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 3 }, { anclajes })).toEqual({
      estado: "integra",
      hasta: 3,
      ultimoAnclajeContrastado: 2,
    });
  });

  it("REQ-PLA-003: sin anclajes dentro de hasta, íntegra trae null", async () => {
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 1 }, { anclajes })).toEqual({
      estado: "integra",
      hasta: 1,
      ultimoAnclajeContrastado: null,
    });
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 })).toEqual({
      estado: "integra",
      hasta: 4,
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: con un anclaje distinto en 4, rota trae el 4: el anclaje contra el que falló la cadena", async () => {
    const distinto = [anclajes[0] as { secuencia: number; huella: string }, { secuencia: 4, huella: "f".repeat(64) }];
    const respuesta = await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes: distinto });
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 4, motivo: "anclaje-distinto" },
      ultimoAnclajeContrastado: 4,
    });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
  });

  it("REQ-PLA-003: con un anclaje distinto en 2, rota trae el 2 y el anclaje en 4 ya no se contrasta", async () => {
    const distinto = [{ secuencia: 2, huella: "f".repeat(64) }, anclajes[1] as { secuencia: number; huella: string }];
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes: distinto })).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 2, motivo: "anclaje-distinto" },
      ultimoAnclajeContrastado: 2,
    });
  });

  it("REQ-PLA-003: un anclaje en 0 contrasta el génesis: distinto, rota en 0 trae el 0; igual, sin otro, íntegra trae el 0", async () => {
    expect(
      await verificarParaTercerosConListaFija(
        db,
        usuario(),
        { hasta: 4 },
        { anclajes: [{ secuencia: 0, huella: "f".repeat(64) }] },
      ),
    ).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 0, motivo: "anclaje-distinto" },
      ultimoAnclajeContrastado: 0,
    });
    expect(
      await verificarParaTercerosConListaFija(
        db,
        usuario(),
        { hasta: 1 },
        { anclajes: [{ secuencia: 0, huella: GENESIS }] },
      ),
    ).toEqual({ estado: "integra", hasta: 1, ultimoAnclajeContrastado: 0 });
  });

  it("REQ-PLA-003: no-existe no trae la secuencia del anclaje", async () => {
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 1_000_000 }, { anclajes })).toEqual({
      estado: "no-existe",
      hasta: 1_000_000,
    });
  });

  it("REQ-PLA-003: el resultado registrado trae la secuencia del último anclaje contrastado, igual que la respuesta", async () => {
    const quien = usuario();
    const respuesta = await verificarParaTercerosConListaFija(db, quien, { hasta: 4 }, { anclajes });
    expect(respuesta).toEqual({ estado: "integra", hasta: 4, ultimoAnclajeContrastado: 4 });
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros.map((r) => r.accion)).toEqual([
      ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada,
      ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada,
    ]);
    expect(registros[1]?.despues).toEqual({
      autoridad: { roles: ["cnrt"], empresa: "cnrt" },
      hasta: 4,
      // T1-314: la misma secuencia que la respuesta (antes, T1-291, el registro no la traía).
      resultado: { estado: "integra", hasta: 4, ultimoAnclajeContrastado: 4 },
      intento: Number(registros[0]?.secuencia),
    });
  });
});

describe("verificarParaTerceros: el último anclaje contrastado con la cadena alterada o recortada (T1-291)", () => {
  it("REQ-PLA-003: un registro alterado en 3, con anclajes en 2 y 4, rota en 3 trae el 2: el 4 no se llegó a contrastar", async () => {
    const { base, db } = await baseConCadena(4);
    const { rows } = await base.pool.query<{ secuencia: string; huella: string }>(
      "select secuencia, huella from auditoria.registro where secuencia in (2, 4) order by secuencia",
    );
    const anclajes = rows.map((r) => ({ secuencia: Number(r.secuencia), huella: r.huella }));
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(`update auditoria.registro set despues = '{"motivo":"tapada"}'::jsonb where secuencia = 3`);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    expect(await verificarParaTercerosConListaFija(db, usuario(), { hasta: 4 }, { anclajes })).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "contenido-alterado" },
      ultimoAnclajeContrastado: 2,
    });
  });

  it("REQ-PLA-003: con un anclaje posterior al final, cadena-recortada trae el último contrastado dentro de la cadena", async () => {
    const { base, db } = await baseConCadena(4);
    const { rows } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = 2",
    );
    const anclajes = [
      { secuencia: 2, huella: rows[0]?.huella ?? "" },
      { secuencia: 5, huella: "c".repeat(64) },
    ];
    expect(await verificarParaTercerosConListaFija(db, usuario(), {}, { anclajes })).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 5, motivo: "cadena-recortada" },
      ultimoAnclajeContrastado: 2,
    });
  });
});

// T1-314 (decisión del 2026-12-15, por delegación de Lorenzo): el registro `verificar-cadena` guarda la secuencia del
// último anclaje contrastado, el mismo valor que la respuesta, para reconstruir contra qué anclaje se contrastó lo que
// recibió la CNRT. Solo la secuencia: nunca la huella del anclaje ni la de un registro (técnico 10.2; ADR 0021).
describe("verificarParaTerceros: el registro guarda el último anclaje contrastado (T1-314)", () => {
  type Anclaje = { secuencia: number; huella: string };

  async function huellaEn(base: BaseDePrueba, secuencia: number) {
    const { rows } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = $1 order by registrado_en limit 1",
      [secuencia],
    );
    return { secuencia, huella: rows[0]?.huella ?? "" };
  }

  /** El `despues` del registro `verificar-cadena` de `quien`, después de su intento. */
  async function resultadoAuditado(base: BaseDePrueba, quien: UsuarioQueVerifica) {
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros.map((r) => r.accion)).toEqual([
      ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada,
      ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada,
    ]);
    return registros[1]?.despues as { resultado: unknown };
  }

  let base: BaseDePrueba;
  let db: Db;
  let anclajes: Anclaje[];
  beforeAll(async () => {
    // La cadena llega al menos a la 4: un anclaje en 4 contrasta un registro, no delata un recorte.
    ({ base, db } = await baseConCadena(4));
    anclajes = [await huellaEn(base, 2), await huellaEn(base, 4)];
  });

  /** Verifica, y comprueba que el resultado auditado es exactamente la respuesta, sin huellas, y que la cadena sigue. */
  async function verificarYAuditar(pedido: { hasta?: number }, conAnclajes: Anclaje[]) {
    const quien = usuario();
    const respuesta = await verificarParaTercerosConListaFija(db, quien, pedido, { anclajes: conAnclajes });
    const { resultado } = await resultadoAuditado(base, quien);
    expect(resultado).toEqual(respuesta);
    sinNadaDeLaCadena(resultado, await huellasDe(base));
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
    return resultado;
  }

  it("REQ-PLA-003: con anclajes en 2 y 4 y hasta 4, el registro guarda ultimoAnclajeContrastado 4", async () => {
    expect(await verificarYAuditar({ hasta: 4 }, anclajes)).toEqual({
      estado: "integra",
      hasta: 4,
      ultimoAnclajeContrastado: 4,
    });
  });

  it("REQ-PLA-003: con hasta 3, el registro guarda ultimoAnclajeContrastado 2", async () => {
    expect(await verificarYAuditar({ hasta: 3 }, anclajes)).toEqual({
      estado: "integra",
      hasta: 3,
      ultimoAnclajeContrastado: 2,
    });
  });

  it("REQ-PLA-003: con un anclaje distinto, el registro de rota guarda la secuencia del anclaje que no coincidió", async () => {
    const distinto = [anclajes[0] as Anclaje, { secuencia: 4, huella: "f".repeat(64) }];
    expect(await verificarYAuditar({ hasta: 4 }, distinto)).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 4, motivo: "anclaje-distinto" },
      ultimoAnclajeContrastado: 4,
    });
  });

  it("REQ-PLA-003: sin anclajes dentro de hasta, el registro guarda ultimoAnclajeContrastado null", async () => {
    expect(await verificarYAuditar({ hasta: 1 }, anclajes)).toEqual({
      estado: "integra",
      hasta: 1,
      ultimoAnclajeContrastado: null,
    });
  });

  it("REQ-PLA-003: el registro de no-existe no lleva la secuencia del anclaje, como la respuesta", async () => {
    expect(await verificarYAuditar({ hasta: 1_000_000 }, anclajes)).toEqual({ estado: "no-existe", hasta: 1_000_000 });
  });

  it("REQ-PLA-003: con el registro 2 repetido y anclajes en 1 y 2, rota en 2 trae el 1: el último anclaje anterior al registro fallido", async () => {
    const repetida = await baseConCadena(4);
    const enRepetida = [await huellaEn(repetida.base, 1), await huellaEn(repetida.base, 2)];
    const cliente = await repetida.base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(
        `insert into auditoria.registro
           select secuencia, registrado_en + interval '1 second', actor, accion, recurso, antes, despues, huella_anterior, huella
           from auditoria.registro where secuencia = 2`,
      );
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    const esperado = {
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 2, motivo: "secuencia-irregular" },
      ultimoAnclajeContrastado: 1,
    };
    const quien = usuario();
    const respuesta = await verificarParaTercerosConListaFija(
      repetida.db,
      quien,
      { hasta: 4 },
      { anclajes: enRepetida },
    );
    expect(respuesta).toEqual(esperado);
    const { resultado } = await resultadoAuditado(repetida.base, quien);
    expect(resultado).toEqual(esperado);
    sinNadaDeLaCadena(resultado, await huellasDe(repetida.base));
  });
});

// T1-308 (ADR 0021, punto 3): lo que exporta `@crm/auditoria` no permite verificar para terceros sin el proveedor de
// anclajes: sin él, una composición equivocada le diría «íntegra» a la CNRT sin anclajes al día.
describe("verificarParaTerceros: sin el proveedor de anclajes no se puede llamar (T1-308)", () => {
  const anclaje = { secuencia: 1, huella: "a".repeat(64) };
  const sinProveedor: [string, unknown][] = [
    ["una lista vacía", { anclajes: [] }],
    ["una lista con anclajes", { anclajes: [anclaje] }],
    ["sin la opción", {}],
    ["sin opciones", undefined],
  ];

  for (const [caso, opciones] of sinProveedor) {
    it(`REQ-PLA-003: con ${caso} lanza un error de programación antes de cualquier sentencia, sin registro y sin contar para el tope`, async () => {
      const { base, db, sentencias } = await baseConCadena(2);
      const filasAntes = await base.pool.query("select secuencia, huella from auditoria.registro order by secuencia");
      sinGanchos();
      const quien = usuario();
      const error = await rechazo(
        verificarParaTerceros(db, quien, {}, opciones as Parameters<typeof verificarParaTerceros>[3]),
      );
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ErrorDeDominio);
      expect((error as Error).message).toMatch(/proveedor de anclajes/);
      expect(sentencias).toEqual([]);
      expect(ganchos.lotes).toBe(0);
      const filasDespues = await base.pool.query("select secuencia, huella from auditoria.registro order by secuencia");
      expect(filasDespues.rows).toEqual(filasAntes.rows);
      expect(await registrosDe(base, actorDe(quien))).toEqual([]);
    });
  }

  it("REQ-PLA-003: el tipo de las opciones exige el proveedor: una lista, nada o sin opciones no compila", () => {
    const db = {} as Db;
    const quien = usuario();
    // Solo se arma la llamada para el chequeo de tipos; no se ejecuta.
    const llamadas = () => [
      // @ts-expect-error: una lista vacía no es el proveedor de anclajes.
      verificarParaTerceros(db, quien, {}, { anclajes: [] }),
      // @ts-expect-error: una lista con anclajes no es el proveedor de anclajes.
      verificarParaTerceros(db, quien, {}, { anclajes: [anclaje] }),
      // @ts-expect-error: sin la opción `anclajes`.
      verificarParaTerceros(db, quien, {}, {}),
      // @ts-expect-error: sin opciones.
      verificarParaTerceros(db, quien, {}),
    ];
    expect(typeof llamadas).toBe("function");
  });

  it("REQ-PLA-003: @crm/auditoria no exporta la entrada con lista fija de los tests", async () => {
    const publico = await import("./index.ts");
    const interno = await import("./terceros.ts");
    expect(typeof interno.verificarParaTercerosConListaFija).toBe("function");
    expect(publico).not.toHaveProperty("verificarParaTercerosConListaFija");
    // Tampoco con otro nombre: ninguna función exportada es la entrada interna.
    const nombres = Object.values(publico).map((v) => (typeof v === "function" ? v.name : null));
    expect(nombres).not.toContain(interno.verificarParaTercerosConListaFija.name);
  });
});

// T1-326 (ADR 0021, puntos 1, 3 y 5): el tope de páginas del listado de anclas (`codigo = "anclas-excedidas"`, T1-325)
// es manipulación del bucket. Al cliente le llega el mismo 503 de siempre; la causa queda en `cause`, para el log de
// quien opera, y distingue la inundación del prefijo de una caída del almacén.
describe("verificarParaTerceros: el tope de páginas de las anclas (T1-326)", () => {
  const fuenteQueFallaAlListar = (error: Error): FuenteDeAnclajes => ({
    listar: () => Promise.reject(error),
    leer: () => Promise.reject(new Error("no se lee ningún anclaje")),
  });

  it("REQ-PLA-003: con el listado en el tope de páginas da el mismo 503 anclajes-no-disponibles, sin registro, y su cause es manipulación", async () => {
    const { base, db } = await baseConCadena(2);
    const quien = usuario();
    const original = Object.assign(new Error("el bucket de anclas pasó el tope de páginas"), {
      codigo: "anclas-excedidas",
    });
    const fuente = fuenteQueFallaAlListar(original);
    const error = await rechazo(verificarParaTerceros(db, quien, {}, { anclajes: () => leerAnclajes(fuente) }));
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ estado: 503, codigo: "anclajes-no-disponibles" });
    // La causa no sale al cliente: ni en el mensaje ni en el cuerpo.
    expect((error as Error).message).not.toMatch(/manipulaci|tope|anclas-excedidas|bucket/);
    expect(JSON.stringify(error)).not.toMatch(/manipulaci|tope|anclas-excedidas|bucket/);
    const causa = (error as Error).cause;
    expect(causa).toBeInstanceOf(AnclajesNoDisponibles);
    expect((causa as AnclajesNoDisponibles).causa).toBe("manipulacion");
    expect((causa as AnclajesNoDisponibles).cause).toBe(original);
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);
  });

  it("REQ-PLA-003: con el almacén caído al listar, el mismo 503 trae en cause una falla del almacén", async () => {
    const { db } = await baseConCadena(2);
    const fuente = fuenteQueFallaAlListar(new Error("S3 no responde"));
    const error = await rechazo(verificarParaTerceros(db, usuario(), {}, { anclajes: () => leerAnclajes(fuente) }));
    expect(error).toMatchObject({ estado: 503, codigo: "anclajes-no-disponibles" });
    const causa = (error as Error).cause;
    expect(causa).toBeInstanceOf(AnclajesNoDisponibles);
    expect((causa as AnclajesNoDisponibles).causa).toBe("almacen");
  });
});
