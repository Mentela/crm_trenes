// La conciliación de los PDF pendientes del acta del inventario inicial en el worker real (T1-218; REQ-BIE-006):
// `componerModulos()` con un almacén de prueba (sin MinIO), pg-boss y las migraciones del monorepo sobre una base efímera
// de `pnpm infra`, en modo producción y como `crm_worker` (ADR 0018), igual que conciliarFotos.test.ts.
import { createHash } from "node:crypto";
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
/** Los renglones de nivel `error` del log del worker. */
let alertas: Record<string, unknown>[];

const pdf = (texto: string) => Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`);
const huellaDe = (contenido: Buffer) => createHash("sha256").update(contenido).digest("hex");

/**
 * Un almacén de prueba con lo que haya en `archivos` (una versión, `v1`, por clave). La conciliación consulta, lista las
 * versiones y lee por la URL firmada; cualquier otra operación, sobre todo subir, es un error.
 */
let archivos: Map<string, Buffer>;
let consultadas: string[];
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
  await base.db.transaction().execute(async (trx) => {
    await sql`
      insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por, cerrado_en)
      values (${informe}, ${EMPRESA}, 'belgrano', '{"bienes":[]}', 1, 0, ${quienPide}, now())`.execute(trx);
    await sql`
      insert into bienes.pedidos_de_congelamiento (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, huella, pedido_por, pedido_en)
      values (${pedido}, ${EMPRESA}, 'belgrano', ${informe}, ${fecha}, ${referencia}, ${huella}, ${quienPide}, now())`.execute(
      trx,
    );
    await sql`
      insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en, pedido_id, pedido_por)
      values (${id}, ${EMPRESA}, 'belgrano', ${informe}, ${fecha}, ${referencia}, '{"bienes":[]}', ${huella}, 1, 0,
        ${quienConfirma}, now(), ${pedido}, ${quienPide})`.execute(trx);
    await sql`
      update bienes.pedidos_de_congelamiento
         set estado = 'confirmado', respondido_por = ${quienConfirma}, respondido_en = now(), inventario_id = ${id}
       where id = ${pedido}`.execute(trx);
  });
  return id;
}

/** Una intención `pendiente` del PDF `contenido` desde hace dos horas (la conciliación toma las de más de una hora). */
async function sembrarIntencion(contenido: Buffer) {
  const [id, acta] = [nuevoId("ipa"), nuevoId("aii")];
  const hace2h = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const clave = `bienes/actas/${acta}.pdf`;
  await sql`
    insert into bienes.intenciones_de_pdf_del_acta (id, inventario_id, empresa_id, linea, tipo, documento_id,
      archivo_clave, huella, tamano, registrada_por, registrada_en)
    values (${id}, ${inventario}, ${EMPRESA}, 'belgrano', 'acta', ${acta}, ${clave}, ${huellaDe(contenido)},
      ${contenido.length}, 'usuario:prueba', ${hace2h})`.execute(base.db);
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

/** Los trabajos de la tarea en pg-boss, del más viejo al más nuevo: estado, reintentos y tope de reintentos. */
async function trabajos() {
  const { rows } = await sql<{ state: string; retry_count: number; retry_limit: number }>`
    select state::text, retry_count, retry_limit
      from pgboss.job where name = ${CONCILIAR_PDFS_DEL_ACTA} order by created_on`.execute(base.db);
  return rows.map((t) => [t.state, t.retry_count, t.retry_limit]);
}

async function iniciarWorker() {
  const compuestos = componerModulos({ configuracion: leerConfiguracionDeLosModulos({}), almacen });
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
    log: pino({ level: "error" }, { write: (linea: string) => void alertas.push(JSON.parse(linea)) }),
  });
  await worker.iniciar();
}

beforeEach(async () => {
  archivos = new Map();
  consultadas = [];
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
    const huerfano = await sembrarIntencion(pdf("acta sin fila que la nombre"));
    archivos.set(huerfano.clave, pdf("acta sin fila que la nombre"));
    const ausente = await sembrarIntencion(pdf("acta que no llegó"));
    const cambiado = await sembrarIntencion(pdf("acta firmada"));
    archivos.set(cambiado.clave, pdf("acta cambiada"));
    await iniciarWorker();

    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);

    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([["completed", 0, 0]]);
    expect([...consultadas].sort()).toEqual([huerfano.clave, ausente.clave, cambiado.clave].sort());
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
    expect(consultadas).toEqual([intencion.clave]);
    expect(await estadoDe(intencion.id)).toBe("pendiente");

    await sql`drop trigger escritura_rota on bienes.intenciones_de_pdf_del_acta`.execute(base.db);
    await worker.ejecutarAhora(CONCILIAR_PDFS_DEL_ACTA);
    await expect.poll(trabajos, { timeout: 20_000 }).toEqual([
      ["failed", 0, 0],
      ["completed", 0, 0],
    ]);
    expect(await estadoDe(intencion.id)).toBe("fallida");
  }, 60_000);
});
