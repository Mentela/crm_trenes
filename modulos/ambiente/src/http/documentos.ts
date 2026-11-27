// Rutas de los documentos ambientales con vencimiento: versiones del SGAS (REQ-AMB-004), licencias y permisos
// (REQ-AMB-005) y legajos ambientales de terceros (REQ-AMB-014). Las monta `crearPluginDeAmbiente`. Cada ruta declara
// `config.permiso` (solo mira el rol, ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  agregarDocumentoAlLegajo,
  asignarLegajo,
  type CambiosDeLegajo,
  type CambiosDeLicencia,
  type DependenciasDeLineaDeBase,
  type DocumentoNuevo,
  editarLegajo,
  editarLicencia,
  type FiltroDeLegajos,
  type FiltroDeLicencias,
  type FiltroDelTablero,
  type FiltroDeVersionesDelSgas,
  leerLegajo,
  leerLicencia,
  leerVersionDelSgas,
  listarLegajos,
  listarLicencias,
  listarVersionesDelSgas,
  type NuevaAsignacion,
  type NuevaLicencia,
  type NuevaVersionDelSgas,
  type NuevoDocumentoDeLegajo,
  type NuevoLegajo,
  registrarLegajo,
  registrarLicencia,
  registrarVersionDelSgas,
  tableroDeLicencias,
  versionDelSgasVigente,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  asignacion,
  cambiosDeLegajo,
  cambiosDeLicencia,
  consultaDelSgasVigente,
  erroresDeEscrituraDeDocumentos as erroresDeEscritura,
  filtroDeLegajos,
  filtroDeLicencias,
  filtroDelTablero,
  filtroDeVersionesDelSgas,
  legajo,
  licencia,
  nuevaAsignacion,
  nuevaLicencia,
  nuevaVersionDelSgas,
  nuevoDocumentoDeLegajo,
  nuevoLegajo,
  paginaDeLegajos,
  paginaDeLicencias,
  paginaDeVersionesDelSgas,
  tablero,
  versionDelSgas,
} from "./esquemasDeDocumentos.ts";

/** Un documento de respaldo en base64 (un tercio más que los bytes); el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 64 * 1024 * 1024;

const SGAS = "/ambiente/sgas/versiones";
const LICENCIAS = "/ambiente/licencias";
const LEGAJOS = "/ambiente/legajos";
const TAGS = ["Ambiente · documentos con vencimiento"];

type DocumentoEnCuerpo = { tipo: string; contenido: string };
type ConDocumento<T> = Omit<T, "documento"> & { documento: DocumentoEnCuerpo };

const decodificar = (documento: DocumentoEnCuerpo): DocumentoNuevo => ({
  tipo: documento.tipo,
  contenido: new Uint8Array(Buffer.from(documento.contenido, "base64")),
});

export function registrarRutasDeDocumentos(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  const leerSgas = { accion: "leer", recurso: "ambiente.sgas" } as const;
  const escribirSgas = { accion: "escribir", recurso: "ambiente.sgas" } as const;
  const leerLicencias = { accion: "leer", recurso: "ambiente.licencia" } as const;
  const escribirLicencias = { accion: "escribir", recurso: "ambiente.licencia" } as const;
  const leerLegajos = { accion: "leer", recurso: "ambiente.legajo" } as const;
  const escribirLegajos = { accion: "escribir", recurso: "ambiente.legajo" } as const;

  app.get<{ Querystring: FiltroDeVersionesDelSgas }>(
    SGAS,
    {
      config: { permiso: leerSgas },
      schema: {
        summary: "Versiones del SGAS que el usuario puede ver, por empresa y número (REQ-AMB-004)",
        tags: TAGS,
        querystring: filtroDeVersionesDelSgas,
        response: { 200: paginaDeVersionesDelSgas, ...erroresDeLectura },
      },
    },
    (request) => listarVersionesDelSgas(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: ConDocumento<NuevaVersionDelSgas> }>(
    SGAS,
    {
      config: { permiso: escribirSgas },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Registra una versión nueva del SGAS con su documento (REQ-AMB-004)",
        description:
          "La empresa es la del usuario autenticado (el SGAS es de toda la empresa: un usuario acotado a algunas " +
          "líneas o ramales no lo registra). La versión nueva no borra las anteriores ni puede regir antes que ellas.",
        tags: TAGS,
        body: nuevaVersionDelSgas,
        response: { 201: versionDelSgas, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await registrarVersionDelSgas(dependencias, usuarioDe(request), {
        ...request.body,
        documento: decodificar(request.body.documento),
      });
      return reply.status(201).header("location", `${SGAS}/${creada.id}`).send(creada);
    },
  );

  app.get<{ Querystring: { fecha?: string; empresa?: string } }>(
    `${SGAS}/vigente`,
    {
      config: { permiso: leerSgas },
      schema: {
        summary: "La versión del SGAS que regía en una fecha (REQ-AMB-004)",
        description: "Por omisión, hoy y la empresa del usuario. Antes de la primera versión, 404.",
        tags: TAGS,
        querystring: consultaDelSgasVigente,
        response: { 200: versionDelSgas, ...erroresDeLectura },
      },
    },
    (request) => versionDelSgasVigente(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Params: { id: string } }>(
    `${SGAS}/:id`,
    {
      config: { permiso: leerSgas },
      schema: {
        summary: "Una versión del SGAS con su documento",
        tags: TAGS,
        params: parametroId,
        response: { 200: versionDelSgas, ...erroresDeLectura },
      },
    },
    (request) => leerVersionDelSgas(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<{ Querystring: FiltroDeLicencias }>(
    LICENCIAS,
    {
      config: { permiso: leerLicencias },
      schema: {
        summary: "Licencias y permisos ambientales que el usuario puede ver, con su vigencia a hoy (REQ-AMB-005)",
        tags: TAGS,
        querystring: filtroDeLicencias,
        response: { 200: paginaDeLicencias, ...erroresDeLectura },
      },
    },
    (request) => listarLicencias(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: ConDocumento<NuevaLicencia> }>(
    LICENCIAS,
    {
      config: { permiso: escribirLicencias },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Alta de una licencia o permiso ambiental con su documento (REQ-AMB-005)",
        description:
          "La empresa es la del usuario autenticado y la línea y el ramal del alcance tienen que estar en su " +
          "alcance. Una renovación es otra licencia sobre el mismo objeto.",
        tags: TAGS,
        body: nuevaLicencia,
        response: { 201: licencia, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await registrarLicencia(dependencias, usuarioDe(request), {
        ...request.body,
        documento: decodificar(request.body.documento),
      });
      return reply.status(201).header("location", `${LICENCIAS}/${creada.id}`).send(creada);
    },
  );

  app.get<{ Querystring: FiltroDelTablero }>(
    `${LICENCIAS}/tablero`,
    {
      config: { permiso: leerLicencias },
      schema: {
        summary: "Obras, instalaciones y actividades con su situación: «sin permiso vigente» (REQ-AMB-005)",
        description: "Un objeto figura sin permiso vigente si ninguna de sus licencias rige hoy.",
        tags: TAGS,
        querystring: filtroDelTablero,
        response: { 200: tablero, ...erroresDeLectura },
      },
    },
    (request) => tableroDeLicencias(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Params: { id: string } }>(
    `${LICENCIAS}/:id`,
    {
      config: { permiso: leerLicencias },
      schema: {
        summary: "Una licencia o permiso ambiental con su documento y su vigencia a hoy",
        tags: TAGS,
        params: parametroId,
        response: { 200: licencia, ...erroresDeLectura },
      },
    },
    (request) => leerLicencia(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeLicencia }>(
    `${LICENCIAS}/:id`,
    {
      config: { permiso: escribirLicencias },
      schema: {
        summary: "Edición de una licencia (sin su documento)",
        description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDeLicencia,
        response: { 200: licencia, ...erroresDeEscritura },
      },
    },
    (request) => editarLicencia(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: FiltroDeLegajos }>(
    LEGAJOS,
    {
      config: { permiso: leerLegajos },
      schema: {
        summary: "Legajos ambientales de terceros que el usuario puede ver, con su habilitación (REQ-AMB-014)",
        tags: TAGS,
        querystring: filtroDeLegajos,
        response: { 200: paginaDeLegajos, ...erroresDeLectura },
      },
    },
    (request) => listarLegajos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoLegajo }>(
    LEGAJOS,
    {
      config: { permiso: escribirLegajos },
      schema: {
        summary: "Alta del legajo ambiental de un contratista, proveedor o explotador (REQ-AMB-014)",
        description: "La empresa es la del usuario autenticado. Un legajo por CUIT en cada empresa (409).",
        tags: TAGS,
        body: nuevoLegajo,
        response: { 201: legajo, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarLegajo(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${LEGAJOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${LEGAJOS}/:id`,
    {
      config: { permiso: leerLegajos },
      schema: {
        summary: "Un legajo con sus documentos, su habilitación a hoy y sus asignaciones",
        tags: TAGS,
        params: parametroId,
        response: { 200: legajo, ...erroresDeLectura },
      },
    },
    (request) => leerLegajo(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeLegajo }>(
    `${LEGAJOS}/:id`,
    {
      config: { permiso: escribirLegajos },
      schema: {
        summary: "Edición de un legajo (sin su CUIT ni sus documentos)",
        description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDeLegajo,
        response: { 200: legajo, ...erroresDeEscritura },
      },
    },
    (request) => editarLegajo(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: ConDocumento<NuevoDocumentoDeLegajo> }>(
    `${LEGAJOS}/:id/documentos`,
    {
      config: { permiso: escribirLegajos },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Agrega al legajo un permiso, seguro o plan de gestión ambiental con su vencimiento (REQ-AMB-014)",
        description: "Devuelve el legajo con su habilitación recalculada. Uno renovado es otro documento.",
        tags: TAGS,
        params: parametroId,
        body: nuevoDocumentoDeLegajo,
        response: { 201: legajo, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const actualizado = await agregarDocumentoAlLegajo(dependencias, usuarioDe(request), request.params.id, {
        ...request.body,
        documento: decodificar(request.body.documento),
      });
      return reply.status(201).send(actualizado);
    },
  );

  app.post<{ Params: { id: string }; Body: NuevaAsignacion }>(
    `${LEGAJOS}/:id/asignaciones`,
    {
      config: { permiso: escribirLegajos },
      schema: {
        summary: "Asigna el tercero a una obra, actividad o inmueble (REQ-AMB-014)",
        description:
          "Si el tercero no está habilitado ambientalmente, la asignación queda con `alerta: true` y se publica " +
          "`ambiente.tercero-no-habilitado-asignado`.",
        tags: TAGS,
        params: parametroId,
        body: nuevaAsignacion,
        response: { 201: asignacion, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await asignarLegajo(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(creada);
    },
  );
}
