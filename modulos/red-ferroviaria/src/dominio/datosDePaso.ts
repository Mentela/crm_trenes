// Corregir el km y los datos del anexo de un paso a nivel (T1-419; REQ-RED-013 y REQ-RED-033). Reglas puras, sin base.
//
// Hay dos casos y no se confunden. «Estaba mal cargado»: el valor nunca fue ese, y el correcto vale desde el inicio de
// la versión equivocada. «Cambió tal día»: el valor de antes era cierto y sigue rigiendo hasta ese día. Nada se pisa:
// cada corrección se agrega (contrato 24.3.3) y el valor a una fecha sale de la última registrada con ese inicio.
import { conflicto } from "@crm/nucleo";
import { normalizarKm } from "./km.ts";
import { CAMPOS_FIJOS_DE_PASO, type CampoFijoDePaso, pasoANivelInvalido, validarDatosFijos } from "./pasosANivel.ts";
import { cambioInvalido, type ErrorDeCampo, esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

export const CASOS_DE_CORRECCION = ["mal-cargado", "cambio"] as const;
export type CasoDeCorreccion = (typeof CASOS_DE_CORRECCION)[number];

/** Lo que se puede corregir de un PaN: el km y los datos que trae el anexo. */
export const CAMPOS_CORREGIBLES_DE_PASO = ["km", ...CAMPOS_FIJOS_DE_PASO] as const;
export type CampoCorregibleDePaso = "km" | CampoFijoDePaso;

/** Una corrección ya registrada; `valor` es texto, y el km va a la milésima («240.500»). */
export type CorreccionRegistrada = { campo: CampoCorregibleDePaso; valor: string; vigenteDesde: FechaCivil };

/** El valor de un campo y los días en que rige; `null` es «sin dato». */
export type TramoDeValor = {
  valor: string | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  /** Los días del medio en que hay registrado un inicio con este mismo valor: lo que deja un cambio que se deshizo. */
  iniciosDelMedio?: FechaCivil[];
};

/**
 * Los valores de un campo en el tiempo. `registradas` va en el orden en que se registraron: entre dos con el mismo
 * inicio vale la última. Dos seguidos con el mismo valor son un solo tramo: después de deshacer un cambio, el valor de
 * antes nunca dejó de regir. La misma regla, en SQL, está en `pasosConSusDatos` (`aplicacion/pasosANivel.ts`).
 */
export function valoresEnElTiempo(
  inicial: { valor: string | null; vigenteDesde: FechaCivil },
  registradas: readonly { valor: string | null; vigenteDesde: FechaCivil }[],
): TramoDeValor[] {
  const porInicio = new Map([[inicial.vigenteDesde, inicial.valor]]);
  for (const c of registradas) porInicio.set(c.vigenteDesde, c.valor);
  const tramos: TramoDeValor[] = [];
  for (const [vigenteDesde, valor] of [...porInicio].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const anterior = tramos.at(-1);
    if (anterior && anterior.valor === valor) {
      anterior.iniciosDelMedio = [...(anterior.iniciosDelMedio ?? []), vigenteDesde];
      continue;
    }
    if (anterior) anterior.vigenteHasta = vigenteDesde;
    tramos.push({ valor, vigenteDesde, vigenteHasta: null });
  }
  return tramos;
}

/**
 * Los días en que hay que registrar una corrección que vale desde `desde`: ese y los inicios del medio que siguen en su
 * tramo. Las filas viejas no se borran (contrato 24.3.3) y, sin la nueva encima, volverían a valer desde su día.
 */
export function iniciosQueReemplaza(desde: FechaCivil, tramos: readonly TramoDeValor[]): FechaCivil[] {
  const delMedio = tramos.find((t) => rigeEn(t, desde))?.iniciosDelMedio ?? [];
  return [desde, ...delMedio.filter((inicio) => inicio > desde)];
}

/** En qué caso cae una corrección y su fecha. */
export type PedidoDeCaso = {
  caso: CasoDeCorreccion;
  /** Con «cambio», el día desde el que vale. */
  vigenteDesde?: FechaCivil;
  /** Con «mal-cargado», un día en que regía el valor equivocado; sin ella, el último valor. */
  enFecha?: FechaCivil;
};

/** Lo que pide una corrección: el caso, su fecha y los valores nuevos. */
export type PedidoDeCorreccion = PedidoDeCaso & {
  km?: number | string;
  denominacion?: string;
  provincia?: string;
  tipo?: string;
  caracter?: string;
};

export type CasoPedido = {
  caso: CasoDeCorreccion;
  /** `null` en «mal-cargado» sin fecha: el último valor. */
  fecha: FechaCivil | null;
};

export type CorreccionPedida = CasoPedido & { valores: Partial<Record<CampoCorregibleDePaso, string>> };

/** Valida el caso y su fecha (422 con todos los problemas juntos). */
export function validarCaso({ caso, vigenteDesde, enFecha }: PedidoDeCaso): CasoPedido {
  const errores: ErrorDeCampo[] = [];
  if (!CASOS_DE_CORRECCION.includes(caso)) {
    errores.push({ campo: "caso", mensaje: `El caso es uno de ${CASOS_DE_CORRECCION.join(", ")}` });
  } else if (caso === "cambio") {
    if (vigenteDesde === undefined) {
      errores.push({
        campo: "vigenteDesde",
        mensaje: "Indicá qué día cambió; si nunca fue ese valor, es «mal-cargado»",
      });
    }
    if (enFecha !== undefined) errores.push({ campo: "enFecha", mensaje: "Va solo con «mal-cargado»" });
  } else if (vigenteDesde !== undefined) {
    errores.push({
      campo: "vigenteDesde",
      mensaje: "Lo mal cargado se corrige desde el principio, sin fecha; si cambió ese día, es «cambio»",
    });
  }
  for (const [campo, valor] of Object.entries({ vigenteDesde, enFecha })) {
    if (valor !== undefined && !esFechaCivil(valor)) errores.push({ campo, mensaje: "La fecha va como AAAA-MM-DD" });
  }
  if (errores.length > 0) throw cambioInvalido(errores);
  return { caso, fecha: vigenteDesde ?? enFecha ?? null };
}

/** Valida el pedido (422 con todos los problemas juntos) y deja cada valor como se guarda. */
export function validarPedidoDeCorreccion(pedido: PedidoDeCorreccion): CorreccionPedida {
  const caso = validarCaso(pedido);
  const { campos, errores: malos } = validarDatosFijos(pedido);
  if (malos.length > 0) throw pasoANivelInvalido(malos);
  const valores: CorreccionPedida["valores"] = { ...campos };
  if (pedido.km !== undefined) valores.km = normalizarKm(pedido.km, "km").toFixed(3);
  if (Object.keys(valores).length === 0) {
    throw pasoANivelInvalido([
      { campo: "km", mensaje: "Indicá qué se corrige: el km, la denominación, la provincia, el tipo o el carácter" },
    ]);
  }
  return { ...caso, valores };
}

/** El tramo que toca la corrección: el que rige en su fecha o, sin ella, el último. Antes de que rija lo corregido, 422. */
export function tramoPedido(
  { caso, fecha }: CasoPedido,
  tramos: readonly TramoDeValor[],
  que = "El paso a nivel",
): TramoDeValor {
  const tramo = fecha === null ? tramos.at(-1) : tramos.find((t) => rigeEn(t, fecha));
  if (tramo) return tramo;
  const campo = caso === "cambio" ? "vigenteDesde" : "enFecha";
  throw cambioInvalido([{ campo, mensaje: `${que} rige desde el ${tramos[0]?.vigenteDesde}` }]);
}

/**
 * Desde cuándo vale lo corregido: «mal-cargado», desde el inicio del tramo; «cambio», desde su día, que no puede ser el
 * mismo en que empieza el valor equivocado (422): si nunca fue ese valor, es «mal-cargado».
 */
export function inicioDeLaCorreccion({ caso, fecha }: CasoPedido, tramo: TramoDeValor, valor: string): FechaCivil {
  if (caso === "mal-cargado" || fecha === null) return tramo.vigenteDesde;
  if (fecha !== tramo.vigenteDesde) return fecha;
  throw cambioInvalido([
    {
      campo: "vigenteDesde",
      mensaje: `«${valor}» rige desde ese mismo día (${fecha}): si nunca fue ese valor, es «mal-cargado»`,
    },
  ]);
}

/** Lo que cambia en un campo: lo que decía, lo que dice y los días en que vale. */
export type CampoCorregido = {
  campo: CampoCorregibleDePaso;
  anterior: string;
  valor: string;
  vigenteDesde: FechaCivil;
  /** El inicio del valor siguiente, si ya había uno; `null` si es el último. */
  vigenteHasta: FechaCivil | null;
};

/**
 * Qué se agrega para cada campo pedido, según sus valores en el tiempo. Un campo que ya tiene ese valor no se toca; si
 * ninguno cambia, 409. Rechaza (422) una fecha en que el paso todavía no regía, un «cambio» desde el mismo día en que
 * empieza un valor (es «mal-cargado») y un campo «sin dato», que se completa y no se corrige.
 */
export function decidirCorreccion(
  pedida: CorreccionPedida,
  enElTiempo: Record<CampoCorregibleDePaso, readonly TramoDeValor[]>,
): CampoCorregido[] {
  const corregidos: CampoCorregido[] = [];
  for (const campo of CAMPOS_CORREGIBLES_DE_PASO) {
    const valor = pedida.valores[campo];
    if (valor === undefined) continue;
    const tramo = tramoPedido(pedida, enElTiempo[campo]);
    if (tramo.valor === null) {
      throw pasoANivelInvalido([{ campo, mensaje: "Está sin dato: se completa, no se corrige" }]);
    }
    if (tramo.valor === valor) continue;
    corregidos.push({
      campo,
      anterior: tramo.valor,
      valor,
      vigenteDesde: inicioDeLaCorreccion(pedida, tramo, tramo.valor),
      vigenteHasta: tramo.vigenteHasta,
    });
  }
  if (corregidos.length === 0) throw conflicto("El paso a nivel ya tiene esos datos en esa fecha");
  return corregidos;
}

/** Los días de dos vigencias se tocan (baja exclusive). */
export const seSuperponen = (
  a: { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null },
  b: { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null },
) =>
  (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
  (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);
