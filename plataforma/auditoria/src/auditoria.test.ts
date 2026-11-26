import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely, migrar } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, describe, expect, it } from "vitest";
import {
  ACCION_CONSULTA,
  type Anclaje,
  anclarCabeza,
  asegurarParticiones,
  auditar,
  auditarConsulta,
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
  await migrar(base.pool, [{ esquema: "auditoria", carpeta }]);
  return base;
}

afterAll(async () => {
  await Promise.all(abiertas.map((b) => b.cerrar()));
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
 * Base migrada por un rol sin superusuario, que queda dueño de la auditoría: lo que hoy es el rol de la
 * aplicación (una sola DATABASE_URL para migrar y para el pool). Devuelve un pool conectado como ese rol.
 */
async function baseConDuenoSinSuperusuario() {
  const base = await crearBaseDePrueba();
  const rol = `dueno_${randomBytes(6).toString("hex")}`;
  const clave = randomBytes(12).toString("hex");
  await base.pool.query(`create role ${rol} login nosuperuser nocreatedb nocreaterole password '${clave}'`);
  await base.pool.query(`grant create on database "${base.nombre}" to ${rol}`);
  const url = new URL(base.url);
  url.username = rol;
  url.password = clave;
  const pool = crearPool({ url: url.toString(), max: 2 });
  abiertas.push({
    ...base,
    async cerrar() {
      await pool.end();
      await base.cerrar();
      // El rol es de todo el servidor: se borra después de la base, que era lo único que tenía.
      const administrador = crearPool({ max: 1 });
      try {
        await administrador.query(`drop role if exists ${rol}`);
      } finally {
        await administrador.end();
      }
    },
  });
  await migrar(pool, [{ esquema: "auditoria", carpeta }]);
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
  it("REQ-PLA-003: el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza; solo un anclaje externo lo detecta", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    await cargarTres({ db });
    const publicados: Anclaje[] = [];
    const anclaje = await anclarCabeza(db, async (a) => {
      publicados.push(a);
    });
    expect(publicados).toEqual([anclaje]);
    expect(anclaje).toMatchObject({ secuencia: 3, huella: (await verificarCadena(db)).cabeza });

    // Borra quién cerró el suceso y rehace la cadena desde ahí.
    await reescribirDesde(comoDueno, 3, { estado: "paso-2", km: 102, ramal: "C", nota: "reescrito" });

    // Contra lo que está en la misma base, la reescritura pasa: por eso hace falta el anclaje.
    expect(await verificarCadena(db)).toMatchObject({ integra: true, registros: 3 });
    expect(await verificarCadena(db, { anclajes: publicados })).toMatchObject({
      integra: false,
      registros: 2,
      primerError: { secuencia: 3, motivo: expect.stringMatching(/anclaje/) },
    });
  });

  it("REQ-PLA-003: un anclaje detecta un registro reescrito antes de él, aunque el siguiente esté recalculado", async () => {
    const { db, comoDueno } = await baseConDuenoSinSuperusuario();
    await cargarTres({ db });
    const anclaje = await anclarCabeza(db, async () => undefined);
    await reescribirDesde(comoDueno, 2, { estado: "otro" });

    expect((await verificarCadena(db, { anclajes: [anclaje] })).primerError).toEqual({
      secuencia: 3,
      motivo: expect.stringMatching(/anclaje/),
    });
  });

  it("REQ-PLA-003: un anclaje detecta una cadena recortada aunque la cabeza se haya movido hacia atrás", async () => {
    const base = await baseMigrada();
    await cargarTres(base);
    const anclaje = await anclarCabeza(base.db, async () => undefined);
    const [, segundo] = await filas(base);
    await saltandoTriggers(
      base,
      `delete from auditoria.registro where secuencia = 3;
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
    const vacia = await anclarCabeza(base.db, async () => undefined);
    expect(vacia).toMatchObject({ secuencia: 0, huella: GENESIS });
    await cargarTres(base);
    const primero = await anclarCabeza(base.db, async () => undefined);
    await cargarTres(base);
    const segundo = await anclarCabeza(base.db, async () => undefined, { anclajes: [vacia, primero] });
    await cargarTres(base);

    expect(await verificarCadena(base.db, { lote: 2, anclajes: [segundo, vacia, primero] })).toMatchObject({
      integra: true,
      registros: 9,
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
  it("asegurarParticiones crea por adelantado las particiones mensuales (en UTC) y es idempotente", async () => {
    const base = await baseMigrada();

    await asegurarParticiones(base.db, new Date("2031-12-31T23:30:00-03:00"), 3);
    await asegurarParticiones(base.db, new Date("2032-01-15T00:00:00Z"), 2);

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
});
