// Rutas de las evidencias, la verificación del expediente y las personas del suceso (T1-29; REQ-SUC-010 y REQ-SUC-024).
// Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso
// carga el suceso del que cuelga (por su id, o el de la evidencia) y aplica el alcance (contrato 7.2.10.2). Ninguna
// ruta reemplaza ni borra una evidencia, y ninguna devuelve los datos de las personas: solo cuántas hay.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  cantidadDePersonas,
  type DependenciasDeSucesos,
  evidenciasDelSuceso,
  type FiltroDeEvidencias,
  leerEvidencia,
  listarEvidencias,
  type NuevaPersona,
  type PaginaDeEvidenciasDelSuceso,
  registrarEvidencia,
  registrarPersona,
  tamanoMaximoDeArchivoDe,
  verificarExpediente,
} from "../aplicacion/index.ts";
import type { OrigenDeCaptura } from "../dominio/evidencias.ts";
import { parametroId } from "./esquemas.ts";
import {
  erroresDeCarga,
  erroresDeEscritura,
  erroresDeLectura,
  erroresDeVerificacion,
  cantidadDePersonas as esquemaDeCantidad,
  evidenciasDelSuceso as esquemaDeEvidenciasDelSuceso,
  evidencia,
  filtroDeEvidencias,
  filtroDeEvidenciasDelSuceso,
  nuevaEvidencia,
  nuevaPersona,
  paginaDeEvidencias,
  parametroDeEvidencia,
  personaRegistrada,
  verificacionDelExpediente,
} from "./esquemasDeEvidencias.ts";

const SUCESOS = "/sucesos";
const EVIDENCIAS = "/sucesos/evidencias";
const TAGS_DE_EVIDENCIAS = ["Sucesos · evidencias"];
const TAGS_DE_PERSONAS = ["Sucesos · personas"];

/** Lo que el cuerpo lleva además del archivo: tipo, horas, autor, nombre y descripción (con escapes JSON, holgado). */
const MARGEN_DEL_CUERPO = 64 * 1024;

/**
 * `bodyLimit` de las rutas que cargan una evidencia (T1-129): el archivo en base64 ocupa 4/3 de sus bytes, más el
 * margen para el resto del cuerpo. El tamaño máximo es la opción `tamanoMaximoDeArchivo` del módulo (50 MiB por
 * omisión), no un tope fijo: así un cuerpo enorme se corta antes de decodificarlo.
 */
export const limiteDelCuerpoConEvidencia = (dependencias: DependenciasDeSucesos) =>
  Math.ceil(tamanoMaximoDeArchivoDe(dependencias) / 3) * 4 + MARGEN_DEL_CUERPO;

type ConId = { Params: { id: string } };
type EvidenciaEnCuerpo = {
  archivo: { tipo: string; contenido: string };
  capturadaEn: string;
  origenDeCaptura?: OrigenDeCaptura | null;
  autor?: string | null;
  nombreDeArchivo?: string | null;
  descripcion?: string | null;
};

export function rutasDeEvidencias(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.evidencia" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.evidencia" } as const;

  app.get<{ Querystring: FiltroDeEvidencias }>(
    EVIDENCIAS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Evidencias que el usuario puede ver, de todos sus sucesos",
        tags: TAGS_DE_EVIDENCIAS,
        querystring: filtroDeEvidencias,
        response: { 200: paginaDeEvidencias, ...erroresDeLectura },
      },
    },
    (request) => listarEvidencias(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId & { Querystring: PaginaDeEvidenciasDelSuceso }>(
    `${SUCESOS}/:id/evidencias`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Las evidencias del suceso, por hora de captura, de a una página",
        description:
          "Pagina con `limite` (50 por omisión, hasta 200) y `despuesDe` (el id de la última de la página anterior; " +
          "400 `cursor-invalido` si no es una evidencia de este suceso). " +
          "`siguiente` viene solo si hay otra página.",
        tags: TAGS_DE_EVIDENCIAS,
        params: parametroId,
        querystring: filtroDeEvidenciasDelSuceso,
        response: { 200: esquemaDeEvidenciasDelSuceso, ...erroresDeLectura },
      },
    },
    (request) => evidenciasDelSuceso(dependencias, usuarioDe(request), request.params.id, request.query),
  );

  app.post<ConId & { Body: EvidenciaEnCuerpo }>(
    `${SUCESOS}/:id/evidencias`,
    {
      bodyLimit: limiteDelCuerpoConEvidencia(dependencias),
      config: { permiso: escribir },
      schema: {
        summary: "Preserva una evidencia del suceso en el almacén con bloqueo de objetos (REQ-SUC-010)",
        description:
          "Fotos, video, documentos firmados, la descarga del registrador o de la terminal a bordo, inspecciones " +
          "(técnico 8.3.4). Guarda la huella SHA-256, el autor, la hora de captura y la de carga; no se reemplaza ni " +
          "se borra. La intención de carga queda registrada antes de subir el archivo. Cada usuario tiene un límite " +
          "de cargas por suceso en una ventana y en total (429). Publica `sucesos.evidencia-registrada`.",
        tags: TAGS_DE_EVIDENCIAS,
        params: parametroId,
        body: nuevaEvidencia,
        response: { 201: evidencia, ...erroresDeCarga },
      },
    },
    async (request, reply) => {
      const { archivo, ...resto } = request.body;
      const guardada = await registrarEvidencia(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        archivo: { tipo: archivo.tipo, contenido: new Uint8Array(Buffer.from(archivo.contenido, "base64")) },
      });
      return reply.status(201).header("location", `${EVIDENCIAS}/${guardada.id}`).send(guardada);
    },
  );

  app.get<ConId>(
    `${EVIDENCIAS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una evidencia del suceso: su referencia en el almacén, su huella, su autor y sus horas",
        tags: TAGS_DE_EVIDENCIAS,
        params: parametroDeEvidencia,
        response: { 200: evidencia, ...erroresDeLectura },
      },
    },
    (request) => leerEvidencia(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId>(
    `${SUCESOS}/:id/expediente/verificacion`,
    {
      config: { permiso: { accion: "leer", recurso: "sucesos.expediente" } },
      schema: {
        summary: "Verifica el expediente: recalcula las huellas de las evidencias y los documentos (REQ-SUC-010)",
        description:
          "Lee cada evidencia del almacén y recalcula su SHA-256, y recalcula la huella de cada versión de los " +
          "documentos (y la compara con la de sus firmas). Marca cada una íntegra, alterada o faltante y queda en la " +
          "auditoría. Los documentos van sin huella. Lee de a un archivo, con un tope de archivos y de bytes (422 " +
          "`verificacion-excede-tope`, controlado antes de leer), una sola verificación por suceso a la vez (409 " +
          "`verificacion-en-curso`; `verificacion-vencida` si perdió el candado antes de terminar) y un tope de " +
          "verificaciones simultáneas por servidor y por usuario (429 `demasiadas-verificaciones`).",
        tags: TAGS_DE_EVIDENCIAS,
        params: parametroId,
        response: { 200: verificacionDelExpediente, ...erroresDeVerificacion },
      },
    },
    (request) => verificarExpediente(dependencias, usuarioDe(request), request.params.id),
  );
}

export function rutasDePersonas(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.persona" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.persona" } as const;

  app.post<ConId & { Body: NuevaPersona }>(
    `${SUCESOS}/:id/personas`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra un testigo, una víctima, un conductor de vehículo, quien socorrió o personal lesionado",
        description:
          "Nombre, documento, domicilio, teléfono y lesiones (SO-PE-001 V.3.3.5 a V.3.3.8; REQ-SUC-024) van a una " +
          "tabla reservada (Ley 25.326): solo los devuelve la lectura auditada con el rol de datos reservados. La respuesta, la auditoría y el " +
          "evento `sucesos.persona-registrada` llevan solo el id y el rol.",
        tags: TAGS_DE_PERSONAS,
        params: parametroId,
        body: nuevaPersona,
        response: { 201: personaRegistrada, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const registrada = await registrarPersona(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(registrada);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/personas/cantidad`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Cuántos testigos, víctimas y personas con lesiones tiene el suceso, sin nada más",
        tags: TAGS_DE_PERSONAS,
        params: parametroId,
        response: { 200: esquemaDeCantidad, ...erroresDeLectura },
      },
    },
    (request) => cantidadDePersonas(dependencias, usuarioDe(request), request.params.id),
  );
}
