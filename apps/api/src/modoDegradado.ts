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
import { auditar } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { dentroDeAlcance } from "@crm/identidad";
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

export type ModoDegradado = {
  /** Evalúa por primera vez, audita y loguea qué líneas quedan degradadas y por qué. La API no escucha antes. */
  iniciar(): Promise<readonly LineaDegradada[]>;
  /** Las líneas degradadas, reevaluadas si cambió el día o se cargó configuración del STC desde la última vez. */
  vigentes(): Promise<readonly LineaDegradada[]>;
  /** La configuración del STC cambió: el próximo pedido de operación reevalúa. */
  invalidar(): void;
  /** La empresa concesionaria, dueña de las líneas evaluadas: el corte es solo para quien la tiene en su alcance. */
  readonly empresa: string;
};

export type OpcionesDelModoDegradado<Esquema> = EvaluacionDelStc & {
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
  empresa,
  evaluar,
  db,
  log,
  reloj,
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

  /** Un cambio del conjunto evaluado, con el momento en que se evaluó, a la espera de su registro de auditoría. */
  type Evaluacion = { momento: "arranque" | "cambio"; lineas: readonly LineaDegradada[]; evaluadoEn: Date };

  /**
   * Cambios evaluados cuya auditoría todavía no salió bien, en el orden en que se evaluaron (técnico 9.1.4: registro
   * inviolable; ADR 0019 §3). Se auditan todos, no solo el último: cada uno es un período en que la línea operó o no.
   */
  const pendientes: Evaluacion[] = [];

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

  async function registrar({ momento, lineas: nuevas, evaluadoEn }: Evaluacion) {
    await auditar(db, {
      actor: ACTOR,
      accion: "evaluar",
      recurso: RECURSO,
      antes: null,
      despues: {
        momento,
        lineasDegradadas: nuevas.map(({ linea, motivo, detalle }) => ({ linea, motivo, detalle })),
        evaluadoEn: evaluadoEn.toISOString(),
      },
    });
  }

  /** Audita los cambios pendientes en orden; el primero que falla, y los que siguen, quedan para la evaluación siguiente. */
  async function auditarPendientes() {
    while (pendientes[0]) {
      await registrar(pendientes[0]);
      pendientes.shift();
    }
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
      await registrar(evaluacion);
      return lineas;
    }
    // ADR 0019 §3: el estado nuevo rige ya (la línea se corta o vuelve a operar sin esperar a la auditoría) y el cambio
    // queda pendiente hasta auditarse; esta evaluación y las siguientes lo reintentan (al llegar un pedido de operación
    // o al minuto, REEVALUAR_MS), en orden con los anteriores que sigan pendientes.
    if (cambio) {
      const evaluacion = { momento, lineas, evaluadoEn: ahora };
      loguear(evaluacion);
      pendientes.push(evaluacion);
    }
    if (pendientes.length) {
      try {
        await auditarPendientes();
      } catch (error) {
        log.error(
          { err: error, cambiosPendientes: pendientes.length },
          "no se pudo auditar el cambio del modo degradado",
        );
      }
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
 *   o no es del usuario, responde el handler; si existe, se corta por la línea del recurso o por la del cuerpo;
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

    const recurso = recursoDe(ruta as string, request.url);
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
    if (lectura.statusCode !== 200) return;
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
    const instance = request.url.split("?")[0] ?? request.url;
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
