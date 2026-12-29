// Casos de uso del módulo de sucesos: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual: el alta y la edición del suceso
// (T1-22), los del expediente (T1-24), los pedidos de informe y el paso a nivel (T1-25), los del plan de respuesta ante emergencias (T1-33)
// y los avisos, la difusión validada, el hecho relevante, los contactos y recursos de emergencia y las alertas de los
// relojes de 24 h (T1-27), el inicio de los trabajos y la normalización (T1-28), y las evidencias, la verificación del expediente y las
// personas del suceso (T1-29), el informe de investigación, las medidas correctivas y el cierre del suceso (T1-30), y los
// daños de terceros con la planilla /04 y la reconstrucción y los arrollamientos (T1-31), y los convenios con el
// operador de pasajeros, las demandas con su aviso y la estadística por convenio (T1-32), y el tablero de seguimiento y el
// estado de situación de una línea (T1-34), y los indicadores, la recurrencia y la exposición de referencia (T1-35), y
// el contenido del parte diario y del registro semestral con sus alertas de remisión (T1-36), y las comunicaciones con
// constancia del hecho relevante, del arrollamiento y del informe a pasajeros (T1-73), y la exportación del expediente
// para una autoridad y del módulo completo con sus huellas (T1-75), y la emisión del parte diario y del registro
// semestral con su envío a la CNRT y la validación de un envío retroactivo (T1-72), y la revisión de los sucesos
// registrados antes de cargar la red (T1-442).
export * from "./alertas.ts";
export * from "./alertasDeRelojes.ts";
export * from "./alertasDeRemision.ts";
export * from "./arrollamientos.ts";
export * from "./avisos.ts";
export * from "./capacitaciones.ts";
export type { Concesion, DependenciasDelPlan } from "./comun.ts";
export * from "./comunicaciones.ts";
export * from "./conciliacionDeCargasDeEvidencia.ts";
export * from "./convenios.ts";
export * from "./danos.ts";
export * from "./datosReservados.ts";
export * from "./documentosALaCnrt.ts";
export * from "./emergencias.ts";
export { subidaFallida } from "./errorDelAlmacen.ts";
export * from "./evidencias.ts";
export * from "./expediente.ts";
export * from "./exportacion.ts";
export * from "./hechoRelevante.ts";
export * from "./indicadores.ts";
export * from "./investigacion.ts";
export * from "./medidas.ts";
export * from "./normalizacion.ts";
export * from "./parteYRegistro.ts";
export * from "./pasoANivel.ts";
export * from "./pedidosDeInforme.ts";
export * from "./personas.ts";
export * from "./revisionDeUbicaciones.ts";
export * from "./simulacros.ts";
export * from "./sucesos.ts";
export * from "./tablero.ts";
export * from "./versiones.ts";
