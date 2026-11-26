// Contrato OpenAPI 3.1 generado de los esquemas que declara cada ruta (técnico 9.3.2: especificaciones de
// interoperabilidad). Una ruta entra sola al registrarse; para ocultarla, `schema: { hide: true }`.

import type { PermisoDeRuta } from "@crm/identidad";
import swagger from "@fastify/swagger";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";

export const RUTA_OPENAPI = "/api/openapi.json";

/** Versión del contrato; sube con cada cambio de la API que vean los clientes externos. */
export const VERSION_DE_LA_API = "0.1.0";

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
      return { url, schema: conSeguridad ? { ...schema, security: [{ bearer: [] }] } : schema };
    },
  });
}

/** La ruta que sirve el contrato; se registra después de la identidad, como toda ruta. */
export const rutasDeOpenApi: FastifyPluginAsync = async (app) => {
  app.get(RUTA_OPENAPI, { config: { permiso: "publico" }, schema: { hide: true } }, async () => app.swagger());
};
