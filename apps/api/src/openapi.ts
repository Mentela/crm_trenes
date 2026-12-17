// Contrato OpenAPI 3.1 generado de los esquemas que declara cada ruta (técnico 9.3.2: especificaciones de
// interoperabilidad). Una ruta entra sola al registrarse; para ocultarla, `schema: { hide: true }`.

import type { PermisoDeRuta } from "@crm/identidad";
import swagger from "@fastify/swagger";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { subeLaConstatacion } from "./limiteDeSubidasDeLaConstatacion.ts";
import { esquemaDeProblema } from "./problema.ts";
import { alcanzaElTopeDeCuerposGrandes } from "./topeDeCuerposGrandes.ts";

export const RUTA_OPENAPI = "/api/openapi.json";

/** Versión del contrato; sube con cada cambio de la API que vean los clientes externos. */
export const VERSION_DE_LA_API = "0.1.0";

/**
 * La 429 de los topes antes de parsear y la 413 del tope de tamaño (T1-310, T1-317 y T1-319): las pone `apps/api`, no
 * el módulo, así que las documenta acá en las rutas que las tienen. Toda ruta con cuerpo grande tiene el tope común en
 * curso; las dos de la constatación, además, los suyos.
 */
const respuestaDelTope = (constatacion: boolean) => ({
  description:
    "Demasiados pedidos con archivos en curso del usuario, sumando todas las rutas que los reciben " +
    "(`demasiados-cuerpos-grandes-en-curso`)" +
    (constatacion
      ? "; o demasiadas subidas del PDF de la constatación: por ventana (`demasiadas-subidas-de-la-constatacion`) o " +
        "en curso (`demasiadas-subidas-en-curso`)"
      : "") +
    ". Se responde sin leer el cuerpo y cierra la conexión.",
  headers: {
    "Retry-After": {
      description: constatacion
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
      const conSeguridad = permiso !== undefined && permiso !== "publico" && !schema?.security;
      const metodos = metodosDe(route.method);
      const constatacion = metodos.some((metodo) => subeLaConstatacion(metodo, url));
      // El `bodyLimit` de la ruta, o el de omisión de la app si no declara uno (el mismo que ve el gancho).
      const bodyLimit = route.bodyLimit ?? app.initialConfig.bodyLimit ?? 0;
      const conTope =
        constatacion || metodos.some((metodo) => alcanzaElTopeDeCuerposGrandes({ metodo, url, bodyLimit }));
      const transformado = conSeguridad ? { ...schema, security: [{ bearer: [] }] } : schema;
      if (!conTope) return { url, schema: transformado };
      return {
        url,
        schema: {
          ...transformado,
          response: {
            ...(transformado?.response as object | undefined),
            413: respuestaDelTopeDeTamano,
            429: respuestaDelTope(constatacion),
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
