// Casos de uso del módulo de tráfico: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual.
export * from "./avisos.ts";
export * from "./circulaciones.ts";
export type { DependenciasDeTrafico, PuertoDeLaTomaDePosesion } from "./comun.ts";
export * from "./correcciones.ts";
export * from "./decisiones.ts";
export * from "./desfases.ts";
export * from "./surcos.ts";
export * from "./tomaDePosesion.ts";
