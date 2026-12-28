// Plugin de Fastify de identidad (ADR 0004). Toda ruta declara su permiso en `config.permiso`:
//   app.get("/sucesos/:id", { config: { permiso: { accion: "leer", recurso: "suceso" } } }, handler)
//   app.get("/salud", { config: { permiso: "publico" } }, handler)
//   app.get("/exportacion", { config: { permiso: { rol: "administracion", recurso: "exportacion" } } }, handler)
// Una ruta sin permiso declarado lanza al registrarse. El plugin autentica (401), comprueba que algún rol permite
// la acción (403) y audita las consultas de los roles con consulta auditada (CNRT, técnico 10.2). Una ruta que exige
// un rol reservado por nombre (`administracion`, `datos_reservados`) pide además ese rol (403) y audita cada uso,
// con cualquier acción (técnico 9.2.6, Ley 25.326); la acción, si no se declara, es leer. El alcance sobre
// el recurso concreto (empresa, línea y ramal) lo aplica la capa de aplicación con `exigir()` o `filtroDeAlcance()`.
// Con `asignacionesDeRed`, el alcance por ramal de los subcontratistas de ramal se achica a lo que les asigna la red
// ferroviaria, consultada una vez por request al armar `usuario.alcance` (ADR 0009 §4, REQ-RED-006).

import { aProblema, ErrorDeDominio, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import {
  ALCANCE_VACIO,
  type AsignacionesDeRed,
  alcanceSegunRed,
  type Conexion,
  sonRamalesAsignados,
} from "./asignaciones.ts";
import { soloElCamino } from "./direccion.ts";
import {
  ACCIONES,
  type Accion,
  consultaAuditada,
  esRolReservado,
  type RolReservado,
  rolPermite,
  tieneRol,
  type Usuario,
} from "./permisos.ts";
import type { Verificador } from "./verificador.ts";
import { noAutenticado } from "./verificador.ts";

export type PermisoDeRuta =
  | "publico"
  | { accion: Accion; recurso: string }
  /** Ruta reservada: exige el rol por nombre además de uno que permita la acción (por omisión, leer). */
  | { rol: RolReservado; accion?: Accion; recurso: string };

declare module "fastify" {
  interface FastifyContextConfig {
    permiso?: PermisoDeRuta;
  }
  interface FastifyRequest {
    /** El usuario autenticado; `null` en las rutas públicas. Usá `usuarioDe(request)`. */
    usuario: Usuario | null;
  }
}

/** Por qué se audita: una consulta de la CNRT o el uso de una ruta reservada. */
export type MotivoDeAuditoria = "consulta-cnrt" | RolReservado;

/**
 * Lo que se audita de cada consulta de la CNRT y de cada uso de una ruta reservada. `url` es solo el camino
 * (`soloElCamino`): no se guardan datos que viajen en la consulta. `momento` es la hora del uso.
 */
export type ConsultaAuditable = {
  usuario: Usuario;
  metodo: string;
  ruta: string;
  url: string;
  recurso: string;
  traceId: string;
  motivo: MotivoDeAuditoria;
  momento: Date;
};

export type OpcionesIdentidad = {
  verificar: Verificador;
  /** Obligatoria: la app la conecta con la auditoría. Si falla, la consulta no se responde. */
  auditarConsulta: (consulta: ConsultaAuditable) => Promise<void>;
  /** Alcance por ramal derivado de la red (ADR 0009 §4). Sin esto, el alcance es el del token. */
  asignacionesDeRed?: OpcionesAsignacionesDeRed;
  /** De dónde sale el `momento` de lo auditado. Por omisión, el reloj del sistema. */
  reloj?: Reloj;
};

export type OpcionesAsignacionesDeRed = {
  /** La implementación de `modulos/red-ferroviaria`, inyectada por la app. */
  asignaciones: AsignacionesDeRed;
  /** El ejecutor con el que la implementación lee (el `Kysely` de la app). */
  conexion: Conexion;
  /** De dónde sale la fecha de vigencia de la consulta. Por omisión, el reloj del sistema. */
  reloj?: Reloj;
  /** Tope de espera de la consulta; al vencer, el alcance queda vacío. Por omisión, 2 segundos. */
  timeoutMs?: number;
};

/**
 * Empresas cuyo alcance por ramal se deriva de la red: los subcontratistas de ramal (contrato 21.1 y 21.2). Con
 * otro rol además, igual se deriva: la red solo achica el alcance, así que ante la duda se restringe.
 */
const alcanceDeRedPara = (usuario: Usuario) => usuario.roles.includes("subcontratista");

/** Achica el alcance del usuario a lo que le asigna la red. Si la consulta falla, el alcance queda vacío. */
async function conAlcanceDeRed(
  request: FastifyRequest,
  usuario: Usuario,
  opciones: OpcionesAsignacionesDeRed,
): Promise<Usuario> {
  const fecha = (opciones.reloj ?? relojDelSistema).ahora();
  let tope: NodeJS.Timeout | undefined;
  try {
    const vencida = new Promise<never>((_, rechazarTope) => {
      tope = setTimeout(
        () => rechazarTope(new Error("las asignaciones de red no respondieron a tiempo")),
        opciones.timeoutMs ?? 2000,
      );
    });
    const consulta = opciones.asignaciones.ramalesAsignados(opciones.conexion, { empresa: usuario.empresa, fecha });
    const asignados: unknown = await Promise.race([consulta, vencida]);
    if (!sonRamalesAsignados(asignados)) throw new Error("respuesta mal formada de las asignaciones de red");
    return { ...usuario, alcance: alcanceSegunRed(usuario.alcance, asignados) };
  } catch (error) {
    // Se niega, nunca se abre: sin la red no se sabe qué ramales le tocan.
    request.log.error({ err: error, empresa: usuario.empresa }, "no se pudo derivar el alcance de la red");
    return { ...usuario, alcance: ALCANCE_VACIO };
  } finally {
    clearTimeout(tope);
  }
}

function esPermisoValido(permiso: unknown): permiso is PermisoDeRuta {
  if (permiso === "publico") return true;
  if (typeof permiso !== "object" || permiso === null) return false;
  const { accion, recurso, rol } = permiso as Record<string, unknown>;
  if (typeof recurso !== "string" || recurso.length === 0) return false;
  // Por nombre solo se exigen los roles reservados; el resto se expresa con la acción.
  if (Object.hasOwn(permiso, "rol")) return esRolReservado(rol) && (accion === undefined || esAccion(accion));
  return esAccion(accion);
}

const esAccion = (valor: unknown): valor is Accion => ACCIONES.includes(valor as Accion);

const accionDe = (permiso: Exclude<PermisoDeRuta, "publico">): Accion => permiso.accion ?? "leer";

const rolDe = (permiso: Exclude<PermisoDeRuta, "publico">): RolReservado | undefined =>
  "rol" in permiso ? permiso.rol : undefined;

function rechazar(request: FastifyRequest, reply: FastifyReply, error: ErrorDeDominio, conToken: boolean) {
  const problema = aProblema(error, { instance: soloElCamino(request.url), traceId: request.id });
  if (problema.status === 401) {
    // RFC 6750: el cliente sabe que tiene que mandar (o renovar) un Bearer token.
    reply.header("www-authenticate", conToken ? 'Bearer realm="crm", error="invalid_token"' : 'Bearer realm="crm"');
  }
  request.log.warn({ codigo: problema.codigo, status: problema.status }, "acceso rechazado");
  return reply.status(problema.status).type("application/problem+json").send(problema);
}

const plugin: FastifyPluginAsync<OpcionesIdentidad> = async (app, opciones) => {
  app.decorateRequest("usuario", null);

  app.addHook("onRoute", (ruta) => {
    const permiso = ruta.config?.permiso;
    if (!esPermisoValido(permiso)) {
      throw new Error(
        `La ruta ${String(ruta.method)} ${ruta.url} no declara un permiso válido en config.permiso ` +
          `("publico", { accion, recurso } o { rol: "administracion" | "datos_reservados", accion?, recurso }) (ADR 0004)`,
      );
    }
  });

  app.addHook("onRequest", async (request, reply) => {
    const permiso = request.routeOptions.config.permiso;
    // Sin ruta (404): no hay nada que proteger y responde el manejador de no encontrado.
    if (request.routeOptions.url === undefined) return;
    if (permiso === undefined) {
      // Una ruta registrada antes que el plugin se saltearía el chequeo de onRoute: se cierra, no se abre.
      throw new Error(`La ruta ${request.routeOptions.url} no declara permiso`);
    }
    if (permiso === "publico") return;

    const encabezado = request.headers.authorization;
    const token = encabezado?.match(/^Bearer +([^\s]+)$/i)?.[1];
    if (!token) return rechazar(request, reply, noAutenticado(), false);

    let usuario: Usuario;
    try {
      usuario = await opciones.verificar(token);
    } catch (error) {
      if (error instanceof ErrorDeDominio) return rechazar(request, reply, error, true);
      throw error;
    }
    const accion = accionDe(permiso);
    const rolExigido = rolDe(permiso);
    if (!rolPermite(usuario, accion)) return rechazar(request, reply, prohibido(), true);
    if (rolExigido && !tieneRol(usuario, rolExigido)) return rechazar(request, reply, prohibido(), true);
    if (opciones.asignacionesDeRed && alcanceDeRedPara(usuario)) {
      usuario = await conAlcanceDeRed(request, usuario, opciones.asignacionesDeRed);
    }

    request.usuario = usuario;
    // Una ruta reservada se audita en cada uso; si además es una consulta de la CNRT, una sola vez.
    const motivo: MotivoDeAuditoria | undefined =
      rolExigido ?? (accion === "leer" && consultaAuditada(usuario) ? "consulta-cnrt" : undefined);
    if (motivo) {
      await opciones.auditarConsulta({
        usuario,
        metodo: request.method,
        ruta: request.routeOptions.url,
        url: soloElCamino(request.url),
        recurso: permiso.recurso,
        traceId: request.id,
        motivo,
        momento: (opciones.reloj ?? relojDelSistema).ahora(),
      });
    }
  });
};

// Sin encapsular: los hooks valen para toda la app, también para las rutas de los plugins de cada módulo.
Object.assign(plugin, { [Symbol.for("skip-override")]: true, [Symbol.for("fastify.display-name")]: "identidad" });

export const identidad = plugin;

/** El usuario autenticado de la request. Lanza si la ruta es pública: es un error de programación. */
export function usuarioDe(request: FastifyRequest): Usuario {
  if (!request.usuario) throw new Error("La ruta no está autenticada: declará un permiso que no sea publico");
  return request.usuario;
}
