// Rutas de cada módulo que monta la API. Cada módulo exporta un plugin de Fastify desde su `http/` y se suma acá;
// toda ruta declara `config.permiso` (ADR 0004) o la API no arranca.
import type { FastifyPluginAsync } from "fastify";

export const modulos: readonly FastifyPluginAsync[] = [];
