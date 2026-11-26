import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { enTransaccion, migrar } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, describe, expect, it } from "vitest";
import {
  ACCION_CONSULTA,
  asegurarParticiones,
  auditar,
  auditarConsulta,
  GENESIS,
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

async function cargarTres(base: BaseDePrueba) {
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
