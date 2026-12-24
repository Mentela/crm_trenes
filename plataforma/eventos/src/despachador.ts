// Despachador del outbox (ADR 0003; REQ-PLA-004). Lo corre el worker (apps/worker):
//  1. `despacharOutbox()` toma los eventos pendientes (for update skip locked: dos workers no toman el mismo),
//     crea una entrega por suscripción externa que coincide y encola en pg-boss, en la misma transacción,
//     un trabajo por suscriptor interno y uno por entrega.
//  2. `procesarInterno()` corre el handler y marca la recepción en una sola transacción: si la marca ya
//     existe, no lo corre (idempotencia por evento.id aunque el despacho o el trabajo se repitan).
//  3. `entregar()` manda el webhook firmado fuera de toda transacción; ante 5xx, 408, 429 o error de red pide
//     reintento y pg-boss lo reprograma con backoff exponencial. Solo a https y a direcciones públicas: el host
//     se resuelve en cada envío y la conexión va a la dirección verificada (SSRF y rebinding de DNS).
//     Sobre una base de pruebas, o si no se sabe, no manda nada y la entrega queda `no_realizada` (marca.ts).
import http, { type OutgoingHttpHeaders } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { CompiledQuery } from "kysely";
import type { JobInsert, PgBoss } from "pg-boss";
import { opcionDeDesarrollo } from "./desarrollo.ts";
import { type Direccion, direccionPermitida, type Resolver, resolverDelSistema } from "./destinos.ts";
import { coincide, filtroValido } from "./filtros.ts";
import { firmar } from "./firma.ts";
import { crearControlDeEnvio, MarcaSinRespuesta } from "./marca.ts";
import { quitarReservados } from "./reservados.ts";
import type { EstadoDeEntrega, TablasDeEventos } from "./tablas.ts";
import type { Evento } from "./tipos.ts";

export const COLA_INTERNA = "eventos-internos";
export const COLA_WEBHOOKS = "eventos-webhooks";

export type TrabajoInterno = { suscriptor: string; eventoId: string };
export type TrabajoDeWebhook = { entregaId: string };

/**
 * Handler de otro módulo. `manejar` recibe la transacción donde se marca la recepción: lo que escriba ahí se
 * confirma junto con la marca, o se revierte con ella si falla (y pg-boss lo reintenta).
 */
export type Suscriptor = {
  /** Único en todo el sistema: `<modulo>.<proposito>`. Cambiarlo hace que reprocese eventos ya recibidos. */
  nombre: string;
  /** Filtros: `*`, `modulo.*` o un tipo exacto. */
  tipos: readonly string[];
  manejar(evento: Evento, trx: Transaction<object>): Promise<void>;
};

export type OpcionesDeDespachador<Esquema = TablasDeEventos> = {
  db: Kysely<Esquema>;
  /** Instancia de pg-boss ya iniciada (la maneja el worker). */
  boss: PgBoss;
  suscriptores?: readonly Suscriptor[];
  reloj?: Reloj;
  /** Resolución de nombres de las entregas. Por defecto, la del sistema (`dns.lookup`). */
  resolver?: Resolver;
  /** Solo desarrollo y pruebas: entrega a URLs `http://`. En producción `crearDespachador` la rechaza. */
  permitirHttp?: boolean;
  /**
   * Solo desarrollo y pruebas: entrega a direcciones privadas y loopback (el receptor local). En producción
   * `crearDespachador` la rechaza.
   */
  permitirRedPrivada?: boolean;
  /** Intentos de una entrega o de un handler antes de darlos por fallidos. Por defecto, 8. */
  maxIntentos?: number;
  /** Espera antes del primer reintento; se duplica en cada uno. Por defecto, 30 s. */
  esperaBaseSegundos?: number;
  /** Tope de la espera entre reintentos. Por defecto, 1 h. */
  esperaMaximaSegundos?: number;
  /** Tiempo máximo de una entrega HTTP. Por defecto, 10 s. */
  tiempoLimiteMs?: number;
  /** Eventos por pasada del despacho. Por defecto, 100. */
  lote?: number;
  /** Errores del barrido periódico y avisos de una marca de la base dudosa (el worker los manda al log). */
  alFallar?: (error: unknown) => void;
};

export type ResultadoDeEntrega = {
  estado: EstadoDeEntrega;
  intentos: number;
  codigo: number | null;
  /** true si la entrega sigue pendiente y hay que volver a intentarla. */
  reintentar: boolean;
};

export type Despachador = {
  despacharOutbox(): Promise<number>;
  procesarInterno(trabajo: TrabajoInterno): Promise<boolean>;
  entregar(entregaId: string): Promise<ResultadoDeEntrega>;
  iniciar(opciones?: { cadaMs?: number; sondeoSegundos?: number }): Promise<void>;
  detener(): Promise<void>;
};

/** Error que hace que pg-boss reprograme el trabajo. */
export class ErrorDeEntrega extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeEntrega";
  }
}

const NOMBRE_DE_SUSCRIPTOR = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

function validarSuscriptores(suscriptores: readonly Suscriptor[]) {
  const nombres = new Set<string>();
  for (const s of suscriptores) {
    if (!NOMBRE_DE_SUSCRIPTOR.test(s.nombre)) {
      throw new Error(`Suscriptor con nombre inválido "${s.nombre}": usá <modulo>.<proposito>`);
    }
    if (nombres.has(s.nombre)) throw new Error(`Suscriptor repetido: ${s.nombre}`);
    if (!s.tipos.length || !s.tipos.every(filtroValido)) {
      throw new Error(`El suscriptor ${s.nombre} tiene un filtro inválido: usá *, modulo.* o un tipo exacto`);
    }
    nombres.add(s.nombre);
  }
}

/** Adaptador para que pg-boss escriba sus trabajos dentro de nuestra transacción de Kysely. */
const adaptadorDe = (trx: Transaction<TablasDeEventos>) => ({
  async executeSql(texto: string, valores: unknown[] = []) {
    const { rows } = await trx.executeQuery(CompiledQuery.raw(texto, valores));
    return { rows: rows as unknown[] as Record<string, unknown>[] };
  },
});

/** Errores de red, de tiempo y de saturación del receptor: se reintentan. Otro 4xx no. */
const transitorio = (codigo: number | null) => codigo === null || codigo >= 500 || codigo === 408 || codigo === 429;

/** El destino no se permite (http o dirección no pública): la entrega falla sin reintentos. */
class DestinoNoPermitido extends Error {
  readonly code = "CRM_DESTINO_NO_PERMITIDO";
  constructor(motivo: string) {
    super(`Destino no permitido: ${motivo}`);
    this.name = "DestinoNoPermitido";
  }
}

/** La base es de pruebas o su marca es dudosa: la entrega no se realiza ni se reintenta. */
class EnvioFrenado extends Error {
  constructor(motivo: string) {
    super(`No se envió: ${motivo}`);
    this.name = "EnvioFrenado";
  }
}

const RED_NO_PERMITIDA = "el receptor resuelve a una dirección privada o reservada";

/**
 * `lookup` para la conexión: resuelve el host, rechaza si alguna dirección no es pública y entrega a la
 * conexión esas mismas direcciones. No hay una segunda resolución entre la verificación y el connect, así que
 * un DNS que cambia de respuesta (rebinding) no la saltea.
 */
function lookupVerificado(resolver: Resolver, permitirRedPrivada: boolean): LookupFunction {
  const verificar = (todas: readonly Direccion[], pedida: number | string | undefined) => {
    if (!permitirRedPrivada && todas.some((d) => !direccionPermitida(d.address))) {
      throw new DestinoNoPermitido(RED_NO_PERMITIDA);
    }
    const familia = pedida === "IPv4" || pedida === 4 ? 4 : pedida === "IPv6" || pedida === 6 ? 6 : undefined;
    const direcciones = todas.filter((d) => !familia || d.family === familia);
    if (!direcciones.length) {
      throw Object.assign(new Error("El host del receptor no tiene direcciones"), { code: "ENOTFOUND" });
    }
    return direcciones as [Direccion, ...Direccion[]];
  };
  return (host, opciones, callback) => {
    resolver(host)
      .then((todas) => verificar(todas, opciones.family))
      .then(
        (direcciones) => {
          if (opciones.all)
            callback(
              null,
              direcciones.map((d) => ({ ...d })),
            );
          else callback(null, direcciones[0].address, direcciones[0].family);
        },
        (error: NodeJS.ErrnoException) => callback(error, "", 0),
      );
  };
}

/** Motivo para `ultimo_error`, sin direcciones ni detalles de la red interna (solo el código del error). */
function motivoDeFalla(falla: unknown): string {
  if (falla instanceof DestinoNoPermitido || falla instanceof MarcaSinRespuesta) return falla.message;
  if (falla instanceof Error && (falla.name === "TimeoutError" || falla.name === "AbortError")) {
    return "Tiempo agotado";
  }
  const codigo = (falla as { code?: unknown } | null)?.code;
  if (typeof codigo !== "string" || !/^[A-Z0-9_]{2,40}$/.test(codigo)) return "Error de red";
  if (codigo === "ENOTFOUND" || codigo === "EAI_AGAIN") return `No se pudo resolver el host del receptor (${codigo})`;
  return `Error de red (${codigo})`;
}

/** POST sin redirecciones, sin conexiones reutilizadas y con la resolución verificada. Devuelve el código HTTP. */
function enviarPost(
  url: URL,
  headers: OutgoingHttpHeaders,
  cuerpo: string,
  lookup: LookupFunction,
  tiempoLimiteMs: number,
): Promise<number> {
  const cliente = url.protocol === "https:" ? https : http;
  return new Promise((resolver, rechazar) => {
    const pedido = cliente.request(
      url,
      {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(cuerpo) },
        // Sin agente: cada entrega abre su conexión con su propia verificación.
        agent: false,
        lookup,
        signal: AbortSignal.timeout(tiempoLimiteMs),
      },
      (respuesta) => {
        resolver(respuesta.statusCode ?? 0);
        respuesta.destroy();
      },
    );
    pedido.on("error", rechazar);
    pedido.end(cuerpo);
  });
}

export function crearDespachador<Esquema>(opciones: OpcionesDeDespachador<Esquema>): Despachador {
  const db = opciones.db as unknown as Kysely<TablasDeEventos>;
  const { boss } = opciones;
  const suscriptores = opciones.suscriptores ?? [];
  validarSuscriptores(suscriptores);
  const porNombre = new Map(suscriptores.map((s) => [s.nombre, s]));
  const reloj = opciones.reloj ?? relojDelSistema;
  const permitirHttp = opcionDeDesarrollo("permitirHttp", opciones.permitirHttp);
  const permitirRedPrivada = opcionDeDesarrollo("permitirRedPrivada", opciones.permitirRedPrivada);
  const lookup = lookupVerificado(opciones.resolver ?? resolverDelSistema, permitirRedPrivada);
  const maxIntentos = opciones.maxIntentos ?? 8;
  const tiempoLimiteMs = opciones.tiempoLimiteMs ?? 10_000;
  const lote = opciones.lote ?? 100;
  const alFallar = opciones.alFallar ?? ((error: unknown) => console.error("Despachador de eventos:", error));
  const motivoParaNoEnviar = crearControlDeEnvio(db, (motivo) =>
    alFallar(new Error(`Los webhooks no se envían: ${motivo}. Las entregas quedan no realizadas y no se reintentan`)),
  );
  // Cada trabajo lleva su política de reintentos: no depende de cómo se haya creado la cola.
  const reintentos: Pick<JobInsert, "retryLimit" | "retryDelay" | "retryBackoff" | "retryDelayMax"> = {
    retryLimit: maxIntentos,
    retryDelay: opciones.esperaBaseSegundos ?? 30,
    retryBackoff: true,
    retryDelayMax: opciones.esperaMaximaSegundos ?? 3600,
  };

  let colas: Promise<void> | undefined;
  const asegurarColas = () => {
    colas ??= Promise.all([boss.createQueue(COLA_INTERNA), boss.createQueue(COLA_WEBHOOKS)]).then(
      () => undefined,
      (error: unknown) => {
        colas = undefined;
        throw error;
      },
    );
    return colas;
  };

  async function despacharOutbox(): Promise<number> {
    await asegurarColas();
    return enTransaccion(db, async (trx) => {
      const pendientes = await trx
        .selectFrom("eventos.outbox")
        .select(["id", "tipo"])
        .where("despachado_en", "is", null)
        .orderBy("seq")
        .limit(lote)
        .forUpdate()
        .skipLocked()
        .execute();
      if (!pendientes.length) return 0;

      const suscripciones = await trx
        .selectFrom("eventos.suscripciones")
        .select(["id", "tipos"])
        .where("activa", "=", true)
        .execute();
      const internos: JobInsert<TrabajoInterno>[] = [];
      const externos: JobInsert<TrabajoDeWebhook>[] = [];
      for (const evento of pendientes) {
        for (const s of suscriptores) {
          if (coincide(evento.tipo, s.tipos)) {
            internos.push({ data: { suscriptor: s.nombre, eventoId: evento.id }, ...reintentos });
          }
        }
        const destinos = suscripciones.filter((s) => coincide(evento.tipo, s.tipos));
        if (!destinos.length) continue;
        const entregas = await trx
          .insertInto("eventos.entregas")
          .values(destinos.map((s) => ({ id: nuevoId("ent"), suscripcion_id: s.id, evento_id: evento.id })))
          .onConflict((oc) => oc.columns(["suscripcion_id", "evento_id"]).doNothing())
          .returning("id")
          .execute();
        for (const { id } of entregas) externos.push({ data: { entregaId: id }, ...reintentos });
      }

      const conexion = { db: adaptadorDe(trx) };
      if (internos.length) await boss.insert(COLA_INTERNA, internos, conexion);
      if (externos.length) await boss.insert(COLA_WEBHOOKS, externos, conexion);
      await trx
        .updateTable("eventos.outbox")
        .set({ despachado_en: sql<Date>`now()` })
        .where(
          "id",
          "in",
          pendientes.map((e) => e.id),
        )
        .execute();
      return pendientes.length;
    });
  }

  async function procesarInterno({ suscriptor, eventoId }: TrabajoInterno): Promise<boolean> {
    const handler = porNombre.get(suscriptor);
    if (!handler) throw new Error(`El suscriptor ${suscriptor} no está registrado en este worker`);
    return enTransaccion(db, async (trx) => {
      // Si otro proceso está corriendo el mismo trabajo, este insert espera a que termine: si confirmó, no hay
      // fila nueva y el handler no corre; si se revirtió, este lo procesa.
      const marca = await trx
        .insertInto("eventos.recepciones")
        .values({ suscriptor, evento_id: eventoId })
        .onConflict((oc) => oc.columns(["suscriptor", "evento_id"]).doNothing())
        .returning("evento_id")
        .executeTakeFirst();
      if (!marca) return false;
      const fila = await trx
        .selectFrom("eventos.outbox")
        .select(["id", "tipo", "version", "ocurrido", "datos", "reservados"])
        .where("id", "=", eventoId)
        .executeTakeFirstOrThrow();
      await handler.manejar({ ...fila, datos: fila.datos as Evento["datos"] }, trx as unknown as Transaction<object>);
      return true;
    });
  }

  /** La entrega que no se intenta: estado final con su motivo, sin contar un intento. */
  async function noRealizar(
    id: string,
    { intentos, ultimo_codigo }: { intentos: number; ultimo_codigo: number | null },
    motivo: string,
  ): Promise<ResultadoDeEntrega> {
    await db
      .updateTable("eventos.entregas")
      .set({ estado: "no_realizada", ultimo_error: motivo, actualizada_en: sql<Date>`now()` })
      .where("id", "=", id)
      .where("estado", "=", "pendiente")
      .execute();
    return { estado: "no_realizada", intentos, codigo: ultimo_codigo, reintentar: false };
  }

  async function entregar(entregaId: string): Promise<ResultadoDeEntrega> {
    const fila = await db
      .selectFrom("eventos.entregas as e")
      .innerJoin("eventos.suscripciones as s", "s.id", "e.suscripcion_id")
      .innerJoin("eventos.outbox as o", "o.id", "e.evento_id")
      .select([
        "e.estado",
        "e.intentos",
        "e.ultimo_codigo",
        "s.id as suscripcion_id",
        "s.url",
        "s.secreto",
        "o.id as evento_id",
        "o.tipo",
        "o.version",
        "o.ocurrido",
        "o.datos",
        "o.reservados",
      ])
      .where("e.id", "=", entregaId)
      .executeTakeFirst();
    if (!fila) throw noEncontrado("Entrega", entregaId);
    if (fila.estado !== "pendiente") {
      return { estado: fila.estado, intentos: fila.intentos, codigo: fila.ultimo_codigo, reintentar: false };
    }

    // Sobre estable y versionado; los datos reservados no salen (Ley 25.326).
    const cuerpo = JSON.stringify({
      id: fila.evento_id,
      tipo: fila.tipo,
      version: fila.version,
      ocurrido: fila.ocurrido.toISOString(),
      datos: quitarReservados(fila.datos as Evento["datos"], fila.reservados),
    });
    const timestamp = String(Math.floor(reloj.ahora().getTime() / 1000));
    let codigo: number | null = null;
    let error: string | null = null;
    let bloqueado = false;
    try {
      // Acá y no al despachar: pasan por acá también las entregas y los reintentos que ya estaban encolados. Si la
      // base no contesta, cuenta como un intento con falla transitoria.
      const motivo = await motivoParaNoEnviar();
      if (motivo) throw new EnvioFrenado(motivo);
      const url = new URL(fila.url);
      if (url.protocol !== "https:" && !(permitirHttp && url.protocol === "http:")) {
        throw new DestinoNoPermitido("la URL del receptor no es https");
      }
      // Con una IP literal la conexión no pasa por `lookup`: se verifica acá.
      const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
      if (isIP(host) && !permitirRedPrivada && !direccionPermitida(host)) {
        throw new DestinoNoPermitido(RED_NO_PERMITIDA);
      }
      // Una redirección no se sigue: el receptor es la URL registrada y nada más.
      codigo = await enviarPost(
        url,
        {
          "content-type": "application/json",
          "x-crm-evento": fila.tipo,
          "x-crm-evento-id": fila.evento_id,
          "x-crm-entrega": entregaId,
          "x-crm-suscripcion": fila.suscripcion_id,
          "x-crm-timestamp": timestamp,
          "x-crm-firma": firmar(fila.secreto, timestamp, cuerpo),
        },
        cuerpo,
        lookup,
        tiempoLimiteMs,
      );
      if (codigo < 200 || codigo >= 300) error = `HTTP ${codigo}`;
    } catch (falla) {
      if (falla instanceof EnvioFrenado) return noRealizar(entregaId, fila, falla.message);
      bloqueado = falla instanceof DestinoNoPermitido;
      error = motivoDeFalla(falla);
    }

    const intentos = fila.intentos + 1;
    const exito = codigo !== null && codigo >= 200 && codigo < 300;
    const estado: EstadoDeEntrega = exito
      ? "entregada"
      : !bloqueado && transitorio(codigo) && intentos < maxIntentos
        ? "pendiente"
        : "fallida";
    await db
      .updateTable("eventos.entregas")
      .set({ estado, intentos, ultimo_codigo: codigo, ultimo_error: error, actualizada_en: sql<Date>`now()` })
      .where("id", "=", entregaId)
      .where("estado", "=", "pendiente")
      .execute();
    return { estado, intentos, codigo, reintentar: estado === "pendiente" };
  }

  let temporizador: ReturnType<typeof setInterval> | undefined;
  let barriendo = false;
  let trabajando = false;

  async function iniciar({ cadaMs = 1000, sondeoSegundos = 2 } = {}) {
    if (trabajando) return;
    trabajando = true;
    try {
      await asegurarColas();
    } catch (error) {
      trabajando = false;
      throw error;
    }
    const sondeo = { pollingIntervalSeconds: sondeoSegundos };
    await boss.work<TrabajoInterno>(COLA_INTERNA, sondeo, async (trabajos) => {
      for (const t of trabajos) await procesarInterno(t.data);
    });
    await boss.work<TrabajoDeWebhook>(COLA_WEBHOOKS, sondeo, async (trabajos) => {
      for (const t of trabajos) {
        const resultado = await entregar(t.data.entregaId);
        if (resultado.reintentar) {
          throw new ErrorDeEntrega(`Entrega ${t.data.entregaId}: ${resultado.codigo ?? "sin respuesta"}`);
        }
      }
    });
    temporizador ??= setInterval(async () => {
      if (barriendo) return;
      barriendo = true;
      try {
        while ((await despacharOutbox()) === lote) {
          // quedan más pendientes: sigue sin esperar al próximo tic
        }
      } catch (error) {
        alFallar(error);
      } finally {
        barriendo = false;
      }
    }, cadaMs);
  }

  async function detener() {
    clearInterval(temporizador);
    temporizador = undefined;
    if (!trabajando) return;
    trabajando = false;
    await boss.offWork(COLA_INTERNA, { wait: true });
    await boss.offWork(COLA_WEBHOOKS, { wait: true });
  }

  return { despacharOutbox, procesarInterno, entregar, iniciar, detener };
}
