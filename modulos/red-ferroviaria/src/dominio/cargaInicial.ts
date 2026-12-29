// Reglas de quién y hasta cuándo carga la red (T1-379). Reglas puras, sin base.
//
// Contrato 5.4.2: el inventario inicial se congela con el Acta de Toma de Posesión de cada línea; circular 5, C62: lo que
// no está en el anexo I no forma parte de la concesión. Por eso la carga inicial de una línea vale hasta que tiene su
// acta, y después un tramo, un ramal, una estación o un paso a nivel nuevo es un cambio de extensión, con el acto del
// Concedente (contrato 6.2.1; T1-382). Una corrección cambia cómo está escrito un dato, nunca la extensión.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros } from "./km.ts";
import { type ExtensionDeLimite, limiteSuperado } from "./limites.ts";
import { cambioInvalido, type ErrorDeCampo, type FechaCivil } from "./vigencia.ts";

/** Las tres líneas de la concesión (PBCG 3.2.2.1 inc. 1 ap. a). */
export const LINEAS_DE_LA_CONCESION = ["belgrano", "san-martin", "urquiza"] as const;

/** Una línea que no es de la concesión no se da de alta: abriría una carga sin acta que la cierre. */
export function exigirLineaDeLaConcesion(codigo: string): void {
  if ((LINEAS_DE_LA_CONCESION as readonly string[]).includes(codigo)) return;
  const mensaje = `Las líneas de la concesión son ${LINEAS_DE_LA_CONCESION.join(", ")}`;
  throw new ErrorDeDominio({
    codigo: "linea-fuera-de-la-concesion",
    titulo: "La línea no es de la concesión",
    estado: 422,
    detalle: mensaje,
    errores: [{ campo: "codigo", mensaje }],
  });
}

/**
 * `despues`: la ruta con que se registra lo mismo después del acta, si no cambia la extensión (T1-422). Sin ella, lo que se
 * agrega es un cambio de extensión.
 */
export const cargaInicialCerrada = (linea: string, acta: string, fechaDeTdP: string, despues?: string) =>
  new ErrorDeDominio({
    codigo: "carga-inicial-cerrada",
    titulo: "La carga inicial de la línea está cerrada",
    estado: 409,
    detalle:
      `${linea} ya tiene su Acta de Toma de Posesión (${acta}, del ${fechaDeTdP}; contrato 5.4.2): ` +
      (despues === undefined
        ? "lo que se agrega después es un cambio de extensión, con el acto del Concedente (contrato 6.2.1)"
        : `esto ya no va en la carga inicial, sino en \`${despues}\``),
  });

export const cambioDeExtension = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "cambio-de-extension",
    titulo: "La corrección cambia la extensión de la concesión",
    estado: 422,
    detalle: `${mensaje}: es un cambio de extensión, con el acto del Concedente (contrato 6.2.1 y 6.3.1)`,
    errores: [{ campo, mensaje }],
  });

/** El texto que la base no admite responde 400 antes de escribir. */
export const textoNoAdmitido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo: "validacion", titulo: "Solicitud rechazada", estado: 400, errores });

type Progresivas = { kmDesde: number; kmHasta: number };

const largo = (t: Progresivas) => Math.abs(enMetros(t.kmHasta) - enMetros(t.kmDesde));

/** Corregir las progresivas de un tramo no le cambia el largo, a la milésima (contrato 6.2.1; técnico 24.1.3). */
export function exigirMismoLargo(vigente: Progresivas, corregido: Progresivas): void {
  if (largo(vigente) === largo(corregido)) return;
  throw cambioDeExtension(
    "kmHasta",
    `El tramo mide ${largo(vigente) / 1000} km y con las progresivas nuevas mediría ${largo(corregido) / 1000}`,
  );
}

/** Los límites que rigen algún día desde la corrección en adelante, también los que empiezan a regir después. */
const queRigenDesde = <L extends ExtensionDeLimite>(limites: readonly L[], fecha: FechaCivil) =>
  limites.filter((l) => l.vigenteHasta === null || l.vigenteHasta > fecha);

/** De qué lado de un límite queda un tramo; el que termina justo en el límite está del lado de adentro. */
function ladoDelLimite(tramo: Progresivas, limite: ExtensionDeLimite): "antes" | "despues" | "cruza" {
  const [desde, hasta] = extremosEnMetros(tramo);
  const km = enMetros(limite.km);
  if (hasta <= km) return "antes";
  return desde >= km ? "despues" : "cruza";
}

/**
 * Corregir las progresivas de un tramo no lo pasa al otro lado de un límite de la concesión, ni entero ni en parte,
 * aunque mida lo mismo (contrato 6.2.1; REQ-RED-007; circular 5, C62). `limites` son los del ramal del tramo.
 */
export function exigirTramoDelMismoLado(
  limites: readonly ExtensionDeLimite[],
  vigente: Progresivas,
  corregido: Progresivas & { vigenteDesde: FechaCivil },
): void {
  const pasado = queRigenDesde(limites, corregido.vigenteDesde).find(
    (l) => ladoDelLimite(vigente, l) !== ladoDelLimite(corregido, l),
  );
  if (!pasado) return;
  throw cambioDeExtension(
    "kmHasta",
    `Del km ${corregido.kmDesde} al ${corregido.kmHasta} el tramo pasa del otro lado del límite de la concesión del ` +
      `km ${pasado.km}`,
  );
}

/**
 * Una corrección arregla lo que ya rige: no lleva una fecha posterior a hoy. Un año mal escrito (2062 por 2026) dejaría
 * vigente el valor viejo hasta entonces y no admitiría otra corrección antes (REQ-RED-033). Las capas de la vía se cargan
 * igual (T1-444): el pliego las describe como están, y con una fecha futura el Acta de TdP las congelaría sin dato. Los
 * límites de la concesión, también (T1-433): uno futuro deja afuera las filas del listado y no las estaciones ni las obras.
 */
export function exigirVigenciaHastaHoy(
  vigenteDesde: FechaCivil | undefined,
  hoy: FechaCivil,
  { campo = "vigenteDesde", que = "Una corrección" } = {},
): void {
  if (vigenteDesde === undefined || vigenteDesde <= hoy) return;
  const mensaje = `${que} rige desde hoy (${hoy}) o desde antes, no desde el ${vigenteDesde}`;
  throw cambioInvalido([{ campo, mensaje }]);
}

/** Corregir el km de una estación no la pasa al otro lado de un límite de la concesión (REQ-RED-007; circular 5, C62). */
export function exigirMismoLadoDelLimite(
  limites: readonly ExtensionDeLimite[],
  estacion: { ramal: string; kmAnterior: number; km: number; vigenteDesde: FechaCivil },
): void {
  // Límite por límite: con dos en el ramal, la que ya estaba más allá del primero tampoco pasa el segundo.
  const pasado = queRigenDesde(limites, estacion.vigenteDesde).find((l) => {
    const masAlla = (km: number) => limiteSuperado([l], { ramal: estacion.ramal, km }) !== undefined;
    return masAlla(estacion.kmAnterior) !== masAlla(estacion.km);
  });
  if (!pasado) return;
  throw cambioDeExtension(
    "km",
    `El km ${estacion.km} queda del otro lado del límite de la concesión del km ${pasado.km}`,
  );
}
