// Rutas HTTP del módulo de ambiente. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeAmbiente({ db, almacen, concesion })`), y las tareas siguientes solo suman rutas acá.
// Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance
// sobre el recurso (empresa, línea y ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type CambiosDePasivo,
  type CambiosDePunto,
  type DependenciasDeLineaDeBase,
  editarPasivo,
  editarPunto,
  type FiltroDePasivos,
  type FiltroDePuntos,
  type FotoNueva,
  leerPasivo,
  leerPunto,
  listarPasivos,
  listarPuntos,
  type NuevoPasivo,
  type NuevoPunto,
  registrarPasivo,
  registrarPunto,
} from "../aplicacion/index.ts";
import {
  cambiosDePasivo,
  cambiosDePunto,
  erroresDeEscritura,
  erroresDeLectura,
  filtroDePasivos,
  filtroDePuntos,
  nuevoPasivo,
  nuevoPunto,
  paginaDePasivos,
  paginaDePuntos,
  parametroId,
  pasivo,
  punto,
} from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps: la base, el almacén de las fotos y las fechas de la concesión. */
export type DependenciasDeAmbiente = DependenciasDeLineaDeBase;

/** Hasta 20 fotos por alta, en base64 (un tercio más que los bytes). */
const LIMITE_DEL_CUERPO = 96 * 1024 * 1024;

const PUNTOS = "/ambiente/linea-de-base/puntos";
const PASIVOS = "/ambiente/linea-de-base/pasivos";
const TAGS = ["Ambiente · línea de base"];

type FotoEnCuerpo = Omit<FotoNueva, "contenido"> & { contenido: string };

const decodificar = (fotos: readonly FotoEnCuerpo[]): FotoNueva[] =>
  fotos.map((f) => ({ ...f, contenido: new Uint8Array(Buffer.from(f.contenido, "base64")) }));

export function crearPluginDeAmbiente(dependencias: DependenciasDeAmbiente): FastifyPluginAsync {
  return async function ambiente(app) {
    const leerPuntos = { accion: "leer", recurso: "ambiente.punto-linea-base" } as const;
    const escribirPuntos = { accion: "escribir", recurso: "ambiente.punto-linea-base" } as const;
    const leerPasivos = { accion: "leer", recurso: "ambiente.pasivo-linea-base" } as const;
    const escribirPasivos = { accion: "escribir", recurso: "ambiente.pasivo-linea-base" } as const;

    app.get<{ Querystring: FiltroDePuntos }>(
      PUNTOS,
      {
        config: { permiso: leerPuntos },
        schema: {
          summary: "Puntos de la línea de base que el usuario puede ver (REQ-AMB-001)",
          tags: TAGS,
          querystring: filtroDePuntos,
          response: { 200: paginaDePuntos, ...erroresDeLectura },
        },
      },
      (request) => listarPuntos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: Omit<NuevoPunto, "fotos"> & { fotos: FotoEnCuerpo[] } }>(
      PUNTOS,
      {
        config: { permiso: escribirPuntos },
        bodyLimit: LIMITE_DEL_CUERPO,
        schema: {
          summary: "Alta de un punto de la línea de base con sus fotos (REQ-AMB-001)",
          description:
            "La empresa es la del usuario autenticado. La fecha, hora y posición de cada foto salen de su EXIF o " +
            "del dispositivo, nunca de la carga; una foto tomada en la TdP o después se rechaza.",
          tags: TAGS,
          body: nuevoPunto,
          response: { 201: punto, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarPunto(dependencias, usuarioDe(request), {
          ...request.body,
          fotos: decodificar(request.body.fotos),
        });
        return reply.status(201).header("location", `${PUNTOS}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${PUNTOS}/:id`,
      {
        config: { permiso: leerPuntos },
        schema: {
          summary: "Un punto de la línea de base con sus fotos y coordenadas POSGAR 07",
          tags: TAGS,
          params: parametroId,
          response: { 200: punto, ...erroresDeLectura },
        },
      },
      (request) => leerPunto(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDePunto }>(
      `${PUNTOS}/:id`,
      {
        config: { permiso: escribirPuntos },
        schema: {
          summary: "Edición de un punto de la línea de base (sin sus fotos)",
          description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDePunto,
          response: { 200: punto, ...erroresDeEscritura },
        },
      },
      (request) => editarPunto(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.get<{ Querystring: FiltroDePasivos }>(
      PASIVOS,
      {
        config: { permiso: leerPasivos },
        schema: {
          summary: "Pasivos ambientales de la línea de base que el usuario puede ver (REQ-AMB-002)",
          tags: TAGS,
          querystring: filtroDePasivos,
          response: { 200: paginaDePasivos, ...erroresDeLectura },
        },
      },
      (request) => listarPasivos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{
      Body: Omit<NuevoPasivo, "fotos" | "descripcion"> & { descripcion?: string | null; fotos: FotoEnCuerpo[] };
    }>(
      PASIVOS,
      {
        config: { permiso: escribirPasivos },
        bodyLimit: LIMITE_DEL_CUERPO,
        schema: {
          summary: "Alta de un pasivo ambiental preexistente con sus fotos (REQ-AMB-002)",
          description: "Tipo de un catálogo cerrado; «otro» exige descripción. Las fotos, como en los puntos.",
          tags: TAGS,
          body: nuevoPasivo,
          response: { 201: pasivo, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarPasivo(dependencias, usuarioDe(request), {
          ...request.body,
          descripcion: request.body.descripcion ?? null,
          fotos: decodificar(request.body.fotos),
        });
        return reply.status(201).header("location", `${PASIVOS}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${PASIVOS}/:id`,
      {
        config: { permiso: leerPasivos },
        schema: {
          summary: "Un pasivo de la línea de base con sus fotos y las coordenadas POSGAR 07 de inicio y fin",
          tags: TAGS,
          params: parametroId,
          response: { 200: pasivo, ...erroresDeLectura },
        },
      },
      (request) => leerPasivo(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDePasivo }>(
      `${PASIVOS}/:id`,
      {
        config: { permiso: escribirPasivos },
        schema: {
          summary: "Edición de un pasivo de la línea de base (sin sus fotos)",
          description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDePasivo,
          response: { 200: pasivo, ...erroresDeEscritura },
        },
      },
      (request) => editarPasivo(dependencias, usuarioDe(request), request.params.id, request.body),
    );
  };
}
