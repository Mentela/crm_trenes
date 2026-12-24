// La conciliación de las fotos pendientes de bienes en el worker real (T1-207; REQ-BIE-005): `componerModulos()` con un
// almacén de prueba (sin MinIO), pg-boss y las migraciones del monorepo sobre una base efímera de `pnpm infra`, en modo
// producción y como `crm_worker` (ADR 0018), igual que stcYTrafico.test.ts.
import type { ArchivoConsultado } from "@crm/archivos";
import { CONCILIAR_FOTOS } from "@crm/bienes/worker";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const EMPRESA = "concesionaria";

let base: BaseDePrueba;
let worker: Worker;

/** Las claves que la tarea le consultó al almacén del punto de composición. */
let consultadas: string[];
/** Las fotos guardadas que están en el almacén de prueba, por su clave. */
let enElAlmacen: Map<string, ArchivoConsultado>;
/** Lo que el worker escribió en su log. */
let lineasDelLog: { level: number; msg: string; pendientes?: number }[];

/**
 * Un almacén que solo tiene lo que siembra `sembrarFotoGuardada`: la conciliación consulta y, si no hay archivo, no lee
 * (leer solo hace falta para comprobar uno que está). Subir o firmar no lo hace nunca. Acá cualquiera de esas operaciones es un error.
 */
const noSeUsa = async (): Promise<never> => {
  throw new Error("El worker no usa esta operación del almacén");
};
const almacen = {
  prepararBucket: noSeUsa,
  subir: noSeUsa,
  leer: noSeUsa,
  urlFirmada: noSeUsa,
  async consultar(clave: string) {
    consultadas.push(clave);
    return enElAlmacen.get(clave) ?? null;
  },
  retencionMinimaDesde: (desde: Date) => desde,
  // La exige al armarse la conciliación de los PDF del acta (T1-218), que comparte el almacén y acá no corre.
  versionesDe: noSeUsa,
};

/** Una foto `pendiente` desde hace dos horas (la conciliación toma las de más de una hora), con su clave. */
async function sembrarFotoPendiente() {
  const [bien, observacion, foto] = [nuevoId("bie"), nuevoId("obs"), nuevoId("fob")];
  const hace2h = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const clave = `bienes/observaciones/${foto}`;
  await sql`
    insert into bienes.bienes (id, empresa_id, linea, registrado_por, registrado_en, actualizado_en)
    values (${bien}, ${EMPRESA}, 'belgrano', 'usuario:prueba', ${hace2h}, ${hace2h})`.execute(base.db);
  await sql`
    insert into bienes.observaciones (id, bien_id, empresa_id, texto, anexo_campo, anexo_valor, registrada_por, registrada_en)
    values (${observacion}, ${bien}, ${EMPRESA}, 'El andén tiene el borde desprendido', 'estado', 'Bueno',
            'usuario:prueba', ${hace2h})`.execute(base.db);
  await sql`
    insert into bienes.fotos_de_observacion
      (id, observacion_id, empresa_id, huella, nombre, autor, capturada_en, registrada_por, registrada_en,
       archivo_clave, tipo, tamano)
    values (${foto}, ${observacion}, ${EMPRESA}, ${"a".repeat(64)}, 'anden.jpg', 'Ana Pérez', ${hace2h},
            'usuario:prueba', ${hace2h}, ${clave}, 'image/jpeg', 100)`.execute(base.db);
  return { id: foto, clave };
}

/**
 * Una foto `guardada` que está en el almacén con su versión y en COMPLIANCE: con ella la corrida comprueba que el
 * almacén es el correcto antes de marcar ninguna (T1-393). La base solo admite la alta como `pendiente`.
 */
async function sembrarFotoGuardada() {
  const foto = await sembrarFotoPendiente();
  const version = `version-de-${foto.id}`;
  await sql`
    update bienes.fotos_de_observacion set estado = 'guardada', archivo_version = ${version}
     where id = ${foto.id}`.execute(base.db);
  enElAlmacen.set(foto.clave, {
    clave: foto.clave,
    version,
    huella: "a".repeat(64),
    tipo: "image/jpeg",
    tamano: 100,
    modoBloqueo: "COMPLIANCE",
    bloqueadoHasta: new Date("2100-01-01T00:00:00Z"),
    modificadoEn: new Date(Date.now() - 2 * 60 * 60 * 1000),
  });
  return foto;
}

async function estadoDeLaFoto(id: string) {
  const { rows } = await sql<{ estado: string }>`
    select estado from bienes.fotos_de_observacion where id = ${id}`.execute(base.db);
  return rows[0]?.estado;
}

/** Los trabajos de la tarea en pg-boss, del más viejo al más nuevo. */
async function trabajos() {
  const { rows } = await sql<{ id: string; state: string; retry_count: number; retry_limit: number; error: string }>`
    select id, state::text, retry_count, retry_limit, output->>'name' as error
      from pgboss.job where name = ${CONCILIAR_FOTOS} order by created_on`.execute(base.db);
  return rows;
}

/** Todo `update` de una foto falla con un error que no es transitorio, para que la corrida lance `ConciliacionConErrores`. */
async function romperLaEscrituraDeFotos() {
  await sql`
    create function public.escritura_rota() returns trigger language plpgsql as
      $$ begin raise exception 'escritura rota por el test' using errcode = 'internal_error'; end $$`.execute(base.db);
  await sql`
    create trigger escritura_rota before update on bienes.fotos_de_observacion
      for each row execute function public.escritura_rota()`.execute(base.db);
}
const arreglarLaEscrituraDeFotos = () =>
  sql`drop trigger escritura_rota on bienes.fotos_de_observacion`.execute(base.db);

/** El worker con todos los módulos; `cron`, si va, reemplaza el de la conciliación para no esperar una hora. */
async function iniciarWorker(cron?: string) {
  const compuestos = componerModulos({ configuracion: leerConfiguracionDeLosModulos({}), almacen });
  worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    ...compuestos,
    tareas: compuestos.tareas.map((t) => (cron && t.nombre === CONCILIAR_FOTOS ? { ...t, cron } : t)),
    log: pino({ level: "warn" }, { write: (linea: string) => void lineasDelLog.push(JSON.parse(linea)) }),
  });
  await worker.iniciar();
}

beforeEach(async () => {
  consultadas = [];
  enElAlmacen = new Map();
  lineasDelLog = [];
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 60_000);

afterEach(async () => {
  await worker?.detener();
  await base?.cerrar();
});

describe("conciliación de las fotos pendientes en el worker (T1-207)", () => {
  it("REQ-BIE-005: la tarea consulta en el almacén del punto de composición la clave de la foto pendiente y la cierra", async () => {
    const guardada = await sembrarFotoGuardada();
    const foto = await sembrarFotoPendiente();
    await iniciarWorker();

    await worker.ejecutarAhora(CONCILIAR_FOTOS);

    await expect.poll(async () => (await trabajos()).map((t) => t.state), { timeout: 20_000 }).toEqual(["completed"]);
    // Primero la guardada, que comprueba el almacén; la pendiente, al mirar el lote y al conciliarla (T1-393).
    expect(consultadas).toEqual([guardada.clave, foto.clave, foto.clave]);
    // Contrato 6.3.5: el archivo no llegó al almacén, así que la foto deja de ocupar su lugar.
    expect(await estadoDeLaFoto(foto.id)).toBe("fallida");
  }, 60_000);

  it("REQ-BIE-005: sin ninguna foto guardada para comprobar el almacén, la pendiente que no está sigue pendiente y queda un aviso en el log", async () => {
    const foto = await sembrarFotoPendiente();
    await iniciarWorker();

    await worker.ejecutarAhora(CONCILIAR_FOTOS);

    await expect.poll(async () => (await trabajos()).map((t) => t.state), { timeout: 20_000 }).toEqual(["completed"]);
    // La consultó y no estaba: no la marca porque el almacén puede ser el equivocado (contrato 6.3.5).
    expect(new Set(consultadas)).toEqual(new Set([foto.clave]));
    expect(await estadoDeLaFoto(foto.id)).toBe("pendiente");
    expect(lineasDelLog.filter((l) => l.msg.startsWith("No hay ninguna foto guardada"))).toMatchObject([
      { level: pino.levels.values.warn, pendientes: 1 },
    ]);
  }, 60_000);

  it("REQ-BIE-005: una corrida del cron con errores queda failed, no se reintenta en el acto y la siguiente corre", async () => {
    const guardada = await sembrarFotoGuardada();
    const foto = await sembrarFotoPendiente();
    await romperLaEscrituraDeFotos();
    // Una sola ocurrencia por hora, unos segundos adelante: todo trabajo de más es un reintento.
    const momento = new Date(Date.now() + 5000);
    await iniciarWorker(`${momento.getUTCSeconds()} ${momento.getUTCMinutes()} * * * *`);

    await vi.waitFor(async () => expect((await trabajos()).map((t) => t.state)).toEqual(["failed"]), {
      timeout: 30_000,
      interval: 100,
    });
    // Varios sondeos de la cola (cada 0,5 s) después, sigue siendo el único intento.
    await new Promise((listo) => setTimeout(listo, 3000));
    const [fallido, ...otros] = await trabajos();
    expect(fallido).toMatchObject({
      state: "failed",
      retry_limit: 0,
      retry_count: 0,
      error: "ConciliacionConErrores",
    });
    expect(otros).toEqual([]);
    expect(consultadas).toEqual([guardada.clave, foto.clave, foto.clave]);
    expect(await estadoDeLaFoto(foto.id)).toBe("pendiente");

    // El trabajo fallido no traba la cola `singleton`: la corrida siguiente también falla si nada cambió…
    await worker.ejecutarAhora(CONCILIAR_FOTOS);
    await expect
      .poll(async () => (await trabajos()).map((t) => [t.state, t.retry_limit]), { timeout: 20_000 })
      .toEqual([
        ["failed", 0],
        ["failed", 0],
      ]);
    // …y concilia la foto en cuanto se corrige la causa.
    await arreglarLaEscrituraDeFotos();
    await worker.ejecutarAhora(CONCILIAR_FOTOS);
    await expect
      .poll(async () => (await trabajos()).map((t) => t.state), { timeout: 20_000 })
      .toEqual(["failed", "failed", "completed"]);
    expect(await estadoDeLaFoto(foto.id)).toBe("fallida");
  }, 90_000);
});
