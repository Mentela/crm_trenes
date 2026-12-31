import { randomUUID } from "node:crypto";
import type { Kysely } from "@crm/db";
import { identidad, type OpcionesAsignacionesDeRed, type Verificador } from "@crm/identidad";
import { aProblema, ErrorDeDominio, soloElCamino } from "@crm/nucleo";
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyPluginAsync,
  type FastifyReply,
} from "fastify";
import { auditarConsultasEn, crearAccionesDeRuta } from "./auditoria.ts";
import { instalarControlDeTextos } from "./controlDeTextos.ts";
import { instalarLectorDeJson } from "./entradasEnUtf8.ts";
import {
  LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION,
  type OpcionesDelLimite,
  reglaDeSubidasDeLaConstatacion,
} from "./limiteDeSubidasDeLaConstatacion.ts";
import {
  LIMITE_DE_SUBIDAS_DE_LAS_ACTAS,
  type OpcionesDelLimiteDeActas,
  reglaDeSubidasDeLasActas,
} from "./limiteDeSubidasDeLasActas.ts";
import { crearLog } from "./log.ts";
import { instalarModoDegradado, type ModoDegradado } from "./modoDegradado.ts";
import { registrarOpenApi, rutasDeOpenApi } from "./openapi.ts";
import { LogConRespuestaFija, quedoSinCuerpo, terminarSinEnviar, tolerarEncabezadosNulos } from "./respuestaFija.ts";
import { rutasDeSalud } from "./salud.ts";
import { type OpcionesDelTopeDeCuerposGrandes, reglaDeCuerposGrandes } from "./topeDeCuerposGrandes.ts";
import { instalarTopesAntesDeParsear, type PlazosDelCuerpo } from "./topesAntesDeParsear.ts";

export type OpcionesApp<Esquema = object> = {
  /** La base única (técnico 9.2.1 inc. 5): la usan la salud y la auditoría de las consultas de la CNRT. */
  db: Kysely<Esquema>;
  /** Verificador de tokens del realm `crm` (`crearVerificador` de @crm/identidad). */
  verificar: Verificador;
  /**
   * Alcance por ramal de los subcontratistas derivado de la red ferroviaria (ADR 0009 §4, REQ-RED-006): lo arma
   * `componerAsignacionesDeRed` de composicion.ts. Sin esto, el alcance es el del token.
   */
  asignacionesDeRed?: OpcionesAsignacionesDeRed;
  /**
   * Modo degradado del STC (ADR 0019): las rutas de operación de STC y tráfico de una línea que no puede operar
   * responden 503 `stc-no-habilitado`. Lo crea arranque.ts solo en producción.
   */
  modoDegradado?: ModoDegradado;
  /**
   * Topes por usuario de las rutas que suben el PDF de la constatación del reclamo (T1-310 y T1-317; ADR 0015 y 0017):
   * la ventana y los pedidos en curso. Sin esto, `LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION` con el reloj del sistema y
   * `MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO`; los tests lo inyectan con su reloj y su contador.
   */
  limiteDeSubidasDeLaConstatacion?: OpcionesDelLimite;
  /**
   * Ventana por usuario de las rutas que suben el PDF del Acta de Toma de Posesión, la de la red y la de bienes (T1-466;
   * ADR 0015 y 0017), separada de la anterior. Sin esto, `LIMITE_DE_SUBIDAS_DE_LAS_ACTAS` con el reloj del sistema.
   */
  limiteDeSubidasDeLasActas?: OpcionesDelLimiteDeActas;
  /**
   * Tope común de cuerpos grandes en curso por usuario, para toda ruta cuyo `bodyLimit` pasa `UMBRAL_DE_CUERPO_GRANDE`
   * (T1-319; REQ-PLA-010). Sin esto, uno con `MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO`; los tests inyectan el
   * contador.
   */
  topeDeCuerposGrandes?: OpcionesDelTopeDeCuerposGrandes;
  /**
   * Plazos para recibir el cuerpo de un pedido con lugar en un tope en curso (REQ-PLA-010): sin datos y en total. Sin
   * esto, `PLAZOS_DEL_CUERPO`; los tests los acortan.
   */
  plazosDelCuerpo?: PlazosDelCuerpo;
  /** Plugins de rutas de cada módulo (registro.ts). Se registran después de la identidad: toda ruta declara permiso. */
  modulos?: readonly FastifyPluginAsync[];
  /** Por omisión, silencioso (los tests); el proceso pasa el de `crearLog`. */
  log?: FastifyBaseLogger;
  saludTimeoutMs?: number;
};

const TITULOS_4XX: Record<number, string> = {
  400: "Solicitud inválida",
  404: "Recurso no encontrado",
  405: "Método no permitido",
  413: "La solicitud es demasiado grande",
  415: "Tipo de contenido no soportado",
  429: "Demasiadas solicitudes",
};

/**
 * Los errores propios de Fastify (validación, JSON mal formado, 413, 415) se responden con su 4xx y un
 * título genérico; los mensajes de validación de ajv van como `errores[]` porque no exponen internos.
 */
function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({
    codigo: e.validation ? "validacion" : `http-${estado}`,
    titulo: TITULOS_4XX[estado] ?? "Solicitud rechazada",
    estado,
    ...(e.validation
      ? {
          errores: e.validation.map((v) => ({
            campo: v.instancePath || String(v.params?.missingProperty ?? ""),
            mensaje: v.message ?? "valor inválido",
          })),
        }
      : {}),
  });
}

/**
 * Conformidades y constataciones cuelgan del error del pedido el de auditar ese intento, para que se vea en el log (T1-258):
 * puede quedar un archivo que no se puede borrar y sin auditoría. Va su resumen, como el del pedido.
 */
function falloDeLaAuditoriaDe(error: unknown) {
  const fallo = error instanceof Error && "falloDeLaAuditoria" in error ? error.falloDeLaAuditoria : undefined;
  return fallo === undefined ? {} : { falloDeLaAuditoria: resumenDelError(fallo) };
}

/**
 * RFC 9110, 10.2.3: todo error que dice cuánto esperar (`reintentarEnSegundos`) sale con `Retry-After`, sea del módulo que
 * sea; el primero, el 503 de la auditoría ocupada, que puede dar cualquier escritura (T1-640; REQ-PLA-003). Si la ruta ya
 * lo puso, queda el suyo. Solo un entero mayor que cero: es lo que admite el encabezado y `ErrorDeDominio` no lo exige.
 */
function ponerReintento(error: ErrorDeDominio, reply: FastifyReply): void {
  const segundos = "reintentarEnSegundos" in error ? error.reintentarEnSegundos : undefined;
  if (!Number.isSafeInteger(segundos) || Number(segundos) <= 0 || reply.hasHeader("retry-after")) return;
  reply.header("retry-after", String(segundos));
}

/** Arma la app sin escuchar en un puerto: los tests la usan con `app.inject()` y arranque.ts la pone a escuchar. */
export function crearApp<Esquema>(opciones: OpcionesApp<Esquema>): FastifyInstance {
  const app = Fastify({
    loggerInstance: opciones.log ?? crearLog("silent"),
    // El traceId lo genera siempre la API: uno que mande el cliente podría repetirse o imitar el de otro.
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Además de sus líneas, la respuesta que sale si también falla el envío de la de error (T1-593).
    logController: new LogConRespuestaFija({ requestIdLogLabel: "traceId" }),
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-trace-id", request.id);
  });

  app.setErrorHandler((error, request, reply) => {
    tolerarEncabezadosNulos(reply);
    // instance es solo el camino: no refleja tokens, claves ni datos personales que vengan en la URL (Ley 25.326, art. 4).
    // El 422 de un texto que no se puede guardar no repite lo recibido: si vino en la dirección, va la plantilla de la ruta.
    const normalizado = normalizar(error);
    const sinRepetir = normalizado instanceof ErrorDeDominio && normalizado.codigo === "texto-no-admitido";
    const instance = (sinRepetir && request.routeOptions.url) || soloElCamino(request.url);
    const problema = aProblema(normalizado, { instance, traceId: request.id });
    if (!(normalizado instanceof ErrorDeDominio)) {
      // Ley 25.326, arts. 4 y 9: el error entero puede citar a una persona (T1-581). Queda su resumen y la plantilla de
      // la ruta, que no trae los valores; el `traceId` lo pone Fastify en cada línea del pedido.
      request.log.error(
        { falla: resumenDelError(error), ...falloDeLaAuditoriaDe(error), ruta: request.routeOptions.url },
        "error no controlado",
      );
    } else {
      request.log.warn(
        { codigo: problema.codigo, status: problema.status, ...falloDeLaAuditoriaDe(error) },
        "solicitud rechazada",
      );
      ponerReintento(normalizado, reply);
    }
    if (quedoSinCuerpo(request, reply)) return terminarSinEnviar(error, request, reply);
    reply.status(problema.status).type("application/problem+json").send(problema);
  });

  app.setNotFoundHandler((request, reply) => {
    const instance = soloElCamino(request.url);
    const problema = aProblema(
      new ErrorDeDominio({ codigo: "http-404", titulo: TITULOS_4XX[404] ?? "No encontrado", estado: 404 }),
      { instance, traceId: request.id },
    );
    reply.status(404).type("application/problem+json").send(problema);
  });

  // Orden: el OpenAPI y la identidad primero, porque sus hooks onRoute solo ven las rutas registradas después.
  registrarOpenApi(app);
  // La auditoría de las rutas reservadas distingue lectura de escritura por la acción que declara cada ruta.
  const acciones = crearAccionesDeRuta();
  app.addHook("onRoute", acciones.registrar);
  // El JSON se lee solo si es UTF-8 válido (T1-523): antes de los módulos, que heredan el lector.
  instalarLectorDeJson(app);
  // Los textos que la base no admite, en toda ruta de la API y de los módulos (T1-520): también antes de registrarlas.
  instalarControlDeTextos(app);
  app.register(identidad, {
    verificar: opciones.verificar,
    auditarConsulta: auditarConsultasEn(opciones.db, acciones, app.log),
    ...(opciones.asignacionesDeRed ? { asignacionesDeRed: opciones.asignacionesDeRed } : {}),
  });
  app.register(rutasDeSalud, {
    db: opciones.db,
    ...(opciones.saludTimeoutMs ? { timeoutMs: opciones.saludTimeoutMs } : {}),
  });
  app.register(rutasDeOpenApi);
  // Antes de los módulos: los hooks de la raíz alcanzan a sus rutas (después de la identidad, que corre en onRequest).
  if (opciones.modoDegradado) instalarModoDegradado(app, opciones.modoDegradado);
  // Un solo gancho `preParsing` con todas las reglas de topes antes de leer el cuerpo (T1-317). El orden importa: en las
  // rutas de la constatación y de las actas de TdP, sus topes (T1-317 y T1-466) se comprueban antes que el común de
  // cuerpos grandes (T1-319).
  instalarTopesAntesDeParsear(
    app,
    [
      reglaDeSubidasDeLaConstatacion(opciones.limiteDeSubidasDeLaConstatacion ?? LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION),
      reglaDeSubidasDeLasActas(opciones.limiteDeSubidasDeLasActas ?? LIMITE_DE_SUBIDAS_DE_LAS_ACTAS),
      reglaDeCuerposGrandes(opciones.topeDeCuerposGrandes),
    ],
    opciones.plazosDelCuerpo ? { plazosDelCuerpo: opciones.plazosDelCuerpo } : {},
  );
  for (const modulo of opciones.modulos ?? []) app.register(modulo);
  return app;
}
