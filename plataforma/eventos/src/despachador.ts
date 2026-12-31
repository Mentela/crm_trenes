// Despachador del outbox (ADR 0003; REQ-PLA-004). Lo corre el worker (apps/worker):
//  1. `despacharOutbox()` toma los eventos pendientes (for update skip locked: dos workers no toman el mismo),
//     crea una entrega por suscripción externa que coincide y encola en pg-boss, en la misma transacción,
//     un trabajo por suscriptor interno y uno por entrega.
//  2. `procesarInterno()` corre el handler y marca la recepción en una sola transacción: si la marca ya
//     existe, no lo corre (idempotencia por evento.id aunque el despacho o el trabajo se repitan).
//  3. `entregar()` manda el webhook firmado fuera de toda transacción; ante 5xx, 408, 429 o error de red pide
//     reintento y pg-boss lo reprograma con backoff exponencial. Solo a https y a direcciones públicas: el host
//     se resuelve en cada envío y la conexión va a la dirección verificada (SSRF y rebinding de DNS).
//     Sobre una base de pruebas no manda nada y la entrega queda `no_realizada`; si no se sabe de qué base es, queda
//     `retenida` (marca.ts). Con la suscripción pausada tampoco manda nada y la entrega espera, `pausada` (T1-437).
//  4. `reencolarRetenidas()` vuelve a encolar las retenidas cuando la marca dice `produccion`, y
//     `reencolarPausadas()` las pausadas cuando se reactiva su suscripción.
//  5. A un sistema externo sale solo el evento que su módulo declaró externo (T1-550; contrato 7.6.5.1; técnico 9.2.1
//     inc. 4). Lo dice `outbox.externo`, y se mira en 1, 3 y 4: una entrega que ya estaba queda `no_realizada`.
//  6. Si un trabajo falla, el error va a `alFallar` en cada intento, y a pg-boss, que lo guarda en la base, solo la
//     clase y el código (fallas.ts; Ley 25.326, art. 4; T1-541). A la consola va solo el resumen (T1-632).
//  7. Lo que agota sus intentos queda en `eventos.entregas_agotadas` antes de que pg-boss borre el trabajo, y vuelve a la
//     cola si una persona lo pide: `registrarAgotadas()` y `atenderReenvios()` (revisionDeAgotadas.ts; T1-656).
import http, { type OutgoingHttpHeaders } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { setTimeout as esperar } from "node:timers/promises";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { CompiledQuery } from "kysely";
import type { JobInsert, PgBoss } from "pg-boss";
import { COLA_INTERNA, COLA_WEBHOOKS, type TrabajoDeWebhook, type TrabajoInterno } from "./colas.ts";
import { opcionDeDesarrollo } from "./desarrollo.ts";
import { type Direccion, direccionPermitida, type Resolver, resolverDelSistema } from "./destinos.ts";
import { AvisoDelDespachador, avisar, codigoSeguro, IntentoFallido, porLaConsola, registrarFalla } from "./fallas.ts";
import { coincide, filtroValido } from "./filtros.ts";
import { firmar } from "./firma.ts";
import { crearControlDeEnvio, type Decision, MarcaSinRespuesta } from "./marca.ts";
import { quitarReservados } from "./reservados.ts";
import { crearRevisionDeAgotadas } from "./revisionDeAgotadas.ts";
import type { EstadoDeEntrega, TablasDeEventos } from "./tablas.ts";
import type { Evento } from "./tipos.ts";

export { COLA_INTERNA, COLA_WEBHOOKS, type TrabajoDeWebhook, type TrabajoInterno };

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
  /** Eventos por pasada del despacho y entregas por pasada del reencolado. Por defecto, 100. */
  lote?: number;
  /**
   * Recibe los errores del barrido periódico, cada intento fallido de un trabajo (`FallaDeTrabajo`) y los avisos del
   * despachador (`AvisoDelDespachador`), que son los únicos con un mensaje que puede ir entero al log. Los demás pueden
   * citar datos de una persona: no se guardan en la base, y al log va su resumen. Por defecto, el resumen a la consola.
   */
  alFallar?: (error: unknown) => void;
};

export type ResultadoDeEntrega = {
  estado: EstadoDeEntrega;
  intentos: number;
  codigo: number | null;
  /** true si la entrega sigue sin terminar y hay que volver a intentarla. */
  reintentar: boolean;
};

export type Despachador = {
  despacharOutbox(): Promise<number>;
  procesarInterno(trabajo: TrabajoInterno): Promise<boolean>;
  /** `trabajoId`: el trabajo de pg-boss que la corre. Si la entrega se frena, se da por terminado con ella. */
  entregar(entregaId: string, intentosPrevios?: number, trabajoId?: string): Promise<ResultadoDeEntrega>;
  /** Un lote de retenidas vuelve a la cola si la marca dice `produccion`; devuelve cuántas. */
  reencolarRetenidas(): Promise<number>;
  /** Un lote de pausadas vuelve a la cola si su suscripción está activa; devuelve cuántas. No lee la marca. */
  reencolarPausadas(): Promise<number>;
  /** Un lote de entregas que agotaron sus intentos queda en `eventos.entregas_agotadas`; devuelve cuántas (0 también si otro lo hace). */
  registrarAgotadas(): Promise<number>;
  /** Cierra las agotadas que ya se recibieron y encola un lote de las que se pidió reenviar; devuelve cuántas atendió. */
  atenderReenvios(): Promise<number>;
  /**
   * Antes de atender nada registra las que agotaron sus intentos; si no puede, a los diez segundos sigue sin eso y avisa.
   * `revisionMs`: cada cuánto se vuelven a buscar. Por defecto, un minuto. `avisoDelCandadoMs`: cuánto puede no poder
   * hacerlo, porque otro proceso tiene el candado, antes de avisar. Por defecto, cinco minutos.
   */
  iniciar(opciones?: {
    cadaMs?: number;
    sondeoSegundos?: number;
    revisionMs?: number;
    avisoDelCandadoMs?: number;
  }): Promise<void>;
  detener(): Promise<void>;
};

/** Error que hace que pg-boss reprograme el trabajo. Queda en la base: su mensaje no cita ningún error. */
export class ErrorDeEntrega extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeEntrega";
  }
}

/** `<modulo>.<proposito>`: es también el nombre con que se registra quién recibió cada evento. */
export const NOMBRE_DE_SUSCRIPTOR = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

/** Qué está mal en el nombre o en los filtros de un suscriptor, o `undefined`. Quien compone los módulos usa la misma regla. */
export function suscriptorInvalido({ nombre, tipos }: Pick<Suscriptor, "nombre" | "tipos">): string | undefined {
  if (!NOMBRE_DE_SUSCRIPTOR.test(nombre)) {
    return `Suscriptor con nombre inválido "${nombre}": usá <modulo>.<proposito>`;
  }
  if (!tipos.length || !tipos.every(filtroValido)) {
    return `El suscriptor ${nombre} tiene un filtro inválido: usá *, modulo.* o un tipo exacto`;
  }
  return undefined;
}

function validarSuscriptores(suscriptores: readonly Suscriptor[]) {
  const nombres = new Set<string>();
  for (const s of suscriptores) {
    const motivo = suscriptorInvalido(s);
    if (motivo) throw new Error(motivo);
    if (nombres.has(s.nombre)) throw new Error(`Suscriptor repetido: ${s.nombre}`);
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

type EstadoFrenado = "retenida" | "no_realizada" | "pausada";

/**
 * El evento no es externo, o la marca de la base o la pausa de la suscripción no dejan enviar: la entrega queda en
 * `estado` y no se reintenta.
 */
class EnvioFrenado extends Error {
  readonly estado: EstadoFrenado;
  constructor(estado: EstadoFrenado, motivo: string) {
    super(motivo);
    this.name = "EnvioFrenado";
    this.estado = estado;
  }
}

const NO_DECLARADO = "el evento no está declarado externo";

/** Cada cuánto se lee la marca cuando todo lo que espera es de suscripciones pausadas. */
const LECTURA_EN_PAUSA_MS = 60_000;

/** Lo que el arranque espera, en total, por la primera revisión de agotadas. Corre desde antes de aplazar la limpieza. */
const TOPE_DE_LA_PRIMERA_REVISION_MS = 10_000;
/** Cuánto puede seguir tomado el candado de la revisión antes de avisar: dos workers se lo turnan, y cada uno lo tiene segundos. */
const AVISO_DEL_CANDADO_MS = 5 * 60_000;
/** Cada cuánto prueba el arranque si el candado de la revisión se soltó. */
const ESPERA_DEL_CANDADO_MS = 100;
/** Cuándo se repite una revisión de agotadas que falló: antes del minuto, y sin leer los trabajos en cada pasada. */
const REINTENTO_DE_LA_REVISION_MS = 5000;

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
  let codigo: unknown;
  try {
    codigo = (falla as { code?: unknown } | null)?.code;
  } catch {
    // Un error que falla al leerle el código: la entrega sigue su curso, sin citarlo.
  }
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
  const alLog = opciones.alFallar ?? ((error: unknown) => porLaConsola(error));
  // Un log que falla no corta el barrido ni cambia el resultado de una entrega.
  const alFallar = (error: unknown) => avisar(alLog, error);
  const registrar = (cola: string, trabajo: { id: string; data: object }, error: unknown) =>
    registrarFalla(alLog, { cola, id: trabajo.id, datos: trabajo.data }, error);
  const decidirEnvio = crearControlDeEnvio(db, ({ accion, motivo }) => {
    const destino =
      accion === "retener"
        ? "Las entregas quedan retenidas y salen cuando la marca vuelva a decir produccion"
        : "Las entregas quedan no realizadas y no salen después; este proceso no envía más hasta reiniciarlo";
    alFallar(new AvisoDelDespachador(`Los webhooks no se envían: ${motivo}. ${destino}`));
  });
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

  /** Por suscripción activa, los tipos exactos que ya se avisaron: nunca más que los que piden sus filtros. */
  let avisados = new Map<string, ReadonlySet<string>>();

  /** Avisa una vez por suscripción y tipo, sin nada del evento ni la dirección. Con `*` o `modulo.*` no hace falta. */
  function avisarNoExternos(
    suscripciones: readonly { id: string; tipos: string[] }[],
    noExternos: ReadonlySet<string>,
  ) {
    const siguen = new Map<string, ReadonlySet<string>>();
    const nuevos: string[] = [];
    for (const { id, tipos } of suscripciones) {
      const previos = avisados.get(id);
      const vistos = new Set(tipos.filter((tipo) => previos?.has(tipo) || noExternos.has(tipo)));
      for (const tipo of vistos) {
        if (!previos?.has(tipo))
          nuevos.push(
            `La suscripción ${id} pide ${tipo}: un evento de ese tipo se guardó sin estar declarado externo y no sale`,
          );
      }
      if (vistos.size) siguen.set(id, vistos);
    }
    avisados = siguen;
    for (const aviso of nuevos) alFallar(new AvisoDelDespachador(aviso));
  }

  async function despacharOutbox(): Promise<number> {
    await asegurarColas();
    const { cantidad, suscripciones, noExternos } = await despacharUnLote();
    if (cantidad) avisarNoExternos(suscripciones, noExternos);
    return cantidad;
  }

  function despacharUnLote() {
    return enTransaccion(db, async (trx) => {
      const pendientes = await trx
        .selectFrom("eventos.outbox")
        .select(["id", "tipo", "externo"])
        .where("despachado_en", "is", null)
        .orderBy("seq")
        .limit(lote)
        .forUpdate()
        .skipLocked()
        .execute();
      if (!pendientes.length) return { cantidad: 0, suscripciones: [], noExternos: new Set<string>() };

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
        if (!evento.externo) continue;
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
      const noExternos = new Set(pendientes.filter((e) => !e.externo).map((e) => e.tipo));
      return { cantidad: pendientes.length, suscripciones, noExternos };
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

  const frenada = (estado: EstadoFrenado, motivo: string) => ({
    estado,
    ultimo_error: `No se envió: ${motivo}`,
    actualizada_en: sql<Date>`now()`,
  });

  /** Las que esperan y son de un evento no declarado externo se cierran: no pueden salir nunca (T1-550). */
  const cerrarNoExternas = () =>
    db
      .updateTable("eventos.entregas")
      .set(frenada("no_realizada", NO_DECLARADO))
      .where("estado", "in", ["retenida", "pausada"])
      .where("evento_id", "in", (eb) => eb.selectFrom("eventos.outbox").select("id").where("externo", "=", false))
      .execute();

  /** Un lote de las que están en `espera`, solo de suscripciones activas, vuelve a la cola en estado `vuelve`. */
  async function devolverALaCola(espera: "retenida" | "pausada", vuelve: "reencolada" | "reanudada"): Promise<number> {
    await asegurarColas();
    // El estado y el trabajo se confirman juntos: si el proceso se corta, la entrega sigue esperando.
    return enTransaccion(db, async (trx) => {
      const entregas = await trx
        .selectFrom("eventos.entregas as e")
        .innerJoin("eventos.outbox as o", "o.id", "e.evento_id")
        .innerJoin("eventos.suscripciones as s", "s.id", "e.suscripcion_id")
        .select(["e.id", "e.intentos"])
        .where("e.estado", "=", espera)
        .where("o.externo", "=", true)
        // Las de una suscripción pausada siguen esperando hasta que se reactive.
        .where("s.activa", "=", true)
        .orderBy("o.seq")
        .orderBy("e.id")
        .limit(lote)
        .forUpdate("e")
        .skipLocked()
        .execute();
      if (!entregas.length) return 0;
      await trx
        .updateTable("eventos.entregas")
        .set({ estado: vuelve, actualizada_en: sql<Date>`now()` })
        .where(
          "id",
          "in",
          entregas.map((e) => e.id),
        )
        .execute();
      const trabajos: JobInsert<TrabajoDeWebhook>[] = entregas.map((e) => ({
        data: { entregaId: e.id, intentosPrevios: e.intentos },
        ...reintentos,
      }));
      await boss.insert(COLA_WEBHOOKS, trabajos, { db: adaptadorDe(trx) });
      return entregas.length;
    });
  }

  // Sin leer la marca: la lee `entregar` antes de cada envío, y ahí una dudosa la retiene.
  async function reencolarPausadas(): Promise<number> {
    await cerrarNoExternas();
    return devolverALaCola("pausada", "reanudada");
  }

  let marcaLeidaEn = Number.NEGATIVE_INFINITY;
  /** La base no contestó la última vez que el barrido leyó la marca: ya se avisó. */
  let marcaMuda = false;

  async function reencolarRetenidas(): Promise<number> {
    await cerrarNoExternas();
    const esperan = await db
      .selectFrom("eventos.entregas as e")
      .innerJoin("eventos.suscripciones as s", "s.id", "e.suscripcion_id")
      .select(["e.estado", "s.activa"])
      .where("e.estado", "in", ["retenida", "pausada"])
      .groupBy(["e.estado", "s.activa"])
      .execute();
    // Sin nada que espere, que es lo normal, no se lee la marca.
    if (!esperan.length) {
      marcaMuda = false;
      return 0;
    }
    // Lo que espera por una pausa no puede salir: la marca se mira de vez en cuando, solo por si dice `pruebas`.
    const ahora = reloj.ahora().getTime();
    const puedeSalir = esperan.some((e) => e.estado === "retenida" && e.activa);
    if (!puedeSalir && ahora - marcaLeidaEn < LECTURA_EN_PAUSA_MS) return 0;
    marcaLeidaEn = ahora;
    const decision = await decidirEnvio(esperan.some((e) => e.estado === "retenida"));
    marcaMuda = false;
    if (decision.accion === "descartar") {
      await db
        .updateTable("eventos.entregas")
        .set(frenada("no_realizada", decision.motivo))
        .where("estado", "in", ["retenida", "pausada"])
        .execute();
    }
    return decision.accion === "enviar" ? devolverALaCola("retenida", "reencolada") : 0;
  }

  const { registrarAgotadas, aplazarLaLimpieza, devolverLaLimpieza, atenderReenvios } = crearRevisionDeAgotadas({
    db,
    lote,
    asegurarColas,
    async encolar(trx, internos, externos) {
      const conexion = { db: adaptadorDe(trx) };
      const conPolitica = <T extends object>(trabajos: T[]) => trabajos.map((data) => ({ data, ...reintentos }));
      if (internos.length) await boss.insert(COLA_INTERNA, conPolitica(internos), conexion);
      if (externos.length) await boss.insert(COLA_WEBHOOKS, conPolitica(externos), conexion);
    },
  });

  /** `alFallarElEnvio`: el error original de un envío que no llegó a tener respuesta; en la fila queda solo un motivo. */
  async function intentarEntrega(
    entregaId: string,
    intentosPrevios?: number,
    trabajoId?: string,
    alFallarElEnvio?: (error: unknown) => void,
  ): Promise<ResultadoDeEntrega> {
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
        "s.activa",
        "o.id as evento_id",
        "o.tipo",
        "o.version",
        "o.ocurrido",
        "o.datos",
        "o.reservados",
        "o.externo",
      ])
      .where("e.id", "=", entregaId)
      .executeTakeFirst();
    if (!fila) throw noEncontrado("Entrega", entregaId);
    // Una reencolada o reanudada solo la atiende el trabajo que creó el reencolado: el de antes, si sigue vivo, enviaría
    // por segunda vez.
    const vigente =
      fila.estado === "pendiente" ||
      ((fila.estado === "reencolada" || fila.estado === "reanudada") && intentosPrevios !== undefined);
    if (!vigente) {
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
      // Antes que la marca y la pausa: no va a salir nunca, así que no espera a ninguna.
      if (!fila.externo) throw new EnvioFrenado("no_realizada", NO_DECLARADO);
      // Acá y no al despachar: pasan por acá también las entregas y los reintentos que ya estaban encolados. Si la
      // base no contesta, cuenta como un intento con falla transitoria.
      const decision = await decidirEnvio(fila.estado === "reencolada").catch((falla: unknown): Decision => {
        // Pausada no iba a salir igual: espera, sin gastar un intento.
        if (!fila.activa && falla instanceof MarcaSinRespuesta) return { accion: "enviar" };
        throw falla;
      });
      if (decision.accion !== "enviar") {
        throw new EnvioFrenado(decision.accion === "retener" ? "retenida" : "no_realizada", decision.motivo);
      }
      // Después de la marca, para que una dudosa la retenga y `pruebas` la cierre también con la suscripción pausada. La
      // que ya estuvo retenida vuelve a `retenida`: no puede olvidar que exige `produccion`.
      if (!fila.activa) {
        throw new EnvioFrenado(fila.estado === "reencolada" ? "retenida" : "pausada", "la suscripción está pausada");
      }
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
      if (falla instanceof EnvioFrenado) {
        // No cuenta como intento. El trabajo de pg-boss se da por terminado en la misma transacción: si quedara vivo por
        // un corte, competiría con el que crea el reencolado.
        const { estado, message: motivo } = falla;
        await enTransaccion(db, async (trx) => {
          await trx
            .updateTable("eventos.entregas")
            .set(frenada(estado, motivo))
            .where("id", "=", entregaId)
            .where("estado", "=", fila.estado)
            .execute();
          if (trabajoId) await boss.complete(COLA_WEBHOOKS, trabajoId, null, { db: adaptadorDe(trx) });
        });
        return { estado, intentos: fila.intentos, codigo: fila.ultimo_codigo, reintentar: false };
      }
      // Antes de guardar el resultado: si la base falla ahí, este error no se pierde.
      alFallarElEnvio?.(falla);
      bloqueado = falla instanceof DestinoNoPermitido;
      error = motivoDeFalla(falla);
    }

    const intentos = fila.intentos + 1;
    const exito = codigo !== null && codigo >= 200 && codigo < 300;
    const reintentar = !exito && !bloqueado && transitorio(codigo) && intentos - (intentosPrevios ?? 0) < maxIntentos;
    // Una reencolada que se reintenta sigue reencolada: no puede olvidar que estuvo retenida. Igual la reanudada.
    const estado: EstadoDeEntrega = exito ? "entregada" : reintentar ? fila.estado : "fallida";
    await db
      .updateTable("eventos.entregas")
      .set({ estado, intentos, ultimo_codigo: codigo, ultimo_error: error, actualizada_en: sql<Date>`now()` })
      .where("id", "=", entregaId)
      .where("estado", "=", fila.estado)
      .execute();
    return { estado, intentos, codigo, reintentar };
  }

  const entregar: Despachador["entregar"] = (entregaId, intentosPrevios, trabajoId) =>
    intentarEntrega(entregaId, intentosPrevios, trabajoId);

  let temporizadores: ReturnType<typeof setInterval>[] = [];
  let trabajando = false;
  /** Las pasadas del barrido que están corriendo: `detener` las espera, para no cerrar la base en el medio. */
  const pasadasEnCurso = new Set<Promise<void>>();

  /** Corre `pasada` cada `cadaMs`, sin superponerla, y la repite sin esperar mientras el lote salga completo. */
  function barrer(pasada: () => Promise<number>, cadaMs: number, alFallarLaPasada: (error: unknown) => void) {
    let barriendo = false;
    const barrido = async () => {
      try {
        while ((await pasada()) === lote && trabajando) {
          // quedan más: sigue sin esperar al próximo tic
        }
      } catch (error) {
        alFallarLaPasada(error);
      } finally {
        barriendo = false;
      }
    };
    return setInterval(() => {
      if (barriendo) return;
      barriendo = true;
      const enCurso = barrido().finally(() => pasadasEnCurso.delete(enCurso));
      pasadasEnCurso.add(enCurso);
    }, cadaMs);
  }

  /**
   * La revisión de agotadas, cada `revisionMs`: en cada pasada sería leer muy seguido los trabajos de siete días. Cuenta como
   * hecha solo si corrió y no quedó ninguna. Con el candado tomado (`undefined`) se repite en la pasada siguiente, y si falla,
   * a los segundos. Mientras no haya una completa reciente, pg-boss no borra trabajos: serían entregas perdidas sin rastro.
   */
  function crearRevision(revisionMs: number, avisoDelCandadoMs: number) {
    let completa = Number.NEGATIVE_INFINITY;
    let proxima = Number.NEGATIVE_INFINITY;
    /** Desde cuándo está tomado el candado cada vez que se lo prueba, y si ya se avisó: una vez hasta que se suelte. */
    let tomadoDesde: number | undefined;
    let avisado = false;
    function mirarElCandado(tomado: boolean) {
      if (!tomado) {
        tomadoDesde = undefined;
        avisado = false;
        return;
      }
      tomadoDesde ??= performance.now();
      if (avisado || performance.now() - tomadoDesde < avisoDelCandadoMs) return;
      avisado = true;
      const aviso =
        "Otro proceso tiene tomado el candado de las entregas que agotaron sus intentos y no lo suelta: mientras tanto no se " +
        "registra ni se reenvía ninguna. Si no hay otro worker andando, hay que cerrar esa sesión de la base";
      alFallar(new AvisoDelDespachador(aviso));
    }
    /** La del arranque puede seguir corriendo cuando empieza el barrido: no se superponen. */
    let revisando = false;
    return async (topeMs?: number): Promise<number | undefined> => {
      const ahora = performance.now();
      if (revisando || ahora < proxima) return 0;
      revisando = true;
      let cuantas: number | undefined;
      try {
        cuantas = await registrarAgotadas(topeMs);
        mirarElCandado(cuantas === undefined);
        if (cuantas !== undefined && cuantas < lote) {
          completa = ahora;
          proxima = ahora + revisionMs;
        }
      } catch (error) {
        // Falló por otra cosa: el candado no estaba tomado.
        mirarElCandado(false);
        proxima = ahora + Math.min(revisionMs, REINTENTO_DE_LA_REVISION_MS);
        throw error;
      } finally {
        if (ahora - completa > 2 * revisionMs) await aplazarLaLimpieza().catch(alFallar);
        else if (completa === ahora) await devolverLaLimpieza().catch(alFallar);
        revisando = false;
      }
      return cuantas;
    };
  }

  /**
   * La primera revisión, antes de atender nada: si el worker estuvo parado más de siete días, va antes que la limpieza de
   * pg-boss. Dice si terminó. No lanza: si no puede, el worker arranca igual y el barrido la sigue intentando.
   */
  async function primeraRevision(revisar: ReturnType<typeof crearRevision>, limite: number): Promise<boolean> {
    try {
      while (trabajando && performance.now() < limite) {
        const cuantas = await revisar(limite - performance.now());
        if (cuantas !== undefined && cuantas < lote) return true;
        if (cuantas === undefined) await esperar(ESPERA_DEL_CANDADO_MS);
      }
    } catch (error) {
      alFallar(error);
    }
    return false;
  }

  /**
   * Espera la primera revisión hasta `limite` y ni un poco más, aunque la base no conteste: lo que quede corriendo lo corta su
   * propio tope, y `detener` lo espera.
   */
  async function esperarLaPrimeraRevision(revisar: ReturnType<typeof crearRevision>, limite: number) {
    const primera = primeraRevision(revisar, limite);
    const enCurso = primera.then(() => {}).finally(() => pasadasEnCurso.delete(enCurso));
    pasadasEnCurso.add(enCurso);
    const corte = new AbortController();
    const plazo = esperar(Math.max(0, limite - performance.now()), false, { signal: corte.signal }).catch(() => false);
    const termino = await Promise.race([primera, plazo]);
    corte.abort();
    if (termino || !trabajando) return;
    const aviso =
      "El worker arranca sin terminar de registrar las entregas que agotaron sus intentos: lo sigue intentando";
    alFallar(new AvisoDelDespachador(aviso));
  }

  async function iniciar({
    cadaMs = 1000,
    sondeoSegundos = 2,
    revisionMs = 60_000,
    avisoDelCandadoMs = AVISO_DEL_CANDADO_MS,
  } = {}) {
    if (trabajando) return;
    trabajando = true;
    const limite = performance.now() + TOPE_DE_LA_PRIMERA_REVISION_MS;
    // Antes que nada: el mantenimiento de pg-boss corre al minuto de arrancar, y si la base está lenta la primera revisión
    // puede no llegar antes.
    await aplazarLaLimpieza().catch(alFallar);
    try {
      await asegurarColas();
    } catch (error) {
      trabajando = false;
      throw error;
    }
    const revisar = crearRevision(revisionMs, avisoDelCandadoMs);
    await esperarLaPrimeraRevision(revisar, limite);
    // Se detuvo mientras esperaba.
    if (!trabajando) return;
    const sondeo = { pollingIntervalSeconds: sondeoSegundos };
    await boss.work<TrabajoInterno>(COLA_INTERNA, sondeo, async (trabajos) => {
      for (const t of trabajos) {
        try {
          await procesarInterno(t.data);
        } catch (error) {
          registrar(COLA_INTERNA, t, error);
          throw new IntentoFallido(t.data.suscriptor, error);
        }
      }
    });
    await boss.work<TrabajoDeWebhook>(COLA_WEBHOOKS, sondeo, async (trabajos) => {
      for (const t of trabajos) {
        const { entregaId, intentosPrevios } = t.data;
        let motivo = "sin respuesta";
        let resultado: ResultadoDeEntrega;
        try {
          resultado = await intentarEntrega(entregaId, intentosPrevios, t.id, (falla) => {
            registrar(COLA_WEBHOOKS, t, falla);
            motivo = codigoSeguro(falla instanceof MarcaSinRespuesta ? falla.cause : falla);
          });
        } catch (error) {
          registrar(COLA_WEBHOOKS, t, error);
          throw new IntentoFallido(`la entrega ${entregaId}`, error);
        }
        if (resultado.reintentar) throw new ErrorDeEntrega(`Entrega ${entregaId}: ${resultado.codigo ?? motivo}`);
      }
    });
    // Aparte del despacho: una marca bloqueada tarda 3 s en cada lectura y no puede demorar los eventos internos. Si la
    // base no contesta al leerla se avisa una vez, no en cada pasada.
    temporizadores = [
      barrer(despacharOutbox, cadaMs, alFallar),
      barrer(reencolarPausadas, cadaMs, alFallar),
      barrer(reencolarRetenidas, cadaMs, (error) => {
        if (error instanceof MarcaSinRespuesta) {
          if (marcaMuda) return;
          marcaMuda = true;
        }
        alFallar(error);
      }),
      barrer(async () => (await revisar()) ?? 0, cadaMs, alFallar),
      barrer(atenderReenvios, cadaMs, alFallar),
    ];
  }

  async function detener() {
    for (const t of temporizadores) clearInterval(t);
    temporizadores = [];
    if (!trabajando) return;
    trabajando = false;
    await boss.offWork(COLA_INTERNA, { wait: true });
    await boss.offWork(COLA_WEBHOOKS, { wait: true });
    await Promise.all(pasadasEnCurso);
  }

  return {
    despacharOutbox,
    procesarInterno,
    entregar,
    reencolarRetenidas,
    reencolarPausadas,
    registrarAgotadas: async () => (await registrarAgotadas()) ?? 0,
    atenderReenvios,
    iniciar,
    detener,
  };
}
