// Rutas de los daños de terceros y los arrollamientos (T1-31; REQ-SUC-026 y REQ-SUC-027). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso carga el
// suceso del que cuelga (por su id, o por el del daño o el arrollamiento) y aplica el alcance (contrato 7.2.10.2); los
// listados filtran el alcance en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  type AvanceDeReconstruccion,
  arrollamientoDelSuceso,
  avanzarReconstruccion,
  type DependenciasDeSucesos,
  danoDelSuceso,
  type FiltroDeArrollamientos,
  type FiltroDeDanos,
  type FirmaDeLaPlanilla,
  firmarPlanillaDeCostos,
  leerArrollamiento,
  leerDano,
  listarArrollamientos,
  listarDanos,
  type NuevoBienAfectado,
  type NuevoDano,
  registrarArrollamiento,
  registrarBienAfectado,
  registrarCostoDelDano,
  registrarDano,
} from "../aplicacion/index.ts";
import type { CostoDeLaPlanilla } from "../dominio/danos.ts";
import { parametroId } from "./esquemas.ts";
import {
  arrollamiento,
  avanceDeReconstruccion,
  dano,
  erroresDeEscrituraDeDanos,
  erroresDeLecturaDeDanos,
  filtroDeArrollamientos,
  filtroDeDanos,
  firmaDeLaPlanilla,
  nuevoBienAfectado,
  nuevoCosto,
  nuevoDano,
  paginaDeArrollamientos,
  paginaDeDanos,
  parametroDeArrollamiento,
  parametroDeDano,
} from "./esquemasDeDanos.ts";

const SUCESOS = "/sucesos";
const DANOS = "/sucesos/danos";
const ARROLLAMIENTOS = "/sucesos/arrollamientos";
const TAGS_DE_DANOS = ["Sucesos · daños de terceros"];
const TAGS_DE_ARROLLAMIENTOS = ["Sucesos · arrollamientos"];

type ConId = { Params: { id: string } };

export function rutasDeDanos(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.dano-de-terceros" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.dano-de-terceros" } as const;

  app.get<{ Querystring: FiltroDeDanos }>(
    DANOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Daños de terceros que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS_DE_DANOS,
        querystring: filtroDeDanos,
        response: { 200: paginaDeDanos, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => listarDanos(dependencias, usuarioDe(request), request.query),
  );

  app.post<ConId & { Body: NuevoDano }>(
    `${SUCESOS}/:id/dano`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el daño por terceros del suceso (REQ-SUC-027; contrato 9.3.3)",
        description:
          "Uno por suceso (409 si ya existe), solo en un suceso con terceros (422). Después se suman los bienes " +
          "afectados, los costos de la planilla /04 y el avance de la reconstrucción.",
        tags: TAGS_DE_DANOS,
        params: parametroId,
        body: nuevoDano,
        response: { 201: dano, ...erroresDeEscrituraDeDanos },
      },
    },
    async (request, reply) => {
      const creado = await registrarDano(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${DANOS}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/dano`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El daño por terceros del suceso, con sus bienes, costos, totales y reconstrucción",
        tags: TAGS_DE_DANOS,
        params: parametroId,
        response: { 200: dano, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => danoDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${DANOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un daño por terceros por su id",
        tags: TAGS_DE_DANOS,
        params: parametroDeDano,
        response: { 200: dano, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => leerDano(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevoBienAfectado }>(
    `${DANOS}/:id/bienes`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Suma un bien afectado, ubicado por ramal y km (REQ-SUC-027)",
        description:
          "Sin ramal, el del suceso; otro ramal tiene que estar en el alcance del usuario. Se ubica en la concesión a " +
          "la fecha del suceso: fuera de ella (ramal o km no concesionado) se registra igual con " +
          "`fueraDeLaConcesion: true`; un ramal concesionado de otra línea, 422 `ramal-de-otra-linea`. 409 con la " +
          "reconstrucción cerrada. Inalterable.",
        tags: TAGS_DE_DANOS,
        params: parametroDeDano,
        body: nuevoBienAfectado,
        response: { 201: dano, ...erroresDeEscrituraDeDanos },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await registrarBienAfectado(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.post<ConId & { Body: CostoDeLaPlanilla }>(
    `${DANOS}/:id/costos`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Suma un renglón de costos de la planilla SO-PE-001/04, por área (REQ-SUC-027)",
        description:
          "Con cantidad, unidad y precio unitario; el total se calcula al centavo. 409 con la planilla firmada. " +
          "Inalterable.",
        tags: TAGS_DE_DANOS,
        params: parametroDeDano,
        body: nuevoCosto,
        response: { 201: dano, ...erroresDeEscrituraDeDanos },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await registrarCostoDelDano(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.post<ConId & { Body: FirmaDeLaPlanilla }>(
    `${DANOS}/:id/planilla/firma`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Firma la planilla /04 con el inicio y el fin de los trabajos (REQ-SUC-027; SO-PE-001/04)",
        description:
          "Con al menos un costo y las fechas entre el suceso y ahora, en orden (422). La firma un usuario " +
          "`concesionario` de la empresa del suceso (403). Guarda la huella SHA-256; después no cambia. Publica " +
          "`sucesos.planilla-de-costos-firmada` para el ERP.",
        tags: TAGS_DE_DANOS,
        params: parametroDeDano,
        body: firmaDeLaPlanilla,
        response: { 200: dano, ...erroresDeEscrituraDeDanos },
      },
    },
    (request) => firmarPlanillaDeCostos(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: AvanceDeReconstruccion }>(
    `${DANOS}/:id/reconstruccion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Avanza la reconstrucción: en curso o cerrada (contrato 9.3.3)",
        description:
          "Solo avanza (409). Se cierra con los bienes afectados cargados y la planilla /04 firmada (422 con lo que " +
          "falta).",
        tags: TAGS_DE_DANOS,
        params: parametroDeDano,
        body: avanceDeReconstruccion,
        response: { 200: dano, ...erroresDeEscrituraDeDanos },
      },
    },
    (request) => avanzarReconstruccion(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}

export function rutasDeArrollamientos(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.arrollamiento" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.arrollamiento" } as const;
  // Ley 25.326: el arrollamiento lleva el legajo del conductor y, con el rol reservado, su historial; como las otras
  // rutas con datos reservados (`datosReservados.ts`, `exportacion.ts`), que ningún intermediario ni el navegador lo
  // guarde. En `onRequest`, para que valga siempre: con o sin el rol, en el alta (201) y también en los errores.
  const sinCache = async (_request: FastifyRequest, reply: FastifyReply) => {
    reply.header("cache-control", "no-store");
  };

  app.get<{ Querystring: FiltroDeArrollamientos }>(
    ARROLLAMIENTOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Arrollamientos que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS_DE_ARROLLAMIENTOS,
        querystring: filtroDeArrollamientos,
        response: { 200: paginaDeArrollamientos, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => listarArrollamientos(dependencias, usuarioDe(request), request.query),
  );

  app.post<ConId>(
    `${SUCESOS}/:id/arrollamiento`,
    {
      config: { permiso: escribir },
      onRequest: sinCache,
      schema: {
        summary: "Registra el arrollamiento del suceso y abre el seguimiento del conductor (REQ-SUC-026)",
        description:
          "El alta y la edición del suceso lo registran solas; esta ruta es para un suceso cargado antes. Solo una " +
          "colisión con persona con el legajo del conductor cargado (422); una vez por suceso (409). Publica " +
          "`sucesos.arrollamiento-registrado` con el legajo como dato reservado.",
        tags: TAGS_DE_ARROLLAMIENTOS,
        params: parametroId,
        response: { 201: arrollamiento, ...erroresDeEscrituraDeDanos },
      },
    },
    async (request, reply) => {
      const creado = await registrarArrollamiento(dependencias, usuarioDe(request), request.params.id);
      return reply.status(201).header("location", `${ARROLLAMIENTOS}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/arrollamiento`,
    {
      config: { permiso: leer },
      onRequest: sinCache,
      schema: {
        summary:
          "El arrollamiento del suceso, con el historial del conductor solo con el rol `datos_reservados` (CCT LF art. 34)",
        tags: TAGS_DE_ARROLLAMIENTOS,
        params: parametroId,
        response: { 200: arrollamiento, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => arrollamientoDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${ARROLLAMIENTOS}/:id`,
    {
      config: { permiso: leer },
      onRequest: sinCache,
      schema: {
        summary: "Un arrollamiento por su id, con el historial del conductor solo con el rol `datos_reservados`",
        tags: TAGS_DE_ARROLLAMIENTOS,
        params: parametroDeArrollamiento,
        response: { 200: arrollamiento, ...erroresDeLecturaDeDanos },
      },
    },
    (request) => leerArrollamiento(dependencias, usuarioDe(request), request.params.id),
  );
}
