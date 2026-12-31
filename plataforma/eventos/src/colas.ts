// Las colas de pg-boss del despachador y lo que lleva cada trabajo: solo ids.
export const COLA_INTERNA = "eventos-internos";
export const COLA_WEBHOOKS = "eventos-webhooks";

export type TrabajoInterno = { suscriptor: string; eventoId: string };
/** `intentosPrevios`: solo al volver a encolar una entrega, los intentos que ya tenía y no cuentan para agotarla. */
export type TrabajoDeWebhook = { entregaId: string; intentosPrevios?: number };
