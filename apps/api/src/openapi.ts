// Contrato OpenAPI 3.1 generado de los esquemas que declara cada ruta (técnico 9.3.2: especificaciones de
// interoperabilidad). Una ruta entra sola al registrarse; para ocultarla, `schema: { hide: true }`.

import type { PermisoDeRuta } from "@crm/identidad";
import swagger from "@fastify/swagger";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { recibeEntradas } from "./controlDeTextos.ts";
import { subeLaConstatacion } from "./limiteDeSubidasDeLaConstatacion.ts";
import { subeUnActa } from "./limiteDeSubidasDeLasActas.ts";
import { esquemaDeProblema } from "./problema.ts";
import { alcanzaElTopeDeCuerposGrandes } from "./topeDeCuerposGrandes.ts";

export const RUTA_OPENAPI = "/api/openapi.json";

/** Versión del contrato; sube con cada cambio de la API que vean los clientes externos. */
export const VERSION_DE_LA_API = "0.1.0";

/**
 * La 429 de los topes antes de parsear y la 413 del tope de tamaño (T1-310, T1-317 y T1-319): las pone `apps/api`, no
 * el módulo, así que las documenta acá en las rutas que las tienen. Toda ruta con cuerpo grande tiene el tope común en
 * curso; las dos de la constatación, además, los suyos, y las dos del Acta de TdP, su ventana (T1-466).
 */
const respuestaDelTope = ({ constatacion, acta }: { constatacion: boolean; acta: boolean }) => ({
  description:
    "Demasiados pedidos con archivos en curso del usuario, sumando todas las rutas que los reciben " +
    "(`demasiados-cuerpos-grandes-en-curso`)" +
    (constatacion
      ? "; o demasiadas subidas del PDF de la constatación: por ventana (`demasiadas-subidas-de-la-constatacion`) o " +
        "en curso (`demasiadas-subidas-en-curso`)"
      : "") +
    (acta
      ? "; o demasiadas subidas del Acta de Toma de Posesión por ventana (`demasiadas-subidas-de-actas-de-tdp`)"
      : "") +
    ". Se responde sin leer el cuerpo y cierra la conexión.",
  headers: {
    "Retry-After": {
      description:
        constatacion || acta
          ? "Segundos hasta que se libera un lugar en la ventana del usuario o termina su pedido en curso"
          : "Segundos hasta que termina, en principio, uno de sus pedidos en curso",
      schema: { type: "integer", minimum: 1 },
    },
  },
  content: { "application/problem+json": { schema: esquemaDeProblema } },
});

const respuestaDelTopeDeTamano = {
  description:
    "El cuerpo pasa el máximo de la ruta (`http-413`): con `Content-Length`, sin leerlo; por partes, apenas lo pasa. " +
    "Cierra la conexión.",
  content: { "application/problem+json": { schema: esquemaDeProblema } },
};

/** La 422 del control de textos (controlDeTextos.ts), en las rutas que no declaran una 422 propia. */
const respuestaDeTextoNoAdmitido = {
  description:
    "Un campo tiene un carácter que no se puede guardar: U+0000 o un surrogate UTF-16 sin pareja (`texto-no-admitido`). " +
    "`errores` nombra cada campo, sin repetir lo recibido.",
  content: { "application/problem+json": { schema: esquemaDeProblema } },
};

/** La 400 de una consulta que no se puede leer (entradasEnUtf8.ts), en las rutas con consulta que no declaran la suya. */
const respuestaDeConsultaInvalida = {
  description:
    "La consulta de la dirección no se puede leer como UTF-8 (`consulta-no-utf-8`) o no cumple su esquema (`validacion`).",
  content: { "application/problem+json": { schema: esquemaDeProblema } },
};

const AUDITORIA_OCUPADA =
  "La auditoría está ocupada con otras operaciones (`auditoria-ocupada`) y el pedido no se completó. En una lectura, solo " +
  "si esa consulta queda auditada. Se puede reintentar después de los segundos del encabezado Retry-After.";

/**
 * La 503 de la auditoría ocupada (T1-640 y T1-642; REQ-PLA-003), en toda ruta con permiso: la puede dar cualquier
 * escritura, y también una lectura si quien pide es la CNRT o la ruta es reservada (auditoria.ts). El encabezado lo pone
 * el manejador de errores, así que se documenta acá. Si la ruta ya declara una 503 por otra causa, se le suma.
 */
function conLaAuditoriaOcupada(declarada: unknown) {
  const propia = declarada as { description?: string } | undefined;
  const descripcion = propia?.description;
  return {
    ...(propia ?? { content: { "application/problem+json": { schema: esquemaDeProblema } } }),
    description: !descripcion
      ? AUDITORIA_OCUPADA
      : descripcion.includes("auditoria-ocupada")
        ? descripcion
        : `${descripcion.replace(/\.$/, "")}. ${AUDITORIA_OCUPADA}`,
    // `@fastify/swagger` arma el `schema` del encabezado con todo lo que no es la descripción.
    headers: {
      "Retry-After": {
        type: "integer",
        minimum: 1,
        description: "Segundos hasta reintentar, si se sabe",
      },
    },
  };
}

const metodosDe = (metodo: string | string[]) => (Array.isArray(metodo) ? metodo : [metodo]);

/**
 * Registra el generador antes que cualquier ruta: su hook `onRoute` solo ve las que se registran después. Las rutas
 * con permiso declaran el esquema de seguridad Bearer (ADR 0004).
 */
export function registrarOpenApi(app: FastifyInstance): void {
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "CRM ferroviario · API",
        version: VERSION_DE_LA_API,
        description:
          "API del sistema de gestión del concesionario de las líneas Belgrano, San Martín y Urquiza. " +
          "Los errores siguen RFC 9457 (application/problem+json).",
      },
      components: {
        securitySchemes: {
          bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Access token del realm crm" },
        },
      },
    },
    transform: ({ schema, url, route }) => {
      const permiso = route.config?.permiso as PermisoDeRuta | undefined;
      const conPermiso = permiso !== undefined && permiso !== "publico";
      const conSeguridad = conPermiso && !schema?.security;
      const metodos = metodosDe(route.method);
      const constatacion = metodos.some((metodo) => subeLaConstatacion(metodo, url));
      const acta = metodos.some((metodo) => subeUnActa(metodo, url));
      // El `bodyLimit` de la ruta, o el de omisión de la app si no declara uno (el mismo que ve el gancho).
      const bodyLimit = route.bodyLimit ?? app.initialConfig.bodyLimit ?? 0;
      const conTope =
        constatacion || acta || metodos.some((metodo) => alcanzaElTopeDeCuerposGrandes({ metodo, url, bodyLimit }));
      const transformado = conSeguridad ? { ...schema, security: [{ bearer: [] }] } : schema;
      const declaradas = transformado?.response as Record<string, unknown> | undefined;
      const conTextos = recibeEntradas(schema) && declaradas?.["422"] === undefined;
      const conConsulta = schema?.querystring !== undefined && declaradas?.["400"] === undefined;
      if (!conTope && !conTextos && !conConsulta && !conPermiso) return { url, schema: transformado };
      return {
        url,
        schema: {
          ...transformado,
          response: {
            ...declaradas,
            ...(conConsulta ? { 400: respuestaDeConsultaInvalida } : {}),
            ...(conTextos ? { 422: respuestaDeTextoNoAdmitido } : {}),
            ...(conTope ? { 413: respuestaDelTopeDeTamano, 429: respuestaDelTope({ constatacion, acta }) } : {}),
            ...(conPermiso ? { 503: conLaAuditoriaOcupada(declaradas?.["503"]) } : {}),
          },
        },
      };
    },
  });
}

/** La ruta que sirve el contrato; se registra después de la identidad, como toda ruta. */
export const rutasDeOpenApi: FastifyPluginAsync = async (app) => {
  app.get(RUTA_OPENAPI, { config: { permiso: "publico" }, schema: { hide: true } }, async () => app.swagger());
};
