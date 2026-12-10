// Modo degradado del STC (ADR 0019; REQ-STC-002). Contrato 7.7.2: cada línea opera con el STC de BCyL con licencias
// vigentes o con un sistema alternativo con las suyas; el simulador es para construir, probar y capacitar. Si una línea
// no cumple, la API igual arranca: solo las rutas de operación de STC y tráfico de esa línea responden 503
// `stc-no-habilitado` con el motivo. La configuración del sistema conectado (/stc/sistemas-conectados, solo el
// concesionario escribe) queda disponible, para corregirla desde la propia API; al cargarla, la línea vuelve a operar
// sin reiniciar. Antes de la TdP, una línea sin sistema conectado no se degrada (contrato 5.2.1 inc. 7: la decisión del
// sistema es de la transición y rige desde la TdP).
//
// Quién arma qué: composicion.ts da la evaluación (`componerEvaluacionDelStc`, con `@crm/stc/arranque`); arranque.ts
// crea el modo en producción y llama a `iniciar` antes de escuchar (audita y loguea); app.ts instala los hooks.

import { randomUUID } from "node:crypto";
import { auditar } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { aProblema, ErrorDeDominio, type Reloj } from "@crm/nucleo";
import type { ProblemaDeArranque } from "@crm/stc/arranque";
import { LINEAS_DE_LA_CONCESION } from "@crm/stc/contratos";
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";

/** Una línea que no puede operar con el STC, con el motivo de `@crm/stc/arranque` o el del propio control. */
export type LineaDegradada = Omit<ProblemaDeArranque, "motivo"> & {
  motivo: ProblemaDeArranque["motivo"] | "control-no-disponible";
};

/** Las líneas que hoy no pueden operar (ya aplicada la regla de la TdP). */
export type EvaluarLineas = () => Promise<readonly LineaDegradada[]>;

/** Rutas de operación de STC y tráfico: las que se cortan por línea en modo degradado. */
export const PREFIJOS_DE_OPERACION = ["/stc", "/trafico"] as const;
/** Configuración del sistema conectado: siempre disponible, es la vía de recuperación (ADR 0019 §1). */
export const PREFIJOS_DE_CONFIGURACION = ["/stc/sistemas-conectados"] as const;

const ACTOR = "sistema:api.modo-degradado";
const RECURSO = "stc.modo-degradado";
/** Si la evaluación falló, cada cuánto se reintenta (al llegar un pedido de operación). */
const REINTENTO_MS = 60_000;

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

/** 503 problem+json de una ruta de operación de una línea degradada: dice cuál, por qué y cómo se corrige. */
export function stcNoHabilitado(lineas: readonly LineaDegradada[]): ErrorDeDominio {
  return new ErrorDeDominio({
    codigo: "stc-no-habilitado",
    titulo: "La línea no está habilitada para operar con el STC",
    estado: 503,
    detalle:
      `${lineas.map((l) => l.detalle).join("; ")}. Contrato 7.7.2: la API funciona en modo degradado para ` +
      `${lineas.length === 1 ? "esa línea" : "esas líneas"} (ADR 0019). El concesionario carga o renueva el sistema ` +
      "conectado en /stc/sistemas-conectados y la línea vuelve a operar sin reiniciar la API.",
  });
}

export type ModoDegradado = {
  /** Evalúa por primera vez, audita y loguea qué líneas quedan degradadas y por qué. La API no escucha antes. */
  iniciar(): Promise<readonly LineaDegradada[]>;
  /** Las líneas degradadas, reevaluadas si cambió el día o se cargó configuración del STC desde la última vez. */
  vigentes(): Promise<readonly LineaDegradada[]>;
  /** La configuración del STC cambió: el próximo pedido de operación reevalúa. */
  invalidar(): void;
};

export type OpcionesDelModoDegradado<Esquema> = {
  evaluar: EvaluarLineas;
  /** La base de la auditoría (técnico 9.1.4: registro inviolable). */
  db: Kysely<Esquema>;
  log: FastifyBaseLogger;
  /** Para reevaluar al cambiar el día civil: una licencia vence o llega la TdP sin reiniciar la API. */
  reloj: Reloj;
};

const DIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const clave = (lineas: readonly LineaDegradada[]) => JSON.stringify(lineas.map((l) => [l.linea, l.motivo, l.detalle]));

export function crearModoDegradado<Esquema>({
  evaluar,
  db,
  log,
  reloj,
}: OpcionesDelModoDegradado<Esquema>): ModoDegradado {
  let lineas: readonly LineaDegradada[] = [];
  let diaEvaluado: string | undefined;
  let invalidado = false;
  let fallidaEn: number | undefined;
  let enCurso: Promise<readonly LineaDegradada[]> | undefined;

  /** Evalúa; si falla, degrada todas las líneas (lo conservador) y reintenta más tarde, sin impedir el arranque. */
  async function evaluarSinFallar(): Promise<{ lineas: readonly LineaDegradada[]; fallo: boolean }> {
    try {
      return { lineas: await evaluar(), fallo: false };
    } catch (error) {
      log.error({ err: error }, "no se pudo evaluar la configuración del STC: todas las líneas quedan degradadas");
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

  async function registrar(momento: "arranque" | "cambio", nuevas: readonly LineaDegradada[]) {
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
    await auditar(db, {
      actor: ACTOR,
      accion: "evaluar",
      recurso: RECURSO,
      antes: null,
      despues: { momento, lineasDegradadas: datos, evaluadoEn: reloj.ahora().toISOString() },
    });
  }

  async function reevaluar(momento: "arranque" | "cambio") {
    const dia = DIA.format(reloj.ahora());
    // Antes de evaluar: una configuración cargada mientras tanto vuelve a invalidar y no se pierde.
    invalidado = false;
    const resultado = await evaluarSinFallar();
    const cambio = momento === "arranque" || clave(resultado.lineas) !== clave(lineas);
    lineas = resultado.lineas;
    diaEvaluado = dia;
    fallidaEn = resultado.fallo ? Date.now() : undefined;
    if (cambio) {
      try {
        await registrar(momento, lineas);
      } catch (error) {
        // En el arranque, sin auditoría no se arranca (como toda escritura); un cambio posterior solo se loguea.
        if (momento === "arranque") throw error;
        log.error({ err: error }, "no se pudo auditar el cambio del modo degradado");
      }
    }
    return lineas;
  }

  const vencida = () =>
    invalidado ||
    diaEvaluado !== DIA.format(reloj.ahora()) ||
    (fallidaEn !== undefined && Date.now() - fallidaEn >= REINTENTO_MS);

  return {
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
  };
}

/** Las líneas que toca un pedido por su cuerpo o su query (`linea`). */
function lineasDelPedido(request: FastifyRequest): string[] {
  const deObjeto = (valor: unknown) =>
    valor && typeof valor === "object" && typeof (valor as { linea?: unknown }).linea === "string"
      ? [(valor as { linea: string }).linea]
      : [];
  return [...deObjeto(request.body), ...deObjeto(request.query)];
}

/** Las líneas de los recursos de una respuesta JSON: el recurso mismo o los ítems de un listado. */
function lineasDeLaRespuesta(cuerpo: unknown): string[] {
  if (!cuerpo || typeof cuerpo !== "object") return [];
  const propias =
    typeof (cuerpo as { linea?: unknown }).linea === "string" ? [(cuerpo as { linea: string }).linea] : [];
  const deListados = Object.values(cuerpo).flatMap((valor) =>
    Array.isArray(valor)
      ? valor.flatMap((item) =>
          item && typeof item === "object" && typeof item.linea === "string" ? [item.linea as string] : [],
        )
      : [],
  );
  return [...propias, ...deListados];
}

/**
 * La URL del recurso que nombra una ruta con parámetro (`/trafico/decisiones-de-sistema/:id/comunicaciones` →
 * `/trafico/decisiones-de-sistema/<id>`), o `undefined` si la ruta no tiene ninguno.
 */
function recursoDe(ruta: string, url: string): string | undefined {
  const plantilla = ruta.split("/");
  const indice = plantilla.findIndex((parte) => parte.startsWith(":"));
  if (indice < 0) return undefined;
  return url
    .split("?")[0]
    ?.split("/")
    .slice(0, indice + 1)
    .join("/");
}

/**
 * Hooks del modo degradado (ADR 0019 §1), para la raíz de la app antes de registrar los módulos. Solo miran rutas de
 * operación de STC y tráfico; la identidad (onRequest) ya rechazó a quien no se autenticó o no tiene el rol, así que el
 * 503 no le dice nada a quien no podía entrar. Tres vías, por cómo se conoce la línea de un pedido:
 * - el cuerpo o la query traen `linea`: se corta antes del handler;
 * - una escritura sobre un recurso por id: se lee el recurso por su GET, con la misma credencial, antes de escribir;
 * - una lectura: se mira la línea de lo que se respondería y, si es de una línea degradada, sale el 503 en su lugar.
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

  const cortar = (request: FastifyRequest, lineas: readonly LineaDegradada[]) => {
    request.log.warn({ lineas: lineas.map((l) => l.linea) }, "pedido de operación en una línea degradada");
    throw stcNoHabilitado(lineas);
  };

  app.addHook("preHandler", async (request) => {
    const ruta = request.routeOptions.url;
    if (!deOperacion(ruta)) return;
    const degradadas = await modo.vigentes();
    if (!degradadas.length) return;
    const afectadas = (lineas: readonly string[]) => degradadas.filter((d) => lineas.includes(d.linea));

    const porPedido = afectadas(lineasDelPedido(request));
    if (porPedido.length) return cortar(request, porPedido);

    if (esLectura(request.method)) return;
    const recurso = recursoDe(ruta as string, request.url);
    if (!recurso) return;
    const lectura = await app.inject({
      method: "GET",
      url: recurso,
      headers: {
        [MARCA]: marcaInterna,
        ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}),
      },
    });
    // Si el GET no lo encuentra (404, otra empresa), el handler responde lo suyo.
    if (lectura.statusCode !== 200) return;
    const porRecurso = afectadas(lineasDeLaRespuesta(lectura.json()));
    if (porRecurso.length) return cortar(request, porRecurso);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const ruta = request.routeOptions.url;
    if (!deOperacion(ruta) || !esLectura(request.method)) return payload;
    if (request.headers[MARCA] === marcaInterna) return payload;
    if (reply.statusCode < 200 || reply.statusCode > 299 || typeof payload !== "string") return payload;
    const degradadas = await modo.vigentes();
    if (!degradadas.length) return payload;
    let cuerpo: unknown;
    try {
      cuerpo = JSON.parse(payload);
    } catch {
      return payload;
    }
    const lineas = lineasDeLaRespuesta(cuerpo);
    const afectadas = degradadas.filter((d) => lineas.includes(d.linea));
    if (!afectadas.length) return payload;
    request.log.warn({ lineas: afectadas.map((l) => l.linea) }, "lectura de operación en una línea degradada");
    const instance = request.url.split("?")[0] ?? request.url;
    const problema = aProblema(stcNoHabilitado(afectadas), { instance, traceId: request.id });
    reply.code(503).type("application/problem+json");
    return JSON.stringify(problema);
  });

  // Al cargar o corregir el sistema conectado, la próxima operación reevalúa: la línea vuelve sin reiniciar.
  app.addHook("onResponse", async (request, reply) => {
    const ruta = request.routeOptions.url;
    if (ruta === undefined || esLectura(request.method)) return;
    if (!PREFIJOS_DE_CONFIGURACION.some((p) => bajo(p, ruta))) return;
    if (reply.statusCode >= 200 && reply.statusCode <= 299) modo.invalidar();
  });
}
