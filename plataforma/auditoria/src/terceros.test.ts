import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ACCIONES_DE_VERIFICACION_PARA_TERCEROS,
  auditar,
  GENESIS,
  type PedidoDeVerificacionParaTerceros,
  RECURSO_DE_VERIFICACION_PARA_TERCEROS,
  TOPE_DE_VERIFICACION_PARA_TERCEROS,
  type UsuarioQueVerifica,
  verificarCadena,
  verificarParaTerceros,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: { cerrar(): Promise<void> }[] = [];

afterAll(async () => {
  for (const abierta of abiertas.reverse()) await abierta.cerrar();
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
    const respuesta = await verificarParaTerceros(db, usuario(), {});
    // Cuatro registros de la carga: el de esta llamada se agrega después de leer.
    expect(respuesta).toEqual({ estado: "integra", hasta: 4 });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
  });

  it("REQ-PLA-003: verifica hasta la secuencia pedida", async () => {
    const respuesta = await verificarParaTerceros(db, usuario(), { hasta: 2 });
    expect(respuesta).toEqual({ estado: "integra", hasta: 2 });
  });

  it("REQ-PLA-003: una secuencia posterior al final de la cadena da no-existe, sin decir dónde termina", async () => {
    const respuesta = await verificarParaTerceros(db, usuario(), { hasta: 1_000_000 });
    expect(respuesta).toEqual({ estado: "no-existe", hasta: 1_000_000 });
  });

  it("REQ-PLA-003: compara contra los anclajes publicados que le pasa la composición, no contra una huella del pedido", async () => {
    const { rows } = await base.pool.query<{ huella: string }>(
      "select huella from auditoria.registro where secuencia = 3",
    );
    const anclaje = { secuencia: 3, huella: rows[0]?.huella ?? "" };
    expect(await verificarParaTerceros(db, usuario(), { hasta: 4 }, { anclajes: [anclaje] })).toEqual({
      estado: "integra",
      hasta: 4,
    });
    const distinto = { secuencia: 3, huella: "f".repeat(64) };
    const respuesta = await verificarParaTerceros(db, usuario(), { hasta: 4 }, { anclajes: [distinto] });
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "anclaje-distinto" },
    });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
    // Un anclaje posterior al final de la cadena: la cadena se recortó.
    const posterior = { secuencia: 1_000_000, huella: GENESIS };
    expect(await verificarParaTerceros(db, usuario(), {}, { anclajes: [posterior] })).toMatchObject({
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
        verificarParaTerceros(dbOtra, quien, pedido as unknown as PedidoDeVerificacionParaTerceros),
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
    await expect(verificarParaTerceros(db, quien, pedido)).rejects.toMatchObject({ estado: 422 });
    expect(await registrosDe(base, actorDe(quien))).toEqual([]);

    await verificarParaTerceros(db, quien, { hasta: 2 });
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros).toHaveLength(1);
    expect(registros[0]?.despues).toMatchObject({ autoridad: { roles: ["cnrt"], empresa: "cnrt" } });
    expect(JSON.stringify(registros)).not.toContain("JST");
    expect(JSON.stringify(registros)).not.toContain("otra");
  });

  it("REQ-PLA-003: la llamada aceptada queda auditada con quién, la autoridad, hasta qué secuencia y el resultado", async () => {
    const quien = usuario(["cnrt", "consulta"], "cnrt");
    const antes = await verificarCadena(base.db);
    const respuesta = await verificarParaTerceros(db, quien, { hasta: 3 });
    const registros = await registrosDe(base, actorDe(quien));
    expect(registros).toEqual([
      {
        secuencia: String(antes.registros + 1),
        actor: actorDe(quien),
        accion: ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada,
        recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS,
        despues: {
          autoridad: { roles: ["cnrt", "consulta"], empresa: "cnrt" },
          hasta: 3,
          resultado: respuesta,
        },
      },
    ]);
    // El registro de la llamada sigue la cadena.
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: exige la conexión raíz: con una transacción el rechazo se desharía con ella", async () => {
    await expect(enTransaccion(db, (trx) => verificarParaTerceros(trx, usuario(), {}))).rejects.toThrow(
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
    const respuesta = await verificarParaTerceros(db, usuario(), {});
    expect(respuesta).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 2, motivo: "contenido-alterado" },
    });
    sinNadaDeLaCadena(respuesta, await huellasDe(base));
    // Hasta antes del registro alterado, íntegra.
    expect(await verificarParaTerceros(db, usuario(), { hasta: 1 })).toEqual({ estado: "integra", hasta: 1 });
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
    expect(await verificarParaTerceros(db, usuario(), {})).toEqual({
      estado: "rota",
      hasta: 4,
      primerError: { secuencia: 3, motivo: "secuencia-irregular" },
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
      const error = await rechazo(verificarParaTerceros(db, usuario(roles, "via-norte"), {}));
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
        await verificarParaTerceros(db, quien, {});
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
      expect(await verificarParaTerceros(db, quien, {})).toMatchObject({ estado: "integra" });
    }
    for (let i = 0; i < 3; i++) {
      sentencias.length = 0;
      const error = await rechazo(verificarParaTerceros(db, quien, {}));
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 429, codigo: "demasiadas-verificaciones" });
      expect(leyoLaCadena(sentencias)).toBe(false);
    }
    const { aceptada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    expect(await accionesDe(quien)).toEqual([...Array(llamadas).fill(aceptada), limitada]);
  });

  it("REQ-PLA-003: los rechazos por falta de rol cuentan para el tope: el siguiente da 429", async () => {
    const quien = usuario(["consulta"], "via-norte");
    for (let i = 0; i < llamadas; i++) {
      await expect(verificarParaTerceros(db, quien, {})).rejects.toMatchObject({ estado: 403 });
    }
    await expect(verificarParaTerceros(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    await expect(verificarParaTerceros(db, quien, {})).rejects.toMatchObject({ estado: 429 });
    const { rechazada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
    expect(await accionesDe(quien)).toEqual([...Array(llamadas).fill(rechazada), limitada]);
  });

  it("REQ-PLA-003: el tope es por usuario autenticado: A llega al tope y B, con el mismo pedido, sigue recibiendo 200", async () => {
    // Misma empresa y mismo cuerpo: lo único que los distingue es el usuario.
    const a = usuario(["consulta"], "cnrt");
    const b = usuario(["cnrt"], "cnrt");
    const pedido = { hasta: 1 };
    for (let i = 0; i < llamadas; i++) {
      await expect(verificarParaTerceros(db, a, pedido)).rejects.toMatchObject({ estado: 403 });
    }
    await expect(verificarParaTerceros(db, a, pedido)).rejects.toMatchObject({ estado: 429 });
    for (let i = 0; i < 3; i++) {
      expect(await verificarParaTerceros(db, b, pedido)).toEqual({ estado: "integra", hasta: 1 });
    }
    await expect(verificarParaTerceros(db, a, pedido)).rejects.toMatchObject({ estado: 429 });
  });

  it("REQ-PLA-003: con pedidos en paralelo del mismo actor no se pasa el tope", async () => {
    for (const roles of [["cnrt"], ["consulta"]]) {
      const quien = usuario(roles);
      const n = llamadas + 15;
      const resultados = await Promise.allSettled(
        Array.from({ length: n }, () => verificarParaTerceros(db, quien, {})),
      );
      const estados = resultados.map((r) => (r.status === "fulfilled" ? 200 : (r.reason as ErrorDeDominio).estado));
      expect(estados.filter((e) => e !== 429)).toHaveLength(llamadas);
      expect(estados.filter((e) => e === 429)).toHaveLength(n - llamadas);
      for (const e of estados) expect([200, 403, 429]).toContain(e);
      const registros = await registrosDe(base, actorDe(quien));
      expect(registros.length).toBeLessThanOrEqual(llamadas + 1);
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
        verificarParaTerceros(db, quien, {}, { lote: 1 }).finally(() => {
          terminadas++;
        }),
      ),
    );
    await new Promise((listo) => setTimeout(listo, 50));
    await sql`select 1`.execute(db);
    const pendientesAlResponder = pedidos.length - terminadas;
    const resultados = await Promise.all(pedidos);
    for (const r of resultados) expect(r).toMatchObject({ estado: "integra" });
    // La consulta ajena consiguió conexión sin esperar a que se vaciara la cola de verificaciones.
    expect(pendientesAlResponder).toBeGreaterThanOrEqual(pedidos.length - 2);
  });
});
