// Rutas de los indicadores, la recurrencia y los escenarios de peaje de la exposición (T1-35; REQ-SUC-035 y
// REQ-SUC-036). Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el
// caso de uso aplica el alcance (contrato 7.2.10.2) en la consulta con `filtroDeAlcance`.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  type DependenciasDeSucesos,
  escenariosDeExposicion,
  indicadoresDelPeriodo,
  type PedidoDeIndicadores,
  recurrenciaDelSuceso,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  erroresDeIndicadores,
  erroresDeRecurrencia,
  indicadores,
  pedidoDeIndicadores,
  recurrenciaDelSuceso as respuestaDeRecurrencia,
} from "./esquemasDeIndicadores.ts";
import { escenariosDePeaje } from "./esquemasDelTablero.ts";

const TAGS = ["Sucesos · seguimiento"];

export function rutasDeIndicadores(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leerSucesos = { accion: "leer", recurso: "sucesos.suceso" } as const;

  app.get<{ Querystring: PedidoDeIndicadores }>(
    "/sucesos/indicadores",
    {
      config: { permiso: leerSucesos },
      schema: {
        summary: "Indicadores: sucesos por tipo, gravedad, línea, ramal y mes de un período (REQ-SUC-035)",
        description:
          "Cuenta los sucesos ocurridos en el período (por la fecha en Argentina) que el usuario puede ver (su " +
          "empresa, línea y ramal). Devuelve todas las clases, categorías y gravedades del catálogo y todos los meses " +
          "del período, con cero donde no hay sucesos. SO-PE-001 V.1.12.",
        tags: TAGS,
        querystring: pedidoDeIndicadores,
        response: { 200: indicadores, ...erroresDeIndicadores },
      },
    },
    (request) => indicadoresDelPeriodo(dependencias, usuarioDe(request), request.query),
  );

  app.get(
    "/sucesos/escenarios-de-peaje",
    {
      config: { permiso: leerSucesos },
      schema: {
        summary: "Escenarios de peaje máximo para la exposición de referencia (REQ-SUC-036)",
        description:
          "El piso y el tope del peaje máximo de cada línea (PBCP 7.1 y 7.2) con que el tablero valúa en US$ la " +
          "exposición de los relojes vencidos (anexo IV 3: UP = 100 × peaje máximo). Lectura propia, nunca exigible.",
        tags: TAGS,
        response: { 200: escenariosDePeaje, 401: erroresDeRecurrencia[401], 403: erroresDeRecurrencia[403] },
      },
    },
    () => escenariosDeExposicion(),
  );

  app.get<{ Params: { id: string } }>(
    "/sucesos/:id/recurrencia",
    {
      config: { permiso: leerSucesos },
      schema: {
        summary: "Si el suceso es recurrente en su km o su paso a nivel, con sus antecedentes (REQ-SUC-035)",
        description:
          "Los sucesos del mismo ramal de los 12 meses anteriores en el mismo km entero de la progresiva o, si fue en " +
          "un paso a nivel, en el mismo paso de la red (el más cercano, a 100 m o menos). Solo los que el usuario " +
          "puede ver. SO-PE-001 V.2.1, V.2.6 y V.3.3.7.",
        tags: TAGS,
        params: parametroId,
        response: { 200: respuestaDeRecurrencia, ...erroresDeRecurrencia },
      },
    },
    (request) => recurrenciaDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );
}
