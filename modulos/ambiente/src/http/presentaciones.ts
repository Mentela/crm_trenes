// Rutas de la presentación a la AC con fecha y constancia de la línea de base (REQ-AMB-003) y del SGAS (REQ-AMB-004).
// Usan el permiso de escritura de cada versión (ADR 0004: solo mira el rol); el alcance sobre el recurso lo aplica
// `../aplicacion/`.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import { type DependenciasDeLineaDeBase, presentarVersion, presentarVersionDelSgas } from "../aplicacion/index.ts";
import type { PedidoDePresentacion } from "../aplicacion/presentaciones.ts";
import { parametroId, version } from "./esquemas.ts";
import { erroresDeEscrituraDeDocumentos, versionDelSgas } from "./esquemasDeDocumentos.ts";
import { nuevaPresentacion } from "./esquemasDePresentaciones.ts";

/** El acuse de recibo en base64 (un tercio más que los bytes); el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 64 * 1024 * 1024;

type PresentacionEnCuerpo = Omit<PedidoDePresentacion, "documento"> & {
  documento?: { tipo: string; contenido: string } | null;
};

const pedidoDe = ({ documento, ...resto }: PresentacionEnCuerpo): PedidoDePresentacion => ({
  ...resto,
  documento: documento
    ? { tipo: documento.tipo, contenido: new Uint8Array(Buffer.from(documento.contenido, "base64")) }
    : null,
});

const DESCRIPCION =
  "Registra cuándo se entregó a la AC, por qué medio y con qué constancia (número de nota o expediente), y fija la " +
  "huella de lo presentado; el acuse de recibo, si se adjunta, va al almacén con su huella. Una vez por versión, la " +
  "última (409 si ya se presentó o hay una posterior). Con la presentación se cumple el reloj de la TdP.";

export function registrarRutasDePresentaciones(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  app.post<{ Params: { id: string }; Body: PresentacionEnCuerpo }>(
    "/ambiente/linea-de-base/versiones/:id/presentacion",
    {
      config: { permiso: { accion: "escribir", recurso: "ambiente.version-linea-base" } },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Presenta a la AC una versión congelada de la línea de base con fecha y constancia (REQ-AMB-003)",
        description: `${DESCRIPCION} La versión pasa a «presentada»; sobre una que la AC ya resolvió, 409.`,
        tags: ["Ambiente · línea de base"],
        params: parametroId,
        body: nuevaPresentacion,
        response: { 200: version, ...erroresDeEscrituraDeDocumentos },
      },
    },
    (request) => presentarVersion(dependencias, usuarioDe(request), request.params.id, pedidoDe(request.body)),
  );

  app.post<{ Params: { id: string }; Body: PresentacionEnCuerpo }>(
    "/ambiente/sgas/versiones/:id/presentacion",
    {
      config: { permiso: { accion: "escribir", recurso: "ambiente.sgas" } },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Presenta a la AC una versión del SGAS con fecha y constancia (REQ-AMB-004)",
        description: DESCRIPCION,
        tags: ["Ambiente · documentos con vencimiento"],
        params: parametroId,
        body: nuevaPresentacion,
        response: { 200: versionDelSgas, ...erroresDeEscrituraDeDocumentos },
      },
    },
    (request) => presentarVersionDelSgas(dependencias, usuarioDe(request), request.params.id, pedidoDe(request.body)),
  );
}
