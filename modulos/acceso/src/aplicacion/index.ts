// Casos de uso del módulo de acceso abierto: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.
export * from "./aptitud.ts";
export type { Concesion, DependenciasDeAcceso } from "./comun.ts";
export * from "./convenios.ts";
export * from "./criterios.ts";
export * from "./evidencias.ts";
export * from "./materialRodante.ts";
export * from "./operadores.ts";
export * from "./solicitudes.ts";
export * from "./versiones.ts";
