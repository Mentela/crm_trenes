// Rutas del contenido del parte diario y del registro semestral (T1-36; REQ-SUC-018 y REQ-SUC-014). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso aplica el
// alcance (contrato 7.2.10.2): el parte y el registro lo filtran en la consulta con `filtroDeAlcance`, y la fila de un
// suceso pasa por `exigir` sobre el suceso. La emisión con plantilla y el envío a la CNRT son de T1-72.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  contenidoDelParte,
  contenidoDelRegistro,
  type DependenciasDeSucesos,
  filaDelSucesoEnElRegistro,
  type PedidoDeParte,
  type PedidoDeRegistro,
  semestresDelRegistro,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  erroresDeLaFila,
  erroresDeLosSemestres,
  erroresDelParte,
  erroresDelRegistro,
  filaDelSuceso,
  pedidoDeLaFila,
  pedidoDelParte,
  pedidoDelRegistro,
  contenidoDelParte as respuestaDelParte,
  contenidoDelRegistro as respuestaDelRegistro,
  semestresElegibles,
} from "./esquemasDeParteYRegistro.ts";

const TAGS = ["Sucesos · parte y registro"];

export function rutasDelParteYElRegistro(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leerParte = { accion: "leer", recurso: "sucesos.parte-diario" } as const;
  const leerRegistro = { accion: "leer", recurso: "sucesos.registro-semestral" } as const;

  app.get<{ Querystring: PedidoDeParte }>(
    "/sucesos/parte-diario",
    {
      config: { permiso: leerParte },
      schema: {
        summary: "Contenido del parte diario de novedades de un día (REQ-SUC-018)",
        description:
          "Los sucesos ocurridos ese día, los anteriores todavía abiertos, sus ampliaciones (inicio de trabajos, " +
          "normalización, expediente, investigación, medidas y cierre registrados ese día) y los cortes de vía " +
          "vigentes, entre los que el usuario puede ver. Hasta el fin del día o, si es hoy, hasta ahora. Va por " +
          "páginas de 1.000 sucesos: si `siguiente` no es null, se pide con `despuesDe` y el mismo corte. SO-PE-001 " +
          "V.1.5, V.1.12 y formulario /01.",
        tags: TAGS,
        querystring: pedidoDelParte,
        response: { 200: respuestaDelParte, ...erroresDelParte },
      },
    },
    (request) => contenidoDelParte(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: PedidoDeRegistro }>(
    "/sucesos/registro-semestral",
    {
      config: { permiso: leerRegistro },
      schema: {
        summary:
          "Contenido del registro de accidentes e incidencias de un semestre, a una fecha de corte (REQ-SUC-014)",
        description:
          "Todos los accidentes e incidencias del semestre de la concesión (contado desde la TdP) que el usuario " +
          "puede ver, con fecha, lugar, tipología, causas presuntas, consecuencias, medidas adoptadas e informe " +
          "conjunto. Solo cuenta lo que pasó hasta el corte: el mismo corte da el mismo contenido y la misma huella. Lo " +
          "reservado a mano al emitir para la CNRT sale «[reservado]» a quien no es del concesionario, y la " +
          "huella es la de lo que se ve (Ley 25.326). Técnico 8.4.1; contrato 7.6.5.1.",
        tags: TAGS,
        querystring: pedidoDelRegistro,
        response: { 200: respuestaDelRegistro, ...erroresDelRegistro },
      },
    },
    (request) => contenidoDelRegistro(dependencias, usuarioDe(request), request.query),
  );

  app.get(
    "/sucesos/registro-semestral/semestres",
    {
      config: { permiso: leerRegistro },
      schema: {
        summary: "Los semestres de la concesión hasta hoy, para elegir cuál consultar en el registro (REQ-SUC-014)",
        description:
          "Contados desde la TdP, el más reciente primero; el que está en curso va con `cerrado: false`. Antes de " +
          "la TdP, ninguno. Contrato 7.6.5.1.",
        tags: TAGS,
        response: { 200: semestresElegibles, ...erroresDeLosSemestres },
      },
    },
    () => semestresDelRegistro(dependencias),
  );

  app.get<{ Params: { id: string }; Querystring: { corte: string } }>(
    "/sucesos/:id/registro-semestral",
    {
      config: { permiso: leerRegistro },
      schema: {
        summary: "La fila de un suceso en el registro semestral, a una fecha de corte (REQ-SUC-014)",
        description:
          "Los siete campos del suceso en el registro y su semestre. Un suceso fuera del alcance: 404. Lo reservado a " +
          "mano, como en el registro del semestre.",
        tags: TAGS,
        params: parametroId,
        querystring: pedidoDeLaFila,
        response: { 200: filaDelSuceso, ...erroresDeLaFila },
      },
    },
    (request) =>
      filaDelSucesoEnElRegistro(dependencias, usuarioDe(request), request.params.id, { corte: request.query.corte }),
  );
}
