// Rutas de las comunicaciones con constancia del suceso (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso carga el
// suceso del que cuelga (por su id, o el de la comunicación) y aplica el alcance (contrato 7.2.10.2); el listado lo
// filtra en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  asociarConstancia,
  comunicacionesDelSuceso,
  type DependenciasDeSucesos,
  enviarComunicacion,
  type FiltroDeComunicaciones,
  leerComunicacion,
  listarComunicaciones,
  type NuevaComunicacion,
  type NuevaConstancia,
  type NuevaValidacionDeEnvio,
  validarEnvio,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  comunicacionConTexto,
  comunicacionEnviada,
  constanciaAsociada,
  envioValidado,
  erroresDeEscrituraDeComunicaciones,
  erroresDeLaConstancia,
  erroresDeLaValidacion,
  erroresDeLecturaDeComunicaciones,
  filtroDeComunicaciones,
  nuevaComunicacion,
  nuevaConstancia,
  nuevaValidacion,
  paginaDeComunicaciones,
  parametroDeComunicacion,
  comunicacionesDelSuceso as respuestaDelSuceso,
} from "./esquemasDeComunicaciones.ts";

const SUCESOS = "/sucesos";
const COMUNICACIONES = "/sucesos/comunicaciones";
const TAGS = ["Sucesos · comunicaciones con constancia"];

type ConId = { Params: { id: string } };

export function rutasDeComunicaciones(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.comunicacion" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.comunicacion" } as const;

  app.get<{ Querystring: FiltroDeComunicaciones }>(
    COMUNICACIONES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Comunicaciones enviadas que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS,
        querystring: filtroDeComunicaciones,
        response: { 200: paginaDeComunicaciones, ...erroresDeLecturaDeComunicaciones },
      },
    },
    (request) => listarComunicaciones(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${SUCESOS}/:id/comunicaciones`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Las comunicaciones con constancia que corresponden al suceso, con el texto que sale y su huella",
        description:
          "Hecho relevante al Concedente y a la CNRT (contrato 24.3.1), arrollamiento al registro de la CNRT y a la " +
          "ART (CCT LF art. 34) e informe a la CNRT con copia al operador de pasajeros (Acuerdo Marco SOFSE arts. 7 " +
          "y 8), según el suceso; más las ya enviadas.",
        tags: TAGS,
        params: parametroId,
        response: { 200: respuestaDelSuceso, ...erroresDeLecturaDeComunicaciones },
      },
    },
    (request) => comunicacionesDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevaComunicacion }>(
    `${SUCESOS}/:id/comunicaciones`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el envío de una comunicación con constancia a todos sus destinos",
        description:
          "Solo un usuario del concesionario de la empresa del suceso (403). Sale el texto redactado del suceso, con " +
          "la huella leída (409 si cambió), por un canal escrito y a cada destino una vez (409 si ya salió), con " +
          "`enviadaEn` con zona horaria. El hecho relevante cumple su reloj de 24 h a la hora del envío; si se registra " +
          "más de 15 min después (retroactivo), a la hora del registro. Retroactivo con una evidencia del suceso por " +
          "destino, si la hora declarada cae en plazo (vencimiento inclusivo) y la del registro no, el reloj queda a " +
          "validar por otro usuario (`aValidarEn`), ni cumplido ni vencido; si el registro ya está en plazo, cumple a " +
          "esa hora sin validar nada (contrato 24.3.1). 422 si no corresponde al suceso, la hora no tiene zona o es a futuro, la evidencia no es " +
          "del suceso o el texto lleva datos reservados. Publica `sucesos.comunicacion-enviada`.",
        tags: TAGS,
        params: parametroId,
        body: nuevaComunicacion,
        response: { 201: comunicacionEnviada, ...erroresDeEscrituraDeComunicaciones },
      },
    },
    async (request, reply) => {
      const enviada = await enviarComunicacion(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(enviada);
    },
  );

  app.post<ConId & { Body: NuevaConstancia }>(
    `${COMUNICACIONES}/:id/constancias`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Asocia una evidencia del suceso como constancia de un envío ya registrado",
        description:
          "Solo un usuario del concesionario de la empresa del suceso (403). La evidencia tiene que estar cargada en el " +
          "mismo suceso, con su huella (422 si no). No mueve el cumplimiento: si con ella cada destino del hecho " +
          "relevante tiene su constancia, y la hora declarada del envío cae en plazo pero el cumplimiento comprobado " +
          "(el registro) no, el reloj queda a validar por otro usuario, con su fila en el historial y su auditoría; si " +
          "el registro ya estaba en plazo, o si tampoco la hora declarada cae en plazo, no cambia (vencimiento inclusivo; " +
          "contrato 24.3.1). Publica `sucesos.constancia-de-comunicacion-asociada`.",
        tags: TAGS,
        params: parametroDeComunicacion,
        body: nuevaConstancia,
        response: { 201: constanciaAsociada, ...erroresDeLaConstancia },
      },
    },
    async (request, reply) => {
      const asociada = await asociarConstancia(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(asociada);
    },
  );

  app.post<ConId & { Body: NuevaValidacionDeEnvio }>(
    `${COMUNICACIONES}/:id/validacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Aprueba o rechaza la hora declarada de un envío retroactivo a validar",
        description:
          "Un `concesionario` de la empresa del suceso que ocupa el cargo de Jefe de UP en su línea y su ramal, y que no " +
          "registró el envío ni cargó o asoció su evidencia (403); de otra empresa, 404. Una sola decisión por envío, " +
          "con fundamento (409 si ya la tiene). Aprobado el envío al Concedente y a la CNRT, el reloj del hecho relevante " +
          "cumple a la hora declarada; con el primer rechazo queda fuera de plazo, a la hora del registro, sin esperar al " +
          "otro; con uno aprobado y el otro pendiente sigue a validar (contrato 24.3.1). El fundamento lo ven después quien validó, los cargos del concesionario en esa línea y ese " +
          "ramal y la CNRT; los demás, solo la decisión y la fecha. Publica `sucesos.comunicacion-validada`.",
        tags: TAGS,
        params: parametroDeComunicacion,
        body: nuevaValidacion,
        response: { 201: envioValidado, ...erroresDeLaValidacion },
      },
    },
    async (request, reply) => {
      const decidido = await validarEnvio(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(decidido);
    },
  );

  app.get<ConId>(
    `${COMUNICACIONES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una comunicación enviada, con su texto y su huella",
        tags: TAGS,
        params: parametroDeComunicacion,
        response: { 200: comunicacionConTexto, ...erroresDeLecturaDeComunicaciones },
      },
    },
    (request) => leerComunicacion(dependencias, usuarioDe(request), request.params.id),
  );
}
