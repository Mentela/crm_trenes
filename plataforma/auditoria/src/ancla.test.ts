// ADR 0020 (opción C, T1-277): `anclarCabeza` agrega a la cadena un registro de ancla con una sal aleatoria y publica
// ese registro, que es la cabeza. Reemplaza la regla de T1-213 (anclar el último registro que `historialDelModulo` no
// depura): con ella, quien tenía el ancla y la cabeza veía cuántos registros depurados había al final de la cadena
// (Ley 25.326, art. 4 y 5; técnico 9.1.4 y 9.2.5). Ver «Qué se ancla» en SPEC.md.
import { fileURLToPath } from "node:url";
import { descubrirFuentes, enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTOR_DEL_ANCLA,
  type Anclaje,
  anclarCabeza,
  auditar,
  comprobarRegistro,
  GENESIS,
  historialDelModulo,
  huellaDeRegistro,
  type RegistroDeAuditoria,
  verificarCadena,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const raiz = fileURLToPath(new URL("../../..", import.meta.url));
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
  vi.restoreAllMocks();
  for (const abierta of abiertas.splice(abiertasAntes).reverse()) await abierta.cerrar();
});
afterAll(async () => {
  for (const abierta of abiertas.splice(0).reverse()) await abierta.cerrar();
});

type Db = Kysely<Record<string, never>>;

const comun = (db: Db, estado: string) =>
  auditar(db, {
    actor: "usuario:ana",
    accion: "modificar",
    recurso: "sucesos.suceso/S-1",
    antes: null,
    despues: { estado, ramal: "C", km: 101 },
  });

/** Un pedido de una autoridad: el historial le quita `motivo` y `solicitante` para cualquier otra autoridad. */
const pedidoDeAutoridad = (db: Db, campo: "antes" | "despues" = "despues") => {
  const pedido = { autoridad: "JST", motivo: "investigación del descarrilamiento", solicitante: { nombre: "Inés" } };
  return auditar(db, {
    actor: "usuario:beto",
    accion: "registrar-pedido",
    recurso: "sucesos.suceso/S-1",
    antes: campo === "antes" ? pedido : null,
    despues: campo === "despues" ? pedido : null,
  });
};

const guardado = (r: RegistroDeAuditoria) => ({ secuencia: r.secuencia, huella: r.huella });
const anclar = (db: Db, opciones: { anclajes?: Anclaje[] } = {}) => {
  const publicados: Anclaje[] = [];
  return anclarCabeza(db, async (a) => void publicados.push(a), opciones).then((anclaje) => ({ anclaje, publicados }));
};

const anclarConLote = (db: Db, lote: number) => {
  const publicados: Anclaje[] = [];
  return anclarCabeza(db, async (a) => void publicados.push(a), { lote }).then((anclaje) => ({ anclaje, publicados }));
};

type FilaDeAncla = {
  secuencia: string;
  registrado_en: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: { sal: string };
  huella_anterior: string;
  huella: string;
};

async function registroDeAncla(base: BaseDePrueba, secuencia: number) {
  const { rows } = await base.pool.query<FilaDeAncla>("select * from auditoria.registro where secuencia = $1", [
    secuencia,
  ]);
  const fila = rows[0];
  if (!fila) throw new Error(`falta el registro ${secuencia}`);
  return fila;
}

const huellaCon = (fila: FilaDeAncla, despues: unknown) =>
  huellaDeRegistro({
    secuencia: Number(fila.secuencia),
    registradoEn: fila.registrado_en,
    actor: fila.actor,
    accion: fila.accion,
    recurso: fila.recurso,
    antes: fila.antes,
    despues,
    huellaAnterior: fila.huella_anterior,
  });

/** Un trigger, puesto por el administrador de la base de prueba, que hace fallar el INSERT del registro de ancla. */
async function fallarElRegistroDeAncla(base: BaseDePrueba, codigo: string, veces: number) {
  await base.pool.query(`
    create sequence public.intentos_de_ancla;
    create function public.fallar_ancla() returns trigger language plpgsql as $$
    begin
      if new.actor = '${ACTOR_DEL_ANCLA}' and nextval('public.intentos_de_ancla') <= ${veces} then
        raise exception 'falla de prueba' using errcode = '${codigo}';
      end if;
      return new;
    end;
    $$;
    create trigger fallar_ancla before insert on auditoria.registro
      for each row execute function public.fallar_ancla();`);
  return async () => {
    const { rows } = await base.pool.query<{ last_value: string; is_called: boolean }>(
      "select last_value, is_called from public.intentos_de_ancla",
    );
    return rows[0]?.is_called ? Number(rows[0].last_value) : 0;
  };
}

describe("anclarCabeza: el registro de ancla (ADR 0020, opción C)", () => {
  it("REQ-PLA-003: agrega el registro de ancla con una sal de 32 bytes y publica ese registro, que es la cabeza", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");

    const { anclaje, publicados } = await anclar(base.db);
    expect(anclaje.secuencia).toBe(3);
    expect(publicados).toEqual([anclaje]);
    // Exactamente `{ secuencia, huella }`: nada más sale (ADR 0021, punto 1).
    expect(Object.keys(publicados[0] ?? {}).sort()).toEqual(["huella", "secuencia"]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 3, cabeza: anclaje.huella });

    const fila = await registroDeAncla(base, 3);
    expect(fila).toMatchObject({
      actor: "sistema:auditoria.ancla",
      accion: "anclar",
      // La secuencia verificada antes de agregarlo: la cadena llegaba hasta el 2.
      recurso: "auditoria.ancla/2",
      antes: null,
      huella: anclaje.huella,
    });
    expect(Object.keys(fila.despues)).toEqual(["sal"]);
    expect(fila.despues.sal).toMatch(/^[0-9a-f]{64}$/);
  });

  it("REQ-PLA-003: con registros depurados al final de la cadena, lo publicado no deja calcular cuántos son", async () => {
    // Dos cadenas con la misma cantidad de registros: una termina en tres pedidos de una autoridad (depurados por el
    // historial), la otra en ninguno. El ancla publicada es la cabeza en las dos: la distancia al final es cero.
    const conDepurados = await baseMigrada();
    await comun(conDepurados.db, "abierto");
    await pedidoDeAutoridad(conDepurados.db);
    await pedidoDeAutoridad(conDepurados.db, "antes");
    await pedidoDeAutoridad(conDepurados.db);
    const sinDepurados = await baseMigrada();
    for (const estado of ["abierto", "en-analisis", "cerrado", "archivado"]) await comun(sinDepurados.db, estado);

    const resultados = [];
    for (const base of [conDepurados, sinDepurados]) {
      const { anclaje } = await anclar(base.db);
      const verificada = await verificarCadena(base.db);
      expect(anclaje).toEqual({ secuencia: verificada.registros, huella: verificada.cabeza });
      resultados.push({ anclaje, verificada });
    }
    const [a, b] = resultados;
    expect(a?.anclaje.secuencia).toBe(5);
    expect(b?.anclaje.secuencia).toBe(5);
    // Y el registro anclado no es un depurado ni ninguno de los que había: es el de ancla, que nunca se depura.
    const ultimoPedido = await registroDeAncla(conDepurados, 4);
    expect(a?.anclaje.huella).not.toBe(ultimoPedido.huella);
    expect((await registroDeAncla(conDepurados, 5)).actor).toBe(ACTOR_DEL_ANCLA);
  });

  it("REQ-PLA-003: la huella publicada no se recalcula sin la sal, y cada ancla lleva una sal nueva", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await pedidoDeAutoridad(base.db);
    const primera = await anclar(base.db);
    const segunda = await anclar(base.db, { anclajes: [primera.anclaje] });

    const filaPrimera = await registroDeAncla(base, primera.anclaje.secuencia);
    const filaSegunda = await registroDeAncla(base, segunda.anclaje.secuencia);
    expect(filaPrimera.despues.sal).not.toBe(filaSegunda.despues.sal);
    // Con todo el contenido menos la sal (lo que alguien podría conocer o probar), la huella no sale.
    expect(huellaCon(filaPrimera, filaPrimera.despues)).toBe(primera.anclaje.huella);
    for (const candidata of [{}, { sal: "" }, { sal: "0".repeat(64) }, null, filaSegunda.despues]) {
      expect(huellaCon(filaPrimera, candidata), JSON.stringify(candidata)).not.toBe(primera.anclaje.huella);
    }
  });

  it("REQ-PLA-003: con la cadena vacía también agrega el registro de ancla y lo publica (no el génesis)", async () => {
    const base = await baseMigrada();
    const { anclaje, publicados } = await anclar(base.db);
    expect(anclaje.secuencia).toBe(1);
    expect(anclaje.huella).not.toBe(GENESIS);
    expect(publicados).toEqual([anclaje]);
    expect((await registroDeAncla(base, 1)).recurso).toBe("auditoria.ancla/0");
  });

  it("REQ-PLA-003: anclas viejas (último no depurado, T1-213) y nuevas mezcladas: verificarCadena y comprobarRegistro pasan y delatan una reescritura", async () => {
    const base = await baseMigrada();
    const primero = await comun(base.db, "abierto");
    const segundo = await comun(base.db, "en-analisis");
    const depurado = await pedidoDeAutoridad(base.db);
    // Lo que publicaba la regla de T1-213 con esa cadena: el último registro que no se depura.
    const vieja: Anclaje = guardado(segundo);
    const nueva = await anclar(base.db, { anclajes: [vieja] });
    expect(nueva.anclaje.secuencia).toBe(4);

    await comun(base.db, "cerrado");
    const otraVieja: Anclaje = guardado(await comun(base.db, "archivado"));
    const otraNueva = await anclar(base.db, { anclajes: [vieja, nueva.anclaje, otraVieja] });
    const anclajes = [vieja, nueva.anclaje, otraVieja, otraNueva.anclaje];
    expect(await verificarCadena(base.db, { anclajes, lote: 2 })).toMatchObject({ integra: true, registros: 7 });
    expect(await comprobarRegistro(base.db, guardado(primero), { anclajes })).toMatchObject({ estado: "coincide" });
    expect(await comprobarRegistro(base.db, guardado(depurado), { anclajes })).toMatchObject({ estado: "coincide" });
    expect(await comprobarRegistro(base.db, nueva.anclaje, { anclajes })).toMatchObject({ estado: "coincide" });

    // Reescribe el registro 2 y rehace la cadena entera con la cabeza (lo que podría el dueño de las tablas).
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(`update auditoria.registro set despues = '{"estado":"otro"}' where secuencia = 2`);
      const { rows } = await cliente.query<FilaDeAncla>("select * from auditoria.registro order by secuencia");
      let anterior = GENESIS;
      for (const fila of rows) {
        const huella = huellaCon({ ...fila, huella_anterior: anterior }, fila.despues);
        await cliente.query("update auditoria.registro set huella_anterior = $1, huella = $2 where secuencia = $3", [
          anterior,
          huella,
          fila.secuencia,
        ]);
        anterior = huella;
      }
      await cliente.query("update auditoria.cabeza set huella = $1", [anterior]);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }

    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 7 });
    // La vieja (registro 2) lo delata ahí mismo; solo con la nueva (registro 4), en el 4.
    expect(await verificarCadena(base.db, { anclajes: [vieja] })).toMatchObject({
      integra: false,
      primerError: { secuencia: 2, motivo: expect.stringMatching(/anclaje/) },
    });
    expect(await verificarCadena(base.db, { anclajes: [nueva.anclaje] })).toMatchObject({
      integra: false,
      primerError: { secuencia: 4, motivo: expect.stringMatching(/anclaje/) },
    });
    expect(await comprobarRegistro(base.db, guardado(segundo), { anclajes: [nueva.anclaje] })).toMatchObject({
      estado: "huella-distinta",
    });
  });
});

describe("anclarCabeza: transacción, publicación y reintentos (ADR 0020, punto 1)", () => {
  it("REQ-PLA-003: publica después de confirmar: el registro de ancla ya se ve desde otra conexión", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    const vistos: number[] = [];
    const anclaje = await anclarCabeza(base.db, async (a) => {
      const { rows } = await base.pool.query<{ n: string }>(
        "select count(*) as n from auditoria.registro where secuencia = $1 and huella = $2",
        [a.secuencia, a.huella],
      );
      vistos.push(Number(rows[0]?.n));
    });
    expect(anclaje.secuencia).toBe(2);
    expect(vistos).toEqual([1]);
  });

  it("REQ-PLA-003: si la cadena no verifica, no escribe ni publica", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query("delete from auditoria.registro where secuencia = 1");
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    let publicadas = 0;
    await expect(anclarCabeza(base.db, async () => void publicadas++)).rejects.toThrow(/no se ancla.*registro 1/);
    expect(publicadas).toBe(0);
    const { rows } = await base.pool.query<{ n: string }>(
      `select count(*) as n from auditoria.registro where actor = '${ACTOR_DEL_ANCLA}'`,
    );
    expect(Number(rows[0]?.n)).toBe(0);
    expect((await base.pool.query("select secuencia from auditoria.cabeza")).rows).toEqual([{ secuencia: "2" }]);
  });

  it("REQ-PLA-003: si la transacción falla, no publica ni deja el registro de ancla", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    const intentos = await fallarElRegistroDeAncla(base, "P0001", 1000);
    let publicadas = 0;
    await expect(anclarCabeza(base.db, async () => void publicadas++)).rejects.toThrow(/falla de prueba/);
    expect(publicadas).toBe(0);
    // Un error que no es de serialización no se reintenta.
    expect(await intentos()).toBe(1);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });

  it("REQ-PLA-003: un error de serialización reintenta la transacción del registro de ancla y publica una sola vez; si no cede, lanza sin publicar", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    const intentos = await fallarElRegistroDeAncla(base, "40001", 2);
    // Las transacciones que abre el ancla, por su aislamiento: la foto (REPEATABLE READ) se saca una vez y lo que se
    // reintenta es solo la transacción corta (READ COMMITTED). Si la foto se repitiera, habría una por intento.
    const transacciones = Object.getPrototypeOf(base.db.transaction()) as {
      setIsolationLevel: (nivel: string) => unknown;
    };
    const aislamientos = vi.spyOn(transacciones, "setIsolationLevel");
    const { anclaje, publicados } = await anclar(base.db);
    expect(await intentos()).toBe(3);
    expect(aislamientos.mock.calls.map(([nivel]) => nivel)).toEqual([
      "repeatable read",
      "read committed",
      "read committed",
      "read committed",
    ]);
    aislamientos.mockRestore();
    expect(publicados).toEqual([anclaje]);
    expect(anclaje.secuencia).toBe(2);
    expect(await verificarCadena(base.db, { anclajes: [anclaje] })).toMatchObject({ integra: true, registros: 2 });

    const siempre = await baseMigrada();
    await comun(siempre.db, "abierto");
    const intentosSiempre = await fallarElRegistroDeAncla(siempre, "40001", 1000);
    let publicadas = 0;
    await expect(anclarCabeza(siempre.db, async () => void publicadas++)).rejects.toThrow(/falla de prueba/);
    expect(publicadas).toBe(0);
    expect(await intentosSiempre()).toBe(3);
  });

  it("REQ-PLA-003: si publicar falla, el registro de ancla queda en la cadena sin anclar y lo cubre el ancla siguiente", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await expect(
      anclarCabeza(base.db, async () => {
        throw new Error("almacén caído");
      }),
    ).rejects.toThrow(/almacén caído/);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 2 });
    const { anclaje } = await anclar(base.db);
    expect(anclaje.secuencia).toBe(3);
  });

  it("REQ-PLA-003: dentro de una transacción del llamador lanza sin escribir ni publicar: tiene que confirmar antes de publicar", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    let publicadas = 0;
    await expect(enTransaccion(base.db, (trx) => anclarCabeza(trx, async () => void publicadas++))).rejects.toThrow(
      /transacción propia/,
    );
    expect(publicadas).toBe(0);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 1 });
  });
});

describe("anclarCabeza: con tráfico real y con el rol de la aplicación (ADR 0020, punto 1; ADR 0011)", () => {
  /** Carga `n` registros en una sola transacción, para tener una cadena que tarde en recorrerse. */
  const cargar = (db: Db, n: number) =>
    enTransaccion(db, async (trx) => {
      for (let i = 0; i < n; i++) await comun(trx, `estado-${i}`);
    });

  it("REQ-PLA-003: con escrituras auditadas confirmadas desde otra conexión mientras recorre la cadena, ancla igual", async () => {
    const base = await baseMigrada();
    await cargar(base.db, 600);

    // Un escritor que audita sin parar, por su propia conexión, mientras se ancla (lo que hace la API en producción).
    let seguir = true;
    let escrituras = 0;
    const escritor = (async () => {
      while (seguir) {
        await comun(base.dbApp, "en-analisis");
        escrituras++;
      }
    })();
    let resultados: PromiseSettledResult<{ anclaje: Anclaje; publicados: Anclaje[] }>[];
    try {
      // Lote chico: el recorrido hace muchas consultas y el escritor confirma varias veces en el medio.
      resultados = await Promise.allSettled([1, 2, 3].map(() => anclarConLote(base.db, 25)));
    } finally {
      seguir = false;
      await escritor;
    }
    expect(escrituras).toBeGreaterThan(0);
    expect(resultados.map((r) => (r.status === "rejected" ? String(r.reason) : r.status))).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
    const anclajes = resultados.flatMap((r) => (r.status === "fulfilled" ? r.value.publicados : []));
    expect(anclajes).toHaveLength(3);
    expect(new Set(anclajes.map((a) => a.secuencia)).size).toBe(3);
    expect(await verificarCadena(base.db, { anclajes })).toMatchObject({ integra: true, primerError: null });
  });

  it("REQ-PLA-003: dos anclarCabeza simultáneos publican dos anclas distintas que verifican", async () => {
    const base = await baseMigrada();
    await cargar(base.db, 50);
    const [a, b] = await Promise.all([anclarConLote(base.dbApp, 5), anclarConLote(base.dbApp, 5)]);
    expect([a.anclaje.secuencia, b.anclaje.secuencia].sort()).toEqual([51, 52]);
    expect(await verificarCadena(base.db, { anclajes: [a.anclaje, b.anclaje] })).toMatchObject({
      integra: true,
      registros: 52,
    });
  });

  it("REQ-PLA-003: ancla con la conexión de crm_app, sin leer auditoria.cabeza (no tiene permisos sobre ella)", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");
    // crm_app no puede leer la cabeza (0003-dueno-propio.sql): lo que tiene es tomar_cabeza().
    await expect(base.poolApp.query("select secuencia from auditoria.cabeza")).rejects.toMatchObject({ code: "42501" });

    const primera = await anclar(base.dbApp);
    expect(primera.anclaje.secuencia).toBe(3);
    expect(primera.publicados).toEqual([primera.anclaje]);
    await comun(base.dbApp, "cerrado");
    const segunda = await anclar(base.dbApp, { anclajes: [primera.anclaje] });
    expect(segunda.anclaje.secuencia).toBe(5);
    expect(await verificarCadena(base.db, { anclajes: [primera.anclaje, segunda.anclaje] })).toMatchObject({
      integra: true,
      registros: 5,
    });
  });

  it("REQ-PLA-003: con crm_app, si la cadena se recortó sin mover la cabeza, no ancla", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");
    // La cabeza dice 2 pero el registro 2 ya no está: la cadena se recortó sin mover la cabeza.
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query("delete from auditoria.registro where secuencia = 2");
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    let publicadas = 0;
    await expect(anclarCabeza(base.dbApp, async () => void publicadas++)).rejects.toThrow(/no se ancla.*cabeza/);
    expect(publicadas).toBe(0);
  });
});

/** Lo que terminó haciendo un `anclarCabeza` que corre en segundo plano, sin rechazos sin atender. */
type Desenlace = { estado: "pendiente" } | { estado: "ancló"; anclaje: Anclaje } | { estado: "lanzó"; error: unknown };

function enSegundoPlano(ancla: Promise<Anclaje>) {
  let desenlace: Desenlace = { estado: "pendiente" };
  const terminada = ancla.then(
    (anclaje) => {
      desenlace = { estado: "ancló", anclaje };
    },
    (error: unknown) => {
      desenlace = { estado: "lanzó", error };
    },
  );
  return { terminada, desenlace: () => desenlace };
}

/** `inicio` es el `xact_start` de la sesión frenada: identifica la transacción que espera, no solo la conexión. */
type Bloqueada = { pid: number; inicio: string; usuario: string; espera: string | null; consulta: string };

/**
 * Espera, consultando el catálogo y sin dormir un tiempo fijo, a que alguna sesión quede frenada por `pid` (la
 * transacción que retiene la cabeza) o a que el ancla termine. Devuelve las sesiones frenadas, o `[]` si terminó.
 *
 * Una sesión aparece en `pg_blocking_pids(pid)` apenas pide el lock, pero `wait_event_type` pasa a `'Lock'` un instante
 * después: con la máquina cargada, la foto salía con `espera: null` (CI de la PR #357, T1-344). Por eso solo se
 * devuelven cuando todas las frenadas ya esperan en `Lock`; mientras tanto se vuelve a consultar, en el mismo tope.
 */
async function sesionesFrenadasPor(base: BaseDePrueba, pid: number, termino: () => boolean): Promise<Bloqueada[]> {
  for (let vuelta = 0; vuelta < 2000; vuelta++) {
    const { rows } = await base.pool.query<Bloqueada>(
      `select pid, xact_start::text as inicio, usename as usuario, wait_event_type as espera, query as consulta
         from pg_stat_activity
        where datname = current_database() and $1 = any(pg_blocking_pids(pid))`,
      [pid],
    );
    if (rows.length > 0 && rows.every((fila) => fila.espera === "Lock")) return rows;
    if (termino()) return [];
    await new Promise((listo) => setTimeout(listo, 5));
  }
  throw new Error(`ninguna sesión quedó frenada por ${pid} y el ancla no terminó`);
}

/**
 * Intercala escrituras entre los dos pasos de `anclarCabeza` (ADR 0020, punto 1, enmienda del 2026-12-15) sin tocar
 * el código de producción: otra transacción toma la cabeza con `tomar_cabeza()` antes de anclar. El paso 1 no la lee
 * y saca su foto; el paso 2 queda esperando en `tomar_cabeza()`, cosa que se confirma en `pg_stat_activity` (la sesión
 * del ancla, frenada por esta, con `wait_event_type = 'Lock'`). Con la cabeza todavía tomada, `escribir` hace sus
 * escrituras en esa transacción, que confirma y libera al paso 2: lo escrito es cola confirmada después de la foto.
 * Se repite `rondas` veces mientras el ancla siga esperando (cada reintento de la transacción corta vuelve a frenarse).
 */
async function entreLaFotoYTomarLaCabeza(
  base: BaseDePrueba,
  anclarAhora: () => Promise<Anclaje>,
  escribir: (trx: Transaction<Record<string, never>>, ronda: number) => Promise<void>,
  rondas = 1,
) {
  let ancla: ReturnType<typeof enSegundoPlano> | undefined;
  const frenadas: Bloqueada[][] = [];
  for (let ronda = 1; ronda <= rondas; ronda++) {
    await base.db.transaction().execute(async (trx) => {
      await sql`select secuencia from auditoria.tomar_cabeza()`.execute(trx);
      const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
      const pid = Number(rows[0]?.pid);
      ancla ??= enSegundoPlano(anclarAhora());
      const enEspera = ancla;
      const frenada = await sesionesFrenadasPor(base, pid, () => enEspera.desenlace().estado !== "pendiente");
      if (frenada.length === 0) return;
      frenadas.push(frenada);
      await escribir(trx, ronda);
    });
    if (ancla?.desenlace().estado !== "pendiente") break;
  }
  if (!ancla) throw new Error("no se llegó a anclar");
  await ancla.terminada;
  return { desenlace: ancla.desenlace(), frenadas };
}

/** Cambia `despues` de un registro sin pasar por los triggers (lo que podría quien saltea la protección). */
async function alterarEnLaTransaccion(trx: Transaction<Record<string, never>>, secuencia: number) {
  await sql`set local session_replication_role = replica`.execute(trx);
  await sql`update auditoria.registro set despues = '{"estado":"otro"}' where secuencia = ${secuencia}`.execute(trx);
  await sql`set local session_replication_role = origin`.execute(trx);
}

const registrosDeAncla = async (base: BaseDePrueba) => {
  const { rows } = await base.pool.query<{ n: string }>(
    `select count(*) as n from auditoria.registro where actor = '${ACTOR_DEL_ANCLA}'`,
  );
  return Number(rows[0]?.n);
};

describe("anclarCabeza: la cola confirmada entre la foto y tomar_cabeza() (ADR 0020, punto 1, enmienda del 2026-12-15)", () => {
  it("REQ-PLA-003: con crm_app, si un registro de la cola confirmada después de la foto se alteró antes de tomar_cabeza(), no ancla ni publica", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");
    let publicadas = 0;

    const { desenlace, frenadas } = await entreLaFotoYTomarLaCabeza(
      base,
      () => anclarCabeza(base.dbApp, async () => void publicadas++),
      async (trx) => {
        await comun(trx, "cerrado");
        await comun(trx, "archivado");
        await alterarEnLaTransaccion(trx, 3);
      },
    );

    // El paso 2 (la sesión de crm_app) esperaba la cabeza: la cola se confirmó después de la foto del paso 1.
    expect(frenadas).toEqual([
      [
        expect.objectContaining({
          usuario: "crm_app",
          espera: "Lock",
          consulta: expect.stringContaining("tomar_cabeza"),
        }),
      ],
    ]);
    expect(desenlace.estado).toBe("lanzó");
    // El motivo es el del registro alterado de la cola nueva, no la comparación del final contra la cabeza.
    expect(desenlace.estado === "lanzó" && String(desenlace.error)).toMatch(
      /no se ancla: registro 3, el contenido del registro no coincide con su huella/,
    );
    expect(publicadas).toBe(0);
    expect(await registrosDeAncla(base)).toBe(0);
    expect((await base.pool.query("select secuencia from auditoria.cabeza")).rows).toEqual([{ secuencia: "4" }]);
  });

  it("REQ-PLA-003: con crm_app, si la cola confirmada después de la foto está íntegra, la verifica, ancla y publica la cabeza", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await comun(base.db, "en-analisis");
    const publicados: Anclaje[] = [];

    const { desenlace, frenadas } = await entreLaFotoYTomarLaCabeza(
      base,
      () => anclarCabeza(base.dbApp, async (a) => void publicados.push(a)),
      async (trx) => {
        await comun(trx, "cerrado");
        await comun(trx, "archivado");
      },
    );

    expect(frenadas).toHaveLength(1);
    expect(desenlace).toMatchObject({ estado: "ancló", anclaje: { secuencia: 5 } });
    const anclaje = desenlace.estado === "ancló" ? desenlace.anclaje : undefined;
    expect(publicados).toEqual([anclaje]);
    // Verificó hasta el 4 (la cola nueva incluida) y lo publicado es la cabeza.
    expect((await registroDeAncla(base, 5)).recurso).toBe("auditoria.ancla/4");
    expect(await verificarCadena(base.db, { anclajes: publicados })).toMatchObject({
      integra: true,
      registros: 5,
      cabeza: anclaje?.huella,
    });
  });

  it("REQ-PLA-003: con default_transaction_isolation = 'repeatable read' para crm_app y escrituras auditadas concurrentes, ancla igual", async () => {
    const base = await baseMigrada();
    // Solo en esta base de prueba, antes de que poolApp abra su primera conexión.
    await base.pool.query(
      `alter role crm_app in database ${base.nombre} set default_transaction_isolation = 'repeatable read'`,
    );
    const { rows } = await base.poolApp.query<{ default_transaction_isolation: string }>(
      "show default_transaction_isolation",
    );
    expect(rows).toEqual([{ default_transaction_isolation: "repeatable read" }]);
    await comun(base.db, "abierto");
    const publicados: Anclaje[] = [];

    // Cada vez que el paso 2 espera la cabeza, otra transacción la mueve y confirma: en REPEATABLE READ, el
    // `tomar_cabeza()` que esperaba fallaría por serialización en cada uno de los intentos.
    const { desenlace, frenadas } = await entreLaFotoYTomarLaCabeza(
      base,
      () => anclarCabeza(base.dbApp, async (a) => void publicados.push(a)),
      async (trx, ronda) => void (await comun(trx, `ronda-${ronda}`)),
      3,
    );

    expect(desenlace.estado === "lanzó" ? String(desenlace.error) : desenlace.estado).toBe("ancló");
    // Al menos una vez esperó y otra escritura le movió la cabeza. Puede ser más de una: el que espera un `for update`
    // vuelve a tomar la versión nueva de la fila al liberarse, y la ronda siguiente puede ganarle esa toma. Cada ronda
    // que lo frenó agregó un registro antes del de ancla, y el ancla los verificó a todos.
    expect(frenadas.length).toBeGreaterThanOrEqual(1);
    // Y ancló en un solo intento: todas las frenadas son la misma sesión y la misma transacción (mismo `xact_start`).
    // Sin READ COMMITTED, cada frenada terminaría en un error de serialización y en un reintento, con otra transacción.
    const sesiones = new Set(frenadas.flat().map((f) => `${f.pid} ${f.inicio}`));
    expect(sesiones.size).toBe(1);
    const secuencia = 1 + frenadas.length + 1;
    expect(publicados).toHaveLength(1);
    expect(publicados[0]?.secuencia).toBe(secuencia);
    expect((await registroDeAncla(base, secuencia)).recurso).toBe(`auditoria.ancla/${secuencia - 1}`);
    expect(await verificarCadena(base.db, { anclajes: publicados })).toMatchObject({
      integra: true,
      registros: secuencia,
    });
  });
});

describe("el registro de ancla no sale por ningún lado (ADR 0020, punto 3)", () => {
  it("REQ-PLA-003: ningún historial de módulo lo entrega, para ninguna autoridad; `auditoria` no es un módulo con historial", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await pedidoDeAutoridad(base.db);
    const { anclaje } = await anclar(base.db);
    expect(anclaje.secuencia).toBe(3);

    // El recurso del registro de ancla es de `auditoria`: no hay historial atado a ese módulo.
    expect(() => historialDelModulo("auditoria")).toThrow(/auditoria/);
    for (const modulo of ["sucesos", "bienes", "documentos"]) {
      for (const autoridad of [undefined, "CNRT", "JST"]) {
        for (const tipo of ["suceso", "ancla"]) {
          const pagina = await historialDelModulo(modulo)(base.db, {
            modulo,
            tipo,
            recursos: [
              { id: "S-1", empresa: "via-norte", ramal: "C" },
              { id: "2", empresa: "via-norte", ramal: "C" },
            ],
            empresa: "via-norte",
            autoridad,
          });
          const texto = JSON.stringify(pagina);
          expect(texto, `${modulo} ${tipo} ${autoridad}`).not.toContain("auditoria.ancla");
          expect(pagina.registros.map((r) => r.secuencia)).not.toContain(anclaje.secuencia);
        }
      }
    }
  });

  it("REQ-PLA-003: anclar no escribe logs con la sal ni la huella, ni publica eventos: solo cambia la cadena", async () => {
    const base = await crearBaseDePrueba();
    abiertas.push(base);
    // Con las migraciones de eventos (el outbox) además de las de la auditoría.
    const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["auditoria", "eventos"].includes(f.esquema));
    expect(fuentes.map((f) => f.esquema).sort()).toEqual(["auditoria", "eventos"]);
    await base.migrar(fuentes);
    await comun(base.db, "abierto");

    const conteos = async () => {
      const { rows: tablas } = await base.pool.query<{ esquema: string; tabla: string }>(
        // Las tablas (y las particionadas, sin sus particiones) de todos los esquemas de la base.
        `select n.nspname as esquema, c.relname as tabla from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and not c.relispartition
            and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
          order by 1, 2`,
      );
      const resultado: Record<string, number> = {};
      for (const { esquema, tabla } of tablas) {
        const { rows } = await base.pool.query<{ n: string }>(`select count(*) as n from "${esquema}"."${tabla}"`);
        resultado[`${esquema}.${tabla}`] = Number(rows[0]?.n);
      }
      return resultado;
    };
    const antes = await conteos();
    expect(Object.keys(antes)).toContain("eventos.outbox");

    const escrito: string[] = [];
    const capturar = (...partes: unknown[]) => {
      escrito.push(partes.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" "));
    };
    for (const metodo of ["log", "info", "warn", "error", "debug", "trace"] as const) {
      vi.spyOn(console, metodo).mockImplementation(capturar);
    }
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation((parte) => {
      capturar(String(parte));
      return true;
    });
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((parte) => {
      capturar(String(parte));
      return true;
    });
    const { anclaje } = await anclar(base.db);
    stdout.mockRestore();
    stderr.mockRestore();

    const fila = await registroDeAncla(base, anclaje.secuencia);
    const todo = escrito.join("\n");
    expect(todo).not.toContain(fila.despues.sal);
    expect(todo).not.toContain(anclaje.huella);

    const despues = await conteos();
    expect(despues).toEqual({
      ...antes,
      "auditoria.registro": (antes["auditoria.registro"] ?? 0) + 1,
    });
    expect(despues["eventos.outbox"]).toBe(antes["eventos.outbox"]);
  });
});
