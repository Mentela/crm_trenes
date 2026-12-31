// Rutas HTTP del módulo de ambiente. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeAmbiente({ db, almacen, concesion })`), y las tareas siguientes solo suman rutas acá.
// Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance
// sobre el recurso (empresa, línea y ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import {
  type CambiosDePasivo,
  type CambiosDePunto,
  congelarLineaDeBase,
  type DependenciasDeLineaDeBase,
  editarPasivo,
  editarPunto,
  exportarPasivos,
  type FiltroDePasivos,
  type FiltroDePuntos,
  type FiltroDeVersiones,
  type FotoNueva,
  leerPasivo,
  leerPunto,
  leerVersion,
  listarPasivos,
  listarPuntos,
  listarVersiones,
  type NuevoActo,
  type NuevoPasivo,
  type NuevoPunto,
  registrarActoDeLaAc,
  registrarPasivo,
  registrarPunto,
} from "../aplicacion/index.ts";
import { pasivosEnCsv } from "../dominio/exportacion.ts";
import { registrarRutasDeDocumentos } from "./documentos.ts";
import {
  AYUDA_IDEMPOTENCIA,
  cambiosDePasivo,
  cambiosDePunto,
  conClaveDeIdempotencia,
  erroresDeAltaConFotos,
  erroresDeEscritura,
  erroresDeLectura,
  exportacionDePasivos,
  filtroDeExportacion,
  filtroDePasivos,
  filtroDePuntos,
  filtroDeVersiones,
  nuevaVersion,
  nuevoActo,
  nuevoPasivo,
  nuevoPunto,
  paginaDePasivos,
  paginaDePuntos,
  paginaDeVersiones,
  parametroId,
  pasivo,
  punto,
  version,
  yaGuardado,
} from "./esquemas.ts";
import { registrarRutasDeIncidentes } from "./incidentes.ts";
import { registrarRutasDeInspecciones } from "./inspecciones.ts";
import { registrarRutasDePasivosDetectados } from "./pasivosDetectados.ts";
import { registrarRutasDePedidosYExportacion } from "./pedidos.ts";
import { registrarRutasDePresentaciones } from "./presentaciones.ts";
import { registrarRutasDeRemediaciones } from "./remediaciones.ts";
import { registrarRutasDeResiduosYGestionSocial } from "./residuos.ts";

/** Puertos que el módulo recibe de las apps: la base, el almacén de las fotos y las fechas de la concesión. */
export type DependenciasDeAmbiente = DependenciasDeLineaDeBase;

/** Hasta 20 fotos por alta, en base64 (un tercio más que los bytes). */
const LIMITE_DEL_CUERPO = 96 * 1024 * 1024;

const PUNTOS = "/ambiente/linea-de-base/puntos";
const PASIVOS = "/ambiente/linea-de-base/pasivos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const TAGS = ["Ambiente · línea de base"];

type FotoEnCuerpo = Omit<FotoNueva, "contenido"> & { contenido: string };

const decodificar = (fotos: readonly FotoEnCuerpo[]): FotoNueva[] =>
  fotos.map((f) => ({ ...f, contenido: new Uint8Array(Buffer.from(f.contenido, "base64")) }));

/** La `Idempotency-Key`, que el esquema de la ruta ya validó. La cola del teléfono manda la misma en cada reintento. */
const enviadoCon = ({ headers }: Pick<FastifyRequest, "headers">) => ({
  claveDeIdempotencia: headers["idempotency-key"] as string | undefined,
});

export function crearPluginDeAmbiente(dependencias: DependenciasDeAmbiente): FastifyPluginAsync {
  return async function ambiente(app) {
    const leerPuntos = { accion: "leer", recurso: "ambiente.punto-linea-base" } as const;
    const escribirPuntos = { accion: "escribir", recurso: "ambiente.punto-linea-base" } as const;
    const leerPasivos = { accion: "leer", recurso: "ambiente.pasivo-linea-base" } as const;
    const escribirPasivos = { accion: "escribir", recurso: "ambiente.pasivo-linea-base" } as const;
    const leerVersiones = { accion: "leer", recurso: "ambiente.version-linea-base" } as const;
    const escribirVersiones = { accion: "escribir", recurso: "ambiente.version-linea-base" } as const;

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
            "del dispositivo, nunca de la carga; una foto tomada en la TdP o después se rechaza. " +
            AYUDA_IDEMPOTENCIA,
          tags: TAGS,
          headers: conClaveDeIdempotencia,
          body: nuevoPunto,
          response: { 201: punto, 204: yaGuardado, ...erroresDeAltaConFotos },
        },
      },
      async (request, reply) => {
        const creado = await registrarPunto(
          dependencias,
          usuarioDe(request),
          {
            ...request.body,
            fotos: decodificar(request.body.fotos),
          },
          enviadoCon(request),
        );
        if (!creado) return reply.status(204).send(null);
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
          description:
            "Tipo de un catálogo cerrado; «otro» exige descripción. Las fotos, como en los puntos. " +
            AYUDA_IDEMPOTENCIA,
          tags: TAGS,
          headers: conClaveDeIdempotencia,
          body: nuevoPasivo,
          response: { 201: pasivo, 204: yaGuardado, ...erroresDeAltaConFotos },
        },
      },
      async (request, reply) => {
        const creado = await registrarPasivo(
          dependencias,
          usuarioDe(request),
          {
            ...request.body,
            descripcion: request.body.descripcion ?? null,
            fotos: decodificar(request.body.fotos),
          },
          enviadoCon(request),
        );
        if (!creado) return reply.status(204).send(null);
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

    app.get<{ Querystring: { linea: string; ramal?: string; formato?: "json" | "csv" } }>(
      `${PASIVOS}/exportacion`,
      {
        config: { permiso: leerPasivos },
        schema: {
          summary: "Exportación de los pasivos de la línea de base por línea y ramal, con fotos y coordenadas",
          description:
            "REQ-AMB-002. `formato=csv` devuelve un CSV (text/csv) con una fila por foto: el pasivo, las coordenadas " +
            "WGS84 y POSGAR 07 de inicio y fin y la foto con su huella, clave, versión, hora y posición de captura.",
          tags: TAGS,
          querystring: filtroDeExportacion,
          response: { 200: exportacionDePasivos, ...erroresDeLectura },
        },
      },
      async (request, reply) => {
        const { linea, ramal, formato } = request.query;
        const pasivos = await exportarPasivos(dependencias, usuarioDe(request), {
          linea,
          ...(ramal ? { ramal } : {}),
        });
        if (formato === "csv") {
          const nombre = `pasivos-linea-de-base-${linea}${ramal ? `-${ramal}` : ""}.csv`;
          return reply
            .type("text/csv; charset=utf-8")
            .header("content-disposition", `attachment; filename="${nombre}"`)
            .send(pasivosEnCsv(pasivos));
        }
        const generadaEn = (dependencias.reloj?.ahora() ?? new Date()).toISOString();
        return { linea, ramal: ramal ?? null, generadaEn, pasivos };
      },
    );

    app.get<{ Querystring: FiltroDeVersiones }>(
      VERSIONES,
      {
        config: { permiso: leerVersiones },
        schema: {
          summary: "Versiones congeladas de la línea de base que el usuario puede ver (REQ-AMB-003)",
          tags: TAGS,
          querystring: filtroDeVersiones,
          response: { 200: paginaDeVersiones, ...erroresDeLectura },
        },
      },
      (request) => listarVersiones(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: { linea: string } }>(
      VERSIONES,
      {
        config: { permiso: escribirVersiones },
        schema: {
          summary: "Congela la línea de base de una línea con la huella de su contenido (REQ-AMB-003)",
          description:
            "La empresa es la del usuario autenticado y la línea tiene que estar en su alcance (toda la línea: un " +
            "usuario restringido a algunos ramales no congela). Si nada cambió desde la última versión, devuelve esa " +
            "con 200; si cambió, crea la siguiente con 201 y la anterior queda como estaba.",
          tags: TAGS,
          body: nuevaVersion,
          response: { 200: version, 201: version, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const { version: congelada, nueva } = await congelarLineaDeBase(dependencias, usuarioDe(request), request.body);
        return reply
          .status(nueva ? 201 : 200)
          .header("location", `${VERSIONES}/${congelada.id}`)
          .send(congelada);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${VERSIONES}/:id`,
      {
        config: { permiso: leerVersiones },
        schema: {
          summary: "Una versión de la línea de base con su contenido congelado y el acto de la AC",
          tags: TAGS,
          params: parametroId,
          response: { 200: version, ...erroresDeLectura },
        },
      },
      (request) => leerVersion(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string }; Body: NuevoActo }>(
      `${VERSIONES}/:id/acto-de-la-ac`,
      {
        config: { permiso: escribirVersiones },
        schema: {
          summary: "Registra el acto de la AC que aprueba u observa la versión (REQ-AMB-003)",
          description:
            "Solo así la versión pasa a «aprobada» u «observada», con la fecha del acto (no anterior al congelamiento " +
            "ni a la presentación, ni futura). Solo sobre una versión presentada a la AC por el CRM (409 " +
            "`version-sin-presentar`). Una vez por versión: una observada se corrige con una versión nueva.",
          tags: TAGS,
          params: parametroId,
          body: nuevoActo,
          response: { 200: version, ...erroresDeEscritura },
        },
      },
      (request) => registrarActoDeLaAc(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    // SGAS, licencias y permisos, y legajos ambientales de terceros (T1-48).
    registrarRutasDeDocumentos(app, dependencias);
    // Pasivos detectados después de la TdP y su clasificación contra la línea de base aprobada (T1-49).
    registrarRutasDePasivosDetectados(app, dependencias);
    // Remediación de los pasivos a cargo del concesionario, con su cierre y el listado de abiertos (T1-50).
    registrarRutasDeRemediaciones(app, dependencias);
    // Inspecciones y monitoreo, desvíos y acciones correctivas con verificación de eficacia (T1-51).
    registrarRutasDeInspecciones(app, dependencias);
    // Incidentes ambientales que nacen de los sucesos: evaluación, contención, aviso del derrame y cierre (T1-52).
    registrarRutasDeIncidentes(app, dependencias);
    // Retiros de residuos hasta su disposición final y gestión social: reuniones, convenios, permisos y reclamos (T1-53).
    registrarRutasDeResiduosYGestionSocial(app, dependencias);
    // Pedidos de información de la AC con su reloj y exportación de los antecedentes con sus huellas (T1-54).
    registrarRutasDePedidosYExportacion(app, dependencias);
    // Presentación a la AC con fecha y constancia de la línea de base y del SGAS (T1-78).
    registrarRutasDePresentaciones(app, dependencias);
  };
}
