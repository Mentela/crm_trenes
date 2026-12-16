// Entrada pública de @crm/ui (ADR 0010): lo que usan las pantallas de los módulos. Estilo, componentes del design
// system «Informe de gestión», lógica pura de presentación, `pedir` y los contextos de lectura (sesión y alcance).
// Nada de acá expone el token: conectar la sesión y crear el cliente HTTP es de `@crm/ui/sesion` (solo apps/web).

// Los tokens y la base del documento: importar cualquier cosa de @crm/ui deja el sistema cargado.
import "./estilo/tokens.css";
import "./estilo/base.css";

export {
  type AlcanceElegido,
  type AlcancePermitido,
  type Ambito,
  type CatalogoDeRamales,
  type EstadoDeRamales,
  estadoDeRamales,
  filtrarOpciones,
  LINEAS,
  type Linea,
  type OpcionDeAlcance,
  type OpcionesDeAlcance,
  opcionesDeAlcance,
  opcionVigente,
  type RamalDelCatalogo,
  SIN_ALCANCE,
  SIN_RESTRICCION,
  textoDeMiga,
} from "./alcance/alcance.ts";
export { ProveedorAlcance, useAlcance, type ValorDeAlcance } from "./alcance/contexto.tsx";
export { Avisos } from "./avisos/Avisos.tsx";
export {
  type Aviso,
  avisar,
  cerrarAviso,
  DURACION_DE_AVISO,
  limpiarAvisos,
  MAXIMO_DE_AVISOS,
  type NuevoAviso,
  type TonoDeAviso,
  useAvisos,
} from "./avisos/avisos.ts";
export { Boton, clasesDeBoton, type TamanoBoton, type VarianteBoton } from "./componentes/Boton.tsx";
export { Campo } from "./componentes/Campo.tsx";
export { Cargando } from "./componentes/Cargando.tsx";
export { type AnchoDeEsqueleto, Esqueleto, type FormaDeEsqueleto } from "./componentes/Esqueleto.tsx";
export { EstadoError } from "./componentes/EstadoError.tsx";
export { EstadoVacio } from "./componentes/EstadoVacio.tsx";
/**
 * El giro de `Boton cargando`, suelto: para un botón que tiene que mostrar que envía sin deshabilitarse (porque
 * `cargando` lo deshabilita y se pierde el foco). Si el botón puede deshabilitarse, usá `Boton cargando`.
 */
export { GiroDeCarga } from "./componentes/GiroDeCarga.tsx";
export { Insignia, type TonoInsignia } from "./componentes/Insignia.tsx";
export { Panel } from "./componentes/Panel.tsx";
/**
 * El pie de error de `Campo`, suelto: para controles propios (un select, un grupo de opciones, un campo compuesto)
 * que no pueden ser `Campo`. Su `id` va en el `aria-describedby` del control, con `aria-invalid`. Para un input de
 * texto, usá `Campo error`, que ya lo arma.
 */
export { PieDeError } from "./componentes/PieDeError.tsx";
export { RelojDePlazo } from "./componentes/RelojDePlazo.tsx";
export { type Columna, type EstadoTabla, Tabla } from "./componentes/Tabla.tsx";
export { useAhora } from "./componentes/useAhora.ts";
export { useVueltaDeCache } from "./componentes/useVueltaDeCache.ts";
export {
  CODIGO_ROL_RESERVADO_NO_HABILITADO,
  ErrorDeApi,
  esRolReservadoNoHabilitado,
  type Pedir,
  pedir,
} from "./http.ts";
export * from "./logica/hora.ts";
export * from "./logica/plazo.ts";
export { coincide, normalizar, palabrasDe } from "./logica/texto.ts";
export {
  type Ancho,
  type DescriptorDePagina,
  definirPaginas,
  migaDePagina,
  type ParametrosDeRuta,
  type PermisoDePagina,
  type PropsDePagina,
  puedeVerPagina,
} from "./pagina.ts";
export {
  Escritura,
  type FuenteDeSesion,
  ProveedorSesion,
  useAlcancePermitido,
  useUsuario,
} from "./sesion/contexto.tsx";
export { AccesoDeSoloLectura, exigirEscritura } from "./sesion/guardas.ts";
export {
  esRolWeb,
  iniciales,
  nombreDeRoles,
  puedeEscribir,
  ROLES_WEB,
  type RolWeb,
  type UsuarioWeb,
} from "./sesion/usuario.ts";
export {
  type ColaSinConexion,
  crearColaSinConexion,
  type DescriptorDeEscritura,
  type EntradaDeCola,
  ErrorDeCola,
  type EstadoDeEntrada,
  METODOS_DE_ESCRITURA,
  type MetodoDeEscritura,
  type MotivoDeDetencion,
  type OpcionesDeCola,
  type OpcionesDeEnvio,
  type ResultadoDeEnvio,
} from "./sinConexion/cola.ts";
export {
  ErrorSinConexion,
  enviarOEncolar,
  escucharReconexion,
  type OpcionesDeEscritura,
  prepararCierreDeSesion,
  type ResultadoDeEscritura,
} from "./sinConexion/escritura.ts";
export { type EstadoDeLaCola, useColaSinConexion } from "./sinConexion/useColaSinConexion.ts";
