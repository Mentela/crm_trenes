// Los componentes importan su hoja de estilo (`import "./boton.css"`) y el bundler de la web la junta. El paquete
// se consume desde el código fuente (sin build), así que TypeScript solo necesita saber que el import existe.
declare module "*.css";
