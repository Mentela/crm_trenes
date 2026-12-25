// Tope común antes de parsear para toda ruta con cuerpo grande (REQ-PLA-010, técnico 9.2.2 y 9.2.3: funcionamiento
// 24 h; T1-319). Las rutas que suben archivos en base64 (fotos y PDF de bienes, evidencias de ambiente y sucesos, la
// constancia de tráfico, el PDF del Acta de TdP de la red) declaran un `bodyLimit` de 20 a 128 MiB, y Fastify lee y parsea el cuerpo entero antes de
// validarlo: sin tope, un usuario autenticado que manda cuerpos grandes en paralelo hace que la API los junte en
// memoria. Lo que agota la memoria es cuántos se leen a la vez, no cuántos por ventana, así que la regla es un tope de
// pedidos en curso por usuario (no la ventana de T1-310, pensada para lo que no se borra de COMPLIANCE).
//
// Es una regla más del gancho `preParsing` de T1-317 (topesAntesDeParsear.ts), no un gancho propio: alcanza a toda ruta
// cuyo `request.routeOptions.bodyLimit` pasa `UMBRAL_DE_CUERPO_GRANDE`, sin marca en el `config` de la ruta ni cambios en
// `modulos/*`. El tope de tamaño antes de parsear lo aplica el gancho una sola vez por pedido, aunque la ruta esté en dos
// reglas. En las dos rutas de la constatación corren primero los topes de T1-317 (en curso propio y ventana) y después
// este: si uno rechaza, se deshace lo tomado en los anteriores.
//
// Estado en memoria del proceso por usuario: la misma excepción acotada al ADR 0008 que T1-310 y T1-317. Con varias
// réplicas, cada una cuenta lo suyo; un tope global o compartido entre réplicas es un ADR.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type ContadorEnCurso,
  crearContadorEnCurso,
  type ReglaAntesDeParsear,
  type RutaDelPedido,
  topeEnCurso,
} from "./topesAntesDeParsear.ts";

/**
 * Desde qué `bodyLimit` una ruta tiene cuerpo grande: el de omisión de la app (1 MiB, el de Fastify; `crearApp` no fija
 * otro). Una ruta sin `bodyLimit` propio no lo pasa; una con uno propio apenas mayor, sí.
 */
export const UMBRAL_DE_CUERPO_GRANDE = 1024 * 1024;

/**
 * Cuerpos grandes en curso por usuario, uno solo y compartido por todas las rutas alcanzadas (la constatación incluida).
 * El `bodyLimit` mayor es de 128 MiB (las remediaciones de ambiente): con 2, un usuario retiene a lo sumo unos 256 MiB
 * de cuerpos (más lo que ocupa parsearlos y decodificar el base64) y, mientras sus manejadores esperan al almacén, dos
 * conexiones de las diez del pool (`crearPool` en arranque.ts). Con 2 se puede subir una cosa mientras termina otra
 * (una evidencia mientras sale una foto) sin que un solo usuario ocupe una parte grande del pool ni de la memoria.
 * No es menor que `MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO` (1, T1-317): si lo fuera, el tope común rechazaría antes que
 * el de la constatación y los tests de T1-317 cambiarían.
 */
export const MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO = 2;

/**
 * `Retry-After` del tope común: lo que puede tardar en terminar una subida en curso, del orden del plazo de subida al
 * almacén (`PLAZO_DE_SUBIDA_MS`, 15 s, en bienes), como `REINTENTAR_SUBIDA_EN_CURSO_EN_SEGUNDOS` de T1-317.
 */
export const REINTENTAR_CUERPO_GRANDE_EN_CURSO_EN_SEGUNDOS = 15;

export type OpcionesDelTopeDeCuerposGrandes = {
  /**
   * Contador de los cuerpos grandes en curso. Sin esto, uno con `MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO`; los
   * tests lo inyectan para mirar cuántos lugares quedan tomados.
   */
  enCurso?: ContadorEnCurso;
};

/** ¿La ruta tiene cuerpo grande? Mira solo su `bodyLimit` (el de omisión si no declara uno). */
export const alcanzaElTopeDeCuerposGrandes = ({ bodyLimit }: RutaDelPedido) => bodyLimit > UMBRAL_DE_CUERPO_GRANDE;

/** 429 problem+json del tope común en curso (lo responde el manejador de errores de app.ts con `aProblema`). */
export const demasiadosCuerposGrandesEnCurso = (maximo: number) =>
  new ErrorDeDominio({
    codigo: "demasiados-cuerpos-grandes-en-curso",
    titulo: "Demasiados pedidos con archivos en curso",
    estado: 429,
    detalle:
      `Hasta ${maximo} ${maximo === 1 ? "pedido" : "pedidos"} con archivos en curso por usuario, sumando todas las ` +
      "rutas que los reciben. Reintentá cuando termine uno, después de los segundos del encabezado Retry-After.",
  });

/** La regla del gancho `preParsing` para toda ruta con cuerpo grande: el tope común en curso, por `request.usuario.id`. */
export function reglaDeCuerposGrandes(opciones: OpcionesDelTopeDeCuerposGrandes = {}): ReglaAntesDeParsear {
  const enCurso = opciones.enCurso ?? crearContadorEnCurso({ maximo: MAXIMO_DE_CUERPOS_GRANDES_EN_CURSO_POR_USUARIO });
  return {
    nombre: "cuerpos grandes",
    alcanza: alcanzaElTopeDeCuerposGrandes,
    topes: [
      topeEnCurso(enCurso, {
        error: () => demasiadosCuerposGrandesEnCurso(enCurso.maximo),
        reintentarEnSegundos: REINTENTAR_CUERPO_GRANDE_EN_CURSO_EN_SEGUNDOS,
      }),
    ],
  };
}
