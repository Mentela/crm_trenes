// Calibración del eje de un ramal: los puntos fijos (técnico 25.2.14.2) tienen una progresiva conocida y una
// posición sobre el eje (fracción de 0 a 1 de su largo). Entre dos puntos fijos el km se interpola linealmente;
// antes del primero y después del último se extrapola con el intervalo extremo, sin salir del eje.
// Así el km manda: si las progresivas históricas no coinciden con el largo de la geometría, o la proyección
// estira las distancias, cada intervalo se corrige con sus propios puntos fijos. Las progresivas pueden crecer o
// decrecer en el sentido en que se dibujó el eje (técnico anexo III: progresivas descendentes en el ramal F1),
// pero siempre en el mismo sentido en todo el ramal.
// Migrado de EjeKilometrico.interpolar (demo_trenes/domain/km.ts).
import { calibracionNoMonotona, kmFueraDelRamal, ramalSinCalibrar, ubicacionInvalida } from "./errores.ts";

export type PuntoDeCalibracion = { km: number; fraccion: number };

/** Margen numérico al comparar contra los extremos del eje (una millonésima de metro en un eje de 1.000 km). */
const EPSILON = 1e-12;

/** Puntos ordenados por fracción del eje; el km tiene que avanzar siempre en el mismo sentido. */
function ordenar(ramal: string, puntos: readonly PuntoDeCalibracion[]): PuntoDeCalibracion[] {
  if (puntos.length < 2) throw ramalSinCalibrar(ramal);
  const ordenados = [...puntos].sort((a, b) => a.fraccion - b.fraccion || a.km - b.km);
  const primero = ordenados[0] as PuntoDeCalibracion;
  const sentido = Math.sign((ordenados[1] as PuntoDeCalibracion).km - primero.km);
  for (let i = 1; i < ordenados.length; i++) {
    const anterior = ordenados[i - 1] as PuntoDeCalibracion;
    const actual = ordenados[i] as PuntoDeCalibracion;
    const avance = Math.sign(actual.km - anterior.km);
    if (sentido === 0 || avance !== sentido || actual.fraccion <= anterior.fraccion) {
      throw calibracionNoMonotona(ramal, actual.km);
    }
  }
  return ordenados;
}

/** Interpola `valor` (en la escala `desde`) a la escala `hacia`, con el intervalo que lo contiene o el extremo. */
function interpolar(
  ordenados: PuntoDeCalibracion[],
  valor: number,
  desde: keyof PuntoDeCalibracion,
  hacia: keyof PuntoDeCalibracion,
): number {
  // Recorridos en el sentido creciente de `desde` (con progresivas descendentes, el km decrece con la fracción).
  const puntos =
    ordenados[0] && ordenados[1] && ordenados[1][desde] < ordenados[0][desde] ? ordenados.toReversed() : ordenados;
  let i = 1;
  while (i < puntos.length - 1 && (puntos[i] as PuntoDeCalibracion)[desde] < valor) i++;
  const a = puntos[i - 1] as PuntoDeCalibracion;
  const b = puntos[i] as PuntoDeCalibracion;
  const t = (valor - a[desde]) / (b[desde] - a[desde]);
  return a[hacia] + t * (b[hacia] - a[hacia]);
}

/** Fracción del eje (0 a 1) donde está el km. Lanza si el km cae fuera del eje. */
export function fraccionEnKm(ramal: string, puntos: readonly PuntoDeCalibracion[], km: number): number {
  if (!Number.isFinite(km)) throw ubicacionInvalida("km", "El km tiene que ser un número");
  const ordenados = ordenar(ramal, puntos);
  const fraccion = interpolar(ordenados, km, "km", "fraccion");
  if (fraccion < -EPSILON || fraccion > 1 + EPSILON) {
    const extremos = [interpolar(ordenados, 0, "fraccion", "km"), interpolar(ordenados, 1, "fraccion", "km")];
    throw kmFueraDelRamal(ramal, km, Math.min(...extremos), Math.max(...extremos));
  }
  return Math.min(1, Math.max(0, fraccion));
}

/** Km que corresponde a una fracción del eje (0 a 1). */
export function kmEnFraccion(ramal: string, puntos: readonly PuntoDeCalibracion[], fraccion: number): number {
  if (!Number.isFinite(fraccion) || fraccion < 0 || fraccion > 1) {
    throw ubicacionInvalida("fraccion", "La fracción del eje va de 0 a 1");
  }
  return interpolar(ordenar(ramal, puntos), fraccion, "fraccion", "km");
}
