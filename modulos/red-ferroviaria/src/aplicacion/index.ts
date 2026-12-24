// Casos de uso del módulo de red ferroviaria: toda escritura pasa por acá, en una transacción que también audita
// (`auditar` de @crm/auditoria) y publica el evento en el outbox (`publicar` de @crm/eventos), con los eventos y sus
// formas del SPEC.md. Los usan las rutas HTTP, el worker y los agentes por igual. Las lecturas de la red a una fecha
// (`redALaFecha.ts`) reciben el ejecutor del llamador y la fecha explícita.
export { activosALaFecha, registrarActivo, tableroDeLaCarga } from "./activos.ts";
export {
  importarActivosLineales,
  type ResultadoDeActivosLineales,
  superestructuraSinDato,
} from "./activosLineales.ts";
export { importarCoordenadasDelAnexo2, type ResultadoDelAnexo2 } from "./anexo2.ts";
export { importarAnexoIII, type ResultadoDelAnexoIII } from "./anexoIII.ts";
export {
  asignarAutoridadVialDePaso,
  autoridadesVialesALaFecha,
  reclamoPorAutoridadVial,
  registrarSenalColocada,
  versionesDeAutoridadVial,
} from "./autoridadVial.ts";
export { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
export {
  atributosALaFecha,
  brechaDeClaseDeVia,
  cambiarClaseDeVia,
  huecosDeCapasALaFecha,
  registrarSegmentoDeCapa,
  segmentosDeCapaALaFecha,
  versionesDelSegmento,
} from "./capas.ts";
export {
  BAJA_POR_CIERRE_DE_CRUCE,
  bajaPorCierreDeCruce,
  type MensajeRechazado,
  type MotivoDeRechazo,
  mensajesRechazados,
  type ResultadoDelCierre,
} from "./cierreDeCruce.ts";
export {
  cambiarCondicionLegalDePasoANivel,
  condicionesLegalesALaFecha,
  historiaLegalDelPasoANivel,
  pasosNoAutorizadosExpuestos,
  registrarAccionLegalDePaso,
} from "./condicionLegal.ts";
export {
  conformidadesDelInformeInicial,
  type DependenciasDeConformidad,
  huellaDeLasCorrecciones,
  type PedidoDeConformidad,
  registrarConformidadDeCorrecciones,
} from "./conformidades.ts";
export { completarDatosFijosDePasoANivel, datosFijosCompletadosDelPasoANivel } from "./datosFijosDePaso.ts";
export {
  afectarTramo,
  type DatosDeAfectacion,
  desafectarTramo,
  kmConcesionadosALaFecha,
  type PedidoALaFecha,
  pedidosDeDesafectacion,
  pedirDesafectacion,
  responderPedidoDeDesafectacion,
} from "./desafectacion.ts";
export { darDeBajaDesvioParticular, desviosParticularesHabilitados, registrarDesvioParticular } from "./desvios.ts";
export {
  type CapaDeLaConcesion,
  type ControlDeCalibracion,
  calibracionContraEstaciones,
  capaDeLaConcesion,
  registrarEjeDeRamal,
} from "./eje.ts";
export {
  cerrarInformeInicial,
  compararConElInventarioDeInicio,
  discrepanciasDelInformeInicial,
  elementosDeLaRedALaFecha,
  inventarioDeInicio,
  registrarActaDeTdP,
  registrarDiscrepancia,
} from "./inventarioDeInicio.ts";
export { huecosDeJurisdiccion, jurisdiccionesALaFecha, registrarJurisdiccion } from "./jurisdicciones.ts";
export { limitesALaFecha, registrarLimite } from "./limites.ts";
export { type DatosDeImportacion, importarListadoDeRamales, type ResultadoDeImportacion } from "./listados.ts";
export {
  calificacionesDeObraDeArte,
  calificarObraDeArte,
  importarObrasDeArte,
  obrasDeArteALaFecha,
  obrasDeArteCercanas,
  obrasDeArteParaRelevar,
  type ResultadoDeObrasDeArte,
} from "./obrasDeArte.ts";
export {
  cambiarAtributosDePasoANivel,
  importarPasosANivel,
  pasosANivelALaFecha,
  pasosANivelCercanos,
  pasosANivelCercanosDeVarias,
  pasosANivelSinDato,
  type ResultadoDePasosANivel,
  versionesDelPasoANivel,
} from "./pasosANivel.ts";
export { cambiarProgresivas } from "./progresivas.ts";
export { estacionesCercanas, puntosALaFecha, registrarPunto } from "./puntos.ts";
export { traducirUbicacion, tramosALaFecha, type UbicacionTraducida, versionesDelTramo } from "./redALaFecha.ts";
export { tramosOperativosALaFecha } from "./redOperativa.ts";
export { type ContextoDeEscritura, registrarTramo } from "./tramos.ts";
export {
  cambiarLimitesDeZona,
  cerrarCargaDeZonas,
  kmSinZonaALaFecha,
  registrarZona,
  versionesDeZona,
  zonasALaFecha,
} from "./zonas.ts";
