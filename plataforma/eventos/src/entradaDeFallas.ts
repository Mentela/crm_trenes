// La entrada `@crm/eventos/fallas` (T1-549): lo que necesita otro proceso con colas de pg-boss, como el worker, para que
// el mensaje de un error no quede en la base ni los bytes de una respuesta en el log (Ley 25.326, art. 4). Es el mismo
// código que usa el despachador. Va aparte del índice del paquete, que no lo suma.
export { sinBytes } from "./errorParaElLog.ts";
export { codigoSeguro, FallaDeTrabajo, registrarFalla } from "./fallas.ts";
