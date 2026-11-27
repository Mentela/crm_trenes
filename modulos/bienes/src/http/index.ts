// Rutas HTTP del módulo de bienes. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeBienes({ db, consultasDeRed })`, ADR 0009 §2), y las tareas siguientes solo suman
// rutas acá. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el
// alcance sobre el recurso (empresa, línea y ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type CambiosDeBien,
  type DatosDeImportacionDeAnexo,
  type DependenciasDeBienes,
  type EntradaDeBien,
  editarBien,
  type FiltroDeBienes,
  importarAnexo,
  leerBien,
  listarBienes,
  registrarBien,
  versionesDeBien,
} from "../aplicacion/index.ts";
import {
  bien,
  cambiosDeBien,
  consultaALaFecha,
  erroresDeEscritura,
  erroresDeImportacion,
  erroresDeLectura,
  versionesDeBien as esquemaDeVersiones,
  filtroDeBienes,
  informeDeImportacion,
  nuevaImportacion,
  nuevoBien,
  paginaDeBienes,
  parametroId,
} from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps: la base, las consultas de la red y, en los tests, el reloj. */
export type DependenciasDelModuloDeBienes = DependenciasDeBienes;

const INVENTARIO = "/bienes/inventario";
const TAGS = ["Bienes · maestro"];
const IMPORTACIONES = "/bienes/importaciones";
const TAGS_DE_IMPORTACION = ["Bienes · anexos del PBCP"];

export function crearPluginDeBienes(dependencias: DependenciasDelModuloDeBienes): FastifyPluginAsync {
  return async function bienes(app) {
    const leer = { accion: "leer", recurso: "bienes.bien" } as const;
    const escribir = { accion: "escribir", recurso: "bienes.bien" } as const;

    app.get<{ Querystring: FiltroDeBienes }>(
      INVENTARIO,
      {
        config: { permiso: leer },
        schema: {
          summary: "Inventario de bienes que el usuario puede ver, vigente o a una fecha (REQ-BIE-001)",
          description:
            "Con `fecha`, el inventario reconstruido tal como estaba al terminar ese día (hora argentina): la versión " +
            "de cada bien que regía entonces. Filtra por el alcance del usuario en la consulta; paginado por id.",
          tags: TAGS,
          querystring: filtroDeBienes,
          response: { 200: paginaDeBienes, ...erroresDeLectura },
        },
      },
      (request) => listarBienes(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: EntradaDeBien }>(
      INVENTARIO,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Alta de un bien en el maestro (REQ-BIE-001 y REQ-BIE-008)",
          description:
            "Clase (una de las cinco), línea, tipo, descripción y ubicación: ramal y km; un inmueble, ramal y km o " +
            "coordenadas; un vehículo o una máquina vial, solo la línea. La empresa es la del usuario autenticado. Un " +
            "km fuera de los tramos del anexo I se rechaza salvo con el acto de afectación del Concedente.",
          tags: TAGS,
          body: nuevoBien,
          response: { 201: bien, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarBien(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${INVENTARIO}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string }; Querystring: { fecha?: string } }>(
      `${INVENTARIO}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Un bien: su versión vigente o, con `fecha`, la que regía al terminar ese día",
          tags: TAGS,
          params: parametroId,
          querystring: consultaALaFecha,
          response: { 200: bien, ...erroresDeLectura },
        },
      },
      (request) => leerBien(dependencias, usuarioDe(request), request.params.id, request.query),
    );

    app.get<{ Params: { id: string } }>(
      `${INVENTARIO}/:id/versiones`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Las versiones de un bien, de la primera a la vigente, con su autor y su fecha (REQ-BIE-001)",
          tags: TAGS,
          params: parametroId,
          response: { 200: esquemaDeVersiones, ...erroresDeLectura },
        },
      },
      async (request) => ({ versiones: await versionesDeBien(dependencias, usuarioDe(request), request.params.id) }),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeBien }>(
      `${INVENTARIO}/:id`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Cambio de un bien: crea una versión nueva y conserva la anterior (REQ-BIE-001)",
          description:
            "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance, y una ubicación " +
            "nueva vuelve a pasar por el anexo I (REQ-BIE-008). Con una `version` vieja, 409.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeBien,
          response: { 200: bien, ...erroresDeEscritura },
        },
      },
      (request) => editarBien(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.post<{ Body: DatosDeImportacionDeAnexo }>(
      IMPORTACIONES,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Importación de un anexo 1, 2 o 3 del PBCP como bienes transferidos (REQ-BIE-002)",
          description:
            "Cada fila queda como un bien transferido de la empresa del usuario y de la línea, con su origen (línea, " +
            "anexo, página y fila). Las filas que no se pueden ubicar y las que repiten otra (la misma patente, o el " +
            "mismo nombre y coordenadas) entran marcadas; en Belgrano, las del anexo 3 que nombran un equipo que la " +
            "circular 5, consulta 111, no confirma también (se cargan: rige el anexo III). Importar dos veces el " +
            "mismo archivo no duplica bienes.",
          tags: TAGS_DE_IMPORTACION,
          body: nuevaImportacion,
          response: { 201: informeDeImportacion, ...erroresDeImportacion },
        },
      },
      async (request, reply) =>
        reply.status(201).send(await importarAnexo(dependencias, usuarioDe(request), request.body)),
    );
  };
}
