// Las pantallas del módulo importan su hoja de estilo (`import "./bien.css"`) y el bundler de la web la junta. El
// paquete se consume desde el código fuente (sin build), así que TypeScript solo necesita saber que el import existe
// (ADR 0010).
declare module "*.css";
