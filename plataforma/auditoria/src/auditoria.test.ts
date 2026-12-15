import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCION_CONSULTA,
  type Anclaje,
  anclarCabeza,
  asegurarParticiones,
  auditar,
  auditarConsulta,
  comprobarRegistro,
  GENESIS,
  huellaDeRegistro,
  type RegistroDeAuditoria,
  verificarCadena,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: BaseDePrueba[] = [];

/** Base efímera con las migraciones de @crm/auditoria. Cada test que altera la cadena usa la suya. */
async function baseMigrada() {
  const base = await crearBaseDePrueba();
  abiertas.push(base);
  // Como crm_migrador (ADR 0011): la migración 0003 le pasa la propiedad a crm_auditoria, de la que es miembro.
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

type Fila = {
  secuencia: string;
  registrado_en: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  huella_anterior: string;
  huella: string;
  particion: string;
};

async function filas(base: BaseDePrueba) {
  const { rows } = await base.pool.query<Fila>(
    "select *, tableoid::regclass::text as particion from auditoria.registro order by secuencia",
  );
  return rows;
}

/** Corre `sentencia` como superusuario con los triggers apagados (lo que haría un DBA para tapar algo). */
async function saltandoTriggers(base: BaseDePrueba, sentencia: string) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(sentencia);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

/** Corre `sentencia` como crm_auditoria (NOLOGIN): `set role` desde el superusuario de la base de prueba. */
async function comoDueno<F extends Record<string, unknown> = Record<string, unknown>>(
  base: BaseDePrueba,
  sentencia: string,
  parametros: unknown[] = [],
) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query(`set role ${ROLES.auditoria}`);
    return await cliente.query<F>(sentencia, parametros);
  } finally {
    await cliente.query("reset role");
    cliente.release();
  }
}

/**
 * `crear_particiones(desde, meses)` como su dueño, con el mes UTC de `desde` como lo pasaba `asegurarParticiones()`
 * antes de T1-94: la aplicación ya no la ejecuta (solo `asegurar_particiones_siguientes()`).
 */
async function crearParticionesComoDueno(base: BaseDePrueba, desde: Date, meses: number) {
  const { rows } = await comoDueno<{ fallidas: string[] }>(
    base,
    "select auditoria.crear_particiones($1::date, $2::integer) as fallidas",
    [desde.toISOString().slice(0, 10), meses],
  );
  return rows[0]?.fallidas;
}

/**
 * Corre `sentencia` desde un trigger sobre una tabla temporal (pg_trigger_depth() = 2), como lo haría
 * cualquier trigger anidado: lo que el `pg_trigger_depth() > 1` de la versión anterior dejaba pasar.
 */
async function desdeUnTriggerAnidado(base: BaseDePrueba, sentencia: string) {
  const cliente = await base.pool.connect();
  try {
    await cliente.query(`
      create or replace function public.intruso() returns trigger language plpgsql as $$
      begin
        execute tg_argv[0];
        return new;
      end;
      $$`);
    await cliente.query("create temporary table if not exists disparador (x int)");
    await cliente.query("drop trigger if exists intruso on disparador");
    await cliente.query(
      `create trigger intruso before insert on disparador for each row execute function public.intruso(${literal(sentencia)})`,
    );
    await cliente.query("insert into disparador values (1)");
  } finally {
    cliente.release();
  }
}

/** Literal SQL entre comillas simples (solo para sentencias armadas por los tests). */
const literal = (texto: string) => `'${texto.replaceAll("'", "''")}'`;

/** INSERT directo en la auditoría, sin pasar por `auditar()`. */
function insertarDirecto(base: BaseDePrueba, r: RegistroDeAuditoria) {
  return base.pool.query(
    `insert into auditoria.registro
       (secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
    [
      r.secuencia,
      r.registradoEn,
      r.actor,
      r.accion,
      r.recurso,
      r.antes === null ? null : JSON.stringify(r.antes),
      r.despues === null ? null : JSON.stringify(r.despues),
      r.huellaAnterior,
      r.huella,
    ],
  );
}

/** Registro siguiente a `anterior` con su huella bien calculada (lo que haría un intruso prolijo). */
function siguienteCon(
  anterior: RegistroDeAuditoria,
  cambios: Partial<Omit<RegistroDeAuditoria, "huella" | "huellaAnterior" | "secuencia">>,
): RegistroDeAuditoria {
  const contenido = {
    secuencia: anterior.secuencia + 1,
    registradoEn: anterior.registradoEn,
    actor: "usuario:intruso",
    accion: "modificar",
    recurso: "sucesos.suceso/S-1",
    antes: null,
    despues: { estado: "tapado" },
    huellaAnterior: anterior.huella,
    ...cambios,
  };
  return { ...contenido, huella: huellaDeRegistro(contenido) };
}

/** Replacer de JSON.stringify que ordena las claves de cada objeto. */
function clavesOrdenadas(_clave: string, valor: unknown) {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) return valor;
  return Object.fromEntries(Object.entries(valor).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Promesa que se resuelve desde afuera: ordena dos transacciones sin depender de tiempos. */
function senal() {
  let resolver!: () => void;
  const promesa = new Promise<void>((r) => {
    resolver = r;
  });
  return { promesa, resolver };
}

type Pool = ReturnType<typeof crearPool>;

async function cargarTres(base: { db: Kysely<Record<string, never>> }) {
  const registros: RegistroDeAuditoria[] = [];
  for (const [i, accion] of ["crear", "modificar", "cerrar"].entries()) {
    registros.push(
      await auditar(base.db, {
        actor: "usuario:ana",
        accion,
        recurso: "sucesos.suceso/S-1",
        antes: i === 0 ? null : { estado: `paso-${i - 1}` },
        despues: { estado: `paso-${i}`, km: 100 + i, ramal: "C" },
      }),
    );
  }
  return registros;
}

describe("auditar", () => {
  it("REQ-PLA-003: cada registro guarda la huella SHA-256 del anterior y la propia", async () => {
    const base = await baseMigrada();
    const devueltos = await cargarTres(base);

    const guardadas = await filas(base);
    expect(guardadas.map((f) => Number(f.secuencia))).toEqual([1, 2, 3]);
    expect(guardadas.map((f) => f.huella_anterior)).toEqual([GENESIS, guardadas[0]?.huella, guardadas[1]?.huella]);
    for (const fila of guardadas) {
      // Recalculada acá, sin pasar por el código del paquete: SHA-256 de la anterior + el contenido en JSON
      // con las claves ordenadas (jsonb las devuelve en otro orden que el de escritura).
      const contenido = JSON.stringify(
        [
          Number(fila.secuencia),
          fila.registrado_en.toISOString(),
          fila.actor,
          fila.accion,
          fila.recurso,
          fila.antes,
          fila.despues,
        ],
        clavesOrdenadas,
      );
      expect(fila.huella).toBe(createHash("sha256").update(`${fila.huella_anterior}${contenido}`).digest("hex"));
    }
    expect(guardadas[1]).toMatchObject({
      actor: "usuario:ana",
      accion: "modificar",
      recurso: "sucesos.suceso/S-1",
      antes: { estado: "paso-0" },
      despues: { estado: "paso-1", km: 101, ramal: "C" },
    });
    expect(devueltos.map((r) => r.huella)).toEqual(guardadas.map((f) => f.huella));
    expect(devueltos[2]?.registradoEn).toEqual(guardadas[2]?.registrado_en);
  });

  it("REQ-PLA-003: el registro está particionado por mes y cada fila cae en la partición de su mes", async () => {
    const base = await baseMigrada();
    const [registro] = await cargarTres(base);
    const { rows } = await base.pool.query<{ tipo: string }>(
      "select relkind::text as tipo from pg_class where oid = 'auditoria.registro'::regclass",
    );
    expect(rows[0]?.tipo).toBe("p");

    const mes = registro?.registradoEn.toISOString().slice(0, 7).replace("-", "_");
    expect((await filas(base)).map((f) => f.particion)).toEqual(Array(3).fill(`auditoria.registro_${mes}`));
  });

  it("REQ-PLA-003: escribe en la transacción del llamador; si esta se revierte no queda registro y la cadena sigue", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:ana", accion: "crear", recurso: "x/1", despues: { a: 1 } });

    const intento = enTransaccion(base.db, async (trx) => {
      await auditar(trx, { actor: "usuario:ana", accion: "modificar", recurso: "x/1", despues: { a: 2 } });
      throw new Error("falla el caso de uso después de auditar");
    });
    await expect(intento).rejects.toThrow("falla el caso de uso");
    const tercero = await auditar(base.db, { actor: "usuario:ana", accion: "modificar", recurso: "x/1" });

    expect(tercero.secuencia).toBe(2);
    expect((await filas(base)).map((f) => f.accion)).toEqual(["crear", "modificar"]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });

  it("rechaza un registro sin actor, acción o recurso", async () => {
    const base = await baseMigrada();
    await expect(auditar(base.db, { actor: "", accion: "crear", recurso: "x/1" })).rejects.toThrow(/actor/);
    await expect(auditar(base.db, { actor: "a", accion: " ", recurso: "x/1" })).rejects.toThrow(/accion/);
    await expect(auditar(base.db, { actor: "a", accion: "crear", recurso: "" })).rejects.toThrow(/recurso/);
    expect(await filas(base)).toEqual([]);
  });
});

describe("inalterabilidad en la base", () => {
  it("REQ-PLA-003: UPDATE y DELETE sobre la auditoría fallan en la base", async () => {
    const base = await baseMigrada();
    const [registro] = await cargarTres(base);
    const mes = registro?.registradoEn.toISOString().slice(0, 7).replace("-", "_");

    for (const sentencia of [
      "update auditoria.registro set despues = '{}' where secuencia = 2",
      "delete from auditoria.registro where secuencia = 3",
      `update auditoria.registro_${mes} set actor = 'otro'`,
      `delete from auditoria.registro_${mes}`,
      "truncate auditoria.registro",
      `truncate auditoria.registro_${mes}`,
    ]) {
      await expect(base.pool.query(sentencia), sentencia).rejects.toThrow(/inalterable/);
    }
    expect(await filas(base)).toHaveLength(3);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 });
  });

  it("REQ-PLA-003: la cabeza de la cadena no se puede mover, borrar ni vaciar a mano", async () => {
    const base = await baseMigrada();
    await cargarTres(base);

    for (const sentencia of [
      "update auditoria.cabeza set secuencia = 2",
      `update auditoria.cabeza set secuencia = 4, huella = '${"a".repeat(64)}'`,
      "delete from auditoria.cabeza",
      "truncate auditoria.cabeza",
    ]) {
      await expect(base.pool.query(sentencia), sentencia).rejects.toThrow(/cabeza|inalterable/);
    }
    // Desde otro trigger (pg_trigger_depth() > 1) tampoco: solo pasa el UPDATE que marca encadenar().
    await expect(desdeUnTriggerAnidado(base, "update auditoria.cabeza set secuencia = 2")).rejects.toThrow(/cabeza/);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 });
  });

  it("REQ-PLA-003: un trigger sobre una tabla temporal que intenta mover la cabeza es rechazado; encadenar() sí la mueve", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const [, segundo] = await filas(base);

    for (const sentencia of [
      `update auditoria.cabeza set secuencia = 2, huella = '${segundo?.huella}'`,
      "update auditoria.cabeza set secuencia = secuencia",
      "delete from auditoria.cabeza",
    ]) {
      await expect(desdeUnTriggerAnidado(base, sentencia), sentencia).rejects.toThrow(/cabeza/);
    }
    const cuarto = await auditar(base.db, { actor: "usuario:ana", accion: "reabrir", recurso: "sucesos.suceso/S-1" });
    expect(cuarto.secuencia).toBe(4);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 4 });
  });

  it("REQ-PLA-003: un INSERT directo que no sigue a la cabeza de la cadena se rechaza", async () => {
    const base = await baseMigrada();
    await cargarTres(base);

    const insertar = (secuencia: number, anterior: string) =>
      base.pool.query(
        `insert into auditoria.registro (secuencia, registrado_en, actor, accion, recurso, huella_anterior, huella)
         values ($1, now(), 'intruso', 'crear', 'x/1', $2, $3)`,
        [secuencia, anterior, "b".repeat(64)],
      );
    const [, , ultimo] = await filas(base);

    await expect(insertar(3, GENESIS)).rejects.toThrow(/no sigue a la cabeza/);
    await expect(insertar(4, GENESIS)).rejects.toThrow(/no sigue a la cabeza/);
    await expect(insertar(9, ultimo?.huella ?? "")).rejects.toThrow(/no sigue a la cabeza/);
    expect(await filas(base)).toHaveLength(3);
  });
});

describe("fecha controlada por la base", () => {
  it("REQ-PLA-003: un INSERT antedatado con huella correcta se rechaza y la cabeza guarda el último registrado_en", async () => {
    const base = await baseMigrada();
    const [primero, , tercero] = await cargarTres(base);
    if (!primero || !tercero) throw new Error("faltan registros");

    const antedatado = siguienteCon(tercero, { registradoEn: new Date(primero.registradoEn.getTime() - 60_000) });
    await expect(insertarDirecto(base, antedatado)).rejects.toThrow(/registrado_en.*retrocede/);

    const { rows } = await base.pool.query<{ registrado_en: Date }>("select registrado_en from auditoria.cabeza");
    expect(rows[0]?.registrado_en).toEqual(tercero.registradoEn);
    expect(await filas(base)).toHaveLength(3);
  });

  it("REQ-PLA-003: un INSERT posdatado se rechaza: dejaría a toda la auditoría siguiente como antedatada", async () => {
    const base = await baseMigrada();
    const [, , tercero] = await cargarTres(base);
    if (!tercero) throw new Error("faltan registros");

    const posdatado = siguienteCon(tercero, { registradoEn: new Date(Date.now() + 3_600_000) });
    await expect(insertarDirecto(base, posdatado)).rejects.toThrow(/registrado_en.*posterior/);

    const mismoInstante = siguienteCon(tercero, {});
    await insertarDirecto(base, mismoInstante);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 4 });
  });

  it("REQ-PLA-003: verificarCadena informa como error un registrado_en que retrocede", async () => {
    const base = await baseMigrada();
    const [primero, , tercero] = await cargarTres(base);
    if (!primero || !tercero) throw new Error("faltan registros");
    const antedatado = siguienteCon(tercero, { registradoEn: new Date(primero.registradoEn.getTime() - 60_000) });
    const valores = [
      antedatado.secuencia,
      antedatado.registradoEn.toISOString(),
      antedatado.actor,
      antedatado.accion,
      antedatado.recurso,
      JSON.stringify(antedatado.despues),
      antedatado.huellaAnterior,
      antedatado.huella,
    ].map((v) => literal(String(v)));
    await saltandoTriggers(
      base,
      `insert into auditoria.registro
         (secuencia, registrado_en, actor, accion, recurso, despues, huella_anterior, huella)
       values (${valores.join(", ")})`,
    );

    expect(await verificarCadena(base.db)).toMatchObject({
      integra: false,
      registros: 3,
      cabeza: tercero.huella,
      primerError: { secuencia: 4, motivo: expect.stringMatching(/registrado_en.*retrocede/) },
    });
  });
});

describe("huella recalculada por la base", () => {
  it("REQ-PLA-003: la base recalcula la huella con sha256() y rechaza una que no coincide con el contenido", async () => {
    const base = await baseMigrada();
    const [, , tercero] = await cargarTres(base);
    if (!tercero) throw new Error("faltan registros");

    const bueno = siguienteCon(tercero, {});
    const conOtroContenido = { ...bueno, despues: { estado: "otro" } };
    await expect(insertarDirecto(base, conOtroContenido)).rejects.toThrow(/huella/);
    await expect(insertarDirecto(base, { ...bueno, huella: "c".repeat(64) })).rejects.toThrow(/huella/);

    await insertarDirecto(base, bueno);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 4, cabeza: bueno.huella });
  });

  it("REQ-PLA-003: la huella de la base coincide con la de JS en los bordes de números, claves y textos", async () => {
    const base = await baseMigrada();
    const despues = {
      "": "privado BMP",
      "😀": "suplementario",
      "￿": 1,
      𐀀: 2,
      Z: 'comillas " barra \\ salto \n tab \t control \u0001 \u001f separador   ñ 😀 \u007f',
      a: [1e21, 1e-7, 1.5e-7, 123e-20, 0.000001, 1e-6, -0, 5e-324, 1.7976931348623157e308, 1.2345678901234567e19],
      b: [0.1 + 0.2, 100, -42.5, 2 ** 53 + 2, 1e20, 123456789012345680000, -1e-7, 0.5, 1 / 3],
      "": {},
      vacio: [],
      verdad: true,
      falso: false,
      nada: null,
      anidado: { z: { y: [{ b: 1, a: [[], {}, ""] }] } },
    };
    const registro = await auditar(base.db, {
      actor: "usuario:josé 😀",
      accion: 'modificar\t"raro"',
      recurso: "x/ñ ",
      antes: [1, "dos", { tres: 3 }],
      despues,
    });

    expect(registro.secuencia).toBe(1);

    // Claves y textos al azar sobre los rangos donde difieren los órdenes UTF-8 y UTF-16.
    const rangos = [
      [0x20, 0x7e],
      [0xa0, 0x7ff],
      [0xd000, 0xd7ff],
      [0xe000, 0xffff],
      [0x10000, 0x10ffff],
    ] as const;
    const texto = () =>
      Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => {
        const [desde, hasta] = rangos[Math.floor(Math.random() * rangos.length)] ?? [0x61, 0x7a];
        return String.fromCodePoint(desde + Math.floor(Math.random() * (hasta - desde + 1)));
      }).join("");
    const azar = Object.fromEntries(Array.from({ length: 300 }, () => [texto(), texto()]));
    await auditar(base.db, { actor: "sistema:prueba", accion: "crear", recurso: "x/azar", despues: azar });

    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });

  it("REQ-PLA-003: la base escribe los números como JSON.stringify de JS", async () => {
    const base = await baseMigrada();
    const numeros: number[] = [0, -0, 1, -1, 1e21, 1e-7, 1e-6, 5e-324, Number.MAX_VALUE, Number.MIN_VALUE];
    const bits = new DataView(randomBytes(8 * 3000).buffer);
    for (let i = 0; i < 3000; i++) {
      const n = bits.getFloat64(i * 8);
      if (Number.isFinite(n)) numeros.push(n);
    }
    for (let i = 0; i < 2000; i++) {
      const escala = 10 ** (Math.floor(Math.random() * 50) - 25);
      numeros.push(Math.round(Math.random() * 10 ** (1 + (i % 17))) * escala);
    }
    const esperados = numeros.map((n) => JSON.stringify(n));

    const { rows } = await base.pool.query<{ texto: string }>(
      "select auditoria.numero_js(x::float8) as texto from unnest($1::text[]) with ordinality as t(x, i) order by i",
      [esperados],
    );

    const distintos = rows.map((r, i) => [esperados[i], r.texto]).filter(([js, pg]) => js !== pg);
    expect(distintos).toEqual([]);
  });
});

describe("verificarCadena", () => {
  it("REQ-PLA-003: una cadena vacía o intacta verifica, recorriéndola en lotes", async () => {
    const base = await baseMigrada();
    expect(await verificarCadena(base.db)).toEqual({ integra: true, registros: 0, cabeza: GENESIS, primerError: null });

    const registros = [...(await cargarTres(base)), ...(await cargarTres(base))];

    expect(await verificarCadena(base.db, { lote: 2 })).toEqual({
      integra: true,
      registros: 6,
      cabeza: registros[5]?.huella,
      primerError: null,
    });
  });

  it("REQ-PLA-003: la verificación detecta una alteración hecha saltando el trigger como superusuario", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    await saltandoTriggers(
      base,
      `update auditoria.registro set despues = '{"estado": "paso-1", "km": 999, "ramal": "C"}' where secuencia = 2`,
    );

    expect(await verificarCadena(base.db)).toEqual({
      integra: false,
      registros: 1,
      cabeza: expect.any(String),
      primerError: { secuencia: 2, motivo: expect.stringMatching(/contenido.*huella/) },
    });
  });

  it("REQ-PLA-003: detecta un registro alterado aunque el intruso recalcule su huella: se rompe el enlace del siguiente", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const [, segundo] = await filas(base);
    const contenido = JSON.stringify([
      2,
      segundo?.registrado_en.toISOString(),
      "usuario:ana",
      "modificar",
      "sucesos.suceso/S-1",
      { estado: "paso-0" },
      { estado: "otro" },
    ]);
    const huellaFalsa = createHash("sha256").update(`${segundo?.huella_anterior}${contenido}`).digest("hex");
    await saltandoTriggers(
      base,
      `update auditoria.registro set despues = '{"estado": "otro"}', huella = '${huellaFalsa}' where secuencia = 2`,
    );

    expect((await verificarCadena(base.db)).primerError).toEqual({
      secuencia: 3,
      motivo: expect.stringMatching(/enlace/),
    });
  });

  it("REQ-PLA-003: detecta un registro borrado en el medio y uno insertado repetido", async () => {
    const borrado = await baseMigrada();
    await cargarTres(borrado);
    await saltandoTriggers(borrado, "delete from auditoria.registro where secuencia = 2");
    expect((await verificarCadena(borrado.db)).primerError).toEqual({
      secuencia: 2,
      motivo: expect.stringMatching(/falta/),
    });

    const repetido = await baseMigrada();
    await cargarTres(repetido);
    await saltandoTriggers(
      repetido,
      `insert into auditoria.registro
         select secuencia, registrado_en + interval '1 second', actor, accion, recurso, antes, despues, huella_anterior, huella
         from auditoria.registro where secuencia = 2`,
    );
    expect((await verificarCadena(repetido.db, { lote: 2 })).primerError).toEqual({
      secuencia: 2,
      motivo: expect.stringMatching(/repetid/),
    });
  });

  it("REQ-PLA-003: detecta registros borrados al final contrastando con la cabeza", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    await saltandoTriggers(base, "delete from auditoria.registro where secuencia = 3");

    expect(await verificarCadena(base.db)).toMatchObject({
      integra: false,
      registros: 2,
      primerError: { secuencia: 3, motivo: expect.stringMatching(/cabeza/) },
    });
  });
});

/**
 * Base migrada por crm_migrador con un pool que actúa como crm_auditoria (`set role`), el único dueño de las tablas
 * de la auditoría desde T0-42 (ADR 0011). crm_auditoria no tiene LOGIN: se llega con la membresía del migrador.
 */
async function baseConDuenoSinSuperusuario() {
  const base = await crearBaseDePrueba();
  const pool = crearPool({ url: base.urlMigrador, max: 2 });
  pool.on("connect", (cliente) => {
    cliente.query(`set role ${ROLES.auditoria}`).catch(() => undefined);
  });
  abiertas.push({
    ...base,
    async cerrar() {
      await pool.end();
      await base.cerrar();
    },
  });
  await base.migrar([{ esquema: "auditoria", carpeta }]);
  const { rows } = await pool.query<{ rol: string; superusuario: boolean }>(
    "select current_user as rol, (select rolsuper from pg_roles where rolname = current_user) as superusuario",
  );
  expect(rows[0]).toEqual({ rol: ROLES.auditoria, superusuario: false });
  return { base, comoDueno: pool, db: crearDb<Record<string, never>>(pool) };
}

/**
 * Lo que puede hacer el dueño de las tablas sin ser superusuario: apagar los triggers, cambiar el registro
 * `secuencia`, recalcular su huella y la de todos los siguientes, mover la cabeza y volver a prender todo.
 */
async function reescribirDesde(comoDueno: Pool, secuencia: number, despues: unknown) {
  const cliente = await comoDueno.connect();
  try {
    await cliente.query("begin");
    await cliente.query("alter table auditoria.registro disable trigger rechazar_cambios");
    await cliente.query("alter table auditoria.cabeza disable trigger proteger");
    const { rows } = await cliente.query<Fila>("select * from auditoria.registro order by secuencia");
    let anterior = rows.find((f) => Number(f.secuencia) === secuencia - 1)?.huella ?? GENESIS;
    for (const fila of rows.filter((f) => Number(f.secuencia) >= secuencia)) {
      const nuevoDespues = Number(fila.secuencia) === secuencia ? despues : fila.despues;
      const huella = huellaDeRegistro({
        secuencia: Number(fila.secuencia),
        registradoEn: fila.registrado_en,
        actor: fila.actor,
        accion: fila.accion,
        recurso: fila.recurso,
        antes: fila.antes,
        despues: nuevoDespues,
        huellaAnterior: anterior,
      });
      await cliente.query(
        "update auditoria.registro set despues = $1::jsonb, huella_anterior = $2, huella = $3 where secuencia = $4",
        [JSON.stringify(nuevoDespues), anterior, huella, fila.secuencia],
      );
      anterior = huella;
    }
    await cliente.query("update auditoria.cabeza set huella = $1", [anterior]);
    await cliente.query("alter table auditoria.registro enable trigger rechazar_cambios");
    await cliente.query("alter table auditoria.cabeza enable trigger proteger");
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
  }
}

describe("anclaje de la cabeza fuera de la base", () => {
  it("REQ-PLA-003: el dueño de las tablas (crm_auditoria), sin superusuario, reescribe la cadena y la cabeza; solo un anclaje externo lo detecta", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    await cargarTres({ db });
    const publicados: Anclaje[] = [];
    const anclaje = await anclarCabeza(db, async (a) => {
      publicados.push(a);
    });
    expect(publicados).toEqual([anclaje]);
    // ADR 0020: lo anclado es el registro de ancla que `anclarCabeza()` agrega después de los tres, la cabeza.
    expect(anclaje).toMatchObject({ secuencia: 4, huella: (await verificarCadena(db)).cabeza });

    // Borra quién cerró el suceso y rehace la cadena desde ahí.
    await reescribirDesde(comoDueno, 3, { estado: "paso-2", km: 102, ramal: "C", nota: "reescrito" });

    // Contra lo que está en la misma base, la reescritura pasa: por eso hace falta el anclaje.
    expect(await verificarCadena(db)).toMatchObject({ integra: true, registros: 4 });
    // El registro 3 rehecho cambia la huella del 4, el anclado: el anclaje lo delata ahí.
    expect(await verificarCadena(db, { anclajes: publicados })).toMatchObject({
      integra: false,
      registros: 3,
      primerError: { secuencia: 4, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: un anclaje detecta un registro reescrito antes de él, aunque el siguiente esté recalculado", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    await cargarTres({ db });
    const anclaje = await anclarCabeza(db, async () => undefined);
    await reescribirDesde(comoDueno, 2, { estado: "otro" });

    // ADR 0020: el anclado es el registro de ancla (4), después de los tres.
    expect((await verificarCadena(db, { anclajes: [anclaje] })).primerError).toEqual({
      secuencia: 4,
      motivo: expect.stringMatching(/anclaje/),
    });
  });

  it("REQ-PLA-003: un anclaje detecta una cadena recortada aunque la cabeza se haya movido hacia atrás", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const anclaje = await anclarCabeza(base.db, async () => undefined);
    const [, segundo] = await filas(base);
    // Recorta el final: el registro 3 y el de ancla que `anclarCabeza()` agregó después (ADR 0020), el 4.
    await saltandoTriggers(
      base,
      `delete from auditoria.registro where secuencia >= 3;
       update auditoria.cabeza set secuencia = 2, huella = '${segundo?.huella}'`,
    );

    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
    expect(await verificarCadena(base.db, { anclajes: [anclaje] })).toMatchObject({
      integra: false,
      registros: 2,
      primerError: { secuencia: 3, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: con los anclajes publicados una cadena intacta y que siguió creciendo verifica", async () => {
    const base = await baseMigrada();
    // ADR 0020: aun con la cadena vacía se agrega y se ancla un registro de ancla (el 1), no el génesis.
    const vacia = await anclarCabeza(base.db, async () => undefined);
    expect(vacia).toMatchObject({ secuencia: 1, huella: (await verificarCadena(base.db)).cabeza });
    await cargarTres(base);
    const primero = await anclarCabeza(base.db, async () => undefined);
    await cargarTres(base);
    const segundo = await anclarCabeza(base.db, async () => undefined, { anclajes: [vacia, primero] });
    await cargarTres(base);

    // Nueve registros más los tres de ancla.
    expect(await verificarCadena(base.db, { lote: 2, anclajes: [segundo, vacia, primero] })).toMatchObject({
      integra: true,
      registros: 12,
    });
  });

  it("no publica un anclaje si la cadena no verifica, ni acepta un anclaje mal formado", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const publicar = async () => {
      throw new Error("no debería publicar");
    };
    await saltandoTriggers(base, "delete from auditoria.registro where secuencia = 2");
    await expect(anclarCabeza(base.db, publicar)).rejects.toThrow(/no se ancla.*falta el registro 2/);

    await expect(verificarCadena(base.db, { anclajes: [{ secuencia: 1, huella: "x" }] })).rejects.toThrow(/anclaje/);
    await expect(verificarCadena(base.db, { anclajes: [{ secuencia: -1, huella: GENESIS }] })).rejects.toThrow(
      /anclaje/,
    );
    expect(
      (await verificarCadena(base.db, { anclajes: [{ secuencia: 0, huella: "a".repeat(64) }] })).primerError,
    ).toEqual({ secuencia: 0, motivo: expect.stringMatching(/anclaje/) });
  });
});

describe("concurrencia", () => {
  it("REQ-PLA-003: dos transacciones simultáneas no rompen la cadena: la segunda espera a la primera", async () => {
    const base = await baseMigrada();
    const primeraAuditó = senal();
    const soltarPrimera = senal();

    const primera = enTransaccion(base.db, async (trx) => {
      const r = await auditar(trx, { actor: "usuario:a", accion: "crear", recurso: "x/1" });
      primeraAuditó.resolver();
      await soltarPrimera.promesa;
      return r;
    });
    await primeraAuditó.promesa;
    let segundaTerminó = false;
    const segunda = enTransaccion(base.db, async (trx) => {
      const r = await auditar(trx, { actor: "usuario:b", accion: "crear", recurso: "x/2" });
      segundaTerminó = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(segundaTerminó).toBe(false);
    soltarPrimera.resolver();

    const [a, b] = await Promise.all([primera, segunda]);
    expect([a.secuencia, b.secuencia]).toEqual([1, 2]);
    expect(b.huellaAnterior).toBe(a.huella);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });

  it("REQ-PLA-003: muchas transacciones en paralelo dejan una cadena sin huecos ni bifurcaciones", async () => {
    const base = await baseMigrada();

    await Promise.all(
      Array.from({ length: 12 }, (_, t) =>
        enTransaccion(base.db, async (trx) => {
          for (let i = 0; i < 5; i++) {
            await auditar(trx, { actor: `usuario:${t}`, accion: "modificar", recurso: `x/${t}`, despues: { i } });
          }
        }),
      ),
    );

    expect((await filas(base)).map((f) => Number(f.secuencia))).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(await verificarCadena(base.db, { lote: 7 })).toMatchObject({ integra: true, registros: 60 });
  });

  it("REQ-PLA-003: en REPEATABLE READ la transacción que llega tarde falla en lugar de encadenar sobre una cabeza vieja", async () => {
    const base = await baseMigrada();
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/0" });
    const segundaLeyó = senal();
    const otraConfirmó = senal();

    const segunda = base.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        await trx.selectNoFrom((eb) => eb.lit(1).as("uno")).execute(); // fija la foto de la transacción
        segundaLeyó.resolver();
        await otraConfirmó.promesa;
        return auditar(trx, { actor: "usuario:b", accion: "crear", recurso: "x/2" });
      });
    await segundaLeyó.promesa;
    await auditar(base.db, { actor: "usuario:a", accion: "crear", recurso: "x/1" });
    otraConfirmó.resolver();

    await expect(segunda).rejects.toThrow(/serialize|concurrent/i);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });
});

describe("consultas de la CNRT", () => {
  it("REQ-PLA-003: las consultas de la CNRT se auditan con acción consulta", async () => {
    const base = await baseMigrada();

    const registro = await auditarConsulta(base.db, {
      actor: "cnrt:inspector-7",
      recurso: "sucesos.suceso",
      parametros: { ramal: "C", desde: "2026-11-01" },
    });
    await auditarConsulta(base.db, { actor: "cnrt:inspector-7", recurso: "sucesos.suceso/S-1" });

    expect(ACCION_CONSULTA).toBe("consulta");
    expect(registro).toMatchObject({ accion: "consulta", antes: null, despues: { ramal: "C", desde: "2026-11-01" } });
    expect((await filas(base)).map((f) => [f.actor, f.accion, f.recurso, f.despues])).toEqual([
      ["cnrt:inspector-7", "consulta", "sucesos.suceso", { ramal: "C", desde: "2026-11-01" }],
      ["cnrt:inspector-7", "consulta", "sucesos.suceso/S-1", {}],
    ]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
  });
});

describe("particiones", () => {
  it("crear_particiones (como dueño) crea por adelantado las particiones mensuales (en UTC) y es idempotente", async () => {
    const base = await baseMigrada();

    await crearParticionesComoDueno(base, new Date("2031-12-31T23:30:00-03:00"), 3);
    await crearParticionesComoDueno(base, new Date("2032-01-15T00:00:00Z"), 2);

    const { rows } = await base.pool.query<{ nombre: string; limites: string }>(
      `select c.relname as nombre, pg_get_expr(c.relpartbound, c.oid) as limites
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
        where i.inhparent = 'auditoria.registro'::regclass and c.relname like 'registro_203%'
        order by 1`,
    );
    expect(rows.map((r) => r.nombre)).toEqual(["registro_2032_01", "registro_2032_02", "registro_2032_03"]);
    const { rows: hora } = await base.pool.query<{ desde: Date }>(
      `select (regexp_match(pg_get_expr(c.relpartbound, c.oid), '\\(''([^'']+)''\\)'))[1]::timestamptz as desde
         from pg_class c where c.oid = 'auditoria.registro_2032_01'::regclass`,
    );
    expect(hora[0]?.desde.toISOString()).toBe("2032-01-01T00:00:00.000Z");
    await expect(base.pool.query("truncate auditoria.registro_2032_02")).rejects.toThrow(/inalterable/);
  });

  it("REQ-PLA-003: si un mes ya tiene filas en registro_fuera_de_rango, crea igual los meses siguientes y devuelve el que falló", async () => {
    const base = await baseMigrada();
    // Una fila de marzo de 2020 en la partición por defecto: ese mes ya no se puede crear como partición.
    await saltandoTriggers(
      base,
      `insert into auditoria.registro (secuencia, registrado_en, actor, accion, recurso, huella_anterior, huella)
       values (1, '2020-03-15T12:00:00Z', 'sistema:prueba', 'crear', 'x/1', '${GENESIS}', '${"d".repeat(64)}')`,
    );
    expect((await filas(base)).map((f) => f.particion)).toEqual(["auditoria.registro_fuera_de_rango"]);

    const fallidas = await crearParticionesComoDueno(base, new Date("2020-02-10T00:00:00Z"), 4);

    expect(fallidas).toEqual(["registro_2020_03"]);
    const { rows } = await base.pool.query<{ nombre: string }>(
      `select c.relname as nombre from pg_inherits i join pg_class c on c.oid = i.inhrelid
        where i.inhparent = 'auditoria.registro'::regclass and c.relname like 'registro_2020%' order by 1`,
    );
    expect(rows.map((r) => r.nombre)).toEqual(["registro_2020_02", "registro_2020_04", "registro_2020_05"]);
    await expect(base.pool.query("truncate auditoria.registro_2020_04")).rejects.toThrow(/inalterable/);

    // El fallo queda registrado también en el log de la base, como WARNING (lo ve quien corre la función).
    const cliente = await base.pool.connect();
    const avisos: { severidad?: string; mensaje: string }[] = [];
    cliente.on("notice", (aviso) => avisos.push({ severidad: aviso.severity, mensaje: aviso.message ?? "" }));
    try {
      await cliente.query("select auditoria.crear_particiones('2020-02-10', 4)");
    } finally {
      cliente.release();
    }
    expect(avisos).toEqual([{ severidad: "WARNING", mensaje: expect.stringMatching(/registro_2020_03/) }]);
  });
});

/** Un rol de login propio del test, borrado después de la base (los roles son de todo el servidor). */
async function rolDePrueba(base: BaseDePrueba, prefijo: string) {
  const rol = `${prefijo}_${randomBytes(6).toString("hex")}`;
  const clave = randomBytes(12).toString("hex");
  await base.pool.query(`create role ${rol} login nosuperuser nocreatedb nocreaterole password '${clave}'`);
  const url = new URL(base.url);
  url.username = rol;
  url.password = clave;
  const pool = crearPool({ url: url.toString(), max: 2 });
  abiertas[abiertas.indexOf(base)] = {
    ...base,
    async cerrar() {
      await pool.end();
      await base.cerrar();
      const administrador = crearPool({ max: 1 });
      try {
        await administrador.query(`drop role if exists ${rol}`);
      } finally {
        await administrador.end();
      }
    },
  };
  return { rol, pool };
}

const NEGADO = /permission denied|must be owner/;

describe("roles separados: la aplicación no puede tocar la auditoría (ADR 0011)", () => {
  it("REQ-PLA-003: crm_auditoria es dueño del esquema, las tablas, las particiones, los índices y las funciones", async () => {
    const base = await baseMigrada();
    await crearParticionesComoDueno(base, new Date("2033-01-01T00:00:00Z"), 1);

    const { rows } = await base.pool.query<{ objeto: string; dueno: string }>(
      `select 'esquema auditoria' as objeto, nspowner::regrole::text as dueno from pg_namespace where nspname = 'auditoria'
       union all
       select 'relación ' || c.relname, c.relowner::regrole::text
         from pg_class c where c.relnamespace = 'auditoria'::regnamespace
       union all
       select 'función ' || p.oid::regprocedure::text, p.proowner::regrole::text
         from pg_proc p where p.pronamespace = 'auditoria'::regnamespace`,
    );

    expect(rows.map((r) => r.objeto)).toEqual(
      expect.arrayContaining([
        "esquema auditoria",
        "relación registro",
        "relación cabeza",
        "relación registro_fuera_de_rango",
        "relación registro_2033_01",
        "función auditoria.tomar_cabeza()",
        "función auditoria.crear_particiones(date,integer)",
        "función auditoria.asegurar_particiones_siguientes()",
        "función auditoria.encadenar()",
      ]),
    );
    expect(rows.filter((r) => r.dueno !== ROLES.auditoria)).toEqual([]);
  });

  it("REQ-PLA-003: tomar_cabeza, crear_particiones, asegurar_particiones_siguientes y encadenar son SECURITY DEFINER con search_path fijo; las auxiliares fijan el suyo", async () => {
    const base = await baseMigrada();
    const { rows } = await base.pool.query<{ funcion: string; definer: boolean; config: string[] | null }>(
      `select proname as funcion, prosecdef as definer, proconfig as config
         from pg_proc where pronamespace = 'auditoria'::regnamespace order by 1`,
    );
    const de = (nombre: string) => rows.find((r) => r.funcion === nombre);

    expect(rows.filter((r) => r.definer).map((r) => r.funcion)).toEqual([
      "asegurar_particiones_siguientes",
      "crear_particiones",
      "encadenar",
      "tomar_cabeza",
    ]);
    for (const nombre of ["asegurar_particiones_siguientes", "crear_particiones", "encadenar", "tomar_cabeza"]) {
      expect(de(nombre)?.config, nombre).toEqual(["search_path=pg_catalog, auditoria, pg_temp"]);
    }
    // proteger_cabeza mira current_user: si fuera SECURITY DEFINER, siempre vería a crm_auditoria.
    expect(de("proteger_cabeza")).toMatchObject({ definer: false });
    for (const nombre of ["vuelve_al_double", "numero_js", "clave_utf16", "json_canonico", "huella_de"]) {
      expect(de(nombre)?.config, nombre).toEqual(["search_path=pg_catalog, pg_temp"]);
    }
  });

  it("REQ-PLA-003: crm_app tiene solo INSERT y SELECT en registro y EXECUTE en tomar_cabeza y asegurar_particiones_siguientes (no en crear_particiones); nada en cabeza", async () => {
    const base = await baseMigrada();

    const { rows: tablas } = await base.poolApp.query<{ objeto: string; privilegio: string }>(
      `select t.objeto, p.privilegio
         from unnest(array['auditoria.registro', 'auditoria.cabeza', 'auditoria.registro_fuera_de_rango']) t(objeto)
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(privilegio)
        where has_table_privilege(t.objeto, p.privilegio)
        order by 1, 2`,
    );
    expect(tablas).toEqual([
      { objeto: "auditoria.registro", privilegio: "INSERT" },
      { objeto: "auditoria.registro", privilegio: "SELECT" },
    ]);

    const { rows: permisos } = await base.poolApp.query<Record<string, boolean | string>>(
      `select current_user as rol,
              has_table_privilege('auditoria.registro', 'UPDATE') as update_registro,
              has_table_privilege('auditoria.registro', 'DELETE') as delete_registro,
              has_table_privilege('auditoria.cabeza', 'UPDATE') as update_cabeza,
              has_table_privilege('auditoria.cabeza', 'DELETE') as delete_cabeza,
              has_schema_privilege('auditoria', 'USAGE') as uso,
              has_schema_privilege('auditoria', 'CREATE') as crear,
              has_function_privilege('auditoria.tomar_cabeza()', 'EXECUTE') as tomar_cabeza,
              has_function_privilege('auditoria.crear_particiones(date, integer)', 'EXECUTE') as crear_particiones,
              has_function_privilege('auditoria.asegurar_particiones_siguientes()', 'EXECUTE') as asegurar_siguientes,
              has_function_privilege('auditoria.encadenar()', 'EXECUTE') as encadenar`,
    );
    expect(permisos[0]).toEqual({
      rol: ROLES.app,
      update_registro: false,
      delete_registro: false,
      update_cabeza: false,
      delete_cabeza: false,
      uso: true,
      crear: false,
      tomar_cabeza: true,
      crear_particiones: false,
      asegurar_siguientes: true,
      encadenar: false,
    });

    // Sin privilegios por defecto en el esquema: solo grants explícitos (precisión del ADR 0011).
    const { rows: porDefecto } = await base.pool.query(
      "select 1 from pg_default_acl where defaclnamespace = 'auditoria'::regnamespace",
    );
    expect(porDefecto).toEqual([]);
  });

  it("REQ-PLA-003: como crm_app auditar() encadena; UPDATE, DELETE, TRUNCATE, tomar la cabeza a mano o apagar triggers se niegan", async () => {
    const base = await baseMigrada();
    const registros = await cargarTres({ db: base.dbApp });

    expect(registros.map((r) => r.secuencia)).toEqual([1, 2, 3]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3, cabeza: registros[2]?.huella });

    for (const sentencia of [
      "update auditoria.registro set actor = 'otro'",
      "delete from auditoria.registro",
      "truncate auditoria.registro",
      "update auditoria.cabeza set secuencia = 0",
      "delete from auditoria.cabeza",
      "select secuencia from auditoria.cabeza for update",
      "alter table auditoria.registro disable trigger rechazar_cambios",
      "alter table auditoria.cabeza disable trigger proteger",
    ]) {
      await expect(base.poolApp.query(sentencia), sentencia).rejects.toThrow(NEGADO);
    }
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 });
  });

  it("REQ-PLA-003: como crm_app muchas transacciones en paralelo encadenan sin huecos: tomar_cabeza() bloquea la cabeza", async () => {
    const base = await baseMigrada();

    await Promise.all(
      Array.from({ length: 8 }, (_, t) =>
        enTransaccion(base.dbApp, async (trx) => {
          for (let i = 0; i < 3; i++) {
            await auditar(trx, { actor: `usuario:${t}`, accion: "modificar", recurso: `x/${t}`, despues: { i } });
          }
        }),
      ),
    );

    expect((await filas(base)).map((f) => Number(f.secuencia))).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(await verificarCadena(base.db, { lote: 5 })).toMatchObject({ integra: true, registros: 24 });
  });

  it("REQ-PLA-003: como crm_app, asegurarParticiones() crea el mes actual de la base y los 12 siguientes, de crm_auditoria, y nada más", async () => {
    const base = await baseMigrada();
    // Los meses (UTC) según la hora de la base: el actual y los 12 siguientes, más el decimocuarto que no va.
    const { rows: meses } = await base.pool.query<{ nombre: string }>(
      `select format('registro_%s', to_char(date_trunc('month', now() at time zone 'UTC') + make_interval(months => i), 'YYYY_MM')) as nombre
         from generate_series(0, 13) i order by i`,
    );
    const esperadas = meses.slice(0, 13).map((m) => m.nombre);
    const decimocuarto = meses[13]?.nombre;
    // La migración ya dejó creados esos 13: se borran el actual y el último para ver que la función los repone.
    await base.pool.query(`drop table auditoria.${esperadas[0]}, auditoria.${esperadas[12]}`);

    expect(await asegurarParticiones(base.dbApp)).toEqual([]);
    expect(await asegurarParticiones(base.dbApp)).toEqual([]);

    const { rows } = await base.pool.query<{ nombre: string; dueno: string }>(
      `select c.relname as nombre, c.relowner::regrole::text as dueno
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
        where i.inhparent = 'auditoria.registro'::regclass and c.relname <> 'registro_fuera_de_rango' order by 1`,
    );
    expect(rows).toEqual(esperadas.map((nombre) => ({ nombre, dueno: ROLES.auditoria })));
    expect(rows.map((r) => r.nombre)).not.toContain(decimocuarto);
    const { rows: app } = await base.poolApp.query<{ puede: boolean }>(
      `select has_table_privilege('auditoria.${esperadas[0]}', 'UPDATE')
           or has_table_privilege('auditoria.${esperadas[0]}', 'DELETE') as puede`,
    );
    expect(app[0]?.puede).toBe(false);
    await expect(base.pool.query(`truncate auditoria.${esperadas[12]}`)).rejects.toThrow(/inalterable/);

    // La aplicación no elige desde cuándo ni cuántas: crear_particiones(desde, meses) ya no es suya.
    await expect(base.poolApp.query("select auditoria.crear_particiones('2040-01-01', 1)")).rejects.toThrow(NEGADO);
    const { rows: lejana } = await base.pool.query("select to_regclass('auditoria.registro_2040_01') as r");
    expect(lejana).toEqual([{ r: null }]);
  });

  it("REQ-PLA-003: proteger_cabeza solo deja mover la cabeza a crm_auditoria: un rol con UPDATE y la marca de encadenar() es rechazado por el trigger", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const [, segundo] = await filas(base);
    const { rol, pool } = await rolDePrueba(base, "intruso");
    await base.pool.query(`
      grant usage on schema auditoria to ${rol};
      grant select, update, delete on auditoria.cabeza to ${rol};
      create table public.disparador (secuencia bigint, huella text);
      grant insert on public.disparador to ${rol};
      -- Desde un trigger (pg_trigger_depth() > 1) y con la marca exacta que fija encadenar(): lo que T0-36 dejaba pasar.
      create function public.mover_cabeza() returns trigger language plpgsql as $$
      begin
        perform set_config('auditoria.marca_de_encadenar',
          format('%s/%s/%s', pg_current_xact_id(), new.secuencia, new.huella), true);
        update auditoria.cabeza set secuencia = new.secuencia, huella = new.huella;
        return new;
      end $$;
      create trigger mover before insert on public.disparador for each row execute function public.mover_cabeza();`);

    const { rows } = await pool.query<{ puede: boolean }>(
      "select has_table_privilege('auditoria.cabeza', 'UPDATE') and has_table_privilege('auditoria.cabeza', 'DELETE') as puede",
    );
    expect(rows[0]?.puede).toBe(true); // no lo frena la falta de privilegio: lo frena el trigger

    const ERROR_DEL_TRIGGER = /auditoria\.cabeza solo avanza al insertar en auditoria\.registro/;
    await expect(pool.query("insert into public.disparador values (2, $1)", [segundo?.huella])).rejects.toThrow(
      ERROR_DEL_TRIGGER,
    );
    await expect(pool.query("update auditoria.cabeza set secuencia = 2")).rejects.toThrow(ERROR_DEL_TRIGGER);
    await expect(pool.query("delete from auditoria.cabeza")).rejects.toThrow(ERROR_DEL_TRIGGER);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3 });
  });

  it("REQ-PLA-003: las funciones auxiliares de la huella no usan funciones falsas del search_path de quien las llama", async () => {
    const base = await baseMigrada();
    await base.pool.query(`
      create schema falso;
      create function falso.sha256(bytea) returns bytea language sql immutable as $$ select '\\x00'::bytea $$;
      create function falso.encode(bytea, text) returns text language sql immutable as $$ select 'falso' $$;
      create function falso.jsonb_typeof(jsonb) returns text language sql immutable as $$ select 'null' $$;
      create function falso.length(bytea) returns integer language sql immutable as $$ select 0 $$;
      create function falso.length(text) returns integer language sql immutable as $$ select 0 $$;`);
    const contenido = {
      secuencia: 1,
      registradoEn: new Date("2026-11-27T12:00:00.123Z"),
      actor: "usuario:ana",
      accion: "crear",
      recurso: "x/1",
      antes: null,
      despues: { b: "ñ", a: [1.5, 0.1, 1e21], "": true },
      huellaAnterior: GENESIS,
    };

    const cliente = await base.pool.connect();
    try {
      // Quien llama pone su esquema antes que pg_catalog: sin search_path propio, las auxiliares usarían lo falso.
      await cliente.query("set search_path = falso, pg_catalog");
      const { rows } = await cliente.query<{ huella: string; numero: string; clave: string }>(
        `select auditoria.huella_de($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8) as huella,
                auditoria.numero_js(0.1) as numero,
                pg_catalog.encode(auditoria.clave_utf16(U&'\\E000'), 'hex') as clave`,
        [
          contenido.secuencia,
          contenido.registradoEn,
          contenido.actor,
          contenido.accion,
          contenido.recurso,
          null,
          JSON.stringify(contenido.despues),
          contenido.huellaAnterior,
        ],
      );
      expect(rows[0]).toEqual({ huella: huellaDeRegistro(contenido), numero: "0.1", clave: "f58080" });
    } finally {
      await cliente.query("reset search_path");
      cliente.release();
    }
  });

  it("REQ-PLA-003: json_canonico y vuelve_al_double, llamadas directo, tampoco usan funciones falsas del search_path de quien llama", async () => {
    const base = await baseMigrada();
    await base.pool.query(`
      create schema falso;
      create function falso.jsonb_typeof(jsonb) returns text language sql immutable as $$ select 'null' $$;
      create function falso.length(text) returns integer language sql immutable as $$ select 0 $$;`);

    const cliente = await base.pool.connect();
    try {
      await cliente.query("set search_path = falso, pg_catalog");
      // Con el jsonb_typeof falso, json_canonico devolvería el texto de jsonb (con espacios); con el length falso,
      // 1000e306 no se reconocería fuera del rango de float8 y el cast daría error en lugar de false.
      const { rows } = await cliente.query<{ json: string; vuelve: boolean }>(
        `select auditoria.json_canonico('{"b": 1, "a": [2, "x"]}'::jsonb) as json,
                auditoria.vuelve_al_double(1000, 306, 1) as vuelve`,
      );
      expect(rows[0]).toEqual({ json: '{"a":[2,"x"],"b":1}', vuelve: false });
    } finally {
      await cliente.query("reset search_path");
      cliente.release();
    }
  });

  it("REQ-PLA-003: ninguna función de auditoria queda ejecutable por PUBLIC; crm_app solo ejecuta tomar_cabeza y asegurar_particiones_siguientes", async () => {
    const base = await baseMigrada();

    const { rows: publicas } = await base.pool.query<{ funcion: string }>(
      `select p.oid::regprocedure::text as funcion
         from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.pronamespace = 'auditoria'::regnamespace and a.grantee = 0
        order by 1`,
    );
    expect(publicas).toEqual([]);

    const { rows: ejecutables } = await base.poolApp.query<{ funcion: string }>(
      `select p.oid::regprocedure::text as funcion from pg_proc p
        where p.pronamespace = 'auditoria'::regnamespace and has_function_privilege(p.oid, 'EXECUTE')
        order by 1`,
    );
    expect(ejecutables.map((r) => r.funcion)).toEqual([
      "auditoria.asegurar_particiones_siguientes()",
      "auditoria.tomar_cabeza()",
    ]);
  });

  it("REQ-PLA-003: como dueño, crear_particiones rechaza meses fuera de 1 a 24 y fechas no finitas o antes de Cristo sin crear ninguna partición", async () => {
    const base = await baseMigrada();
    // Desde T1-94 crm_app no ejecuta crear_particiones: la llama el dueño (migraciones y tests).
    const cuantas = async () =>
      Number(
        (
          await base.pool.query<{ n: string }>(
            "select count(*) as n from pg_inherits where inhparent = 'auditoria.registro'::regclass",
          )
        ).rows[0]?.n,
      );
    const antes = await cuantas();

    for (const meses of [0, -1, 25, 10_000]) {
      await expect(
        comoDueno(base, "select auditoria.crear_particiones('2040-01-01', $1)", [meses]),
        String(meses),
      ).rejects.toThrow(/meses tiene que estar entre 1 y 24/);
    }
    await expect(comoDueno(base, "select auditoria.crear_particiones('2040-01-01', null)")).rejects.toThrow(
      /meses tiene que estar entre 1 y 24/,
    );
    // Una fecha antes de Cristo da el mismo nombre (to_char 'YYYY_MM') que el mes real y lo dejaría ocupado.
    for (const desde of ["2040-03-01 BC", "infinity", "-infinity"]) {
      await expect(comoDueno(base, "select auditoria.crear_particiones($1::date, 1)", [desde]), desde).rejects.toThrow(
        /desde tiene que ser una fecha finita desde el año 1/,
      );
    }
    expect(await cuantas()).toBe(antes);
    expect(await crearParticionesComoDueno(base, new Date("2040-01-01T00:00:00Z"), 24)).toEqual([]);
    expect(await cuantas()).toBe(antes + 24);
  });
});

/** Lo que un módulo guarda de lo que le devolvió `auditar()` para comprobarlo después (ADR 0017, opción D). */
const guardado = (r: { secuencia: number; huella: string }) => ({ secuencia: r.secuencia, huella: r.huella });

/** La secuencia y la huella que la base tiene hoy para el registro comprobado, o un error si no está (`no-existe`). */
function enLaBase(resultado: Awaited<ReturnType<typeof comprobarRegistro>>): { secuencia: number; huella: string } {
  if (resultado.estado === "no-existe") throw new Error(`el registro ${resultado.secuencia} no existe`);
  if (resultado.estado === "coincide") return resultado.registro;
  return { secuencia: resultado.secuencia, huella: resultado.huella };
}

describe("comprobarRegistro", () => {
  it("REQ-PLA-003: un registro intacto coincide y devuelve su contenido, también como crm_app y con anclajes", async () => {
    const base = await baseMigrada();
    const registros = await cargarTres({ db: base.dbApp });
    const [primero, segundo, tercero] = registros;
    if (!primero || !segundo || !tercero) throw new Error("faltan registros");

    // Como crm_app: le alcanza el SELECT que ya tiene sobre auditoria.registro.
    expect(await comprobarRegistro(base.dbApp, guardado(segundo))).toEqual({
      estado: "coincide",
      registro: {
        secuencia: 2,
        registradoEn: segundo.registradoEn,
        actor: "usuario:ana",
        accion: "modificar",
        recurso: "sucesos.suceso/S-1",
        antes: { estado: "paso-0" },
        despues: { estado: "paso-1", km: 101, ramal: "C" },
        huellaAnterior: primero.huella,
        huella: segundo.huella,
      },
    });
    const anclaje = await anclarCabeza(base.db, async () => undefined);
    await cargarTres(base);
    for (const r of registros) {
      const resultado = await comprobarRegistro(base.dbApp, guardado(r), { anclajes: [anclaje], lote: 1 });
      expect(resultado.estado, String(r.secuencia)).toBe("coincide");
    }
    // Dentro de una transacción del llamador comprueba con lo que esa transacción ve.
    await enTransaccion(base.dbApp, async (trx) => {
      expect((await comprobarRegistro(trx, guardado(tercero))).estado).toBe("coincide");
    });
    // No escribe nada: la cadena sigue igual y la cabeza no se movió (seis registros más el de ancla, ADR 0020).
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 7 });
  });

  it("REQ-PLA-003: un registro alterado saltando los triggers da huella-distinta sin su contenido, sin lanzar", async () => {
    const base = await baseMigrada();
    const [, segundo] = await cargarTres(base);
    if (!segundo) throw new Error("falta el registro 2");
    await saltandoTriggers(
      base,
      `update auditoria.registro set despues = '{"estado": "paso-1", "km": 999, "ramal": "C"}' where secuencia = 2`,
    );

    // Técnico 9.1.4 y 9.2.5: lo que la cadena ya no respalda no sale como registro de la auditoría.
    expect(await comprobarRegistro(base.db, guardado(segundo))).toEqual({
      estado: "huella-distinta",
      secuencia: 2,
      huella: segundo.huella,
      motivo: expect.stringMatching(/contenido.*huella/),
    });
  });

  it("REQ-PLA-003: una huella guardada que no es la del registro da huella-distinta", async () => {
    const base = await baseMigrada();
    const [, segundo] = await cargarTres(base);
    if (!segundo) throw new Error("falta el registro 2");

    expect(await comprobarRegistro(base.db, { secuencia: 2, huella: "a".repeat(64) })).toEqual({
      estado: "huella-distinta",
      secuencia: 2,
      huella: segundo.huella,
      motivo: expect.stringMatching(/huella guardada/),
    });
  });

  it("REQ-PLA-003: una secuencia inexistente da no-existe; una secuencia o huella mal formada es un error de uso", async () => {
    const base = await baseMigrada();
    expect(await comprobarRegistro(base.db, { secuencia: 1, huella: GENESIS })).toEqual({
      estado: "no-existe",
      secuencia: 1,
    });
    await cargarTres(base);
    expect(await comprobarRegistro(base.db, { secuencia: 4, huella: GENESIS })).toEqual({
      estado: "no-existe",
      secuencia: 4,
    });

    for (const pedido of [
      { secuencia: 0, huella: GENESIS },
      { secuencia: 1.5, huella: GENESIS },
      { secuencia: 1, huella: "x" },
    ]) {
      await expect(comprobarRegistro(base.db, pedido), JSON.stringify(pedido)).rejects.toThrow(/registro a comprobar/);
    }
    await expect(
      comprobarRegistro(base.db, { secuencia: 1, huella: GENESIS }, { anclajes: [{ secuencia: 1, huella: "x" }] }),
    ).rejects.toThrow(/anclaje/);
  });

  it("REQ-PLA-003: un registro anterior alterado da cadena-rota con el primer error, aunque el pedido esté intacto", async () => {
    const alterado = await baseMigrada();
    const [, , tercero] = await cargarTres(alterado);
    if (!tercero) throw new Error("falta el registro 3");
    await saltandoTriggers(alterado, `update auditoria.registro set actor = 'usuario:otro' where secuencia = 1`);
    expect(await comprobarRegistro(alterado.db, guardado(tercero))).toEqual({
      estado: "cadena-rota",
      secuencia: 3,
      huella: tercero.huella,
      primerError: { secuencia: 1, motivo: expect.stringMatching(/contenido.*huella/) },
    });

    const borrado = await baseMigrada();
    const [, , otroTercero] = await cargarTres(borrado);
    if (!otroTercero) throw new Error("falta el registro 3");
    await saltandoTriggers(borrado, "delete from auditoria.registro where secuencia = 2");
    expect(await comprobarRegistro(borrado.db, guardado(otroTercero))).toEqual({
      estado: "cadena-rota",
      secuencia: 3,
      huella: otroTercero.huella,
      primerError: { secuencia: 2, motivo: expect.stringMatching(/falta/) },
    });
  });

  it("REQ-PLA-003: un registro anterior reescrito con su huella recalculada rompe el enlace del pedido: cadena-rota", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    const [, segundo, tercero] = await cargarTres({ db });
    if (!segundo || !tercero) throw new Error("faltan registros");
    // Solo el registro 2, sin rehacer el 3: el enlace del 3 ya no apunta a la huella del 2.
    const contenido = { ...segundo, despues: { estado: "otro" } };
    const cliente = await comoDueno.connect();
    try {
      await cliente.query("alter table auditoria.registro disable trigger rechazar_cambios");
      await cliente.query("update auditoria.registro set despues = $1::jsonb, huella = $2 where secuencia = 2", [
        JSON.stringify(contenido.despues),
        huellaDeRegistro(contenido),
      ]);
      await cliente.query("alter table auditoria.registro enable trigger rechazar_cambios");
    } finally {
      cliente.release();
    }

    expect(await comprobarRegistro(db, guardado(tercero))).toEqual({
      estado: "cadena-rota",
      secuencia: 3,
      huella: tercero.huella,
      primerError: { secuencia: 3, motivo: expect.stringMatching(/enlace/) },
    });
  });

  it("REQ-PLA-003: la cadena reescrita desde el registro y con la cabeza movida se detecta con un anclaje publicado", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    const [, segundo] = await cargarTres({ db });
    if (!segundo) throw new Error("falta el registro 2");
    const anclaje = await anclarCabeza(db, async () => undefined);

    await reescribirDesde(comoDueno, 2, { estado: "otro" });
    // Con la huella que guardó el módulo, la reescritura ya se nota.
    const reescrito = await comprobarRegistro(db, guardado(segundo));
    expect(reescrito).toEqual({
      estado: "huella-distinta",
      secuencia: 2,
      huella: expect.not.stringMatching(segundo.huella),
      motivo: expect.stringMatching(/huella guardada/),
    });

    // Si también se reescribió lo que guardó el módulo, contra la base sola pasa: solo el anclaje lo delata.
    const tapado = guardado(enLaBase(reescrito));
    expect(await comprobarRegistro(db, tapado)).toMatchObject({
      estado: "coincide",
      registro: { secuencia: 2, despues: { estado: "otro" } },
    });
    // Con el anclaje, el contenido reescrito ya no sale como registro de la auditoría. Lo anclado es el registro de
    // ancla (ADR 0020), el 4: ahí se delata.
    expect(await comprobarRegistro(db, tapado, { anclajes: [anclaje] })).toEqual({
      estado: "cadena-rota",
      secuencia: 2,
      huella: tapado.huella,
      primerError: { secuencia: 4, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: con anclajes empieza por el último anterior al registro y lo exige con la huella publicada", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    await cargarTres({ db });
    // El anclado es el registro de ancla (ADR 0020), el 4; los tres siguientes son del 5 al 7.
    const anclaje = await anclarCabeza(db, async () => undefined);
    expect(anclaje.secuencia).toBe(4);
    const [, sexto] = await cargarTres({ db });
    if (!sexto) throw new Error("falta el registro 6");
    expect((await comprobarRegistro(db, guardado(sexto), { anclajes: [anclaje] })).estado).toBe("coincide");

    // Reescribir desde el 3 cambia la huella del registro anclado: no se puede empezar por él.
    await reescribirDesde(comoDueno, 3, { estado: "otro" });
    const tapado = guardado(enLaBase(await comprobarRegistro(db, guardado(sexto))));
    expect((await comprobarRegistro(db, tapado)).estado).toBe("coincide");
    expect(await comprobarRegistro(db, tapado, { anclajes: [anclaje] })).toMatchObject({
      estado: "cadena-rota",
      primerError: { secuencia: 4, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: un registro borrado entre el pedido y el anclaje siguiente da cadena-rota aunque la cadena siga", async () => {
    const base = await baseMigrada();
    const [, segundo] = await cargarTres(base);
    if (!segundo) throw new Error("falta el registro 2");
    const anclaje = await anclarCabeza(base.db, async () => undefined);
    await cargarTres(base);
    await saltandoTriggers(base, "delete from auditoria.registro where secuencia = 3");

    expect((await comprobarRegistro(base.db, guardado(segundo))).estado).toBe("coincide");
    expect(await comprobarRegistro(base.db, guardado(segundo), { anclajes: [anclaje] })).toMatchObject({
      estado: "cadena-rota",
      primerError: { secuencia: 3, motivo: expect.stringMatching(/falta el registro 3/) },
    });
  });

  it("REQ-PLA-003: un anclaje posterior al final de la cadena (recortada con la cabeza movida) da cadena-rota", async () => {
    const base = await baseMigrada();
    const [, segundo] = await cargarTres(base);
    if (!segundo) throw new Error("falta el registro 2");
    const anclaje = await anclarCabeza(base.db, async () => undefined);
    // Recorta el final: el registro 3 y el de ancla (ADR 0020), el 4.
    await saltandoTriggers(
      base,
      `delete from auditoria.registro where secuencia >= 3;
       update auditoria.cabeza set secuencia = 2, huella = '${segundo.huella}'`,
    );

    expect((await comprobarRegistro(base.db, guardado(segundo))).estado).toBe("coincide");
    expect(await comprobarRegistro(base.db, guardado(segundo), { anclajes: [anclaje] })).toMatchObject({
      estado: "cadena-rota",
      primerError: { secuencia: 3, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: ni un registro alterado ni una cadena rota antes del registro devuelven antes ni despues", async () => {
    const base = await baseMigrada();
    const [, segundo, tercero] = await cargarTres(base);
    if (!segundo || !tercero) throw new Error("faltan registros");
    await saltandoTriggers(base, `update auditoria.registro set antes = '{"estado": "otro"}' where secuencia = 2`);

    const alterado = await comprobarRegistro(base.db, guardado(segundo));
    const conRotaAntes = await comprobarRegistro(base.db, guardado(tercero));
    expect(alterado.estado).toBe("huella-distinta");
    expect(conRotaAntes.estado).toBe("cadena-rota");
    for (const resultado of [alterado, conRotaAntes]) {
      const detalle = resultado.estado === "cadena-rota" ? "primerError" : "motivo";
      expect(Object.keys(resultado).sort(), resultado.estado).toEqual(
        ["estado", "huella", detalle, "secuencia"].sort(),
      );
      expect(JSON.stringify(resultado), resultado.estado).not.toMatch(/"(antes|despues|actor|recurso)"/);
    }
  });

  it("REQ-PLA-003: un lote que no es un entero seguro mayor o igual a 1 es un error de uso al comprobar, verificar y anclar", async () => {
    const base = await baseMigrada();
    const [, segundo] = await cargarTres(base);
    if (!segundo) throw new Error("falta el registro 2");
    let publicadas = 0;
    const publicar = async () => {
      publicadas++;
    };
    for (const lote of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      await expect(comprobarRegistro(base.db, guardado(segundo), { lote }), String(lote)).rejects.toThrow(/lote/);
      await expect(verificarCadena(base.db, { lote }), String(lote)).rejects.toThrow(/lote/);
      await expect(anclarCabeza(base.db, publicar, { lote }), String(lote)).rejects.toThrow(/lote/);
    }
    expect(publicadas).toBe(0);
    // Un lote válido, aun de 1, sigue funcionando.
    expect((await comprobarRegistro(base.db, guardado(segundo), { lote: 1 })).estado).toBe("coincide");
    expect(await verificarCadena(base.db, { lote: 1 })).toMatchObject({ integra: true, registros: 3 });
  });
});
