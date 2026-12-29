// Corregir el tipo, los límites de patio, la posición y el km de una estación (T1-420; REQ-RED-012 y REQ-RED-033). Reglas
// puras, sin base.
//
// Los mismos dos casos que un paso a nivel (`datosDePaso.ts`): lo mal cargado vale desde el principio del valor equivocado, y
// un cambio, desde su día. El tipo y los límites son un solo valor: reglamento operativo art. 14, un patio tiene los dos
// límites, distintos, y los demás tipos ninguno. El km del patio queda entre ellos, así que si hay que mover las dos cosas
// van en el mismo pedido.
import { conflicto } from "@crm/nucleo";
import { cambioDeExtension } from "./cargaInicial.ts";
import { convertirDms } from "./coordenadas.ts";
import { type CasoPedido, type PedidoDeCaso, type TramoDeValor, tramoPedido, validarCaso } from "./datosDePaso.ts";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { type ExtensionDeLimite, limiteSuperado } from "./limites.ts";
import { type LimitesDePatio, puntoInvalido, TIPOS_DE_PUNTO, type TipoDePunto } from "./puntos.ts";
import { cambioInvalido, type ErrorDeCampo, type FechaCivil, rigeEn } from "./vigencia.ts";

export type AtributosDeEstacion = { tipo: TipoDePunto; limitesDePatio: LimitesDePatio | null };
/** En grados decimales (WGS 84). */
export type Posicion = { latitud: number; longitud: number };

/** El tipo y los límites como texto, a la milésima («patio 2.000 4.000»): así se comparan en el tiempo. */
export const atributosEnTexto = ({ tipo, limitesDePatio: l }: AtributosDeEstacion): string =>
  l === null ? tipo : `${tipo} ${l.kmInicio.toFixed(3)} ${l.kmFin.toFixed(3)}`;

export function atributosDelTexto(texto: string): AtributosDeEstacion {
  const [tipo, inicio, fin] = texto.split(" ");
  const limitesDePatio = inicio === undefined ? null : { kmInicio: Number(inicio), kmFin: Number(fin) };
  return { tipo: tipo as TipoDePunto, limitesDePatio };
}

/** La posición como texto, a la sexta cifra, que es como se guarda. */
export const posicionEnTexto = ({ latitud, longitud }: Posicion): string =>
  `${latitud.toFixed(6)} ${longitud.toFixed(6)}`;

export function posicionDelTexto(texto: string | null): Posicion | null {
  if (texto === null) return null;
  const [latitud, longitud] = texto.split(" ").map(Number) as [number, number];
  return { latitud, longitud };
}

type PosicionPedida = Posicion & { latitudOriginal: string; longitudOriginal: string };

export type PedidoDeDatosDeEstacion = PedidoDeCaso & {
  tipo?: string;
  limitesDePatio?: { kmInicio: number | string; kmFin: number | string };
  /** Solo con «cambio». */
  km?: number | string;
  /** Como las imprime el anexo 2; `null`, que no se sabe. */
  posicion?: { latitud: string; longitud: string } | null;
};

export type CorreccionDeEstacionPedida = CasoPedido & {
  tipo?: TipoDePunto;
  limitesDePatio?: LimitesDePatio;
  km?: number;
  posicion?: PosicionPedida | null;
};

const SOLO_UN_PATIO: ErrorDeCampo = { campo: "limitesDePatio", mensaje: "Solo un patio lleva límites" };

function leerPosicion(pedida: { latitud: string; longitud: string }, errores: ErrorDeCampo[]): PosicionPedida {
  const [latitud, longitud] = (["latitud", "longitud"] as const).map((eje) => {
    const leida = convertirDms(pedida[eje], eje);
    if (leida.valida) return leida.decimal;
    errores.push({ campo: `posicion.${eje}`, mensaje: leida.motivo });
    return Number.NaN;
  }) as [number, number];
  return { latitud, longitud, latitudOriginal: pedida.latitud.trim(), longitudOriginal: pedida.longitud.trim() };
}

/** Desde qué día se puede poner otro km, que es el siguiente al inicio del que rige, y qué día es hoy. */
export type KmQueRige = { primerDia: FechaCivil; hoy: FechaCivil };

const conCambioDesde = (dia: FechaCivil, hoy: FechaCivil) =>
  `con «cambio» desde el ${dia}${dia > hoy ? " (todavía no llegó: se manda ese día)" : ""}`;

/** El km cae dentro de los límites, que van en cualquier orden, o eso que rige no es un patio. */
function admiteElKm({ limitesDePatio: l }: AtributosDeEstacion, km: number): boolean {
  if (!l) return true;
  const [inicio, fin] = extremosEnMetros({ kmDesde: l.kmInicio, kmHasta: l.kmFin });
  return inicio <= enMetros(km) && enMetros(km) <= fin;
}

/**
 * El primer día, no antes de `minimo`, desde el que el km y los límites se pueden mover juntos sin que un patio posterior
 * deje el km afuera: así el error nombra una fecha que sirve. Sin `km`, que todavía no se sabe, cuenta cualquier patio, y es
 * `null` si desde `minimo` no hay ninguno.
 */
export function primerDiaDeLosDos(
  atributos: readonly TramoDeValor[],
  minimo: FechaCivil,
  km?: number,
): FechaCivil | null {
  const quedaAfuera = atributos.findLast(({ valor, vigenteHasta }) => {
    const suyos = atributosDelTexto(valor as string);
    if (suyos.limitesDePatio === null || (vigenteHasta !== null && vigenteHasta <= minimo)) return false;
    return km === undefined || !admiteElKm(suyos, km);
  });
  if (!quedaAfuera) return km === undefined ? null : minimo;
  return quedaAfuera.vigenteDesde > minimo ? quedaAfuera.vigenteDesde : minimo;
}

const CON_SUS_LIMITES = "y, si es un patio, con sus límites en el mismo pedido";

/** `plataforma/red` no reescribe un km que ya rigió: el nuevo va desde un día posterior a su inicio (422). */
export function exigirFechaParaElKm(
  { km, fecha }: CorreccionDeEstacionPedida,
  atributos: readonly TramoDeValor[],
  kms: readonly (Dias & { km: number })[],
  { primerDia, hoy }: KmQueRige,
): void {
  if (km === undefined || fecha === null || fecha >= primerDia) return;
  const eseDia = kms.find((v) => rigeEn(v, fecha))?.km;
  if (eseDia !== undefined && enMetros(eseDia) === enMetros(km)) return;
  const dia = primerDiaDeLosDos(atributos, primerDia, km) as FechaCivil;
  const mensaje =
    `El km que rige empieza el ${kms.at(-1)?.vigenteDesde} y no se reescribe: el nuevo va después de ese día. La primera ` +
    `fecha que sirve es ${conCambioDesde(dia, hoy)} ${CON_SUS_LIMITES}`;
  throw cambioInvalido([{ campo: "vigenteDesde", mensaje }]);
}

/** Valida el pedido (422 con todos los problemas juntos). `diaParaElKm`: desde cuándo se puede poner ese km. */
export function validarPedidoDeEstacion(
  pedido: PedidoDeDatosDeEstacion,
  diaParaElKm: (km: number) => { dia: FechaCivil; hoy: FechaCivil },
): CorreccionDeEstacionPedida {
  const caso = validarCaso(pedido);
  const { tipo, limitesDePatio, km, posicion } = pedido;
  const errores: ErrorDeCampo[] = [];
  const pedida: CorreccionDeEstacionPedida = { ...caso };
  if (tipo !== undefined) {
    if (!(TIPOS_DE_PUNTO as readonly string[]).includes(tipo)) {
      errores.push({ campo: "tipo", mensaje: `El tipo es uno de ${TIPOS_DE_PUNTO.join(", ")}` });
    }
    pedida.tipo = tipo as TipoDePunto;
  }
  if (limitesDePatio !== undefined) {
    const kmInicio = normalizarKm(limitesDePatio.kmInicio, "limitesDePatio.kmInicio");
    const kmFin = normalizarKm(limitesDePatio.kmFin, "limitesDePatio.kmFin");
    if (kmInicio === kmFin) {
      const mensaje = "El inicio y el fin del límite del patio no coinciden";
      errores.push({ campo: "limitesDePatio.kmFin", mensaje });
    }
    pedida.limitesDePatio = { kmInicio, kmFin };
  }
  if (km !== undefined) {
    // El km es de `plataforma/red`, que no reescribe una versión que ya rigió: solo admite uno nuevo desde un día posterior.
    pedida.km = normalizarKm(km, "km");
    if (caso.caso === "mal-cargado") {
      const { dia, hoy } = diaParaElKm(pedida.km);
      const mensaje =
        "El km de una estación no se corrige desde el principio, sino desde un día posterior al inicio del que rige: " +
        `mandalo ${conCambioDesde(dia, hoy)} ${CON_SUS_LIMITES}`;
      errores.push({ campo: "km", mensaje });
    }
  }
  if (posicion === null && caso.caso === "cambio") {
    const mensaje = "Sin posición va solo con «mal-cargado»: dice que nunca se supo";
    errores.push({ campo: "posicion", mensaje });
  }
  if (posicion !== undefined) pedida.posicion = posicion && leerPosicion(posicion, errores);
  if ([tipo, limitesDePatio, km, posicion].every((dato) => dato === undefined)) {
    errores.push({
      campo: "tipo",
      mensaje: "Indicá qué se corrige: el tipo, los límites de patio, el km o la posición",
    });
  }
  if (errores.length > 0) throw puntoInvalido(errores);
  return pedida;
}

type Dias = { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };

/** Lo que se agrega: qué decía, qué dice y los días en que vale. */
export type AtributosCorregidos = Dias & { anterior: AtributosDeEstacion; valor: AtributosDeEstacion };
export type PosicionCorregida = Dias & { anterior: Posicion | null; valor: PosicionPedida | null };

/** El tipo y los límites que quedan; al dejar de ser patio, los límites se van con el tipo. */
function atributosNuevos(
  { tipo, limitesDePatio }: CorreccionDeEstacionPedida,
  anterior: AtributosDeEstacion,
): AtributosDeEstacion {
  const nuevo = tipo ?? anterior.tipo;
  if (nuevo !== "patio") {
    if (limitesDePatio) throw puntoInvalido([SOLO_UN_PATIO]);
    return { tipo: nuevo, limitesDePatio: null };
  }
  const limites = limitesDePatio ?? anterior.limitesDePatio;
  if (limites) return { tipo: nuevo, limitesDePatio: limites };
  const mensaje = "Un patio lleva los km de inicio y de fin de su límite";
  throw puntoInvalido([{ campo: "limitesDePatio", mensaje }]);
}

const QUE = "La estación";

/** Un «cambio» desde el mismo día en que empieza lo que rige: si nunca fue ese valor, es «mal-cargado». */
const desdeSuInicio = ({ caso, fecha }: CasoPedido, tramo: TramoDeValor) =>
  caso === "cambio" && fecha === tramo.vigenteDesde;

const esMalCargado = (que: string, dia: FechaCivil) =>
  cambioInvalido([
    {
      campo: "vigenteDesde",
      mensaje:
        `${que} de antes empieza ese mismo día (${dia}): si nunca fue así, va en un pedido aparte con «mal-cargado» y ` +
        `\`enFecha\` ${dia}`,
    },
  ]);

/** Desde cuándo vale lo corregido: su día con «cambio» y, mal cargado, el principio de lo equivocado. */
const inicio = ({ caso, fecha }: CasoPedido, tramo: TramoDeValor) =>
  (caso === "cambio" ? fecha : null) ?? tramo.vigenteDesde;

/**
 * Qué se agrega del tipo y los límites; `null` si no cambian. Rechaza (422) una fecha en que la estación no regía y lo que
 * no cumple el art. 14. Un «cambio» desde el día en que empieza lo que rige se decide con `exigirQueSeaUnCambio`.
 */
export function decidirAtributos(
  pedida: CorreccionDeEstacionPedida,
  enElTiempo: readonly TramoDeValor[],
): AtributosCorregidos | null {
  const tramo = tramoPedido(pedida, enElTiempo, QUE);
  const anterior = atributosDelTexto(tramo.valor as string);
  const valor = atributosNuevos(pedida, anterior);
  if (atributosEnTexto(valor) === tramo.valor) return null;
  return { anterior, valor, vigenteDesde: inicio(pedida, tramo), vigenteHasta: tramo.vigenteHasta };
}

/**
 * Un «cambio» del tipo o los límites desde el mismo día en que empieza lo que rige es «mal-cargado» (422), salvo que traiga
 * también el km: el km no se corrige como mal cargado y los dos van en el mismo pedido, así que ese inicio se reemplaza con
 * otra corrección encima. Se llama después de `exigirKmEntreLosLimites`: si el km viejo queda afuera, mandar solo los
 * límites con «mal-cargado» tampoco serviría, y ese error dice qué sirve.
 */
export function exigirQueSeaUnCambio(pedida: CorreccionDeEstacionPedida, enElTiempo: readonly TramoDeValor[]): void {
  const tramo = tramoPedido(pedida, enElTiempo, QUE);
  if (pedida.km === undefined && desdeSuInicio(pedida, tramo)) {
    throw esMalCargado("El tipo o el límite de patio", tramo.vigenteDesde);
  }
}

/** Lo mismo con la posición. Sin una anterior no hay nada que desmentir: vale desde el día pedido, también el primero. */
export function decidirPosicion(
  pedida: CorreccionDeEstacionPedida & { posicion: PosicionPedida | null },
  enElTiempo: readonly TramoDeValor[],
): PosicionCorregida | null {
  const tramo = tramoPedido(pedida, enElTiempo, QUE);
  const { posicion: valor } = pedida;
  if ((valor && posicionEnTexto(valor)) === tramo.valor) return null;
  if (tramo.valor !== null && desdeSuInicio(pedida, tramo)) throw esMalCargado("La posición", tramo.vigenteDesde);
  const anterior = posicionDelTexto(tramo.valor);
  return { anterior, valor, vigenteDesde: inicio(pedida, tramo), vigenteHasta: tramo.vigenteHasta };
}

export const sinNadaQueCorregir = () => conflicto("La estación ya tiene esos datos en esa fecha");

/**
 * Reglamento operativo art. 14: todos los días desde `desde`, el km de un patio queda entre sus límites (422 con el primer
 * día en que no). Los límites van en cualquier orden: en un tramo que se invirtió, el de inicio es el mayor. Se llama con lo
 * que queda después de corregir. `pedido` es para que el error diga desde qué día se pueden mover los dos: el km nuevo, si
 * vino uno, y desde cuándo se podía antes de este pedido.
 */
export function exigirKmEntreLosLimites(
  atributos: readonly TramoDeValor[],
  kms: readonly (Dias & { km: number })[],
  desde: FechaCivil,
  pedido: KmQueRige & { km?: number | undefined },
): void {
  const dias = [desde, ...[...atributos, ...kms].map((v) => v.vigenteDesde).filter((d) => d > desde)].sort();
  for (const dia of dias) {
    const valor = atributos.find((v) => rigeEn(v, dia))?.valor;
    const km = kms.find((v) => rigeEn(v, dia))?.km;
    const limites = valor ? atributosDelTexto(valor).limitesDePatio : null;
    if (!limites || km === undefined) continue;
    if (admiteElKm({ tipo: "patio", limitesDePatio: limites }, km)) continue;
    const { primerDia, hoy } = pedido;
    const juntos = primerDiaDeLosDos(atributos, desde > primerDia ? desde : primerDia, pedido.km);
    const mensaje =
      `El km del patio queda entre sus límites: el ${dia} sería el ${km}, con límites ${limites.kmInicio} y ` +
      `${limites.kmFin}. ` +
      (juntos
        ? "Si se mueven los dos, van en el mismo pedido (`/red/correcciones/datos-de-estaciones`), " +
          conCambioDesde(juntos, hoy)
        : "Ese día el km ya no se puede mover: los límites tienen que incluirlo");
    throw puntoInvalido([{ campo: "km", mensaje }]);
  }
}

/**
 * Corregir los límites de un patio no lo pasa al otro lado de un límite de la concesión, tampoco en parte (contrato 6.2.1;
 * REQ-RED-007). `antes` son sus límites o, si no era un patio, su km. Achicarlo hacia adentro sí se puede.
 */
export function exigirPatioDelMismoLado(
  limites: readonly ExtensionDeLimite[],
  ramal: string,
  antes: LimitesDePatio,
  { valor: { limitesDePatio }, vigenteDesde }: AtributosCorregidos,
): void {
  if (!limitesDePatio) return;
  const pasado = limites.find((l) => {
    if (l.vigenteHasta !== null && l.vigenteHasta <= vigenteDesde) return false;
    const masAlla = (p: LimitesDePatio) =>
      [p.kmInicio, p.kmFin].some((km) => limiteSuperado([l], { ramal, km }) !== undefined);
    return !masAlla(antes) && masAlla(limitesDePatio);
  });
  if (!pasado) return;
  const mensaje = `El patio pasa del otro lado del límite de la concesión del km ${pasado.km}`;
  throw cambioDeExtension("limitesDePatio", mensaje);
}
