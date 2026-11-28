// Casos de uso del módulo de sucesos: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual: el alta y la edición del suceso
// (T1-22), los del expediente (T1-24), los pedidos de informe y el paso a nivel (T1-25) y los del plan de respuesta ante emergencias (T1-33).
export * from "./alertas.ts";
export * from "./capacitaciones.ts";
export type { Concesion, DependenciasDelPlan } from "./comun.ts";
export * from "./expediente.ts";
export * from "./pasoANivel.ts";
export * from "./pedidosDeInforme.ts";
export * from "./simulacros.ts";
export * from "./sucesos.ts";
export * from "./versiones.ts";
