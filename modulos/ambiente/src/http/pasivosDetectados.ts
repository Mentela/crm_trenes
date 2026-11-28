// Rutas de los pasivos ambientales detectados después de la TdP y su clasificación contra la línea de base aprobada
// (REQ-AMB-006 y REQ-AMB-007). Las monta `crearPluginDeAmbiente`. Cada ruta declara `config.permiso` (solo mira el rol,
// ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso (empresa, línea y ramal).
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  type CambiosDePasivoDetectado,
  clasificarPasivoDetectado,
  comunicarPasivoALaAc,
  type DependenciasDeLineaDeBase,
  editarPasivoDetectado,
  type FiltroDePasivosDetectados,
  leerPasivoDetectado,
  listarPasivosDetectados,
  type NuevoPasivoDetectado,
  type PedidoDeClasificacion,
  type PedidoDeEnvio,
  registrarPasivoDetectado,
} from "../aplicacion/index.ts";
import { toleranciaValida } from "../dominio/pasivosDetectados.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import { nuevaComunicacion } from "./esquemasDeComunicaciones.ts";
import {
  cambiosDePasivoDetectado,
  erroresDeEscrituraDePasivosDetectados as erroresDeEscritura,
  filtroDePasivosDetectados,
  nuevoPasivoDetectado,
  paginaDePasivosDetectados,
  pasivoDetectado,
  pedidoDeClasificacion,
} from "./esquemasDePasivosDetectados.ts";

const PASIVOS_DETECTADOS = "/ambiente/pasivos-detectados";

/** Hasta 20 fotos de la comunicación en base64 (un tercio más que los bytes); el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 96 * 1024 * 1024;

type ComunicacionEnCuerpo = PedidoDeEnvio & { fotos?: { tipo: string; contenido: string }[] };
const TAGS = ["Ambiente · pasivos detectados"];

export function registrarRutasDePasivosDetectados(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  // Una tolerancia mal configurada se rechaza al montar el plugin, no en la primera lectura.
  toleranciaValida(dependencias.toleranciaDeCoincidenciaKm);
  const leer = { accion: "leer", recurso: "ambiente.pasivo-detectado" } as const;
  const escribir = { accion: "escribir", recurso: "ambiente.pasivo-detectado" } as const;

  app.get<{ Querystring: FiltroDePasivosDetectados }>(
    PASIVOS_DETECTADOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pasivos detectados después de la TdP que el usuario puede ver (REQ-AMB-006)",
        description:
          "Filtrados por el alcance del usuario en la consulta; `clasificacion=sin_clasificar` da los pendientes.",
        tags: TAGS,
        querystring: filtroDePasivosDetectados,
        response: { 200: paginaDePasivosDetectados, ...erroresDeLectura },
      },
    },
    (request) => listarPasivosDetectados(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoPasivoDetectado }>(
    PASIVOS_DETECTADOS,
    {
      config: { permiso: escribir },
      schema: {
        summary:
          "Alta de un pasivo detectado después de la TdP, con las coincidencias de la línea de base (REQ-AMB-006)",
        description:
          "La empresa es la del usuario autenticado y la línea y el ramal tienen que estar en su alcance. Devuelve los " +
          "pasivos de la línea de base aprobada del mismo ramal dentro de la tolerancia, para clasificarlo.",
        tags: TAGS,
        body: nuevoPasivoDetectado,
        response: { 201: pasivoDetectado, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarPasivoDetectado(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${PASIVOS_DETECTADOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${PASIVOS_DETECTADOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un pasivo detectado con su clasificación, su reloj y las coincidencias de la línea de base aprobada",
        tags: TAGS,
        params: parametroId,
        response: { 200: pasivoDetectado, ...erroresDeLectura },
      },
    },
    (request) => leerPasivoDetectado(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDePasivoDetectado }>(
    `${PASIVOS_DETECTADOS}/:id`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Edición de un pasivo detectado (no de su clasificación)",
        description:
          "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance. Un pasivo incluido " +
          "en la línea de base no cambia de línea ni de ramal.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDePasivoDetectado,
        response: { 200: pasivoDetectado, ...erroresDeEscritura },
      },
    },
    (request) => editarPasivoDetectado(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: PedidoDeClasificacion }>(
    `${PASIVOS_DETECTADOS}/:id/clasificacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Clasifica un pasivo detectado contra la línea de base aprobada (REQ-AMB-006 y REQ-AMB-007)",
        description:
          "Una de tres, con fundamento, y queda en la auditoría. «Incluido en la línea de base» exige una versión " +
          "aprobada y el pasivo vinculado del mismo ramal; «preexistente no conocido» abre el reloj del aviso a la AC " +
          "(20 días hábiles desde la detección). Con la versión vigente se puede reclasificar.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeClasificacion,
        response: { 200: pasivoDetectado, ...erroresDeEscritura },
      },
    },
    (request) => clasificarPasivoDetectado(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: ComunicacionEnCuerpo }>(
    `${PASIVOS_DETECTADOS}/:id/comunicacion`,
    {
      config: { permiso: escribir },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Comunica a la AC el pasivo preexistente no conocido con hora y constancia (REQ-AMB-007)",
        description:
          "Registra cuándo salió, por qué medio y con qué constancia (número de nota o expediente), y fija la huella " +
          "del texto, la de cada foto (al almacén con bloqueo) y la del conjunto. Cumple el reloj de 20 días hábiles: " +
          "enviada después del vencimiento queda «cumplido tarde» y el pasivo, «eximición en riesgo». Una vez por " +
          "pasivo (409 si ya salió o si no es preexistente no conocido); después no cambian la detección ni la clase.",
        tags: TAGS,
        params: parametroId,
        body: nuevaComunicacion,
        response: { 200: pasivoDetectado, ...erroresDeEscritura },
      },
    },
    (request) => {
      const { fotos, ...resto } = request.body;
      return comunicarPasivoALaAc(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        fotos: (fotos ?? []).map((f) => ({
          tipo: f.tipo,
          contenido: new Uint8Array(Buffer.from(f.contenido, "base64")),
        })),
      });
    },
  );
}
