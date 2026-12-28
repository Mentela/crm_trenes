// Rutas de los avisos del suceso, la difusión validada, el descarte del hecho relevante y los contactos y recursos de
// emergencia (T1-27; REQ-SUC-003, REQ-SUC-006, REQ-SUC-023 y REQ-SUC-025). Las monta `crearPluginDeSucesos`. Toda ruta
// declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso carga el suceso del que cuelga (por su id, o
// el del aviso) y aplica el alcance (contrato 7.2.10.2); los listados lo filtran en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  avisosDelSuceso,
  type CambiosDeContacto,
  type CambiosDeRecurso,
  type Circunstancias,
  type ConsultaDeEmergencias,
  type DependenciasDeSucesos,
  type DescarteDeHechoRelevante,
  descartarHechoRelevante,
  editarContacto,
  editarRecurso,
  emergenciasDeLaUbicacion,
  type FiltroDeAvisos,
  type FiltroDeMaestros,
  leerAviso,
  listarAvisos,
  listarContactos,
  listarRecursos,
  type NuevaValidacion,
  type NuevoAviso,
  type NuevoContacto,
  type NuevoRecurso,
  registrarAviso,
  registrarContacto,
  registrarRecurso,
  validarDifusion,
} from "../aplicacion/index.ts";
import type { EstadoDeRecurso } from "../dominio/emergencias.ts";
import { parametroId } from "./esquemas.ts";
import {
  aviso,
  cambiosDeContacto,
  cambiosDeRecurso,
  consultaDeDerivacion,
  consultaDeEmergencias,
  contacto,
  derivacionDelSuceso,
  descarteDeHechoRelevante,
  erroresDeEscritura,
  erroresDeLectura,
  emergenciasDeLaUbicacion as esquemaDeEmergencias,
  filtroDeAvisos,
  filtroDeContactos,
  filtroDeRecursos,
  hechoRelevanteDescartado,
  nuevaValidacion,
  nuevoAviso,
  nuevoContacto,
  nuevoRecurso,
  paginaDeAvisos,
  paginaDeContactos,
  paginaDeRecursos,
  parametroDeAviso,
  parametroDeContacto,
  parametroDeRecurso,
  recurso,
  validacion,
} from "./esquemasDeAvisos.ts";

const SUCESOS = "/sucesos";
const AVISOS = "/sucesos/avisos";
const CONTACTOS = "/sucesos/contactos-de-emergencia";
const RECURSOS = "/sucesos/recursos-de-auxilio";
const TAGS_DE_AVISOS = ["Sucesos · avisos"];
const TAGS_DE_EMERGENCIAS = ["Sucesos · contactos y recursos de emergencia"];

type ConId = { Params: { id: string } };

export function rutasDeAvisos(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.aviso" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.aviso" } as const;

  app.get<{ Querystring: FiltroDeAvisos }>(
    AVISOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Avisos enviados que el usuario puede ver",
        tags: TAGS_DE_AVISOS,
        querystring: filtroDeAvisos,
        response: { 200: paginaDeAvisos, ...erroresDeLectura },
      },
    },
    (request) => listarAvisos(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId & { Querystring: Circunstancias }>(
    `${SUCESOS}/:id/avisos`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Los avisos que deriva el suceso, los enviados y los contactos de su jurisdicción (REQ-SUC-003)",
        description:
          "La derivación sale del suceso guardado y de la jurisdicción del ramal y km que responde red ferroviaria. " +
          "El personal herido y la pérdida de carga los dice la consulta.",
        tags: TAGS_DE_AVISOS,
        params: parametroId,
        querystring: consultaDeDerivacion,
        response: { 200: derivacionDelSuceso, ...erroresDeLectura },
      },
    },
    (request) => avisosDelSuceso(dependencias, usuarioDe(request), request.params.id, request.query),
  );

  app.post<ConId & { Body: NuevoAviso }>(
    `${SUCESOS}/:id/avisos`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra un aviso enviado, con destinatario, canal, hora y la huella del texto (REQ-SUC-003)",
        description:
          "Tiene que ser uno de los que deriva el suceso. Un destino externo que no es autoridad exige la validación " +
          "de Seguridad Operacional de ese mismo texto y no acepta datos personales reservados (REQ-SUC-025). " +
          "Publica `sucesos.aviso-registrado`.",
        tags: TAGS_DE_AVISOS,
        params: parametroId,
        body: nuevoAviso,
        response: { 201: aviso, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarAviso(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${AVISOS}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${AVISOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un aviso enviado",
        tags: TAGS_DE_AVISOS,
        params: parametroDeAviso,
        response: { 200: aviso, ...erroresDeLectura },
      },
    },
    (request) => leerAviso(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevaValidacion }>(
    `${SUCESOS}/:id/validaciones-de-difusion`,
    {
      config: { permiso: { accion: "escribir", recurso: "sucesos.difusion" } },
      schema: {
        summary: "Seguridad Operacional valida un texto para un destino externo que no es autoridad (REQ-SUC-025)",
        description:
          "SO-001 IV.3.1.3 y IV.3.1.4. La valida un usuario `concesionario` de la empresa del suceso (403 si no); " +
          "queda auditada. Rechaza un texto con datos personales reservados. Publica `sucesos.difusion-validada`.",
        tags: TAGS_DE_AVISOS,
        params: parametroId,
        body: nuevaValidacion,
        response: { 201: validacion, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await validarDifusion(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(creada);
    },
  );

  app.post<ConId & { Body: DescarteDeHechoRelevante }>(
    `${SUCESOS}/:id/hecho-relevante/descarte`,
    {
      config: { permiso: { accion: "escribir", recurso: "sucesos.hecho-relevante" } },
      schema: {
        summary: "Descarta el hecho relevante con fundamento: el reloj de 24 h deja de correr (REQ-SUC-006)",
        description:
          "Contrato 24.3.1. El fundamento queda guardado sin poder cambiarse y la auditoría lo referencia. 409 si no hay reloj abierto o cambió la versión. " +
          "Publica `sucesos.hecho-relevante-descartado`.",
        tags: TAGS_DE_AVISOS,
        params: parametroId,
        body: descarteDeHechoRelevante,
        response: { 200: hechoRelevanteDescartado, ...erroresDeEscritura },
      },
    },
    (request) => descartarHechoRelevante(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}

export function rutasDeEmergencias(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leerContactos = { accion: "leer", recurso: "sucesos.contacto-de-emergencia" } as const;
  const escribirContactos = { accion: "escribir", recurso: "sucesos.contacto-de-emergencia" } as const;
  const leerRecursos = { accion: "leer", recurso: "sucesos.recurso-de-auxilio" } as const;
  const escribirRecursos = { accion: "escribir", recurso: "sucesos.recurso-de-auxilio" } as const;

  app.get<{ Querystring: ConsultaDeEmergencias }>(
    `${SUCESOS}/emergencias`,
    {
      config: { permiso: leerContactos },
      schema: {
        summary: "Contactos y recursos de emergencia para un ramal y km (REQ-SUC-023)",
        description:
          "Los contactos de emergencias de la jurisdicción del km (red ferroviaria), los del centro de control y la " +
          "guardia legal del ramal, y los recursos de auxilio con su base y estado: los que no están disponibles " +
          "van aparte. Solo los de la empresa, línea y ramal del alcance.",
        tags: TAGS_DE_EMERGENCIAS,
        querystring: consultaDeEmergencias,
        response: { 200: esquemaDeEmergencias, ...erroresDeLectura },
      },
    },
    (request) => emergenciasDeLaUbicacion(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeMaestros }>(
    CONTACTOS,
    {
      config: { permiso: leerContactos },
      schema: {
        summary: "Contactos de emergencia que el usuario puede ver",
        tags: TAGS_DE_EMERGENCIAS,
        querystring: filtroDeContactos,
        response: { 200: paginaDeContactos, ...erroresDeLectura },
      },
    },
    (request) => listarContactos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoContacto }>(
    CONTACTOS,
    {
      config: { permiso: escribirContactos },
      schema: {
        summary: "Alta de un contacto de emergencia del ramal",
        description: "Los de emergencias llevan su provincia (y departamento y municipio si es de uno solo).",
        tags: TAGS_DE_EMERGENCIAS,
        body: nuevoContacto,
        response: { 201: contacto, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarContacto(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${CONTACTOS}/${creado.id}`).send(creado);
    },
  );

  app.patch<ConId & { Body: CambiosDeContacto }>(
    `${CONTACTOS}/:id`,
    {
      config: { permiso: escribirContactos },
      schema: {
        summary: "Edición de un contacto: nombre, teléfono, canal alternativo y si está activo",
        tags: TAGS_DE_EMERGENCIAS,
        params: parametroDeContacto,
        body: cambiosDeContacto,
        response: { 200: contacto, ...erroresDeEscritura },
      },
    },
    (request) => editarContacto(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: FiltroDeMaestros & { estado?: EstadoDeRecurso } }>(
    RECURSOS,
    {
      config: { permiso: leerRecursos },
      schema: {
        summary: "Recursos de auxilio que el usuario puede ver",
        tags: TAGS_DE_EMERGENCIAS,
        querystring: filtroDeRecursos,
        response: { 200: paginaDeRecursos, ...erroresDeLectura },
      },
    },
    (request) => listarRecursos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoRecurso }>(
    RECURSOS,
    {
      config: { permiso: escribirRecursos },
      schema: {
        summary: "Alta de un recurso de auxilio del ramal, con su base y estado",
        tags: TAGS_DE_EMERGENCIAS,
        body: nuevoRecurso,
        response: { 201: recurso, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarRecurso(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${RECURSOS}/${creado.id}`).send(creado);
    },
  );

  app.patch<ConId & { Body: CambiosDeRecurso }>(
    `${RECURSOS}/:id`,
    {
      config: { permiso: escribirRecursos },
      schema: {
        summary: "Edición de un recurso: descripción, base y estado (fuera de servicio deja de ofrecerse)",
        tags: TAGS_DE_EMERGENCIAS,
        params: parametroDeRecurso,
        body: cambiosDeRecurso,
        response: { 200: recurso, ...erroresDeEscritura },
      },
    },
    (request) => editarRecurso(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
