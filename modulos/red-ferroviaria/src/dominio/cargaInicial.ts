// Reglas de quién y hasta cuándo carga la red (T1-379). Reglas puras, sin base.
//
// Contrato 5.4.2: el inventario inicial se congela con el Acta de Toma de Posesión de cada línea; circular 5, C62: lo que
// no está en el anexo I no forma parte de la concesión. Por eso la carga inicial de una línea vale hasta que tiene su
// acta, y después un tramo, un ramal, una estación o un paso a nivel nuevo es un cambio de extensión, con el acto del
// Concedente (contrato 6.2.1; T1-382). Una corrección cambia cómo está escrito un dato, nunca la extensión.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros } from "./km.ts";
import { type LimiteParaElPunto, limiteSuperado } from "./limites.ts";
import type { ErrorDeCampo } from "./vigencia.ts";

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

export const cargaInicialCerrada = (linea: string, acta: string, fechaDeTdP: string) =>
  new ErrorDeDominio({
    codigo: "carga-inicial-cerrada",
    titulo: "La carga inicial de la línea está cerrada",
    estado: 409,
    detalle:
      `${linea} ya tiene su Acta de Toma de Posesión (${acta}, del ${fechaDeTdP}; contrato 5.4.2): lo que se agrega ` +
      "después es un cambio de extensión, con el acto del Concedente (contrato 6.2.1)",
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

/** Corregir el km de una estación no la pasa al otro lado de un límite de la concesión (REQ-RED-007; circular 5, C62). */
export function exigirMismoLadoDelLimite(
  limites: readonly LimiteParaElPunto[],
  estacion: { ramal: string; kmAnterior: number; km: number },
): void {
  const fuera = (km: number) => limiteSuperado(limites, { ramal: estacion.ramal, km }) !== undefined;
  if (fuera(estacion.kmAnterior) === fuera(estacion.km)) return;
  throw cambioDeExtension("km", `El km ${estacion.km} queda del otro lado de un límite de la concesión`);
}
