// Casos de uso del módulo de ambiente: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.

export * from "./accionesCorrectivas.ts";
export type { DependenciasDeLineaDeBase, Documento, DocumentoNuevo, Foto, FotoNueva } from "./comun.ts";
export type {
  ComunicacionALaAc,
  DocumentoEnviado,
  FotoDeComunicacion,
  PedidoDeEnvio,
  RespuestaALaAc,
} from "./comunicaciones.ts";
export * from "./desvios.ts";
export type { Evidencia as EvidenciaConArchivo, EvidenciaNueva } from "./evidencias.ts";
export * from "./exportacion.ts";
export * from "./gestionSocial.ts";
export * from "./incidentes.ts";
export * from "./inspecciones.ts";
export * from "./legajos.ts";
export * from "./licencias.ts";
export * from "./pasivos.ts";
export * from "./pasivosDetectados.ts";
export * from "./pedidos.ts";
export type { PedidoDePresentacion, PresentacionALaAc } from "./presentaciones.ts";
export * from "./puntos.ts";
export * from "./reloj.ts";
export * from "./remediaciones.ts";
export * from "./residuos.ts";
export * from "./sgas.ts";
export * from "./vencimientos.ts";
export * from "./versiones.ts";
