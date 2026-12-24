// Casos de uso del módulo STC: toda escritura pasa por acá, en una transacción que también audita (`auditar` de
// @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus formas del
// SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.
export * from "./arranque.ts";
export * from "./avisos.ts";
export * from "./avisosDeLinea.ts";
export type { DependenciasDeStc } from "./comun.ts";
export { type AvisoDeStc, type FiltroDeAvisos, listarAvisos, type TipoDeAviso } from "./lecturaDeAvisos.ts";
export {
  type CambiosDeRenovacion,
  editarRenovacion,
  type NuevaRenovacion,
  type Renovacion,
  registrarRenovacion,
} from "./renovaciones.ts";
export {
  type CambiosDeSistema,
  editarSistema,
  type FiltroDeSistemas,
  leerSistema,
  listarSistemas,
  type NuevoSistema,
  registrarSistema,
  type SistemaConectado,
} from "./sistemas.ts";
