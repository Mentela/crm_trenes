// Casos de uso del módulo de peaje: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.
export type { DatosDeValor } from "../dominio/peajeMaximo.ts";
export * from "./peajeMaximo.ts";
