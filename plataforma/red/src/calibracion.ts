// Calibración del eje de un ramal por puntos fijos (técnico 25.2.14.2: puntos fijos de km conocido referidos a
// POSGAR 07). Dominio puro: entre dos puntos fijos el km se interpola linealmente sobre la longitud del eje, y fuera
// de ellos se extrapola con el intervalo extremo, como las progresivas de una autopista. Migrado de
// `EjeKilometrico.interpolar` de la demo (domain/km.ts), con progresivas que pueden crecer o decrecer a lo largo de
// la geometría (anexo III: el sentido de las progresivas no siempre coincide con el del dibujo).
import { calibracionInvalida, ubicacionInvalida } from "./errores.ts";

/** Un punto fijo: su km y su posición sobre el eje, como fracción de la longitud (0 al inicio, 1 al final). */
export type PuntoFijo = { km: number; fraccion: number };

/** Ordena por posición sobre el eje y exige que km y fracción avancen siempre en el mismo sentido. */
function validar(puntos: readonly PuntoFijo[]): PuntoFijo[] {
  if (puntos.length < 2) throw calibracionInvalida("Hacen falta al menos dos puntos fijos de km conocido");
  if (puntos.some((p) => !Number.isFinite(p.km) || !Number.isFinite(p.fraccion))) {
    throw calibracionInvalida("Hay puntos fijos con km o posición no finitos");
  }
  const ordenados = [...puntos].sort((a, b) => a.fraccion - b.fraccion);
  const primero = ordenados[0] as PuntoFijo;
  const sentido = Math.sign((ordenados[1] as PuntoFijo).km - primero.km);
  for (let i = 1; i < ordenados.length; i++) {
    const a = ordenados[i - 1] as PuntoFijo;
    const b = ordenados[i] as PuntoFijo;
    if (b.fraccion <= a.fraccion || sentido === 0 || Math.sign(b.km - a.km) !== sentido) {
      throw calibracionInvalida(`Los puntos fijos de los km ${a.km} y ${b.km} no avanzan en el mismo sentido`);
    }
  }
  return ordenados;
}

function interpolar(valor: number, puntos: readonly PuntoFijo[], desde: keyof PuntoFijo, hacia: keyof PuntoFijo) {
  if (!Number.isFinite(valor)) throw ubicacionInvalida(`${valor} no es un ${desde === "km" ? "km" : "punto"} válido`);
  const ordenados = validar(puntos);
  const n = ordenados.length;
  const sentido = Math.sign((ordenados[n - 1] as PuntoFijo)[desde] - (ordenados[0] as PuntoFijo)[desde]);
  // El intervalo que contiene al valor; fuera de los puntos fijos, el intervalo extremo de ese lado.
  let i = 0;
  while (i < n - 2 && sentido * (valor - (ordenados[i + 1] as PuntoFijo)[desde]) > 0) i++;
  const a = ordenados[i] as PuntoFijo;
  const b = ordenados[i + 1] as PuntoFijo;
  return a[hacia] + ((valor - a[desde]) / (b[desde] - a[desde])) * (b[hacia] - a[hacia]);
}

/** Posición sobre el eje (fracción de su longitud) del km dado. Puede caer fuera de [0, 1]: lo decide quien llama. */
export function kmAFraccion(km: number, puntos: readonly PuntoFijo[]): number {
  return interpolar(km, puntos, "km", "fraccion");
}

/** Km de la posición dada sobre el eje (fracción de su longitud). */
export function fraccionAKm(fraccion: number, puntos: readonly PuntoFijo[]): number {
  return interpolar(fraccion, puntos, "fraccion", "km");
}
