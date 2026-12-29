// Casos de uso del módulo de bienes: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.
export type { DatosDeBien, EntradaDeBien } from "../dominio/bienes.ts";
export * from "./actaDelInventario.ts";
export * from "./anexos.ts";
export * from "./bienes.ts";
export * from "./capa.ts";
export * from "./cierreDeFotos.ts";
export * from "./cierreDePdf.ts";
export * from "./conciliacionDeFotos.ts";
export * from "./conciliacionDePdfsDelActa.ts";
export * from "./constatacionDelReclamo.ts";
export * from "./descargaDeLosPdf.ts";
export * from "./fotos.ts";
export * from "./informeConjunto.ts";
export * from "./informesConjuntos.ts";
export * from "./intencionesDePdfDelActa.ts";
export * from "./inventarioInicial.ts";
export * from "./limiteDeCargasDeFotos.ts";
export * from "./observaciones.ts";
export * from "./ocupaciones.ts";
export * from "./pedidosDeCongelamiento.ts";
export * from "./reclamos.ts";
export * from "./relevamientos.ts";
export * from "./topeDeVerificacion.ts";
