// Casos de uso del módulo de sucesos: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual. Los primeros son los del plan de
// respuesta ante emergencias (T1-33); el alta del suceso llega con T1-22.
export * from "./alertas.ts";
export * from "./capacitaciones.ts";
export type { Concesion, DependenciasDelPlan } from "./comun.ts";
export * from "./simulacros.ts";
export * from "./versiones.ts";
