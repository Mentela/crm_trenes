// Lo que corre el worker: los handlers de eventos (`Suscriptor` de @crm/eventos) y las tareas programadas de
// cada módulo. Cada módulo exporta los suyos y se suman acá, uno por línea:
//
//   import { suscriptores as deRegulatorio, tareas as tareasDeRegulatorio } from "@crm/regulatorio/worker";
//   export const suscriptores = [...deRegulatorio];
//
// Todavía no hay módulos (etapa 0): el worker igual despacha el outbox a las suscripciones externas (webhooks).
import type { Suscriptor } from "@crm/eventos";
import type { TareaProgramada } from "./tareas.ts";

export const suscriptores: readonly Suscriptor[] = [];

export const tareas: readonly TareaProgramada[] = [];
