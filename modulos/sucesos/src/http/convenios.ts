// Rutas de los convenios con el operador de pasajeros (T1-32; REQ-SUC-028 y REQ-SUC-029). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso carga el
// suceso del que cuelga (por su id, o por el de la demanda) y aplica el alcance (contrato 7.2.10.2); los listados y la
// estadística filtran el alcance en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  catalogoDeConvenios,
  type DependenciasDeSucesos,
  demandasDelSuceso,
  estadisticaDeConvenios,
  type FiltroDeDemandas,
  type FiltroDeVinculos,
  leerDemanda,
  listarDemandas,
  listarVinculos,
  type NuevaDemanda,
  type NuevoAvisoDeDemanda,
  type NuevoVinculoConConvenio,
  type PedidoDeEstadistica,
  registrarAvisoDeDemanda,
  registrarDemanda,
  vincularConvenio,
  vinculoDelSuceso,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  catalogo,
  demanda,
  erroresDeEscrituraDeConvenios,
  erroresDeEstadistica,
  erroresDeLecturaDeConvenios,
  demandasDelSuceso as esquemaDeDemandasDelSuceso,
  estadistica,
  filtroDeDemandas,
  filtroDeVinculos,
  nuevaDemanda,
  nuevoAviso,
  nuevoVinculo,
  paginaDeDemandas,
  paginaDeVinculos,
  parametroDeDemanda,
  pedidoDeEstadistica,
  vinculo,
  vinculoConDemandas,
} from "./esquemasDeConvenios.ts";

const SUCESOS = "/sucesos";
const CONVENIOS = "/sucesos/convenios-de-pasajeros";
const DEMANDAS = "/sucesos/demandas";
const TAGS_DE_CONVENIOS = ["Sucesos · convenios de pasajeros"];
const TAGS_DE_DEMANDAS = ["Sucesos · demandas al operador de pasajeros"];

type ConId = { Params: { id: string } };

export function rutasDeConvenios(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.convenio-de-pasajeros" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.convenio-de-pasajeros" } as const;

  app.get(
    CONVENIOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Catálogo de convenios con el operador de pasajeros (anexo 4 de los PBCP)",
        description: "Cada convenio con sus líneas, su norma y el plazo y el calendario del aviso de demandas.",
        tags: TAGS_DE_CONVENIOS,
        response: { 200: catalogo, ...erroresDeLecturaDeConvenios },
      },
    },
    async () => ({ convenios: catalogoDeConvenios() }),
  );

  app.get<{ Querystring: PedidoDeEstadistica }>(
    `${CONVENIOS}/estadistica`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Estadística de accidentes por convenio y período (REQ-SUC-028; Acuerdo Marco art. 8)",
        description:
          "Por la fecha del suceso en Argentina; solo lo registrado hasta el `corte` (por omisión, ahora). Con el " +
          "mismo período, corte y alcance sale lo mismo, con la misma huella.",
        tags: TAGS_DE_CONVENIOS,
        querystring: pedidoDeEstadistica,
        response: { 200: estadistica, ...erroresDeEstadistica },
      },
    },
    (request) => estadisticaDeConvenios(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeVinculos }>(
    `${CONVENIOS}/vinculos`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Sucesos vinculados a un convenio que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS_DE_CONVENIOS,
        querystring: filtroDeVinculos,
        response: { 200: paginaDeVinculos, ...erroresDeLecturaDeConvenios },
      },
    },
    (request) => listarVinculos(dependencias, usuarioDe(request), request.query),
  );

  app.post<ConId & { Body: NuevoVinculoConConvenio }>(
    `${SUCESOS}/:id/convenio-de-pasajeros`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Vincula el suceso con un tren de pasajeros a su convenio (REQ-SUC-028)",
        description: "Uno por suceso (409 si ya tiene). El convenio tiene que regir en la línea del suceso (422).",
        tags: TAGS_DE_CONVENIOS,
        params: parametroId,
        body: nuevoVinculo,
        response: { 201: vinculo, ...erroresDeEscrituraDeConvenios },
      },
    },
    async (request, reply) => {
      const creado = await vincularConvenio(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${SUCESOS}/${creado.sucesoId}/convenio-de-pasajeros`).send(creado);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/convenio-de-pasajeros`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El convenio del suceso, con sus demandas y el reloj de cada una",
        tags: TAGS_DE_CONVENIOS,
        params: parametroId,
        response: { 200: vinculoConDemandas, ...erroresDeLecturaDeConvenios },
      },
    },
    (request) => vinculoDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );
}

export function rutasDeDemandas(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.demanda" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.demanda" } as const;

  app.get<{ Querystring: FiltroDeDemandas }>(
    DEMANDAS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Demandas y reclamos que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS_DE_DEMANDAS,
        querystring: filtroDeDemandas,
        response: { 200: paginaDeDemandas, ...erroresDeLecturaDeConvenios },
      },
    },
    (request) => listarDemandas(dependencias, usuarioDe(request), request.query),
  );

  app.post<ConId & { Body: NuevaDemanda }>(
    `${SUCESOS}/:id/demandas`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra una demanda o reclamo y abre el reloj del aviso al operador (REQ-SUC-029)",
        description:
          "El plazo y el calendario salen del convenio del suceso (48 h corridas o 2 días hábiles); 422 si el " +
          "suceso no tiene convenio.",
        tags: TAGS_DE_DEMANDAS,
        params: parametroId,
        body: nuevaDemanda,
        response: { 201: demanda, ...erroresDeEscrituraDeConvenios },
      },
    },
    async (request, reply) => {
      const creada = await registrarDemanda(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${DEMANDAS}/${creada.id}`).send(creada);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/demandas`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Las demandas del suceso, por recepción, con su reloj y su aviso",
        tags: TAGS_DE_DEMANDAS,
        params: parametroId,
        response: { 200: esquemaDeDemandasDelSuceso, ...erroresDeLecturaDeConvenios },
      },
    },
    (request) => demandasDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${DEMANDAS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una demanda por su id, con su reloj y su aviso",
        tags: TAGS_DE_DEMANDAS,
        params: parametroDeDemanda,
        response: { 200: demanda, ...erroresDeLecturaDeConvenios },
      },
    },
    (request) => leerDemanda(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevoAvisoDeDemanda }>(
    `${DEMANDAS}/:id/aviso`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el aviso al operador con copia adjunta y constancia, que cumple el reloj (REQ-SUC-029)",
        description: "Una sola vez (409). El envío no puede ser anterior a la recepción ni futuro (422).",
        tags: TAGS_DE_DEMANDAS,
        params: parametroDeDemanda,
        body: nuevoAviso,
        response: { 201: demanda, ...erroresDeEscrituraDeConvenios },
      },
    },
    async (request, reply) => {
      const avisada = await registrarAvisoDeDemanda(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(avisada);
    },
  );
}
