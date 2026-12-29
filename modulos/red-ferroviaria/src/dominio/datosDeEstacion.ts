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
import {
  type CasoPedido,
  inicioDeLaCorreccion,
  type PedidoDeCaso,
  type TramoDeValor,
  tramoPedido,
  validarCaso,
} from "./datosDePaso.ts";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { type ExtensionDeLimite, limiteSuperado } from "./limites.ts";
import { type LimitesDePatio, puntoInvalido, TIPOS_DE_PUNTO, type TipoDePunto } from "./puntos.ts";
import { type ErrorDeCampo, type FechaCivil, rigeEn } from "./vigencia.ts";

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

/** Valida el pedido (422 con todos los problemas juntos). */
export function validarPedidoDeEstacion(pedido: PedidoDeDatosDeEstacion): CorreccionDeEstacionPedida {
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
    if (caso.caso === "mal-cargado") {
      const mensaje =
        "El km de una estación se corrige desde un día: mandalo con «cambio» y, si es un patio, con sus límites en el mismo pedido";
      errores.push({ campo: "km", mensaje });
    }
    pedida.km = normalizarKm(km, "km");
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

/**
 * Qué se agrega del tipo y los límites; `null` si no cambian. Rechaza (422) una fecha en que la estación no regía, un
 * «cambio» desde el mismo día en que empieza lo equivocado (es «mal-cargado») y lo que no cumple el art. 14.
 */
export function decidirAtributos(
  pedida: CorreccionDeEstacionPedida,
  enElTiempo: readonly TramoDeValor[],
): AtributosCorregidos | null {
  const tramo = tramoPedido(pedida, enElTiempo, QUE);
  const anterior = atributosDelTexto(tramo.valor as string);
  const valor = atributosNuevos(pedida, anterior);
  if (atributosEnTexto(valor) === tramo.valor) return null;
  const vigenteDesde = inicioDeLaCorreccion(pedida, tramo, tramo.valor as string);
  return { anterior, valor, vigenteDesde, vigenteHasta: tramo.vigenteHasta };
}

/** Lo mismo con la posición. Sin una anterior no hay nada que desmentir: vale desde el día pedido, también el primero. */
export function decidirPosicion(
  pedida: CorreccionDeEstacionPedida & { posicion: PosicionPedida | null },
  enElTiempo: readonly TramoDeValor[],
): PosicionCorregida | null {
  const tramo = tramoPedido(pedida, enElTiempo, QUE);
  const { posicion: valor } = pedida;
  if ((valor && posicionEnTexto(valor)) === tramo.valor) return null;
  const vigenteDesde =
    tramo.valor === null
      ? ((pedida.caso === "cambio" ? pedida.fecha : null) ?? tramo.vigenteDesde)
      : inicioDeLaCorreccion(pedida, tramo, tramo.valor);
  return { anterior: posicionDelTexto(tramo.valor), valor, vigenteDesde, vigenteHasta: tramo.vigenteHasta };
}

export const sinNadaQueCorregir = () => conflicto("La estación ya tiene esos datos en esa fecha");

/**
 * Reglamento operativo art. 14: todos los días desde `desde`, el km de un patio queda entre sus límites (422 con el primer
 * día en que no). Los límites van en cualquier orden: en un tramo que se invirtió, el de inicio es el mayor. Se llama con lo
 * que queda después de corregir.
 */
export function exigirKmEntreLosLimites(
  atributos: readonly TramoDeValor[],
  kms: readonly (Dias & { km: number })[],
  desde: FechaCivil,
): void {
  const dias = [desde, ...[...atributos, ...kms].map((v) => v.vigenteDesde).filter((d) => d > desde)].sort();
  for (const dia of dias) {
    const valor = atributos.find((v) => rigeEn(v, dia))?.valor;
    const km = kms.find((v) => rigeEn(v, dia))?.km;
    const limites = valor ? atributosDelTexto(valor).limitesDePatio : null;
    if (!limites || km === undefined) continue;
    const [inicio, fin] = extremosEnMetros({ kmDesde: limites.kmInicio, kmHasta: limites.kmFin });
    if (inicio <= enMetros(km) && enMetros(km) <= fin) continue;
    const mensaje =
      `El km del patio queda entre sus límites: el ${dia} sería el ${km}, con límites ${limites.kmInicio} y ` +
      `${limites.kmFin}. Si se mueven los dos, van en el mismo pedido (\`/red/correcciones/datos-de-estaciones\`)`;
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
