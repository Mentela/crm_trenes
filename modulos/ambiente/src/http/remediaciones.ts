// Rutas de la remediación de los pasivos a cargo del concesionario (REQ-AMB-008). Las monta `crearPluginDeAmbiente`.
// Cada ruta declara `config.permiso` (solo mira el rol, ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance
// sobre el recurso (empresa, línea y ramal) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  abrirRemediacion,
  type CambiosDeRemediacion,
  cerrarRemediacion,
  type DependenciasDeLineaDeBase,
  type DocumentoDeCierreNuevo,
  editarRemediacion,
  type FiltroDeRemediaciones,
  type FotoNueva,
  leerRemediacion,
  listarPasivosAbiertos,
  listarRemediaciones,
  type NuevaRemediacion,
  type PedidoDeCierre,
} from "../aplicacion/index.ts";
import { pasivosAbiertosEnCsv } from "../dominio/remediacion.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  cambiosDeRemediacion,
  erroresDeEscrituraDeRemediaciones as erroresDeEscritura,
  filtroDePasivosAbiertos,
  filtroDeRemediaciones,
  listadoDePasivosAbiertos,
  nuevaRemediacion,
  paginaDeRemediaciones,
  pedidoDeCierre,
  remediacion,
} from "./esquemasDeRemediaciones.ts";

const REMEDIACIONES = "/ambiente/remediaciones";
const TAGS = ["Ambiente · remediación de pasivos"];

/** Hasta 20 fotos y 5 documentos por cierre, en base64 (un tercio más que los bytes). */
const LIMITE_DEL_CUERPO = 128 * 1024 * 1024;

type FotoEnCuerpo = Omit<FotoNueva, "contenido"> & { contenido: string };
type DocumentoEnCuerpo = Omit<DocumentoDeCierreNuevo, "contenido"> & { contenido: string };
type CierreEnCuerpo = Omit<PedidoDeCierre, "fotos" | "documentos"> & {
  fotos: FotoEnCuerpo[];
  documentos?: DocumentoEnCuerpo[];
};

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

export function registrarRutasDeRemediaciones(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  const leer = { accion: "leer", recurso: "ambiente.remediacion" } as const;
  const escribir = { accion: "escribir", recurso: "ambiente.remediacion" } as const;

  app.get<{ Querystring: FiltroDeRemediaciones }>(
    REMEDIACIONES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Planes de remediación de pasivos que el usuario puede ver (REQ-AMB-008)",
        description: "Filtrados por el alcance del usuario en la consulta; `vencida=true` da los de fecha vencida.",
        tags: TAGS,
        querystring: filtroDeRemediaciones,
        response: { 200: paginaDeRemediaciones, ...erroresDeLectura },
      },
    },
    (request) => listarRemediaciones(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaRemediacion }>(
    REMEDIACIONES,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Abre el plan de remediación de un pasivo a cargo del concesionario (REQ-AMB-008)",
        description:
          "Responsable, acciones y fecha comprometida (antes de la reversión, contrato 19.5.4). El pasivo tiene que " +
          "estar clasificado a cargo del concesionario y ser de la empresa del usuario, en su alcance; uno por pasivo.",
        tags: TAGS,
        body: nuevaRemediacion,
        response: { 201: remediacion, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await abrirRemediacion(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${REMEDIACIONES}/${creada.id}`).send(creada);
    },
  );

  app.get<{ Querystring: { linea: string; corte?: string; formato?: "json" | "csv" } }>(
    `${REMEDIACIONES}/pasivos-abiertos`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pasivos abiertos a cargo del concesionario en una línea a una fecha de corte (REQ-AMB-008)",
        description:
          "Los detectados hasta el fin del día de corte, a cargo del concesionario y no remediados a esa fecha, con su " +
          "plan si ya lo tenían. Filtrados por el alcance del usuario. `formato=csv` da un CSV con una fila por pasivo.",
        tags: TAGS,
        querystring: filtroDePasivosAbiertos,
        response: { 200: listadoDePasivosAbiertos, ...erroresDeLectura },
      },
    },
    async (request, reply) => {
      const { linea, corte, formato } = request.query;
      const listado = await listarPasivosAbiertos(dependencias, usuarioDe(request), {
        linea,
        ...(corte ? { corte } : {}),
      });
      if (formato === "csv") {
        return reply
          .type("text/csv; charset=utf-8")
          .header("content-disposition", `attachment; filename="pasivos-abiertos-${linea}-${listado.corte}.csv"`)
          .send(pasivosAbiertosEnCsv(listado.corte, listado.pasivos));
      }
      return listado;
    },
  );

  app.get<{ Params: { id: string } }>(
    `${REMEDIACIONES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un plan de remediación con su pasivo y la evidencia del cierre",
        tags: TAGS,
        params: parametroId,
        response: { 200: remediacion, ...erroresDeLectura },
      },
    },
    (request) => leerRemediacion(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeRemediacion }>(
    `${REMEDIACIONES}/:id`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Edición de un plan de remediación abierto",
        description:
          "Responsable, acciones, fecha comprometida, si pide informe y el estado (planificada o en curso). La línea y " +
          "el ramal son los del pasivo; un plan remediado ya no cambia.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDeRemediacion,
        response: { 200: remediacion, ...erroresDeEscritura },
      },
    },
    (request) => editarRemediacion(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: CierreEnCuerpo }>(
    `${REMEDIACIONES}/:id/cierre`,
    {
      config: { permiso: escribir },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Cierra la remediación con su evidencia: pasa a «remediada» (REQ-AMB-008)",
        description:
          "Al menos una foto con fecha y posición de captura (EXIF o dispositivo) posterior a la detección y, si el " +
          "plan lo pide, un informe o análisis. Cada archivo queda en el almacén con su huella; el cierre es definitivo.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeCierre,
        response: { 200: remediacion, ...erroresDeEscritura },
      },
    },
    (request) => {
      const { fotos, documentos, ...resto } = request.body;
      return cerrarRemediacion(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        fotos: fotos.map((f) => ({ ...f, contenido: bytes(f.contenido) })),
        documentos: (documentos ?? []).map((d) => ({ ...d, contenido: bytes(d.contenido) })),
      });
    },
  );
}
