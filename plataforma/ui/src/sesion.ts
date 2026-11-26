// Entrada `@crm/ui/sesion` (ADR 0010): lo que conecta la sesión OIDC de la web con el cliente HTTP. Lleva el token,
// así que SOLO la importa apps/web. Las pantallas de los módulos usan `@crm/ui` (`pedir` y los contextos de lectura),
// que nunca ven el token.

export { conectarSesion, crearClienteHttp, esRutaDeLaApi, type SesionDelCliente } from "./http.ts";
