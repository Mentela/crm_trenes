// Rutas HTTP del módulo de acceso abierto. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el
// punto de composición (`crearPluginDeAcceso({ db, concesion })`), y las tareas siguientes solo suman rutas acá. Toda
// ruta declara `config.permiso` (ADR 0004: solo mira el rol, y el operador también escribe) y pasa por
// `../aplicacion/`, que aplica el alcance sobre el recurso (empresa del operador y línea; contrato 7.2.10.2), la
// separación de funciones y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import {
  aprobarSolicitud,
  aprobarVersion,
  type CambioDeMarca,
  cambiarVinculacion,
  confirmarAltaDeOperador,
  crearVersion,
  type DependenciasDeAcceso,
  type FiltroDeConvenios,
  type FiltroDeOperadores,
  type FiltroDeSolicitudes,
  type FiltroDeVersiones,
  leerConvenio,
  leerOperador,
  leerSolicitud,
  leerVersion,
  listarConvenios,
  listarOperadores,
  listarSolicitudes,
  listarVersiones,
  type NuevaAdenda,
  type NuevaSolicitud,
  type NuevoConvenio,
  type NuevoOperador,
  pendientesDeLaTransicion,
  presentarVersion,
  rechazarSolicitud,
  registrarAdenda,
  registrarConvenio,
  registrarOperador,
  registrarSolicitud,
  responderVersion,
} from "../aplicacion/index.ts";
import { camposNoAdmitidos, textoNoAdmitido } from "../dominio/textosAdmitidos.ts";
import {
  type Aprobacion,
  type DatosDeNuevaVersion,
  DOCUMENTOS,
  type Documento,
  NOMBRES_DE_DOCUMENTO,
  type Presentacion,
  type Respuesta,
} from "../dominio/versiones.ts";
import {
  aprobacion,
  cambioDeVinculacion,
  convenio,
  erroresDeEscritura,
  erroresDeLectura,
  erroresSinEntrada,
  filtroDeConvenios,
  filtroDeOperadores,
  filtroDeSolicitudes,
  filtroDeVersiones,
  nuevaAdenda,
  nuevaSolicitud,
  nuevaVersion,
  nuevoConvenio,
  nuevoOperador,
  operador,
  paginaDeConvenios,
  paginaDeOperadores,
  paginaDeSolicitudes,
  paginaDeVersiones,
  parametroId,
  pendientesDeTransicion,
  presentacion,
  rechazo,
  respuestaDeLaAR,
  solicitud,
  version,
} from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps: la base, los datos de la concesión y, en los tests, el reloj. */
export type DependenciasDelModuloDeAcceso = DependenciasDeAcceso;

const OPERADORES = "/acceso/operadores";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";
const TAGS = ["Acceso abierto"];

type PorId = { Params: { id: string } };

/**
 * Todo texto de la entrada (la dirección, la consulta y el cuerpo) tiene que poder guardarse; si no, 422 con cada campo.
 * Va antes de validar la forma, para que también responda 422 un campo con patrón o lista cerrada, y después de la
 * identidad (`onRequest`): sin permiso sigue siendo 401 o 403. Vale para todas las rutas del plugin, también las nuevas.
 */
async function exigirTextosAdmitidos({ params, query, body, routeOptions: { schema } }: FastifyRequest) {
  const errores = [
    ...camposNoAdmitidos(params, schema?.params),
    ...camposNoAdmitidos(query, schema?.querystring),
    ...camposNoAdmitidos(body, schema?.body),
  ];
  if (errores.length > 0) throw textoNoAdmitido(errores);
}

export function crearPluginDeAcceso(dependencias: DependenciasDelModuloDeAcceso): FastifyPluginAsync {
  return async function acceso(app) {
    app.addHook("preValidation", exigirTextosAdmitidos);

    const permiso = (accion: "leer" | "escribir", recurso: string) => ({ accion, recurso });
    const leerOperadores = permiso("leer", "acceso.operador");
    const escribirOperadores = permiso("escribir", "acceso.operador");
    const leerSolicitudes = permiso("leer", "acceso.solicitud");
    const escribirSolicitudes = permiso("escribir", "acceso.solicitud");
    const leerConvenios = permiso("leer", "acceso.convenio");
    const escribirConvenios = permiso("escribir", "acceso.convenio");

    app.get<{ Querystring: FiltroDeOperadores }>(
      OPERADORES,
      {
        config: { permiso: leerOperadores },
        schema: {
          summary: "Operadores que el usuario puede ver (REQ-ACC-001)",
          description: "El operador ve el suyo; el filtro del alcance va en la consulta.",
          tags: TAGS,
          querystring: filtroDeOperadores,
          response: { 200: paginaDeOperadores, ...erroresDeLectura },
        },
      },
      (request) => listarOperadores(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevoOperador }>(
      OPERADORES,
      {
        config: { permiso: escribirOperadores },
        schema: {
          summary: "Alta de un operador inscripto en el RNOF con su marca de vinculación (REQ-ACC-001)",
          description:
            "La hace un usuario con rol concesionario de otra empresa que la del operador. El alta de la propia " +
            "concesionaria queda pendiente hasta que la confirme otro usuario concesionario, y su marca es «vinculado».",
          tags: TAGS,
          body: nuevoOperador,
          response: { 201: operador, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarOperador(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${OPERADORES}/${creado.id}`).send(creado);
      },
    );

    app.get<PorId>(
      `${OPERADORES}/:id`,
      {
        config: { permiso: leerOperadores },
        schema: {
          summary: "Un operador con el historial de su marca de vinculación",
          tags: TAGS,
          params: parametroId,
          response: { 200: operador, ...erroresDeLectura },
        },
      },
      (request) => leerOperador(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<PorId>(
      `${OPERADORES}/:id/confirmacion`,
      {
        config: { permiso: escribirOperadores },
        schema: {
          summary: "Confirmación del alta de la concesionaria como operador, por otro usuario concesionario",
          tags: TAGS,
          params: parametroId,
          response: { 200: operador, ...erroresDeEscritura },
        },
      },
      (request) => confirmarAltaDeOperador(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<PorId & { Body: CambioDeMarca }>(
      `${OPERADORES}/:id/vinculacion`,
      {
        config: { permiso: escribirOperadores },
        schema: {
          summary: "Cambio de la marca de vinculación, con vigencia y fundamento (REQ-ACC-001)",
          description: "Queda en el historial del operador y en la auditoría. La marca de la concesionaria es fija.",
          tags: TAGS,
          params: parametroId,
          body: cambioDeVinculacion,
          response: { 200: operador, ...erroresDeEscritura },
        },
      },
      (request) => cambiarVinculacion(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.get<{ Querystring: FiltroDeSolicitudes }>(
      SOLICITUDES,
      {
        config: { permiso: leerSolicitudes },
        schema: {
          summary: "Solicitudes de acceso que el usuario puede ver",
          description: "El operador ve solo las suyas; el filtro del alcance va en la consulta.",
          tags: TAGS,
          querystring: filtroDeSolicitudes,
          response: { 200: paginaDeSolicitudes, ...erroresDeLectura },
        },
      },
      (request) => listarSolicitudes(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaSolicitud }>(
      SOLICITUDES,
      {
        config: { permiso: escribirSolicitudes },
        schema: {
          summary: "Solicitud de acceso de un operador (técnico 5.4.1)",
          description:
            "La empresa del operador es la del usuario autenticado; la línea tiene que estar en su alcance. Se recibe " +
            "aunque el operador no tenga inscripción vigente en el RNOF, pero así no se aprueba.",
          tags: TAGS,
          body: nuevaSolicitud,
          response: { 201: solicitud, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarSolicitud(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${SOLICITUDES}/${creada.id}`).send(creada);
      },
    );

    app.get<PorId>(
      `${SOLICITUDES}/:id`,
      {
        config: { permiso: leerSolicitudes },
        schema: {
          summary: "Una solicitud de acceso con el reloj de 60 días del convenio",
          tags: TAGS,
          params: parametroId,
          response: { 200: solicitud, ...erroresDeLectura },
        },
      },
      (request) => leerSolicitud(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<PorId>(
      `${SOLICITUDES}/:id/aprobacion`,
      {
        config: { permiso: escribirSolicitudes },
        schema: {
          summary: "Aprobación de una solicitud: abre el reloj de 60 días para el convenio (REQ-ACC-005)",
          description: "Exige el rol concesionario y un operador con inscripción vigente en el RNOF (REQ-ACC-001).",
          tags: TAGS,
          params: parametroId,
          response: { 200: solicitud, ...erroresDeEscritura },
        },
      },
      (request) => aprobarSolicitud(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<PorId & { Body: { fundamento?: string } }>(
      `${SOLICITUDES}/:id/rechazo`,
      {
        config: { permiso: escribirSolicitudes },
        schema: {
          summary: "Rechazo de una solicitud con su motivo (REQ-ACC-001)",
          description: "Si el operador no tiene inscripción vigente en el RNOF, el rechazo cita ese motivo.",
          tags: TAGS,
          params: parametroId,
          body: rechazo,
          response: { 200: solicitud, ...erroresDeEscritura },
        },
      },
      (request) => rechazarSolicitud(dependencias, usuarioDe(request), request.params.id, request.body ?? {}),
    );

    app.get<{ Querystring: FiltroDeConvenios }>(
      CONVENIOS,
      {
        config: { permiso: leerConvenios },
        schema: {
          summary: "Convenios de circulación que el usuario puede ver",
          tags: TAGS,
          querystring: filtroDeConvenios,
          response: { 200: paginaDeConvenios, ...erroresDeLectura },
        },
      },
      (request) => listarConvenios(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevoConvenio }>(
      CONVENIOS,
      {
        config: { permiso: escribirConvenios },
        schema: {
          summary: "Registro del convenio de circulación firmado de una solicitud aprobada (REQ-ACC-005)",
          description:
            "Firmado por las dos partes, con las cláusulas de acceso, seguridad y mantenimiento, peaje y resolución " +
            "de conflictos y la versión del modelo que rige a la fecha de la firma (aprobada o utilizable por " +
            "silencio). Cumple el reloj de 60 días; firmado en la transición, rige desde la TdP. No se modifica.",
          tags: TAGS,
          body: nuevoConvenio,
          response: { 201: convenio, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarConvenio(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${CONVENIOS}/${creado.id}`).send(creado);
      },
    );

    app.get<PorId>(
      `${CONVENIOS}/:id`,
      {
        config: { permiso: leerConvenios },
        schema: {
          summary: "Un convenio de circulación con su plazo, su ajuste al modelo aprobado y sus adendas",
          tags: TAGS,
          params: parametroId,
          response: { 200: convenio, ...erroresDeLectura },
        },
      },
      (request) => leerConvenio(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<PorId & { Body: NuevaAdenda }>(
      `${CONVENIOS}/:id/adendas`,
      {
        config: { permiso: escribirConvenios },
        schema: {
          summary: "Adenda que ajusta un convenio «a ajustar» al convenio modelo aprobado (REQ-ACC-003)",
          description: "La registra el concesionario; el convenio sale del listado de convenios a ajustar.",
          tags: TAGS,
          params: parametroId,
          body: nuevaAdenda,
          response: { 201: convenio, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const ajustado = await registrarAdenda(dependencias, usuarioDe(request), request.params.id, request.body);
        return reply.status(201).header("location", `${CONVENIOS}/${ajustado.id}`).send(ajustado);
      },
    );

    for (const documento of DOCUMENTOS) rutasDeVersiones(app, dependencias, documento);

    app.get(
      "/acceso/pendientes-de-transicion",
      {
        config: { permiso: permiso("leer", "acceso.transicion") },
        schema: {
          summary: "Pendientes de la transición del acceso abierto (REQ-ACC-002 y REQ-ACC-003)",
          description:
            "El procedimiento de solicitud y el convenio modelo siguen en la lista hasta registrar su presentación " +
            "ante la AR; desde la TdP sin presentación, con la exposición de 1.000 UP por día (anexo IV 5.5). Solo " +
            "el concesionario.",
          tags: TAGS,
          response: { 200: pendientesDeTransicion, ...erroresSinEntrada },
        },
      },
      (request) => pendientesDeLaTransicion(dependencias, usuarioDe(request)),
    );
  };
}

const RUTAS_DE_DOCUMENTO: Record<Documento, { ruta: string; recurso: string }> = {
  procedimiento: { ruta: "/acceso/procedimiento/versiones", recurso: "acceso.procedimiento" },
  convenio_modelo: { ruta: "/acceso/convenio-modelo/versiones", recurso: "acceso.convenio-modelo" },
};

/**
 * Rutas de las versiones de un documento de la concesión: listado, alta, lectura, presentación, aprobación y respuesta
 * de la AR que la observa o la rechaza.
 */
function rutasDeVersiones(app: FastifyInstance, dependencias: DependenciasDeAcceso, documento: Documento) {
  const { ruta, recurso } = RUTAS_DE_DOCUMENTO[documento];
  const nombre = NOMBRES_DE_DOCUMENTO[documento];
  const leer = { accion: "leer" as const, recurso };
  const escribir = { accion: "escribir" as const, recurso };
  const requisito = documento === "procedimiento" ? "REQ-ACC-002" : "REQ-ACC-003";

  app.get<{ Querystring: FiltroDeVersiones }>(
    ruta,
    {
      config: { permiso: leer },
      schema: {
        summary: `Versiones del ${nombre.toLowerCase()} (${requisito})`,
        description: "El concesionario ve todas; cualquier otro usuario, solo la vigente.",
        tags: TAGS,
        querystring: filtroDeVersiones,
        response: { 200: paginaDeVersiones, ...erroresDeLectura },
      },
    },
    (request) => listarVersiones(dependencias, usuarioDe(request), documento, request.query),
  );

  app.post<{ Body: DatosDeNuevaVersion }>(
    ruta,
    {
      config: { permiso: escribir },
      schema: {
        summary: `Versión nueva del ${nombre.toLowerCase()}, en borrador (${requisito})`,
        description: "Solo el concesionario. No rige hasta su aprobación.",
        tags: TAGS,
        body: nuevaVersion,
        response: { 201: version, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await crearVersion(dependencias, usuarioDe(request), documento, request.body);
      return reply.status(201).header("location", `${ruta}/${creada.id}`).send(creada);
    },
  );

  app.get<PorId>(
    `${ruta}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: `Una versión del ${nombre.toLowerCase()}`,
        description: "La vigente la lee cualquier usuario autenticado; las demás, solo el concesionario (404).",
        tags: TAGS,
        params: parametroId,
        response: { 200: version, ...erroresDeLectura },
      },
    },
    (request) => leerVersion(dependencias, usuarioDe(request), documento, request.params.id),
  );

  app.post<PorId & { Body: Presentacion }>(
    `${ruta}/:id/presentacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: `Presentación de un borrador del ${nombre.toLowerCase()} ante la AR, con fecha y constancia`,
        description:
          documento === "convenio_modelo"
            ? "Abre el reloj de 15 días hábiles de la AR (técnico 5.4.2.3). Reemplaza a la presentada pendiente. " +
              "Con `correccion` solo corrige su fecha (mismo título, referencia y cambios), y responde 409 si la " +
              "pendiente ya tiene convenios firmados."
            : "Reemplaza a la presentada pendiente. Con `correccion` solo corrige su fecha (mismo título, referencia " +
              "y cambios).",
        tags: TAGS,
        params: parametroId,
        body: presentacion,
        response: { 200: version, ...erroresDeEscritura },
      },
    },
    (request) => presentarVersion(dependencias, usuarioDe(request), documento, request.params.id, request.body),
  );

  app.post<PorId & { Body: Aprobacion }>(
    `${ruta}/:id/aprobacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: `Aprobación de una versión presentada del ${nombre.toLowerCase()}, con el acto de la AR`,
        description: "Pasa a ser la única aprobada vigente; la anterior queda reemplazada.",
        tags: TAGS,
        params: parametroId,
        body: aprobacion,
        response: { 200: version, ...erroresDeEscritura },
      },
    },
    (request) => aprobarVersion(dependencias, usuarioDe(request), documento, request.params.id, request.body),
  );

  app.post<PorId & { Body: Respuesta }>(
    `${ruta}/:id/respuesta`,
    {
      config: { permiso: escribir },
      schema: {
        summary: `Respuesta de la AR que observa o rechaza una versión presentada del ${nombre.toLowerCase()}`,
        description:
          documento === "convenio_modelo"
            ? "Con fecha y constancia. Dentro de los 15 días hábiles corta el silencio (técnico 5.4.2.3); la versión no rige ni se aprueba."
            : "Con fecha y constancia. La versión no rige ni se aprueba: el cambio es una versión nueva.",
        tags: TAGS,
        params: parametroId,
        body: respuestaDeLaAR,
        response: { 200: version, ...erroresDeEscritura },
      },
    },
    (request) => responderVersion(dependencias, usuarioDe(request), documento, request.params.id, request.body),
  );
}
