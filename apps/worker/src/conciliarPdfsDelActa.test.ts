// La conciliación de los PDF pendientes del acta del inventario inicial en el worker real (T1-218; REQ-BIE-006):
// `componerModulos()` con un almacén de prueba (sin MinIO), pg-boss y las migraciones del monorepo sobre una base efímera
// de `pnpm infra`, en modo producción y como `crm_worker` (ADR 0018), igual que conciliarFotos.test.ts.
import { createHash, randomBytes } from "node:crypto";
import type { Almacen } from "@crm/archivos";
import { CONCILIAR_PDFS_DEL_ACTA } from "@crm/bienes/worker";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const EMPRESA = "concesionaria";

let base: BaseDePrueba;
let worker: Worker;
let inventario: string;
/** Los renglones del log del worker, de nivel `error` salvo que el test pida más. */
let alertas: Record<string, unknown>[];

const pdf = (texto: string) => Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`);
const huellaDe = (contenido: Buffer) => createHash("sha256").update(contenido).digest("hex");

/**
 * Un almacén de prueba con lo que haya en `archivos` (una versión, `v1`, por clave). La conciliación consulta, lista las
 * versiones y lee por la URL firmada; cualquier otra operación, sobre todo subir, es un error.
 */
let archivos: Map<string, Buffer>;
let consultadas: string[];
/** Las claves cuyo contenido se bajó. */
let bajadas: string[];
const noSeUsa = async (): Promise<never> => {
  throw new Error("El worker no usa esta operación del almacén");
};
const almacen = {
  prepararBucket: noSeUsa,
  subir: noSeUsa,
  leer: noSeUsa,
  retencionMinimaDesde: (desde: Date) => desde,
  async consultar(clave: string) {
    consultadas.push(clave);
    const contenido = archivos.get(clave);
    if (!contenido) return null;
    return {
      clave,
      version: "v1",
      huella: huellaDe(contenido),
      tipo: "application/pdf",
      tamano: contenido.length,
      modoBloqueo: "COMPLIANCE" as const,
      bloqueadoHasta: new Date("2090-01-01T00:00:00Z"),
      modificadoEn: new Date(),
    };
  },
  async versionesDe(clave: string) {
    return archivos.has(clave)
      ? [{ clave, version: "v1", modificado: new Date(), ultima: true, marcaDeBorrado: false }]
      : [];
  },
  // `fetch` lee una URL `data:` sin red.
  async urlFirmada({ clave }: { clave: string }) {
    bajadas.push(clave);
    return `data:application/pdf;base64,${archivos.get(clave)?.toString("base64")}`;
  },
} satisfies Almacen & Record<"versionesDe" | "retencionMinimaDesde", unknown>;

/**
 * El inventario inicial congelado del que cuelgan las intenciones: lo pide una persona y lo confirma otra (REQ-BIE-006;
 * contrato 5.4.2 y 9.6.7). La base exige al confirmar la transacción que el pedido haya quedado `confirmado`.
 */
async function sembrarInventario() {
  const [informe, pedido, id] = [nuevoId("inc"), nuevoId("pci"), nuevoId("bii")];
  const [quienPide, quienConfirma] = ["usuario:prueba", "usuario:prueba-que-confirma"];
  // Lo que se pide y lo que se congela tienen que coincidir.
  const [fecha, referencia, huella] = ["2027-05-31", "Acta 1", "a".repeat(64)];
  // Ley 25.326, art. 4: el valor al azar del pedido va también adentro del contenido (T1-564; migración 0025 de bienes).
  const sal = randomBytes(32).toString("hex");
  await base.db.transaction().execute(async (trx) => {
    await sql`
      insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por, cerrado_en)
      values (${informe}, ${EMPRESA}, 'belgrano', '{"bienes":[]}', 1, 0, ${quienPide}, now())`.execute(trx);
    await sql`
      insert into bienes.pedidos_de_congelamiento (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, huella, sal, pedido_por, pedido_en)
      values (${pedido}, ${EMPRESA}, 'belgrano', ${informe}, ${fecha}, ${referencia}, ${huella}, ${sal}, ${quienPide},
        now())`.execute(trx);
    await sql`
      insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en, pedido_id, pedido_por)
      values (${id}, ${EMPRESA}, 'belgrano', ${informe}, ${fecha}, ${referencia},
        ${JSON.stringify({ sal, bienes: [] })}, ${huella}, 1, 0,
        ${quienConfirma}, now(), ${pedido}, ${quienPide})`.execute(trx);
    await sql`
      update bienes.pedidos_de_congelamiento
         set estado = 'confirmado', respondido_por = ${quienConfirma}, respondido_en = now(), inventario_id = ${id}
       where id = ${pedido}`.execute(trx);
  });
  return id;
}

/** Una intención `pendiente` del PDF `contenido` desde hace dos horas (la conciliación toma las de más de una hora). */
async function sembrarIntencion(contenido: Buffer, horas = 2) {
  const [id, acta] = [nuevoId("ipa"), nuevoId("aii")];
  const registradaEn = new Date(Date.now() - horas * 60 * 60 * 1000).toISOString();
  const clave = `bienes/actas/${acta}.pdf`;
  await sql`
    insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
      archivo_clave, huella, tamano, registrada_por, registrada_en)
    values (${id}, ${inventario}, ${EMPRESA}, 'belgrano', 'acta', ${acta}, ${clave}, ${huellaDe(contenido)},
      ${contenido.length}, 'usuario:prueba', ${registradaEn})`.execute(base.db);
  return { id, clave, acta, registradaEn };
}

/**
 * El acta cargada, con su PDF `asentada` y en el almacén, registrada antes que las pendientes: con ella la corrida
 * comprueba que el almacén es el correcto antes de marcar ninguna (T1-400). La base solo admite el alta como `pendiente`.
 */
async function sembrarAsentada() {
  const contenido = pdf("acta asentada");
  const { id, clave, acta, registradaEn } = await sembrarIntencion(contenido, 3);
  const constancias = JSON.stringify(["concesionario", "concedente", "bcyl"].map((parte) => ({ parte })));
  await sql`
    insert into bienes.actas_de_inventario_inicial (id, inventario_id, empresa_id, linea, huella_del_contenido,
      archivo_clave, archivo_version, archivo_huella, archivo_tamano, constancias, cargada_por, cargada_en,
      auditoria_secuencia, auditoria_huella)
    values (${acta}, ${inventario}, ${EMPRESA}, 'belgrano', ${"a".repeat(64)}, ${clave}, 'v1', ${huellaDe(contenido)},
      ${contenido.length}, ${constancias}, 'usuario:prueba', ${registradaEn}, 1, ${"b".repeat(64)})`.execute(base.db);
  await sql`update bienes.intenciones_de_pdf_del_acta set estado = 'asentada' where id = ${id}`.execute(base.db);
  // El almacén de prueba da a todo la versión `v1` y COMPLIANCE.
  archivos.set(clave, contenido);
  return { id, clave };
}

async function estadoDe(id: string) {
  const { rows } = await sql<{ estado: string }>`
    select estado from bienes.intenciones_de_pdf_del_acta where id = ${id}`.execute(base.db);
  return rows[0]?.estado;
}

/** Lo que la conciliación auditó de una intención. */
async function auditadoDe(id: string) {
  const { rows } = await sql<{ actor: string; accion: string }>`
    select actor, accion from auditoria.registro where recurso = ${`bienes.pdf-del-acta/${id}`}`.execute(base.db);
  return rows;
}

/** El detalle que la conciliación auditó de una intención: el motivo y lo que encontró en su clave. */
async function detalleAuditadoDe(id: string) {
  const { rows } = await sql<{ despues: unknown }>`
    select despues from auditoria.registro where recurso = ${`bienes.pdf-del-acta/${id}`}`.execute(base.db);
  return rows.map((r) => r.despues);
}

/** Los trabajos de la tarea en pg-boss, del más viejo al más nuevo: estado, reintentos y tope de reintentos. */
async function trabajos() {
  const { rows } = await sql<{ state: string; retry_count: number; retry_limit: number }>`
    select state::text, retry_count, retry_limit
      from pgboss.job where name = ${CONCILIAR_PDFS_DEL_ACTA} order by created_on`.execute(base.db);
  return rows.map((t) => [t.state, t.retry_count, t.retry_limit]);
}

/** El worker con todos los módulos; `nivel` es el del log que se junta en `alertas`, y `entorno`, las variables. */
async function iniciarWorker(nivel: "error" | "warn" = "error", entorno: Record<string, string> = {}) {
  const compuestos = componerModulos({ configuracion: leerConfiguracionDeLosModulos(entorno), almacen });
  // El cron real es de una vez por hora: si el test cayera en ese minuto, sumaría una corrida. Se lo aleja media hora.
  const cron = `${(new Date().getMinutes() + 30) % 60} * * * *`;
  const tareas = compuestos.tareas.map((t) => (t.nombre === CONCILIAR_PDFS_DEL_ACTA ? { ...t, cron } : t));
  worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "error",
    },
    ...compuestos,
    tareas,
    log: pino({ level: nivel }, { write: (linea: string) => void alertas.push(JSON.parse(linea)) }),
  });
  await worker.iniciar();
}

beforeEach(async () => {
  archivos = new Map();
  consultadas = [];
  bajadas = [];
  alertas = [];
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
  inventario = await sembrarInventario();
}, 60_000);

afterEach(async () => {
  await worker?.detener();
  await base?.cerrar();
});

describe("conciliación de los PDF pendientes del acta en el worker (T1-218)", () => {
  it("REQ-BIE-006: la tarea busca cada PDF en el almacén del punto de composición, marca su intención, la audita y alerta por el que no coincide", async () => {
    const asentada = await sembrarAsentada();
    const huerfano = await sembrarIntencion(pdf("acta sin fila que la nombre"));
    archivos.set(huerfano.clave, pdf("acta sin fila que la nombre"));
    const ausente = await sembrarIntencion(pdf("acta que no llegó"));
    const cambiado = await sembrarIntencion(pdf("acta firmada"));
    archivos.set(cambiado.clave, pdf("acta cambiada"));
    await iniciarWorker();

    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([["completed", 0, 0]]);
    // Una vez el PDF asentado, que comprueba el almacén; cada pendiente, al mirar el lote y al conciliarla (T1-400).
    expect(consultadas[0]).toBe(asentada.clave);
    expect([...consultadas].sort()).toEqual(
      [asentada, huerfano, huerfano, ausente, ausente, cambiado, cambiado].map((i) => i.clave).sort(),
    );
    for (const [{ id }, estado, accion] of [
      [huerfano, "huerfana", "marcar-pdf-huerfano"],
      [ausente, "fallida", "marcar-pdf-fallido"],
      [cambiado, "huella-distinta", "marcar-pdf-con-huella-distinta"],
    ] as const) {
      expect(await estadoDe(id)).toBe(estado);
      expect(await auditadoDe(id)).toEqual([{ actor: "sistema:bienes.conciliar-pdfs-del-acta", accion }]);
    }
    // La alerta de manipulación sale por el log del worker, con nivel `error` (pino: 50).
    expect(alertas).toEqual([expect.objectContaining({ level: 50, intencionId: cambiado.id, clave: cambiado.clave })]);
  }, 60_000);

  it("REQ-BIE-006: una corrida que falla queda failed sin reintento en el acto, deja la intención pendiente y la siguiente la concilia", async () => {
    const asentada = await sembrarAsentada();
    const intencion = await sembrarIntencion(pdf("acta que no llegó"));
    await sql`
      create function public.escritura_rota() returns trigger language plpgsql as
        $$ begin raise exception 'escritura rota por el test' using errcode = 'internal_error'; end $$`.execute(
      base.db,
    );
    await sql`
      create trigger escritura_rota before update on bienes.intenciones_de_pdf_del_acta
        for each row execute function public.escritura_rota()`.execute(base.db);
    await iniciarWorker();

    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([["failed", 0, 0]]);
    // Varios sondeos de la cola (cada 0,5 s) después, sigue siendo el único intento.
    await new Promise((listo) => setTimeout(listo, 2000));
    expect(await trabajos()).toEqual([["failed", 0, 0]]);
    // El PDF asentado, que comprueba el almacén, y la pendiente al mirar el lote y al conciliarla (T1-400).
    expect(consultadas).toEqual([asentada.clave, intencion.clave, intencion.clave]);
    expect(await estadoDe(intencion.id)).toBe("pendiente");

    consultadas = [];
    await sql`drop trigger escritura_rota on bienes.intenciones_de_pdf_del_acta`.execute(base.db);
    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);
    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([
      ["failed", 0, 0],
      ["completed", 0, 0],
    ]);
    expect(consultadas).toEqual([asentada.clave, intencion.clave, intencion.clave]);
    expect(await estadoDe(intencion.id)).toBe("fallida");
  }, 60_000);

  it("REQ-BIE-006: sin ningún PDF asentado para comprobar el almacén, la pendiente que no está sigue pendiente, sin auditoría y con un aviso en el log, y el trabajo queda completed (T1-400)", async () => {
    const intencion = await sembrarIntencion(pdf("acta que no llegó"));
    await iniciarWorker("warn");

    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

    // Como en las fotos: no hay con qué comprobar el almacén, pero no es una falla.
    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([["completed", 0, 0]]);
    expect(consultadas).toEqual([intencion.clave, intencion.clave]);
    expect(await estadoDe(intencion.id)).toBe("pendiente");
    expect(await auditadoDe(intencion.id)).toEqual([]);
    expect(alertas.filter((l) => String(l.msg).startsWith("No hay ningún PDF asentado"))).toMatchObject([
      { level: pino.levels.values.warn, pendientes: 1 },
    ]);
  }, 60_000);

  // Contrato 5.4.2: el tope es el que lee la API (T1-409). En la clave de `excedido` queda un archivo más grande que el
  // tope y que el PDF registrado: no es el que se cargó (T1-544).
  it.each([1, 51])(
    "REQ-BIE-006: con ARCHIVOS_TAMANO_MAXIMO_MB en %i, ese es el tope con que la conciliación mira cada PDF",
    async (mb) => {
      const tope = mb * 1024 * 1024;
      await sembrarAsentada();
      const enElTope = Buffer.alloc(tope, "a");
      const pasado = Buffer.alloc(tope + 1, "b");
      const valido = await sembrarIntencion(enElTope);
      archivos.set(valido.clave, enElTope);
      const excedido = await sembrarIntencion(pdf("acta más chica que lo que hay en su clave"));
      archivos.set(excedido.clave, pasado);
      await iniciarWorker("error", { ARCHIVOS_TAMANO_MAXIMO_MB: String(mb) });

      await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

      await expect.poll(trabajos, { timeout: 40_000 }).toEqual([["completed", 0, 0]]);
      expect(await estadoDe(valido.id)).toBe("huerfana");
      expect(await estadoDe(excedido.id)).toBe("huella-distinta");
      // La única alerta es la del que pasa el tope, y es por el tamaño.
      expect(alertas).toEqual([
        expect.objectContaining({ level: 50, intencionId: excedido.id, tamanoEncontrado: tope + 1 }),
      ]);
    },
    90_000,
  );

  // Contrato 5.4.2: un archivo distinto del registrado se baja si no pasa el tope configurado, para dejar en la auditoría
  // la huella de lo que se encontró; uno que lo pasa no se baja. Con 1 y con 51, el tope de 50 MB por omisión daría otro
  // resultado en una de las dos cargas (T1-544).
  it.each([1, 51])(
    "REQ-BIE-006: con ARCHIVOS_TAMANO_MAXIMO_MB en %i, la conciliación baja un archivo distinto del registrado que mide justo el tope y no baja uno de un byte más",
    async (mb) => {
      const tope = mb * 1024 * 1024;
      await sembrarAsentada();
      const enElTope = Buffer.alloc(tope, "a");
      const leido = await sembrarIntencion(pdf("acta más chica"));
      archivos.set(leido.clave, enElTope);
      const sinLeer = await sembrarIntencion(pdf("otra acta más chica"));
      archivos.set(sinLeer.clave, Buffer.alloc(tope + 1, "b"));
      await iniciarWorker("error", { ARCHIVOS_TAMANO_MAXIMO_MB: String(mb) });

      await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

      await expect.poll(trabajos, { timeout: 40_000 }).toEqual([["completed", 0, 0]]);
      expect(await estadoDe(leido.id)).toBe("huella-distinta");
      expect(await estadoDe(sinLeer.id)).toBe("huella-distinta");
      const [delLeido] = await detalleAuditadoDe(leido.id);
      expect(delLeido).toMatchObject({ encontrado: { huella: huellaDe(enElTope) } });
      expect(delLeido).not.toMatchObject({ motivo: "tamano-distinto" });
      const [delSinLeer] = await detalleAuditadoDe(sinLeer.id);
      expect(delSinLeer).toMatchObject({ motivo: "tamano-distinto", encontrado: { tamano: tope + 1 } });
      expect(bajadas).toContain(leido.clave);
      expect(bajadas).not.toContain(sinLeer.clave);
    },
    90_000,
  );
});
