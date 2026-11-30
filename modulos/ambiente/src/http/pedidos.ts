// Rutas de los pedidos de información de la AC con su reloj y los documentos de la respuesta (REQ-AMB-017), y de la
// exportación de los antecedentes ambientales con sus huellas (REQ-AMB-021). Las monta `crearPluginDeAmbiente`. Cada
// ruta declara `config.permiso` (solo mira el rol, ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el
// recurso y es la única que escribe.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ARCHIVO_DE_MANIFIESTO } from "@crm/db";
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  agregarDocumentoAlPedido,
  type CambiosDePedido,
  type DependenciasDeLineaDeBase,
  editarPedido,
  exportarAntecedentes,
  type FiltroDePedidos,
  leerPedido,
  listarPedidos,
  type NuevoDocumentoDePedido,
  type NuevoPedido,
  type PedidoDeEnvio,
  registrarPedido,
  responderPedido,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import { nuevaRespuesta } from "./esquemasDeComunicaciones.ts";
import {
  cambiosDePedido,
  erroresDeEscrituraDePedidos as erroresDeEscritura,
  exportacionAmbiental,
  filtroDeExportacionAmbiental,
  filtroDePedidos,
  nuevoDocumentoDePedido,
  nuevoPedido,
  paginaDePedidos,
  pedido,
} from "./esquemasDePedidos.ts";

/** Un documento en base64 (un tercio más que los bytes); el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 64 * 1024 * 1024;

const PEDIDOS = "/ambiente/pedidos-de-informacion";
const EXPORTACION = "/ambiente/exportacion";
const TAGS_PEDIDOS = ["Ambiente · pedidos de información"];
const TAGS_EXPORTACION = ["Ambiente · exportación"];

type DocumentoEnCuerpo = Omit<NuevoDocumentoDePedido, "documento"> & {
  documento?: { tipo: string; contenido: string };
};

export function registrarRutasDePedidosYExportacion(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase) {
  const leerPedidos = { accion: "leer", recurso: "ambiente.pedido-informacion" } as const;
  const escribirPedidos = { accion: "escribir", recurso: "ambiente.pedido-informacion" } as const;

  app.get<{ Querystring: FiltroDePedidos }>(
    PEDIDOS,
    {
      config: { permiso: leerPedidos },
      schema: {
        summary: "Pedidos de información de la AC que el usuario puede ver, con su reloj (REQ-AMB-017)",
        tags: TAGS_PEDIDOS,
        querystring: filtroDePedidos,
        response: { 200: paginaDePedidos, ...erroresDeLectura },
      },
    },
    (request) => listarPedidos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoPedido }>(
    PEDIDOS,
    {
      config: { permiso: escribirPedidos },
      schema: {
        summary: "Registra un pedido de información de la AC con su plazo y abre su reloj (REQ-AMB-017)",
        description:
          "La empresa es la del usuario autenticado; la línea y el ramal, si los hay, tienen que estar en su alcance. " +
          "El vencimiento se calcula desde la recepción: al final del último día del plazo, hora argentina.",
        tags: TAGS_PEDIDOS,
        body: nuevoPedido,
        response: { 201: pedido, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarPedido(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${PEDIDOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${PEDIDOS}/:id`,
    {
      config: { permiso: leerPedidos },
      schema: {
        summary: "Un pedido de información con su reloj y los documentos de la respuesta",
        tags: TAGS_PEDIDOS,
        params: parametroId,
        response: { 200: pedido, ...erroresDeLectura },
      },
    },
    (request) => leerPedido(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDePedido }>(
    `${PEDIDOS}/:id`,
    {
      config: { permiso: escribirPedidos },
      schema: {
        summary: "Corrige un pedido de información; si cambian la recepción o el plazo, recalcula el vencimiento",
        description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
        tags: TAGS_PEDIDOS,
        params: parametroId,
        body: cambiosDePedido,
        response: { 200: pedido, ...erroresDeEscritura },
      },
    },
    (request) => editarPedido(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: DocumentoEnCuerpo }>(
    `${PEDIDOS}/:id/documentos`,
    {
      config: { permiso: escribirPedidos },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Agrega a la respuesta un documento del módulo o uno subido, con su huella (REQ-AMB-017)",
        description:
          "`origen: subido` con `clase` y `documento` (PDF o imagen en base64); `foto_linea_base`, `registro_social` " +
          "o `licencia` con `origenId`: el registro tiene que ser de la empresa del pedido y estar en el alcance del " +
          "usuario. Vinculado, el documento no cambia ni se quita.",
        tags: TAGS_PEDIDOS,
        params: parametroId,
        body: nuevoDocumentoDePedido,
        response: { 201: pedido, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const { documento, ...resto } = request.body;
      const actualizado = await agregarDocumentoAlPedido(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        ...(documento
          ? {
              documento: {
                tipo: documento.tipo,
                contenido: new Uint8Array(Buffer.from(documento.contenido, "base64")),
              },
            }
          : {}),
      });
      return reply.status(201).send(actualizado);
    },
  );

  app.post<{ Params: { id: string }; Body: PedidoDeEnvio }>(
    `${PEDIDOS}/:id/respuesta`,
    {
      config: { permiso: escribirPedidos },
      schema: {
        summary: "Envía a la AC la respuesta al pedido con hora y constancia (REQ-AMB-017)",
        description:
          "Registra cuándo salió, por qué medio y con qué constancia (número de nota o expediente), con la huella del " +
          "texto, la de cada documento vinculado y la del conjunto. Cumple el reloj (`cumplido` o `cumplido_tarde`) y " +
          "cierra la respuesta: después no se vinculan ni reemplazan documentos, ni cambian la recepción ni el plazo. " +
          "Una vez por pedido (409) y con al menos un documento (422).",
        tags: TAGS_PEDIDOS,
        params: parametroId,
        body: nuevaRespuesta,
        response: { 200: pedido, ...erroresDeEscritura },
      },
    },
    (request) => responderPedido(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: { formato?: "csv" | "json" } }>(
    EXPORTACION,
    {
      config: { permiso: { accion: "leer", recurso: "ambiente.exportacion" } },
      schema: {
        summary: "Exporta los antecedentes ambientales en formato abierto con sus huellas verificables (REQ-AMB-021)",
        description:
          "Un archivo CSV o JSON por tabla (línea de base con sus fotos, versiones, SGAS, licencias, legajos, pasivos, " +
          "remediaciones, inspecciones, desvíos, incidentes, residuos, gestión social y pedidos de la AC) y " +
          "`manifiesto.json` con la huella SHA-256 de cada archivo. Solo lo que está en el alcance del usuario, sin " +
          "datos personales reservados; queda auditada.",
        tags: TAGS_EXPORTACION,
        querystring: filtroDeExportacionAmbiental,
        response: { 200: exportacionAmbiental, ...erroresDeLectura },
      },
    },
    async (request) => {
      const destino = await mkdtemp(path.join(tmpdir(), "crm-ambiente-"));
      try {
        const manifiesto = await exportarAntecedentes(dependencias, usuarioDe(request), {
          destino,
          formato: request.query.formato ?? "csv",
        });
        const nombres = [...manifiesto.tablas.map((t) => t.archivo), ARCHIVO_DE_MANIFIESTO];
        const archivos = await Promise.all(
          nombres.map(async (archivo) => ({ archivo, contenido: await readFile(path.join(destino, archivo), "utf8") })),
        );
        const generadaEn = (dependencias.reloj?.ahora() ?? new Date()).toISOString();
        return { generadaEn, manifiesto, archivos };
      } finally {
        await rm(destino, { recursive: true, force: true });
      }
    },
  );
}
