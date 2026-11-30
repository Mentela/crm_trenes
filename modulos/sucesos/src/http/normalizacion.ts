// Rutas del inicio de los trabajos de restitución y la normalización del tramo (T1-28; REQ-SUC-004, REQ-SUC-005 y
// REQ-SUC-033). Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el
// caso de uso carga el suceso del que cuelga (por su id o por el de su normalización) y aplica el alcance (contrato
// 7.2.10.2); los listados filtran el alcance en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  type DependenciasDeSucesos,
  type FiltroDeInterrupciones,
  type FiltroDeNormalizaciones,
  type InicioDeTrabajos,
  interrupcionesPorRamal,
  leerNormalizacion,
  listarNormalizaciones,
  normalizacionDelSuceso,
  normalizarSuceso,
  type PedidoDeNormalizacion,
  registrarInicioDeTrabajos,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  erroresDeEscrituraDeNormalizacion,
  erroresDeLecturaDeNormalizacion,
  interrupcionesPorRamal as esquemaDeInterrupciones,
  filtroDeInterrupciones,
  filtroDeNormalizaciones,
  inicioDeTrabajosRegistrado,
  normalizacion,
  nuevaNormalizacion,
  nuevoInicioDeTrabajos,
  paginaDeNormalizaciones,
  parametroDeNormalizacion,
} from "./esquemasDeNormalizacion.ts";

const SUCESOS = "/sucesos";
const NORMALIZACIONES = "/sucesos/normalizaciones";
const TAGS = ["Sucesos · normalización"];

type ConId = { Params: { id: string } };

export function rutasDeNormalizacion(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const escribirSuceso = { accion: "escribir", recurso: "sucesos.suceso" } as const;
  const leer = { accion: "leer", recurso: "sucesos.normalizacion" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.normalizacion" } as const;

  app.post<ConId & { Body: InicioDeTrabajos }>(
    `${SUCESOS}/:id/inicio-de-trabajos`,
    {
      config: { permiso: escribirSuceso },
      schema: {
        summary: "Registra la hora de inicio de los trabajos de restitución (REQ-SUC-004; técnico 8.3.1)",
        description:
          "Cumple el reloj de restitución (24 h desde el conocimiento), o lo deja «cumplido tarde». Una sola vez, en " +
          "un suceso que interrumpe la circulación. Publica `sucesos.suceso-actualizado`.",
        tags: TAGS,
        params: parametroId,
        body: nuevoInicioDeTrabajos,
        response: { 200: inicioDeTrabajosRegistrado, ...erroresDeEscrituraDeNormalizacion },
      },
    },
    (request) => registrarInicioDeTrabajos(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: PedidoDeNormalizacion }>(
    `${SUCESOS}/:id/normalizacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Normaliza el tramo del suceso (REQ-SUC-005 y REQ-SUC-033; contrato 7.6.4.1, anexo IV 5.2)",
        description:
          "Solo un suceso informado, y el accidente que interrumpe con el inicio de los trabajos ya registrado. " +
          "Cumple el reloj objetivo de restablecimiento y guarda la hora real y la duración de la interrupción. Con " +
          "daños en la vía exige el número del boletín de precaución o la constancia fundada de que no hace falta. " +
          "Publica `sucesos.suceso-normalizado` y `sucesos.suceso-actualizado`.",
        tags: TAGS,
        params: parametroId,
        body: nuevaNormalizacion,
        response: { 201: normalizacion, ...erroresDeEscrituraDeNormalizacion },
      },
    },
    async (request, reply) => {
      const creada = await normalizarSuceso(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${NORMALIZACIONES}/${creada.id}`).send(creada);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/normalizacion`,
    {
      config: { permiso: leer },
      schema: {
        summary: "La normalización del suceso, con la interrupción y la precaución de velocidad",
        tags: TAGS,
        params: parametroId,
        response: { 200: normalizacion, ...erroresDeLecturaDeNormalizacion },
      },
    },
    (request) => normalizacionDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<{ Querystring: FiltroDeNormalizaciones }>(
    NORMALIZACIONES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Normalizaciones que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS,
        querystring: filtroDeNormalizaciones,
        response: { 200: paginaDeNormalizaciones, ...erroresDeLecturaDeNormalizacion },
      },
    },
    (request) => listarNormalizaciones(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${NORMALIZACIONES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una normalización por su id",
        tags: TAGS,
        params: parametroDeNormalizacion,
        response: { 200: normalizacion, ...erroresDeLecturaDeNormalizacion },
      },
    },
    (request) => leerNormalizacion(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<{ Querystring: FiltroDeInterrupciones }>(
    `${SUCESOS}/interrupciones-por-ramal`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Duración de las interrupciones de la circulación por ramal (REQ-SUC-005)",
        description:
          "Suma, por línea y ramal, los minutos de interrupción de los sucesos normalizados que el usuario ve.",
        tags: TAGS,
        querystring: filtroDeInterrupciones,
        response: { 200: esquemaDeInterrupciones, ...erroresDeLecturaDeNormalizacion },
      },
    },
    (request) => interrupcionesPorRamal(dependencias, usuarioDe(request), request.query),
  );
}
