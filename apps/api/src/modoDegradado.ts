// Modo degradado del STC (ADR 0019; REQ-STC-002). Contrato 7.7.2: cada línea opera con el STC de BCyL con licencias
// vigentes o con un sistema alternativo con las suyas; el simulador es para construir, probar y capacitar. Si una línea
// no cumple, la API igual arranca: solo las rutas de operación de STC y tráfico de esa línea responden 503
// `stc-no-habilitado` con el motivo. La configuración del sistema conectado (/stc/sistemas-conectados, solo el
// concesionario escribe) queda disponible, para corregirla desde la propia API; al cargarla, la línea vuelve a operar
// sin reiniciar, en esta instancia al instante y en las demás réplicas en hasta un minuto. Antes de la TdP, una línea sin sistema conectado no se degrada (contrato 5.2.1 inc. 7: la decisión del
// sistema es de la transición y rige desde la TdP).
//
// Quién arma qué: composicion.ts da la evaluación (`componerEvaluacionDelStc`, con `@crm/stc/arranque`); arranque.ts
// crea el modo en producción y llama a `iniciar` antes de escuchar (audita y loguea); app.ts instala los hooks.

import { randomUUID } from "node:crypto";
import { setTimeout as esperar } from "node:timers/promises";
import { auditar } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { dentroDeAlcance } from "@crm/identidad";
import { aProblema, ErrorDeDominio, type Reloj, soloElCamino } from "@crm/nucleo";
import { type ResumenDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";
import type { ProblemaDeArranque } from "@crm/stc/arranque";
import { LINEAS_DE_LA_CONCESION } from "@crm/stc/contratos";
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";

/** Una línea que no puede operar con el STC, con el motivo de `@crm/stc/arranque` o el del propio control. */
export type LineaDegradada = Omit<ProblemaDeArranque, "motivo"> & {
  motivo: ProblemaDeArranque["motivo"] | "control-no-disponible";
};

/** Las líneas que hoy no pueden operar (ya aplicada la regla de la TdP). */
export type EvaluarLineas = () => Promise<readonly LineaDegradada[]>;

/** La evaluación y la empresa concesionaria, dueña de las líneas que evalúa (composicion.ts). */
export type EvaluacionDelStc = { empresa: string; evaluar: EvaluarLineas };

/** Rutas de operación de STC y tráfico: las que se cortan por línea en modo degradado. */
export const PREFIJOS_DE_OPERACION = ["/stc", "/trafico"] as const;
/** Configuración del sistema conectado: siempre disponible, es la vía de recuperación (ADR 0019 §1). */
export const PREFIJOS_DE_CONFIGURACION = ["/stc/sistemas-conectados"] as const;

const ACTOR = "sistema:api.modo-degradado";
const RECURSO = "stc.modo-degradado";
/**
 * Cada cuánto se reevalúa como mucho (al llegar un pedido de operación), haya fallado o no la anterior. La invalidación
 * al cargar la configuración solo alcanza a la instancia que atendió la escritura: con varias réplicas de la API, las
 * demás se enteran por este plazo (ADR 0019 §1).
 */
const REEVALUAR_MS = 60_000;

const bajo = (prefijo: string, url: string) => url === prefijo || url.startsWith(`${prefijo}/`);

/**
 * ADR 0019 §2: antes de la TdP (`hoy` < `tomaDePosesion`, fechas civiles argentinas `AAAA-MM-DD`), una línea sin
 * sistema conectado no se degrada: el sistema se decide en la transición y rige desde la TdP (contrato 5.2.1 inc. 7;
 * anexo IV 5.5 multa el atraso respecto de la TdP). El simulador o un instrumento fuera de vigencia sí degradan.
 */
export function lineasQueSeDegradan(
  problemas: readonly LineaDegradada[],
  { hoy, tomaDePosesion }: { hoy: string; tomaDePosesion: string },
): LineaDegradada[] {
  return problemas.filter((p) => p.motivo !== "sin-sistema" || hoy >= tomaDePosesion);
}

/**
 * El motivo de una línea degradada, para la respuesta: genérico, sin la referencia de la licencia o del contrato ni sus
 * fechas, que son datos contractuales del concesionario (contrato 7.2.10.2). El detalle completo va al log y a la
 * auditoría.
 */
function motivoPublico({ linea, motivo }: LineaDegradada): string {
  switch (motivo) {
    case "sin-sistema":
      return `La línea ${linea} no tiene un sistema conectado vigente`;
    case "simulador":
      return `La línea ${linea} tiene configurado el simulador del STC`;
    case "instrumento-vencido":
      return `La línea ${linea} tiene vencida la licencia o el contrato del STC`;
    case "instrumento-no-vigente":
      return `La línea ${linea} tiene una licencia o un contrato del STC que todavía no rige`;
    case "renovacion-en-otra-configuracion":
      return `La línea ${linea} tiene la renovación del instrumento del STC cargada en otra configuración`;
    case "control-no-disponible":
      return `No se pudo comprobar la configuración del STC de la línea ${linea}`;
  }
}

/**
 * 503 problem+json de una ruta de operación de una línea degradada: dice cuál, el motivo genérico y cómo se corrige.
 * `pedirPorLinea`: el pedido es un listado sin `linea` y, con líneas degradadas, se pide por línea (ADR 0019 §1).
 */
export function stcNoHabilitado(
  lineas: readonly LineaDegradada[],
  { pedirPorLinea = false }: { pedirPorLinea?: boolean } = {},
): ErrorDeDominio {
  return new ErrorDeDominio({
    codigo: "stc-no-habilitado",
    titulo: "La línea no está habilitada para operar con el STC",
    estado: 503,
    detalle:
      `${lineas.map(motivoPublico).join("; ")}. Contrato 7.7.2: la API funciona en modo degradado para ` +
      `${lineas.length === 1 ? "esa línea" : "esas líneas"} (ADR 0019). El concesionario carga o renueva el sistema ` +
      "conectado en /stc/sistemas-conectados y la línea vuelve a operar sin reiniciar la API." +
      (pedirPorLinea ? " Mientras tanto, este listado se pide por línea (?linea=): las otras responden normal." : ""),
  });
}

/**
 * 503 de una escritura cuyo recurso no se pudo leer antes: no se sabe si su línea es una de las degradadas, así que no
 * pasa (contrato 7.7.2). No nombra ninguna línea ni dice qué falló.
 */
const lineaNoComprobada = () =>
  new ErrorDeDominio({
    codigo: "linea-no-comprobada",
    titulo: "No se pudo comprobar la línea del recurso",
    estado: 503,
    detalle:
      "Hay líneas que hoy no pueden operar con el STC (contrato 7.7.2) y no se pudo comprobar de cuál es este recurso. " +
      "No se guardó nada: volvé a intentarlo.",
  });

export type ModoDegradado = {
  /**
   * Evalúa por primera vez, audita y loguea qué líneas quedan degradadas y por qué. La API no escucha antes. Con la
   * auditoría ocupada reintenta unas pocas veces (`REINTENTOS_DEL_ARRANQUE`); si no puede auditar, lanza.
   */
  iniciar(): Promise<readonly LineaDegradada[]>;
  /** Las líneas degradadas, reevaluadas si cambió el día o se cargó configuración del STC desde la última vez. */
  vigentes(): Promise<readonly LineaDegradada[]>;
  /** La configuración del STC cambió: el próximo pedido de operación reevalúa. */
  invalidar(): void;
  /**
   * Al cerrar la API, antes de cerrar la base: deja la cola completa en el log antes de esperar nada, espera el
   * reintento en curso y hace un último intento de auditar los cambios pendientes, que repite mientras la auditoría
   * esté ocupada, todo con tope de tiempo (`topeDeCierreMs`); lo que no se pudo auditar o no terminó a tiempo queda completo en el log (ADR 0019 §3). No lanza.
   */
  cerrar(): Promise<void>;
  /** Espera el reintento de la auditoría que corre en segundo plano, si hay uno (para el cierre y los tests). */
  esperarAuditoria(): Promise<void>;
  /** La empresa concesionaria, dueña de las líneas evaluadas: el corte es solo para quien la tiene en su alcance. */
  readonly empresa: string;
};

export type OpcionesDelModoDegradado<Esquema> = EvaluacionDelStc & {
  /** La base de la auditoría (técnico 9.1.4: registro inviolable). */
  db: Kysely<Esquema>;
  log: FastifyBaseLogger;
  /** Para reevaluar al cambiar el día civil: una licencia vence o llega la TdP sin reiniciar la API. */
  reloj: Reloj;
  /** Cuántos cambios sin auditar guarda como mucho la cola en memoria (por omisión, `TOPE_DE_PENDIENTES`). */
  topeDePendientes?: number;
  /** Cuánto espera `cerrar()` como mucho los últimos intentos de auditar (por omisión, `TOPE_DE_CIERRE_MS`). */
  topeDeCierreMs?: number;
  /** Los reintentos de `iniciar()` con la auditoría ocupada (por omisión, `REINTENTOS_DEL_ARRANQUE`). */
  reintentosDelArranque?: ReintentosDelArranque;
  /** Pausa entre un intento de vaciar la cola y el siguiente, sin pedidos (por omisión, `REINTENTO_DE_LA_COLA_MS`). */
  reintentoDeLaColaMs?: number;
};

export type ReintentosDelArranque = {
  /** Cuántas veces se intenta auditar en total, contando la primera. */
  intentos: number;
  /** Cuánto se espera entre un intento y el siguiente. */
  esperaMs: number;
  /** Desde el primer intento: pasado este tiempo no empieza otro, aunque queden. No corta el que está en curso. */
  topeMs: number;
};

/**
 * El arranque con la auditoría ocupada (T1-646; contrato 7.7.2; técnico 9.1.4): la API no escucha sin su registro, pero
 * tampoco se rinde a la primera, porque otra instancia puede estar importando un anexo grande con la cabeza de la cadena
 * tomada (hoy, unos 6 s con 700 filas; T1-648). Con los 2 s que va a esperar cada intento (T1-640), los cinco y sus
 * cuatro esperas llevan 14 s. El tope cubre los intentos que tarden más que eso en contestar 503, por ejemplo porque la
 * conexión llegó despacio. Una conexión que no llega no es de este caso: su error no es de dominio y termina el arranque
 * enseguida, sin reintento.
 */
export const REINTENTOS_DEL_ARRANQUE: ReintentosDelArranque = { intentos: 5, esperaMs: 1000, topeMs: 15_000 };

/**
 * Tope del último intento de auditar al cerrar: una base colgada a mitad de una consulta no debe dejar el cierre sin
 * volver (el orquestador mandaría SIGKILL). Igual que el `connectionTimeoutMillis` del pool de la API.
 */
export const TOPE_DE_CIERRE_MS = 5000;

/**
 * Cuánto se espera al cerrar entre un intento y el siguiente con la auditoría ocupada (T1-646). Cada intento ya espera
 * la cabeza (2 s con T1-640), así que alcanza con una pausa corta; si contestara 503 enseguida, son unos veinte intentos
 * hasta el tope, no un ciclo sin pausa.
 */
const ESPERA_ENTRE_INTENTOS_AL_CERRAR_MS = 250;

/**
 * Cada cuánto se reintenta sola la cola de cambios sin auditar (T1-658; contrato 7.7.2; técnico 9.1.4). Se cuenta desde
 * que terminó el intento anterior, así que nunca se encima con él. Por qué 10 s:
 * - Cada intento espera la cabeza hasta 2 s (`ESPERA_DE_LA_CABEZA_MS` de `@crm/auditoria`) con una de las diez conexiones
 *   de la API: con esta pausa la ocupa a lo sumo 2 de cada 12 s, y no suma otro que espere a cada rato.
 * - Las cargas que hoy ocupan la auditoría duran unos 6 o 7 s: casi siempre alcanza con uno o dos reintentos.
 * - Es bastante menos que el minuto de `REEVALUAR_MS`, que es lo que ya tardaba con pedidos de operación llegando.
 * El registro lleva la hora del cambio, no la del reintento: la pausa no cambia lo que se audita.
 */
export const REINTENTO_DE_LA_COLA_MS = 10_000;

/**
 * Tope de la cola de cambios sin auditar. Un cambio entra con cada reevaluación que cambia el conjunto: la del plazo de
 * un minuto (`REEVALUAR_MS`), la del cambio de día y la que dispara `invalidar()` con cada escritura 2xx en
 * /stc/sistemas-conectados, sin plazo mínimo entre ellas. Así que no es «una por minuto como mucho»: escrituras seguidas
 * de la configuración con la base de la auditoría caída pueden llenarla rápido. 100 alcanza para horas de cambios
 * ordinarios; si se llega, los intermedios se fusionan (ver `encolar`) y la cola no crece más.
 */
export const TOPE_DE_PENDIENTES = 100;

/**
 * SQLSTATE de clase 23 que no son permanentes. 23514 (check_violation) lo lanza el trigger de `auditoria.registro`
 * cuando `registrado_en` retrocede respecto de la cabeza (plataforma/auditoria/db/migraciones/0004-limites-del-registro.sql,
 * contrato 7.2.9.1): pasa, p. ej., tras un failover a un servidor con el reloj atrasado, y se arregla solo cuando el
 * reloj alcanza a la cabeza. Sacar el cambio de la cola por eso lo perdería sin necesidad.
 */
const TRANSITORIOS_DE_CLASE_23 = new Set(["23514"]);

/**
 * Un `ErrorDeDominio` de estado 500 o más no habla del registro sino del momento (la auditoría ocupada, 503): el mismo
 * registro se puede guardar más tarde (T1-646; técnico 9.1.4). Los 4xx rechazan el registro mismo.
 */
const esDominioTransitorio = (error: unknown) => error instanceof ErrorDeDominio && error.estado >= 500;

/**
 * Un error de la auditoría que no se arregla reintentando: el registro mismo no se puede guardar. Son los rechazos
 * de `acotar()` (fuera de límite, `ErrorDeDominio` 4xx) y los SQLSTATE de clase 22 (dato inválido, p. ej. 22P05) y 23
 * (restricción violada), salvo 23514 (`TRANSITORIOS_DE_CLASE_23`). Los demás (conexión, solo lectura, serialización,
 * timeouts, `ErrorDeDominio` de estado 500 o más) son transitorios: el cambio queda en la cola (contrato 7.7.2; técnico 9.1.4).
 */
export function esErrorPermanente(error: unknown): boolean {
  if (error instanceof ErrorDeDominio) return !esDominioTransitorio(error);
  const codigo = (error as { code?: unknown } | null)?.code;
  if (typeof codigo !== "string" || TRANSITORIOS_DE_CLASE_23.has(codigo)) return false;
  return /^2[23][0-9A-Z]{3}$/.test(codigo);
}

const DIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const clave = (lineas: readonly LineaDegradada[]) => JSON.stringify(lineas.map((l) => [l.linea, l.motivo, l.detalle]));

/**
 * Con qué se reconoce que una falla de la cola ya está en el log (T1-658): la clase y el código, el lugar donde falló, y
 * la clase y el código de la causa. Sin el lugar, dos errores sin código se confundían: el pool que no da una conexión y
 * «auditoria.cabeza está vacía» son los dos `Error`. No lleva el mensaje, que puede traer datos y cambiar entre un intento
 * y otro del mismo error; por eso tampoco el resto de la pila. Queda en la memoria: no se escribe en el log.
 */
export const claveDeLaFalla = ({ clase, codigo, pila, causa }: ResumenDelError) =>
  JSON.stringify([clase, codigo, pila[0], causa?.clase, causa?.codigo]);

/** Cómo terminó un intento de vaciar la cola: vacía, detenido por la auditoría ocupada (503) o por otro error. */
type ResultadoDeLaCola = "vacia" | "ocupada" | "fallida";

export function crearModoDegradado<Esquema>({
  empresa,
  evaluar,
  db,
  log,
  reloj,
  topeDePendientes = TOPE_DE_PENDIENTES,
  topeDeCierreMs = TOPE_DE_CIERRE_MS,
  reintentosDelArranque = REINTENTOS_DEL_ARRANQUE,
  reintentoDeLaColaMs = REINTENTO_DE_LA_COLA_MS,
}: OpcionesDelModoDegradado<Esquema>): ModoDegradado {
  let lineas: readonly LineaDegradada[] = [];
  let diaEvaluado: string | undefined;
  let invalidado = false;
  let evaluadaEn: number | undefined;
  let enCurso: Promise<readonly LineaDegradada[]> | undefined;

  /** Evalúa; si falla, degrada todas las líneas (lo conservador) y reintenta más tarde, sin impedir el arranque. */
  async function evaluarSinFallar(): Promise<{ lineas: readonly LineaDegradada[]; fallo: boolean }> {
    try {
      return { lineas: await evaluar(), fallo: false };
    } catch (error) {
      log.error(
        { falla: resumenDelError(error) },
        "no se pudo evaluar la configuración del STC: todas las líneas quedan degradadas",
      );
      return {
        fallo: true,
        lineas: LINEAS_DE_LA_CONCESION.map((linea) => ({
          linea,
          motivo: "control-no-disponible" as const,
          detalle: `No se pudo comprobar la configuración del STC de la línea ${linea}`,
        })),
      };
    }
  }

  /**
   * Un cambio del conjunto evaluado, con el momento en que se evaluó, a la espera de su registro de auditoría. Si es la
   * fusión de varios cambios consecutivos (cola llena), `fusion` dice cuántos y el rango de sus `evaluadoEn`, y
   * `evaluadoEn` es el del último (`fusion.hasta`), desde el que rigen `lineas`.
   */
  type Evaluacion = {
    momento: "arranque" | "cambio";
    lineas: readonly LineaDegradada[];
    evaluadoEn: Date;
    fusion?: { cambios: number; desde: Date; hasta: Date };
  };

  /**
   * Cambios evaluados cuya auditoría todavía no salió bien, en el orden en que se evaluaron (técnico 9.1.4: registro
   * inviolable; ADR 0019 §3). Se auditan todos, no solo el último: cada uno es un período en que la línea operó o no.
   * Vive en memoria a propósito: la auditoría falla justamente cuando la base no responde, así que una cola en la misma
   * base no serviría. Por eso ningún cambio sale de la cola sin dejar su contenido completo en el log: el log es el
   * registro de respaldo (contrato 7.7.2; técnico 9.1.4; ADR 0019 §3).
   */
  const pendientes: Evaluacion[] = [];
  /** El reintento en segundo plano: uno solo en vuelo; resuelve `true` si dejó la cola vacía. */
  let auditando: Promise<ResultadoDeLaCola> | undefined;
  /** Desde cuándo no empieza ningún registro de la cola (de `performance.now()`). Lo fija el cierre. */
  let limiteDelCierre = Number.POSITIVE_INFINITY;
  /** Lo que quedó auditado después de ese límite, por un intento que ya estaba en curso. */
  const auditadosTarde: Evaluacion[] = [];
  /** El próximo reintento de la cola: uno solo, y solo mientras la cola tenga algo y no haya un intento en curso. */
  let proximoReintento: ReturnType<typeof setTimeout> | undefined;
  /**
   * Los intentos fallidos desde que la cola dejó de vaciarse, para que un error que se repite no llene el log: qué
   * errores ya se escribieron, y qué cambios ya quedaron completos ahí.
   */
  let racha = { intentosFallidos: 0, cambiosAuditados: 0, errores: new Set<string>() };
  const yaEnElLog = new WeakSet<Evaluacion>();

  /** Lo que se audita de una evaluación, y lo que va completo al log si no se puede auditar. Sin datos personales. */
  const contenido = ({ momento, lineas: nuevas, evaluadoEn, fusion }: Evaluacion) => ({
    momento,
    lineasDegradadas: nuevas.map(({ linea, motivo, detalle }) => ({ linea, motivo, detalle })),
    evaluadoEn: evaluadoEn.toISOString(),
    ...(fusion
      ? {
          fusion: { cambios: fusion.cambios, desde: fusion.desde.toISOString(), hasta: fusion.hasta.toISOString() },
        }
      : {}),
  });

  function loguear({ momento, lineas: nuevas }: Evaluacion) {
    const datos = nuevas.map(({ linea, motivo, detalle }) => ({ linea, motivo, detalle }));
    if (nuevas.length) {
      log.warn(
        { lineasDegradadas: datos, momento },
        `api en modo degradado (ADR 0019): las rutas de operación de STC y tráfico de ${nuevas
          .map((l) => l.linea)
          .join(", ")} responden 503 stc-no-habilitado`,
      );
    } else {
      log.info({ lineasDegradadas: [], momento }, "STC habilitado en todas las líneas (ADR 0019)");
    }
  }

  async function registrar(evaluacion: Evaluacion) {
    await auditar(db, {
      actor: ACTOR,
      accion: "evaluar",
      recurso: RECURSO,
      antes: null,
      despues: contenido(evaluacion),
    });
  }

  /**
   * Audita la evaluación del arranque. Con la auditoría ocupada reintenta unas pocas veces, con tope
   * (`REINTENTOS_DEL_ARRANQUE`); con cualquier otro error, o si se acaban, lanza: la API no arranca sin su registro
   * (contrato 7.7.2; técnico 9.1.4; ADR 0019 §3). El intento que dio 503 se revirtió entero: no se audita dos veces.
   */
  async function registrarElArranque(evaluacion: Evaluacion) {
    const { intentos, esperaMs, topeMs } = reintentosDelArranque;
    // Reloj monótono, no `reloj`: mide una espera del proceso, no una fecha.
    const limite = performance.now() + topeMs;
    for (let intento = 1; ; intento++) {
      try {
        return await registrar(evaluacion);
      } catch (error) {
        const queda = intento < intentos && performance.now() + esperaMs < limite;
        if (!esDominioTransitorio(error) || !queda) throw error;
        log.warn(
          { falla: resumenDelError(error), intento, intentos, esperaMs },
          "no se pudo auditar el modo degradado al arrancar: se reintenta y la API todavía no escucha",
        );
        await esperar(esperaMs);
      }
    }
  }

  /**
   * Encola un cambio. Contrato 7.7.2 y técnico 9.1.4 (ADR 0019 §3): la cola no crece más allá de `topeDePendientes` y
   * ningún cambio sale de ella sin quedar completo en el log con `log.error`. Al superar el tope:
   * - se conservan el primer cambio pendiente (el estado desde el que se partió) y el último (el que rige);
   * - los dos intermedios más viejos se fusionan en uno: cada cambio es el conjunto completo de las líneas de la
   *   concesión, así que dos cambios consecutivos son siempre sobre las mismas líneas. El fusionado lleva el estado
   *   final (las líneas del segundo) con el momento desde el que rige (`evaluadoEn` del segundo, que es `fusion.hasta`):
   *   el registro no puede afirmar que ese estado regía en un momento en que regía otro. `fusion` dice cuántos cambios
   *   lleva y el rango de sus `evaluadoEn` (`desde`..`hasta`), cuyos estados intermedios quedan solo en el log. Antes,
   *   los dos van completos al log;
   * - si no hay dos intermedios (tope menor que 3), no hay nada que fusionar: el más viejo sale de la cola, completo al
   *   log.
   */
  function encolar(evaluacion: Evaluacion) {
    pendientes.push(evaluacion);
    while (pendientes.length > topeDePendientes) {
      const [a, b] = [pendientes[1], pendientes[2]];
      if (pendientes.length >= 4 && a && b) {
        const fusionado: Evaluacion = {
          momento: a.momento,
          lineas: b.lineas,
          // Contrato 7.7.2; técnico 9.1.4: `b.lineas` rige desde el `evaluadoEn` de `b` (= `fusion.hasta`), no desde `a`.
          evaluadoEn: b.evaluadoEn,
          fusion: {
            cambios: (a.fusion?.cambios ?? 1) + (b.fusion?.cambios ?? 1),
            desde: a.fusion?.desde ?? a.evaluadoEn,
            hasta: b.fusion?.hasta ?? b.evaluadoEn,
          },
        };
        log.error(
          { cambiosFusionados: [contenido(a), contenido(b)], fusionado: contenido(fusionado), tope: topeDePendientes },
          "cola de auditoría del modo degradado llena: dos cambios intermedios se fusionan en uno (el detalle de cada uno queda en este log)",
        );
        pendientes.splice(1, 2, fusionado);
        continue;
      }
      const descartado = pendientes.shift() as Evaluacion;
      log.error(
        { cambioNoAuditado: contenido(descartado), tope: topeDePendientes },
        "cola de auditoría del modo degradado llena: el cambio más viejo sale de la cola sin auditar (queda en este log)",
      );
    }
  }

  /** Saca de la cola una evaluación por identidad: mientras se auditaba, la cola pudo correrse (tope, fusión). */
  function sacar(evaluacion: Evaluacion) {
    const indice = pendientes.indexOf(evaluacion);
    if (indice >= 0) pendientes.splice(indice, 1);
  }

  /**
   * Audita los cambios pendientes en orden. Un error permanente saca de la cola ese cambio (completo al log) y sigue con
   * el próximo; uno transitorio detiene la auditoría: ese cambio y los que siguen quedan para el próximo intento, y el
   * log lleva la cola completa. Al cerrar, tampoco empieza el de otro cambio si ya venció el tope.
   *
   * `solo`: lo lanzó el temporizador, sin que nadie pida nada (T1-658). Si falla con un error que ya está en el log y
   * todos los cambios de la cola también, no lo repite. Cuando la cola se vacía, el log lo dice.
   */
  async function auditarPendientes(solo: boolean): Promise<ResultadoDeLaCola> {
    while (pendientes[0]) {
      if (performance.now() >= limiteDelCierre) return "fallida";
      const evaluacion = pendientes[0];
      try {
        await registrar(evaluacion);
        sacar(evaluacion);
        racha.cambiosAuditados++;
        if (performance.now() >= limiteDelCierre) auditadosTarde.push(evaluacion);
      } catch (error) {
        if (esErrorPermanente(error)) {
          sacar(evaluacion);
          log.error(
            { falla: resumenDelError(error), cambioNoAuditado: contenido(evaluacion) },
            "no se puede auditar el cambio del modo degradado (error permanente): sale de la cola y queda en este log",
          );
          continue;
        }
        const falla = resumenDelError(error);
        const cual = claveDeLaFalla(falla);
        racha.intentosFallidos++;
        if (!solo || !racha.errores.has(cual) || !pendientes.every((p) => yaEnElLog.has(p))) {
          log.error(
            { falla, cambiosPendientes: pendientes.length, pendientes: pendientes.map(contenido) },
            "no se pudo auditar el cambio del modo degradado",
          );
          // Después de escribirlo: si el log falla, el intento siguiente lo vuelve a escribir.
          racha.errores.add(cual);
          for (const pendiente of pendientes) yaEnElLog.add(pendiente);
        }
        return esDominioTransitorio(error) ? "ocupada" : "fallida";
      }
    }
    const { intentosFallidos, cambiosAuditados } = racha;
    racha = { intentosFallidos: 0, cambiosAuditados: 0, errores: new Set() };
    if (intentosFallidos) {
      log.info({ intentosFallidos, cambiosAuditados }, "no quedan cambios del modo degradado pendientes de auditar");
    }
    return "vacia";
  }

  function cortarElReintento() {
    clearTimeout(proximoReintento);
    proximoReintento = undefined;
  }

  /**
   * Si quedó algo en la cola, la reintenta sola después de una pausa (T1-658; contrato 7.7.2; técnico 9.1.4): sin
   * pedidos de operación, el cambio esperaba en memoria hasta el cierre aunque la auditoría ya estuviera libre. No
   * mantiene vivo el proceso, y desde que empieza el cierre no se programa ninguno: ahí manda `auditarAlCerrar`.
   */
  function programarElReintento() {
    cortarElReintento();
    if (!pendientes.length || limiteDelCierre !== Number.POSITIVE_INFINITY) return;
    proximoReintento = setTimeout(() => void auditarEnSegundoPlano({ solo: true }), reintentoDeLaColaMs);
    proximoReintento.unref();
  }

  /**
   * Lanza el reintento en segundo plano, o devuelve el que ya está en vuelo (nunca hay dos a la vez). Mientras corre no
   * hay temporizador; al terminar, se programa el próximo si quedó algo. Nunca rechaza, ni si falla el log: quien no la
   * espera no deja un rechazo sin atender, que cerraría la API.
   */
  function auditarEnSegundoPlano({ solo = false } = {}): Promise<ResultadoDeLaCola> {
    if (!auditando) {
      cortarElReintento();
      const enVuelo: Promise<ResultadoDeLaCola> = auditarPendientes(solo)
        .catch((error): ResultadoDeLaCola => {
          try {
            log.error(
              { falla: resumenDelError(error), pendientes: pendientes.map(contenido) },
              "error inesperado al auditar el modo degradado",
            );
          } catch {
            // Falló el log: no hay dónde decirlo. La cola sigue como estaba y se reintenta.
          }
          return "fallida";
        })
        .finally(() => {
          if (auditando === enVuelo) auditando = undefined;
          programarElReintento();
        });
      auditando = enVuelo;
    }
    return auditando;
  }

  /**
   * El último intento de vaciar la cola al cerrar; devuelve si quedó vacía. Con la auditoría ocupada lo repite mientras
   * quede tiempo (T1-646; contrato 7.7.2; técnico 9.1.4): un despliegue no puede dejar un cambio solo en el log porque
   * la cabeza de la cadena estuvo tomada unos segundos. Con cualquier otro error no insiste. Ningún registro empieza
   * desde `limiteDelCierre`, tampoco el del cambio siguiente; el que esté en curso no se corta.
   */
  async function auditarAlCerrar(): Promise<boolean> {
    await enCurso?.catch(() => undefined);
    await auditando;
    while (pendientes.length) {
      if (performance.now() >= limiteDelCierre) return false;
      const resultado = await auditarEnSegundoPlano();
      if (resultado !== "ocupada") return resultado === "vacia";
      if (performance.now() + ESPERA_ENTRE_INTENTOS_AL_CERRAR_MS >= limiteDelCierre) return false;
      await esperar(ESPERA_ENTRE_INTENTOS_AL_CERRAR_MS);
    }
    return true;
  }

  async function reevaluar(momento: "arranque" | "cambio") {
    const ahora = reloj.ahora();
    const dia = DIA.format(ahora);
    // Antes de evaluar: una configuración cargada mientras tanto vuelve a invalidar y no se pierde.
    invalidado = false;
    const resultado = await evaluarSinFallar();
    const cambio = clave(resultado.lineas) !== clave(lineas);
    lineas = resultado.lineas;
    diaEvaluado = dia;
    evaluadaEn = ahora.getTime();
    if (momento === "arranque") {
      const evaluacion = { momento, lineas, evaluadoEn: ahora };
      loguear(evaluacion);
      // En el arranque, sin auditoría no se arranca (como toda escritura): no queda pendiente, lanza.
      await registrarElArranque(evaluacion);
      return lineas;
    }
    // ADR 0019 §3: el estado nuevo rige ya (la línea se corta o vuelve a operar sin esperar a la auditoría) y el cambio
    // queda pendiente hasta auditarse; esta evaluación y las siguientes lo reintentan (al llegar un pedido de operación
    // o al minuto, REEVALUAR_MS), en orden con los anteriores que sigan pendientes. Sin pedidos, lo reintenta el
    // temporizador (REINTENTO_DE_LA_COLA_MS).
    // Los pedidos solo esperan la auditoría de un cambio nuevo (un intento, junto con los anteriores que sigan
    // pendientes); sin cambio, el reintento de la cola corre en segundo plano y el pedido no lo espera.
    if (cambio) {
      const evaluacion = { momento, lineas, evaluadoEn: ahora };
      loguear(evaluacion);
      encolar(evaluacion);
      // Si el reintento en vuelo ya había vaciado la cola antes de este cambio, se lanza otro para este.
      let cola = await auditarEnSegundoPlano();
      while (cola === "vacia" && pendientes.includes(evaluacion)) cola = await auditarEnSegundoPlano();
    } else if (pendientes.length) {
      void auditarEnSegundoPlano();
    }
    return lineas;
  }

  const vencida = () => {
    const ahora = reloj.ahora();
    return (
      invalidado ||
      diaEvaluado !== DIA.format(ahora) ||
      evaluadaEn === undefined ||
      ahora.getTime() - evaluadaEn >= REEVALUAR_MS
    );
  };

  return {
    empresa,
    iniciar: () => reevaluar("arranque"),
    async vigentes() {
      if (!vencida()) return lineas;
      // Una sola evaluación a la vez: los pedidos que llegan mientras tanto esperan la misma.
      enCurso ??= reevaluar("cambio").finally(() => {
        enCurso = undefined;
      });
      return enCurso;
    },
    invalidar() {
      invalidado = true;
    },
    async esperarAuditoria() {
      await auditando;
    },
    async cerrar() {
      cortarElReintento();
      // Primero el respaldo: si el proceso no llega a terminar el cierre (base colgada, SIGKILL, segunda señal), la cola
      // ya quedó completa en el log, con el momento en que se evaluó cada cambio (ADR 0019 §3; técnico 9.1.4).
      if (pendientes.length) {
        log.error(
          { cambiosPendientes: pendientes.length, pendientes: pendientes.map(contenido) },
          "la API se cierra con cambios del modo degradado sin auditar: quedan en este log y se intenta auditarlos por última vez",
        );
      }
      // Reloj monótono, no `reloj`: mide una espera del proceso, no una fecha.
      limiteDelCierre = performance.now() + topeDeCierreMs;
      const ultimoIntento = auditarAlCerrar();
      let temporizador: ReturnType<typeof setTimeout> | undefined;
      const tope = new Promise<"vencido">((listo) => {
        temporizador = setTimeout(() => listo("vencido"), topeDeCierreMs);
      });
      let resultado: boolean | "vencido";
      try {
        resultado = await Promise.race([ultimoIntento, tope]);
      } finally {
        clearTimeout(temporizador);
      }
      if (resultado === true) return;
      if (resultado === "vencido") {
        // El intento colgado sigue en vuelo y puede terminar bien después del tope (p. ej., al liberarse el bloqueo de
        // la cabeza): el log lo dice, para que no quede como «solo en este log» un cambio que sí quedó auditado. Con
        // ese log se reconstruye la auditoría: si fue solo una parte, dice cuál quedó auditada y cuál no.
        const sinAuditar = [...pendientes];
        void ultimoIntento.then(() => {
          const quedan = sinAuditar.filter((evaluacion) => !auditadosTarde.includes(evaluacion));
          if (auditadosTarde.length && quedan.length) {
            log.error(
              { topeDeCierreMs, auditados: auditadosTarde.map(contenido), pendientes: quedan.map(contenido) },
              "el último intento de auditar los cambios del modo degradado terminó después del tope: solo una parte quedó auditada",
            );
          } else if (auditadosTarde.length) {
            log.warn(
              { topeDeCierreMs },
              "el último intento de auditar los cambios del modo degradado terminó después del tope: quedaron auditados",
            );
          }
        });
      }
      // Último intento fallido o vencido: la cola completa (con los cambios que se sumaron mientras tanto) queda en el
      // log, que es el registro de respaldo (ADR 0019 §3).
      log.error(
        {
          cambiosPendientes: pendientes.length,
          pendientes: pendientes.map(contenido),
          ...(resultado === "vencido" ? { topeDeCierreMs } : {}),
        },
        "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log",
      );
    },
  };
}

/** La `linea` de un objeto (el cuerpo o la query del pedido), si la trae. */
function lineaDe(valor: unknown): string[] {
  return valor && typeof valor === "object" && typeof (valor as { linea?: unknown }).linea === "string"
    ? [(valor as { linea: string }).linea]
    : [];
}

/** Las líneas de los recursos de una respuesta JSON: el recurso mismo o los ítems de un listado. */
function lineasDeLaRespuesta(cuerpo: unknown): string[] {
  if (!cuerpo || typeof cuerpo !== "object") return [];
  const deListados = Object.values(cuerpo).flatMap((valor) => (Array.isArray(valor) ? valor.flatMap(lineaDe) : []));
  return [...lineaDe(cuerpo), ...deListados];
}

/**
 * La dirección del recurso que nombra una ruta con parámetro (`/trafico/decisiones-de-sistema/:id/comunicaciones` →
 * `/trafico/decisiones-de-sistema/<id>`), o `undefined` si la plantilla no tiene ninguno (un alta). Sale de la plantilla
 * y de los parámetros que ya leyó el enrutador, nunca del texto recibido, que se puede escribir de varias maneras: la
 * forma absoluta (`PATCH http://x/trafico/…`; RFC 9112, 3.2.2) esquivaba el corte (contrato 7.7.2; T1-526).
 *
 * El recurso es el primer segmento variable. Si esto no lo sabe leer (`*`, `pl-:id`, `:id.pdf`, `:id(\d+)`), lanza: la
 * escritura no pasa sin comprobar su línea (T1-538).
 */
function recursoDe(ruta: string, params: unknown): string | undefined {
  const plantilla = ruta.split("/");
  const indice = plantilla.findIndex((parte) => /[:*]/.test(parte));
  if (indice < 0) return undefined;
  const parte = plantilla[indice] as string;
  const valor = parte.startsWith(":") ? (params as Record<string, unknown> | undefined)?.[parte.slice(1)] : undefined;
  if (valor === undefined) throw new Error(`No se puede armar el recurso de la ruta ${ruta} (ADR 0019)`);
  return [...plantilla.slice(0, indice), encodeURIComponent(String(valor))].join("/");
}

/** La ruta acepta filtrar por `linea` en la query (su esquema la declara): es un listado que se puede pedir por línea. */
function filtraPorLinea(request: FastifyRequest): boolean {
  const query = request.routeOptions.schema?.querystring as { properties?: Record<string, unknown> } | undefined;
  return query?.properties?.linea !== undefined;
}

/**
 * Hooks del modo degradado (ADR 0019 §1), para la raíz de la app antes de registrar los módulos. Solo miran rutas de
 * operación de STC y tráfico; la identidad (onRequest) ya rechazó a quien no se autenticó o no tiene el rol. Además, el
 * corte es solo para quien tiene en su alcance la empresa concesionaria y la línea degradada (contrato 7.2.10.2): a los
 * demás les responde el handler (lista vacía, 404 o 403), sin enterarse de la configuración del STC del concesionario.
 * Cómo se conoce la línea de un pedido:
 * - una escritura sobre un recurso por id: primero se lee el recurso por su GET, con la misma credencial; si no existe
 *   o no es del usuario (404 o 403), responde el handler; si existe, se corta por la línea del recurso o por la del
 *   cuerpo; si la lectura falla de otra manera, 503 `linea-no-comprobada`;
 * - otra escritura (un alta): por la `linea` del cuerpo (la preValidation de la ruta ya exigió el alcance);
 * - una lectura con `linea` en la query: se corta antes del handler;
 * - un listado que acepta `linea` y no la trae: 503 siempre que haya una línea degradada en el alcance, aunque la página
 *   no tenga ítems de ella (determinista; se pide por línea y las otras responden normal);
 * - cualquier otra lectura: por la línea de lo que se respondería (el recurso o los ítems), en lugar de responderlo.
 */
export function instalarModoDegradado(app: FastifyInstance, modo: ModoDegradado): void {
  const deOperacion = (url: string | undefined) =>
    url !== undefined &&
    PREFIJOS_DE_OPERACION.some((p) => bajo(p, url)) &&
    !PREFIJOS_DE_CONFIGURACION.some((p) => bajo(p, url));
  const esLectura = (metodo: string) => metodo === "GET" || metodo === "HEAD";

  // La lectura previa a una escritura por id viaja con esta marca, que solo conoce el proceso (no la puede mandar un
  // cliente): así devuelve el recurso tal cual y la línea se decide acá.
  const marcaInterna = randomUUID();
  const MARCA = "x-crm-lectura-del-modo-degradado";

  /** Las líneas degradadas que el usuario del pedido tiene en su alcance (empresa concesionaria y línea). */
  async function degradadasPara(request: FastifyRequest): Promise<readonly LineaDegradada[]> {
    const usuario = request.usuario;
    if (!usuario) return [];
    const degradadas = await modo.vigentes();
    return degradadas.filter((d) => dentroDeAlcance(usuario, { tipo: RECURSO, empresa: modo.empresa, linea: d.linea }));
  }

  const afectadas = (degradadas: readonly LineaDegradada[], lineas: readonly string[]) =>
    degradadas.filter((d) => lineas.includes(d.linea));

  const cortar = (
    request: FastifyRequest,
    lineas: readonly LineaDegradada[],
    opciones?: { pedirPorLinea: boolean },
  ) => {
    request.log.warn(
      { lineas: lineas.map(({ linea, motivo, detalle }) => ({ linea, motivo, detalle })) },
      "pedido de operación en una línea degradada",
    );
    throw stcNoHabilitado(lineas, opciones);
  };

  app.addHook("preHandler", async (request) => {
    const ruta = request.routeOptions.url;
    if (!deOperacion(ruta)) return;
    if (request.headers[MARCA] === marcaInterna) return;
    const degradadas = await degradadasPara(request);
    if (!degradadas.length) return;

    if (esLectura(request.method)) {
      const porQuery = afectadas(degradadas, lineaDe(request.query));
      if (porQuery.length) return cortar(request, porQuery);
      if (filtraPorLinea(request) && !lineaDe(request.query).length) {
        return cortar(request, degradadas, { pedirPorLinea: true });
      }
      return;
    }

    const recurso = recursoDe(ruta as string, request.params);
    if (!recurso) {
      const porCuerpo = afectadas(degradadas, lineaDe(request.body));
      if (porCuerpo.length) return cortar(request, porCuerpo);
      return;
    }
    const lectura = await app.inject({
      method: "GET",
      url: recurso,
      headers: {
        [MARCA]: marcaInterna,
        ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}),
      },
    });
    // Si el GET no lo encuentra (404, otra empresa, fuera del alcance), el handler responde lo suyo.
    if (lectura.statusCode === 404 || lectura.statusCode === 403) return;
    // Cualquier otra respuesta no dice de qué línea es: la base que falló (5xx) o el token que venció mientras llegaba
    // el cuerpo (401). Contrato 7.7.2: sin comprobarlo, la escritura no pasa.
    if (lectura.statusCode !== 200) {
      request.log.warn({ estadoDeLaLectura: lectura.statusCode }, "no se pudo comprobar la línea de un recurso");
      throw lineaNoComprobada();
    }
    const porRecurso = afectadas(degradadas, [...lineasDeLaRespuesta(lectura.json()), ...lineaDe(request.body)]);
    if (porRecurso.length) return cortar(request, porRecurso);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const ruta = request.routeOptions.url;
    if (!deOperacion(ruta) || !esLectura(request.method)) return payload;
    if (request.headers[MARCA] === marcaInterna) return payload;
    if (reply.statusCode < 200 || reply.statusCode > 299 || typeof payload !== "string") return payload;
    const degradadas = await degradadasPara(request);
    if (!degradadas.length) return payload;
    let cuerpo: unknown;
    try {
      cuerpo = JSON.parse(payload);
    } catch {
      return payload;
    }
    const lineas = afectadas(degradadas, lineasDeLaRespuesta(cuerpo));
    if (!lineas.length) return payload;
    request.log.warn(
      { lineas: lineas.map(({ linea, motivo, detalle }) => ({ linea, motivo, detalle })) },
      "lectura de operación en una línea degradada",
    );
    const instance = soloElCamino(request.url);
    const problema = aProblema(stcNoHabilitado(lineas), { instance, traceId: request.id });
    reply.code(503).type("application/problem+json");
    return JSON.stringify(problema);
  });

  // Al cargar o corregir el sistema conectado, la próxima operación de esta instancia reevalúa: la línea vuelve sin
  // reiniciar. Las otras réplicas reevalúan por plazo (REEVALUAR_MS).
  app.addHook("onResponse", async (request, reply) => {
    const ruta = request.routeOptions.url;
    if (ruta === undefined || esLectura(request.method)) return;
    if (!PREFIJOS_DE_CONFIGURACION.some((p) => bajo(p, ruta))) return;
    if (reply.statusCode >= 200 && reply.statusCode <= 299) modo.invalidar();
  });
}
